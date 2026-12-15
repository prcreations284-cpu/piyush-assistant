import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { identifyUnansweredIncomingBursts } from './pendingProcessor.ts';
import { findRelevantOlderMessages } from './memoryEngine.ts';
import { buildAssistantSystemPrompt } from './promptBuilder.ts';
import type { PreEvaluationPlan } from './decisionEngine.ts';

// Point database storage to an isolated temporary folder before loading db.ts
const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakshi-persist-test-'));
process.env.DATA_DIR = tempDataDir;

const dbMod = await import('../db.ts');
const {
  addContactAiInstruction,
  createDatabaseBackup,
  db,
  extractAndSaveMemoriesFromMessage,
  getActiveAccountScopeId,
  getAutomationConfig,
  getContactById,
  getConversationSummary,
  getDatabaseStorageInfo,
  getPersonalityConfig,
  getPortalAuthStatus,
  initDatabase,
  listContactAiInstructions,
  listContacts,
  listMemoriesForContact,
  listMessages,
  listMessagesForAccount,
  refreshDeterministicConversationSummary,
  revokePortalSession,
  upsertTelegramSyncedMessage,
} = dbMod;

initDatabase();

test.after(() => {
  try {
    db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tempDataDir, { recursive: true, force: true });
});

const dummyPlan: PreEvaluationPlan = {
  action: 'reply_immediately',
  reason: 'test',
  detectedLanguage: 'hinglish',
  intent: 'general_conversation',
  urgency: 'low',
  emotionalContext: 'neutral',
  shouldCallAi: true,
  delaySeconds: 5,
  isSensitive: false,
  isAiIdentityQuery: false,
  isPromotionOptOut: false,
  requiresAdminAttention: false,
  matchedVoiceClip: null,
  matchedLink: null,
  matchedProduct: null,
  scopedTrainingExamples: [],
  flirtyModeActive: false,
  flirtIntensity: 30,
  isMediaCallRequest: false,
  flirtEvaluation: {
    nextIntensity: 30,
    changed: false,
    reason: 'OFF',
    isReciprocalFlirt: false,
    isDiscomfortOrBoundary: false,
    isMinorRisk: false,
    isMediaCallRequest: false,
  },
};

