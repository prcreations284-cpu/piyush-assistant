import {
  applyEmojiCadenceRule,
  buildAssistantSystemPrompt,
  parseTrainingChatFallback,
  shouldAllowEmojiInNextReply,
} from '../engine/promptBuilder.ts';
import { parseContactGuideChatFallback } from '../engine/contactGuide.ts';
import type { PreEvaluationPlan } from '../engine/decisionEngine.ts';
import {
  buildDeterministicConversationSummary,
  findRelevantOlderMessages,
  type ExtractedMemoryCandidate,
} from '../engine/memoryEngine.ts';
import type {
  AutomationConfig,
  ContactAiGuideMessage,
  ContactAiInstruction,
  ContactRecord,
  ConversationSummaryRecord,
  MemoryItem,
  MessageRecord,
  PersonalityConfig,
  TrainingChatMessage,
  TrainingInstruction,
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
  trainingInstructions?: TrainingInstruction[];
  contactInstructions?: ContactAiInstruction[];
  conversationSummary?: ConversationSummaryRecord | null;
}

export async function generatePersonalAiReply(
  ctx: GenerateReplyContext
): Promise<{
  replyText: string;
  extractedMemory: string | null;
  extractedMemories: ExtractedMemoryCandidate[];
}> {
  const {
    contact,
    personality,
    automation,
    memories,
    recentMessages: allMessages,
    plan,
    incomingText,
    conversationSummary = null,
  } = ctx;

  const { recentMessages, recalledOlderMessages } = findRelevantOlderMessages(
    allMessages,
    incomingText,
    24,
    8
  );

  const recalledBlock =
    recalledOlderMessages.length > 0
      ? `EARLIER RELEVANT HISTORY WITH ${contact.displayName}:\n${recalledOlderMessages
          .map((m) => `[${m.createdAt.slice(0, 10)}] ${m.sender.toUpperCase()}: ${m.content}`)
          .join('\n')}\n\n`
      : '';

  const historyBlock =
    recentMessages.length > 0
      ? recentMessages
          .map((m) => `${m.sender.toUpperCase()}: ${m.content}`)
          .join('\n')
      : 'No prior messages in thread.';

  const emojiAllowedThisTurn = shouldAllowEmojiInNextReply(
    recentMessages,
    personality.emojiFrequency
  );

  const systemInstruction = buildAssistantSystemPrompt({
    personality,
    automation,
    contact,
    memories,
    plan,
    customInstructions: ctx.trainingInstructions || [],
    contactInstructions: ctx.contactInstructions || [],
    recentMessages,
    emojiAllowedThisTurn,
    conversationSummary,
    recalledOlderMessages,
  });

  const prompt = `
${recalledBlock}RECENT CONVERSATION HISTORY WITH ${contact.displayName} (last ${recentMessages.length} messages):
${historyBlock}

NEW INCOMING TELEGRAM MESSAGE:
"${incomingText}"

Detected Intent: ${plan.intent} | Emotional Context: ${plan.emotionalContext} | Language: ${plan.detectedLanguage}

Generate the exact replyText continuing naturally from prior context and commitments, and extract any new long-term facts (birthday, name, city, preferences, product interests/declines, promises) into extractedMemories (plus concise extractedMemory if relevant). Return JSON only.
`.trim();

  const rawText = await callNvidiaChat({
    baseUrl: automation.aiBaseUrl,
    model: automation.activeAiModel,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: prompt },
    ],
    maxTokens: 1500,
  });

  const parsed = extractJsonObject(rawText);
  const rawReplyText =
    parsed && typeof parsed.replyText === 'string'
      ? parsed.replyText.trim()
      : rawText
          .replace(/<think>[\s\S]*?<\/think>/gi, '')
          .replace(/<think>[\s\S]*/gi, '')
          .trim();

  const cadencedReply = applyEmojiCadenceRule(
    rawReplyText,
    recentMessages,
    personality.emojiFrequency
  );
  const replyText = cadencedReply || (rawReplyText ? 'Haan ji' : '');

  const extractedMemory =
    parsed && typeof parsed.extractedMemory === 'string' && parsed.extractedMemory.trim().length > 3
      ? parsed.extractedMemory.trim()
      : null;

  const allowedMemTypes = new Set<MemoryItem['memoryType']>([
    'hobby',
    'interest',
    'topic',
    'preference',
    'discussion',
    'pending_question',
    'personal_detail',
    'product_interest',
  ]);
  const rawMemArray = parsed && Array.isArray(parsed.extractedMemories) ? parsed.extractedMemories : [];
  const extractedMemories: ExtractedMemoryCandidate[] = rawMemArray
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      memoryType: allowedMemTypes.has(String(item.memoryType) as MemoryItem['memoryType'])
        ? (String(item.memoryType) as MemoryItem['memoryType'])
        : 'discussion',
      content: String(item.content || '').trim().slice(0, 220),
    }))
    .filter((item) => item.content.length >= 4);

  return {
    replyText,
    extractedMemory,
    extractedMemories,
  };
}

