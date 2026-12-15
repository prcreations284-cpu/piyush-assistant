import type {
  AutomationConfig,
  ContactAiGuideMessage,
  ContactAiInstruction,
  ContactRecord,
  ConversationSummaryRecord,
  DashboardPayload,
  DatabaseBackupInfo,
  DatabaseStorageInfo,
  LinkResource,
  MemoryItem,
  MessageRecord,
  PendingQueueSummary,
  PersonalityConfig,
  PortalAuthStatus,
  ProductItem,
  PromotionHistoryItem,
  TelegramAccountStatus,
  TelegramSyncResult,
  TrainingChatMessage,
  TrainingExample,
  TrainingInstruction,
  VoiceClip,
  WeeklyPromotionSettings,
} from '../types';
import {
  buildStaticDashboard,
  computeStaticPendingSummary,
  loadStaticStore,
  saveStaticStore,
} from './staticFallback';

let staticPreviewMode = false;

export function isStaticPreviewMode(): boolean {
  return staticPreviewMode;
}

function getDefaultGuideGreeting(contactName: string): ContactAiGuideMessage {
  return {
    id: 'cg-welcome',
    contactId: '',
    role: 'assistant',
    content: `Hi! Tell me how I should talk specifically with ${contactName}. Any instruction you give here applies ONLY to ${contactName} and won't affect any other user.`,
    extractedInstructionIds: [],
    createdAt: new Date().toISOString(),
  };
}

function requireFallbackContact(contacts: ContactRecord[], contactId: string): ContactRecord {
  const contact = contacts.find((c) => c.id === contactId) || contacts[0];
  if (!contact) {
    throw new Error('Contact not found.');
  }
  return contact;
}