test('Scenario 1 & 7: Conversation, memories, rolling summary, AI Guide, and personality modes persist across DB reopen', () => {
  const now = new Date().toISOString();
  const contactId = 'c-persist-1';

  db.prepare(`
    INSERT INTO contacts (
      id, telegram_user_id, account_telegram_id, conversation_id, chat_type,
      display_name, username, phone, relationship_category,
      language_override, automation_allowed, manual_takeover, custom_rule_action,
      reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at,
      flirty_mode_enabled, flirt_intensity, personality_mode, custom_personality_prompt,
      sales_mode_enabled, sales_product_instructions
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    contactId,
    'tg_7001',
    'acct_A',
    'private_tg_7001',
    'private',
    'Karan Malhotra',
    '@karan',
    '',
    'Potential Customer',
    'hinglish',
    1,
    0,
    'auto',
    8,
    1,
    null,
    '',
    now,
    1,
    70,
    'custom',
    'Speak like a warm supportive friend from Delhi.',
    1,
    'Pitch Aura Vitamin C Serum softly.'
  );

  db.prepare(
    'UPDATE telegram_session SET account_telegram_id = ?, last_active_account_id = ? WHERE id = 1'
  ).run('acct_A', 'acct_A');

  addContactAiInstruction(contactId, 'Never discuss late night spa shifts.', 'boundary', null);

  upsertTelegramSyncedMessage({
    contactId,
    accountTelegramId: 'acct_A',
    conversationId: 'private_tg_7001',
    telegramMessageId: 101,
    sender: 'contact',
    content: 'Hi Sakshi, my birthday is 18 November and I live in Jaipur. I am interested in Aura Vitamin C Serum.',
    messageType: 'text',
    mediaUrl: null,
    status: 'received',
    readStatus: 'read',
    processingStatus: 'replied',
    createdAt: '2026-12-10T10:00:00.000Z',
  });
  upsertTelegramSyncedMessage({
    contactId,
    accountTelegramId: 'acct_A',
    conversationId: 'private_tg_7001',
    telegramMessageId: 102,
    sender: 'ai',
    content: 'Happy early wishes Karan! Main kal subah tumhe Aura Serum ka offer share kar dungi.',
    messageType: 'text',
    mediaUrl: null,
    status: 'sent',
    readStatus: 'read',
    processingStatus: 'replied',
    createdAt: '2026-12-10T10:01:00.000Z',
  });
  refreshDeterministicConversationSummary(contactId);

  // Simulate full process restart by opening the same SQLite database file independently
  const dbPath = getDatabaseStorageInfo().dbPath;
  const reopened = new DatabaseSync(dbPath, { readOnly: true });
  const cRow = reopened.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId) as Record<string, unknown>;
  const msgCount = (reopened.prepare('SELECT COUNT(*) as c FROM messages WHERE contact_id = ?').get(contactId) as { c: number }).c;
  const memCount = (reopened.prepare('SELECT COUNT(*) as c FROM memories WHERE contact_id = ?').get(contactId) as { c: number }).c;
  const instrCount = (reopened.prepare('SELECT COUNT(*) as c FROM contact_ai_instructions WHERE contact_id = ?').get(contactId) as { c: number }).c;
  const sumRow = reopened.prepare('SELECT summary FROM conversation_summaries WHERE contact_id = ?').get(contactId) as { summary: string };
  reopened.close();

  assert.equal(cRow.flirty_mode_enabled, 1);
  assert.equal(cRow.flirt_intensity, 70);
  assert.equal(cRow.personality_mode, 'custom');
  assert.equal(cRow.sales_mode_enabled, 1);
  assert.equal(msgCount, 2);
  assert.ok(memCount >= 3);
  assert.equal(instrCount, 1);
  assert.match(sumRow.summary, /Karan Malhotra/);

  // Verify restored context feeds cleanly into AI prompt builder
  const restoredContact = getContactById(contactId)!;
  const restoredMessages = listMessages(contactId);
  const restoredMemories = listMemoriesForContact(contactId);
  const restoredSummary = getConversationSummary(contactId);
  const restoredInstructions = listContactAiInstructions(contactId);
  const { recalledOlderMessages } = findRelevantOlderMessages(restoredMessages, 'jaipur serum offer', 24, 8);
  const prompt = buildAssistantSystemPrompt({
    personality: getPersonalityConfig(),
    automation: getAutomationConfig(),
    contact: restoredContact,
    memories: restoredMemories,
    plan: { ...dummyPlan, flirtyModeActive: true, flirtIntensity: 70 },
    customInstructions: [],
    contactInstructions: restoredInstructions,
    recentMessages: restoredMessages,
    conversationSummary: restoredSummary,
    recalledOlderMessages,
  });

  assert.match(prompt, /18 November/);
  assert.match(prompt, /Jaipur/);
  assert.match(prompt, /Never discuss late night spa shifts/);
  assert.match(prompt, /Pitch Aura Vitamin C Serum softly/);
});

test('Scenario 2 & 6: Offline burst coalescing, deduplicated Telegram sync, and owner offline reply prevent duplicate replies', () => {
  const now = new Date().toISOString();
  const contactId = 'c-burst-1';
  db.prepare(`
    INSERT INTO contacts (
      id, telegram_user_id, account_telegram_id, conversation_id, chat_type,
      display_name, username, phone, relationship_category,
      language_override, automation_allowed, manual_takeover, custom_rule_action,
      reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    contactId,
    'tg_7002',
    'acct_A',
    'private_tg_7002',
    'private',
    'Neha Singh',
    '@neha',
    '',
    'Friend',
    'hinglish',
    1,
    0,
    'auto',
    8,
    0,
    null,
    '',
    now
  );

  // 5 consecutive offline incoming messages arrive
  for (let i = 1; i <= 5; i++) {
    const res = upsertTelegramSyncedMessage({
      contactId,
      accountTelegramId: 'acct_A',
      conversationId: 'private_tg_7002',
      telegramMessageId: 500 + i,
      sender: 'contact',
      content: `Offline message ${i}`,
      messageType: 'text',
      mediaUrl: null,
      status: 'received',
      readStatus: 'unread',
      processingStatus: 'pending',
      createdAt: new Date(Date.UTC(2026, 11, 14, 12, i)).toISOString(),
    });
    assert.equal(res.inserted, true);

    // Re-syncing the exact same Telegram message ID must be ignored (no duplicates)
    const dup = upsertTelegramSyncedMessage({
      contactId,
      accountTelegramId: 'acct_A',
      conversationId: 'private_tg_7002',
      telegramMessageId: 500 + i,
      sender: 'contact',
      content: `Offline message ${i}`,
      messageType: 'text',
      mediaUrl: null,
      status: 'received',
      readStatus: 'unread',
      processingStatus: 'pending',
      createdAt: new Date(Date.UTC(2026, 11, 14, 12, i)).toISOString(),
    });
    assert.equal(dup.inserted, false);
  }

  assert.equal(listMessages(contactId).length, 5);
  const bursts = identifyUnansweredIncomingBursts(listMessages(contactId));
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0].coveredMessageIds.length, 5);

  // Now simulate owner already replied from Telegram Phone -> sync updates incoming status to 'replied'
  for (let i = 1; i <= 5; i++) {
    upsertTelegramSyncedMessage({
      contactId,
      accountTelegramId: 'acct_A',
      conversationId: 'private_tg_7002',
      telegramMessageId: 500 + i,
      sender: 'contact',
      content: `Offline message ${i}`,
      messageType: 'text',
      mediaUrl: null,
      status: 'received',
      readStatus: 'read',
      processingStatus: 'replied',
      createdAt: new Date(Date.UTC(2026, 11, 14, 12, i)).toISOString(),
    });
  }
  upsertTelegramSyncedMessage({
    contactId,
    accountTelegramId: 'acct_A',
    conversationId: 'private_tg_7002',
    telegramMessageId: 506,
    sender: 'owner',
    content: 'Haan Neha, mil gaya message!',
    messageType: 'text',
    mediaUrl: null,
    status: 'sent',
    readStatus: 'read',
    processingStatus: 'replied',
    createdAt: new Date(Date.UTC(2026, 11, 14, 12, 10)).toISOString(),
  });

  const burstsAfterOwnerReply = identifyUnansweredIncomingBursts(listMessages(contactId));
  assert.equal(burstsAfterOwnerReply.length, 0);
});

