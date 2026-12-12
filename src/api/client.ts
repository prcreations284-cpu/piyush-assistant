import type {
  AutomationConfig,
  ContactRecord,
  DashboardPayload,
  LinkResource,
  MemoryItem,
  MessageRecord,
  PersonalityConfig,
  ProductItem,
  PromotionHistoryItem,
  TelegramAccountStatus,
  TrainingExample,
  VoiceClip,
  WeeklyPromotionSettings,
} from '../types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDashboard: () => request<DashboardPayload>('/api/dashboard'),

  updateAutomation: (patch: Partial<AutomationConfig>) =>
    request<AutomationConfig>('/api/automation', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  stopAutomation: () =>
    request<AutomationConfig>('/api/automation/stop', { method: 'POST' }),

  resumeAutomation: (operatingMode: 'assisted' | 'autonomous') =>
    request<AutomationConfig>('/api/automation/resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingMode }),
    }),

  getPersonality: () => request<PersonalityConfig>('/api/personality'),
  updatePersonality: (patch: Partial<PersonalityConfig>) =>
    request<PersonalityConfig>('/api/personality', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  getTelegramStatus: () => request<TelegramAccountStatus>('/api/telegram/status'),
  startTelegramAuth: (apiId: string, apiHash: string, phoneNumber: string) =>
    request<TelegramAccountStatus>('/api/telegram/auth/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiId, apiHash, phoneNumber }),
    }),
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
  disconnectTelegram: (revokeSession = true) =>
    request<TelegramAccountStatus>('/api/telegram/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revokeSession }),
    }),

  getTraining: () => request<TrainingExample[]>('/api/training'),
  addTraining: (payload: {
    exampleType: TrainingExample['exampleType'];
    inputText: string;
    originalAiReply?: string;
    preferredReply: string;
    scope: TrainingExample['scope'];
    scopeTarget: string;
  }) =>
    request<TrainingExample[]>('/api/training', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteTraining: (id: string) =>
    request<TrainingExample[]>(`/api/training/${id}`, { method: 'DELETE' }),
  analyzeTraining: (formData: FormData) =>
    request<{
      extractedText: string;
      styleSummary: string;
      suggestedPairs: Array<{ inputText: string; preferredReply: string }>;
    }>('/api/training/analyze', { method: 'POST', body: formData }),

  getContacts: () => request<ContactRecord[]>('/api/contacts'),
  createContact: (payload: Partial<ContactRecord>) =>
    request<ContactRecord[]>('/api/contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateContact: (id: string, patch: Partial<ContactRecord>) =>
    request<ContactRecord>(`/api/contacts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  getMemories: (contactId: string) => request<MemoryItem[]>(`/api/contacts/${contactId}/memories`),
  addMemory: (contactId: string, memoryType: MemoryItem['memoryType'], content: string) =>
    request<MemoryItem[]>(`/api/contacts/${contactId}/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memoryType, content }),
    }),
  updateMemory: (id: string, memoryType: MemoryItem['memoryType'], content: string) =>
    request<{ ok: boolean }>(`/api/memories/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memoryType, content }),
    }),
  deleteMemory: (id: string) =>
    request<{ ok: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),

  getVoices: () => request<VoiceClip[]>('/api/voices'),
  uploadVoice: (formData: FormData) =>
    request<VoiceClip[]>('/api/voices', { method: 'POST', body: formData }),
  deleteVoice: (id: string) => request<VoiceClip[]>(`/api/voices/${id}`, { method: 'DELETE' }),

  getLinks: () => request<LinkResource[]>('/api/links'),
  addLink: (payload: Partial<LinkResource>) =>
    request<LinkResource[]>('/api/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteLink: (id: string) => request<LinkResource[]>(`/api/links/${id}`, { method: 'DELETE' }),

  getProductsData: () =>
    request<{
      products: ProductItem[];
      settings: WeeklyPromotionSettings;
      history: PromotionHistoryItem[];
    }>('/api/products'),
  addProduct: (payload: Partial<ProductItem>) =>
    request<ProductItem[]>('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateProduct: (id: string, payload: Partial<ProductItem>) =>
    request<ProductItem[]>(`/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteProduct: (id: string) =>
    request<ProductItem[]>(`/api/products/${id}`, { method: 'DELETE' }),
  updatePromotionSettings: (payload: Partial<WeeklyPromotionSettings>) =>
    request<WeeklyPromotionSettings>('/api/promotions/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getConversation: (contactId: string) =>
    request<{ contact: ContactRecord; messages: MessageRecord[]; memories: MemoryItem[] }>(
      `/api/conversations/${contactId}`
    ),
  sendManualReply: (contactId: string, content: string) =>
    request<MessageRecord[]>(`/api/conversations/${contactId}/manual-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    }),
  approveMessage: (
    messageId: string,
    editedContent: string,
    saveAsTraining: boolean,
    scope: 'contact' | 'category' | 'global'
  ) =>
    request<{ ok: boolean }>(`/api/messages/${messageId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ editedContent, saveAsTraining, scope }),
    }),
  rejectMessage: (messageId: string) =>
    request<{ ok: boolean }>(`/api/messages/${messageId}/reject`, { method: 'POST' }),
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
        proposedReply: string | null;
        matchedVoiceClip: VoiceClip | null;
        matchedLink: LinkResource | null;
        matchedProduct: ProductItem | null;
      };
    }>(`/api/conversations/${contactId}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ incomingText }),
    }),
};
