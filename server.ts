import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import {
  analyzeTrainingMaterial,
  generatePersonalAiReply,
  listNvidiaModels,
  runConversationalTrainingTurn,
} from './server/ai/nvidiaEngine.ts';
import {
  addTrainingChatMessage,
  addTrainingInstruction,
  clearTrainingChatMessages,
  db,
  deleteTrainingInstruction,
  getAutomationConfig,
  getContactById,
  getPersonalityConfig,
  getUploadDir,
  getWeeklyPromotionSettings,
  initDatabase,
  listActivityLogs,
  listContacts,
  listLinks,
  listMemoriesForContact,
  listMessages,
  listProducts,
  listPromotionHistory,
  listTrainingChatMessages,
  listTrainingExamples,
  listTrainingInstructions,
  listVoiceClips,
  logActivity,
  resetPersonalityToDefault,
  resetTrainingInstructions,
  restoreDefaultAssistantName,
  updateAutomationConfig,
  updatePersonalityConfig,
  updateTrainingInstruction,
} from './server/db.ts';
import { evaluateDecisionContext } from './server/engine/decisionEngine.ts';
import {
  calculateNaturalFlirtDelayMs,
  clampFlirtDelay,
  clampFlirtIntensity,
  splitWhatsAppStyleMessages,
} from './server/engine/flirtyMode.ts';
import { mtprotoService } from './server/telegram/mtprotoService.ts';
import type { DecisionEvaluationResult, MessageRecord, TrainingInstruction } from './server/types.ts';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const contactPipelineQueues = new Map<string, Promise<void>>();

initDatabase();

const app = express();
app.set('trust proxy', 1);
const isStartScript = process.env.npm_lifecycle_event === 'start';
const isProductionRuntime =
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  Boolean(process.env.RENDER_EXTERNAL_URL) ||
  isStartScript;
const PORT = isProductionRuntime ? Number(process.env.PORT) || 3000 : 3000;

app.use(express.json({ limit: '8mb' }));

// Simple in-memory rate limiter for API protection
const rateWindowMs = 60_000;
const rateCounts = new Map<string, { count: number; resetAt: number }>();
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  const entry = rateCounts.get(ip);
  if (!entry || now > entry.resetAt) {
    rateCounts.set(ip, { count: 1, resetAt: now + rateWindowMs });
    return next();
  }
  entry.count += 1;
  if (entry.count > 240) {
    return res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly before retrying.' });
  }
  return next();
});

// Serve uploaded voice clips / screenshots safely
const uploadDir = getUploadDir();
app.use('/uploads', express.static(uploadDir));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '');
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 15 * 1024 * 1024 } });

