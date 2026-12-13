import React from 'react';
import { api, isStaticPreviewMode } from './api/client';
import { ContactsMemoryView } from './components/ContactsMemoryView';
import { ConversationMonitorView } from './components/ConversationMonitorView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { PersonalityStudio } from './components/PersonalityStudio';
import { ProductsPromotionsView } from './components/ProductsPromotionsView';
import { Sidebar } from './components/Sidebar';
import { TelegramConnectionView } from './components/TelegramConnectionView';
import { TopBar } from './components/TopBar';
import { TrainingCentre } from './components/TrainingCentre';
import { VoiceAndLinksView } from './components/VoiceAndLinksView';
import type { DashboardPayload, NavSection, OperatingMode } from './types';

export default function App() {
  const [section, setSection] = React.useState<NavSection>('overview');
  const [dashboard, setDashboard] = React.useState<DashboardPayload | null>(null);
  const [selectedContactId, setSelectedContactId] = React.useState<string>('');
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadDashboard = React.useCallback(async () => {
    try {
      const data = await api.getDashboard();
      setDashboard(data);
      setSelectedContactId((prev) => prev || data.contacts[0]?.id || '');
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  React.useEffect(() => {
    loadDashboard();
    const timer = window.setInterval(() => {
      if (!isStaticPreviewMode()) {
        loadDashboard();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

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

  if (!dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-5 text-sm text-slate-600">
          {error ? `Failed to load Personal AI Console: ${error}` : 'Loading Personal AI Dashboard...'}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={section}
        onSelectSection={setSection}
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
          telegram={dashboard.telegram}
          automation={dashboard.automation}
          onOpenMobileNav={() => setMobileOpen(true)}
          onResumeAutomation={handleResumeAutomation}
          onNavigateTelegram={() => setSection('telegram')}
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
                onUpdated={() => loadDashboard()}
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
                automation={dashboard.automation}
                onAutomationChange={() => loadDashboard()}
                onRefreshAll={loadDashboard}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