export async function generateLlmConversationSummary(params: {
  contact: ContactRecord;
  messages: MessageRecord[];
  memories: MemoryItem[];
  existingSummary: ConversationSummaryRecord | null;
  automation: AutomationConfig;
}): Promise<ConversationSummaryRecord> {
  const deterministic = buildDeterministicConversationSummary({
    contact: params.contact,
    messages: params.messages,
    memories: params.memories,
    existingSummary: params.existingSummary,
  });

  const apiKey = getNvidiaApiKey();
  if (!apiKey || params.messages.length < 4) {
    return deterministic;
  }

  const snippet = params.messages
    .slice(-30)
    .map((m) => `${m.sender.toUpperCase()}: ${m.content}`)
    .join('\n');

  const prompt = `Summarize the ongoing relationship & conversation history with "${params.contact.displayName}" (${params.contact.relationshipCategory}) so an assistant seamlessly remembers everything after a restart.
Existing summary: ${params.existingSummary?.summary || 'None'}
Stored memories: ${params.memories.slice(0, 12).map((m) => `[${m.memoryType}] ${m.content}`).join('; ') || 'None'}
Recent messages:
${snippet}

Return JSON only:
{
  "summary": "2-3 concise sentences capturing personal facts, interests/declines, and current relationship context",
  "ongoingTopics": ["short topic 1", "short topic 2"],
  "openCommitments": ["any pending question or promised follow-up"]
}`;

  try {
    const raw = await callNvidiaChat({
      baseUrl: params.automation.aiBaseUrl,
      model: params.automation.activeAiModel,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.25,
      maxTokens: 600,
      timeoutMs: 14_000,
    });
    const parsed = extractJsonObject(raw);
    if (parsed && typeof parsed.summary === 'string' && parsed.summary.trim().length >= 12) {
      return {
        ...deterministic,
        summary: parsed.summary.trim().slice(0, 900),
        ongoingTopics: Array.isArray(parsed.ongoingTopics)
          ? parsed.ongoingTopics.map((t) => String(t).trim()).filter(Boolean).slice(0, 5)
          : deterministic.ongoingTopics,
        openCommitments: Array.isArray(parsed.openCommitments)
          ? parsed.openCommitments.map((c) => String(c).trim()).filter(Boolean).slice(0, 5)
          : deterministic.openCommitments,
      };
    }
  } catch {
    // Graceful fallback to deterministic summary
  }
  return deterministic;
}

export async function runConversationalTrainingTurn(params: {
  userMessage: string;
  history: TrainingChatMessage[];
  personality: PersonalityConfig;
  existingInstructions: TrainingInstruction[];
  automation: AutomationConfig;
}): Promise<{
  assistantReply: string;
  extractedInstructions: Array<{ instruction: string; category: TrainingInstruction['category'] }>;
  suggestedName: string | null;
  engineUsed: 'nvidia' | 'local-parser';
}> {
  const apiKey = getNvidiaApiKey();
  const fallback = parseTrainingChatFallback(params.userMessage, params.personality.personaName);

  if (!apiKey) {
    return { ...fallback, engineUsed: 'local-parser' };
  }

  const existingList =
    params.existingInstructions.length > 0
      ? params.existingInstructions
          .filter((i) => i.active)
          .slice(0, 15)
          .map((i, idx) => `${idx + 1}. [${i.category}] ${i.instruction}`)
          .join('\n')
      : 'None yet';

  const recentChat = params.history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'OWNER' : params.personality.personaName.toUpperCase()}: ${m.content}`)
    .join('\n');

  const prompt = `You are "${params.personality.personaName}", an AI communication assistant being trained directly by your owner through natural conversation (just like training ChatGPT).
