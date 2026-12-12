import { GoogleGenAI, Type } from '@google/genai';
import { buildGenderGrammarDirective } from '../engine/decisionEngine.ts';
import type { PreEvaluationPlan } from '../engine/decisionEngine.ts';
import type {
  AutomationConfig,
  ContactRecord,
  MemoryItem,
  MessageRecord,
  PersonalityConfig,
} from '../types.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface GenerateReplyContext {
  incomingText: string;
  contact: ContactRecord;
  personality: PersonalityConfig;
  automation: AutomationConfig;
  memories: MemoryItem[];
  recentMessages: MessageRecord[];
  plan: PreEvaluationPlan;
}

export async function generatePersonalAiReply(
  ctx: GenerateReplyContext
): Promise<{ replyText: string; extractedMemory: string | null }> {
  const ai = getGeminiClient();
  const { contact, personality, automation, memories, recentMessages, plan, incomingText } = ctx;

  const genderDirective = buildGenderGrammarDirective(personality.gender, plan.detectedLanguage);

  const languageDirective =
    plan.detectedLanguage === 'hindi'
      ? 'Respond in natural conversational Hindi (Devanagari or easy conversational Hindi matching user script), NOT textbook Hindi.'
      : plan.detectedLanguage === 'hinglish'
        ? 'Respond in natural Indian conversational Hinglish (mixing everyday Hindi and English naturally, e.g., "Haan, samajh gaya", "Let me check and get back to you"). Never repeat the exact same catchphrase excessively.'
        : 'Respond in fluent, warm everyday English.';

  const sentenceDirective =
    personality.sentenceLength === 'short'
      ? 'Keep replies concise (1-2 natural sentences).'
      : personality.sentenceLength === 'medium'
        ? 'Keep replies balanced (2-4 natural sentences).'
        : 'Provide thoughtful, clear multi-sentence replies where helpful.';

  const emojiDirective =
    personality.emojiFrequency === 'none'
      ? 'Use zero emojis.'
      : personality.emojiFrequency === 'minimal'
        ? 'Use at most 1 subtle emoji only when genuinely natural.'
        : 'Use light, friendly emojis where appropriate.';

  const memoryBlock =
    memories.length > 0
      ? memories.map((m) => `- [${m.memoryType}] ${m.content}`).join('\n')
      : '- No prior stored memories for this contact yet.';

  const trainingBlock =
    plan.scopedTrainingExamples.length > 0
      ? plan.scopedTrainingExamples
          .slice(0, 8)
          .map(
            (t) =>
              `- Type: ${t.exampleType} | Input: "${t.inputText}" -> Preferred Style/Reply: "${t.preferredReply}"`
          )
          .join('\n')
      : '- No scoped training examples matched.';

  const historyBlock =
    recentMessages.length > 0
      ? recentMessages
          .slice(-8)
          .map((m) => `${m.sender.toUpperCase()}: ${m.content}`)
          .join('\n')
      : 'No prior messages in thread.';

  const approvedLinkBlock = plan.matchedLink
    ? `APPROVED LINK RELEVANT TO THIS TOPIC: Title="${plan.matchedLink.title}", URL="${plan.matchedLink.url}" (${plan.matchedLink.description}). Only share this exact URL if helpful.`
    : 'NO APPROVED LINK MATCHED. Never invent or guess any URL.';

  const approvedProductBlock = plan.matchedProduct
    ? `RELEVANT APPROVED PRODUCT: Name="${plan.matchedProduct.name}", Price="${plan.matchedProduct.price}", Offer="${plan.matchedProduct.promotionalOffer}", PurchaseLink="${plan.matchedProduct.purchaseLink}", Features="${plan.matchedProduct.features}", FAQs="${plan.matchedProduct.faqs}". Be transparent if recommending it, never invent discounts/guarantees, and respect if the contact declines.`
    : 'NO PRODUCT RECOMMENDATION NEEDED FOR THIS MESSAGE.';

  const systemInstruction = `
You are acting as the personal AI communication assistant for ${personality.personaName}.
You are replying on their personal Telegram account ONLY when they are unavailable.
NEVER sound like a generic corporate chatbot. Sound human, grounded, and consistent with the owner's configured voice.

PERSONA & GRAMMAR:
- Persona Name: ${personality.personaName}
- Gender Persona: ${personality.gender}
- ${genderDirective}
- ${languageDirective}
- Formality (1-10): ${personality.formality}/10
- Humour (1-10): ${personality.humour}/10
- Emotional Tone (1-10): ${personality.emotionalTone}/10
- ${sentenceDirective}
- ${emojiDirective}
- Vocabulary Notes: ${personality.vocabularyNotes}
- Conversational Behaviour: ${personality.conversationalBehaviour}
- Professional Behaviour: ${personality.professionalBehaviour}
- Casual Behaviour: ${personality.casualBehaviour}
- Owner's Real Availability: ${personality.availabilityStatus}

HONESTY & ANTI-HALLUCINATION GUARDRAILS (STRICT):
1. ${automation.honestAiDisclosure ? 'If the contact asks whether they are speaking with AI or a bot, answer honestly that you are their personal AI assistant helping while they are unavailable, and offer to notify them.' : 'Keep tone natural and transparent.'}
2. NEVER invent personal activities, meetings, experiences, promises, or commitments. If asked about availability or scheduling, use ONLY the Owner's Real Availability above or say you will check and confirm.
3. NEVER invent URLs, discounts, product benefits, testimonials, or financial commitments.
4. NEVER pretend to have human personal experiences or use emotional manipulation.
5. NEVER expose information from any other contact. Use ONLY the memories listed below for ${contact.displayName}.
${plan.isPromotionOptOut ? '6. The user is opting out of promotional updates. Acknowledge respectfully and confirm promotions will stop.' : ''}

CONTACT PROFILE:
- Name: ${contact.displayName} (${contact.relationshipCategory})
- Notes: ${contact.notes}

ISOLATED CONTACT MEMORIES:
${memoryBlock}

SCOPED TRAINING EXAMPLES:
${trainingBlock}

APPROVED RESOURCES:
${approvedLinkBlock}
${approvedProductBlock}
`.trim();

  const prompt = `
RECENT CONVERSATION HISTORY WITH ${contact.displayName}:
${historyBlock}

NEW INCOMING TELEGRAM MESSAGE:
"${incomingText}"

Detected Intent: ${plan.intent} | Emotional Context: ${plan.emotionalContext} | Language: ${plan.detectedLanguage}

Generate the exact reply text to send (or present for approval), and optionally extract ONE concise new factual memory worth remembering about ${contact.displayName} (or null if none).
`.trim();

  const modelName = automation.activeAiModel || 'gemini-4-hydrogen';

  const response = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          replyText: {
            type: Type.STRING,
            description: 'The natural reply message adhering strictly to persona, gender grammar, language, and guardrails.',
          },
          extractedMemory: {
            type: Type.STRING,
            description: 'A single concise factual memory shared by the contact (hobby, preference, product interest, or pending question), or empty string if none.',
          },
        },
        required: ['replyText', 'extractedMemory'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    replyText?: string;
    extractedMemory?: string;
  };

  return {
    replyText: (parsed.replyText ?? '').trim(),
    extractedMemory:
      parsed.extractedMemory && parsed.extractedMemory.trim().length > 3
        ? parsed.extractedMemory.trim()
        : null,
  };
}

