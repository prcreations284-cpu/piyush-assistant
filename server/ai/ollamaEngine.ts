import { buildGenderGrammarDirective } from '../engine/decisionEngine.ts';
import type { PreEvaluationPlan } from '../engine/decisionEngine.ts';
import type {
  AutomationConfig,
  ContactRecord,
  MemoryItem,
  MessageRecord,
  PersonalityConfig,
} from '../types.ts';

function resolveOllamaBaseUrl(overrideUrl?: string): string {
  const raw = (overrideUrl || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').trim();
  return raw.replace(/\/+$/, '');
}

function buildOllamaHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = process.env.OLLAMA_API_KEY;
  if (apiKey && apiKey !== 'MY_OLLAMA_API_KEY') {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export async function listOllamaModels(baseUrlOverride?: string): Promise<{
  reachable: boolean;
  baseUrl: string;
  models: string[];
  error?: string;
}> {
  const baseUrl = resolveOllamaBaseUrl(baseUrlOverride);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: buildOllamaHeaders(),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return {
        reachable: false,
        baseUrl,
        models: [],
        error: `Ollama returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return {
      reachable: true,
      baseUrl,
      models: (data.models || []).map((m) => m.name).filter(Boolean),
    };
  } catch (err) {
    return {
      reachable: false,
      baseUrl,
      models: [],
      error: (err as Error).message,
    };
  }
}

async function callOllamaChat(params: {
  baseUrl: string;
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }>;
  jsonMode?: boolean;
}): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${params.baseUrl}/api/chat`, {
      method: 'POST',
      headers: buildOllamaHeaders(),
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        stream: false,
        ...(params.jsonMode ? { format: 'json' } : {}),
      }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (err) {
    throw new Error(
      `Could not connect to Ollama API at ${params.baseUrl} (${(err as Error).message}). Ensure Ollama is running (ollama serve) or update the Ollama Base URL.`
    );
  }

  const bodyText = await res.text();
  if (!res.ok) {
    let parsedErr = bodyText;
    try {
      const parsed = JSON.parse(bodyText) as { error?: string };
      if (parsed.error) parsedErr = parsed.error;
    } catch {
      // keep raw text
    }
    throw new Error(`Ollama API error (${res.status}): ${parsedErr}`);
  }

  const data = JSON.parse(bodyText) as {
    message?: { content?: string };
    response?: string;
  };
  return (data.message?.content ?? data.response ?? '').trim();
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

OUTPUT FORMAT (STRICT JSON ONLY):
Return a JSON object with exactly two keys:
{
  "replyText": "string",
  "extractedMemory": "string or empty string"
}
`.trim();

  const prompt = `
RECENT CONVERSATION HISTORY WITH ${contact.displayName}:
${historyBlock}

NEW INCOMING TELEGRAM MESSAGE:
"${incomingText}"

Detected Intent: ${plan.intent} | Emotional Context: ${plan.emotionalContext} | Language: ${plan.detectedLanguage}

Generate the exact replyText to send (or present for approval), and optionally extract ONE concise new factual memory worth remembering about ${contact.displayName} in extractedMemory (or empty string if none). Return JSON only.
`.trim();

  const baseUrl = resolveOllamaBaseUrl(automation.ollamaBaseUrl);
  const modelName = automation.activeAiModel || 'llama3.1:8b';

  const rawText = await callOllamaChat({
    baseUrl,
    model: modelName,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: prompt },
    ],
    jsonMode: true,
  });

  let parsed: { replyText?: string; extractedMemory?: string } = {};
  try {
    parsed = JSON.parse(rawText) as { replyText?: string; extractedMemory?: string };
  } catch {
    parsed = { replyText: rawText, extractedMemory: '' };
  }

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
  modelName?: string;
  baseUrl?: string;
}): Promise<{
  extractedText: string;
  styleSummary: string;
  suggestedPairs: Array<{ inputText: string; preferredReply: string }>;
}> {
  const baseUrl = resolveOllamaBaseUrl(params.baseUrl);
  const model = params.modelName || 'llama3.1:8b';

  const prompt = `Analyze this personal communication sample / Telegram export / screenshot. Extract any visible text, summarize the speaker's vocabulary, sentence structure, language mix (Hindi/English/Hinglish), humour, and tone, and propose up to 3 clean Input -> Preferred Reply training pairs.

Return valid JSON only with this shape:
{
  "extractedText": "string",
  "styleSummary": "string",
  "suggestedPairs": [{ "inputText": "string", "preferredReply": "string" }]
}

Provided Text:
${params.rawText || '(Extract from attached screenshot)'}`;

  const rawText = await callOllamaChat({
    baseUrl,
    model,
    messages: [
      {
        role: 'user',
        content: prompt,
        ...(params.imageBase64 ? { images: [params.imageBase64] } : {}),
      },
    ],
    jsonMode: true,
  });

  const parsed = JSON.parse(rawText || '{}') as {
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
