import React from 'react';
import { Bot, Check, Edit3, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import type { ContactAiGuideMessage, ContactAiInstruction, ContactRecord } from '../types';

interface ContactAiGuideModalProps {
  contact: ContactRecord;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

const QUICK_SUGGESTIONS = [
  'Talk to this person like a close friend.',
  'Be more caring and emotional.',
  'Use fewer emojis.',
  'Make the conversation more interesting.',
  'Be funny and playful.',
  "Don't reveal too much information.",
];

export const ContactAiGuideModal: React.FC<ContactAiGuideModalProps> = ({
  contact,
  onClose,
  onUpdated,
}) => {
  const [chatMessages, setChatMessages] = React.useState<ContactAiGuideMessage[]>([]);
  const [instructions, setInstructions] = React.useState<ContactAiInstruction[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [sending, setSending] = React.useState(false);
  const [chatInput, setChatInput] = React.useState('');
  const [manualRule, setManualRule] = React.useState('');
  const [manualCategory, setManualCategory] = React.useState<ContactAiInstruction['category']>('general');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingText, setEditingText] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const loadGuide = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getContactGuide(contact.id);
      setChatMessages(data.chatMessages);
      setInstructions(data.instructions);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [contact.id]);

  React.useEffect(() => {
    loadGuide();
  }, [loadGuide]);

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await api.sendContactGuideChat(contact.id, trimmed);
      setChatMessages(res.chatMessages);
      setInstructions(res.instructions);
      setChatInput('');
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleAddManualRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualRule.trim();
    if (!trimmed) return;
    setError(null);
    try {
      const res = await api.addContactGuideInstruction(contact.id, trimmed, manualCategory);
      setInstructions(res.instructions);
      setManualRule('');
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleRule = async (rule: ContactAiInstruction) => {
    setError(null);
    try {
      const res = await api.updateContactGuideInstruction(contact.id, rule.id, {
        active: !rule.active,
      });
      setInstructions(res.instructions);
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveEdit = async (ruleId: string) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    setError(null);
    try {
      const res = await api.updateContactGuideInstruction(contact.id, ruleId, {
        instruction: trimmed,
      });
      setInstructions(res.instructions);
      setEditingId(null);
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    setError(null);
    try {
      const res = await api.deleteContactGuideInstruction(contact.id, ruleId);
      setInstructions(res.instructions);
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleResetGuide = async () => {
    setError(null);
    try {
      const res = await api.resetContactGuide(contact.id, {
        clearInstructions: true,
        clearChat: true,
      });
      setChatMessages(res.chatMessages);
      setInstructions(res.instructions);
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-guide-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="ai-guide-modal-title" className="text-base font-semibold text-slate-900 truncate">
              AI Guide — {contact.displayName}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Instructions saved here apply strictly to {contact.displayName} ({contact.username || contact.telegramUserId}) and never affect other contacts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Guide"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* ChatGPT-style instruction chat */}
          <div className="flex flex-col border-b border-slate-200 lg:col-span-7 lg:border-b-0 lg:border-r min-h-[340px]">
            <div className="flex-1 overflow-y-auto bg-slate-50/60 p-4 space-y-3">
              {loading ? (
                <p className="py-8 text-center text-xs text-slate-500">Loading AI Guide...</p>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                        msg.role === 'user'
                          ? 'border-blue-200 bg-blue-50 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                        {msg.role === 'assistant' && <Bot className="h-3 w-3 text-blue-600" />}
                        <span>{msg.role === 'user' ? 'You' : `AI Guide (${contact.displayName})`}</span>
                      </div>
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setChatInput(suggestion)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSendChat} className="flex gap-2">
                <label htmlFor="contact-guide-chat-input" className="sr-only">
                  Instruction for {contact.displayName}
                </label>
                <input
                  id="contact-guide-chat-input"
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Tell AI how to talk to ${contact.displayName}...`}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !chatInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sending ? 'Saving...' : 'Send Guide'}</span>
                </button>
              </form>
            </div>
          </div>

          {/* Saved Per-User Instructions */}
          <div className="flex flex-col lg:col-span-5 min-h-[300px]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Saved Rules for {contact.displayName} ({instructions.filter((i) => i.active).length} active)
                </h3>
                <p className="text-[11px] text-slate-500">Saved permanently across restarts &amp; logouts</p>
              </div>
              {instructions.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetGuide}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:text-red-700 whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Clear All</span>
                </button>
              )}
            </div>

            <form onSubmit={handleAddManualRule} className="border-b border-slate-200 p-3 space-y-2 bg-slate-50/50">
              <div className="flex gap-2">
                <select
                  aria-label="Instruction category"
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as ContactAiInstruction['category'])}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="general">General</option>
                  <option value="tone">Tone</option>
                  <option value="boundary">Boundary</option>
                  <option value="topic">Topic</option>
                  <option value="sales">Sales</option>
                </select>
                <input
                  type="text"
                  value={manualRule}
                  onChange={(e) => setManualRule(e.target.value)}
                  placeholder="Add direct rule..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                />
                <button
                  type="submit"
                  disabled={!manualRule.trim()}
                  className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Add
                </button>
              </div>
            </form>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
              {instructions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No custom AI Guide rules saved for {contact.displayName} yet. Chat on the left or add a rule above.
                </div>
              ) : (
                instructions.map((rule) => (
                  <div key={rule.id} className="p-3.5 space-y-2">
                    {editingId === rule.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(rule.id)}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white"
                          >
                            <Check className="h-3 w-3" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span className="capitalize font-medium text-slate-700">{rule.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className={rule.active ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                              {rule.active ? 'Active' : 'Paused'}
                            </span>
                          </div>
                          <p
                            className={`mt-1 text-xs leading-relaxed ${
                              rule.active ? 'text-slate-900' : 'text-slate-400 line-through'
                            }`}
                          >
                            {rule.instruction}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleRule(rule)}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {rule.active ? 'Pause' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit rule ${rule.id}`}
                            onClick={() => {
                              setEditingId(rule.id);
                              setEditingText(rule.instruction);
                            }}
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete rule ${rule.id}`}
                            onClick={() => handleDeleteRule(rule.id)}
                            className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
