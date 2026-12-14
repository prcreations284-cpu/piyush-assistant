import type {
  AutomationConfig,
  ContactRecord,
  DecisionAction,
  LanguagePreference,
  LinkResource,
  MemoryItem,
  PersonaGender,
  PersonalityConfig,
  ProductItem,
  TrainingExample,
  VoiceClip,
  WeeklyPromotionSettings,
} from '../types.ts';
import {
  clampFlirtDelay,
  clampFlirtIntensity,
  evaluateFlirtAdaptation,
  type FlirtEvaluation,
} from './flirtyMode.ts';

export interface DecisionInput {
  incomingText: string;
  contact: ContactRecord;
  personality: PersonalityConfig;
  automation: AutomationConfig;
  memories: MemoryItem[];
  trainingExamples: TrainingExample[];
  voiceClips: VoiceClip[];
  links: LinkResource[];
  products: ProductItem[];
  promotionSettings: WeeklyPromotionSettings;
  now?: Date;
}

export interface PreEvaluationPlan {
  action: DecisionAction;
  reason: string;
  detectedLanguage: 'hindi' | 'english' | 'hinglish';
  intent: string;
  urgency: 'low' | 'medium' | 'high';
  emotionalContext: string;
  shouldCallAi: boolean;
  delaySeconds: number;
  isSensitive: boolean;
  isAiIdentityQuery: boolean;
  isPromotionOptOut: boolean;
  requiresAdminAttention: boolean;
  matchedVoiceClip: VoiceClip | null;
  matchedLink: LinkResource | null;
  matchedProduct: ProductItem | null;
  scopedTrainingExamples: TrainingExample[];
  flirtyModeActive: boolean;
  flirtIntensity: number;
  isMediaCallRequest: boolean;
  flirtEvaluation: FlirtEvaluation;
}

const HINDI_DEVANAGARI_REGEX = /[\u0900-\u097F]/;
const HINGLISH_TOKENS = [
  'haan',
  'nahi',
  'nahin',
  'bhai',
  'yaar',
  'kya',
  'kaise',
  'achha',
  'accha',
  'theek',
  'thik',
  'samajh',
  'batata',
  'batati',
  'hoon',
  'hun',
  'karo',
  'karna',
  'kal',
  'aaj',
  'abhi',
  'batao',
  'milte',
  'dekh',
  'shukriya',
  'ji',
  'mein',
  'hain',
  'hai',
  'bhejo',
  'chahiye',
];

const SENSITIVE_KEYWORDS = [
  'hospital',
  'emergency',
  'accident',
  'passed away',
  'death',
  'funeral',
  'police',
  'legal notice',
  'lawyer',
  'court',
  'fraud',
  'scam',
  'otp',
  'bank password',
  'pin number',
  'suicide',
  'self harm',
  'crisis',
];

const AI_IDENTITY_PATTERNS = [
  'are you ai',
  'are you an ai',
  'are you a bot',
  'am i talking to ai',
  'is this ai',
  'chatbot',
  'automated reply',
  'kya tum ai ho',
  'bot hai kya',
  'real person',
];

const PROMO_OPT_OUT_PATTERNS = [
  'stop promo',
  'no promo',
  'no promotions',
  'stop sending offers',
  'not interested in buying',
  'unsubscribe',
  'mat bhejo',
  'offers mat bhejna',
  'don\'t promote',
];

const LOW_SIGNAL_MESSAGES = new Set([
  'ok',
  'okay',
  'k',
  'kk',
  'hmm',
  'hmmm',
  '👍',
  '👌',
  '🙏',
  'noted',
  'alright',
]);

export function detectMessageLanguage(
  text: string,
  contactOverride: LanguagePreference | 'inherit',
  globalPreference: LanguagePreference
): 'hindi' | 'english' | 'hinglish' {
  if (contactOverride !== 'inherit' && contactOverride !== 'auto') {
    return contactOverride;
  }
  if (globalPreference !== 'auto' && contactOverride === 'inherit') {
    return globalPreference;
  }

  const trimmed = text.trim();
  if (HINDI_DEVANAGARI_REGEX.test(trimmed)) {
    return 'hindi';
  }
  const words = trimmed.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const hinglishHits = words.filter((w) => HINGLISH_TOKENS.includes(w)).length;
  if (hinglishHits >= 1) {
    return 'hinglish';
  }
  return 'english';
}

