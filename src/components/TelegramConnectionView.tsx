import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Phone,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { api } from '../api/client';
import type { TelegramAccountStatus } from '../types';

interface TelegramConnectionViewProps {
  status: TelegramAccountStatus;
  onStatusChange: (status: TelegramAccountStatus) => void;
}

const STEPS = [
  '1. API ID',
  '2. API Hash',
  '3. Phone',
  '4. OTP Code',
  '5. 2FA Password',
  '6. Connected',
];

export const TelegramConnectionView: React.FC<TelegramConnectionViewProps> = ({
  status,
  onStatusChange,
}) => {
  const [apiId, setApiId] = React.useState('');
  const [apiHash, setApiHash] = React.useState('');
  const [phoneNumber, setPhoneNumber] = React.useState('');
  const [code, setCode] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);

  const activeStepIndex = status.connected
    ? 5
    : status.authStep === 'awaiting_password'
      ? 4
      : status.authStep === 'awaiting_code'
        ? 3
        : phoneNumber
          ? 2
          : apiHash
            ? 1
            : 0;

  const handleStartAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const next = await api.startTelegramAuth(apiId, apiHash, phoneNumber);
      onStatusChange(next);
      setInfo('Telegram verification code sent to your Telegram app or SMS.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const next = await api.verifyTelegramCode(code);
      onStatusChange(next);
      setInfo(
        next.authStep === 'awaiting_password'
          ? 'Two-step verification enabled on your account. Enter your cloud password.'
          : 'Personal Telegram account connected via MTProto.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const next = await api.verifyTelegramPassword(password);
      onStatusChange(next);
      setInfo('Personal Telegram account connected and encrypted session saved.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleReconnect = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const next = await api.reconnectTelegram();
      onStatusChange(next);
      setInfo('Saved Telegram MTProto session reconnected.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async (revoke: boolean) => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const next = await api.disconnectTelegram(revoke);
      onStatusChange(next);
      setCode('');
      setPassword('');
      setInfo(
        revoke
          ? 'Telegram auth revoked. All stored conversations, summaries, AI Guide instructions, and memories remain permanently preserved in SQLite.'
          : 'Client disconnected safely. Encrypted Telegram session and all conversation memory remain saved.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 6-Step MTProto Progress Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {STEPS.map((label, idx) => {
            const done = idx < activeStepIndex || (idx === 5 && status.connected);
            const active = idx === activeStepIndex && !status.connected;
            return (
              <div
                key={label}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : active
                      ? 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
                      : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Personal Telegram MTProto Authentication
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Connect your personal Telegram account directly via MTProto client session encrypted with AES-256-GCM.
                </p>
              </div>
              <div className="shrink-0 text-right text-xs">
                <div
                  className={`font-semibold capitalize ${
                    status.connected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {status.connected ? 'Session Active' : status.authStep.replace('_', ' ')}
                </div>
                <div className="font-mono text-slate-400">MTProto Client</div>
              </div>
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </div>
            )}
            {info && (
              <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200">
                {info}
              </div>
            )}

            {status.connected ? (
              <div className="mt-6 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Connected Account</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                      {status.accountDisplayName || 'Personal Telegram'}
                    </div>
                    <div className="text-xs text-slate-500 font-mono dark:text-slate-400">
                      {status.accountUsername}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Verified Phone &amp; Vault</div>
                    <div className="mt-1 text-sm font-mono text-slate-900 dark:text-white">
                      {status.phoneMasked}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>AES-256-GCM Encrypted Session Stored</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDisconnect(false)}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Disconnect Client</span>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDisconnect(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>Disconnect &amp; Revoke Session</span>
                  </button>
                </div>
              </div>
            ) : status.authStep === 'awaiting_code' ? (
              <form onSubmit={handleVerifyCode} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="tg-otp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Telegram Verification Code (Step 4 of 6)
                  </label>
                  <input
                    id="tg-otp"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter the 5-digit code sent by Telegram"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={loading}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {loading ? 'Verifying Code...' : 'Verify Login Code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDisconnect(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : status.authStep === 'awaiting_password' ? (
              <form onSubmit={handleVerifyPassword} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="tg-2fa" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Telegram Two-Step Verification Password (Step 5 of 6)
                  </label>
                  <input
                    id="tg-2fa"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your Telegram cloud password"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? 'Completing Sign-In...' : 'Complete 2FA Verification'}
                </button>
              </form>
            ) : (
              <div className="mt-6 space-y-5">
                {status.sessionStoredEncrypted && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
                    <div>
                      <div className="font-semibold">
                        Encrypted MTProto Session Saved ({status.phoneMasked || 'Personal Account'})
                      </div>
                      <div className="mt-0.5 text-blue-800 dark:text-blue-300">
                        Click Reconnect to resume without re-entering an OTP, or wipe it below.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleReconnect}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{loading ? 'Reconnecting...' : 'Reconnect Saved Session'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDisconnect(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400"
                      >
                        <span>Revoke</span>
                      </button>
                    </div>
                  </div>
                )}

                <form onSubmit={handleStartAuth} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="tg-api-id" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Telegram App API ID (Step 1)
                      </label>
                      <input
                        id="tg-api-id"
                        type="text"
                        required
                        value={apiId}
                        onChange={(e) => setApiId(e.target.value)}
                        placeholder="e.g. 24198210"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="tg-api-hash" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Telegram App API Hash (Step 2)
                      </label>
                      <input
                        id="tg-api-hash"
                        type="password"
                        required
                        value={apiHash}
                        onChange={(e) => setApiHash(e.target.value)}
                        placeholder="32-character hex from my.telegram.org"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="tg-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Personal Telegram Phone Number (Step 3 — International Format)
                    </label>
                    <div className="relative mt-1.5">
                      <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        id="tg-phone"
                        type="tel"
                        required
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                      <span>Credentials &amp; sessions are AES-256-GCM encrypted on the server.</span>
                    </span>
                    <button
                      type="submit"
                      disabled={loading}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>{loading ? 'Sending Code...' : 'Request Telegram Login Code'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        </div>

        {/* Beginner Setup & MTProto Limitations */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              How to Get Your Telegram MTProto Credentials
            </h3>
            <ol className="space-y-2.5 text-xs leading-relaxed text-slate-600 list-decimal pl-4 dark:text-slate-400">
              <li>Visit <span className="font-mono text-slate-800 dark:text-slate-200">my.telegram.org</span> and sign in with your personal phone number.</li>
              <li>Open <span className="font-medium text-slate-800 dark:text-slate-200">API development tools</span> and create an application entry to receive your <span className="font-mono text-slate-800 dark:text-slate-200">api_id</span> and <span className="font-mono text-slate-800 dark:text-slate-200">api_hash</span>.</li>
              <li>Enter them on the left along with your phone number, then verify the OTP sent directly inside your Telegram app (and 2FA password if enabled).</li>
            </ol>
          </section>

          <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-6 space-y-3 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
              <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                Personal MTProto Technical Limitations &amp; Safety
              </h3>
            </div>
            <ul className="space-y-2 text-xs leading-relaxed text-amber-900 list-disc pl-4 dark:text-amber-200/90">
              <li>
                <strong>FloodWait &amp; Spam Limits:</strong> Telegram enforces strict rate limits on user accounts. Unsolicited bulk messaging or rapid automated replies can trigger <span className="font-mono">FLOOD_WAIT</span> delays or account restrictions.
              </li>
              <li>
                <strong>2FA &amp; Permanent Conversation Memory:</strong> Never share your <span className="font-mono">StringSession</span>. Disconnecting or switching accounts preserves all conversation history, AI Guide instructions, summaries, and memories permanently in SQLite scoped by Telegram Account ID.
              </li>
              <li>
                <strong>Always-On Hosting Required for 24/7 Replies:</strong> MTProto user connections stay open inside the backend server process. Free sleep tiers (like Render Free) pause processes after 15 minutes of HTTP inactivity; always-on hosting keeps workers online continuously.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
