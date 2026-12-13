import { buildGenderGrammarDirective } from '../engine/decisionEngine.ts';
import type { PreEvaluationPlan } from '../engine/decisionEngine.ts';
import type {
  AutomationConfig,
  ContactRecord,
  MemoryItem,
  MessageRecord,
  PersonalityConfig,
} from '../types.ts';

export const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const DEFAULT_NVIDIA_MODEL = 'meta/llama-3.1-8b-instruct';

export function resolveNvidiaBaseUrl(overrideUrl?: string): string {
  const raw = (process.env.NVIDIA_BASE_URL || overrideUrl || DEFAULT_NVIDIA_BASE_URL).trim();
  return raw.replace(/\/+$/, '');
}

export function resolveNvidiaModel(overrideModel?: string): string {
  const envModel = (process.env.NVIDIA_MODEL || '').trim();
  if (envModel && envModel !== 'MY_NVIDIA_MODEL') return envModel;
  const fallback = (overrideModel || '').trim();
  return fallback || DEFAULT_NVIDIA_MODEL;
}

function getNvidiaApiKey(): string {
  const apiKey = (process.env.NVIDIA_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_NVIDIA_API_KEY') return '';
  return apiKey;
}

function formatNvidiaHttpError(status: number, bodyText: string, baseUrl: string, model: string): Error {
  let detail = bodyText;
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; detail?: string; message?: string };
    if (typeof parsed.error === 'string') {
      detail = parsed.error;
    } else if (parsed.error?.message) {
      detail = parsed.error.message;
    } else if (parsed.detail) {
      detail = parsed.detail;
    } else if (parsed.message) {
      detail = parsed.message;
    }
  } catch {
    // keep raw response text
  }

  if (status === 401) {
    return new Error(
      `NVIDIA NIM API returned 401 Unauthorized. Check that NVIDIA_API_KEY is valid in your server environment.`
    );
  }
  if (status === 402 || status === 403) {
    return new Error(
      `NVIDIA NIM API returned ${status}. Verify your NVIDIA Build account credits and permissions (${detail}).`
    );
  }
  if (status === 404) {
    return new Error(
      `NVIDIA NIM API returned 404 Not Found for model "${model}" at ${baseUrl}. Verify NVIDIA_MODEL matches your selected NVIDIA Build model ID.`
    );
  }
  if (status === 429) {
    return new Error(
      `NVIDIA NIM API returned 429 Too Many Requests. Rate or credit limit reached; please retry shortly.`
    );
  }
  return new Error(`NVIDIA NIM API error (${status}) at ${baseUrl}: ${detail}`);
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as unknown;
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function listNvidiaModels(baseUrlOverride?: string): Promise<{
  reachable: boolean;
  baseUrl: string;
  models: string[];
  error?: string;
}> {
  const baseUrl = resolveNvidiaBaseUrl(baseUrlOverride);
  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    return {
      reachable: false,
      baseUrl,
      models: [],
      error: 'NVIDIA_API_KEY is not configured in server environment variables.',
    };
  }

  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        reachable: false,
        baseUrl,
        models: [],
        error: `NVIDIA NIM returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`,
      };
    }

    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    return {
      reachable: true,
      baseUrl,
      models: (data.data || []).map((m) => String(m.id || '')).filter(Boolean),
    };
  } catch (err) {
    const msg =
      (err as Error).name === 'TimeoutError'
        ? 'NVIDIA NIM model list request timed out.'
        : (err as Error).message;
    return {
      reachable: false,
      baseUrl,
      models: [],
      error: msg,
    };
  }
}

export type NvidiaChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface NvidiaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | NvidiaChatContentPart[];
}

