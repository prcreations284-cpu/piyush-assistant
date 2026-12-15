import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import {
  analyzeTrainingMaterial,
  generateLlmConversationSummary,
  generatePersonalAiReply,
  listNvidiaModels,
  runContactAiGuideTurn,
  runConversationalTrainingTurn,
} from './server/ai/nvidiaEngine.ts';
import {
  addContactAiGuideMessage,
  addContactAiInstruction,
  addTrainingChatMessage,
  addTrainingInstruction,
  clearContactAiGuideMessages,
  clearContactAiInstructions,
  clearTrainingChatMessages,
  createDatabaseBackup,
  db,
  deleteContactAiInstruction,
  deleteTrainingInstruction,
  extractAndSaveMemoriesFromMessage,
  getActiveAccountScopeId,
  getAutomationConfig,
  getContactById,
  getConversationSummary,
  getDatabaseStorageInfo,
  getPendingQueueSummaryFromDb,
  getPersonalityConfig,
  getPortalAuthStatus,
  getUploadDir,
  getWeeklyPromotionSettings,
  initDatabase,
  listActivityLogs,
  listContactAiGuideMessages,
  listContactAiInstructions,
  listContacts,
  listLinks,
  listMemoriesForContact,
  listMessages,
  listMessagesForAccount,
  listProducts,
  listPromotionHistory,
  listTrainingChatMessages,
  listTrainingExamples,
  listTrainingInstructions,
  listVoiceClips,
  logActivity,
  markContactMessagesRead,
  markMessagesProcessingStatus,
  refreshDeterministicConversationSummary,
  resetPersonalityToDefault,
  resetTrainingInstructions,
  restoreDefaultAssistantName,
  revokePortalSession,
  startPeriodicDatabaseBackups,
  stopPeriodicDatabaseBackups,
  updateAutomationConfig,
  updateContactAiInstruction,
  updatePersonalityConfig,
  updateTrainingInstruction,
  upsertConversationSummary,
  upsertMemoryForContact,
  upsertTelegramSyncedMessage,
} from './server/db.ts';
import { evaluateDecisionContext } from './server/engine/decisionEngine.ts';
import {
  calculateNaturalFlirtDelayMs,
  clampFlirtDelay,
  clampFlirtIntensity,
  splitWhatsAppStyleMessages,
} from './server/engine/flirtyMode.ts';
import {
  identifyUnansweredIncomingBursts,
  parseTelegramFloodWaitSeconds,
} from './server/engine/pendingProcessor.ts';
import { mtprotoService } from './server/telegram/mtprotoService.ts';
import type {
  ContactAiInstruction,
  ConversationSummaryRecord,
  DecisionEvaluationResult,
  MessageRecord,
  TrainingInstruction,
} from './server/types.ts';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const contactPipelineQueues = new Map<string, Promise<void>>();
const PORTAL_COOKIE_NAME = 'sakshi_portal_session';

initDatabase();
startPeriodicDatabaseBackups();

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

// Helper: Extract portal session token from Bearer header or cookie
function extractPortalToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader === 'string' && cookieHeader.length > 0) {
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      if (k === PORTAL_COOKIE_NAME) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
  }
  return null;
}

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
  if (entry.count > 360) {
    return res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly before retrying.' });
  }
  return next();
});

// Open portal access: no API login gate required

// Serve uploaded voice clips / avatars safely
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

// Helper: Check hourly reply rate limit
function countRepliesSentLastHour(): number {
  const oneHourAgo = new Date(Date.now() - 1000 * 60 * 60).toISOString();
  const row = db
    .prepare("SELECT COUNT(*) as c FROM messages WHERE sender = 'ai' AND status = 'sent' AND created_at >= ?")
    .get(oneHourAgo) as { c: number };
  return row.c;
}

