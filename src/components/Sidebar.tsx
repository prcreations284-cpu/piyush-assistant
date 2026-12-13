import React from 'react';
import {
  Activity,
  BookOpen,
  LayoutDashboard,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  OctagonAlert,
  Radio,
  ShoppingBag,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import type { AutomationConfig, NavSection, OperatingMode, TelegramAccountStatus } from '../types';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  assistantName: string;
  automation: AutomationConfig;
  telegram: TelegramAccountStatus;
  pendingCount: number;
  onStopAutomation: () => void;
  onChangeMode: (mode: OperatingMode) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Main Dashboard', icon: LayoutDashboard },
  { id: 'train-assistant', label: 'Train Your Assistant', icon: MessageSquarePlus },
  { id: 'personality', label: 'Personality Settings', icon: Sliders },
  { id: 'telegram', label: 'Telegram MTProto', icon: Radio },
  { id: 'monitor', label: 'Conversation Monitor', icon: MessageSquare },
  { id: 'training', label: 'Training Centre', icon: BookOpen },
  { id: 'contacts', label: 'Contacts & Memory', icon: Users },
  { id: 'media', label: 'Voice & Link Library', icon: Mic },
  { id: 'products', label: 'Products & Promotions', icon: ShoppingBag },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  assistantName,
  automation,
  telegram,
  pendingCount,
  onStopAutomation,
  onChangeMode,
  mobileOpen,
  onCloseMobile,
}) => {
  const [avatarError, setAvatarError] = React.useState(false);
  const initials = (assistantName || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'S';

  const content = (
    <aside className="flex h-full w-[272px] flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          {!avatarError ? (
            <img
              src="/src/assets/images/avatar_admin_user_1797060147993.jpg"
              alt="Account owner avatar"
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="h-9 w-9 shrink-0 rounded-lg object-cover border border-slate-200"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-semibold text-slate-900">
              {assistantName}
            </div>
            <div className="truncate text-xs text-slate-500">
              {telegram.connected ? telegram.accountDisplayName || 'MTProto Active' : 'MTProto Ready'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-slate-200 px-4 py-3">
        <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600">
          <span>Operating Mode</span>
          <span className="font-mono capitalize text-slate-500">
            {automation.emergencyStopped ? 'Stopped' : automation.operatingMode}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
          {(['manual', 'assisted', 'autonomous'] as OperatingMode[]).map((mode) => {
            const active = automation.operatingMode === mode && !automation.emergencyStopped;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeMode(mode)}
                className={`rounded-md px-1.5 py-1.5 text-[11px] font-medium capitalize transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>
      </div>

      <nav aria-label="Primary dashboard sections" className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </span>
              {item.id === 'monitor' && pendingCount > 0 && (
                <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                  {pendingCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4 space-y-3">
        <button
          type="button"
          onClick={onStopAutomation}
          disabled={automation.emergencyStopped}
          className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            automation.emergencyStopped
              ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
              : 'bg-red-600 text-white hover:bg-red-700'
          }`}
        >
          <OctagonAlert className="h-4 w-4 shrink-0" />
          <span>{automation.emergencyStopped ? 'Automation Stopped' : 'Stop Automation'}</span>
        </button>

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-slate-400" />
            <span>Model</span>
          </span>
          <span className="font-mono text-slate-700 truncate max-w-[130px]">
            {automation.activeAiModel}
          </span>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block lg:shrink-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={onCloseMobile} aria-hidden="true" />
          <div className="relative z-50 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