export function buildGenderGrammarDirective(
  gender: PersonaGender,
  language: 'hindi' | 'english' | 'hinglish'
): string {
  if (language === 'english') {
    if (gender === 'male') {
      return 'Use natural conversational English reflecting a male persona when relevant.';
    }
    if (gender === 'female') {
      return 'Use natural conversational English reflecting a female persona when relevant.';
    }
    return 'Use clear, neutral conversational English without gendered self-references.';
  }

  if (gender === 'male') {
    return 'CRITICAL GRAMMAR RULE: Use masculine first-person Hindi/Hinglish verb forms consistently (e.g., "Main dekh ke batata hoon", "samajh gaya", "bhej raha hoon"). Never switch to feminine verb endings.';
  }
  if (gender === 'female') {
    return 'CRITICAL GRAMMAR RULE: Use feminine first-person Hindi/Hinglish verb forms consistently (e.g., "Main dekh ke batati hoon", "samajh gayi", "bhej rahi hoon"). Never switch to masculine verb endings.';
  }
  return 'CRITICAL GRAMMAR RULE: Use gender-neutral Hindi/Hinglish phrasing (e.g., "Abhi check karke update mil jayega", "Details share ki ja rahi hain") and avoid gendered first-person endings like batata/batati.';
}

export function filterTrainingExamplesByScope(
  examples: TrainingExample[],
  contact: ContactRecord
): TrainingExample[] {
  return examples.filter((ex) => {
    if (!ex.approved) return false;
    if (ex.scope === 'global') return true;
    if (ex.scope === 'category') return ex.scopeTarget === contact.relationshipCategory;
    if (ex.scope === 'contact') return ex.scopeTarget === contact.id;
    return false;
  });
}

export function isEligibleForWeeklyPromotion(
  contact: ContactRecord,
  settings: WeeklyPromotionSettings,
  now: Date = new Date()
): { eligible: boolean; reason: string } {
  if (!settings.enabled) {
    return { eligible: false, reason: 'Weekly promotions are disabled.' };
  }
  if (!contact.promotionalOptIn) {
    return { eligible: false, reason: 'Contact has opted out of promotional recommendations.' };
  }
  if (!settings.eligibleCategories.includes(contact.relationshipCategory)) {
    return { eligible: false, reason: 'Contact relationship category is excluded from promotions.' };
  }
  if (contact.lastPromotedAt) {
    const lastMs = new Date(contact.lastPromotedAt).getTime();
    const minDays =
      settings.frequency === 'once_per_week'
        ? 7
        : settings.frequency === 'biweekly'
          ? 14
          : 30;
    const elapsedDays = (now.getTime() - lastMs) / (1000 * 60 * 60 * 24);
    if (elapsedDays < minDays) {
      return {
        eligible: false,
        reason: `Cooldown active (${elapsedDays.toFixed(1)}/${minDays} days elapsed since last promotion).`,
      };
    }
  }
  return { eligible: true, reason: 'Contact meets weekly promotion eligibility criteria.' };
}

export function matchVoiceClip(
  text: string,
  clips: VoiceClip[],
  gender: PersonaGender,
  language: 'hindi' | 'english' | 'hinglish'
): VoiceClip | null {
  const lower = text.toLowerCase();
  const words = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

  for (const clip of clips) {
    if (!clip.fileUrl) continue; // Only match clips that have an uploaded playable audio recording
    if (clip.genderMatch !== 'any' && clip.genderMatch !== gender) continue;
    if (clip.language !== 'auto' && clip.language !== language) continue;

    const tags = clip.situationalTags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tags.some((tag) => words.includes(tag) || lower.includes(tag))) {
      return clip;
    }
  }
  return null;
}