// Helper: Process an incoming message (either from real MTProto, Pending Sweep, or Conversation Simulator)
async function processIncomingMessagePipeline(params: {
  contactId: string;
  incomingText: string;
  messageType?: MessageRecord['messageType'];
  telegramMessageId?: number;
  deliverViaTelegram?: boolean;
  existingIncomingMessageIds?: string[];
  existingIncomingMessage?: MessageRecord;
  skipDelay?: boolean;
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

  // Prevent duplicate reply if this exact Telegram message ID was already replied
  if (params.telegramMessageId && !params.existingIncomingMessage) {
    const existingTgRow = db
      .prepare('SELECT * FROM messages WHERE contact_id = ? AND telegram_message_id = ?')
      .get(contact.id, params.telegramMessageId) as Record<string, unknown> | undefined;
    if (existingTgRow && String(existingTgRow.processing_status) === 'replied') {
      const personality = getPersonalityConfig();
      const automation = getAutomationConfig();
      const memories = listMemoriesForContact(contact.id);
      const plan = evaluateDecisionContext({
        incomingText: params.incomingText,
        contact,
        personality,
        automation,
        memories,
        trainingExamples: [],
        voiceClips: [],
        links: [],
        products: [],
        promotionSettings: getWeeklyPromotionSettings(),
      });
      return {
        incomingMessage: {
          id: String(existingTgRow.id),
          contactId: contact.id,
          accountTelegramId: contact.accountTelegramId,
          conversationId: contact.conversationId,
          direction: 'incoming',
          sender: 'contact',
          content: String(existingTgRow.content),
          messageType: existingTgRow.message_type as MessageRecord['messageType'],
          mediaUrl: null,
          replyToMessageId: null,
          status: 'received',
          decisionAction: 'ignore',
          decisionReason: 'Duplicate Telegram message ID already processed.',
          detectedLanguage: plan.detectedLanguage,
          matchedVoiceId: null,
          matchedLinkId: null,
          matchedProductId: null,
          telegramMessageId: params.telegramMessageId,
          readStatus: 'read',
          processingStatus: 'replied',
          processingError: null,
          replyAttempts: Number(existingTgRow.reply_attempts || 1),
          createdAt: String(existingTgRow.created_at),
        },
        outgoingMessage: null,
        evaluation: {
          action: 'ignore',
          reason: 'Duplicate Telegram message ID already replied.',
          detectedLanguage: plan.detectedLanguage,
          intent: plan.intent,
          urgency: plan.urgency,
          emotionalContext: plan.emotionalContext,
          shouldReply: false,
          delaySeconds: 0,
          proposedReply: null,
          matchedVoiceClip: null,
          matchedLink: null,
          matchedProduct: null,
          usedMemories: memories,
          usedTrainingExamples: [],
          requiresAdminAttention: false,
        },
      };
    }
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
  const contactInstructions = listContactAiInstructions(contact.id);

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
  let incomingMsg: MessageRecord;
  const coveredIncomingIds = [...(params.existingIncomingMessageIds || [])];

  if (params.existingIncomingMessage) {
    incomingMsg = params.existingIncomingMessage;
    if (!coveredIncomingIds.includes(incomingMsg.id)) {
      coveredIncomingIds.push(incomingMsg.id);
    }
    markMessagesProcessingStatus(coveredIncomingIds, 'processing', null, false);
  } else {
    incomingMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      contactId: contact.id,
      accountTelegramId: contact.accountTelegramId || 'default',
      conversationId: contact.conversationId || contact.telegramUserId,
      direction: 'incoming',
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
      telegramMessageId: params.telegramMessageId ?? null,
      readStatus: params.deliverViaTelegram ? 'unread' : 'read',
      processingStatus: plan.shouldCallAi ? 'processing' : 'skipped',
      processingError: null,
      replyAttempts: 0,
      createdAt: now,
    };

    db.prepare(`
      INSERT INTO messages (
        id, contact_id, account_telegram_id, conversation_id, direction,
        sender, content, message_type, media_url, reply_to_message_id,
        status, decision_action, decision_reason, detected_language, matched_voice_id,
        matched_link_id, matched_product_id, telegram_message_id, read_status,
        processing_status, processing_error, reply_attempts, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      incomingMsg.id,
      incomingMsg.contactId,
      incomingMsg.accountTelegramId || 'default',
      incomingMsg.conversationId || contact.telegramUserId,
      'incoming',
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
      incomingMsg.telegramMessageId,
      incomingMsg.readStatus,
      incomingMsg.processingStatus,
      incomingMsg.processingError,
      incomingMsg.replyAttempts,
      incomingMsg.createdAt
    );

    coveredIncomingIds.push(incomingMsg.id);
    db.prepare('UPDATE contacts SET last_message_at = ?, last_message_preview = ? WHERE id = ?').run(
      now,
      params.incomingText.slice(0, 160),
      contact.id
    );
  }

  // Always extract durable personal facts/interests/questions permanently into SQLite
  extractAndSaveMemoriesFromMessage(contact.id, params.incomingText, 'contact');
  const refreshedMemories = listMemoriesForContact(contact.id);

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
    if (
      params.deliverViaTelegram &&
      plan.action !== 'request_approval' &&
      countRepliesSentLastHour() >= Math.max(1, automation.maxRepliesPerHour)
    ) {
      const rateMsg = `Hourly rate limit (${automation.maxRepliesPerHour}/hr) reached; queued for retry.`;
      markMessagesProcessingStatus(coveredIncomingIds, 'failed', rateMsg, true);
      logActivity('automation', 'warning', `${contact.displayName}: ${rateMsg}`, contact.id);
      aiError = rateMsg;
    } else {
      try {
        const trainingInstructions = listTrainingInstructions();
        const threadContext = params.existingIncomingMessage
          ? recentMessages
          : [...recentMessages, incomingMsg];
        const conversationSummary = getConversationSummary(contact.id);

        const generated = await generatePersonalAiReply({
          incomingText: params.incomingText,
          contact: {
            ...contact,
            flirtyModeEnabled: plan.flirtyModeActive,
            flirtIntensity: plan.flirtIntensity,
          },
          personality,
          automation,
          memories: refreshedMemories,
          recentMessages: threadContext,
          plan,
          trainingInstructions,
          contactInstructions,
          conversationSummary,
        });
        const rawReply = generated.replyText;
        const bubbles = plan.flirtyModeActive
          ? splitWhatsAppStyleMessages(rawReply)
          : [rawReply.trim()].filter(Boolean);
        proposedReply = bubbles.join('\n');

        for (const memItem of generated.extractedMemories || []) {
          upsertMemoryForContact(contact.id, memItem.memoryType, memItem.content, 'conversation');
        }
        if (generated.extractedMemory) {
          upsertMemoryForContact(contact.id, 'discussion', generated.extractedMemory, 'conversation');
        }
        extractAndSaveMemoriesFromMessage(contact.id, proposedReply, 'ai');

        const outStatus: MessageRecord['status'] =
          plan.action === 'request_approval' ? 'pending_approval' : 'sent';

        let sentTelegramMsgId: number | null = null;
        let delivered = true;

        if (outStatus === 'sent' && params.deliverViaTelegram && mtprotoService.getStatus().connected) {
          if (!params.skipDelay) {
            const delayMs = plan.flirtyModeActive
              ? calculateNaturalFlirtDelayMs(contact.flirtResponseDelaySeconds, proposedReply)
              : Math.max(0, plan.delaySeconds) * 1000;
            if (delayMs > 0) {
              await sleep(delayMs);
            }
          }

          const latestContact = getContactById(contact.id);
          if (latestContact && !latestContact.manualTakeover && latestContact.automationAllowed) {
            const toSend = bubbles.length > 0 ? bubbles : [proposedReply];
            for (let i = 0; i < toSend.length; i++) {
              if (i > 0) {
                await sleep(2200 + Math.round(Math.random() * 1400));
              }
              const sendRes = await mtprotoService.sendMessage(
                contact.telegramUserId,
                toSend[i],
                i === 0 ? params.telegramMessageId : undefined
              );
              if (i === 0 && sendRes.telegramMessageId) {
                sentTelegramMsgId = sendRes.telegramMessageId;
              }
              if (!sendRes.sent) {
                delivered = false;
              }
            }
          } else {
            delivered = false;
          }
        }

        if (!delivered && params.deliverViaTelegram && outStatus === 'sent') {
          markMessagesProcessingStatus(
            coveredIncomingIds,
            'failed',
            'Telegram MTProto client unavailable or manual takeover active during send.',
            true
          );
        } else {
          const outTime = new Date(Date.now() + 50).toISOString();
          outgoingMessage = {
            id: `msg-${crypto.randomUUID().slice(0, 8)}`,
            contactId: contact.id,
            accountTelegramId: contact.accountTelegramId || 'default',
            conversationId: contact.conversationId || contact.telegramUserId,
            direction: 'outgoing',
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
            telegramMessageId: sentTelegramMsgId,
            readStatus: 'read',
            processingStatus: outStatus === 'pending_approval' ? 'pending' : 'replied',
            processingError: null,
            replyAttempts: 0,
            createdAt: outTime,
          };

          db.prepare(`
            INSERT INTO messages (
              id, contact_id, account_telegram_id, conversation_id, direction,
              sender, content, message_type, media_url, reply_to_message_id,
              status, decision_action, decision_reason, detected_language, matched_voice_id,
              matched_link_id, matched_product_id, telegram_message_id, read_status,
              processing_status, processing_error, reply_attempts, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            outgoingMessage.id,
            outgoingMessage.contactId,
            outgoingMessage.accountTelegramId || 'default',
            outgoingMessage.conversationId || contact.telegramUserId,
            'outgoing',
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
            outgoingMessage.telegramMessageId,
            outgoingMessage.readStatus,
            outgoingMessage.processingStatus,
            outgoingMessage.processingError,
            outgoingMessage.replyAttempts,
            outgoingMessage.createdAt
          );

          markMessagesProcessingStatus(
            coveredIncomingIds,
            outStatus === 'pending_approval' ? 'pending' : 'replied',
            null,
            true
          );

          if (outStatus === 'sent') {
            db.prepare('UPDATE contacts SET unread_count = 0, last_message_at = ?, last_message_preview = ? WHERE id = ?').run(
              outTime,
              proposedReply.slice(0, 160),
              contact.id
            );
          }

          logActivity(
            'ai_decision',
            outStatus === 'pending_approval' ? 'warning' : 'info',
            `${outStatus === 'pending_approval' ? 'Queued assisted reply' : 'Generated reply'} for ${contact.displayName} (${plan.action}, ${plan.detectedLanguage}).`,
            contact.id
          );
        }
      } catch (err) {
        aiError = (err as Error).message;
        markMessagesProcessingStatus(coveredIncomingIds, 'failed', aiError, true);
        logActivity('ai_decision', 'alert', `Pipeline reply failed for ${contact.displayName}: ${aiError}`, contact.id);
      }
    }
  } else {
    markMessagesProcessingStatus(coveredIncomingIds, 'skipped', plan.reason, false);
    logActivity('ai_decision', 'info', `Decision Engine: ${plan.action} for ${contact.displayName} — ${plan.reason}`, contact.id);
  }

  refreshDeterministicConversationSummary(contact.id);
  const fullMessages = listMessages(contact.id);
  if (fullMessages.length >= 6) {
    generateLlmConversationSummary({
      contact,
      messages: fullMessages,
      memories: listMemoriesForContact(contact.id),
      existingSummary: getConversationSummary(contact.id),
      automation,
    })
      .then((sum) => upsertConversationSummary(sum))
      .catch(() => {});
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

let pendingSweepInFlight: Promise<{
  processedReplies: number;
  queuedPendingApproval: number;
  failedReplies: number;
  floodWaitSeconds: number | null;
}> | null = null;

async function processPendingMessagesSweep(options?: {
  retryFailed?: boolean;
}): Promise<{
  processedReplies: number;
  queuedPendingApproval: number;
  failedReplies: number;
  floodWaitSeconds: number | null;
}> {
  if (pendingSweepInFlight) return pendingSweepInFlight;

  pendingSweepInFlight = (async () => {
    let processedReplies = 0;
    let queuedPendingApproval = 0;
    let failedReplies = 0;
    let floodWaitSeconds = mtprotoService.getFloodWaitRemainingSeconds();

    if (floodWaitSeconds) {
      return { processedReplies, queuedPendingApproval, failedReplies, floodWaitSeconds };
    }

    try {
      const automation = getAutomationConfig();
      if (automation.emergencyStopped || automation.operatingMode === 'manual') {
        return { processedReplies, queuedPendingApproval, failedReplies, floodWaitSeconds: null };
      }

      if (options?.retryFailed) {
        db.prepare(
          "UPDATE messages SET processing_status = 'pending' WHERE sender = 'contact' AND processing_status = 'failed' AND COALESCE(reply_attempts, 0) < 4"
        ).run();
      }

      const allMessages = listMessagesForAccount();
      const bursts = identifyUnansweredIncomingBursts(allMessages);
      const isLiveTelegram = mtprotoService.getStatus().connected;

      for (const burst of bursts) {
        if (!burst.coveredMessageIds.length) continue;
        // Skip bursts that already failed unless retryFailed was explicitly requested
        if (
          !options?.retryFailed &&
          burst.latestIncomingMessage.processingStatus === 'failed'
        ) {
          continue;
        }
        // Only auto-process pending/failed messages (skip historical skipped ones)
        if (burst.latestIncomingMessage.processingStatus === 'skipped') {
          continue;
        }

        const contact = getContactById(burst.contactId);
        if (!contact || contact.manualTakeover || !contact.automationAllowed) {
          continue;
        }

        const prevTask = contactPipelineQueues.get(contact.id) || Promise.resolve();
        const nextTask = prevTask
          .catch(() => {})
          .then(async () => {
            const res = await processIncomingMessagePipeline({
              contactId: contact.id,
              incomingText: burst.combinedIncomingText,
              telegramMessageId: burst.latestIncomingMessage.telegramMessageId ?? undefined,
              deliverViaTelegram: isLiveTelegram,
              existingIncomingMessageIds: burst.coveredMessageIds,
              existingIncomingMessage: burst.latestIncomingMessage,
              skipDelay: true,
            });

            if (res.aiError) {
              failedReplies += 1;
              const fw = parseTelegramFloodWaitSeconds(res.aiError);
              if (fw) floodWaitSeconds = fw;
            } else if (res.outgoingMessage?.status === 'pending_approval') {
              queuedPendingApproval += 1;
            } else if (res.outgoingMessage?.status === 'sent') {
              processedReplies += 1;
            }
          });
        contactPipelineQueues.set(contact.id, nextTask);
        await nextTask;

        if (floodWaitSeconds) break;
        // Respect Telegram rate limits between consecutive contact replies
        await sleep(1200);
      }
    } finally {
      pendingSweepInFlight = null;
    }

    return { processedReplies, queuedPendingApproval, failedReplies, floodWaitSeconds };
  })();

  return pendingSweepInFlight;
}

mtprotoService.registerPendingSyncHandler(async () => {
  await processPendingMessagesSweep();
});

// Wire real MTProto incoming messages into the pipeline (queued per contact to keep natural spacing)
mtprotoService.registerIncomingHandler(async (payload) => {
  const existing = db
    .prepare(
      "SELECT id, automation_allowed, account_telegram_id FROM contacts WHERE telegram_user_id = ? AND account_telegram_id IN (?, 'default') ORDER BY CASE WHEN account_telegram_id = ? THEN 0 ELSE 1 END LIMIT 1"
    )
    .get(payload.telegramUserId, payload.accountTelegramId, payload.accountTelegramId) as
    | { id: string; automation_allowed: number; account_telegram_id: string }
    | undefined;

  let contactId = existing?.id;
  let automationAllowed = existing ? Boolean(existing.automation_allowed) : payload.chatType === 'private';

  if (!contactId) {
    contactId = `c-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO contacts (
        id, telegram_user_id, account_telegram_id, conversation_id, chat_type,
        display_name, username, phone, relationship_category,
        language_override, automation_allowed, manual_takeover, custom_rule_action,
        reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at,
        flirty_mode_enabled, flirt_intensity, flirt_response_delay_seconds, flirt_updated_at,
        personality_mode, custom_personality_prompt, sales_mode_enabled, sales_product_instructions,
        sales_updated_at, avatar_url, online_status, last_seen_at, unread_count, last_message_preview
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      contactId,
      payload.telegramUserId,
      payload.accountTelegramId,
      payload.conversationId,
      payload.chatType,
      payload.senderName,
      payload.senderUsername,
      'Hidden',
      'New Contact',
      'auto',
      automationAllowed ? 1 : 0,
      0,
      'auto',
      8,
      0,
      null,
      payload.chatType === 'group'
        ? 'Auto-created from incoming MTProto group chat (auto-reply disabled by default).'
        : 'Auto-created from incoming MTProto private chat.',
      payload.createdAt || new Date().toISOString(),
      0,
      30,
      15,
      null,
      'normal',
      '',
      0,
      '',
      null,
      payload.avatarUrl,
      payload.onlineStatus,
      payload.lastSeenAt,
      1,
      payload.text.slice(0, 160)
    );
  } else {
    db.prepare(`
      UPDATE contacts SET
        account_telegram_id = CASE WHEN account_telegram_id = 'default' THEN ? ELSE account_telegram_id END,
        conversation_id = CASE WHEN COALESCE(conversation_id, '') = '' THEN ? ELSE conversation_id END,
        chat_type = ?,
        display_name = ?,
        username = CASE WHEN ? != '' THEN ? ELSE username END,
        avatar_url = COALESCE(?, avatar_url),
        online_status = ?,
        last_seen_at = COALESCE(?, last_seen_at),
        last_message_at = ?,
        last_message_preview = ?,
        unread_count = COALESCE(unread_count, 0) + 1
      WHERE id = ?
    `).run(
      payload.accountTelegramId,
      payload.conversationId,
      payload.chatType,
      payload.senderName,
      payload.senderUsername,
      payload.senderUsername,
      payload.avatarUrl,
      payload.onlineStatus,
      payload.lastSeenAt,
      payload.createdAt || new Date().toISOString(),
      payload.text.slice(0, 160),
      contactId
    );
  }

  // Group chats default to passive permanent history storage unless user enables automation on that group
  if (payload.chatType === 'group' && !automationAllowed) {
    upsertTelegramSyncedMessage({
      contactId,
      accountTelegramId: payload.accountTelegramId,
      conversationId: payload.conversationId,
      telegramMessageId: payload.telegramMessageId,
      sender: 'contact',
      content: payload.text,
      messageType: payload.messageType,
      mediaUrl: null,
      status: 'received',
      readStatus: 'unread',
      processingStatus: 'skipped',
      createdAt: payload.createdAt || new Date().toISOString(),
    });
    refreshDeterministicConversationSummary(contactId);
    return;
  }

  const prevTask = contactPipelineQueues.get(contactId) || Promise.resolve();
  const nextTask = prevTask
    .catch(() => {})
    .then(() =>
      processIncomingMessagePipeline({
        contactId: contactId!,
        incomingText: payload.text,
        messageType: payload.messageType,
        telegramMessageId: payload.telegramMessageId,
        deliverViaTelegram: true,
      }).then(() => {})
    );
  contactPipelineQueues.set(contactId, nextTask);
  await nextTask;
});

// ======================== API ROUTES ========================

// Portal status route (open access, no startup login gate)
app.get('/api/auth/status', (_req, res) => {
  res.json(getPortalAuthStatus(null));
});

app.post('/api/auth/setup', (_req, res) => {
  res.json(getPortalAuthStatus(null));
});

app.post('/api/auth/login', (_req, res) => {
  res.json(getPortalAuthStatus(null));
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractPortalToken(req);
  revokePortalSession(token);
  res.clearCookie(PORTAL_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
  });
  res.json(getPortalAuthStatus(null));
});

app.get('/api/dashboard', (_req, res) => {
  const scope = getActiveAccountScopeId();
  const contacts = listContacts(scope);
  const scopedMessages = listMessagesForAccount(scope);
  const promoHist = listPromotionHistory();
  const weekAgo = Date.now() - 1000 * 60 * 60 * 24 * 7;

  const receivedCount = scopedMessages.filter((m) => m.sender === 'contact').length;
  const sentCount = scopedMessages.filter((m) => m.sender !== 'contact' && m.status === 'sent').length;
  const pendingCount = scopedMessages.filter((m) => m.status === 'pending_approval').length;
  const pendingQueueSql =
    scope === 'default'
      ? `
        SELECT m.*, c.display_name as contact_name, c.relationship_category as relationship_category
        FROM messages m
        JOIN contacts c ON m.contact_id = c.id
        WHERE m.status = 'pending_approval' AND c.account_telegram_id = 'default'
        ORDER BY m.created_at DESC
      `
      : `
        SELECT m.*, c.display_name as contact_name, c.relationship_category as relationship_category
        FROM messages m
        JOIN contacts c ON m.contact_id = c.id
        WHERE m.status = 'pending_approval' AND c.account_telegram_id IN ('default', ?)
        ORDER BY m.created_at DESC
      `;

  res.json({
    telegram: mtprotoService.getStatus(),
    automation: getAutomationConfig(),
    personality: getPersonalityConfig(),
    metrics: {
      totalConversations: contacts.length,
      activeContacts: contacts.filter((c) => c.automationAllowed && !c.manualTakeover).length,
      messagesReceived: receivedCount,
      messagesSent: sentCount,
      pendingApprovals: pendingCount,
      weeklyPromotionsSent: promoHist.filter((p) => new Date(p.createdAt).getTime() >= weekAgo).length,
    },
    pendingSummary: getPendingQueueSummaryFromDb(),
    recentMessages: scopedMessages.slice(-12).reverse(),
    pendingQueue:
      scope === 'default'
        ? db.prepare(pendingQueueSql).all()
        : db.prepare(pendingQueueSql).all(scope),
    activityLogs: listActivityLogs(25),
    contacts,
    trainingInstructionsCount: listTrainingInstructions().filter((i) => i.active).length,
  });
});

app.get('/api/pending/stats', (_req, res) => {
  res.json(getPendingQueueSummaryFromDb());
});

app.post('/api/pending/process', async (req, res) => {
  try {
    const retryFailed = Boolean(req.body?.retryFailed);
    const sweep = await processPendingMessagesSweep({ retryFailed });
    res.json({
      ...sweep,
      pendingSummary: getPendingQueueSummaryFromDb(),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Operating Mode & Emergency Stop Automation
app.put('/api/automation', (req, res) => {
  try {
    const patch = { ...(req.body || {}) };
    if (patch.defaultDelaySeconds !== undefined) {
      patch.defaultDelaySeconds = Math.max(0, Math.min(300, Number(patch.defaultDelaySeconds) || 0));
    }
    if (patch.maxRepliesPerHour !== undefined) {
      patch.maxRepliesPerHour = Math.max(1, Math.min(500, Number(patch.maxRepliesPerHour) || 1));
    }
    const updated = updateAutomationConfig(patch);
    logActivity(
      'automation',
      updated.emergencyStopped ? 'alert' : 'info',
      updated.emergencyStopped
        ? 'STOP AUTOMATION activated: all automated replies halted.'
        : `Automation updated: Mode=${updated.operatingMode}, Model=${updated.activeAiModel}.`
    );
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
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
    const revoke = Boolean(req.body?.revokeSession);
    const status = await mtprotoService.disconnect(revoke);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/telegram/sync', async (req, res) => {
  try {
    const syncRes = await mtprotoService.syncDialogsAndHistory({
      dialogLimit: typeof req.body?.dialogLimit === 'number' ? req.body.dialogLimit : 50,
      messageLimit: typeof req.body?.messageLimit === 'number' ? req.body.messageLimit : 40,
    });
    const sweepRes = await processPendingMessagesSweep({
      retryFailed: Boolean(req.body?.retryFailed),
    });
    res.json({
      syncedDialogs: syncRes.syncedDialogs,
      syncedMessages: syncRes.syncedMessages,
      processedReplies: sweepRes.processedReplies,
      queuedPendingApproval: sweepRes.queuedPendingApproval,
      failedReplies: sweepRes.failedReplies,
      floodWaitSeconds: sweepRes.floodWaitSeconds ?? syncRes.floodWaitSeconds,
    });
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
  } finally {
    if (req.file?.path) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // Ignore cleanup errors
      }
    }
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
  const tgId = `tg_${Math.floor(1000000 + Math.random() * 8999999)}`;
  const scope = getActiveAccountScopeId();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO contacts (
      id, telegram_user_id, account_telegram_id, conversation_id, chat_type,
      display_name, username, phone, relationship_category,
      language_override, automation_allowed, manual_takeover, custom_rule_action,
      reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    tgId,
    scope,
    `private_${tgId}`,
    'private',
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

    const salesToggled =
      req.body?.salesModeEnabled !== undefined &&
      Boolean(req.body.salesModeEnabled) !== existing.salesModeEnabled;
    const salesFieldTouched =
      req.body?.salesModeEnabled !== undefined ||
      req.body?.salesProductInstructions !== undefined;

    const nextFlirtEnabled = Boolean(next.flirtyModeEnabled);
    const nextFlirtIntensity = clampFlirtIntensity(next.flirtIntensity);
    const nextFlirtDelay = clampFlirtDelay(next.flirtResponseDelaySeconds);
    const nextFlirtUpdatedAt = flirtFieldTouched
      ? new Date().toISOString()
      : existing.flirtUpdatedAt;

    const nextPersonalityMode = next.personalityMode === 'custom' ? 'custom' : 'normal';
    const nextCustomPersonalityPrompt = String(next.customPersonalityPrompt ?? existing.customPersonalityPrompt ?? '');
    const nextSalesEnabled = Boolean(next.salesModeEnabled);
    const nextSalesInstructions = String(next.salesProductInstructions ?? existing.salesProductInstructions ?? '');
    const nextSalesUpdatedAt = salesFieldTouched
      ? new Date().toISOString()
      : existing.salesUpdatedAt;

    db.prepare(`
      UPDATE contacts SET
        display_name = ?, username = ?, relationship_category = ?, language_override = ?,
        automation_allowed = ?, manual_takeover = ?, custom_rule_action = ?,
        reply_delay_seconds = ?, promotional_opt_in = ?, notes = ?,
        flirty_mode_enabled = ?, flirt_intensity = ?, flirt_response_delay_seconds = ?, flirt_updated_at = ?,
        personality_mode = ?, custom_personality_prompt = ?,
        sales_mode_enabled = ?, sales_product_instructions = ?, sales_updated_at = ?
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
      nextPersonalityMode,
      nextCustomPersonalityPrompt,
      nextSalesEnabled ? 1 : 0,
      nextSalesInstructions,
      nextSalesUpdatedAt,
      req.params.id
    );

    if (flirtToggled) {
      logActivity(
        'automation',
        'info',
        `❤️ Flirty Mode turned ${nextFlirtEnabled ? 'ON' : 'OFF'} for ${next.displayName} (Intensity: ${nextFlirtIntensity}%, Min Delay: ${nextFlirtDelay}s).`,
        req.params.id
      );
    } else if (salesToggled || salesFieldTouched) {
      logActivity(
        'promotion',
        'info',
        `Sales Mode ${nextSalesEnabled ? 'ON' : 'OFF'} updated for ${next.displayName}.`,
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

// Per-Contact Isolated AI Guide (ChatGPT-style instruction box per user)
app.get('/api/contacts/:id/guide', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  res.json({
    contact,
    instructions: listContactAiInstructions(contact.id),
    chatMessages: listContactAiGuideMessages(contact.id, contact.displayName),
  });
});

app.post('/api/contacts/:id/guide/chat', async (req, res) => {
  try {
    const contact = getContactById(req.params.id);
    if (!contact) return res.status(404).json({ error: 'Contact not found.' });

    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ error: 'Please type an instruction or message for this user.' });
    }

    const personality = getPersonalityConfig();
    const automation = getAutomationConfig();
    const existingInstructions = listContactAiInstructions(contact.id);
    const history = listContactAiGuideMessages(contact.id, contact.displayName);

    const userMsg = addContactAiGuideMessage(contact.id, 'user', message, []);
    const turn = await runContactAiGuideTurn({
      userMessage: message,
      contact,
      history,
      existingInstructions,
      personality,
      automation,
    });

    if (turn.shouldClearInstructions) {
      clearContactAiInstructions(contact.id);
    }

    const createdIds: string[] = [];
    for (const item of turn.extractedInstructions) {
      const created = addContactAiInstruction(contact.id, item.instruction, item.category, userMsg.id);
      createdIds.push(created.id);
    }

    if (createdIds.length > 0) {
      db.prepare('UPDATE contact_ai_guide_messages SET extracted_instruction_ids = ? WHERE id = ?').run(
        JSON.stringify(createdIds),
        userMsg.id
      );
    }

    if (turn.shouldEnableSalesMode || turn.shouldDisableSalesMode) {
      db.prepare('UPDATE contacts SET sales_mode_enabled = ?, sales_updated_at = ? WHERE id = ?').run(
        turn.shouldEnableSalesMode ? 1 : 0,
        new Date().toISOString(),
        contact.id
      );
    }
    if (turn.shouldEnableFlirtyMode || turn.shouldDisableFlirtyMode) {
      db.prepare('UPDATE contacts SET flirty_mode_enabled = ?, flirt_updated_at = ? WHERE id = ?').run(
        turn.shouldEnableFlirtyMode ? 1 : 0,
        new Date().toISOString(),
        contact.id
      );
    }

    addContactAiGuideMessage(contact.id, 'assistant', turn.assistantReply, createdIds);
    logActivity(
      'training',
      'info',
      `Updated isolated AI Guide for ${contact.displayName} (+${createdIds.length} rule${createdIds.length === 1 ? '' : 's'}).`,
      contact.id
    );

    res.json({
      contact: getContactById(contact.id),
      instructions: listContactAiInstructions(contact.id),
      chatMessages: listContactAiGuideMessages(contact.id, contact.displayName),
      engineUsed: turn.engineUsed,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/contacts/:id/guide/instructions', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  const instruction = String(req.body?.instruction || '').trim();
  const category = (req.body?.category || 'general') as ContactAiInstruction['category'];
  if (!instruction) {
    return res.status(400).json({ error: 'Instruction text is required.' });
  }
  addContactAiInstruction(contact.id, instruction, category, null);
  logActivity('training', 'info', `Added AI Guide instruction for ${contact.displayName}.`, contact.id);
  res.status(201).json({
    contact: getContactById(contact.id),
    instructions: listContactAiInstructions(contact.id),
  });
});

app.put('/api/contacts/:id/guide/instructions/:instructionId', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  const updated = updateContactAiInstruction(contact.id, req.params.instructionId, {
    instruction: typeof req.body?.instruction === 'string' ? req.body.instruction : undefined,
    category: req.body?.category,
    active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
  });
  if (!updated) return res.status(404).json({ error: 'Instruction not found for this contact.' });
  res.json({
    contact: getContactById(contact.id),
    instructions: listContactAiInstructions(contact.id),
  });
});

app.delete('/api/contacts/:id/guide/instructions/:instructionId', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  deleteContactAiInstruction(contact.id, req.params.instructionId);
  res.json({
    contact: getContactById(contact.id),
    instructions: listContactAiInstructions(contact.id),
  });
});

app.post('/api/contacts/:id/guide/reset', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  const clearInstructions = req.body?.clearInstructions !== false;
  const clearChat = req.body?.clearChat !== false;
  if (clearInstructions) clearContactAiInstructions(contact.id);
  if (clearChat) clearContactAiGuideMessages(contact.id, contact.displayName);
  logActivity('training', 'info', `Cleared AI Guide settings for ${contact.displayName}.`, contact.id);
  res.json({
    contact: getContactById(contact.id),
    instructions: listContactAiInstructions(contact.id),
    chatMessages: listContactAiGuideMessages(contact.id, contact.displayName),
  });
});

app.get('/api/contacts/:id/history', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  res.json({
    contact,
    messages: listMessages(contact.id),
    instructions: listContactAiInstructions(contact.id),
    memories: listMemoriesForContact(contact.id),
    summary: getConversationSummary(contact.id),
  });
});

