import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAssistantSystemPrompt,
  DEFAULT_ASSISTANT_NAME,
  enforceStrictEmojiRule,
  getDefaultSakshiPersonality,
  parseTrainingChatFallback,
} from './promptBuilder.ts';
import type { PreEvaluationPlan } from './decisionEngine.ts';
import type { AutomationConfig, ContactRecord, TrainingInstruction } from '../types.ts';

const baseAutomation: AutomationConfig = {
  id: 1,
  operatingMode: 'assisted',
  emergencyStopped: false,
  defaultDelaySeconds: 8,
  quietHoursEnabled: false,
  quietHoursStart: '23:00',
  quietHoursEnd: '07:00',
  honestAiDisclosure: true,
  sensitiveTopicPause: true,
  maxRepliesPerHour: 30,
  activeAiModel: 'meta/llama-3.1-8b-instruct',
  aiBaseUrl: 'https://integrate.api.nvidia.com/v1',
  updatedAt: '2026-12-13T00:00:00.000Z',
};

const baseContact: ContactRecord = {
  id: 'c-1',
  telegramUserId: 'tg_111',
  displayName: 'Rohan',
  username: '@rohan',
  phone: '',
  relationshipCategory: 'Friend',
  languageOverride: 'inherit',
  automationAllowed: true,
  manualTakeover: false,
  customRuleAction: 'auto',
  replyDelaySeconds: 5,
  promotionalOptIn: true,
  lastPromotedAt: null,
  notes: '',
  lastMessageAt: '2026-12-13T00:00:00.000Z',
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
  onlineStatus: 'unknown',
  lastSeenAt: null,
  unreadCount: 0,
  lastMessagePreview: '',
};

const basePlan: PreEvaluationPlan = {
  action: 'request_approval',
  reason: 'Assisted mode',
  detectedLanguage: 'hinglish',
  intent: 'general_conversation',
  urgency: 'low',
  emotionalContext: 'neutral',
  shouldCallAi: true,
  delaySeconds: 8,
  isSensitive: false,
  isAiIdentityQuery: false,
  isPromotionOptOut: false,
  requiresAdminAttention: true,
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
    reason: 'Flirty Mode is OFF',
    isReciprocalFlirt: false,
    isDiscomfortOrBoundary: false,
    isMinorRisk: false,
    isMediaCallRequest: false,
  },
};

test('getDefaultSakshiPersonality provides Delhi NCR massage therapist persona and strict 5-emoji rules', () => {
  const sakshi = getDefaultSakshiPersonality('2026-12-13T00:00:00.000Z');
  assert.equal(sakshi.personaName, DEFAULT_ASSISTANT_NAME);
  assert.equal(sakshi.personaName, 'Sakshi');
  assert.equal(sakshi.gender, 'female');
  assert.equal(sakshi.language, 'hinglish');
  assert.equal(sakshi.sentenceLength, 'short');
  assert.match(sakshi.conversationalBehaviour, /Delhi NCR/i);
  assert.match(sakshi.conversationalBehaviour, /massage therapist/i);
  assert.match(sakshi.conversationalBehaviour, /paralysis/i);
  assert.equal(sakshi.casualBehaviour.includes('🥰'), false);
  assert.equal(sakshi.casualBehaviour.includes('😊'), false);
});