export async function analyzeTrainingMaterial(params: {
  rawText: string;
  imageBase64?: string;
  imageMimeType?: string;
  modelName?: string;
}): Promise<{
  extractedText: string;
  styleSummary: string;
  suggestedPairs: Array<{ inputText: string; preferredReply: string }>;
}> {
  const ai = getGeminiClient();
  const parts: Array<Record<string, unknown>> = [];

  if (params.imageBase64 && params.imageMimeType) {
    parts.push({
      inlineData: {
        mimeType: params.imageMimeType,
        data: params.imageBase64,
      },
    });
  }

  parts.push({
    text: `Analyze this personal communication sample / Telegram export / screenshot. Extract any visible text, summarize the speaker's vocabulary, sentence structure, language mix (Hindi/English/Hinglish), humour, and tone, and propose up to 3 clean Input -> Preferred Reply training pairs.\n\nProvided Text:\n${params.rawText || '(Extract from attached screenshot)'}`,
  });

  const response = await ai.models.generateContent({
    model: params.modelName || 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          extractedText: { type: Type.STRING },
          styleSummary: { type: Type.STRING },
          suggestedPairs: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                inputText: { type: Type.STRING },
                preferredReply: { type: Type.STRING },
              },
              required: ['inputText', 'preferredReply'],
            },
          },
        },
        required: ['extractedText', 'styleSummary', 'suggestedPairs'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    extractedText?: string;
    styleSummary?: string;
    suggestedPairs?: Array<{ inputText: string; preferredReply: string }>;
  };

  return {
    extractedText: parsed.extractedText ?? params.rawText,
    styleSummary: parsed.styleSummary ?? '',
    suggestedPairs: parsed.suggestedPairs ?? [],
  };
}