// Helper: Process an incoming message (either from real MTProto or Conversation Simulator)
async function processIncomingMessagePipeline(params: {
  contactId: string;
  incomingText: string;
  messageType?: MessageRecord['messageType'];
  telegramMessageId?: number;
  deliverViaTelegram?: boolean;
}): Promise<{
  incomingMessage: MessageRecord;
  outgoingMessage: MessageRecord | null;
  evaluation: DecisionEvaluationResult;
  aiError?: string;
}> {
  const contact = getContactById(params.contactId);
  if (!contact) {
    throw new Error('Contact not found.');
  }

  const personality = getPersonalityConfig();
  const automation = getAutomationConfig();
  const memories = listMemoriesForContact(contact.id);
  const trainingExamples = listTrainingExamples();
  const voiceClips = listVoiceClips();
  const links = listLinks();
  const products = listProducts();
  const promotionSettings = getWeeklyPromotionSettings();
  const recentMessages = listMessages(contact.id);

  const plan = evaluateDecisionContext({
    incomingText: params.incomingText,
    contact,
    personality,
    automation,
    memories,
    trainingExamples,
    voiceClips,
    links,
    products,
    promotionSettings,
  });

  const now = new Date().toISOString();
  const incomingMsg: MessageRecord = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    contactId: contact.id,
    sender: 'contact',
    content: params.incomingText,
    messageType: params.messageType || 'text',
    mediaUrl: null,
    replyToMessageId: null,
    status: 'received',
    decisionAction: plan.action,
    decisionReason: plan.reason,
    detectedLanguage: plan.detectedLanguage,
    matchedVoiceId: plan.matchedVoiceClip?.id ?? null,
    matchedLinkId: plan.matchedLink?.id ?? null,
    matchedProductId: plan.matchedProduct?.id ?? null,
    createdAt: now,
  };

  db.prepare(`
    INSERT INTO messages (
      id, contact_id, sender, content, message_type, media_url, reply_to_message_id,
      status, decision_action, decision_reason, detected_language, matched_voice_id,
      matched_link_id, matched_product_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    incomingMsg.id,
    incomingMsg.contactId,
    incomingMsg.sender,
    incomingMsg.content,
    incomingMsg.messageType,
    incomingMsg.mediaUrl,
    incomingMsg.replyToMessageId,
    incomingMsg.status,
    incomingMsg.decisionAction,
    incomingMsg.decisionReason,
    incomingMsg.detectedLanguage,
    incomingMsg.matchedVoiceId,
    incomingMsg.matchedLinkId,
    incomingMsg.matchedProductId,
    incomingMsg.createdAt
  );

  db.prepare('UPDATE contacts SET last_message_at = ? WHERE id = ?').run(now, contact.id);

  if (plan.isPromotionOptOut) {
    db.prepare('UPDATE contacts SET promotional_opt_in = 0 WHERE id = ?').run(contact.id);
    logActivity('promotion', 'info', `${contact.displayName} opted out of future promotions.`, contact.id);
  }

  if (plan.isSensitive && automation.sensitiveTopicPause) {
    db.prepare('UPDATE contacts SET manual_takeover = 1 WHERE id = ?').run(contact.id);
    logActivity('automation', 'alert', `Sensitive topic detected from ${contact.displayName}. Paused automation and flagged admin.`, contact.id);
  }

  if (plan.flirtEvaluation.isMinorRisk && contact.flirtyModeEnabled) {
    db.prepare(
      'UPDATE contacts SET flirty_mode_enabled = 0, flirt_intensity = 30, flirt_updated_at = ? WHERE id = ?'
    ).run(now, contact.id);
    logActivity('security', 'alert', `Minor-safety guardrail disabled Flirty Mode for ${contact.displayName}.`, contact.id);
  } else if (contact.flirtyModeEnabled && plan.flirtEvaluation.changed) {
    db.prepare(
      'UPDATE contacts SET flirt_intensity = ?, flirt_updated_at = ? WHERE id = ?'
    ).run(plan.flirtEvaluation.nextIntensity, now, contact.id);
    logActivity('ai_decision', 'info', `${contact.displayName}: ${plan.flirtEvaluation.reason}`, contact.id);
  }

  let proposedReply: string | null = null;
  let outgoingMessage: MessageRecord | null = null;
  let aiError: string | undefined;

  if (plan.shouldCallAi) {
    try {
      const trainingInstructions = listTrainingInstructions();
      const generated = await generatePersonalAiReply({
        incomingText: params.incomingText,
        contact: {
          ...contact,
          flirtyModeEnabled: plan.flirtyModeActive,
          flirtIntensity: plan.flirtIntensity,
        },
        personality,
        automation,
        memories,
        recentMessages: [...recentMessages, incomingMsg],
        plan,
        trainingInstructions,
      });
      const rawReply = generated.replyText;
      const bubbles = plan.flirtyModeActive
        ? splitWhatsAppStyleMessages(rawReply)
        : [rawReply.trim()].filter(Boolean);
      proposedReply = bubbles.join('\n');

      if (generated.extractedMemory) {
        const memId = `m-${crypto.randomUUID().slice(0, 8)}`;
        db.prepare(`
          INSERT INTO memories (id, contact_id, memory_type, content, source, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(memId, contact.id, 'discussion', generated.extractedMemory, 'conversation', now, now);
      }

      const outStatus: MessageRecord['status'] =
        plan.action === 'request_approval' ? 'pending_approval' : 'sent';

      if (outStatus === 'sent' && params.deliverViaTelegram && mtprotoService.getStatus().connected) {
        const delayMs = plan.flirtyModeActive
          ? calculateNaturalFlirtDelayMs(contact.flirtResponseDelaySeconds, proposedReply)
          : Math.max(0, plan.delaySeconds) * 1000;
        if (delayMs > 0) {
          await sleep(delayMs);
        }

        const latestContact = getContactById(contact.id);
        if (latestContact && !latestContact.manualTakeover && latestContact.automationAllowed) {
          const toSend = bubbles.length > 0 ? bubbles : [proposedReply];
          for (let i = 0; i < toSend.length; i++) {
            if (i > 0) {
              await sleep(2200 + Math.round(Math.random() * 1400));
            }
            await mtprotoService.sendMessage(
              contact.telegramUserId,
              toSend[i],
              i === 0 ? params.telegramMessageId : undefined
            );
          }
        }
      }

      outgoingMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        contactId: contact.id,
        sender: 'ai',
        content: proposedReply,
        messageType: plan.matchedVoiceClip ? 'voice' : 'text',
        mediaUrl: plan.matchedVoiceClip?.fileUrl || null,
        replyToMessageId: incomingMsg.id,
        status: outStatus,
        decisionAction: plan.action,
        decisionReason: plan.reason,
        detectedLanguage: plan.detectedLanguage,
        matchedVoiceId: plan.matchedVoiceClip?.id ?? null,
        matchedLinkId: plan.matchedLink?.id ?? null,
        matchedProductId: plan.matchedProduct?.id ?? null,
        createdAt: new Date(Date.now() + 50).toISOString(),
      };

      db.prepare(`
        INSERT INTO messages (
          id, contact_id, sender, content, message_type, media_url, reply_to_message_id,
          status, decision_action, decision_reason, detected_language, matched_voice_id,
          matched_link_id, matched_product_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        outgoingMessage.id,
        outgoingMessage.contactId,
        outgoingMessage.sender,
        outgoingMessage.content,
        outgoingMessage.messageType,
        outgoingMessage.mediaUrl,
        outgoingMessage.replyToMessageId,
        outgoingMessage.status,
        outgoingMessage.decisionAction,
        outgoingMessage.decisionReason,
        outgoingMessage.detectedLanguage,
        outgoingMessage.matchedVoiceId,
        outgoingMessage.matchedLinkId,
        outgoingMessage.matchedProductId,
        outgoingMessage.createdAt
      );

      logActivity(
        'ai_decision',
        outStatus === 'pending_approval' ? 'warning' : 'info',
        `${outStatus === 'pending_approval' ? 'Queued assisted reply' : 'Generated reply'} for ${contact.displayName} (${plan.action}, ${plan.detectedLanguage}).`,
        contact.id
      );
    } catch (err) {
      aiError = (err as Error).message;
      logActivity('ai_decision', 'alert', `NVIDIA NIM evaluation failed: ${aiError}`, contact.id);
    }
  } else {
    logActivity('ai_decision', 'info', `Decision Engine: ${plan.action} for ${contact.displayName} — ${plan.reason}`, contact.id);
  }

  return {
    incomingMessage: incomingMsg,
    outgoingMessage,
    aiError,
    evaluation: {
      action: plan.action,
      reason: plan.reason,
      detectedLanguage: plan.detectedLanguage,
      intent: plan.intent,
      urgency: plan.urgency,
      emotionalContext: plan.emotionalContext,
      shouldReply: plan.shouldCallAi && Boolean(proposedReply),
      delaySeconds: plan.delaySeconds,
      flirtyModeActive: plan.flirtyModeActive,
      flirtIntensity: plan.flirtIntensity,
      flirtAdaptationReason: plan.flirtEvaluation.reason,
      proposedReply,
      matchedVoiceClip: plan.matchedVoiceClip,
      matchedLink: plan.matchedLink,
      matchedProduct: plan.matchedProduct,
      usedMemories: memories,
      usedTrainingExamples: plan.scopedTrainingExamples,
      requiresAdminAttention: plan.requiresAdminAttention,
    } as DecisionEvaluationResult & {
      flirtyModeActive: boolean;
      flirtIntensity: number;
      flirtAdaptationReason: string;
    },
  };
}

// Wire real MTProto incoming messages into the pipeline (queued per contact to keep natural spacing)
mtprotoService.registerIncomingHandler(async (payload) => {
  const existing = db
    .prepare('SELECT id FROM contacts WHERE telegram_user_id = ?')
    .get(payload.telegramUserId) as { id: string } | undefined;

  let contactId = existing?.id;
  if (!contactId) {
    contactId = `c-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO contacts (
        id, telegram_user_id, display_name, username, phone, relationship_category,
        language_override, automation_allowed, manual_takeover, custom_rule_action,
        reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at,
        flirty_mode_enabled, flirt_intensity, flirt_response_delay_seconds, flirt_updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      contactId,
      payload.telegramUserId,
      payload.senderName,
      payload.senderUsername,
      'Hidden',
      'New Contact',
      'auto',
      1,
      0,
      'auto',
      8,
      0,
      null,
      'Auto-created from incoming MTProto private chat.',
      new Date().toISOString(),
      0,
      30,
      15,
      null
    );
  }

  const prevTask = contactPipelineQueues.get(contactId) || Promise.resolve();
  const nextTask = prevTask
    .catch(() => {})
    .then(() =>
      processIncomingMessagePipeline({
        contactId: contactId!,
        incomingText: payload.text,
        telegramMessageId: payload.telegramMessageId,
        deliverViaTelegram: true,
      }).then(() => {})
    );
  contactPipelineQueues.set(contactId, nextTask);
  await nextTask;
});