app.put('/api/contacts/:id/summary', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  const existing = getConversationSummary(contact.id);
  const messages = listMessages(contact.id);
  const nextSummaryText = String(req.body?.summary ?? existing?.summary ?? '').trim();
  const nextTopics = Array.isArray(req.body?.ongoingTopics)
    ? req.body.ongoingTopics.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 8)
    : existing?.ongoingTopics || [];
  const nextCommitments = Array.isArray(req.body?.openCommitments)
    ? req.body.openCommitments.map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 8)
    : existing?.openCommitments || [];

  const updated: ConversationSummaryRecord = upsertConversationSummary({
    contactId: contact.id,
    summary: nextSummaryText,
    ongoingTopics: nextTopics,
    openCommitments: nextCommitments,
    lastSummarizedMessageId:
      existing?.lastSummarizedMessageId || messages[messages.length - 1]?.id || null,
    summarizedMessageCount: existing?.summarizedMessageCount ?? messages.length,
    updatedAt: new Date().toISOString(),
  });
  logActivity('training', 'info', `Updated rolling conversation summary for ${contact.displayName}.`, contact.id);
  res.json(updated);
});

app.delete('/api/contacts/:id/summary', (req, res) => {
  const contact = getContactById(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  db.prepare('DELETE FROM conversation_summaries WHERE contact_id = ?').run(contact.id);
  logActivity('training', 'info', `Cleared conversation summary for ${contact.displayName}.`, contact.id);
  res.json({ ok: true });
});

app.post('/api/contacts/:id/summary/refresh', async (req, res) => {
  try {
    const contact = getContactById(req.params.id);
    if (!contact) return res.status(404).json({ error: 'Contact not found.' });
    const messages = listMessages(contact.id);
    const memories = listMemoriesForContact(contact.id);
    const existing = getConversationSummary(contact.id);
    const automation = getAutomationConfig();
    const generated = await generateLlmConversationSummary({
      contact,
      messages,
      memories,
      existingSummary: existing,
      automation,
    });
    const saved = upsertConversationSummary(generated);
    res.json(saved);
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
  try {
    const existing = db.prepare('SELECT * FROM memories WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Memory item not found.' });
    }
    const cleanContent = String(req.body?.content ?? existing.content ?? '').trim();
    if (!cleanContent) {
      return res.status(400).json({ error: 'Memory content cannot be empty.' });
    }
    const nextType = String(req.body?.memoryType ?? existing.memory_type ?? 'personal_detail');
    db.prepare('UPDATE memories SET content = ?, memory_type = ?, updated_at = ? WHERE id = ?').run(
      cleanContent,
      nextType,
      new Date().toISOString(),
      req.params.id
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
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
  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const p = req.body || {};
    const nextName = String(p.name ?? existing.name ?? '').trim();
    const nextPrice = String(p.price ?? existing.price ?? '').trim();
    if (!nextName || !nextPrice) {
      return res.status(400).json({ error: 'Product name and price are required.' });
    }
    db.prepare(`
      UPDATE products SET
        name = ?, description = ?, price = ?, website = ?, purchase_link = ?,
        features = ?, benefits = ?, target_audience = ?, promotional_offer = ?,
        faqs = ?, active = ?
      WHERE id = ?
    `).run(
      nextName,
      String(p.description ?? existing.description ?? ''),
      nextPrice,
      String(p.website ?? existing.website ?? ''),
      String(p.purchaseLink ?? existing.purchase_link ?? ''),
      String(p.features ?? existing.features ?? ''),
      String(p.benefits ?? existing.benefits ?? ''),
      String(p.targetAudience ?? existing.target_audience ?? ''),
      String(p.promotionalOffer ?? existing.promotional_offer ?? ''),
      String(p.faqs ?? existing.faqs ?? ''),
      p.active !== undefined ? (p.active ? 1 : 0) : existing.active ? 1 : 0,
      req.params.id
    );
    res.json(listProducts());
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.delete('/api/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json(listProducts());
});

app.put('/api/promotions/settings', (req, res) => {
  try {
    const s = req.body || {};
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
      JSON.stringify(Array.isArray(s.selectedProductIds) ? s.selectedProductIds : []),
      JSON.stringify(Array.isArray(s.eligibleCategories) ? s.eligibleCategories : []),
      String(s.promotionMessageTemplate || ''),
      now
    );
    logActivity('promotion', 'info', `Weekly promotion settings updated (${s.frequency || 'once_per_week'}, ${s.preferredDay || 'Wednesday'}).`);
    res.json(getWeeklyPromotionSettings());
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Conversations, Manual Reply, Approval Queue & Live Pipeline Evaluation
app.get('/api/conversations/:contactId', (req, res) => {
  const contact = getContactById(req.params.contactId);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  if (req.query.markRead === '1') {
    markContactMessagesRead(contact.id);
  }
  res.json({
    contact: getContactById(contact.id) || contact,
    messages: listMessages(contact.id),
    memories: listMemoriesForContact(contact.id),
    instructions: listContactAiInstructions(contact.id),
    summary: getConversationSummary(contact.id),
  });
});

app.post('/api/conversations/:contactId/sync-older', async (req, res) => {
  try {
    const contact = getContactById(req.params.contactId);
    if (!contact) return res.status(404).json({ error: 'Contact not found.' });
    const limit = typeof req.body?.limit === 'number' ? req.body.limit : 50;
    const syncResult = await mtprotoService.syncOlderMessagesForContact(contact.id, limit);
    res.json({
      syncResult,
      messages: listMessages(contact.id),
      summary: getConversationSummary(contact.id),
      memories: listMemoriesForContact(contact.id),
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/conversations/:contactId/mark-read', (req, res) => {
  const contact = getContactById(req.params.contactId);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  markContactMessagesRead(contact.id);
  res.json({ contact: getContactById(contact.id) });
});

app.post('/api/conversations/:contactId/manual-reply', async (req, res) => {
  try {
    const contact = getContactById(req.params.contactId);
    if (!contact) return res.status(404).json({ error: 'Contact not found.' });
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ error: 'Message content cannot be empty.' });

    const now = new Date().toISOString();
    const msgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    let sentTgMsgId: number | null = null;
    if (mtprotoService.getStatus().connected) {
      const sendRes = await mtprotoService.sendMessage(contact.telegramUserId, content);
      if (!sendRes.sent) {
        throw new Error('Telegram MTProto client is disconnected or could not deliver message.');
      }
      sentTgMsgId = sendRes.telegramMessageId;
    }
    db.prepare(`
      INSERT INTO messages (
        id, contact_id, account_telegram_id, conversation_id, direction,
        sender, content, message_type, media_url, reply_to_message_id,
        status, decision_action, decision_reason, detected_language, matched_voice_id,
        matched_link_id, matched_product_id, telegram_message_id, read_status,
        processing_status, processing_error, reply_attempts, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      msgId,
      contact.id,
      contact.accountTelegramId || 'default',
      contact.conversationId || contact.telegramUserId,
      'outgoing',
      'owner',
      content,
      'text',
      null,
      null,
      'sent',
      'transfer_manual',
      'Sent manually by account owner.',
      null,
      null,
      null,
      null,
      sentTgMsgId,
      'read',
      'replied',
      null,
      0,
      now
    );
    db.prepare("UPDATE messages SET processing_status = 'replied', read_status = 'read' WHERE contact_id = ? AND sender = 'contact' AND processing_status IN ('pending', 'failed', 'processing')").run(contact.id);
    db.prepare('UPDATE contacts SET last_message_at = ?, last_message_preview = ?, unread_count = 0 WHERE id = ?').run(
      now,
      content.slice(0, 160),
      contact.id
    );
    extractAndSaveMemoriesFromMessage(contact.id, content, 'owner');
    refreshDeterministicConversationSummary(contact.id);
    logActivity('telegram', 'info', `Owner sent manual reply to ${contact.displayName}.`, contact.id);
    res.json(listMessages(contact.id));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/messages/:id/approve', async (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ error: 'Message not found.' });

    const contact = getContactById(String(row.contact_id));
    const editedContent = req.body?.editedContent ? String(req.body.editedContent).trim() : String(row.content);
    if (!editedContent) {
      return res.status(400).json({ error: 'Approved reply content cannot be empty.' });
    }
    const saveAsTraining = Boolean(req.body?.saveAsTraining);
    const scope = req.body?.scope || 'contact';

    let sentTgMsgId: number | null = null;
    if (contact && mtprotoService.getStatus().connected) {
      const sendRes = await mtprotoService.sendMessage(contact.telegramUserId, editedContent);
      if (!sendRes.sent) {
        throw new Error('Telegram MTProto client is disconnected or could not deliver message.');
      }
      sentTgMsgId = sendRes.telegramMessageId;
    }

    db.prepare("UPDATE messages SET content = ?, status = 'sent', processing_status = 'replied', direction = 'outgoing', telegram_message_id = COALESCE(?, telegram_message_id) WHERE id = ?").run(
      editedContent,
      sentTgMsgId,
      req.params.id
    );
    if (contact) {
      db.prepare("UPDATE messages SET processing_status = 'replied', read_status = 'read' WHERE contact_id = ? AND sender = 'contact' AND processing_status IN ('pending', 'failed', 'processing')").run(contact.id);
      db.prepare('UPDATE contacts SET unread_count = 0, last_message_preview = ? WHERE id = ?').run(
        editedContent.slice(0, 160),
        contact.id
      );
      extractAndSaveMemoriesFromMessage(contact.id, editedContent, 'ai');
      refreshDeterministicConversationSummary(contact.id);
    }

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
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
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

// Database Backups & Persistent Storage Diagnostics
app.get('/api/database/backups', (_req, res) => {
  res.json(getDatabaseStorageInfo());
});

app.post('/api/database/backup', (_req, res) => {
  try {
    const backup = createDatabaseBackup('manual');
    logActivity('security', 'info', `Created manual SQLite database backup: ${backup.filename}.`);
    res.json({
      backup,
      storage: getDatabaseStorageInfo(),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: process.env.NODE_ENV || 'development' });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: err.message || 'Invalid API request.' });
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
    stopPeriodicDatabaseBackups();
    const closeDbSafely = () => {
      try {
        createDatabaseBackup('shutdown');
      } catch {
        // Best-effort snapshot on shutdown
      }
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        db.close();
      } catch {
        // Ignore if already closed
      }
    };
    const forceTimer = setTimeout(() => {
      closeDbSafely();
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
          closeDbSafely();
          process.exit(0);
        });
      });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer();
