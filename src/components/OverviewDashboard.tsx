import React from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Database,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { DashboardPayload, DatabaseStorageInfo, NavSection } from '../types';

interface OverviewDashboardProps {
  data: DashboardPayload;
  onNavigate: (section: NavSection) => void;
  onSelectConversation: (contactId: string) => void;
  onApprovePending: (messageId: string, content: string) => Promise<void>;
  onRejectPending: (messageId: string) => Promise<void>;
  onSyncAndProcess: (retryFailed?: boolean) => Promise<string | null>;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  data,
  onNavigate,
  onSelectConversation,
  onApprovePending,
  onRejectPending,
  onSyncAndProcess,
}) => {
  const {
    telegram,
    automation,
    personality,
    metrics,
    pendingQueue,
    pendingSummary,
    activityLogs,
    contacts,
    trainingInstructionsCount = 0,
  } = data;
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [syncNotice, setSyncNotice] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [storageInfo, setStorageInfo] = React.useState<DatabaseStorageInfo | null>(null);
  const [backingUp, setBackingUp] = React.useState(false);
  const [backupNotice, setBackupNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    api
      .getDatabaseStorageInfo()
      .then(setStorageInfo)
      .catch(() => {});
  }, [metrics.messagesReceived, metrics.messagesSent]);

  const handleBackupNow = async () => {
    setBackingUp(true);
    setBackupNotice(null);
    setActionError(null);
    try {
      const res = await api.createDatabaseBackup();
      setStorageInfo(res.storage);
      setBackupNotice(`Snapshot saved: ${res.backup.filename}`);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBackingUp(false);
    }
  };

  const summary = pendingSummary || {
    pendingMessages: metrics.pendingApprovals,
    conversationsNeedingReplies: new Set(pendingQueue.map((p) => p.contact_id)).size,
    successfullyReplied: metrics.messagesSent,
    failedMessages: 0,
  };

  const handleApprove = async (id: string, content: string) => {
    setBusyId(id);
    setActionError(null);
    try {
      await onApprovePending(id, content);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (id: string) => {
    setBusyId(id);
    setActionError(null);
    try {
      await onRejectPending(id);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncClick = async (retryFailed = false) => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const msg = await onSyncAndProcess(retryFailed);
      setSyncNotice(msg);
    } catch (err) {
      setSyncNotice(`Sync note: ${(err as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-medium text-red-700 underline hover:text-red-900 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {automation.emergencyStopped && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-5 py-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <h2 className="text-sm font-semibold text-red-900">
                Automation Halted — Manual Mode Active
              </h2>
              <p className="text-xs text-red-700">
                All automated Telegram replies are paused. You retain full manual control until you resume Assisted or Autonomous mode.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('monitor')}
            className="rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0"
          >
            Open Conversation Monitor
          </button>
        </div>
      )}

      {/* Active Assistant & Quick Training Strip */}
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {personality.personaName}
            </h2>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-xs text-slate-600 capitalize">
              {personality.gender} · {personality.language}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-xs text-slate-600 tabular-nums">
              {trainingInstructionsCount} custom training {trainingInstructionsCount === 1 ? 'rule' : 'rules'} active
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 truncate">
            {personality.conversationalBehaviour}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('train-assistant')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <span>Train Your Assistant</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('personality')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <span>Personality Settings</span>
          </button>
        </div>
      </section>

      {/* Primary KPI Grid */}
      <section aria-label="Key communication metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Telegram MTProto</div>
          <div className="mt-2 flex items-center gap-2">
            {telegram.connected ? (
              <Wifi className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <WifiOff className="h-4 w-4 text-slate-400 shrink-0" />
            )}
            <span className="text-base font-semibold text-slate-900">
              {telegram.connected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate">
            {telegram.connected ? telegram.phoneMasked : 'Personal User Client'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">AI Availability</div>
          <div className="mt-2 text-base font-semibold capitalize text-slate-900">
            {automation.emergencyStopped ? 'Stopped' : `${automation.operatingMode} Mode`}
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate">
            {personality.personaName} · <span className="capitalize">{personality.gender}</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Total Conversations</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.totalConversations}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.activeContacts} active contacts
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Messages Received</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.messagesReceived}
          </div>
          <div className="mt-1 text-xs text-slate-500">Private MTProto threads</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Messages Sent</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.messagesSent}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.pendingApprovals} pending approvals
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Weekly Promotions</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.weeklyPromotionsSent}
          </div>
          <div className="mt-1 text-xs text-slate-500">Opt-in &amp; topic matched</div>
        </div>
      </section>

      {/* Pending Message Processing & Sync Counter */}
      <section aria-label="Pending message processing queue" className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Pending Message Queue &amp; Telegram Sync
            </h2>
            <p className="text-xs text-slate-500">
              Automatically fetches unanswered Telegram messages and processes replies sequentially without duplicates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleSyncClick(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing & Processing...' : 'Sync & Process Pending'}</span>
            </button>
            {summary.failedMessages > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleSyncClick(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
              >
                <span>Retry Failed ({summary.failedMessages})</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-t border-slate-100 pt-4">
          <div>
            <div className="text-xs text-slate-500">Pending Messages</div>
            <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {summary.pendingMessages}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Conversations Needing Replies</div>
            <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {summary.conversationsNeedingReplies}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Successfully Replied</div>
            <div className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
              {summary.successfullyReplied}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Failed Messages</div>
            <div className={`mt-1 font-mono text-xl font-semibold tabular-nums ${summary.failedMessages > 0 ? 'text-red-700' : 'text-slate-900'}`}>
              {summary.failedMessages}
            </div>
          </div>
        </div>

        {syncNotice && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
            {syncNotice}
          </div>
        )}
      </section>

      {/* Persistent SQLite Memory & Backups */}
      {storageInfo && (
        <section aria-label="Persistent SQLite storage and backups" className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 min-w-0">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  Permanent Conversation Memory &amp; SQLite Backups
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  Stored permanently in <span className="font-mono text-slate-700">{storageInfo.dbPath}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={backingUp}
              onClick={handleBackupNow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{backingUp ? 'Backing up...' : 'Backup Database Now'}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
            <span>Contacts: <strong className="font-mono text-slate-900">{storageInfo.totalContacts}</strong></span>
            <span>Messages: <strong className="font-mono text-slate-900">{storageInfo.totalMessages}</strong></span>
            <span>Long-Term Memories: <strong className="font-mono text-slate-900">{storageInfo.totalMemories}</strong></span>
            <span>Summaries: <strong className="font-mono text-slate-900">{storageInfo.totalSummaries}</strong></span>
            <span>Backups Retained: <strong className="font-mono text-slate-900">{storageInfo.backups.length}</strong></span>
            {storageInfo.backups[0] && (
              <span>
                Latest Snapshot:{' '}
                <strong className="font-mono text-slate-900">
                  {new Date(storageInfo.backups[0].createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </strong>
              </span>
            )}
          </div>
          {backupNotice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
              {backupNotice}
            </div>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Pending Approvals & Recent Conversations */}
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Pending Assisted Approvals</h2>
                <p className="text-xs text-slate-500">
                  Review, edit, or approve AI drafts before delivery through your Telegram account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('monitor')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                <span>Open Monitor</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {pendingQueue.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <UserCheck className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">No pending reply drafts</p>
                <p className="mt-1 text-xs text-slate-500">
                  New drafts generated in Assisted Mode will appear here for your approval.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {pendingQueue.map((item) => (
                  <div key={item.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">{item.contact_name}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.relationship_category}</span>
                        {item.detected_language && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{item.detected_language}</span>
                          </>
                        )}
                      </div>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-800">{item.content}</p>
                    {item.decision_reason && (
                      <p className="text-xs text-slate-500">{item.decision_reason}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleApprove(item.id, item.content)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Approve &amp; Send ({item.contact_name})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectConversation(item.contact_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <span>Edit in Monitor</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleReject(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:border-red-200"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">Recent Authorised Conversations</h2>
              <button
                type="button"
                onClick={() => onNavigate('contacts')}
                className="text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                Manage Contacts
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {contacts.slice(0, 5).map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => onSelectConversation(contact.id)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {contact.displayName}
                      </span>
                      <span className="text-xs text-slate-400 font-mono truncate">{contact.username}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{contact.relationshipCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span>{contact.manualTakeover || !contact.automationAllowed ? 'AI Paused' : 'AI Active'}</span>
                      {contact.salesModeEnabled && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium">Sales ON</span>
                        </>
                      )}
                      {contact.flirtyModeEnabled && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-rose-700 font-medium tabular-nums">
                            Flirty {contact.flirtIntensity}%
                          </span>
                        </>
                      )}
                      {contact.unreadCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-blue-700 tabular-nums">
                            Unread: {contact.unreadCount}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs text-slate-400 font-mono tabular-nums">
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>
                      {new Date(contact.lastMessageAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* AI Activity Logs */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">AI Activity Logs</h2>
              <p className="text-xs text-slate-500">Auditable record of MTProto, decision, and security events.</p>
            </div>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>
          <div className="divide-y divide-slate-200 max-h-[540px] overflow-y-auto">
            {activityLogs.map((log) => (
              <div key={log.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-medium capitalize ${
                      log.level === 'alert'
                        ? 'text-red-700'
                        : log.level === 'warning'
                          ? 'text-amber-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {log.category.replace('_', ' ')} · {log.level}
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {new Date(log.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">{log.message}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