test('Scenario 3 & 4: Portal logout leaves history intact and SQLite backups produce verifiable restorable snapshots', () => {
  const beforeContacts = listContacts('all').length;
  const beforeMsgs = listMessages('c-persist-1').length;

  revokePortalSession('nonexistent-or-active-token');
  assert.equal(getPortalAuthStatus(null).authenticated, true);
  assert.equal(listContacts('all').length, beforeContacts);
  assert.equal(listMessages('c-persist-1').length, beforeMsgs);

  const backup = createDatabaseBackup('unitcheck');
  const storage = getDatabaseStorageInfo();
  const backupPath = path.resolve(storage.backupDir, backup.filename);
  assert.ok(fs.existsSync(backupPath));
  assert.ok(backup.sizeBytes > 0);

  const backupDb = new DatabaseSync(backupPath, { readOnly: true });
  const restoredMsgCount = (backupDb.prepare('SELECT COUNT(*) as c FROM messages WHERE contact_id = ?').get('c-persist-1') as { c: number }).c;
  const restoredSummary = backupDb.prepare('SELECT summary FROM conversation_summaries WHERE contact_id = ?').get('c-persist-1') as { summary: string };
  backupDb.close();

  assert.equal(restoredMsgCount, beforeMsgs);
  assert.match(restoredSummary.summary, /Karan Malhotra/);
});

test('Scenario 5: Multi-account data separation isolates Account A and Account B without losing either history', () => {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO contacts (
      id, telegram_user_id, account_telegram_id, conversation_id, chat_type,
      display_name, username, phone, relationship_category,
      language_override, automation_allowed, manual_takeover, custom_rule_action,
      reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'c-acct-b',
    'tg_8888',
    'acct_B',
    'private_tg_8888',
    'private',
    'Account B Contact',
    '@acctb',
    '',
    'New Contact',
    'auto',
    1,
    0,
    'auto',
    8,
    0,
    null,
    '',
    now
  );

  // While active account is acct_A, Account B's chats must NOT appear
  assert.equal(getActiveAccountScopeId(), 'acct_A');
  assert.equal(listContacts().some((c) => c.id === 'c-persist-1'), true);
  assert.equal(listContacts().some((c) => c.id === 'c-acct-b'), false);

  // Switch active Telegram account to acct_B -> sees acct_B only (plus default), never acct_A
  db.prepare('UPDATE telegram_session SET account_telegram_id = ?, last_active_account_id = ? WHERE id = 1').run(
    'acct_B',
    'acct_B'
  );
  assert.equal(getActiveAccountScopeId(), 'acct_B');
  assert.equal(listContacts().some((c) => c.id === 'c-acct-b'), true);
  assert.equal(listContacts().some((c) => c.id === 'c-persist-1'), false);
  assert.equal(listMessagesForAccount().some((m) => m.contactId === 'c-persist-1'), false);

  // Switch back to acct_A -> Account A's complete history & memories return intact
  db.prepare('UPDATE telegram_session SET account_telegram_id = ?, last_active_account_id = ? WHERE id = 1').run(
    'acct_A',
    'acct_A'
  );
  assert.equal(listContacts().some((c) => c.id === 'c-persist-1'), true);
  assert.equal(listMessages('c-persist-1').length, 2);
  extractAndSaveMemoriesFromMessage('c-acct-b', 'I live in Mumbai.', 'contact');
  assert.ok(listMemoriesForContact('c-acct-b').some((m) => /Mumbai/i.test(m.content)));
});