// ======================== API ROUTES ========================

app.get('/api/dashboard', (_req, res) => {
  const contacts = listContacts();
  const messages = listMessages();
  const promoHist = listPromotionHistory();
  const weekAgo = Date.now() - 1000 * 60 * 60 * 24 * 7;

  const receivedCount = db.prepare("SELECT COUNT(*) as c FROM messages WHERE sender = 'contact'").get() as { c: number };
  const sentCount = db.prepare("SELECT COUNT(*) as c FROM messages WHERE sender != 'contact' AND status = 'sent'").get() as { c: number };
  const pendingCount = db.prepare("SELECT COUNT(*) as c FROM messages WHERE status = 'pending_approval'").get() as { c: number };

  res.json({
    telegram: mtprotoService.getStatus(),
    automation: getAutomationConfig(),
    personality: getPersonalityConfig(),
    metrics: {
      totalConversations: contacts.length,
      activeContacts: contacts.filter((c) => c.automationAllowed && !c.manualTakeover).length,
      messagesReceived: receivedCount.c,
      messagesSent: sentCount.c,
      pendingApprovals: pendingCount.c,
      weeklyPromotionsSent: promoHist.filter((p) => new Date(p.createdAt).getTime() >= weekAgo).length,
    },
    recentMessages: messages.slice(0, 12),
    pendingQueue: db
      .prepare(`
        SELECT m.*, c.display_name as contact_name, c.relationship_category as relationship_category
        FROM messages m
        JOIN contacts c ON m.contact_id = c.id
        WHERE m.status = 'pending_approval'
        ORDER BY m.created_at DESC
      `)
      .all(),
    activityLogs: listActivityLogs(25),
    contacts,
    trainingInstructionsCount: listTrainingInstructions().filter((i) => i.active).length,
  });
});