async function request<T>(url: string, options?: RequestInit, fallback?: () => T): Promise<T> {
  if (staticPreviewMode && fallback) {
    return fallback();
  }
  const headers = new Headers(options?.headers || undefined);
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  // If the deployment serves static dist/ only (no Express /api backend) or returns HTML instead of JSON, switch cleanly to static preview fallback
  if (!isJson) {
    if (fallback && (res.status === 404 || res.ok)) {
      staticPreviewMode = true;
      return fallback();
    }
    throw new Error(`Unexpected non-JSON response from ${url} (${res.status}).`);
  }

  const data = await res.json().catch(() => {
    throw new Error(`Invalid JSON response from ${url} (${res.status}).`);
  });

  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getAuthStatus: () =>
    request<PortalAuthStatus>('/api/auth/status', undefined, () => ({
      authEnabled: false,
      authenticated: true,
      username: null,
    })),

  getDashboard: async () => {
    const data = await request<DashboardPayload>('/api/dashboard', undefined, () => buildStaticDashboard());
    if (!data?.personality || !data?.automation || !data?.telegram || !data?.metrics) {
      throw new Error('Incomplete dashboard payload received from server.');
    }
    return data;
  },

  getPendingStats: () =>
    request<PendingQueueSummary>('/api/pending/stats', undefined, () =>
      computeStaticPendingSummary(loadStaticStore().messages)
    ),

  processPending: (retryFailed = false) =>
    request<{
      processedReplies: number;
      queuedPendingApproval: number;
      failedReplies: number;
      floodWaitSeconds: number | null;
      pendingSummary: PendingQueueSummary;
    }>(
      '/api/pending/process',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retryFailed }),
      },
      () => ({
        processedReplies: 0,
        queuedPendingApproval: 0,
        failedReplies: 0,
        floodWaitSeconds: null,
        pendingSummary: computeStaticPendingSummary(loadStaticStore().messages),
      })
    ),

  syncTelegram: (retryFailed = false) =>
    request<TelegramSyncResult>(
      '/api/telegram/sync',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retryFailed }),
      },
      () => ({
        syncedDialogs: 0,
        syncedMessages: 0,
        processedReplies: 0,
        queuedPendingApproval: 0,
        failedReplies: 0,
        floodWaitSeconds: null,
      })
    ),

  updateAutomation: (patch: Partial<AutomationConfig>) =>
    request<AutomationConfig>(
      '/api/automation',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      () => {
        const s = loadStaticStore();
        s.automation = { ...s.automation, ...patch, updatedAt: new Date().toISOString() };
        saveStaticStore(s);
        return s.automation;
      }
    ),

  stopAutomation: () =>
    request<AutomationConfig>('/api/automation/stop', { method: 'POST' }, () => {
      const s = loadStaticStore();
      s.automation = {
        ...s.automation,
        emergencyStopped: true,
        operatingMode: 'manual',
        updatedAt: new Date().toISOString(),
      };
      saveStaticStore(s);
      return s.automation;
    }),

  resumeAutomation: (operatingMode: 'assisted' | 'autonomous') =>
    request<AutomationConfig>(
      '/api/automation/resume',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatingMode }),
      },
      () => {
        const s = loadStaticStore();
        s.automation = {
          ...s.automation,
          emergencyStopped: false,
          operatingMode,
          updatedAt: new Date().toISOString(),
        };
        saveStaticStore(s);
        return s.automation;
      }
    ),

  getPersonality: () =>
    request<PersonalityConfig>('/api/personality', undefined, () => loadStaticStore().personality),
  updatePersonality: (patch: Partial<PersonalityConfig>) =>
    request<PersonalityConfig>(
      '/api/personality',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      () => {
        const s = loadStaticStore();
        s.personality = { ...s.personality, ...patch, updatedAt: new Date().toISOString() };
        saveStaticStore(s);
        return s.personality;
      }
    ),
  resetPersonality: () =>
    request<PersonalityConfig>('/api/personality/reset', { method: 'POST' }, () => {
      const s = loadStaticStore();
      s.personality = {
        ...s.personality,
        personaName: 'Sakshi',
        gender: 'female',
        language: 'hinglish',
        formality: 3,
        humour: 7,
        emotionalTone: 8,
        sentenceLength: 'short',
        emojiFrequency: 'minimal',
        updatedAt: new Date().toISOString(),
      };
      saveStaticStore(s);
      return s.personality;
    }),
  restoreDefaultName: () =>
    request<PersonalityConfig>('/api/personality/restore-name', { method: 'POST' }, () => {
      const s = loadStaticStore();
      s.personality = { ...s.personality, personaName: 'Sakshi', updatedAt: new Date().toISOString() };
      saveStaticStore(s);
      return s.personality;
    }),

  // ChatGPT-style Train Your Assistant APIs
  getTrainingAssistant: () =>
    request<{
      chatMessages: TrainingChatMessage[];
      instructions: TrainingInstruction[];
      personality: PersonalityConfig;
    }>('/api/training-assistant', undefined, () => {
      const s = loadStaticStore();
      return {
        chatMessages: s.trainingChatMessages || [],
        instructions: s.trainingInstructions || [],
        personality: s.personality,
      };
    }),
  sendTrainingChat: (message: string) =>
    request<{
      chatMessages: TrainingChatMessage[];
      instructions: TrainingInstruction[];
      personality: PersonalityConfig;
      engineUsed: string;
    }>(
      '/api/training-assistant/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      },
      () => {
        const s = loadStaticStore();
        const now = new Date().toISOString();
        const instrId = `ti-${Date.now()}`;
        s.trainingInstructions = [
          {
            id: instrId,
            instruction: message,
            category: 'behaviour',
            active: true,
            sourceMessageId: null,
            createdAt: now,
            updatedAt: now,
          },
          ...(s.trainingInstructions || []),
        ];
        s.trainingChatMessages = [
          ...(s.trainingChatMessages || []),
          { id: `tc-u-${Date.now()}`, role: 'user', content: message, extractedInstructionIds: [instrId], createdAt: now },
          {
            id: `tc-a-${Date.now() + 1}`,
            role: 'assistant',
            content: `Achha samajh gayi! Maine "${message}" save kar liya hai 👍`,
            extractedInstructionIds: [instrId],
            createdAt: now,
          },
        ];
        saveStaticStore(s);
        return {
          chatMessages: s.trainingChatMessages,
          instructions: s.trainingInstructions,
          personality: s.personality,
          engineUsed: 'static-preview',
        };
      }
    ),
  addTrainingInstruction: (instruction: string, category: TrainingInstruction['category']) =>
    request<TrainingInstruction[]>(
      '/api/training-assistant/instructions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, category }),
      },
      () => {
        const s = loadStaticStore();
        const now = new Date().toISOString();
        s.trainingInstructions = [
          {
            id: `ti-${Date.now()}`,
            instruction,
            category,
            active: true,
            sourceMessageId: null,
            createdAt: now,
            updatedAt: now,
          },
          ...(s.trainingInstructions || []),
        ];
        saveStaticStore(s);
        return s.trainingInstructions;
      }
    ),
  updateTrainingInstruction: (
    id: string,
    patch: Partial<Pick<TrainingInstruction, 'instruction' | 'category' | 'active'>>
  ) =>
    request<TrainingInstruction[]>(
      `/api/training-assistant/instructions/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      () => {
        const s = loadStaticStore();
        s.trainingInstructions = (s.trainingInstructions || []).map((i) =>
          i.id === id ? { ...i, ...patch, updatedAt: new Date().toISOString() } : i
        );
        saveStaticStore(s);
        return s.trainingInstructions;
      }
    ),
  deleteTrainingInstruction: (id: string) =>
    request<TrainingInstruction[]>(
      `/api/training-assistant/instructions/${id}`,
      { method: 'DELETE' },
      () => {
        const s = loadStaticStore();
        s.trainingInstructions = (s.trainingInstructions || []).filter((i) => i.id !== id);
        saveStaticStore(s);
        return s.trainingInstructions;
      }
    ),
  resetTrainingAssistant: (options?: { clearInstructions?: boolean; clearChat?: boolean }) =>
    request<{
      chatMessages: TrainingChatMessage[];
      instructions: TrainingInstruction[];
      personality: PersonalityConfig;
    }>(
      '/api/training-assistant/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options || { clearInstructions: true, clearChat: true }),
      },
      () => {
        const s = loadStaticStore();
        if (options?.clearInstructions !== false) s.trainingInstructions = [];
        if (options?.clearChat !== false) s.trainingChatMessages = [];
        saveStaticStore(s);
        return {
          chatMessages: s.trainingChatMessages,
          instructions: s.trainingInstructions,
          personality: s.personality,
        };
      }
    ),

  getTelegramStatus: () =>
    request<TelegramAccountStatus>(
      '/api/telegram/status',
      undefined,
      () => buildStaticDashboard().telegram
    ),
  startTelegramAuth: (apiId: string, apiHash: string, phoneNumber: string) =>
    request<TelegramAccountStatus>(
      '/api/telegram/auth/start',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiId, apiHash, phoneNumber }),
      },
      () => {
        throw new Error(
          'Live Telegram MTProto authentication requires the Node.js server (npm start). Static-only previews cannot open MTProto sockets.'
        );
      }
    ),
  verifyTelegramCode: (code: string) =>
    request<TelegramAccountStatus>('/api/telegram/auth/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }),
  verifyTelegramPassword: (password: string) =>
    request<TelegramAccountStatus>('/api/telegram/auth/verify-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
  reconnectTelegram: () =>
    request<TelegramAccountStatus>('/api/telegram/reconnect', {
      method: 'POST',
    }),
  disconnectTelegram: (revokeSession = false) =>
    request<TelegramAccountStatus>('/api/telegram/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revokeSession }),
    }),

  getTraining: () =>
    request<TrainingExample[]>('/api/training', undefined, () => loadStaticStore().training),
  addTraining: (payload: {
    exampleType: TrainingExample['exampleType'];
    inputText: string;
    originalAiReply?: string;
    preferredReply: string;
    scope: TrainingExample['scope'];
    scopeTarget: string;
  }) =>
    request<TrainingExample[]>(
      '/api/training',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      () => {
        const s = loadStaticStore();
        s.training.unshift({
          id: `tr-${Date.now()}`,
          exampleType: payload.exampleType,
          inputText: payload.inputText,
          originalAiReply: payload.originalAiReply || null,
          preferredReply: payload.preferredReply,
          scope: payload.scope,
          scopeTarget: payload.scopeTarget,
          approved: true,
          createdAt: new Date().toISOString(),
        });
        saveStaticStore(s);
        return s.training;
      }
    ),
  deleteTraining: (id: string) =>
    request<TrainingExample[]>(`/api/training/${id}`, { method: 'DELETE' }, () => {
      const s = loadStaticStore();
      s.training = s.training.filter((t) => t.id !== id);
      saveStaticStore(s);
      return s.training;
    }),
  analyzeTraining: (formData: FormData) =>
    request<{
      extractedText: string;
      styleSummary: string;
      suggestedPairs: Array<{ inputText: string; preferredReply: string }>;
    }>('/api/training/analyze', { method: 'POST', body: formData }, () => {
      throw new Error(
        'Server-side NVIDIA NIM analysis requires the Node.js backend running (npm start).'
      );
    }),
  getAiModels: () =>
    request<{ reachable: boolean; baseUrl: string; models: string[]; error?: string }>(
      '/api/ai/models',
      undefined,
      () => ({ reachable: false, baseUrl: 'https://integrate.api.nvidia.com/v1', models: [] })
    ),

  getContacts: () =>
    request<ContactRecord[]>('/api/contacts', undefined, () => loadStaticStore().contacts),
  createContact: (payload: Partial<ContactRecord>) =>
    request<ContactRecord[]>(
      '/api/contacts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      () => {
        const s = loadStaticStore();
        const now = new Date().toISOString();
        s.contacts.unshift({
          id: `c-${Date.now()}`,
          telegramUserId: `tg_${Math.floor(1000000 + Math.random() * 8999999)}`,
          displayName: payload.displayName || 'Contact',
          username: payload.username || '',
          phone: payload.phone || '',
          relationshipCategory: payload.relationshipCategory || 'New Contact',
          languageOverride: payload.languageOverride || 'inherit',
          automationAllowed: true,
          manualTakeover: false,
          customRuleAction: 'auto',
          replyDelaySeconds: 8,
          promotionalOptIn: true,
          lastPromotedAt: null,
          notes: payload.notes || '',
          lastMessageAt: now,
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
          aiGuideCount: 0,
        });
        saveStaticStore(s);
        return s.contacts;
      }
    ),
  updateContact: (id: string, patch: Partial<ContactRecord>) =>
    request<ContactRecord>(
      `/api/contacts/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      () => {
        const s = loadStaticStore();
        const now = new Date().toISOString();
        const flirtChanged =
          patch.flirtyModeEnabled !== undefined ||
          patch.flirtIntensity !== undefined ||
          patch.flirtResponseDelaySeconds !== undefined;
        const salesChanged =
          patch.salesModeEnabled !== undefined || patch.salesProductInstructions !== undefined;
        s.contacts = s.contacts.map((c) =>
          c.id === id
            ? {
                ...c,
                ...patch,
                flirtIntensity:
                  patch.flirtIntensity !== undefined
                    ? Math.min(100, Math.max(30, Math.round(patch.flirtIntensity)))
                    : c.flirtIntensity,
                flirtResponseDelaySeconds:
                  patch.flirtResponseDelaySeconds !== undefined
                    ? Math.max(15, Math.round(patch.flirtResponseDelaySeconds))
                    : c.flirtResponseDelaySeconds,
                flirtUpdatedAt: flirtChanged ? now : c.flirtUpdatedAt,
                salesUpdatedAt: salesChanged ? now : c.salesUpdatedAt,
              }
            : c
        );
        saveStaticStore(s);
        const updated = s.contacts.find((c) => c.id === id);
        if (!updated) throw new Error('Contact not found.');
        return updated;
      }
    ),

  // Per-Contact Isolated AI Guide APIs
  getContactGuide: (contactId: string) =>
    request<{
      contact: ContactRecord;
      instructions: ContactAiInstruction[];
      chatMessages: ContactAiGuideMessage[];
    }>(`/api/contacts/${contactId}/guide`, undefined, () => {
      const s = loadStaticStore();
      const contact = requireFallbackContact(s.contacts, contactId);
      const instructions = (s.contactAiInstructions || []).filter((i) => i.contactId === contact.id);
      let chatMessages = (s.contactAiGuideMessages || []).filter((m) => m.contactId === contact.id);
      if (chatMessages.length === 0) {
        chatMessages = [{ ...getDefaultGuideGreeting(contact.displayName), contactId: contact.id }];
      }
      return { contact, instructions, chatMessages };
    }),

  sendContactGuideChat: (contactId: string, message: string) =>
    request<{
      contact: ContactRecord;
      instructions: ContactAiInstruction[];
      chatMessages: ContactAiGuideMessage[];
      engineUsed: string;
    }>(
      `/api/contacts/${contactId}/guide/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      },
      () => {
        const s = loadStaticStore();
        const contact = requireFallbackContact(s.contacts, contactId);
        const now = new Date().toISOString();
        const instrId = `cgi-${Date.now()}`;
        const newInstr: ContactAiInstruction = {
          id: instrId,
          contactId: contact.id,
          instruction: message,
          category: 'general',
          active: true,
          sourceMessageId: null,
          createdAt: now,
          updatedAt: now,
        };
        s.contactAiInstructions = [newInstr, ...(s.contactAiInstructions || [])];
        const existingMsgs = (s.contactAiGuideMessages || []).filter((m) => m.contactId === contact.id);
        const seedMsgs =
          existingMsgs.length === 0
            ? [{ ...getDefaultGuideGreeting(contact.displayName), contactId: contact.id }]
            : [];
        s.contactAiGuideMessages = [
          ...(s.contactAiGuideMessages || []),
          ...seedMsgs,
          {
            id: `cgu-${Date.now()}`,
            contactId: contact.id,
            role: 'user',
            content: message,
            extractedInstructionIds: [instrId],
            createdAt: now,
          },
          {
            id: `cga-${Date.now() + 1}`,
            contactId: contact.id,
            role: 'assistant',
            content: `Got it 👍 I saved "${message}" strictly for ${contact.displayName}. Other users will not be affected.`,
            extractedInstructionIds: [instrId],
            createdAt: now,
          },
        ];
        saveStaticStore(s);
        return {
          contact,
          instructions: s.contactAiInstructions.filter((i) => i.contactId === contact.id),
          chatMessages: s.contactAiGuideMessages.filter((m) => m.contactId === contact.id),
          engineUsed: 'static-preview',
        };
      }
    ),

  addContactGuideInstruction: (
    contactId: string,
    instruction: string,
    category: ContactAiInstruction['category']
  ) =>
    request<{ contact: ContactRecord; instructions: ContactAiInstruction[] }>(
      `/api/contacts/${contactId}/guide/instructions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, category }),
      },
      () => {
        const s = loadStaticStore();
        const contact = requireFallbackContact(s.contacts, contactId);
        const now = new Date().toISOString();
        s.contactAiInstructions = [
          {
            id: `cgi-${Date.now()}`,
            contactId: contact.id,
            instruction,
            category,
            active: true,
            sourceMessageId: null,
            createdAt: now,
            updatedAt: now,
          },
          ...(s.contactAiInstructions || []),
        ];
        saveStaticStore(s);
        return {
          contact,
          instructions: s.contactAiInstructions.filter((i) => i.contactId === contact.id),
        };
      }
    ),

  updateContactGuideInstruction: (
    contactId: string,
    instructionId: string,
    patch: Partial<Pick<ContactAiInstruction, 'instruction' | 'category' | 'active'>>
  ) =>
    request<{ contact: ContactRecord; instructions: ContactAiInstruction[] }>(
      `/api/contacts/${contactId}/guide/instructions/${instructionId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      () => {
        const s = loadStaticStore();
        const contact = requireFallbackContact(s.contacts, contactId);
        s.contactAiInstructions = (s.contactAiInstructions || []).map((i) =>
          i.id === instructionId && i.contactId === contact.id
            ? { ...i, ...patch, updatedAt: new Date().toISOString() }
            : i
        );
        saveStaticStore(s);
        return {
          contact,
          instructions: s.contactAiInstructions.filter((i) => i.contactId === contact.id),
        };
      }
    ),

  deleteContactGuideInstruction: (contactId: string, instructionId: string) =>
    request<{ contact: ContactRecord; instructions: ContactAiInstruction[] }>(
      `/api/contacts/${contactId}/guide/instructions/${instructionId}`,
      { method: 'DELETE' },
      () => {
        const s = loadStaticStore();
        const contact = requireFallbackContact(s.contacts, contactId);
        s.contactAiInstructions = (s.contactAiInstructions || []).filter(
          (i) => !(i.id === instructionId && i.contactId === contact.id)
        );
        saveStaticStore(s);
        return {
          contact,
          instructions: s.contactAiInstructions.filter((i) => i.contactId === contact.id),
        };
      }
    ),

  resetContactGuide: (
    contactId: string,
    options?: { clearInstructions?: boolean; clearChat?: boolean }
  ) =>
    request<{
      contact: ContactRecord;
      instructions: ContactAiInstruction[];
      chatMessages: ContactAiGuideMessage[];
    }>(
      `/api/contacts/${contactId}/guide/reset`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options || { clearInstructions: true, clearChat: true }),
      },
      () => {
        const s = loadStaticStore();
        const contact = requireFallbackContact(s.contacts, contactId);
        if (options?.clearInstructions !== false) {
          s.contactAiInstructions = (s.contactAiInstructions || []).filter(
            (i) => i.contactId !== contact.id
          );
        }
        if (options?.clearChat !== false) {
          s.contactAiGuideMessages = (s.contactAiGuideMessages || []).filter(
            (m) => m.contactId !== contact.id
          );
        }
        saveStaticStore(s);
        return {
          contact,
          instructions: s.contactAiInstructions.filter((i) => i.contactId === contact.id),
          chatMessages: [{ ...getDefaultGuideGreeting(contact.displayName), contactId: contact.id }],
        };
      }
    ),

  getContactHistory: (contactId: string) =>
    request<{
      contact: ContactRecord;
      messages: MessageRecord[];
      instructions: ContactAiInstruction[];
      memories: MemoryItem[];
      summary?: ConversationSummaryRecord | null;
    }>(`/api/contacts/${contactId}/history`, undefined, () => {
      const s = loadStaticStore();
      const contact = requireFallbackContact(s.contacts, contactId);
      const summary = (s.summaries || []).find((sum) => sum.contactId === contact.id) || null;
      return {
        contact,
        messages: s.messages.filter((m) => m.contactId === contact.id),
        instructions: (s.contactAiInstructions || []).filter((i) => i.contactId === contact.id),
        memories: s.memories.filter((m) => m.contactId === contact.id),
        summary,
      };
    }),

  updateContactSummary: (
    contactId: string,
    patch: { summary?: string; ongoingTopics?: string[]; openCommitments?: string[] }
  ) =>
    request<ConversationSummaryRecord>(
      `/api/contacts/${contactId}/summary`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      () => {
        const s = loadStaticStore();
        const existing = (s.summaries || []).find((sum) => sum.contactId === contactId);
        const next: ConversationSummaryRecord = {
          contactId,
          summary: String(patch.summary ?? existing?.summary ?? '').trim(),
          ongoingTopics: patch.ongoingTopics ?? existing?.ongoingTopics ?? [],
          openCommitments: patch.openCommitments ?? existing?.openCommitments ?? [],
          lastSummarizedMessageId: existing?.lastSummarizedMessageId ?? null,
          summarizedMessageCount:
            existing?.summarizedMessageCount ??
            s.messages.filter((m) => m.contactId === contactId).length,
          updatedAt: new Date().toISOString(),
        };
        s.summaries = [...(s.summaries || []).filter((sum) => sum.contactId !== contactId), next];
        saveStaticStore(s);
        return next;
      }
    ),

  deleteContactSummary: (contactId: string) =>
    request<{ ok: boolean }>(`/api/contacts/${contactId}/summary`, { method: 'DELETE' }, () => {
      const s = loadStaticStore();
      s.summaries = (s.summaries || []).filter((sum) => sum.contactId !== contactId);
      saveStaticStore(s);
      return { ok: true };
    }),

  refreshContactSummary: (contactId: string) =>
    request<ConversationSummaryRecord>(
      `/api/contacts/${contactId}/summary/refresh`,
      { method: 'POST' },
      () => {
        const s = loadStaticStore();
        const msgs = s.messages.filter((m) => m.contactId === contactId);
        const mems = s.memories.filter((m) => m.contactId === contactId);
        const next: ConversationSummaryRecord = {
          contactId,
          summary:
            msgs.length > 0
              ? `Recent messages (${msgs.length}) stored locally. Key memories: ${mems.map((m) => m.content).join('; ') || 'None yet'}.`
              : 'No messages recorded yet.',
          ongoingTopics: [],
          openCommitments: [],
          lastSummarizedMessageId: msgs[msgs.length - 1]?.id ?? null,
          summarizedMessageCount: msgs.length,
          updatedAt: new Date().toISOString(),
        };
        s.summaries = [...(s.summaries || []).filter((sum) => sum.contactId !== contactId), next];
        saveStaticStore(s);
        return next;
      }
    ),

  getMemories: (contactId: string) =>
    request<MemoryItem[]>(
      `/api/contacts/${contactId}/memories`,
      undefined,
      () => loadStaticStore().memories.filter((m) => m.contactId === contactId)
    ),
  addMemory: (contactId: string, memoryType: MemoryItem['memoryType'], content: string) =>
    request<MemoryItem[]>(
      `/api/contacts/${contactId}/memories`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memoryType, content }),
      },
      () => {
        const s = loadStaticStore();
        const now = new Date().toISOString();
        s.memories.unshift({
          id: `m-${Date.now()}`,
          contactId,
          memoryType,
          content,
          source: 'admin',
          createdAt: now,
          updatedAt: now,
        });
        saveStaticStore(s);
        return s.memories.filter((m) => m.contactId === contactId);
      }
    ),
  updateMemory: (id: string, memoryType: MemoryItem['memoryType'], content: string) =>
    request<{ ok: boolean }>(
      `/api/memories/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memoryType, content }),
      },
      () => {
        const s = loadStaticStore();
        s.memories = s.memories.map((m) =>
          m.id === id ? { ...m, memoryType, content, updatedAt: new Date().toISOString() } : m
        );
        saveStaticStore(s);
        return { ok: true };
      }
    ),
  deleteMemory: (id: string) =>
    request<{ ok: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }, () => {
      const s = loadStaticStore();
      s.memories = s.memories.filter((m) => m.id !== id);
      saveStaticStore(s);
      return { ok: true };
    }),

  getVoices: () =>
    request<VoiceClip[]>('/api/voices', undefined, () => loadStaticStore().voices),
  uploadVoice: (formData: FormData) =>
    request<VoiceClip[]>('/api/voices', { method: 'POST', body: formData }, () => {
      const s = loadStaticStore();
      s.voices.unshift({
        id: `v-${Date.now()}`,
        label: String(formData.get('label') || 'Clip'),
        category: (formData.get('category') as VoiceClip['category']) || 'General responses',
        situationalTags: String(formData.get('situationalTags') || ''),
        transcript: String(formData.get('transcript') || ''),
        genderMatch: (formData.get('genderMatch') as VoiceClip['genderMatch']) || 'any',
        language: (formData.get('language') as VoiceClip['language']) || 'hinglish',
        fileUrl: '',
        durationSeconds: 5,
        createdAt: new Date().toISOString(),
      });
      saveStaticStore(s);
      return s.voices;
    }),
  deleteVoice: (id: string) =>
    request<VoiceClip[]>(`/api/voices/${id}`, { method: 'DELETE' }, () => {
      const s = loadStaticStore();
      s.voices = s.voices.filter((v) => v.id !== id);
      saveStaticStore(s);
      return s.voices;
    }),

  getLinks: () =>
    request<LinkResource[]>('/api/links', undefined, () => loadStaticStore().links),
  addLink: (payload: Partial<LinkResource>) =>
    request<LinkResource[]>(
      '/api/links',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      () => {
        const s = loadStaticStore();
        s.links.unshift({
          id: `l-${Date.now()}`,
          title: payload.title || 'Link',
          category: payload.category || 'Website',
          url: payload.url || '',
          description: payload.description || '',
          triggerKeywords: payload.triggerKeywords || '',
          approved: true,
          createdAt: new Date().toISOString(),
        });
        saveStaticStore(s);
        return s.links;
      }
    ),
  deleteLink: (id: string) =>
    request<LinkResource[]>(`/api/links/${id}`, { method: 'DELETE' }, () => {
      const s = loadStaticStore();
      s.links = s.links.filter((l) => l.id !== id);
      saveStaticStore(s);
      return s.links;
    }),

  getProductsData: () =>
    request<{
      products: ProductItem[];
      settings: WeeklyPromotionSettings;
      history: PromotionHistoryItem[];
    }>('/api/products', undefined, () => {
      const s = loadStaticStore();
      return {
        products: s.products,
        settings: s.promotionSettings,
        history: s.promotionHistory,
      };
    }),
  addProduct: (payload: Partial<ProductItem>) =>
    request<ProductItem[]>(
      '/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      () => {
        const s = loadStaticStore();
        s.products.unshift({
          id: `p-${Date.now()}`,
          name: payload.name || 'Product',
          imageUrl: payload.imageUrl || '',
          description: payload.description || '',
          price: payload.price || '',
          website: payload.website || '',
          purchaseLink: payload.purchaseLink || '',
          features: payload.features || '',
          benefits: payload.benefits || '',
          targetAudience: payload.targetAudience || '',
          promotionalOffer: payload.promotionalOffer || '',
          faqs: payload.faqs || '',
          active: true,
          createdAt: new Date().toISOString(),
        });
        saveStaticStore(s);
        return s.products;
      }
    ),
  updateProduct: (id: string, payload: Partial<ProductItem>) =>
    request<ProductItem[]>(
      `/api/products/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      () => {
        const s = loadStaticStore();
        s.products = s.products.map((p) => (p.id === id ? { ...p, ...payload } : p));
        saveStaticStore(s);
        return s.products;
      }
    ),
  deleteProduct: (id: string) =>
    request<ProductItem[]>(`/api/products/${id}`, { method: 'DELETE' }, () => {
      const s = loadStaticStore();
      s.products = s.products.filter((p) => p.id !== id);
      saveStaticStore(s);
      return s.products;
    }),
  updatePromotionSettings: (payload: Partial<WeeklyPromotionSettings>) =>
    request<WeeklyPromotionSettings>(
      '/api/promotions/settings',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      () => {
        const s = loadStaticStore();
        s.promotionSettings = {
          ...s.promotionSettings,
          ...payload,
          updatedAt: new Date().toISOString(),
        };
        saveStaticStore(s);
        return s.promotionSettings;
      }
    ),

  getConversation: (contactId: string, markRead = false) =>
    request<{
      contact: ContactRecord;
      messages: MessageRecord[];
      memories: MemoryItem[];
      instructions?: ContactAiInstruction[];
      summary?: ConversationSummaryRecord | null;
    }>(`/api/conversations/${contactId}${markRead ? '?markRead=1' : ''}`, undefined, () => {
      const s = loadStaticStore();
      const contact = requireFallbackContact(s.contacts, contactId);
      if (markRead) {
        s.contacts = s.contacts.map((c) => (c.id === contact.id ? { ...c, unreadCount: 0 } : c));
        s.messages = s.messages.map((m) =>
          m.contactId === contact.id ? { ...m, readStatus: 'read' } : m
        );
        saveStaticStore(s);
      }
      return {
        contact,
        messages: s.messages.filter((m) => m.contactId === contact.id),
        memories: s.memories.filter((m) => m.contactId === contact.id),
        instructions: (s.contactAiInstructions || []).filter((i) => i.contactId === contact.id),
        summary: (s.summaries || []).find((sum) => sum.contactId === contact.id) || null,
      };
    }),

  syncOlderMessages: (contactId: string, limit = 50) =>
    request<{
      syncResult: {
        syncedMessages: number;
        oldestTelegramMessageId: number | null;
        hasMore: boolean;
        floodWaitSeconds: number | null;
      };
      messages: MessageRecord[];
      summary: ConversationSummaryRecord | null;
      memories: MemoryItem[];
    }>(
      `/api/conversations/${contactId}/sync-older`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit }),
      },
      () => {
        const s = loadStaticStore();
        return {
          syncResult: {
            syncedMessages: 0,
            oldestTelegramMessageId: null,
            hasMore: false,
            floodWaitSeconds: null,
          },
          messages: s.messages.filter((m) => m.contactId === contactId),
          summary: (s.summaries || []).find((sum) => sum.contactId === contactId) || null,
          memories: s.memories.filter((m) => m.contactId === contactId),
        };
      }
    ),

  getDatabaseStorageInfo: () =>
    request<DatabaseStorageInfo>('/api/database/backups', undefined, () => {
      const s = loadStaticStore();
      return {
        dbPath: 'browser-localStorage-fallback',
        backupDir: 'N/A (static preview)',
        dbSizeBytes: 0,
        totalContacts: s.contacts.length,
        totalMessages: s.messages.length,
        totalMemories: s.memories.length,
        totalSummaries: (s.summaries || []).length,
        backups: [],
      };
    }),

  createDatabaseBackup: () =>
    request<{ backup: DatabaseBackupInfo; storage: DatabaseStorageInfo }>(
      '/api/database/backup',
      { method: 'POST' },
      () => {
        throw new Error('SQLite backups require the Node.js server running (npm start).');
      }
    ),

  markConversationRead: (contactId: string) =>
    request<{ contact: ContactRecord }>(
      `/api/conversations/${contactId}/mark-read`,
      { method: 'POST' },
      () => {
        const s = loadStaticStore();
        s.contacts = s.contacts.map((c) => (c.id === contactId ? { ...c, unreadCount: 0 } : c));
        s.messages = s.messages.map((m) =>
          m.contactId === contactId ? { ...m, readStatus: 'read' } : m
        );
        saveStaticStore(s);
        const contact = requireFallbackContact(s.contacts, contactId);
        return { contact };
      }
    ),

  sendManualReply: (contactId: string, content: string) =>
    request<MessageRecord[]>(
      `/api/conversations/${contactId}/manual-reply`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      },
      () => {
        const s = loadStaticStore();
        const now = new Date().toISOString();
        s.messages.push({
          id: `msg-${Date.now()}`,
          contactId,
          sender: 'owner',
          content,
          messageType: 'text',
          mediaUrl: null,
          replyToMessageId: null,
          status: 'sent',
          decisionAction: 'transfer_manual',
          decisionReason: 'Sent manually by account owner.',
          detectedLanguage: null,
          matchedVoiceId: null,
          matchedLinkId: null,
          matchedProductId: null,
          telegramMessageId: null,
          readStatus: 'read',
          processingStatus: 'replied',
          processingError: null,
          replyAttempts: 0,
          createdAt: now,
        });
        s.contacts = s.contacts.map((c) =>
          c.id === contactId
            ? { ...c, unreadCount: 0, lastMessageAt: now, lastMessagePreview: content.slice(0, 160) }
            : c
        );
        saveStaticStore(s);
        return s.messages.filter((m) => m.contactId === contactId);
      }
    ),
  approveMessage: (
    messageId: string,
    editedContent: string,
    saveAsTraining: boolean,
    scope: 'contact' | 'category' | 'global'
  ) =>
    request<{ ok: boolean }>(
      `/api/messages/${messageId}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editedContent, saveAsTraining, scope }),
      },
      () => {
        const s = loadStaticStore();
        s.messages = s.messages.map((m) =>
          m.id === messageId
            ? { ...m, content: editedContent, status: 'sent', processingStatus: 'replied' }
            : m
        );
        saveStaticStore(s);
        return { ok: true };
      }
    ),
  rejectMessage: (messageId: string) =>
    request<{ ok: boolean }>(`/api/messages/${messageId}/reject`, { method: 'POST' }, () => {
      const s = loadStaticStore();
      s.messages = s.messages.map((m) =>
        m.id === messageId ? { ...m, status: 'blocked', processingStatus: 'skipped' } : m
      );
      saveStaticStore(s);
      return { ok: true };
    }),
  simulateIncoming: (contactId: string, incomingText: string) =>
    request<{
      incomingMessage: MessageRecord;
      outgoingMessage: MessageRecord | null;
      aiError?: string;
      evaluation: {
        action: string;
        reason: string;
        detectedLanguage: string;
        intent: string;
        urgency: string;
        emotionalContext: string;
        shouldReply: boolean;
        delaySeconds: number;
        flirtyModeActive?: boolean;
        flirtIntensity?: number;
        flirtAdaptationReason?: string;
        proposedReply: string | null;
        matchedVoiceClip: VoiceClip | null;
        matchedLink: LinkResource | null;
        matchedProduct: ProductItem | null;
      };
    }>(
      `/api/conversations/${contactId}/simulate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ incomingText }),
      },
      () => {
        throw new Error(
          'Live NVIDIA NIM evaluation requires the Node.js backend running (npm start).'
        );
      }
    ),
};
