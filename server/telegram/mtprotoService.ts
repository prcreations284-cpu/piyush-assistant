import { Api, TelegramClient } from 'telegram';
import { NewMessage, type NewMessageEvent } from 'telegram/events/index.js';
import { StringSession } from 'telegram/sessions/index.js';
import { db, decryptSecret, encryptSecret, logActivity } from '../db.ts';
import type { TelegramAccountStatus } from '../types.ts';

type IncomingMessageHandler = (payload: {
  telegramUserId: string;
  senderName: string;
  senderUsername: string;
  text: string;
  telegramMessageId: number;
}) => Promise<void>;

const WATCHDOG_INTERVAL_MS = 15_000;
const KEEPALIVE_INTERVAL_MS = 45_000;

class MtprotoService {
  private client: TelegramClient | null = null;
  private authStep: TelegramAccountStatus['authStep'] = 'disconnected';
  private pendingApiId: number | null = null;
  private pendingApiHash: string | null = null;
  private pendingPhone: string | null = null;
  private pendingPhoneCodeHash: string | null = null;
  private lastError: string | null = null;
  private onIncomingHandler: IncomingMessageHandler | null = null;
  private manualDisconnect = false;
  private reconnectInFlight: Promise<boolean> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private lastKeepaliveAt = 0;

  public registerIncomingHandler(handler: IncomingMessageHandler): void {
    this.onIncomingHandler = handler;
  }

  private maskPhone(phone: string | null): string | null {
    if (!phone) return null;
    if (phone.length <= 6) return '***';
    return `${phone.slice(0, 4)}****${phone.slice(-3)}`;
  }

  private readStoredSession(): {
    sessionStr: string;
    apiId: number;
    apiHash: string;
    manualDisconnected: boolean;
  } | null {
    const row = db.prepare('SELECT * FROM telegram_session WHERE id = 1').get() as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const encSession = String(row.session_string_enc || '');
    const encApiId = String(row.api_id_enc || '');
    const encApiHash = String(row.api_hash_enc || '');
    if (!encSession || !encApiId || !encApiHash) return null;

    const sessionStr = decryptSecret(encSession);
    const apiId = Number(decryptSecret(encApiId));
    const apiHash = decryptSecret(encApiHash);
    if (!sessionStr || !apiId || !apiHash) return null;

    return {
      sessionStr,
      apiId,
      apiHash,
      manualDisconnected: Boolean(row.manual_disconnected),
    };
  }