// Operating Mode & Emergency Stop Automation
app.put('/api/automation', (req, res) => {
  const updated = updateAutomationConfig(req.body);
  logActivity(
    'automation',
    updated.emergencyStopped ? 'alert' : 'info',
    updated.emergencyStopped
      ? 'STOP AUTOMATION activated: all automated replies halted.'
      : `Automation updated: Mode=${updated.operatingMode}, Model=${updated.activeAiModel}.`
  );
  res.json(updated);
});

app.post('/api/automation/stop', (_req, res) => {
  const updated = updateAutomationConfig({
    emergencyStopped: true,
    operatingMode: 'manual',
  });
  logActivity('automation', 'alert', 'Emergency STOP AUTOMATION triggered — switched immediately to Manual Mode.');
  res.json(updated);
});

app.post('/api/automation/resume', (req, res) => {
  const mode = req.body?.operatingMode === 'autonomous' ? 'autonomous' : 'assisted';
  const updated = updateAutomationConfig({
    emergencyStopped: false,
    operatingMode: mode,
  });
  logActivity('automation', 'info', `Automation resumed in ${mode} mode.`);
  res.json(updated);
});

// Personality Settings
app.get('/api/personality', (_req, res) => {
  res.json(getPersonalityConfig());
});

app.put('/api/personality', (req, res) => {
  const patch = { ...req.body };
  if (typeof patch.personaName === 'string') {
    const cleanName = patch.personaName.trim();
    if (!cleanName) {
      return res.status(400).json({ error: 'Assistant name cannot be empty.' });
    }
    patch.personaName = cleanName;
  }
  const updated = updatePersonalityConfig(patch);
  logActivity('training', 'info', `Personality updated: ${updated.personaName} (${updated.gender}, ${updated.language}).`);
  res.json(updated);
});

app.post('/api/personality/reset', (_req, res) => {
  const updated = resetPersonalityToDefault();
  logActivity('training', 'info', `Personality reset to default (${updated.personaName}).`);
  res.json(updated);
});

app.post('/api/personality/restore-name', (_req, res) => {
  const updated = restoreDefaultAssistantName();
  logActivity('training', 'info', `Assistant name restored to default (${updated.personaName}).`);
  res.json(updated);
});

// ChatGPT-style "Train Your Assistant" Conversational Training & Instructions
app.get('/api/training-assistant', (_req, res) => {
  res.json({
    chatMessages: listTrainingChatMessages(),
    instructions: listTrainingInstructions(),
    personality: getPersonalityConfig(),
  });
});

app.post('/api/training-assistant/chat', async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ error: 'Please type a training message or instruction.' });
    }

    let personality = getPersonalityConfig();
    const automation = getAutomationConfig();
    const existingInstructions = listTrainingInstructions();
    const history = listTrainingChatMessages();

    const userMsg = addTrainingChatMessage('user', message, []);
    const turn = await runConversationalTrainingTurn({
      userMessage: message,
      history,
      personality,
      existingInstructions,
      automation,
    });

    const createdIds: string[] = [];
    for (const item of turn.extractedInstructions) {
      const created = addTrainingInstruction(item.instruction, item.category, userMsg.id);
      createdIds.push(created.id);
    }

    if (createdIds.length > 0) {
      db.prepare('UPDATE training_chat_messages SET extracted_instruction_ids = ? WHERE id = ?').run(
        JSON.stringify(createdIds),
        userMsg.id
      );
    }

    if (turn.suggestedName && turn.suggestedName !== personality.personaName) {
      personality = updatePersonalityConfig({ personaName: turn.suggestedName });
      logActivity('training', 'info', `Renamed assistant via training chat to ${personality.personaName}.`);
    }

    addTrainingChatMessage('assistant', turn.assistantReply, createdIds);
    if (createdIds.length > 0) {
      logActivity(
        'training',
        'info',
        `Saved ${createdIds.length} custom training instruction(s) from Train Your Assistant chat.`
      );
    }

    res.json({
      chatMessages: listTrainingChatMessages(),
      instructions: listTrainingInstructions(),
      personality,
      engineUsed: turn.engineUsed,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/training-assistant/instructions', (req, res) => {
  const instruction = String(req.body?.instruction || '').trim();
  const category = (req.body?.category || 'behaviour') as TrainingInstruction['category'];
  if (!instruction) {
    return res.status(400).json({ error: 'Instruction text is required.' });
  }
  addTrainingInstruction(instruction, category, null);
  logActivity('training', 'info', 'Added manual custom training instruction.');
  res.status(201).json(listTrainingInstructions());
});

