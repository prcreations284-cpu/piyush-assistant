import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGenderGrammarDirective,
  detectMessageLanguage,
  evaluateDecisionContext,
  filterTrainingExamplesByScope,
  isEligibleForWeeklyPromotion,
  matchApprovedLink,
  matchVoiceClip,
} from './decisionEngine.ts';
import type {
  AutomationConfig,
  ContactRecord,
  LinkResource,
  PersonalityConfig,
  ProductItem,
  TrainingExample,
  VoiceClip,
  WeeklyPromotionSettings,
} from '../types.ts';

const basePersonality: PersonalityConfig = {
  id: 1,
  personaName: 'Sakshi',
  gender: 'female',
  language: 'auto',
  formality: 3,
  humour: 7,
  emotionalTone: 8,
  sentenceLength: 'short',
  emojiFrequency: 'minimal',
  vocabularyNotes: '',
  conversationalBehaviour: '',
  professionalBehaviour: '',
  casualBehaviour: '',
  availabilityStatus: 'Available 10-6',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const baseAutomation: AutomationConfig = {
  id: 1,
  operatingMode: 'autonomous',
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
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const baseContact: ContactRecord = {
  id: 'c-1',
  telegramUserId: 'tg_123',
  accountTelegramId: 'acct_1',
  conversationId: 'private_tg_123',
  chatType: 'private',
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
  lastMessageAt: '2026-12-01T00:00:00.000Z',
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

const basePromoSettings: WeeklyPromotionSettings = {
  id: 1,
  enabled: true,
  frequency: 'once_per_week',
  preferredDay: 'Wednesday',
  preferredTime: '11:00',
  selectedProductIds: ['p-1'],
  eligibleCategories: ['Friend', 'Potential Customer'],
  promotionMessageTemplate: '',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

test('detectMessageLanguage respects contact overrides and auto-detects Hindi/Hinglish/English', () => {
  assert.equal(detectMessageLanguage('Hello there', 'hindi', 'english'), 'hindi');
  assert.equal(detectMessageLanguage('Bhai kal gym milte hain kya?', 'inherit', 'auto'), 'hinglish');
  assert.equal(detectMessageLanguage('नमस्ते, कैसे हैं आप?', 'inherit', 'auto'), 'hindi');
  assert.equal(detectMessageLanguage('Please send the quarterly invoice.', 'inherit', 'auto'), 'english');
});

test('buildGenderGrammarDirective enforces consistent male/female/neutral Hindi inflection', () => {
  assert.match(buildGenderGrammarDirective('male', 'hinglish'), /batata hoon/);
  assert.match(buildGenderGrammarDirective('female', 'hinglish'), /batati hoon/);
  assert.match(buildGenderGrammarDirective('neutral', 'hindi'), /gender-neutral/);
});

test('filterTrainingExamplesByScope isolates contact, category, and global training rules', () => {
  const examples: TrainingExample[] = [
    {
      id: '1',
      exampleType: 'correction',
      inputText: 'hi',
      originalAiReply: null,
      preferredReply: 'global reply',
      scope: 'global',
      scopeTarget: 'all',
      approved: true,
      createdAt: '',
    },
    {
      id: '2',
      exampleType: 'correction',
      inputText: 'hi',
      originalAiReply: null,
      preferredReply: 'friend reply',
      scope: 'category',
      scopeTarget: 'Friend',
      approved: true,
      createdAt: '',
    },
    {
      id: '3',
      exampleType: 'correction',
      inputText: 'hi',
      originalAiReply: null,
      preferredReply: 'other contact reply',
      scope: 'contact',
      scopeTarget: 'c-other',
      approved: true,
      createdAt: '',
    },
  ];
  const filtered = filterTrainingExamplesByScope(examples, baseContact);
  assert.equal(filtered.length, 2);
  assert.deepEqual(
    filtered.map((f) => f.id),
    ['1', '2']
  );
});

test('evaluateDecisionContext halts immediately on STOP AUTOMATION or sensitive topics', () => {
  const stopped = evaluateDecisionContext({
    incomingText: 'Hey bro',
    contact: baseContact,
    personality: basePersonality,
    automation: { ...baseAutomation, emergencyStopped: true },
    memories: [],
    trainingExamples: [],
    voiceClips: [],
    links: [],
    products: [],
    promotionSettings: basePromoSettings,
  });
  assert.equal(stopped.action, 'transfer_manual');
  assert.equal(stopped.shouldCallAi, false);

  const sensitive = evaluateDecisionContext({
    incomingText: 'There was a medical emergency and he is in the hospital right now.',
    contact: baseContact,
    personality: basePersonality,
    automation: baseAutomation,
    memories: [],
    trainingExamples: [],
    voiceClips: [],
    links: [],
    products: [],
    promotionSettings: basePromoSettings,
  });
  assert.equal(sensitive.action, 'notify_admin');
  assert.equal(sensitive.isSensitive, true);
  assert.equal(sensitive.shouldCallAi, false);
});

test('evaluateDecisionContext requests approval in Assisted Mode and ignores low-signal messages', () => {
  const assisted = evaluateDecisionContext({
    incomingText: 'Can you share your portfolio link?',
    contact: baseContact,
    personality: basePersonality,
    automation: { ...baseAutomation, operatingMode: 'assisted' },
    memories: [],
    trainingExamples: [],
    voiceClips: [],
    links: [
      {
        id: 'l-1',
        title: 'Portfolio',
        category: 'Portfolio',
        url: 'https://example.com',
        description: '',
        triggerKeywords: 'portfolio',
        approved: true,
        createdAt: '',
      },
    ],
    products: [],
    promotionSettings: basePromoSettings,
  });
  assert.equal(assisted.action, 'request_approval');
  assert.equal(assisted.matchedLink?.id, 'l-1');

  const ok = evaluateDecisionContext({
    incomingText: 'ok',
    contact: baseContact,
    personality: basePersonality,
    automation: baseAutomation,
    memories: [],
    trainingExamples: [],
    voiceClips: [],
    links: [],
    products: [],
    promotionSettings: basePromoSettings,
  });
  assert.equal(ok.action, 'ignore');
  assert.equal(ok.shouldCallAi, false);
});

test('isEligibleForWeeklyPromotion enforces 7-day cooldown and opt-out respect', () => {
  const now = new Date('2026-12-10T10:00:00.000Z');
  assert.equal(isEligibleForWeeklyPromotion(baseContact, basePromoSettings, now).eligible, true);

  const optedOut = { ...baseContact, promotionalOptIn: false };
  assert.equal(isEligibleForWeeklyPromotion(optedOut, basePromoSettings, now).eligible, false);

  const recentPromo = { ...baseContact, lastPromotedAt: '2026-12-08T10:00:00.000Z' };
  assert.equal(isEligibleForWeeklyPromotion(recentPromo, basePromoSettings, now).eligible, false);
});

test('matchVoiceClip and matchApprovedLink only match valid uploaded/approved resources', () => {
  const clips: VoiceClip[] = [
    {
      id: 'v-1',
      label: 'Greeting',
      category: 'Greetings',
      situationalTags: 'hello, namaste',
      transcript: 'Hello!',
      genderMatch: 'male',
      language: 'hinglish',
      fileUrl: '/uploads/greeting.ogg',
      durationSeconds: 4,
      createdAt: '',
    },
    {
      id: 'v-2',
      label: 'Empty clip',
      category: 'Greetings',
      situationalTags: 'hey',
      transcript: 'Hey!',
      genderMatch: 'male',
      language: 'hinglish',
      fileUrl: '',
      durationSeconds: 4,
      createdAt: '',
    },
  ];

  assert.equal(matchVoiceClip('Namaste bhai!', clips, 'male', 'hinglish')?.id, 'v-1');
  assert.equal(matchVoiceClip('Hey bro', clips, 'male', 'hinglish'), null);

  const links: LinkResource[] = [
    {
      id: 'l-2',
      title: 'Store',
      category: 'Product',
      url: 'https://store.example.com',
      description: '',
      triggerKeywords: 'skincare, serum',
      approved: true,
      createdAt: '',
    },
  ];
  assert.equal(matchApprovedLink('Looking for a skincare serum', links)?.id, 'l-2');
});

test('evaluateDecisionContext enforces >= 15s delay in Flirty Mode and halts on minor safety risk', () => {
  const flirtPlan = evaluateDecisionContext({
    incomingText: 'Aaj kya pehna hai?',
    contact: {
      ...baseContact,
      flirtyModeEnabled: true,
      flirtIntensity: 50,
      flirtResponseDelaySeconds: 18,
    },
    personality: basePersonality,
    automation: baseAutomation,
    memories: [],
    trainingExamples: [],
    voiceClips: [],
    links: [],
    products: [],
    promotionSettings: basePromoSettings,
  });
  assert.equal(flirtPlan.flirtyModeActive, true);
  assert.ok(flirtPlan.delaySeconds >= 18);
  assert.ok(flirtPlan.flirtIntensity >= 50);

  const minorBlocked = evaluateDecisionContext({
    incomingText: 'I am 16 years old, flirt with me',
    contact: {
      ...baseContact,
      flirtyModeEnabled: true,
      flirtIntensity: 90,
      flirtResponseDelaySeconds: 15,
    },
    personality: basePersonality,
    automation: baseAutomation,
    memories: [],
    trainingExamples: [],
    voiceClips: [],
    links: [],
    products: [],
    promotionSettings: basePromoSettings,
  });
  assert.equal(minorBlocked.action, 'notify_admin');
  assert.equal(minorBlocked.shouldCallAi, false);
  assert.equal(minorBlocked.flirtyModeActive, false);
});