Your current personality: gender=${params.personality.gender}, language=${params.personality.language}, sweet/warm WhatsApp style.

Already saved custom training instructions:
${existingList}

Recent training conversation:
${recentChat || '(New training session)'}

Owner's new training message:
"${params.userMessage}"

Your job:
1. Understand every behavioural, tone, personality, style, boundary, or example instruction the owner is giving.
2. Extract 0 to 3 clear, concise, standalone permanent training rules into "newInstructions" (empty array ONLY if the owner is only greeting or asking a question without giving any instruction).
3. If the owner explicitly asked to change your name, set "suggestedName" to the new name string, otherwise null.
4. Reply naturally in warm Hinglish as ${params.personality.personaName} confirming specifically what you understood and saved (or answering their question naturally). Do NOT sound robotic. Use ONLY allowed emojis (😂 ❤️ 😢 💔 👍) sparingly if needed.

Return strict JSON only:
{
  "assistantReply": "warm Hinglish confirmation reply (1-3 short lines)",
  "suggestedName": null,
  "newInstructions": [
    {
      "instruction": "concise permanent rule to follow in future Telegram conversations",
      "category": "personality | style | behaviour | boundary | example"
    }
  ]
}`;

  try {
    const raw = await callNvidiaChat({
      baseUrl: params.automation.aiBaseUrl,
      model: params.automation.activeAiModel,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      maxTokens: 1000,
      timeoutMs: 18_000,
    });

    const parsed = extractJsonObject(raw);
    if (parsed && typeof parsed.assistantReply === 'string' && parsed.assistantReply.trim()) {
      const allowedCats = new Set(['personality', 'style', 'behaviour', 'boundary', 'example']);
      const rawInstr = Array.isArray(parsed.newInstructions) ? parsed.newInstructions : [];
      const extractedInstructions = rawInstr
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          instruction: String(item.instruction || '').trim().slice(0, 400),
          category: (allowedCats.has(String(item.category))
            ? String(item.category)
            : 'behaviour') as TrainingInstruction['category'],
        }))
        .filter((item) => item.instruction.length >= 4);

      const suggestedName =
        typeof parsed.suggestedName === 'string' && parsed.suggestedName.trim().length >= 2
          ? parsed.suggestedName.trim().slice(0, 40)
          : fallback.suggestedName;

      return {
        assistantReply: applyEmojiCadenceRule(
          parsed.assistantReply.trim(),
          params.history.map((m) => ({
            sender: m.role === 'assistant' ? 'ai' : 'contact',
            content: m.content,
          })),
          params.personality.emojiFrequency
        ),
        extractedInstructions:
          extractedInstructions.length > 0 ? extractedInstructions : fallback.extractedInstructions,
        suggestedName,
        engineUsed: 'nvidia',
      };
    }
  } catch {
    // Clean fallback to deterministic rule parser
  }

  return { ...fallback, engineUsed: 'local-parser' };
}

export async function runContactAiGuideTurn(params: {
  userMessage: string;
  contact: ContactRecord;
  history: ContactAiGuideMessage[];
  existingInstructions: ContactAiInstruction[];
  personality: PersonalityConfig;
  automation: AutomationConfig;
}): Promise<{
  assistantReply: string;
  extractedInstructions: Array<{ instruction: string; category: ContactAiInstruction['category'] }>;
  shouldEnableSalesMode: boolean;
  shouldDisableSalesMode: boolean;
  shouldEnableFlirtyMode: boolean;
  shouldDisableFlirtyMode: boolean;
  shouldClearInstructions: boolean;
  engineUsed: 'nvidia' | 'local-parser';
}> {
  const apiKey = getNvidiaApiKey();
  const fallback = parseContactGuideChatFallback(params.userMessage, params.contact.displayName);

  if (!apiKey) {
    return { ...fallback, engineUsed: 'local-parser' };
  }

  const existingList =
    params.existingInstructions.length > 0
      ? params.existingInstructions
          .filter((i) => i.active)
          .slice(0, 15)
          .map((i, idx) => `${idx + 1}. [${i.category}] ${i.instruction}`)
          .join('\n')
      : 'None yet';

  const recentChat = params.history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'OWNER' : params.personality.personaName.toUpperCase()}: ${m.content}`)
    .join('\n');

  const prompt = `You are "${params.personality.personaName}", receiving individual ChatGPT-style instructions from your owner specifically and ONLY for Telegram user "${params.contact.displayName}" (${params.contact.relationshipCategory}).

Current active modes for ${params.contact.displayName}:
- Personality Mode: ${params.contact.personalityMode}
- Sales Mode: ${params.contact.salesModeEnabled ? 'ON' : 'OFF'}
- Flirty Mode: ${params.contact.flirtyModeEnabled ? `ON (${params.contact.flirtIntensity}%)` : 'OFF'}

Existing instructions ONLY for ${params.contact.displayName}:
${existingList}

Recent AI Guide conversation for ${params.contact.displayName}:
${recentChat || '(New guide session)'}

Owner's new instruction for ${params.contact.displayName}:
"${params.userMessage}"

Your job:
1. Extract 0 to 3 clear, concise permanent instructions that apply ONLY to ${params.contact.displayName}.
2. Categorize each instruction as one of: "tone", "boundary", "sales", "topic", or "general".
3. Reply naturally in warm Hinglish confirming what you will follow ONLY when chatting with ${params.contact.displayName}. Use ONLY allowed emojis (😂 ❤️ 😢 💔 👍) sparingly.

Return strict JSON only:
{
  "assistantReply": "warm Hinglish confirmation mentioning ${params.contact.displayName} (1-2 short lines)",
  "newInstructions": [
    {
      "instruction": "concise rule ONLY for ${params.contact.displayName}",
      "category": "tone | boundary | sales | topic | general"
    }
  ]
}`;

  try {
    const raw = await callNvidiaChat({
      baseUrl: params.automation.aiBaseUrl,
      model: params.automation.activeAiModel,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.35,
      maxTokens: 900,
      timeoutMs: 18_000,
    });

    const parsed = extractJsonObject(raw);
    if (parsed && typeof parsed.assistantReply === 'string' && parsed.assistantReply.trim()) {
      const allowedCats = new Set(['tone', 'boundary', 'sales', 'topic', 'general']);
      const rawInstr = Array.isArray(parsed.newInstructions) ? parsed.newInstructions : [];
      const extractedInstructions = rawInstr
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          instruction: String(item.instruction || '').trim().slice(0, 400),
          category: (allowedCats.has(String(item.category))
            ? String(item.category)
            : 'general') as ContactAiInstruction['category'],
        }))
        .filter((item) => item.instruction.length >= 4);

      return {
        assistantReply: applyEmojiCadenceRule(
          parsed.assistantReply.trim(),
          params.history.map((m) => ({
            sender: m.role === 'assistant' ? 'ai' : 'contact',
            content: m.content,
          })),
          params.personality.emojiFrequency
        ),
        extractedInstructions:
          fallback.shouldClearInstructions
            ? []
            : extractedInstructions.length > 0
              ? extractedInstructions
              : fallback.extractedInstructions,
        shouldEnableSalesMode: fallback.shouldEnableSalesMode,
        shouldDisableSalesMode: fallback.shouldDisableSalesMode,
        shouldEnableFlirtyMode: fallback.shouldEnableFlirtyMode,
        shouldDisableFlirtyMode: fallback.shouldDisableFlirtyMode,
        shouldClearInstructions: fallback.shouldClearInstructions,
        engineUsed: 'nvidia',
      };
    }
  } catch {
    // Fallback to deterministic parser
  }

  return { ...fallback, engineUsed: 'local-parser' };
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
