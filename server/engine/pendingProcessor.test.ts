import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateRetryDelayMs,
  computePendingQueueSummary,
  identifyUnansweredIncomingBursts,
  parseTelegramFloodWaitSeconds,
} from './pendingProcessor.ts';
import type { ContactRecord, MessageRecord } from '../types.ts';

function makeMsg(overrides: Partial<MessageRecord>): MessageRecord {
  const sender = overrides.sender || 'contact';
  return {
    id: overrides.id || 'm-1',
    contactId: overrides.contactId || 'c-1',
    accountTelegramId: overrides.accountTelegramId || 'acct_1',
    conversationId: overrides.conversationId || 'private_tg_1',
    sender,
    direction: overrides.direction || (sender === 'contact' ? 'incoming' : 'outgoing'),
    content: overrides.content || 'Hello',
    messageType: 'text',
    mediaUrl: null,
    replyToMessageId: null,
    status: overrides.status || 'received',
    decisionAction: null,
    decisionReason: null,
    detectedLanguage: 'hinglish',
    matchedVoiceId: null,
    matchedLinkId: null,
    matchedProductId: null,
    telegramMessageId: overrides.telegramMessageId ?? null,
    readStatus: overrides.readStatus || 'unread',
    processingStatus: overrides.processingStatus || 'pending',
    processingError: overrides.processingError || null,
    replyAttempts: overrides.replyAttempts || 0,
    createdAt: overrides.createdAt || '2026-12-13T10:00:00.000Z',
  };
}

function makeContact(overrides: Partial<ContactRecord>): ContactRecord {
  return {
    id: overrides.id || 'c-1',
    telegramUserId: 'tg_1',
    accountTelegramId: 'acct_1',
    conversationId: 'private_tg_1',
    chatType: 'private',
    displayName: 'Rohan',
    username: '@rohan',
    phone: '',
    relationshipCategory: 'Friend',
    languageOverride: 'hinglish',
    automationAllowed: true,
    manualTakeover: false,
    customRuleAction: 'auto',
    replyDelaySeconds: 5,
    promotionalOptIn: true,
    lastPromotedAt: null,
    notes: '',
    lastMessageAt: '2026-12-13T10:00:00.000Z',
    flirtyModeEnabled: false,
    flirtIntensity: 30,
    flirtResponseDelaySeconds: 15,
    flirtUpdatedAt: null,
    personalityMode: 'normal',
    customPersonalityPrompt: '',
    salesModeEnabled: false,
    salesProductInstructions: '',
    salesUpdatedAt: null,
    avatarUrl: null,
    onlineStatus: 'online',
    lastSeenAt: null,
    unreadCount: overrides.unreadCount ?? 0,
    lastMessagePreview: '',
  };
}

test('identifyUnansweredIncomingBursts groups trailing unanswered incoming messages and skips replied threads', () => {
  const msgs: MessageRecord[] = [
    makeMsg({ id: '1', contactId: 'c-1', sender: 'contact', content: 'Hi', createdAt: '2026-12-13T10:00:00Z' }),
    makeMsg({ id: '2', contactId: 'c-1', sender: 'ai', status: 'sent', content: 'Hey!', createdAt: '2026-12-13T10:01:00Z' }),
    makeMsg({ id: '3', contactId: 'c-1', sender: 'contact', content: 'Kya kar rahi ho?', createdAt: '2026-12-13T10:02:00Z' }),
    makeMsg({ id: '4', contactId: 'c-1', sender: 'contact', content: 'Free ho?', createdAt: '2026-12-13T10:03:00Z' }),
    makeMsg({ id: '5', contactId: 'c-2', sender: 'contact', content: 'Hello', processingStatus: 'replied', createdAt: '2026-12-13T09:00:00Z' }),
  ];

  const bursts = identifyUnansweredIncomingBursts(msgs);
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0].contactId, 'c-1');
  assert.deepEqual(bursts[0].coveredMessageIds, ['3', '4']);
  assert.equal(bursts[0].combinedIncomingText, 'Kya kar rahi ho?\nFree ho?');
});

test('identifyUnansweredIncomingBursts prevents duplicate reply when AI draft is already pending_approval', () => {
  const msgs: MessageRecord[] = [
    makeMsg({ id: '1', contactId: 'c-1', sender: 'contact', content: 'Price kya hai?', createdAt: '2026-12-13T10:00:00Z' }),
    makeMsg({ id: '2', contactId: 'c-1', sender: 'ai', status: 'pending_approval', content: 'INR 1,499', createdAt: '2026-12-13T10:01:00Z' }),
  ];

  const bursts = identifyUnansweredIncomingBursts(msgs);
  assert.equal(bursts.length, 0);
});

test('parseTelegramFloodWaitSeconds and calculateRetryDelayMs handle FloodWait and exponential backoff', () => {
  assert.equal(parseTelegramFloodWaitSeconds('RPCError 420: FLOOD_WAIT_45'), 45);
  assert.equal(parseTelegramFloodWaitSeconds('A wait of 120 seconds is required'), 120);
  assert.equal(parseTelegramFloodWaitSeconds('Normal timeout'), null);

  assert.equal(calculateRetryDelayMs(0, 45), 47000);
  assert.equal(calculateRetryDelayMs(0, null), 15000);
  assert.equal(calculateRetryDelayMs(2, null), 60000);
});

test('computePendingQueueSummary aggregates pending, needing replies, replied, and failed counts', () => {
  const contacts = [makeContact({ id: 'c-1', unreadCount: 2 }), makeContact({ id: 'c-2', unreadCount: 0 })];
  const msgs: MessageRecord[] = [
    makeMsg({ id: '1', contactId: 'c-1', sender: 'contact', content: 'Hey' }),
    makeMsg({ id: '2', contactId: 'c-2', sender: 'contact', content: 'Done', processingStatus: 'replied' }),
    makeMsg({ id: '3', contactId: 'c-2', sender: 'ai', status: 'sent', content: 'Ok', processingStatus: 'replied' }),
    makeMsg({ id: '4', contactId: 'c-1', sender: 'contact', content: 'Err', processingStatus: 'failed' }),
  ];

  const summary = computePendingQueueSummary(contacts, msgs);
  assert.equal(summary.conversationsNeedingReplies, 1);
  assert.equal(summary.failedMessages, 1);
  assert.ok(summary.successfullyReplied >= 2);
  assert.ok(summary.pendingMessages >= 2);
});
