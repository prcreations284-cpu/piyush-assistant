import React from 'react';
import { History, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../api/client';
import type {
  ContactAiInstruction,
  ContactRecord,
  ConversationSummaryRecord,
  MemoryItem,
  MessageRecord,
} from '../types';

interface ContactHistoryModalProps {
  contact: ContactRecord;
  assistantName: string;
  onClose: () => void;
}

type HistoryFilter = 'all' | 'contact' | 'ai' | 'owner' | 'pending_failed';

export const ContactHistoryModal: React.FC<ContactHistoryModalProps> = ({
  contact,
  assistantName,
  onClose,
}) => {
  const [messages, setMessages] = React.useState<MessageRecord[]>([]);
  const [instructions, setInstructions] = React.useState<ContactAiInstruction[]>([]);
  const [memories, setMemories] = React.useState<MemoryItem[]>([]);
  const [summary, setSummary] = React.useState<ConversationSummaryRecord | null>(null);
  const [filter, setFilter] = React.useState<HistoryFilter>('all');
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [loadingOlder, setLoadingOlder] = React.useState(false);
  const [syncNote, setSyncNote] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setLoading(true);
    api
      .getContactHistory(contact.id)
      .then((res) => {
        setMessages(res.messages);
        setInstructions(res.instructions);
        setMemories(res.memories);
        setSummary(res.summary ?? null);
        setError(null);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [contact.id]);

  const handleLoadOlder = async () => {
    setLoadingOlder(true);
    setSyncNote(null);
    setError(null);
    try {
      const res = await api.syncOlderMessages(contact.id, 50);
      setMessages(res.messages);
      setMemories(res.memories);
      setSummary(res.summary);
      setSyncNote(
        res.syncResult.floodWaitSeconds
          ? `Telegram FloodWait active (${res.syncResult.floodWaitSeconds}s).`
          : res.syncResult.syncedMessages > 0
            ? `Fetched ${res.syncResult.syncedMessages} older message(s) into permanent SQLite history.`
            : 'All available Telegram history for this chat is already stored.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const filtered = messages.filter((m) => {
    if (filter === 'contact' && m.sender !== 'contact') return false;
    if (filter === 'ai' && m.sender !== 'ai') return false;
    if (filter === 'owner' && m.sender !== 'owner') return false;
    if (
      filter === 'pending_failed' &&
      m.status !== 'pending_approval' &&
      m.processingStatus !== 'pending' &&
      m.processingStatus !== 'failed'
    ) {
      return false;
    }
    if (search.trim()) {
      return m.content.toLowerCase().includes(search.trim().toLowerCase());
    }
    return true;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-600 shrink-0" />
              <h2 id="history-modal-title" className="text-base font-semibold text-slate-900 truncate">
                Permanent Chat History — {contact.displayName}
              </h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>{messages.length} total messages stored</span>
              <span aria-hidden="true">·</span>
              <span>{instructions.filter((i) => i.active).length} active AI Guide rules</span>
              <span aria-hidden="true">·</span>
              <span>{memories.length} isolated memories</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={handleLoadOlder}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOlder ? 'animate-spin' : ''}`} />
              <span>{loadingOlder ? 'Loading...' : 'Load Older from Telegram'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Chat History"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'All'],
                ['contact', 'Incoming'],
                ['ai', 'AI Replies'],
                ['owner', 'Manual'],
                ['pending_failed', 'Pending / Failed'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              aria-label="Search conversation history"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search messages..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {summary && summary.summary && (
          <div className="border-b border-slate-200 bg-blue-50/40 px-5 py-3 text-xs text-slate-700 space-y-1">
            <div className="font-semibold text-slate-900">Rolling Conversation Summary</div>
            <p className="leading-relaxed">{summary.summary}</p>
            {summary.openCommitments.length > 0 && (
              <p className="text-slate-600">
                <strong>Open Commitments:</strong> {summary.openCommitments.join(' · ')}
              </p>
            )}
          </div>
        )}

        {syncNote && (
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-2 text-xs text-slate-700">
            {syncNote}
          </div>
        )}

        {error && (
          <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 p-5">
          {loading ? (
            <p className="py-10 text-center text-xs text-slate-500">Loading stored conversation history...</p>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No messages match the current filter for {contact.displayName}.
            </p>
          ) : (
            filtered.map((msg) => (
              <div key={msg.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {msg.sender === 'contact'
                        ? contact.displayName
                        : msg.sender === 'owner'
                          ? 'You (Manual)'
                          : assistantName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{msg.messageType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{msg.status.replace('_', ' ')}</span>
                    {msg.processingStatus !== 'none' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`capitalize font-medium ${
                            msg.processingStatus === 'failed'
                              ? 'text-red-700'
                              : msg.processingStatus === 'pending'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          Queue: {msg.processingStatus}
                        </span>
                      </>
                    )}
                    {msg.telegramMessageId !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          TG #{msg.telegramMessageId}
                        </span>
                      </>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {new Date(msg.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">{msg.content}</p>
                {msg.processingError && (
                  <p className="text-xs text-red-700">Delivery / AI Note: {msg.processingError}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
