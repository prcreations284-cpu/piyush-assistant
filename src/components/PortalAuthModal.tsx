import React from 'react';
import { KeyRound, Lock, LogOut, ShieldCheck, X } from 'lucide-react';
import { api } from '../api/client';
import type { PortalAuthStatus } from '../types';

interface PortalSignInGateProps {
  assistantName?: string;
  onSignedIn: (status: PortalAuthStatus) => void;
}

export const PortalSignInGate: React.FC<PortalSignInGateProps> = ({
  assistantName = 'Sakshi',
  onSignedIn,
}) => {
  const [username, setUsername] = React.useState('owner');
  const [password, setPassword] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const next = await api.loginPortal(username, password);
      onSignedIn(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
            <Lock className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base font-semibold text-slate-900">
              {assistantName} Assistant Portal
            </h1>
            <p className="text-xs text-slate-500">
              Sign in to access Telegram conversations, AI Guides, and settings. All data remains preserved in SQLite.
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="portal-login-username" className="block text-xs font-medium text-slate-700">
              Portal Username
            </label>
            <input
              id="portal-login-username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="portal-login-password" className="block text-xs font-medium text-slate-700">
              Portal Password
            </label>
            <input
              id="portal-login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 py-2.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign In to Portal'}
          </button>
        </form>
      </div>
    </div>
  );
};

interface PortalLockModalProps {
  authStatus: PortalAuthStatus;
  onClose: () => void;
  onAuthChanged: (next: PortalAuthStatus) => void;
}

export const PortalLockModal: React.FC<PortalLockModalProps> = ({
  authStatus,
  onClose,
  onAuthChanged,
}) => {
  const [username, setUsername] = React.useState(authStatus.username || 'owner');
  const [password, setPassword] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const next = await api.setupPortalAuth(username, password);
      onAuthChanged(next);
      setPassword('');
      setNotice('Portal password saved. Logging out keeps all chat history, AI Guides, and Telegram sessions intact.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    setSaving(true);
    setError(null);
    try {
      const next = await api.logoutPortal();
      onAuthChanged(next);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="portal-lock-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-blue-600 shrink-0" />
            <div>
              <h2 id="portal-lock-title" className="text-sm font-semibold text-slate-900">
                Portal Access &amp; Security
              </h2>
              <p className="text-xs text-slate-500">
                {authStatus.authEnabled
                  ? `Protected as ${authStatus.username || 'owner'}`
                  : 'Set a portal password to protect your dashboard & conversations.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Portal Security"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          <form onSubmit={handleSaveCredentials} className="space-y-3">
            <div>
              <label htmlFor="setup-portal-username" className="block text-xs font-medium text-slate-700">
                Portal Username
              </label>
              <input
                id="setup-portal-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="setup-portal-password" className="block text-xs font-medium text-slate-700">
                {authStatus.authEnabled ? 'New Password (min 4 chars)' : 'Set Password (min 4 chars)'}
              </label>
              <input
                id="setup-portal-password"
                type="password"
                minLength={4}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter at least 4 characters..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{authStatus.authEnabled ? 'Update Portal Password' : 'Enable Portal Lock'}</span>
            </button>
          </form>

          {authStatus.authEnabled && (
            <div className="border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={saving}
                onClick={handleLogout}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Log Out (Preserve History &amp; Sessions)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