  private buildPersistentClient(sessionStr: string, apiId: number, apiHash: string): TelegramClient {
    return new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
      connectionRetries: Infinity,
      reconnectRetries: Infinity,
      autoReconnect: true,
      retryDelay: 2500,
      requestRetries: 5,
    });
  }

  private isSessionRevokedError(err: unknown): boolean {
    const msg = String((err as Error)?.message || err || '');
    return (
      msg.includes('AUTH_KEY_UNREGISTERED') ||
      msg.includes('SESSION_REVOKED') ||
      msg.includes('USER_DEACTIVATED') ||
      msg.includes('AUTH_KEY_DUPLICATED')
    );
  }

  private startWatchdog(): void {
    if (this.watchdogTimer) return;
    this.watchdogTimer = setInterval(() => {
      this.maintainConnection().catch(() => {});
    }, WATCHDOG_INTERVAL_MS);
    if (typeof this.watchdogTimer.unref === 'function') {
      this.watchdogTimer.unref();
    }
  }

  private stopWatchdog(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private async maintainConnection(): Promise<void> {
    if (this.manualDisconnect) return;
    if (this.authStep === 'awaiting_code' || this.authStep === 'awaiting_password') return;

    const stored = this.readStoredSession();
    if (!stored) return;

    if (!this.client || !this.client.connected || this.authStep !== 'connected') {
      await this.ensureConnected();
      return;
    }

    const now = Date.now();
    if (now - this.lastKeepaliveAt >= KEEPALIVE_INTERVAL_MS) {
      this.lastKeepaliveAt = now;
      try {
        await this.client.invoke(new Api.updates.GetState());
        this.lastError = null;
      } catch (err) {
        if (this.isSessionRevokedError(err)) {
          this.lastError = 'Telegram revoked this session from your device. Please reconnect.';
          await this.disconnect(true);
          return;
        }
        // Trigger immediate reconnect on failed keepalive without dropping session
        await this.ensureConnected();
      }
    }
  }

  public async ensureConnected(): Promise<boolean> {
    if (this.manualDisconnect) return false;
    if (this.authStep === 'awaiting_code' || this.authStep === 'awaiting_password') return false;
    if (this.client?.connected && this.authStep === 'connected') return true;
    if (this.reconnectInFlight) return this.reconnectInFlight;

    this.reconnectInFlight = (async () => {
      try {
        const stored = this.readStoredSession();
        if (!stored) return false;

        if (this.client) {
          try {
            if (!this.client.connected) {
              await this.client.connect();
            }
            if (this.client.connected && (await this.client.isUserAuthorized())) {
              this.authStep = 'connected';
              this.lastError = null;
              this.lastKeepaliveAt = Date.now();
              return true;
            }
          } catch (err) {
            if (this.isSessionRevokedError(err)) {
              this.lastError = 'Telegram revoked this session from your device. Please reconnect.';
              await this.disconnect(true);
              return false;
            }
          }
          await this.client.destroy().catch(() => {});
          this.client = null;
        }

        const client = this.buildPersistentClient(stored.sessionStr, stored.apiId, stored.apiHash);
        await client.connect();
        const authorized = await client.isUserAuthorized();
        if (!authorized) {
          await client.destroy().catch(() => {});
          this.lastError = 'Telegram session is no longer authorized. Please reconnect.';
          return false;
        }

        this.client = client;
        this.authStep = 'connected';
        this.lastError = null;
        this.lastKeepaliveAt = Date.now();
        this.attachEventListener(client);
        this.startWatchdog();
        return true;
      } catch (err) {
        if (this.isSessionRevokedError(err)) {
          this.lastError = 'Telegram revoked this session from your device. Please reconnect.';
          await this.disconnect(true);
          return false;
        }
        this.lastError = `Reconnecting MTProto: ${(err as Error).message}`;
        return false;
      } finally {
        this.reconnectInFlight = null;
      }
    })();

    return this.reconnectInFlight;
  }

  public getStatus(): TelegramAccountStatus {
    const row = db.prepare('SELECT * FROM telegram_session WHERE id = 1').get() as
      | Record<string, unknown>
      | undefined;
    const hasSession = Boolean(row?.session_string_enc && String(row.session_string_enc).length > 0);
    const liveConnected = Boolean(this.client?.connected && this.authStep === 'connected');

    if (hasSession && !this.manualDisconnect && !liveConnected && this.authStep !== 'awaiting_code' && this.authStep !== 'awaiting_password') {
      this.startWatchdog();
      this.ensureConnected().catch(() => {});
    }

    return {
      connected: liveConnected,
      authStep: liveConnected ? 'connected' : this.authStep,
      phoneMasked: row?.phone_masked ? String(row.phone_masked) : this.maskPhone(this.pendingPhone),
      accountDisplayName: row?.account_display_name ? String(row.account_display_name) : null,
      accountUsername: row?.account_username ? String(row.account_username) : null,
      sessionStoredEncrypted: hasSession,
      lastConnectedAt: row?.last_connected_at ? String(row.last_connected_at) : null,
      protocol: 'MTProto (GramJS User Client)',
      errorMessage: this.lastError,
    };
  }

  private attachEventListener(client: TelegramClient): void {
    client.addEventHandler(async (event: NewMessageEvent) => {
      try {
        if (!event.isPrivate || event.message.out) return;
        const sender = (await event.message.getSender()) as Api.User | undefined;
        if (!sender || sender.bot) return;

        const text = event.message.message || '';
        if (!text.trim()) return;

        const senderName = [sender.firstName, sender.lastName].filter(Boolean).join(' ') || 'Telegram Contact';
        const senderUsername = sender.username ? `@${sender.username}` : '';

        if (this.onIncomingHandler) {
          await this.onIncomingHandler({
            telegramUserId: String(sender.id),
            senderName,
            senderUsername,
            text,
            telegramMessageId: event.message.id,
          });
        }
      } catch (err) {
        logActivity('telegram', 'alert', `MTProto incoming handler error: ${(err as Error).message}`);
      }
    }, new NewMessage({ incoming: true }));
  }

  public async restoreSessionOnBoot(): Promise<void> {
    const stored = this.readStoredSession();
    if (!stored) return;
    if (stored.manualDisconnected) {
      this.manualDisconnect = true;
      return;
    }

    this.manualDisconnect = false;
    this.startWatchdog();
    const ok = await this.ensureConnected();
    if (ok) {
      logActivity('telegram', 'info', 'Restored encrypted MTProto personal Telegram session on startup.');
    } else {
      logActivity(
        'telegram',
        'warning',
        `Initial MTProto restore waiting to reconnect: ${this.lastError || 'retrying automatically'}`
      );
    }
  }

  public async reconnectSavedSession(): Promise<TelegramAccountStatus> {
    const stored = this.readStoredSession();
    if (!stored) {
      throw new Error('No saved Telegram session found. Sign in with your phone number first.');
    }
    this.manualDisconnect = false;
    this.lastError = null;
    db.prepare('UPDATE telegram_session SET manual_disconnected = 0 WHERE id = 1').run();
    this.startWatchdog();
    const ok = await this.ensureConnected();
    if (!ok) {
      throw new Error(this.lastError || 'Could not reconnect saved Telegram session.');
    }
    logActivity('telegram', 'info', 'Reconnected saved personal Telegram MTProto session.');
    return this.getStatus();
  }

  public async startPhoneAuth(apiIdRaw: string, apiHash: string, phoneNumber: string): Promise<TelegramAccountStatus> {
    const apiId = Number(apiIdRaw);
    if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash.trim() || !phoneNumber.trim()) {
      throw new Error('Valid Telegram API ID, API Hash, and international phone number (e.g. +91...) are required.');
    }

    this.manualDisconnect = false;
    this.lastError = null;
    if (this.client) {
      await this.client.destroy().catch(() => {});
      this.client = null;
    }

    const client = this.buildPersistentClient('', apiId, apiHash.trim());

    await client.connect();
    const result = await client.sendCode(
      { apiId, apiHash: apiHash.trim() },
      phoneNumber.trim()
    );

    this.client = client;
    this.pendingApiId = apiId;
    this.pendingApiHash = apiHash.trim();
    this.pendingPhone = phoneNumber.trim();
    this.pendingPhoneCodeHash = result.phoneCodeHash;
    this.authStep = 'awaiting_code';

    logActivity('telegram', 'info', `Sent MTProto verification code to ${this.maskPhone(phoneNumber.trim())}.`);
    return this.getStatus();
  }

  public async verifyCode(phoneCode: string): Promise<TelegramAccountStatus> {
    if (!this.client || !this.pendingApiId || !this.pendingApiHash || !this.pendingPhone || !this.pendingPhoneCodeHash) {
      throw new Error('No active Telegram login challenge. Start phone verification first.');
    }
    this.lastError = null;

    try {
      await this.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: this.pendingPhone,
          phoneCodeHash: this.pendingPhoneCodeHash,
          phoneCode: phoneCode.trim(),
        })
      );
      return await this.finalizeAuthenticatedSession();
    } catch (err) {
      const msg = (err as Error).message || '';
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        this.authStep = 'awaiting_password';
        logActivity('telegram', 'info', 'Telegram account requires 2FA cloud password verification.');
        return this.getStatus();
      }
      this.lastError = msg;
      throw err;
    }
  }

  public async verifyTwoFactorPassword(password: string): Promise<TelegramAccountStatus> {
    if (!this.client || !this.pendingApiId || !this.pendingApiHash) {
      throw new Error('No pending 2FA session found.');
    }
    this.lastError = null;

    await this.client.signInWithPassword(
      { apiId: this.pendingApiId, apiHash: this.pendingApiHash },
      {
        password: async () => password,
        onError: async (err) => {
          this.lastError = err.message;
          return true;
        },
      }
    );

    return await this.finalizeAuthenticatedSession();
  }

  private async finalizeAuthenticatedSession(): Promise<TelegramAccountStatus> {
    if (!this.client || !this.pendingApiId || !this.pendingApiHash) {
      throw new Error('Client not initialized.');
    }
    const me = (await this.client.getMe()) as Api.User;
    const sessionStr = String(this.client.session.save() ?? '');
    const displayName = [me.firstName, me.lastName].filter(Boolean).join(' ') || 'Personal Account';
    const username = me.username ? `@${me.username}` : '';
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE telegram_session SET
        api_id_enc = ?, api_hash_enc = ?, session_string_enc = ?,
        phone_masked = ?, account_display_name = ?, account_username = ?, last_connected_at = ?, manual_disconnected = 0
      WHERE id = 1
    `).run(
      encryptSecret(String(this.pendingApiId)),
      encryptSecret(this.pendingApiHash),
      encryptSecret(sessionStr),
      this.maskPhone(this.pendingPhone || me.phone || null),
      displayName,
      username,
      now
    );

    this.manualDisconnect = false;
    this.authStep = 'connected';
    this.pendingPhoneCodeHash = null;
    this.lastKeepaliveAt = Date.now();
    this.attachEventListener(this.client);
    this.startWatchdog();
    logActivity('telegram', 'info', `Connected personal Telegram account (${displayName}) via MTProto.`);
    return this.getStatus();
  }

  public async sendMessage(
    telegramUserId: string,
    text: string,
    replyToMessageId?: number
  ): Promise<boolean> {
    if (this.manualDisconnect) return false;
    if (!this.client || !this.client.connected || this.authStep !== 'connected') {
      const reconnected = await this.ensureConnected();
      if (!reconnected || !this.client) return false;
    }
    const peer = telegramUserId.startsWith('tg_') ? telegramUserId.slice(3) : telegramUserId;
    await this.client.sendMessage(peer, {
      message: text,
      replyTo: replyToMessageId,
    });
    return true;
  }

  public async disconnect(revokeSession = true): Promise<TelegramAccountStatus> {
    this.manualDisconnect = true;
    this.stopWatchdog();

    if (this.client) {
      if (revokeSession && this.authStep === 'connected') {
        await this.client.invoke(new Api.auth.LogOut()).catch(() => {});
      }
      await this.client.destroy().catch(() => {});
      this.client = null;
    }

    if (revokeSession) {
      db.prepare(`
        UPDATE telegram_session SET
          api_id_enc = '', api_hash_enc = '', session_string_enc = '',
          phone_masked = NULL, account_display_name = NULL, account_username = NULL, last_connected_at = NULL, manual_disconnected = 1
        WHERE id = 1
      `).run();
      logActivity('security', 'warning', 'Personal Telegram MTProto session revoked and wiped from encrypted storage.');
    } else {
      db.prepare('UPDATE telegram_session SET manual_disconnected = 1 WHERE id = 1').run();
      logActivity('telegram', 'info', 'Disconnected Telegram MTProto client.');
    }

    this.authStep = 'disconnected';
    this.pendingApiId = null;
    this.pendingApiHash = null;
    this.pendingPhone = null;
    this.pendingPhoneCodeHash = null;
    this.lastError = null;
    return this.getStatus();
  }

  public async shutdown(): Promise<void> {
    this.stopWatchdog();
    if (this.client) {
      await this.client.destroy().catch(() => {});
      this.client = null;
    }
  }
}

export const mtprotoService = new MtprotoService();
