import React from 'react';
import {
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  PersonalityConfig,
  TrainingChatMessage,
  TrainingInstruction,
} from '../types';

interface TrainYourAssistantViewProps {
  personality: PersonalityConfig;
  onPersonalityChange: (next: PersonalityConfig) => void;
  onOpenPersonalitySettings: () => void;
  onRefreshDashboard: () => Promise<void>;
}

const STARTER_PROMPTS = [
  'Talk like a sweet Indian girl.',
  'Be more funny and playful.',
  "Don't entertain disrespectful people.",
  'Use natural Hinglish.',
  "Don't send long messages.",
];

const CATEGORY_LABELS: Record<TrainingInstruction['category'], string> = {
  personality: 'Personality',
  style: 'Talking Style',
  behaviour: 'Behaviour',
  boundary: 'Boundary',
  example: 'Example',
};

export const TrainYourAssistantView: React.FC<TrainYourAssistantViewProps> = ({
  personality,
  onPersonalityChange,
  onOpenPersonalitySettings,
  onRefreshDashboard,
}) => {
  const [chatMessages, setChatMessages] = React.useState<TrainingChatMessage[]>([]);
  const [instructions, setInstructions] = React.useState<TrainingInstruction[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [sending, setSending] = React.useState(false);
  const [chatInput, setChatInput] = React.useState('');
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // Assistant Name quick bar
  const [nameInput, setNameInput] = React.useState(personality.personaName);
  const [savingName, setSavingName] = React.useState(false);
  const [confirmResetPersonality, setConfirmResetPersonality] = React.useState(false);
  const [confirmResetTraining, setConfirmResetTraining] = React.useState(false);

  // Manual instruction quick add & inline editing
  const [newInstruction, setNewInstruction] = React.useState('');
  const [newCategory, setNewCategory] =
    React.useState<TrainingInstruction['category']>('behaviour');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editDraft, setEditDraft] = React.useState('');
  const [editCategory, setEditCategory] =
    React.useState<TrainingInstruction['category']>('behaviour');

  const chatEndRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    setNameInput(personality.personaName);
  }, [personality.personaName]);

  const loadTrainingState = React.useCallback(async () => {
    try {
      const res = await api.getTrainingAssistant();
      setChatMessages(res.chatMessages);
      setInstructions(res.instructions);
      onPersonalityChange(res.personality);
      setErrorMessage(null);
    } catch (err) {
      setErrorMessage((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onPersonalityChange]);

  React.useEffect(() => {
    loadTrainingState();
  }, [loadTrainingState]);

  React.useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [chatMessages.length]);

  const showNotice = (msg: string) => {
    setStatusMessage(msg);
    setErrorMessage(null);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) {
      setErrorMessage('Assistant Name cannot be empty.');
      return;
    }
    setSavingName(true);
    try {
      const updated = await api.updatePersonality({ personaName: clean });
      onPersonalityChange(updated);
      await onRefreshDashboard();
      showNotice(`Assistant Name updated to ${updated.personaName}.`);
    } catch (err) {
      setErrorMessage((err as Error).message);
    } finally {
      setSavingName(false);
    }
  };

  const handleRestoreDefaultName = async () => {
    setSavingName(true);
    try {
      const updated = await api.restoreDefaultName();
      onPersonalityChange(updated);
      setNameInput(updated.personaName);
      await onRefreshDashboard();
      showNotice(`Assistant Name restored to default (${updated.personaName}).`);
    } catch (err) {
      setErrorMessage((err as Error).message);
    } finally {
      setSavingName(false);
    }
  };

  const handleResetPersonality = async () => {
    setSavingName(true);
    try {
      const updated = await api.resetPersonality();
      onPersonalityChange(updated);
      setNameInput(updated.personaName);
      setConfirmResetPersonality(false);
      await onRefreshDashboard();
      showNotice(`Personality reset to ${updated.personaName} default.`);
    } catch (err) {
      setErrorMessage((err as Error).message);
    } finally {
      setSavingName(false);
    }
  };

  const handleSendChat = async (e?: React.FormEvent, overrideText?: string) => {
    e?.preventDefault();
    const text = (overrideText ?? chatInput).trim();
    if (!text || sending) return;
    setSending(true);
    setErrorMessage(null);
    if (!overrideText) setChatInput('');
    try {
      const res = await api.sendTrainingChat(text);
      setChatMessages(res.chatMessages);
      setInstructions(res.instructions);
      onPersonalityChange(res.personality);
      setNameInput(res.personality.personaName);
      await onRefreshDashboard();
    } catch (err) {
      setErrorMessage((err as Error).message);
      if (!overrideText) setChatInput(text);
    } finally {
      setSending(false);
    }
  };

  const handleAddInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newInstruction.trim();
    if (!clean) return;
    try {
      const updated = await api.addTrainingInstruction(clean, newCategory);
      setInstructions(updated);
      setNewInstruction('');
      await onRefreshDashboard();
      showNotice('Saved custom training instruction.');
    } catch (err) {
      setErrorMessage((err as Error).message);
    }
  };

  const handleToggleInstruction = async (item: TrainingInstruction) => {
    try {
      const updated = await api.updateTrainingInstruction(item.id, { active: !item.active });
      setInstructions(updated);
      await onRefreshDashboard();
    } catch (err) {
      setErrorMessage((err as Error).message);
    }
  };

  const startEditInstruction = (item: TrainingInstruction) => {
    setEditingId(item.id);
    setEditDraft(item.instruction);
    setEditCategory(item.category);
  };

  const handleSaveEditInstruction = async (id: string) => {
    const clean = editDraft.trim();
    if (!clean) return;
    try {
      const updated = await api.updateTrainingInstruction(id, {
        instruction: clean,
        category: editCategory,
      });
      setInstructions(updated);
      setEditingId(null);
      await onRefreshDashboard();
      showNotice('Training instruction updated.');
    } catch (err) {
      setErrorMessage((err as Error).message);
    }
  };

  const handleDeleteInstruction = async (id: string) => {
    try {
      const updated = await api.deleteTrainingInstruction(id);
      setInstructions(updated);
      if (editingId === id) setEditingId(null);
      await onRefreshDashboard();
    } catch (err) {
      setErrorMessage((err as Error).message);
    }
  };

  const handleResetTraining = async () => {
    try {
      const res = await api.resetTrainingAssistant({ clearInstructions: true, clearChat: true });
      setChatMessages(res.chatMessages);
      setInstructions(res.instructions);
      setConfirmResetTraining(false);
      await onRefreshDashboard();
      showNotice('Training chat and saved instructions cleared.');
    } catch (err) {
      setErrorMessage((err as Error).message);
    }
  };

  const activeCount = instructions.filter((i) => i.active).length;

  return (
    <div className="space-y-6">
      {/* Identity & Assistant Name Quick Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <form onSubmit={handleSaveName} className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 max-w-sm">
              <label
                htmlFor="assistant-name-quick"
                className="block text-xs font-medium text-slate-700"
              >
                Assistant Name (Change Assistant Name Anytime)
              </label>
              <input
                id="assistant-name-quick"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Sakshi"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingName}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Save Name</span>
              </button>

              <button
                type="button"
                disabled={savingName || personality.personaName === 'Sakshi'}
                onClick={handleRestoreDefaultName}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore Default (Sakshi)</span>
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2 pt-1 lg:pt-0">
            <button
              type="button"
              onClick={onOpenPersonalitySettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>Personality Settings</span>
            </button>

            {confirmResetPersonality ? (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs">
                <span className="font-medium text-red-800 whitespace-nowrap">Reset to Sakshi?</span>
                <button
                  type="button"
                  onClick={handleResetPersonality}
                  disabled={savingName}
                  className="rounded bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetPersonality(false)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetPersonality(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-red-700 hover:border-red-200 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Personality</span>
              </button>
            )}
          </div>
        </div>

        {(statusMessage || errorMessage) && (
          <div
            className={`mt-3 rounded-lg border px-3.5 py-2 text-xs ${
              errorMessage
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {errorMessage || statusMessage}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* ChatGPT-Style Conversational Trainer */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-blue-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Train {personality.personaName} Through Conversation
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Tell {personality.personaName} in plain Hindi, English, or Hinglish how to talk, behave, and handle people. This session is isolated from live Telegram chats.
              </p>
            </div>
          </div>

          {/* Starter prompts */}
          <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3">
            <div className="mb-2 text-xs font-medium text-slate-600">Try a training prompt:</div>
            <div className="flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSendChat(undefined, prompt)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:border-blue-300 hover:text-blue-700 transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Chat History */}
          <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/40 p-5 min-h-[240px] max-h-[340px]">
            {loading ? (
              <p className="py-12 text-center text-xs text-slate-500">
                Loading training conversation...
              </p>
            ) : chatMessages.length === 0 ? (
              <p className="py-12 text-center text-xs text-slate-500">
                Send a message below to start training {personality.personaName}.
              </p>
            ) : (
              chatMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl border px-4 py-3 text-sm ${
                        isUser
                          ? 'border-blue-200 bg-blue-50 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-900'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-700">
                          {isUser ? 'You (Trainer)' : personality.personaName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                      {!isUser && msg.extractedInstructionIds.length > 0 && (
                        <div className="mt-2 border-t border-slate-100 pt-1.5 text-xs text-emerald-700">
                          Saved {msg.extractedInstructionIds.length} permanent{' '}
                          {msg.extractedInstructionIds.length === 1 ? 'instruction' : 'instructions'} to{' '}
                          {personality.personaName}&apos;s active training rules.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Bottom Chat Composer */}
          <form
            onSubmit={(e) => handleSendChat(e)}
            className="border-t border-slate-200 bg-white p-4"
          >
            <div className="flex gap-2">
              <label htmlFor="train-chat-input" className="sr-only">
                Type training instruction in natural language
              </label>
              <input
                id="train-chat-input"
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                disabled={sending}
                placeholder={`Tell ${personality.personaName} how to behave or reply (e.g. "Thoda playful aur caring raho")...`}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={sending || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sending ? 'Training...' : 'Send'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Saved Training Instructions (Priority 1) */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Saved Training Instructions
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Priority 1 rules · <span className="font-mono tabular-nums">{activeCount}</span> active of{' '}
                <span className="font-mono tabular-nums">{instructions.length}</span> total
              </p>
            </div>

            {instructions.length > 0 || chatMessages.length > 1 ? (
              confirmResetTraining ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={handleResetTraining}
                    className="rounded bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetTraining(false)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetTraining(true)}
                  className="text-xs font-medium text-slate-500 hover:text-red-700 whitespace-nowrap shrink-0"
                >
                  Clear All
                </button>
              )
            ) : null}
          </div>

          {/* Add Manual Instruction */}
          <form onSubmit={handleAddInstruction} className="border-b border-slate-200 p-4 space-y-2.5 bg-slate-50/60">
            <div className="flex gap-2">
              <label htmlFor="manual-training-rule" className="sr-only">
                Add custom training instruction
              </label>
              <input
                id="manual-training-rule"
                type="text"
                value={newInstruction}
                onChange={(e) => setNewInstruction(e.target.value)}
                placeholder="Add a direct rule (e.g. Never agree blindly)..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <select
                aria-label="Instruction category"
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as TrainingInstruction['category'])
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="personality">Personality</option>
                <option value="style">Talking Style</option>
                <option value="behaviour">Behaviour</option>
                <option value="boundary">Boundary</option>
                <option value="example">Example</option>
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!newInstruction.trim()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Instruction</span>
              </button>
            </div>
          </form>

          {/* Saved Instructions List */}
          <div className="flex-1 divide-y divide-slate-200 overflow-y-auto max-h-[430px]">
            {instructions.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No custom overrides saved yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {personality.personaName} is using her default natural WhatsApp Hinglish persona. Send a message on the left to add Priority 1 training rules.
                </p>
              </div>
            ) : (
              instructions.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <div key={item.id} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-500">
                        <span className="font-medium text-slate-700">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => handleToggleInstruction(item)}
                          className={`font-medium ${
                            item.active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {item.active ? 'Active' : 'Paused'}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => startEditInstruction(item)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-700 whitespace-nowrap"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit Training</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteInstruction(item.id)}
                          aria-label="Delete training instruction"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <select
                            value={editCategory}
                            onChange={(e) =>
                              setEditCategory(e.target.value as TrainingInstruction['category'])
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                          >
                            <option value="personality">Personality</option>
                            <option value="style">Talking Style</option>
                            <option value="behaviour">Behaviour</option>
                            <option value="boundary">Boundary</option>
                            <option value="example">Example</option>
                          </select>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveEditInstruction(item.id)}
                              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
                            >
                              Save Changes
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p
                        className={`text-xs leading-relaxed ${
                          item.active ? 'text-slate-800' : 'text-slate-400 line-through'
                        }`}
                      >
                        {item.instruction}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