test('buildAssistantSystemPrompt enforces Priority 1 > Priority 2 > Priority 3 and safety guardrails', () => {
  const sakshi = getDefaultSakshiPersonality('2026-12-13T00:00:00.000Z');
  const instructions: TrainingInstruction[] = [
    {
      id: 'ti-1',
      instruction: "Don't entertain disrespectful people.",
      category: 'boundary',
      active: true,
      sourceMessageId: null,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'ti-2',
      instruction: 'Paused rule should not appear',
      category: 'style',
      active: false,
      sourceMessageId: null,
      createdAt: '',
      updatedAt: '',
    },
  ];

  const prompt = buildAssistantSystemPrompt({
    personality: { ...sakshi, personaName: 'Riya' },
    automation: baseAutomation,
    contact: baseContact,
    memories: [],
    plan: basePlan,
    customInstructions: instructions,
  });

  const idxSafety = prompt.indexOf('CORE SAFETY & HONESTY RULES');
  const idxP1 = prompt.indexOf('PRIORITY 1 — CUSTOM TRAINING INSTRUCTIONS');
  const idxP2 = prompt.indexOf('PRIORITY 2 — SELECTED ASSISTANT PERSONALITY');
  const idxP3 = prompt.indexOf('PRIORITY 3 — DEFAULT CONVERSATION STYLE');

  assert.ok(idxSafety !== -1 && idxP1 > idxSafety && idxP2 > idxP1 && idxP3 > idxP2);
  assert.match(prompt, /Don't entertain disrespectful people\./);
  assert.equal(prompt.includes('Paused rule should not appear'), false);
  assert.match(prompt, /Assistant Name: Riya/);
  assert.match(prompt, /batati hoon/);
});

test('buildAssistantSystemPrompt embeds Sakshi Delhi NCR backstory, workplace privacy, financial honesty, and strict emoji allowlist', () => {
  const sakshi = getDefaultSakshiPersonality('2026-12-13T00:00:00.000Z');
  const prompt = buildAssistantSystemPrompt({
    personality: sakshi,
    automation: baseAutomation,
    contact: baseContact,
    memories: [],
    plan: basePlan,
    customInstructions: [],
  });

  assert.match(prompt, /SAKSHI CHARACTER IDENTITY & BACKSTORY/);
  assert.match(prompt, /Delhi NCR/);
  assert.match(prompt, /massage therapist at a spa that serves male clients/i);
  assert.match(prompt, /mother is elderly.*father has paralysis/i);
  assert.match(prompt, /fictional conversational persona/i);
  assert.match(prompt, /NEVER invent or disclose a real spa name or specific workplace address/i);
  assert.match(prompt, /NEVER invent paid services/i);
  assert.match(prompt, /STRICT EMOJI RULE: You are allowed to use ONLY these 5 emojis: 😂 ❤️ 😢 💔 👍/);
  assert.match(prompt, /RESPECT & BOUNDARIES/);
});

test('enforceStrictEmojiRule allows only 😂 ❤️ 😢 💔 👍 while preserving text, numbers, and || separators', () => {
  assert.equal(
    enforceStrictEmojiRule('Delhi NCR mein hi yaar 😊, privacy rakhni padti hai 🥰 😂 || Tum batao? ❤️'),
    'Delhi NCR mein hi yaar, privacy rakhni padti hai 😂 || Tum batao? ❤️'
  );
  assert.equal(
    enforceStrictEmojiRule('Price ₹1,499 aur 30% discount 👍 ❤ 😢 💔 🔥😍🙏🇮🇳'),
    'Price ₹1,499 aur 30% discount 👍 ❤️ 😢 💔'
  );
  assert.equal(
    enforceStrictEmojiRule('Spa uniform hi pehni hai aaj 😂\nTum kaise ho? 😉'),
    'Spa uniform hi pehni hai aaj 😂\nTum kaise ho?'
  );
});

test('parseTrainingChatFallback extracts training rules and rename requests cleanly without disallowed emojis', () => {
  const ruleTurn = parseTrainingChatFallback(
    "Be more funny and playful. Don't send long messages.",
    'Sakshi'
  );
  assert.equal(ruleTurn.extractedInstructions.length, 2);
  assert.equal(ruleTurn.extractedInstructions[0].category, 'personality');
  assert.equal(ruleTurn.extractedInstructions[1].category, 'boundary');
  assert.equal(ruleTurn.assistantReply.includes('😊'), false);

  const renameTurn = parseTrainingChatFallback('Change your name to Ananya', 'Sakshi');
  assert.equal(renameTurn.suggestedName, 'Ananya');
  assert.match(renameTurn.assistantReply, /Ananya/);
  assert.equal(renameTurn.assistantReply.includes('😊'), false);
});

test('buildAssistantSystemPrompt isolates Flirty Mode to enabled contacts and enforces media call honesty', () => {
  const sakshi = getDefaultSakshiPersonality('2026-12-13T00:00:00.000Z');
  const normalPrompt = buildAssistantSystemPrompt({
    personality: sakshi,
    automation: baseAutomation,
    contact: baseContact,
    memories: [],
    plan: basePlan,
    customInstructions: [],
  });
  assert.equal(normalPrompt.includes('PER-CONTACT FLIRTY MODE'), false);

  const flirtyPrompt = buildAssistantSystemPrompt({
    personality: sakshi,
    automation: baseAutomation,
    contact: { ...baseContact, flirtyModeEnabled: true, flirtIntensity: 70 },
    memories: [],
    plan: {
      ...basePlan,
      flirtyModeActive: true,
      flirtIntensity: 70,
      isMediaCallRequest: true,
    },
    customInstructions: [],
  });
  assert.match(flirtyPrompt, /PER-CONTACT FLIRTY MODE/);
  assert.match(flirtyPrompt, /70%: ROMANTIC & BOLD/);
  assert.match(flirtyPrompt, /VOICE\/VIDEO\/PHOTO REQUEST DETECTED/);
  assert.match(flirtyPrompt, /NEVER fabricate personal photos/);
  assert.match(flirtyPrompt, /NEVER pretend that real-world sexual services or physical encounters exist/);
});

test('buildAssistantSystemPrompt injects isolated per-contact AI Guide, Sales Mode, and Custom Personality', () => {
  const sakshi = getDefaultSakshiPersonality('2026-12-13T00:00:00.000Z');
  const prompt = buildAssistantSystemPrompt({
    personality: sakshi,
    automation: baseAutomation,
    contact: {
      ...baseContact,
      personalityMode: 'custom',
      customPersonalityPrompt: 'Speak like a warm supportive close friend',
      salesModeEnabled: true,
      salesProductInstructions: 'Introduce Aura Vitamin C Serum benefits naturally',
      flirtyModeEnabled: true,
      flirtIntensity: 55,
    },
    memories: [],
    plan: { ...basePlan, flirtyModeActive: true, flirtIntensity: 55 },
    customInstructions: [],
    contactInstructions: [
      {
        id: 'ci-1',
        contactId: 'c-1',
        instruction: 'Never mention work shifts',
        category: 'boundary',
        active: true,
        sourceMessageId: null,
        createdAt: '',
        updatedAt: '',
      },
    ],
  });

  assert.match(prompt, /PER-CONTACT CUSTOM PERSONALITY/);
  assert.match(prompt, /PER-CONTACT AI GUIDE INSTRUCTIONS/);
  assert.match(prompt, /Never mention work shifts/);
  assert.match(prompt, /PER-CONTACT SALES MODE/);
  assert.match(prompt, /Aura Vitamin C Serum/);
  assert.match(prompt, /MULTI-MODE COORDINATION/);
});
