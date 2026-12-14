import React from 'react';
import { api, isStaticPreviewMode, setUnauthorizedHandler } from './api/client';
import { ContactsMemoryView } from './components/ContactsMemoryView';
import { ConversationMonitorView } from './components/ConversationMonitorView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { PersonalityStudio } from './components/PersonalityStudio';
import { PortalLockModal, PortalSignInGate } from './components/PortalAuthModal';
import { ProductsPromotionsView } from './components/ProductsPromotionsView';
import { Sidebar } from './components/Sidebar';
import { TelegramConnectionView } from './components/TelegramConnectionView';
import { TopBar } from './components/TopBar';
import { TrainingCentre } from './components/TrainingCentre';
import { TrainYourAssistantView } from './components/TrainYourAssistantView';
import { VoiceAndLinksView } from './components/VoiceAndLinksView';
import type {
  DashboardPayload,
  NavSection,
  OperatingMode,
  PersonalityConfig,
  PortalAuthStatus,
} from './types';

export default function App() {
  const [section, setSection] = React.useState<NavSection>('overview');
  const [dashboard, setDashboard] = React.useState<DashboardPayload | null>(null);
  const [selectedContactId, setSelectedContactId] = React.useState<string>('');
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [authStatus, setAuthStatus] = React.useState<PortalAuthStatus | null>(null);
  const [showPortalLockModal, setShowPortalLockModal] = React.useState(false);

  const loadDashboard = React.useCallback(async () => {
    try {
      const data = await api.getDashboard();
      if (!data?.personality || !data?.automation || !data?.telegram || !data?.metrics) {
        throw new Error('Incomplete dashboard data.');
      }
      setDashboard(data);
      setSelectedContactId((prev) => prev || data.contacts?.[0]?.id || '');
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthStatus((prev) => ({
        authEnabled: true,
        authenticated: false,
        username: prev?.username || 'owner',
      }));
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    api
      .getAuthStatus()
      .then((status) => {
        if (cancelled) return;
        setAuthStatus(status);
        if (!status.authEnabled || status.authenticated) {
          loadDashboard();
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAuthStatus({ authEnabled: false, authenticated: true, username: null });
        loadDashboard();
      });
    return () => {
      cancelled = true;
    };
  }, [loadDashboard]);

  React.useEffect(() => {
    if (!authStatus || (authStatus.authEnabled && !authStatus.authenticated)) return;
    const timer = window.setInterval(() => {
      if (!isStaticPreviewMode()) {
        loadDashboard();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [authStatus, loadDashboard]);

  const handlePersonalitySync = React.useCallback((next: PersonalityConfig) => {
    setDashboard((prev) => (prev ? { ...prev, personality: next } : prev));
  }, []);

  const handleStopAutomation = async () => {
    await api.stopAutomation();
    await loadDashboard();
  };

  const handleResumeAutomation = async () => {
    await api.resumeAutomation('assisted');
    await loadDashboard();
  };

  const handleChangeMode = async (mode: OperatingMode) => {
    if (mode === 'manual') {
      await api.updateAutomation({ operatingMode: 'manual', emergencyStopped: false });
    } else {
      await api.updateAutomation({ operatingMode: mode, emergencyStopped: false });
    }
    await loadDashboard();
  };

  const handleSelectConversation = (contactId: string) => {
    setSelectedContactId(contactId);
    setSection('monitor');
  };

  const handleApprovePending = async (messageId: string, content: string) => {
    await api.approveMessage(messageId, content, false, 'contact');
    await loadDashboard();
  };

  const handleRejectPending = async (messageId: string) => {
    await api.rejectMessage(messageId);
    await loadDashboard();
  };

  const handleSyncAndProcess = async (retryFailed = false): Promise<string | null> => {
    try {
      const res = dashboard?.telegram.connected
        ? await api.syncTelegram(retryFailed)
        : { syncedDialogs: 0, syncedMessages: 0, ...(await api.processPending(retryFailed)) };
      await loadDashboard();
      const parts = [
        res.syncedDialogs > 0 ? `Synced ${res.syncedDialogs} Telegram chats (${res.syncedMessages} messages)` : null,
        `Sent ${res.processedReplies} replies`,
        res.queuedPendingApproval > 0 ? `Queued ${res.queuedPendingApproval} for approval` : null,
        res.failedReplies > 0 ? `${res.failedReplies} failed` : null,
        res.floodWaitSeconds ? `Telegram FloodWait active (${res.floodWaitSeconds}s remaining)` : null,
      ].filter(Boolean);
      return parts.join(' · ') || 'Queue checked — no unanswered messages pending.';
    } catch (err) {
      return `Sync note: ${(err as Error).message}`;
    }
  };

  const handleLogoutPortal = async () => {
    const next = await api.logoutPortal();
    setAuthStatus(next);
  };

  if (authStatus && authStatus.authEnabled && !authStatus.authenticated) {
    return (
      <PortalSignInGate
        assistantName={dashboard?.personality.personaName || 'Sakshi'}
        onSignedIn={(next) => {
          setAuthStatus(next);
          loadDashboard();
        }}
      />
    );
  }

  if (
    !authStatus ||
    !dashboard ||
    !dashboard.personality ||
    !dashboard.automation ||
    !dashboard.telegram ||
    !dashboard.metrics
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-5 text-sm text-slate-600 space-y-3">
          <div>
            {error ? `Failed to load Assistant Console: ${error}` : 'Loading Assistant Dashboard...'}
          </div>
          {error && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                loadDashboard();
              }}
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  const assistantName = dashboard.personality.personaName || 'Sakshi';

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={section}
        onSelectSection={setSection}
        assistantName={assistantName}
        automation={dashboard.automation}
        telegram={dashboard.telegram}
        pendingCount={dashboard.metrics.pendingApprovals}
        onStopAutomation={handleStopAutomation}
        onChangeMode={handleChangeMode}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <TopBar
          activeSection={section}
          assistantName={assistantName}
          telegram={dashboard.telegram}
          automation={dashboard.automation}
          authStatus={authStatus}
          onOpenMobileNav={() => setMobileOpen(true)}
          onResumeAutomation={handleResumeAutomation}
          onNavigateTelegram={() => setSection('telegram')}
          onOpenPortalLock={() => setShowPortalLockModal(true)}
          onLogoutPortal={handleLogoutPortal}
        />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-7xl space-y-6">
            {isStaticPreviewMode() && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                Static frontend preview detected (backend server not running at <span className="font-mono">/api</span>). Dashboard settings are persisted locally in your browser; live Telegram MTProto and server-side NVIDIA NIM require running the Node.js server (<span className="font-mono">npm start</span>).
              </div>
            )}
            {section === 'overview' && (
              <OverviewDashboard
                data={dashboard}
                onNavigate={setSection}
                onSelectConversation={handleSelectConversation}
                onApprovePending={handleApprovePending}
                onRejectPending={handleRejectPending}
                onSyncAndProcess={handleSyncAndProcess}
              />
            )}

            {section === 'train-assistant' && (
              <TrainYourAssistantView
                personality={dashboard.personality}
                onPersonalityChange={handlePersonalitySync}
                onOpenPersonalitySettings={() => setSection('personality')}
                onRefreshDashboard={loadDashboard}
              />
            )}

            {section === 'telegram' && (
              <TelegramConnectionView
                status={dashboard.telegram}
                onStatusChange={() => loadDashboard()}
              />
            )}

            {section === 'personality' && (
              <PersonalityStudio
                personality={dashboard.personality}
                onUpdated={(next) => {
                  handlePersonalitySync(next);
                  loadDashboard();
                }}
                onNavigateTraining={() => setSection('train-assistant')}
              />
            )}

            {section === 'training' && <TrainingCentre contacts={dashboard.contacts} />}

            {section === 'contacts' && (
              <ContactsMemoryView
                contacts={dashboard.contacts}
                onRefreshContacts={loadDashboard}
              />
            )}

            {section === 'media' && <VoiceAndLinksView />}

            {section === 'products' && <ProductsPromotionsView />}

            {section === 'monitor' && (
              <ConversationMonitorView
                contacts={dashboard.contacts}
                selectedContactId={selectedContactId}
                onSelectContact={setSelectedContactId}
                assistantName={assistantName}
                automation={dashboard.automation}
                pendingSummary={dashboard.pendingSummary}
                onAutomationChange={() => loadDashboard()}
                onRefreshAll={loadDashboard}
                onSyncAndProcess={handleSyncAndProcess}
              />
            )}
          </div>
        </main>
      </div>

      {showPortalLockModal && (
        <PortalLockModal
          authStatus={authStatus}
          onClose={() => setShowPortalLockModal(false)}
          onAuthChanged={(next) => {
            setAuthStatus(next);
            if (!next.authEnabled || next.authenticated) {
              loadDashboard();
            }
          }}
        />
      )}
    </div>
  );
}