export async function callNvidiaChat(params: {
  baseUrl?: string;
  model?: string;
  messages: NvidiaChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<string> {
  const baseUrl = resolveNvidiaBaseUrl(params.baseUrl);
  const model = resolveNvidiaModel(params.model);
  const apiKey = getNvidiaApiKey();

  if (!apiKey) {
    throw new Error(
      'NVIDIA_API_KEY is missing. Set NVIDIA_API_KEY in your server environment variables before calling NVIDIA NIM.'
    );
  }

  let res: Response;
  const timeoutMs = params.timeoutMs ?? 45_000;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: params.messages,
        temperature: params.temperature ?? 0.7,
        max_tokens: params.maxTokens ?? 1024,
        stream: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if ((err as Error).name === 'TimeoutError' || (err as Error).name === 'AbortError') {
      throw new Error(`NVIDIA NIM API request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw new Error(`Could not connect to NVIDIA NIM API at ${baseUrl}: ${(err as Error).message}`);
  }

  const bodyText = await res.text();
  if (!res.ok) {
    throw formatNvidiaHttpError(res.status, bodyText, baseUrl, model);
  }

  let data: {
    choices?: Array<{
      message?: { content?: string | null };
    }>;
  };
  try {
    data = JSON.parse(bodyText);
  } catch {
    throw new Error('Received invalid JSON response from NVIDIA NIM Chat Completions API.');
  }

  const content = data.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new Error('NVIDIA NIM returned an empty completion response.');
  }
  return content.trim();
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
Return a single JSON object with exactly two string keys and no markdown wrapper:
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

  const rawText = await callNvidiaChat({
    baseUrl: automation.aiBaseUrl,
    model: automation.activeAiModel,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: prompt },
    ],
  });

  const parsed = extractJsonObject(rawText);
  const replyText =
    parsed && typeof parsed.replyText === 'string'
      ? parsed.replyText.trim()
      : rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const extractedMemory =
    parsed && typeof parsed.extractedMemory === 'string' && parsed.extractedMemory.trim().length > 3
      ? parsed.extractedMemory.trim()
      : null;

  return {
    replyText,
    extractedMemory,
  };
}

export async function analyzeTrainingMaterial(params: {
  rawText: string;
  imageBase64?: string;
  imageMimeType?: string;
  modelName?: string;
  baseUrl?: string;
}): Promise<{
  extractedText: string;
  styleSummary: string;
  suggestedPairs: Array<{ inputText: string; preferredReply: string }>;
}> {
  const prompt = `Analyze this personal communication sample / Telegram export / screenshot. Extract any visible text, summarize the speaker's vocabulary, sentence structure, language mix (Hindi/English/Hinglish), humour, and tone, and propose up to 3 clean Input -> Preferred Reply training pairs.

Return valid JSON only with this exact shape:
{
  "extractedText": "string",
  "styleSummary": "string",
  "suggestedPairs": [{ "inputText": "string", "preferredReply": "string" }]
}

Provided Text:
${params.rawText || '(Extract from attached screenshot)'}`;

  const userContent: NvidiaChatMessage['content'] = params.imageBase64
    ? [
        { type: 'text', text: prompt },
        {
          type: 'image_url',
          image_url: {
            url: `data:${params.imageMimeType || 'image/png'};base64,${params.imageBase64}`,
          },
        },
      ]
    : prompt;

  const rawText = await callNvidiaChat({
    baseUrl: params.baseUrl,
    model: params.modelName,
    messages: [{ role: 'user', content: userContent }],
  });

  const parsed = extractJsonObject(rawText) || {};
  const suggestedPairsRaw = Array.isArray(parsed.suggestedPairs) ? parsed.suggestedPairs : [];

  return {
    extractedText:
      typeof parsed.extractedText === 'string' ? parsed.extractedText : params.rawText,
    styleSummary:
      typeof parsed.styleSummary === 'string' ? parsed.styleSummary : rawText,
    suggestedPairs: suggestedPairsRaw
      .filter(
        (p): p is { inputText: string; preferredReply: string } =>
          Boolean(p) &&
          typeof (p as { inputText?: unknown }).inputText === 'string' &&
          typeof (p as { preferredReply?: unknown }).preferredReply === 'string'
      ),
  };
}