export function matchApprovedLink(text: string, links: LinkResource[]): LinkResource | null {
  const lower = text.toLowerCase();
  for (const link of links) {
    if (!link.approved) continue;
    const keywords = link.triggerKeywords
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (keywords.some((kw) => lower.includes(kw))) {
      return link;
    }
  }
  return null;
}

export function matchRelevantProduct(
  text: string,
  products: ProductItem[],
  contact: ContactRecord,
  promotionSettings: WeeklyPromotionSettings,
  now: Date = new Date()
): ProductItem | null {
  const lower = text.toLowerCase();
  const isDirectEnquiry =
    lower.includes('price') ||
    lower.includes('buy') ||
    lower.includes('product') ||
    lower.includes('serum') ||
    lower.includes('kit') ||
    lower.includes('advisory') ||
    lower.includes('book') ||
    lower.includes('offer') ||
    lower.includes('cost') ||
    lower.includes('kitne ka');

  const promoCheck = isEligibleForWeeklyPromotion(contact, promotionSettings, now);
  if (!isDirectEnquiry && !promoCheck.eligible) {
    return null;
  }

  for (const product of products) {
    if (!product.active) continue;
    if (!isDirectEnquiry && !promotionSettings.selectedProductIds.includes(product.id)) {
      continue;
    }
    const haystack = `${product.name} ${product.description} ${product.features} ${product.targetAudience}`.toLowerCase();
    const keywords = haystack
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const uniqueKeywords = Array.from(new Set(keywords));
    const matches = uniqueKeywords.filter((kw) => lower.includes(kw));
    if (matches.length >= 2 || lower.includes(product.name.toLowerCase().split(' ')[0])) {
      return product;
    }
  }
  return null;
}

