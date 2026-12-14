import React from 'react';
import { Lock, LogOut, Menu, Play, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import type { AutomationConfig, NavSection, PortalAuthStatus, TelegramAccountStatus } from '../types';

interface TopBarProps {
  activeSection: NavSection;
  assistantName: string;
  telegram: TelegramAccountStatus;
  automation: AutomationConfig;
  authStatus: PortalAuthStatus;
  onOpenMobileNav: () => void;
  onResumeAutomation: () => void;
  onNavigateTelegram: () => void;
  onOpenPortalLock: () => void;
  onLogoutPortal: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Main Dashboard',
  'train-assistant': 'Train Your Assistant',
  telegram: 'Telegram MTProto Integration',
  monitor: 'Conversation Monitor & Decision Engine',
  personality: 'Personality Settings',
  training: 'Personality Training Centre',
  contacts: 'Contacts & Isolated Memory',
  media: 'Voice & Smart Link Libraries',
  products: 'Products & Weekly Promotion Engine',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  assistantName,
  telegram,
  automation,
  authStatus,
  onOpenMobileNav,
  onResumeAutomation,
  onNavigateTelegram,
  onOpenPortalLock,
  onLogoutPortal,
}) => {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-6 border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-slate-400 whitespace-nowrap">{assistantName}</span>
          <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
          <h1 className="truncate font-display text-base font-semibold text-slate-900">
            {SECTION_TITLES[activeSection]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap">
          {telegram.connected ? (
            <>
              <Wifi className="h-3.5 w-3.5 text-emerald-600" />
              <span className="font-medium text-emerald-700">MTProto Connected</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-slate-600">MTProto Disconnected</span>
            </>
          )}
          <span className="text-slate-300" aria-hidden="true">·</span>
          <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
          <span className="capitalize">
            {automation.emergencyStopped ? 'Emergency Stop' : `${automation.operatingMode} Mode`}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenPortalLock}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Lock className="h-3.5 w-3.5" />
          <span>{authStatus.authEnabled ? 'Portal Lock' : 'Set Password'}</span>
        </button>

        {authStatus.authEnabled && (
          <button
            type="button"
            onClick={onLogoutPortal}
            aria-label="Log out of portal"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Log Out</span>
          </button>
        )}

        {automation.emergencyStopped ? (
          <button
            type="button"
            onClick={onResumeAutomation}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Resume Assisted Mode</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onNavigateTelegram}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <span>{telegram.connected ? 'Manage Account' : 'Connect Telegram'}</span>
          </button>
        )}
      </div>
    </header>
  );
};
