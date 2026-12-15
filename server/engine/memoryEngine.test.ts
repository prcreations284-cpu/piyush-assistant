import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeterministicConversationSummary,
  extractStructuredFactsFromMessage,
  extractTopicTokens,
  findRelevantOlderMessages,
  isDuplicateOrNearDuplicateMemory,
} from './memoryEngine.ts';
import { buildAssistantSystemPrompt, getDefaultSakshiPersonality } from './promptBuilder.ts';
import type { PreEvaluationPlan } from './decisionEngine.ts';
import type { AutomationConfig, ContactRecord, MemoryItem, MessageRecord } from '../types.ts';

const sampleContact: ContactRecord = {
  id: 'c-test',
  telegramUserId: 'tg_999',
  accountTelegramId: 'acct_1',
  conversationId: 'private_tg_999',
  chatType: 'private',
  displayName: 'Aman Verma',
  username: '@aman',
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
  lastMessageAt: '2026-12-14T10:00:00.000Z',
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
  unreadCount: 0,
  lastMessagePreview: '',
};

const sampleAutomation: AutomationConfig = {
  id: 1,
  operatingMode: 'assisted',
  emergencyStopped: false,
  defaultDelaySeconds: 8,
  quietHoursEnabled: false,
  quietHoursStart: '23:00',
  quietHoursEnd: '07:30',
  honestAiDisclosure: true,
  sensitiveTopicPause: true,
  maxRepliesPerHour: 30,
  activeAiModel: 'meta/llama-3.1-8b-instruct',
  aiBaseUrl: 'https://integrate.api.nvidia.com/v1',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const samplePlan: PreEvaluationPlan = {
  action: 'reply_immediately',
  reason: 'Friend message',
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

test('extractStructuredFactsFromMessage captures birthday, name, city, declines, product interests, questions, and AI promises', () => {
  const factsContact = extractStructuredFactsFromMessage(
    'My name is Aman Verma, my birthday is 14 October, I live in Pune, I am interested in Vitamin C Serum, and I do not like spicy food. Can you send the serum price?',
    'contact'
  );

  assert.ok(factsContact.some((f) => f.memoryType === 'personal_detail' && /14 October/i.test(f.content)));
  assert.ok(factsContact.some((f) => f.memoryType === 'personal_detail' && /Aman Verma/i.test(f.content)));
  assert.ok(factsContact.some((f) => f.memoryType === 'personal_detail' && /Pune/i.test(f.content)));
  assert.ok(factsContact.some((f) => f.memoryType === 'product_interest' && /Vitamin C Serum/i.test(f.content)));
  assert.ok(factsContact.some((f) => f.memoryType === 'preference' && /spicy food/i.test(f.content)));
  assert.ok(factsContact.some((f) => f.memoryType === 'pending_question' && /serum price/i.test(f.content)));

  const factsAi = extractStructuredFactsFromMessage(
    'Haan Aman, main kal subah price details aur link share kar dungi.',
    'ai'
  );
  assert.ok(factsAi.some((f) => f.memoryType === 'discussion' && /Committed in chat/i.test(f.content)));
});

test('isDuplicateOrNearDuplicateMemory prevents redundant memory entries', () => {
  const existing: Array<Pick<MemoryItem, 'content'>> = [
    { content: 'Birthday is on 14 October.' },
    { content: 'Interested in Vitamin C Serum for sensitive skin.' },
  ];
  assert.equal(isDuplicateOrNearDuplicateMemory(existing, 'birthday is on 14 october'), true);
  assert.equal(isDuplicateOrNearDuplicateMemory(existing, 'Interested in Vitamin C Serum'), true);
  assert.equal(isDuplicateOrNearDuplicateMemory(existing, 'Works at a startup in Bengaluru.'), false);
});

test('findRelevantOlderMessages recalls earlier topic matches alongside a 24-message recent window', () => {
  const messages: MessageRecord[] = Array.from({ length: 34 }, (_, idx) => {
    const ts = new Date(Date.UTC(2026, 11, 1, 10, idx)).toISOString();
    const content =
      idx === 2
        ? 'Mera dog Bruno labrador hai aur uska birthday December mein aata hai.'
        : `General daily check-in message number ${idx + 1}`;
    return {
      id: `m-${idx}`,
      contactId: 'c-test',
      accountTelegramId: 'acct_1',
      conversationId: 'private_tg_999',
      sender: idx % 2 === 0 ? 'contact' : 'ai',
      direction: idx % 2 === 0 ? 'incoming' : 'outgoing',
      content,
      messageType: 'text',
      mediaUrl: null,
      replyToMessageId: null,
      status: idx % 2 === 0 ? 'received' : 'sent',
      decisionAction: null,
      decisionReason: null,
      detectedLanguage: 'hinglish',
      matchedVoiceId: null,
      matchedLinkId: null,
      matchedProductId: null,
      telegramMessageId: idx + 1,
      readStatus: 'read',
      processingStatus: 'replied',
      processingError: null,
      replyAttempts: 0,
      createdAt: ts,
    };
  });

  const { recentMessages, recalledOlderMessages } = findRelevantOlderMessages(
    messages,
    'Bruno labrador dog kaisa hai aaj?',
    24,
    8
  );
  assert.equal(recentMessages.length, 24);
  assert.ok(recalledOlderMessages.some((m) => m.id === 'm-2'));
  assert.ok(extractTopicTokens('Bruno dog birthday').includes('bruno'));
});

test('buildDeterministicConversationSummary and buildAssistantSystemPrompt inject continuous memory & commitments', () => {
  const memories: MemoryItem[] = [
    {
      id: 'mem-1',
      contactId: 'c-test',
      memoryType: 'personal_detail',
      content: 'Based in Pune.',
      source: 'conversation',
      createdAt: '2026-12-14T08:00:00.000Z',
      updatedAt: '2026-12-14T08:00:00.000Z',
    },
    {
      id: 'mem-2',
      contactId: 'c-test',
      memoryType: 'pending_question',
      content: 'Asked: "What is the price of Aura Serum?"',
      source: 'conversation',
      createdAt: '2026-12-14T09:00:00.000Z',
      updatedAt: '2026-12-14T09:00:00.000Z',
    },
  ];
  const messages: MessageRecord[] = [
    {
      id: 'm1',
      contactId: 'c-test',
      accountTelegramId: 'acct_1',
      conversationId: 'private_tg_999',
      sender: 'contact',
      direction: 'incoming',
      content: 'What is the price of Aura Serum?',
      messageType: 'text',
      mediaUrl: null,
      replyToMessageId: null,
      status: 'received',
      decisionAction: null,
      decisionReason: null,
      detectedLanguage: 'english',
      matchedVoiceId: null,
      matchedLinkId: null,
      matchedProductId: null,
      telegramMessageId: 10,
      readStatus: 'unread',
      processingStatus: 'pending',
      processingError: null,
      replyAttempts: 0,
      createdAt: '2026-12-14T09:30:00.000Z',
    },
  ];

  const summary = buildDeterministicConversationSummary({
    contact: sampleContact,
    messages,
    memories,
  });
  assert.match(summary.summary, /Aman Verma/);
  assert.match(summary.summary, /Based in Pune/);
  assert.ok(summary.openCommitments.some((c) => /Aura Serum/i.test(c)));

  const prompt = buildAssistantSystemPrompt({
    personality: getDefaultSakshiPersonality('2026-12-14T00:00:00.000Z'),
    automation: sampleAutomation,
    contact: sampleContact,
    memories,
    plan: samplePlan,
    customInstructions: [],
    conversationSummary: summary,
    recalledOlderMessages: messages,
  });

  assert.match(prompt, /Rolling Conversation Summary:/);
  assert.match(prompt, /Open Commitments \/ Pending Follow-ups:/);
  assert.match(prompt, /Recalled Earlier Messages Matching Current Topic:/);
  assert.match(prompt, /extractedMemories/);
});
