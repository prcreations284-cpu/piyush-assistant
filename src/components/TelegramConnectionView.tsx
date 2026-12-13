import React from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Lock, LogOut, Phone, RefreshCw, Shield } from 'lucide-react';
import { api } from '../api/client';
import type { TelegramAccountStatus } from '../types';

interface TelegramConnectionViewProps {
  status: TelegramAccountStatus;
  onStatusChange: (status: TelegramAccountStatus) => void;
}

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
          ? 'Account disconnected and encrypted MTProto session wiped from storage.'
          : 'Client disconnected.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-7">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-slate-900">
                Personal Account Connection (Official MTProto)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Connects directly to your existing Telegram account as an external user client using GramJS MTProto. Never uses BotFather or Bot API tokens.
              </p>
            </div>
            <div className="shrink-0 text-right text-xs">
              <div className={`font-semibold capitalize ${status.connected ? 'text-emerald-700' : 'text-slate-700'}`}>
                {status.connected ? 'Session Active' : status.authStep.replace('_', ' ')}
              </div>
              <div className="font-mono text-slate-400">MTProto Client</div>
            </div>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}
          {info && (
            <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800">
              {info}
            </div>
          )}

          {status.connected ? (
            <div className="mt-6 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div>
                  <div className="text-xs text-slate-500">Connected Account</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {status.accountDisplayName || 'Personal Telegram'}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">{status.accountUsername}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Verified Phone &amp; Vault</div>
                  <div className="mt-1 text-sm font-mono text-slate-900">{status.phoneMasked}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-emerald-700">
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
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
                <label htmlFor="tg-otp" className="block text-xs font-medium text-slate-700">
                  Telegram Verification Code
                </label>
                <input
                  id="tg-otp"
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter the 5-digit code sent by Telegram"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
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
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : status.authStep === 'awaiting_password' ? (
            <form onSubmit={handleVerifyPassword} className="mt-6 space-y-4">
              <div>
                <label htmlFor="tg-2fa" className="block text-xs font-medium text-slate-700">
                  Telegram Two-Step Verification Password (2FA)
                </label>
                <input
                  id="tg-2fa"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your Telegram cloud password"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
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
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
                  <div>
                    <div className="font-semibold">Encrypted MTProto Session Saved ({status.phoneMasked || 'Personal Account'})</div>
                    <div className="mt-0.5 text-blue-800">
                      Your session is stored securely. Click Reconnect to resume without re-entering an OTP, or wipe it below.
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <span>Revoke</span>
                    </button>
                  </div>
                </div>
              )}
              <form onSubmit={handleStartAuth} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tg-api-id" className="block text-xs font-medium text-slate-700">
                    Telegram App API ID
                  </label>
                  <input
                    id="tg-api-id"
                    type="text"
                    required
                    value={apiId}
                    onChange={(e) => setApiId(e.target.value)}
                    placeholder="e.g. 24198210"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="tg-api-hash" className="block text-xs font-medium text-slate-700">
                    Telegram App API Hash
                  </label>
                  <input
                    id="tg-api-hash"
                    type="password"
                    required
                    value={apiHash}
                    onChange={(e) => setApiHash(e.target.value)}
                    placeholder="32-character hex from my.telegram.org"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="tg-phone" className="block text-xs font-medium text-slate-700">
                  Personal Telegram Phone Number (International Format)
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
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="flex items-center gap-1.5 text-xs text-slate-500">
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
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            How to Get Your Telegram MTProto Credentials
          </h3>
          <ol className="space-y-2.5 text-xs leading-relaxed text-slate-600 list-decimal pl-4">
            <li>Visit <span className="font-mono text-slate-800">my.telegram.org</span> and sign in with your personal phone number.</li>
            <li>Open <span className="font-medium text-slate-800">API development tools</span> and create an application entry to receive your <span className="font-mono text-slate-800">api_id</span> and <span className="font-mono text-slate-800">api_hash</span>.</li>
            <li>Enter them on the left along with your phone number, then verify the OTP sent directly inside your Telegram app.</li>
          </ol>
        </section>

        <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-6 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
            <h3 className="text-sm font-semibold text-amber-950">
              Personal MTProto Technical Limitations &amp; Safety
            </h3>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-amber-900 list-disc pl-4">
            <li>
              <strong>FloodWait &amp; Spam Limits:</strong> Telegram enforces strict rate limits on user accounts. Unsolicited bulk messaging or rapid automated replies can trigger <span className="font-mono">FLOOD_WAIT</span> delays or account restrictions.
            </li>
            <li>
              <strong>2FA &amp; Session Security:</strong> Never share your <span className="font-mono">StringSession</span>. A valid user session grants full personal account access, which is why this app encrypts it at rest and provides instant session revocation.
            </li>
            <li>
              <strong>Always-On Listener:</strong> Unlike webhook-based bots, an MTProto user client must stay connected in the external backend server process to receive real-time private messages.
            </li>
            <li>
              <strong>Voice Note Format:</strong> Telegram renders playable voice bubbles best with <span className="font-mono">.ogg</span> (Opus) audio files; standard MP3/WAV uploads attach as audio files unless transcoded.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