app.put('/api/training-assistant/instructions/:id', (req, res) => {
  const updated = updateTrainingInstruction(req.params.id, {
    instruction: typeof req.body?.instruction === 'string' ? req.body.instruction : undefined,
    category: req.body?.category,
    active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
  });
  if (!updated) {
    return res.status(404).json({ error: 'Training instruction not found.' });
  }
  logActivity('training', 'info', `Updated training instruction (${updated.id}).`);
  res.json(listTrainingInstructions());
});

app.delete('/api/training-assistant/instructions/:id', (req, res) => {
  deleteTrainingInstruction(req.params.id);
  logActivity('training', 'info', `Deleted training instruction (${req.params.id}).`);
  res.json(listTrainingInstructions());
});

app.post('/api/training-assistant/reset', (req, res) => {
  const clearInstructions = req.body?.clearInstructions !== false;
  const clearChat = req.body?.clearChat !== false;
  const personality = getPersonalityConfig();

  if (clearInstructions) {
    resetTrainingInstructions();
  }
  if (clearChat) {
    clearTrainingChatMessages(personality.personaName);
  }
  logActivity('training', 'info', 'Reset conversational training instructions/session.');
  res.json({
    chatMessages: listTrainingChatMessages(),
    instructions: listTrainingInstructions(),
    personality,
  });
});

// Telegram MTProto Authentication & Session Control
app.get('/api/telegram/status', (_req, res) => {
  res.json(mtprotoService.getStatus());
});

