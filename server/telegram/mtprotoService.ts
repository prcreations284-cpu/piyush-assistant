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

class MtprotoService {
  private client: TelegramClient | null = null;
  private authStep: TelegramAccountStatus['authStep'] = 'disconnected';
  private pendingApiId: number | null = null;
  private pendingApiHash: string | null = null;
  private pendingPhone: string | null = null;
  private pendingPhoneCodeHash: string | null = null;
  private lastError: string | null = null;
  private onIncomingHandler: IncomingMessageHandler | null = null;

  public registerIncomingHandler(handler: IncomingMessageHandler): void {
    this.onIncomingHandler = handler;
  }

  private maskPhone(phone: string | null): string | null {
    if (!phone) return null;
    if (phone.length <= 6) return '***';
    return `${phone.slice(0, 4)}****${phone.slice(-3)}`;
  }

  public getStatus(): TelegramAccountStatus {
    const row = db.prepare('SELECT * FROM telegram_session WHERE id = 1').get() as Record<string, unknown>;
    const hasSession = Boolean(row.session_string_enc && String(row.session_string_enc).length > 0);
    const connected = Boolean(this.client?.connected && this.authStep === 'connected');

    return {
      connected,
      authStep: connected ? 'connected' : this.authStep,
      phoneMasked: row.phone_masked ? String(row.phone_masked) : this.maskPhone(this.pendingPhone),
      accountDisplayName: row.account_display_name ? String(row.account_display_name) : null,
      accountUsername: row.account_username ? String(row.account_username) : null,
      sessionStoredEncrypted: hasSession,
      lastConnectedAt: row.last_connected_at ? String(row.last_connected_at) : null,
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
    try {
      const row = db.prepare('SELECT * FROM telegram_session WHERE id = 1').get() as Record<string, unknown>;
      const encSession = String(row.session_string_enc || '');
      const encApiId = String(row.api_id_enc || '');
      const encApiHash = String(row.api_hash_enc || '');
      if (!encSession || !encApiId || !encApiHash) return;

      const sessionStr = decryptSecret(encSession);
      const apiId = Number(decryptSecret(encApiId));
      const apiHash = decryptSecret(encApiHash);
      if (!sessionStr || !apiId || !apiHash) return;

      const client = new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
        connectionRetries: 3,
      });
      await client.connect();
      const authorized = await client.isUserAuthorized();
      if (authorized) {
        this.client = client;
        this.authStep = 'connected';
        this.attachEventListener(client);
        logActivity('telegram', 'info', 'Restored encrypted MTProto personal Telegram session on startup.');
      } else {
        await client.disconnect();
      }
    } catch (err) {
      this.lastError = (err as Error).message;
      logActivity('telegram', 'warning', `Could not restore stored MTProto session: ${(err as Error).message}`);
    }
  }

  public async startPhoneAuth(apiIdRaw: string, apiHash: string, phoneNumber: string): Promise<TelegramAccountStatus> {
    const apiId = Number(apiIdRaw);
    if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash.trim() || !phoneNumber.trim()) {
      throw new Error('Valid Telegram API ID, API Hash, and international phone number (e.g. +91...) are required.');
    }

    this.lastError = null;
    if (this.client) {
      await this.client.disconnect().catch(() => {});
      this.client = null;
    }

    const client = new TelegramClient(new StringSession(''), apiId, apiHash.trim(), {
      connectionRetries: 3,
    });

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
        phone_masked = ?, account_display_name = ?, account_username = ?, last_connected_at = ?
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

    this.authStep = 'connected';
    this.pendingPhoneCodeHash = null;
    this.attachEventListener(this.client);
    logActivity('telegram', 'info', `Connected personal Telegram account (${displayName}) via MTProto.`);
    return this.getStatus();
  }

  public async sendMessage(
    telegramUserId: string,
    text: string,
    replyToMessageId?: number
  ): Promise<boolean> {
    if (!this.client || !this.client.connected || this.authStep !== 'connected') {
      return false;
    }
    const peer = telegramUserId.startsWith('tg_') ? telegramUserId.slice(3) : telegramUserId;
    await this.client.sendMessage(peer, {
      message: text,
      replyTo: replyToMessageId,
    });
    return true;
  }

  public async disconnect(revokeSession = true): Promise<TelegramAccountStatus> {
    if (this.client) {
      if (revokeSession && this.authStep === 'connected') {
        await this.client.invoke(new Api.auth.LogOut()).catch(() => {});
      }
      await this.client.disconnect().catch(() => {});
      this.client = null;
    }

    if (revokeSession) {
      db.prepare(`
        UPDATE telegram_session SET
          api_id_enc = '', api_hash_enc = '', session_string_enc = '',
          phone_masked = NULL, account_display_name = NULL, account_username = NULL, last_connected_at = NULL
        WHERE id = 1
      `).run();
      logActivity('security', 'warning', 'Personal Telegram MTProto session revoked and wiped from encrypted storage.');
    } else {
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
}

export const mtprotoService = new MtprotoService();