export function evaluateDecisionContext(input: DecisionInput): PreEvaluationPlan {
  const {
    incomingText,
    contact,
    personality,
    automation,
    trainingExamples,
    voiceClips,
    links,
    products,
    promotionSettings,
    now = new Date(),
  } = input;

  const lower = incomingText.trim().toLowerCase();
  const detectedLanguage = detectMessageLanguage(
    incomingText,
    contact.languageOverride,
    personality.language
  );
  const scopedTrainingExamples = filterTrainingExamplesByScope(trainingExamples, contact);

  const flirtEvaluation = evaluateFlirtAdaptation({
    flirtyModeEnabled: Boolean(contact.flirtyModeEnabled),
    currentIntensity: clampFlirtIntensity(contact.flirtIntensity),
    incomingText,
  });

  const isSensitive =
    SENSITIVE_KEYWORDS.some((kw) => lower.includes(kw)) || flirtEvaluation.isMinorRisk;
  const isAiIdentityQuery = AI_IDENTITY_PATTERNS.some((pat) => lower.includes(pat));
  const isPromotionOptOut = PROMO_OPT_OUT_PATTERNS.some((pat) => lower.includes(pat));
  const flirtyModeActive = Boolean(contact.flirtyModeEnabled) && !flirtEvaluation.isMinorRisk;
  const effectiveFlirtIntensity = flirtEvaluation.nextIntensity;

  let intent = 'general_conversation';
  let urgency: 'low' | 'medium' | 'high' = 'low';
  let emotionalContext = 'neutral';

  if (isSensitive) {
    intent = 'sensitive_personal_or_urgent';
    urgency = 'high';
    emotionalContext = 'sensitive_or_distressed';
  } else if (isPromotionOptOut) {
    intent = 'promotion_opt_out';
    emotionalContext = 'firm_boundary';
  } else if (isAiIdentityQuery) {
    intent = 'ai_identity_enquiry';
  } else if (
    lower.includes('price') ||
    lower.includes('buy') ||
    lower.includes('book') ||
    lower.includes('advisory') ||
    lower.includes('service') ||
    lower.includes('offer')
  ) {
    intent = 'business_or_sales_enquiry';
    urgency = 'medium';
  } else if (lower.includes('free') || lower.includes('available') || lower.includes('meet') || lower.includes('call')) {
    intent = 'availability_check';
    urgency = 'medium';
  } else if (/^(hi|hello|hey|namaste|hii|yo|good morning|good evening)\b/i.test(lower)) {
    intent = 'greeting';
  } else if (lower.includes('?')) {
    intent = 'question';
    urgency = 'medium';
  }

  const matchedVoiceClip = matchVoiceClip(incomingText, voiceClips, personality.gender, detectedLanguage);
  const matchedLink = matchApprovedLink(incomingText, links);
  let matchedProduct = isSensitive
    ? null
    : matchRelevantProduct(incomingText, products, contact, promotionSettings, now);
  if (!matchedProduct && !isSensitive && contact.salesModeEnabled && contact.salesProductInstructions.trim()) {
    const salesLower = contact.salesProductInstructions.toLowerCase();
    matchedProduct =
      products.find((p) => {
        if (!p.active) return false;
        const firstWord = p.name.toLowerCase().split(/\s+/)[0] || '';
        return (
          salesLower.includes(p.name.toLowerCase()) ||
          (firstWord.length >= 3 && salesLower.includes(firstWord))
        );
      }) || null;
  }

  // 1. Emergency stop or Manual Mode or Contact Manual Takeover
  if (automation.emergencyStopped) {
    return {
      action: 'transfer_manual',
      reason: 'Emergency STOP AUTOMATION is active. All replies require manual handling.',
      detectedLanguage,
      intent,
      urgency,
      emotionalContext,
      shouldCallAi: false,
      delaySeconds: 0,
      isSensitive,
      isAiIdentityQuery,
      isPromotionOptOut,
      requiresAdminAttention: true,
      matchedVoiceClip: null,
      matchedLink: null,
      matchedProduct: null,
      scopedTrainingExamples,
      flirtyModeActive,
      flirtIntensity: effectiveFlirtIntensity,
      isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
      flirtEvaluation,
    };
  }

  if (contact.manualTakeover || !contact.automationAllowed || automation.operatingMode === 'manual') {
    return {
      action: 'transfer_manual',
      reason: contact.manualTakeover
        ? `Manual takeover is enabled for ${contact.displayName}.`
        : !contact.automationAllowed
          ? `Automation is disabled for ${contact.displayName}.`
          : 'System is operating in Manual Mode.',
      detectedLanguage,
      intent,
      urgency,
      emotionalContext,
      shouldCallAi: false,
      delaySeconds: 0,
      isSensitive,
      isAiIdentityQuery,
      isPromotionOptOut,
      requiresAdminAttention: true,
      matchedVoiceClip: null,
      matchedLink: null,
      matchedProduct: null,
      scopedTrainingExamples,
      flirtyModeActive,
      flirtIntensity: effectiveFlirtIntensity,
      isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
      flirtEvaluation,
    };
  }

  // 2. Sensitive topic pause
  if (isSensitive && automation.sensitiveTopicPause) {
    return {
      action: 'notify_admin',
      reason: flirtEvaluation.isMinorRisk
        ? 'Minor safety rule triggered: romantic/flirtatious conversation halted and admin notified.'
        : 'Sensitive or emergency keywords detected. Automation paused and admin notified.',
      detectedLanguage,
      intent,
      urgency: 'high',
      emotionalContext,
      shouldCallAi: false,
      delaySeconds: 0,
      isSensitive: true,
      isAiIdentityQuery,
      isPromotionOptOut,
      requiresAdminAttention: true,
      matchedVoiceClip: null,
      matchedLink: null,
      matchedProduct: null,
      scopedTrainingExamples,
      flirtyModeActive: false,
      flirtIntensity: effectiveFlirtIntensity,
      isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
      flirtEvaluation,
    };
  }

  // 3. Low-signal acknowledgment -> ignore / wait
  if (LOW_SIGNAL_MESSAGES.has(lower)) {
    return {
      action: 'ignore',
      reason: 'Short acknowledgment message requires no automated reply.',
      detectedLanguage,
      intent: 'acknowledgment',
      urgency: 'low',
      emotionalContext,
      shouldCallAi: false,
      delaySeconds: 0,
      isSensitive: false,
      isAiIdentityQuery: false,
      isPromotionOptOut: false,
      requiresAdminAttention: false,
      matchedVoiceClip: null,
      matchedLink: null,
      matchedProduct: null,
      scopedTrainingExamples,
      flirtyModeActive,
      flirtIntensity: effectiveFlirtIntensity,
      isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
      flirtEvaluation,
    };
  }

  const baseDelay = contact.replyDelaySeconds || automation.defaultDelaySeconds;
  const effectiveDelay = flirtyModeActive
    ? Math.max(baseDelay, clampFlirtDelay(contact.flirtResponseDelaySeconds))
    : baseDelay;

  // 4. Assisted mode or per-contact rule requiring approval
  if (
    automation.operatingMode === 'assisted' ||
    contact.customRuleAction === 'request_approval'
  ) {
    return {
      action: 'request_approval',
      reason:
        automation.operatingMode === 'assisted'
          ? `Assisted Mode active${flirtyModeActive ? ` (Flirty Mode ON · ${effectiveFlirtIntensity}%)` : ''}: AI generated a contextual draft for admin approval.`
          : 'Contact rule requires admin approval before sending.',
      detectedLanguage,
      intent,
      urgency,
      emotionalContext,
      shouldCallAi: true,
      delaySeconds: effectiveDelay,
      isSensitive: false,
      isAiIdentityQuery,
      isPromotionOptOut,
      requiresAdminAttention: true,
      matchedVoiceClip,
      matchedLink,
      matchedProduct,
      scopedTrainingExamples,
      flirtyModeActive,
      flirtIntensity: effectiveFlirtIntensity,
      isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
      flirtEvaluation,
    };
  }

  // 5. Custom contact rule overrides in Autonomous Mode
  if (contact.customRuleAction !== 'auto') {
    const ruleAction = contact.customRuleAction;
    const needsAi =
      ruleAction === 'reply_immediately' ||
      ruleAction === 'reply_delayed' ||
      ruleAction === 'ask_followup';
    return {
      action: ruleAction,
      reason: `Applied contact-specific decision rule (${ruleAction})${flirtyModeActive ? ` with Flirty Mode (${effectiveFlirtIntensity}%)` : ''}.`,
      detectedLanguage,
      intent,
      urgency,
      emotionalContext,
      shouldCallAi: needsAi,
      delaySeconds:
        ruleAction === 'reply_delayed'
          ? Math.max(effectiveDelay, 5)
          : flirtyModeActive
            ? effectiveDelay
            : 0,
      isSensitive: false,
      isAiIdentityQuery,
      isPromotionOptOut,
      requiresAdminAttention: ruleAction === 'notify_admin' || ruleAction === 'transfer_manual',
      matchedVoiceClip,
      matchedLink,
      matchedProduct,
      scopedTrainingExamples,
      flirtyModeActive,
      flirtIntensity: effectiveFlirtIntensity,
      isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
      flirtEvaluation,
    };
  }

  // 6. Autonomous decision
  return {
    action: effectiveDelay > 0 ? 'reply_delayed' : 'reply_immediately',
    reason: `Autonomous Mode approved ${effectiveDelay > 0 ? `${effectiveDelay}s delayed` : 'immediate'} reply in ${detectedLanguage}${flirtyModeActive ? ` (Flirty Mode ON · ${effectiveFlirtIntensity}%)` : ''}.`,
    detectedLanguage,
    intent,
    urgency,
    emotionalContext,
    shouldCallAi: true,
    delaySeconds: effectiveDelay,
    isSensitive: false,
    isAiIdentityQuery,
    isPromotionOptOut,
    requiresAdminAttention: matchedProduct !== null && intent === 'business_or_sales_enquiry',
    matchedVoiceClip,
    matchedLink,
    matchedProduct,
    scopedTrainingExamples,
    flirtyModeActive,
    flirtIntensity: effectiveFlirtIntensity,
    isMediaCallRequest: flirtEvaluation.isMediaCallRequest,
    flirtEvaluation,
  };
}