app.post('/api/telegram/auth/start', async (req, res) => {
  try {
    const { apiId, apiHash, phoneNumber } = req.body;
    const status = await mtprotoService.startPhoneAuth(String(apiId || ''), String(apiHash || ''), String(phoneNumber || ''));
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/telegram/auth/verify-code', async (req, res) => {
  try {
    const { code } = req.body;
    const status = await mtprotoService.verifyCode(String(code || ''));
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/telegram/auth/verify-password', async (req, res) => {
  try {
    const { password } = req.body;
    const status = await mtprotoService.verifyTwoFactorPassword(String(password || ''));
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/telegram/reconnect', async (_req, res) => {
  try {
    const status = await mtprotoService.reconnectSavedSession();
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/telegram/disconnect', async (req, res) => {
  try {
    const revoke = req.body?.revokeSession !== false;
    const status = await mtprotoService.disconnect(revoke);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Training Centre
app.get('/api/training', (_req, res) => {
  res.json(listTrainingExamples());
});

app.post('/api/training', (req, res) => {
  const { exampleType, inputText, originalAiReply, preferredReply, scope, scopeTarget } = req.body;
  if (!inputText?.trim() || !preferredReply?.trim()) {
    return res.status(400).json({ error: 'Input text and preferred reply/instruction are required.' });
  }
  const id = `tr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO training_examples (id, example_type, input_text, original_ai_reply, preferred_reply, scope, scope_target, approved, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    exampleType || 'qa_pair',
    inputText.trim(),
    originalAiReply ? String(originalAiReply).trim() : null,
    preferredReply.trim(),
    scope || 'global',
    scopeTarget || 'all',
    1,
    now
  );
  logActivity('training', 'info', `Added ${exampleType || 'training'} example scoped to ${scope || 'global'}.`);
  res.status(201).json(listTrainingExamples());
});

app.delete('/api/training/:id', (req, res) => {
  db.prepare('DELETE FROM training_examples WHERE id = ?').run(req.params.id);
  logActivity('training', 'info', `Removed training example ${req.params.id}.`);
  res.json(listTrainingExamples());
});

app.post('/api/training/analyze', upload.single('screenshot'), async (req, res) => {
  try {
    const rawText = String(req.body?.rawText || '');
    let imageBase64: string | undefined;
    let imageMimeType: string | undefined;

    if (req.file) {
      const buf = fs.readFileSync(req.file.path);
      imageBase64 = buf.toString('base64');
      imageMimeType = req.file.mimetype;
    }

    if (!rawText.trim() && !imageBase64) {
      return res.status(400).json({ error: 'Provide conversation text/export or upload a screenshot image.' });
    }

    const automation = getAutomationConfig();
    const analysis = await analyzeTrainingMaterial({
      rawText,
      imageBase64,
      imageMimeType,
      modelName: automation.activeAiModel,
      baseUrl: automation.aiBaseUrl,
    });
    res.json(analysis);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.get('/api/ai/models', async (_req, res) => {
  const automation = getAutomationConfig();
  const status = await listNvidiaModels(automation.aiBaseUrl);
  res.json(status);
});

// Contacts & Isolated Memories
app.get('/api/contacts', (_req, res) => {
  res.json(listContacts());
});

app.post('/api/contacts', (req, res) => {
  const { displayName, username, phone, relationshipCategory, languageOverride, notes } = req.body;
  if (!displayName?.trim()) {
    return res.status(400).json({ error: 'Contact display name is required.' });
  }
  const id = `c-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO contacts (
      id, telegram_user_id, display_name, username, phone, relationship_category,
      language_override, automation_allowed, manual_takeover, custom_rule_action,
      reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    `tg_${Math.floor(1000000 + Math.random() * 8999999)}`,
    displayName.trim(),
    username?.trim() || '',
    phone?.trim() || '',
    relationshipCategory || 'New Contact',
    languageOverride || 'inherit',
    1,
    0,
    'auto',
    8,
    1,
    null,
    notes?.trim() || '',
    now
  );
  logActivity('telegram', 'info', `Added authorised contact ${displayName.trim()}.`, id);
  res.status(201).json(listContacts());
});

app.put('/api/contacts/:id', (req, res) => {
  try {
    const existing = getContactById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Contact not found.' });
    const next = { ...existing, ...req.body };

    const flirtToggled =
      req.body?.flirtyModeEnabled !== undefined &&
      Boolean(req.body.flirtyModeEnabled) !== existing.flirtyModeEnabled;
    const flirtFieldTouched =
      req.body?.flirtyModeEnabled !== undefined ||
      req.body?.flirtIntensity !== undefined ||
      req.body?.flirtResponseDelaySeconds !== undefined;

    const nextFlirtEnabled = Boolean(next.flirtyModeEnabled);
    const nextFlirtIntensity = clampFlirtIntensity(next.flirtIntensity);
    const nextFlirtDelay = clampFlirtDelay(next.flirtResponseDelaySeconds);
    const nextFlirtUpdatedAt = flirtFieldTouched
      ? new Date().toISOString()
      : existing.flirtUpdatedAt;

    db.prepare(`
      UPDATE contacts SET
        display_name = ?, username = ?, relationship_category = ?, language_override = ?,
        automation_allowed = ?, manual_takeover = ?, custom_rule_action = ?,
        reply_delay_seconds = ?, promotional_opt_in = ?, notes = ?,
        flirty_mode_enabled = ?, flirt_intensity = ?, flirt_response_delay_seconds = ?, flirt_updated_at = ?
      WHERE id = ?
    `).run(
      next.displayName,
      next.username,
      next.relationshipCategory,
      next.languageOverride,
      next.automationAllowed ? 1 : 0,
      next.manualTakeover ? 1 : 0,
      next.customRuleAction,
      Number(next.replyDelaySeconds),
      next.promotionalOptIn ? 1 : 0,
      next.notes,
      nextFlirtEnabled ? 1 : 0,
      nextFlirtIntensity,
      nextFlirtDelay,
      nextFlirtUpdatedAt,
      req.params.id
    );

    if (flirtToggled) {
      logActivity(
        'automation',
        'info',
        `❤️ Flirty Mode turned ${nextFlirtEnabled ? 'ON' : 'OFF'} for ${next.displayName} (Intensity: ${nextFlirtIntensity}%, Min Delay: ${nextFlirtDelay}s).`,
        req.params.id
      );
    } else if (flirtFieldTouched) {
      logActivity(
        'automation',
        'info',
        `Updated Flirty Mode settings for ${next.displayName}: ${nextFlirtEnabled ? 'ON' : 'OFF'}, Intensity ${nextFlirtIntensity}%, Delay ${nextFlirtDelay}s.`,
        req.params.id
      );
    } else {
      logActivity('automation', 'info', `Updated settings for ${next.displayName}.`, req.params.id);
    }

    res.json(getContactById(req.params.id));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/contacts/:id/memories', (req, res) => {
  res.json(listMemoriesForContact(req.params.id));
});

app.post('/api/contacts/:id/memories', (req, res) => {
  const { memoryType, content } = req.body;
  if (!content?.trim()) {
    return res.status(400).json({ error: 'Memory content is required.' });
  }
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO memories (id, contact_id, memory_type, content, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    `m-${crypto.randomUUID().slice(0, 8)}`,
    req.params.id,
    memoryType || 'personal_detail',
    content.trim(),
    'admin',
    now,
    now
  );
  res.status(201).json(listMemoriesForContact(req.params.id));
});

app.put('/api/memories/:id', (req, res) => {
  const { content, memoryType } = req.body;
  db.prepare('UPDATE memories SET content = ?, memory_type = ?, updated_at = ? WHERE id = ?').run(
    String(content || '').trim(),
    String(memoryType || 'personal_detail'),
    new Date().toISOString(),
    req.params.id
  );
  res.json({ ok: true });
});

app.delete('/api/memories/:id', (req, res) => {
  db.prepare('DELETE FROM memories WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Voice Library
app.get('/api/voices', (_req, res) => {
  res.json(listVoiceClips());
});

app.post('/api/voices', upload.single('audio'), (req, res) => {
  const { label, category, situationalTags, transcript, genderMatch, language, durationSeconds } = req.body;
  if (!label?.trim() || !transcript?.trim()) {
    return res.status(400).json({ error: 'Voice label and transcript are required.' });
  }
  const fileUrl = req.file ? `/uploads/${req.file.filename}` : '';
  db.prepare(`
    INSERT INTO voice_clips (id, label, category, situational_tags, transcript, gender_match, language, file_url, duration_seconds, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `v-${crypto.randomUUID().slice(0, 8)}`,
    label.trim(),
    category || 'General responses',
    situationalTags?.trim() || '',
    transcript.trim(),
    genderMatch || 'any',
    language || 'hinglish',
    fileUrl,
    Number(durationSeconds) || 5,
    new Date().toISOString()
  );
  res.status(201).json(listVoiceClips());
});

app.delete('/api/voices/:id', (req, res) => {
  db.prepare('DELETE FROM voice_clips WHERE id = ?').run(req.params.id);
  res.json(listVoiceClips());
});

// Smart Link Library
app.get('/api/links', (_req, res) => {
  res.json(listLinks());
});

app.post('/api/links', (req, res) => {
  const { title, category, url, description, triggerKeywords } = req.body;
  if (!title?.trim() || !url?.trim()) {
    return res.status(400).json({ error: 'Title and valid URL are required.' });
  }
  db.prepare(`
    INSERT INTO link_resources (id, title, category, url, description, trigger_keywords, approved, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `l-${crypto.randomUUID().slice(0, 8)}`,
    title.trim(),
    category || 'Website',
    url.trim(),
    description?.trim() || '',
    triggerKeywords?.trim() || '',
    1,
    new Date().toISOString()
  );
  res.status(201).json(listLinks());
});

app.delete('/api/links/:id', (req, res) => {
  db.prepare('DELETE FROM link_resources WHERE id = ?').run(req.params.id);
  res.json(listLinks());
});

// Products & Weekly Promotions
app.get('/api/products', (_req, res) => {
  res.json({
    products: listProducts(),
    settings: getWeeklyPromotionSettings(),
    history: listPromotionHistory(),
  });
});

app.post('/api/products', (req, res) => {
  const p = req.body;
  if (!p.name?.trim() || !p.price?.trim()) {
    return res.status(400).json({ error: 'Product name and price are required.' });
  }
  db.prepare(`
    INSERT INTO products (id, name, image_url, description, price, website, purchase_link, features, benefits, target_audience, promotional_offer, faqs, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `p-${crypto.randomUUID().slice(0, 8)}`,
    p.name.trim(),
    p.imageUrl?.trim() || '',
    p.description?.trim() || '',
    p.price.trim(),
    p.website?.trim() || '',
    p.purchaseLink?.trim() || '',
    p.features?.trim() || '',
    p.benefits?.trim() || '',
    p.targetAudience?.trim() || '',
    p.promotionalOffer?.trim() || '',
    p.faqs?.trim() || '',
    p.active !== false ? 1 : 0,
    new Date().toISOString()
  );
  res.status(201).json(listProducts());
});

app.put('/api/products/:id', (req, res) => {
  const p = req.body;
  db.prepare(`
    UPDATE products SET
      name = ?, description = ?, price = ?, website = ?, purchase_link = ?,
      features = ?, benefits = ?, target_audience = ?, promotional_offer = ?,
      faqs = ?, active = ?
    WHERE id = ?
  `).run(
    p.name,
    p.description,
    p.price,
    p.website,
    p.purchaseLink,
    p.features,
    p.benefits,
    p.targetAudience,
    p.promotionalOffer,
    p.faqs,
    p.active ? 1 : 0,
    req.params.id
  );
  res.json(listProducts());
});

app.delete('/api/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json(listProducts());
});

app.put('/api/promotions/settings', (req, res) => {
  const s = req.body;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE weekly_promotion_settings SET
      enabled = ?, frequency = ?, preferred_day = ?, preferred_time = ?,
      selected_product_ids = ?, eligible_categories = ?, promotion_message_template = ?, updated_at = ?
    WHERE id = 1
  `).run(
    s.enabled ? 1 : 0,
    s.frequency || 'once_per_week',
    s.preferredDay || 'Wednesday',
    s.preferredTime || '11:00',
    JSON.stringify(s.selectedProductIds || []),
    JSON.stringify(s.eligibleCategories || []),
    s.promotionMessageTemplate || '',
    now
  );
  logActivity('promotion', 'info', `Weekly promotion settings updated (${s.frequency || 'once_per_week'}, ${s.preferredDay}).`);
  res.json(getWeeklyPromotionSettings());
});

// Conversations, Manual Reply, Approval Queue & Live Pipeline Evaluation
app.get('/api/conversations/:contactId', (req, res) => {
  const contact = getContactById(req.params.contactId);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  res.json({
    contact,
    messages: listMessages(contact.id),
    memories: listMemoriesForContact(contact.id),
  });
});

app.post('/api/conversations/:contactId/manual-reply', async (req, res) => {
  const contact = getContactById(req.params.contactId);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Message content cannot be empty.' });

  const now = new Date().toISOString();
  const msgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
  if (mtprotoService.getStatus().connected) {
    await mtprotoService.sendMessage(contact.telegramUserId, content);
  }
  db.prepare(`
    INSERT INTO messages (
      id, contact_id, sender, content, message_type, media_url, reply_to_message_id,
      status, decision_action, decision_reason, detected_language, matched_voice_id,
      matched_link_id, matched_product_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(msgId, contact.id, 'owner', content, 'text', null, null, 'sent', 'transfer_manual', 'Sent manually by account owner.', null, null, null, null, now);
  db.prepare('UPDATE contacts SET last_message_at = ? WHERE id = ?').run(now, contact.id);
  logActivity('telegram', 'info', `Owner sent manual reply to ${contact.displayName}.`, contact.id);
  res.json(listMessages(contact.id));
});

app.post('/api/messages/:id/approve', async (req, res) => {
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!row) return res.status(404).json({ error: 'Message not found.' });

  const contact = getContactById(String(row.contact_id));
  const editedContent = req.body?.editedContent ? String(req.body.editedContent).trim() : String(row.content);
  const saveAsTraining = Boolean(req.body?.saveAsTraining);
  const scope = req.body?.scope || 'contact';

  if (contact && mtprotoService.getStatus().connected) {
    await mtprotoService.sendMessage(contact.telegramUserId, editedContent);
  }

  db.prepare("UPDATE messages SET content = ?, status = 'sent' WHERE id = ?").run(editedContent, req.params.id);

  if (saveAsTraining && contact) {
    const replyToId = row.reply_to_message_id ? String(row.reply_to_message_id) : null;
    const promptRow = replyToId
      ? (db.prepare('SELECT content FROM messages WHERE id = ?').get(replyToId) as { content: string } | undefined)
      : undefined;
    db.prepare(`
      INSERT INTO training_examples (id, example_type, input_text, original_ai_reply, preferred_reply, scope, scope_target, approved, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `tr-${crypto.randomUUID().slice(0, 8)}`,
      'correction',
      promptRow?.content || 'Incoming message',
      String(row.content),
      editedContent,
      scope,
      scope === 'contact' ? contact.id : scope === 'category' ? contact.relationshipCategory : 'all',
      1,
      new Date().toISOString()
    );
    logActivity('training', 'info', `Saved corrected reply for ${contact.displayName} (scope: ${scope}).`, contact.id);
  }

  logActivity('ai_decision', 'info', `Approved and sent reply to ${contact?.displayName || 'contact'}.`, contact?.id || null);
  res.json({ ok: true });
});

app.post('/api/messages/:id/reject', (req, res) => {
  db.prepare("UPDATE messages SET status = 'blocked' WHERE id = ?").run(req.params.id);
  logActivity('ai_decision', 'info', `Rejected pending AI draft ${req.params.id}.`);
  res.json({ ok: true });
});

app.post('/api/conversations/:contactId/simulate', async (req, res) => {
  try {
    const incomingText = String(req.body?.incomingText || '').trim();
    if (!incomingText) {
      return res.status(400).json({ error: 'Incoming message text is required.' });
    }
    const result = await processIncomingMessagePipeline({
      contactId: req.params.contactId,
      incomingText,
      messageType: req.body?.messageType || 'text',
      deliverViaTelegram: false,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: process.env.NODE_ENV || 'development' });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Vite / Static Serving Setup
async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.resolve(distPath, 'index.html');
  const hasDistBuild = fs.existsSync(distIndexPath);
  const isRender = process.env.RENDER === 'true' || Boolean(process.env.RENDER_EXTERNAL_URL);
  const useProductionAssets =
    process.env.NODE_ENV === 'production' ||
    isRender ||
    (isStartScript && hasDistBuild);

  if (!useProductionAssets) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (hasDistBuild) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  } else {
    app.get('*', (_req, res) => {
      res
        .status(503)
        .send('Production bundle not found (dist/index.html missing). Run "npm run build" before starting.');
    });
  }

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled async rejection:', reason);
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Personal AI server running on http://0.0.0.0:${PORT}`);
    mtprotoService.restoreSessionOnBoot().catch(() => {});
  });

  server.on('error', (err) => {
    console.error('Server listen error:', err);
    process.exit(1);
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 5000);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }
    Promise.resolve()
      .then(() => mtprotoService.shutdown())
      .finally(() => {
        server.close(() => {
          clearTimeout(forceTimer);
          process.exit(0);
        });
      });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer();
