import React from 'react';
import { Check, Cpu, Hand, Send, Settings2, Sparkles, X } from 'lucide-react';
import { api } from '../api/client';
import type {
  AutomationConfig,
  ContactRecord,
  MemoryItem,
  MessageRecord,
  TrainingScope,
} from '../types';

interface ConversationMonitorViewProps {
  contacts: ContactRecord[];
  selectedContactId: string;
  onSelectContact: (contactId: string) => void;
  assistantName: string;
  automation: AutomationConfig;
  onAutomationChange: (next: AutomationConfig) => void;
  onRefreshAll: () => Promise<void>;
}

export const ConversationMonitorView: React.FC<ConversationMonitorViewProps> = ({
  contacts,
  selectedContactId,
  onSelectContact,
  assistantName,
  automation,
  onAutomationChange,
  onRefreshAll,
}) => {
  const [messages, setMessages] = React.useState<MessageRecord[]>([]);
  const [memories, setMemories] = React.useState<MemoryItem[]>([]);
  const [manualText, setManualText] = React.useState('');
  const [simText, setSimText] = React.useState('');
  const [simLoading, setSimLoading] = React.useState(false);
  const [simError, setSimError] = React.useState<string | null>(null);
  const [lastEvaluation, setLastEvaluation] = React.useState<{
    action: string;
    reason: string;
    detectedLanguage: string;
    intent: string;
    urgency: string;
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
    if (!showRules) return;
    api
      .getAiModels()
      .then((res) => setAiDiscovery(res))
      .catch(() => {});
  }, [showRules, automation.aiBaseUrl]);

  const activeContact = contacts.find((c) => c.id === selectedContactId) || contacts[0] || null;

  const loadThread = React.useCallback(async (contactId: string) => {
    const res = await api.getConversation(contactId);
    setMessages(res.messages);
    setMemories(res.memories);
  }, []);

  React.useEffect(() => {
    if (activeContact) {
      loadThread(activeContact.id).catch(() => {});
    }
  }, [activeContact?.id, loadThread]);

  const handleToggleTakeover = async () => {
    if (!activeContact) return;
    await api.updateContact(activeContact.id, {
      manualTakeover: !activeContact.manualTakeover,
    });
    await onRefreshAll();
  };

  const handleSendManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !manualText.trim()) return;
    const updated = await api.sendManualReply(activeContact.id, manualText);
    setMessages(updated);
    setManualText('');
    await onRefreshAll();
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
    const contentToSend = editingMsgId === msg.id ? editDraftText : msg.content;
    const isEdited = editingMsgId === msg.id && editDraftText.trim() !== msg.content.trim();
    await api.approveMessage(msg.id, contentToSend, isEdited && saveCorrection, correctionScope);
    setEditingMsgId(null);
    if (activeContact) await loadThread(activeContact.id);
    await onRefreshAll();
  };

  const handleRejectDraft = async (msgId: string) => {
    await api.rejectMessage(msgId);
    if (activeContact) await loadThread(activeContact.id);
    await onRefreshAll();
  };

  const handleSaveAutomationRules = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await api.updateAutomation(autoForm);
    onAutomationChange(updated);
    setShowRules(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Automation Settings Drawer Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span>
            Engine Model: <strong className="font-mono text-slate-900">{automation.activeAiModel}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Default Delay: <strong className="font-mono tabular-nums text-slate-900">{automation.defaultDelaySeconds}s</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Honest AI Disclosure: <strong className="text-slate-900">{automation.honestAiDisclosure ? 'On' : 'Off'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Sensitive Topic Pause: <strong className="text-slate-900">{automation.sensitiveTopicPause ? 'On' : 'Off'}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowRules(!showRules)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span>{showRules ? 'Hide Automation Rules' : 'Configure Automation & Model'}</span>
        </button>
      </div>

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

      {/* Main Split Monitor */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Thread Selector */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-4 overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Conversations</h2>
          </div>
          <div className="divide-y divide-slate-200 max-h-[640px] overflow-y-auto">
            {contacts.map((c) => {
              const selected = activeContact?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectContact(c.id)}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    selected ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{c.displayName}</span>
                    <span className="text-xs text-slate-500">
                      {c.manualTakeover ? 'Manual' : 'AI Active'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {c.relationshipCategory} · {c.languageOverride}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Conversation & Pipeline Evaluator */}
        {activeContact && (
          <section className="rounded-xl border border-slate-200 bg-white lg:col-span-8 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {activeContact.displayName}
                </h2>
                <div className="text-xs text-slate-500">
                  {activeContact.relationshipCategory} · {memories.length} stored memories
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleTakeover}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeContact.manualTakeover
                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Hand className="h-3.5 w-3.5" />
                <span>
                  {activeContact.manualTakeover ? 'Release Manual Takeover' : 'Take Over Manually'}
                </span>
              </button>
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 space-y-3 p-5 max-h-[420px] overflow-y-auto bg-slate-50/50">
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
                      <span className="capitalize">Urgency: {lastEvaluation.urgency}</span>
                    </div>
                    <div className="text-slate-600">{lastEvaluation.reason}</div>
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
    </div>
  );
};
