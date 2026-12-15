import React from 'react';
import {
  Bot,
  Check,
  Clock,
  Cpu,
  Hand,
  History,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  Settings2,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { api, isStaticPreviewMode } from '../api/client';
import type {
  AutomationConfig,
  ContactRecord,
  ConversationSummaryRecord,
  MemoryItem,
  MessageRecord,
  PendingQueueSummary,
  TrainingScope,
} from '../types';
import { ContactAiGuideModal } from './ContactAiGuideModal';
import { ContactHistoryModal } from './ContactHistoryModal';
import { ContactSalesModal } from './ContactSalesModal';

interface ConversationMonitorViewProps {
  contacts: ContactRecord[];
  selectedContactId: string;
  onSelectContact: (contactId: string) => void;
  assistantName: string;
  automation: AutomationConfig;
  pendingSummary?: PendingQueueSummary;
  onAutomationChange: (next: AutomationConfig) => void;
  onRefreshAll: () => Promise<void>;
  onSyncAndProcess: (retryFailed?: boolean) => Promise<string | null>;
}

function getFlirtTierLabel(intensity: number): string {
  if (intensity < 50) return 'Light Flirting';
  if (intensity < 70) return 'Playful Flirting';
  if (intensity < 90) return 'Romantic & Bold';
  return 'Maximum Flirty Mode';
}

function formatFlirtUpdatedAt(iso: string | null): string {
  if (!iso) return 'Default';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Default';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatOnlineLabel(status: ContactRecord['onlineStatus']): string {
  if (status === 'online') return 'Online';
  if (status === 'recently') return 'Recently seen';
  if (status === 'offline') return 'Offline';
  return 'Status unknown';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const ContactAvatar: React.FC<{ contact: ContactRecord; size?: 'sm' | 'md' }> = ({
  contact,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [contact.avatarUrl]);

  const dims = size === 'sm' ? 'h-9 w-9 text-xs' : 'h-10 w-10 text-xs';

  if (contact.avatarUrl && !imgFailed) {
    return (
      <img
        src={contact.avatarUrl}
        alt={`${contact.displayName} profile`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dims} shrink-0 rounded-full border border-slate-200 object-cover bg-slate-100`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${dims} flex shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 font-semibold text-slate-700`}
    >
      {getInitials(contact.displayName)}
    </div>
  );
};

export const ConversationMonitorView: React.FC<ConversationMonitorViewProps> = ({
  contacts,
  selectedContactId,
  onSelectContact,
  assistantName,
  automation,
  pendingSummary,
  onAutomationChange,
  onRefreshAll,
  onSyncAndProcess,
}) => {
  const [messages, setMessages] = React.useState<MessageRecord[]>([]);
  const [memories, setMemories] = React.useState<MemoryItem[]>([]);
  const [conversationSummary, setConversationSummary] =
    React.useState<ConversationSummaryRecord | null>(null);
  const [showSummaryPanel, setShowSummaryPanel] = React.useState(false);
  const [loadingOlder, setLoadingOlder] = React.useState(false);
  const [olderSyncNote, setOlderSyncNote] = React.useState<string | null>(null);
  const [manualText, setManualText] = React.useState('');
  const [simText, setSimText] = React.useState('');
  const [simLoading, setSimLoading] = React.useState(false);
  const [simError, setSimError] = React.useState<string | null>(null);
  const [contactActionError, setContactActionError] = React.useState<string | null>(null);
  const [savingContactId, setSavingContactId] = React.useState<string | null>(null);
  const [intensityDrafts, setIntensityDrafts] = React.useState<Record<string, number>>({});
  const [delayDraft, setDelayDraft] = React.useState<number>(15);
  const [customPromptDraft, setCustomPromptDraft] = React.useState('');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [syncing, setSyncing] = React.useState(false);
  const [syncNotice, setSyncNotice] = React.useState<string | null>(null);

  const [guideModalContact, setGuideModalContact] = React.useState<ContactRecord | null>(null);
  const [salesModalContact, setSalesModalContact] = React.useState<ContactRecord | null>(null);
  const [historyModalContact, setHistoryModalContact] = React.useState<ContactRecord | null>(null);

  const [lastEvaluation, setLastEvaluation] = React.useState<{
    action: string;
    reason: string;
    detectedLanguage: string;
    intent: string;
    urgency: string;
    delaySeconds: number;
    flirtyModeActive?: boolean;
    flirtIntensity?: number;
    flirtAdaptationReason?: string;
    matchedVoice: string | null;
    matchedLink: string | null;
    matchedProduct: string | null;
  } | null>(null);

  const [editingMsgId, setEditingMsgId] = React.useState<string | null>(null);
  const [editDraftText, setEditDraftText] = React.useState('');
  const [saveCorrection, setSaveCorrection] = React.useState(true);
  const [correctionScope, setCorrectionScope] = React.useState<TrainingScope>('contact');

  const [autoForm, setAutoForm] = React.useState<AutomationConfig>(automation);
  const [showRules, setShowRules] = React.useState(false);
  const [aiDiscovery, setAiDiscovery] = React.useState<{
    reachable: boolean;
    baseUrl: string;
    models: string[];
    error?: string;
  } | null>(null);

  React.useEffect(() => {
    setAutoForm(automation);
  }, [automation]);

  React.useEffect(() => {
    const nextDrafts: Record<string, number> = {};
    for (const c of contacts) {
      nextDrafts[c.id] = c.flirtIntensity ?? 30;
    }
    setIntensityDrafts(nextDrafts);
  }, [contacts]);

  React.useEffect(() => {
    if (!showRules) return;
    api
      .getAiModels()
      .then((res) => setAiDiscovery(res))
      .catch(() => {});
  }, [showRules, automation.aiBaseUrl]);

  const activeContact = contacts.find((c) => c.id === selectedContactId) || contacts[0] || null;

  React.useEffect(() => {
    if (activeContact) {
      setDelayDraft(Math.max(15, activeContact.flirtResponseDelaySeconds || 15));
      setCustomPromptDraft(activeContact.customPersonalityPrompt || '');
    }
  }, [
    activeContact?.id,
    activeContact?.flirtResponseDelaySeconds,
    activeContact?.customPersonalityPrompt,
  ]);

  const loadThread = React.useCallback(async (contactId: string, markRead = false) => {
    const res = await api.getConversation(contactId, markRead);
    setMessages(res.messages);
    setMemories(res.memories);
    setConversationSummary(res.summary ?? null);
  }, []);

  React.useEffect(() => {
    setOlderSyncNote(null);
    if (activeContact) {
      loadThread(activeContact.id, activeContact.unreadCount > 0).catch(() => {});
    }
  }, [activeContact?.id, loadThread]);

  // Real-time background message sync & thread polling (paused when in static preview mode)
  React.useEffect(() => {
    if (isStaticPreviewMode() || !activeContact) return;
    const timer = window.setInterval(() => {
      loadThread(activeContact.id).catch(() => {});
      onRefreshAll().catch(() => {});
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activeContact?.id, loadThread, onRefreshAll]);

  const handleOpenChat = async (contact: ContactRecord) => {
    onSelectContact(contact.id);
    if (contact.unreadCount > 0) {
      await api.markConversationRead(contact.id).catch(() => {});
      await onRefreshAll();
    }
  };

  const handleLoadOlderMessages = async () => {
    if (!activeContact) return;
    setLoadingOlder(true);
    setOlderSyncNote(null);
    try {
      const res = await api.syncOlderMessages(activeContact.id, 50);
      setMessages(res.messages);
      setMemories(res.memories);
      setConversationSummary(res.summary);
      if (res.syncResult.floodWaitSeconds) {
        setOlderSyncNote(`Telegram rate limit active (${res.syncResult.floodWaitSeconds}s).`);
      } else if (res.syncResult.syncedMessages > 0) {
        setOlderSyncNote(`Loaded ${res.syncResult.syncedMessages} older message(s) permanently into SQLite.`);
      } else {
        setOlderSyncNote('All reachable Telegram history for this chat is already stored.');
      }
    } catch (err) {
      setOlderSyncNote((err as Error).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleUpdateContact = async (
    contact: ContactRecord,
    patch: Partial<ContactRecord>,
    errorLabel = 'Could not update contact setting.'
  ) => {
    setContactActionError(null);
    setSavingContactId(contact.id);
    try {
      await api.updateContact(contact.id, patch);
      await onRefreshAll();
    } catch (err) {
      setContactActionError((err as Error).message || errorLabel);
    } finally {
      setSavingContactId(null);
    }
  };

  const handlePauseToggle = async (contact: ContactRecord) => {
    const currentlyPaused = contact.manualTakeover || !contact.automationAllowed;
    await handleUpdateContact(
      contact,
      {
        automationAllowed: currentlyPaused ? true : false,
        manualTakeover: currentlyPaused ? false : true,
      },
      'Could not update AI pause status.'
    );
  };

  const handleSendManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !manualText.trim()) return;
    setContactActionError(null);
    try {
      const updated = await api.sendManualReply(activeContact.id, manualText);
      setMessages(updated);
      setManualText('');
      await onRefreshAll();
    } catch (err) {
      setContactActionError((err as Error).message || 'Could not send manual reply.');
    }
  };

  const handleSimulateIncoming = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !simText.trim()) return;
    setSimError(null);
    setSimLoading(true);
    try {
      const res = await api.simulateIncoming(activeContact.id, simText);
      setSimText('');
      if (res.aiError) {
        setSimError(res.aiError);
      }
      setLastEvaluation({
        action: res.evaluation.action,
        reason: res.evaluation.reason,
        detectedLanguage: res.evaluation.detectedLanguage,
        intent: res.evaluation.intent,
        urgency: res.evaluation.urgency,
        delaySeconds: res.evaluation.delaySeconds,
        flirtyModeActive: res.evaluation.flirtyModeActive,
        flirtIntensity: res.evaluation.flirtIntensity,
        flirtAdaptationReason: res.evaluation.flirtAdaptationReason,
        matchedVoice: res.evaluation.matchedVoiceClip?.label || null,
        matchedLink: res.evaluation.matchedLink?.title || null,
        matchedProduct: res.evaluation.matchedProduct?.name || null,
      });
      await loadThread(activeContact.id);
      await onRefreshAll();
    } catch (err) {
      setSimError((err as Error).message);
    } finally {
      setSimLoading(false);
    }
  };

  const handleApproveDraft = async (msg: MessageRecord) => {
    setContactActionError(null);
    try {
      const contentToSend = editingMsgId === msg.id ? editDraftText : msg.content;
      const isEdited = editingMsgId === msg.id && editDraftText.trim() !== msg.content.trim();
      await api.approveMessage(msg.id, contentToSend, isEdited && saveCorrection, correctionScope);
      setEditingMsgId(null);
      if (activeContact) await loadThread(activeContact.id);
      await onRefreshAll();
    } catch (err) {
      setContactActionError((err as Error).message || 'Could not approve draft.');
    }
  };

  const handleRejectDraft = async (msgId: string) => {
    setContactActionError(null);
    try {
      await api.rejectMessage(msgId);
      if (activeContact) await loadThread(activeContact.id);
      await onRefreshAll();
    } catch (err) {
      setContactActionError((err as Error).message || 'Could not reject draft.');
    }
  };

  const handleSaveAutomationRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactActionError(null);
    try {
      const updated = await api.updateAutomation(autoForm);
      onAutomationChange(updated);
      setShowRules(false);
    } catch (err) {
      setContactActionError((err as Error).message || 'Could not save automation settings.');
    }
  };

  const handleSync = async (retryFailed = false) => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const msg = await onSyncAndProcess(retryFailed);
      setSyncNotice(msg);
      if (activeContact) {
        await loadThread(activeContact.id);
      }
    } catch (err) {
      setSyncNotice(`Sync note: ${(err as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  const filteredContacts = contacts.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.displayName.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q) ||
      c.lastMessagePreview.toLowerCase().includes(q)
    );
  });

  const activeFlirtIntensity = activeContact
    ? intensityDrafts[activeContact.id] ?? activeContact.flirtIntensity ?? 30
    : 30;

  return (
    <div className="space-y-6">
      {/* Top Engine, Pending Queue Summary & Sync Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
          <span>
            Model: <strong className="font-mono text-slate-900">{automation.activeAiModel}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Pending: <strong className="font-mono text-slate-900">{pendingSummary?.pendingMessages ?? 0}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Need Reply:{' '}
            <strong className="font-mono text-slate-900">
              {pendingSummary?.conversationsNeedingReplies ?? 0}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Replied:{' '}
            <strong className="font-mono text-emerald-700">
              {pendingSummary?.successfullyReplied ?? 0}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Failed:{' '}
            <strong
              className={`font-mono ${(pendingSummary?.failedMessages ?? 0) > 0 ? 'text-red-700' : 'text-slate-900'}`}
            >
              {pendingSummary?.failedMessages ?? 0}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={() => handleSync(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync & Process Pending'}</span>
          </button>
          {(pendingSummary?.failedMessages ?? 0) > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleSync(true)}
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 whitespace-nowrap"
            >
              Retry Failed
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRules(!showRules)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>{showRules ? 'Hide Rules' : 'Automation & Model'}</span>
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
          {syncNotice}
        </div>
      )}

      {showRules && (
        <form
          onSubmit={handleSaveAutomationRules}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Automation Guardrails &amp; NVIDIA NIM Configuration (Model-Agnostic Layer)
            </h2>
            {aiDiscovery && (
              <span className="text-xs text-slate-500">
                {aiDiscovery.reachable
                  ? `NVIDIA NIM Connected · ${aiDiscovery.models.length} model${aiDiscovery.models.length === 1 ? '' : 's'} available`
                  : `NVIDIA NIM (${aiDiscovery.error || aiDiscovery.baseUrl})`}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="ai-base-url" className="block text-xs font-medium text-slate-700">
                NVIDIA Base URL
              </label>
              <input
                id="ai-base-url"
                type="url"
                required
                value={autoForm.aiBaseUrl}
                onChange={(e) => setAutoForm({ ...autoForm, aiBaseUrl: e.target.value })}
                placeholder="https://integrate.api.nvidia.com/v1"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="ai-model-select" className="block text-xs font-medium text-slate-700">
                NVIDIA Model
              </label>
              <input
                id="ai-model-select"
                type="text"
                list="nvidia-model-options"
                required
                value={autoForm.activeAiModel}
                onChange={(e) => setAutoForm({ ...autoForm, activeAiModel: e.target.value })}
                placeholder="meta/llama-3.1-8b-instruct"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
              />
              <datalist id="nvidia-model-options">
                {Array.from(
                  new Set([
                    autoForm.activeAiModel,
                    'meta/llama-3.1-8b-instruct',
                    'meta/llama-3.1-70b-instruct',
                    'nvidia/llama-3.3-nemotron-super-49b-v1',
                    ...(aiDiscovery?.models || []),
                  ])
                )
                  .filter(Boolean)
                  .map((modelName) => (
                    <option key={modelName} value={modelName} />
                  ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="delay-sec" className="block text-xs font-medium text-slate-700">
                Default Reply Delay (Seconds)
              </label>
              <input
                id="delay-sec"
                type="number"
                min={0}
                max={300}
                value={autoForm.defaultDelaySeconds}
                onChange={(e) =>
                  setAutoForm({ ...autoForm, defaultDelaySeconds: Number(e.target.value) })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="max-rph" className="block text-xs font-medium text-slate-700">
                Max Replies Per Hour
              </label>
              <input
                id="max-rph"
                type="number"
                min={1}
                max={120}
                value={autoForm.maxRepliesPerHour}
                onChange={(e) =>
                  setAutoForm({ ...autoForm, maxRepliesPerHour: Number(e.target.value) })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-col justify-end gap-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoForm.honestAiDisclosure}
                  onChange={(e) => setAutoForm({ ...autoForm, honestAiDisclosure: e.target.checked })}
                  className="rounded border-slate-300 accent-blue-600"
                />
                <span>Honest AI Identity Disclosure</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoForm.sensitiveTopicPause}
                  onChange={(e) => setAutoForm({ ...autoForm, sensitiveTopicPause: e.target.checked })}
                  className="rounded border-slate-300 accent-blue-600"
                />
                <span>Pause on Sensitive Topics</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              Save Automation Settings
            </button>
          </div>
        </form>
      )}

      {contactActionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          <span>{contactActionError}</span>
          <button
            type="button"
            onClick={() => setContactActionError(null)}
            className="font-medium text-red-700 underline hover:text-red-900 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Monitor */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Complete User List with Statuses & Individual Action Controls */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-5 overflow-hidden flex flex-col">
          <div className="border-b border-slate-200 px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Conversations ({contacts.length})
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {contacts.filter((c) => c.salesModeEnabled).length} Sales ·{' '}
                {contacts.filter((c) => c.flirtyModeEnabled).length} Flirty
              </span>
            </div>
            <input
              type="search"
              aria-label="Filter conversations"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, @username, or preview..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="divide-y divide-slate-200 max-h-[760px] overflow-y-auto">
            {filteredContacts.map((c) => {
              const selected = activeContact?.id === c.id;
              const currentIntensity = intensityDrafts[c.id] ?? c.flirtIntensity ?? 30;
              const isBusy = savingContactId === c.id;
              const aiPaused = c.manualTakeover || !c.automationAllowed;

              return (
                <div
                  key={c.id}
                  className={`px-4 py-3.5 transition-colors space-y-2.5 ${
                    selected ? 'bg-blue-50/70' : 'hover:bg-slate-50/80'
                  }`}
                >
                  {/* Row 1: Avatar + Name + Username + Timestamp + Unread */}
                  <div className="flex items-start gap-3">
                    <ContactAvatar contact={c} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-baseline gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {c.displayName}
                          </span>
                          {c.username && (
                            <span className="font-mono text-[11px] text-slate-500 truncate">
                              {c.username}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatShortTime(c.lastMessageAt)}
                        </span>
                      </div>

                      <p className="mt-0.5 text-xs text-slate-600 truncate">
                        {c.lastMessagePreview || c.notes || 'No recent messages synced yet.'}
                      </p>

                      {/* Clean unboxed dot-separated status line */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                        {c.chatType === 'group' && (
                          <>
                            <span className="font-semibold text-indigo-700">Group</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span
                          className={
                            c.onlineStatus === 'online' ? 'font-medium text-emerald-700' : 'text-slate-500'
                          }
                        >
                          {formatOnlineLabel(c.onlineStatus)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={c.unreadCount > 0 ? 'font-semibold text-blue-700' : ''}>
                          Unread: {c.unreadCount}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={aiPaused ? 'font-medium text-amber-700' : 'text-emerald-700 font-medium'}>
                          {aiPaused ? 'AI Paused' : 'AI Active'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {c.personalityMode === 'custom' ? 'Custom Persona' : 'Normal'}
                          {(c.aiGuideCount || 0) > 0 ? ` (${c.aiGuideCount} guide)` : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={c.salesModeEnabled ? 'font-medium text-emerald-700' : ''}>
                          Sales {c.salesModeEnabled ? 'ON' : 'OFF'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={c.flirtyModeEnabled ? 'font-medium text-rose-700' : ''}>
                          Flirty {c.flirtyModeEnabled ? `${currentIntensity}%` : 'OFF'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row 2: All 6 Required Action Buttons Beside Every User */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Open Chat for ${c.displayName}`}
                      onClick={() => handleOpenChat(c)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selected
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <MessageSquare className="h-3 w-3" />
                      <span>Open Chat</span>
                    </button>

                    <button
                      type="button"
                      aria-label={`AI Guide for ${c.displayName}`}
                      onClick={() => setGuideModalContact(c)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        (c.aiGuideCount || 0) > 0
                          ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Bot className="h-3 w-3" />
                      <span>AI Guide</span>
                    </button>

                    <button
                      type="button"
                      aria-label={`Sales Mode for ${c.displayName}`}
                      onClick={() => setSalesModalContact(c)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        c.salesModeEnabled
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <ShoppingBag className="h-3 w-3" />
                      <span>Sales Mode</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={c.flirtyModeEnabled}
                      aria-label={`Flirty Mode for ${c.displayName}: ${c.flirtyModeEnabled ? 'ON' : 'OFF'}`}
                      disabled={isBusy}
                      onClick={() =>
                        handleUpdateContact(c, {
                          flirtyModeEnabled: !c.flirtyModeEnabled,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                        c.flirtyModeEnabled
                          ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span aria-hidden="true">❤️</span>
                      <span>Flirty Mode</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={aiPaused}
                      aria-label={`${aiPaused ? 'Resume AI' : 'Pause AI'} for ${c.displayName}`}
                      disabled={isBusy}
                      onClick={() => handlePauseToggle(c)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                        aiPaused
                          ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {aiPaused ? <PlayCircle className="h-3 w-3" /> : <PauseCircle className="h-3 w-3" />}
                      <span>{aiPaused ? 'Resume AI' : 'Pause AI'}</span>
                    </button>

                    <button
                      type="button"
                      aria-label={`View History for ${c.displayName}`}
                      onClick={() => setHistoryModalContact(c)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <History className="h-3 w-3" />
                      <span>View History</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Active Conversation, Multi-Personality Controls & Pipeline Evaluator */}
        {activeContact && (
          <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7 flex flex-col">
            <div className="border-b border-slate-200 px-5 py-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ContactAvatar contact={activeContact} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h2 className="text-sm font-semibold text-slate-900 truncate">
                        {activeContact.displayName}
                      </h2>
                      {activeContact.username && (
                        <span className="font-mono text-xs text-slate-500 truncate">
                          {activeContact.username}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {activeContact.chatType === 'group' ? 'Group Chat · ' : ''}
                      {activeContact.relationshipCategory} · {formatOnlineLabel(activeContact.onlineStatus)} ·{' '}
                      {memories.length} memories · {activeContact.aiGuideCount || 0} AI Guide rules
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGuideModalContact(activeContact)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>AI Guide</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalesModalContact(activeContact)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                      activeContact.salesModeEnabled
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>Sales: {activeContact.salesModeEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryModalContact(activeContact)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <History className="h-3.5 w-3.5" />
                    <span>View History</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePauseToggle(activeContact)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeContact.manualTakeover || !activeContact.automationAllowed
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Hand className="h-3.5 w-3.5" />
                    <span>
                      {activeContact.manualTakeover || !activeContact.automationAllowed
                        ? 'Resume AI'
                        : 'Pause AI'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Per-Contact Multi-Personality Controls: Normal vs Custom + Flirty Mode */}
              <div className="border-t border-slate-100 pt-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-700">Personality Mode:</span>
                    <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateContact(activeContact, { personalityMode: 'normal' })
                        }
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          activeContact.personalityMode !== 'custom'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Normal Mode
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateContact(activeContact, { personalityMode: 'custom' })
                        }
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          activeContact.personalityMode === 'custom'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Custom Personality
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-pressed={activeContact.flirtyModeEnabled}
                    disabled={savingContactId === activeContact.id}
                    onClick={() =>
                      handleUpdateContact(activeContact, {
                        flirtyModeEnabled: !activeContact.flirtyModeEnabled,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeContact.flirtyModeEnabled
                        ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span aria-hidden="true">❤️</span>
                    <span>Flirty Mode: {activeContact.flirtyModeEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                {activeContact.personalityMode === 'custom' && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <label htmlFor="custom-personality-input" className="sr-only">
                      Custom personality instructions for {activeContact.displayName}
                    </label>
                    <input
                      id="custom-personality-input"
                      type="text"
                      value={customPromptDraft}
                      onChange={(e) => setCustomPromptDraft(e.target.value)}
                      placeholder={`Custom personality style strictly for ${activeContact.displayName} (e.g. "Warm, calm mentor tone in Hinglish")...`}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingContactId === activeContact.id}
                      onClick={() =>
                        handleUpdateContact(activeContact, {
                          personalityMode: 'custom',
                          customPersonalityPrompt: customPromptDraft.trim(),
                        })
                      }
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      Save Custom Persona
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-7 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <label htmlFor="active-flirt-intensity" className="font-medium text-slate-700">
                        Flirt Intensity ({formatFlirtUpdatedAt(activeContact.flirtUpdatedAt)})
                      </label>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {activeFlirtIntensity}% · {getFlirtTierLabel(activeFlirtIntensity)}
                      </span>
                    </div>
                    <input
                      id="active-flirt-intensity"
                      type="range"
                      min={30}
                      max={100}
                      step={5}
                      value={activeFlirtIntensity}
                      onChange={(e) =>
                        setIntensityDrafts((prev) => ({
                          ...prev,
                          [activeContact.id]: Number(e.target.value),
                        }))
                      }
                      onMouseUp={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (val !== activeContact.flirtIntensity) {
                          handleUpdateContact(activeContact, { flirtIntensity: val });
                        }
                      }}
                      onTouchEnd={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (val !== activeContact.flirtIntensity) {
                          handleUpdateContact(activeContact, { flirtIntensity: val });
                        }
                      }}
                      onKeyUp={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (val !== activeContact.flirtIntensity) {
                          handleUpdateContact(activeContact, { flirtIntensity: val });
                        }
                      }}
                      className="w-full accent-rose-600 cursor-pointer"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[30, 50, 70, 90, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setIntensityDrafts((prev) => ({ ...prev, [activeContact.id]: preset }));
                            handleUpdateContact(activeContact, { flirtIntensity: preset });
                          }}
                          className={`rounded-md border px-2 py-1 text-xs font-mono tabular-nums transition-colors ${
                            activeFlirtIntensity === preset
                              ? 'border-rose-300 bg-rose-50 font-semibold text-rose-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {preset}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sm:col-span-5 space-y-1.5">
                    <label
                      htmlFor="active-flirt-delay"
                      className="flex items-center gap-1.5 text-xs font-medium text-slate-700"
                    >
                      <Clock className="h-3.5 w-3.5 text-slate-500" />
                      <span>Min Response Delay (min 15s)</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="active-flirt-delay"
                        type="number"
                        min={15}
                        max={180}
                        value={delayDraft}
                        onChange={(e) => setDelayDraft(Number(e.target.value))}
                        className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={savingContactId === activeContact.id}
                        onClick={() =>
                          handleUpdateContact(activeContact, {
                            flirtResponseDelaySeconds: Math.max(15, Math.round(delayDraft || 15)),
                          })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        Apply Delay
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              {/* Compact Persistent Context & Rolling Summary Strip */}
              {conversationSummary && conversationSummary.summary && (
                <div className="border-t border-slate-100 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700">
                      Saved Conversation Memory ({messages.length} msgs · {memories.length} facts)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSummaryPanel(!showSummaryPanel)}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      {showSummaryPanel ? 'Hide Summary' : 'View Context Summary'}
                    </button>
                  </div>
                  {showSummaryPanel && (
                    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1.5">
                      <p className="leading-relaxed">{conversationSummary.summary}</p>
                      {conversationSummary.openCommitments.length > 0 && (
                        <p className="text-slate-600">
                          <strong>Open Commitments:</strong> {conversationSummary.openCommitments.join(' · ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 space-y-3 p-5 max-h-[420px] overflow-y-auto bg-slate-50/50">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {messages.length} message{messages.length === 1 ? '' : 's'} stored in SQLite
                </span>
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={handleLoadOlderMessages}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingOlder ? 'animate-spin' : ''}`} />
                  <span>{loadingOlder ? 'Fetching older...' : 'Load Older from Telegram'}</span>
                </button>
              </div>
              {olderSyncNote && (
                <div className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-600">
                  {olderSyncNote}
                </div>
              )}
              {messages.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No messages logged in this thread yet. Test the Decision Engine below or connect your Telegram account.
                </p>
              ) : (
                messages.map((msg) => {
                  const isIncoming = msg.sender === 'contact';
                  const isPending = msg.status === 'pending_approval';
                  const isBlocked = msg.status === 'blocked';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isIncoming ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-xl border px-4 py-3 text-sm ${
                          isIncoming
                            ? 'border-slate-200 bg-white text-slate-900'
                            : isPending
                              ? 'border-amber-300 bg-amber-50 text-slate-900'
                              : isBlocked
                                ? 'border-slate-200 bg-slate-100 text-slate-500'
                                : 'border-blue-200 bg-blue-50 text-slate-900'
                        }`}
                      >
                        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-semibold capitalize text-slate-700">
                            {msg.sender === 'contact'
                              ? activeContact.displayName
                              : msg.sender === 'owner'
                                ? 'You (Manual)'
                                : assistantName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isPending && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-amber-800">Awaiting Approval</span>
                            </>
                          )}
                          {msg.processingStatus === 'failed' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-red-700">Failed Reply</span>
                            </>
                          )}
                        </div>

                        {editingMsgId === msg.id ? (
                          <div className="space-y-2 pt-1">
                            <textarea
                              rows={3}
                              value={editDraftText}
                              onChange={(e) => setEditDraftText(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                            />
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <label className="inline-flex items-center gap-1.5 text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={saveCorrection}
                                  onChange={(e) => setSaveCorrection(e.target.checked)}
                                  className="rounded border-slate-300 accent-blue-600"
                                />
                                <span>Save correction as training example</span>
                              </label>
                              {saveCorrection && (
                                <select
                                  value={correctionScope}
                                  onChange={(e) => setCorrectionScope(e.target.value as TrainingScope)}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="contact">Only {activeContact.displayName}</option>
                                  <option value="category">
                                    All {activeContact.relationshipCategory}s
                                  </option>
                                  <option value="global">All Conversations</option>
                                </select>
                              )}
                            </div>
                          </div>
                        ) : (
                          <p className="leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                        )}

                        {msg.decisionReason && (
                          <div className="mt-2 border-t border-slate-200/70 pt-1.5 text-xs text-slate-500">
                            {msg.decisionReason}
                          </div>
                        )}

                        {isPending && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleApproveDraft(msg)}
                              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                            >
                              <Check className="h-3 w-3" />
                              <span>{editingMsgId === msg.id ? 'Save & Send' : 'Approve & Send'}</span>
                            </button>
                            {editingMsgId !== msg.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditDraftText(msg.content);
                                }}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Edit &amp; Correct
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRejectDraft(msg.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-red-700"
                            >
                              <X className="h-3 w-3" />
                              <span>Dismiss</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Owner Manual Send + Incoming Decision Pipeline Evaluator */}
            <div className="border-t border-slate-200 p-5 space-y-4 bg-white rounded-b-xl">
              <form onSubmit={handleSendManual} className="flex gap-2">
                <label htmlFor="manual-reply-input" className="sr-only">
                  Send manual reply as account owner
                </label>
                <input
                  id="manual-reply-input"
                  type="text"
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder={`Reply manually as account owner to ${activeContact.displayName}...`}
                  className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send Manually</span>
                </button>
              </form>

              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                  <span>Test Decision Engine &amp; NVIDIA NIM Pipeline (Incoming Message Evaluator)</span>
                </div>
                <form onSubmit={handleSimulateIncoming} className="flex gap-2">
                  <label htmlFor="sim-incoming-input" className="sr-only">
                    Test incoming message from contact
                  </label>
                  <input
                    id="sim-incoming-input"
                    type="text"
                    value={simText}
                    onChange={(e) => setSimText(e.target.value)}
                    placeholder={`Simulate an incoming message from ${activeContact.displayName}...`}
                    className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={simLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    <span>{simLoading ? 'Evaluating...' : 'Evaluate Message'}</span>
                  </button>
                </form>

                {simError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                    NVIDIA NIM Engine Error: {simError}
                  </div>
                )}

                {lastEvaluation && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                      <span>Action: {lastEvaluation.action}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">Language: {lastEvaluation.detectedLanguage}</span>
                      <span aria-hidden="true">·</span>
                      <span>Intent: {lastEvaluation.intent}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Delay: {lastEvaluation.delaySeconds}s</span>
                      {lastEvaluation.flirtyModeActive && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-rose-700 font-semibold tabular-nums">
                            ❤️ Flirty Mode ({lastEvaluation.flirtIntensity}%)
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-slate-600">{lastEvaluation.reason}</div>
                    {lastEvaluation.flirtAdaptationReason && activeContact.flirtyModeEnabled && (
                      <div className="text-rose-700">
                        Intensity Adaptation: {lastEvaluation.flirtAdaptationReason}
                      </div>
                    )}
                    {(lastEvaluation.matchedLink || lastEvaluation.matchedProduct || lastEvaluation.matchedVoice) && (
                      <div className="text-blue-700">
                        Matched Resources:{' '}
                        {[
                          lastEvaluation.matchedVoice && `Voice (${lastEvaluation.matchedVoice})`,
                          lastEvaluation.matchedLink && `Link (${lastEvaluation.matchedLink})`,
                          lastEvaluation.matchedProduct && `Product (${lastEvaluation.matchedProduct})`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Modals for Isolated Per-User AI Guide, Sales Mode & Permanent History */}
      {guideModalContact && (
        <ContactAiGuideModal
          contact={contacts.find((c) => c.id === guideModalContact.id) || guideModalContact}
          onClose={() => setGuideModalContact(null)}
          onUpdated={onRefreshAll}
        />
      )}

      {salesModalContact && (
        <ContactSalesModal
          contact={contacts.find((c) => c.id === salesModalContact.id) || salesModalContact}
          onClose={() => setSalesModalContact(null)}
          onSaved={onRefreshAll}
        />
      )}

      {historyModalContact && (
        <ContactHistoryModal
          contact={contacts.find((c) => c.id === historyModalContact.id) || historyModalContact}
          assistantName={assistantName}
          onClose={() => setHistoryModalContact(null)}
        />
      )}
    </div>
  );
};
