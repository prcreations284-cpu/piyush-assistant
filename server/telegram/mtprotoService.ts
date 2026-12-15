import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Api, TelegramClient } from 'telegram';
import { NewMessage, type NewMessageEvent } from 'telegram/events/index.js';
import { StringSession } from 'telegram/sessions/index.js';
import {
  db,
  decryptSecret,
  encryptSecret,
  getActiveAccountScopeId,
  getAvatarDir,
  getContactById,
  getOldestTelegramMessageId,
  logActivity,
  refreshDeterministicConversationSummary,
  upsertTelegramSyncedMessage,
} from '../db.ts';
import { parseTelegramFloodWaitSeconds } from '../engine/pendingProcessor.ts';
import type { ContactRecord, MessageRecord, TelegramAccountStatus } from '../types.ts';

type IncomingMessageHandler = (payload: {
  accountTelegramId: string;
  conversationId: string;
  chatType: 'private' | 'group';
  telegramUserId: string;
  senderName: string;
  senderUsername: string;
  text: string;
  telegramMessageId: number;
  messageType: MessageRecord['messageType'];
  avatarUrl: string | null;
  onlineStatus: ContactRecord['onlineStatus'];
  lastSeenAt: string | null;
  createdAt: string;
}) => Promise<void>;

type PendingSyncHandler = () => Promise<void>;

const WATCHDOG_INTERVAL_MS = 15_000;
const KEEPALIVE_INTERVAL_MS = 45_000;
const DIALOG_SYNC_INTERVAL_MS = 90_000;
const RECENT_UNREAD_FALLBACK_MS = 1000 * 60 * 60 * 48;

function extractUserOnlineStatus(user: Api.User): {
  onlineStatus: ContactRecord['onlineStatus'];
  lastSeenAt: string | null;
} {
  const status = user.status as unknown as { className?: string; wasOnline?: number } | undefined;
  if (!status || !status.className) {
    return { onlineStatus: 'unknown', lastSeenAt: null };
  }
  if (status.className === 'UserStatusOnline') {
    return { onlineStatus: 'online', lastSeenAt: new Date().toISOString() };
  }
  if (status.className === 'UserStatusRecently') {
    return { onlineStatus: 'recently', lastSeenAt: null };
  }
  if (status.className === 'UserStatusOffline' && typeof status.wasOnline === 'number') {
    return {
      onlineStatus: 'offline',
      lastSeenAt: new Date(status.wasOnline * 1000).toISOString(),
    };
  }
  return { onlineStatus: 'offline', lastSeenAt: null };
}

function detectTelegramMessageType(msg: Api.Message): MessageRecord['messageType'] {
  if (msg.fwdFrom) return 'forwarded';
  if (msg.voice) return 'voice';
  if (msg.photo) return 'image';
  if (msg.document || msg.media) return 'document';
  return 'text';
}

class MtprotoService {
  private client: TelegramClient | null = null;
  private authStep: TelegramAccountStatus['authStep'] = 'disconnected';
  private pendingApiId: number | null = null;
  private pendingApiHash: string | null = null;
  private pendingPhone: string | null = null;
  private pendingPhoneCodeHash: string | null = null;
  private lastError: string | null = null;
  private onIncomingHandler: IncomingMessageHandler | null = null;
  private onPendingSyncHandler: PendingSyncHandler | null = null;
  private manualDisconnect = false;
  private reconnectInFlight: Promise<boolean> | null = null;
  private syncInFlight: Promise<{ syncedDialogs: number; syncedMessages: number; floodWaitSeconds: number | null }> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private lastKeepaliveAt = 0;
  private lastDialogSyncAt = 0;
  private floodWaitUntilMs = 0;
  private attachedClients = new WeakSet<TelegramClient>();

  private activeAccountTelegramId: string | null = null;

  public registerIncomingHandler(handler: IncomingMessageHandler): void {
    this.onIncomingHandler = handler;
  }

  public registerPendingSyncHandler(handler: PendingSyncHandler): void {
    this.onPendingSyncHandler = handler;
  }

  public getFloodWaitRemainingSeconds(): number | null {
    const remainingMs = this.floodWaitUntilMs - Date.now();
    if (remainingMs <= 0) return null;
    return Math.ceil(remainingMs / 1000);
  }

  private maskPhone(phone: string | null): string | null {
    if (!phone) return null;
    if (phone.length <= 6) return '***';
    return `${phone.slice(0, 4)}****${phone.slice(-3)}`;
  }

  private resolvePeerArg(telegramUserId: string): string {
    return telegramUserId.startsWith('tg_') ? telegramUserId.slice(3) : telegramUserId;
  }

  private readStoredSession(): {
    sessionStr: string;
    apiId: number;
    apiHash: string;
    manualDisconnected: boolean;
    accountTelegramId: string | null;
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
      accountTelegramId: row.account_telegram_id ? String(row.account_telegram_id) : null,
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

  private async maybeCacheAvatar(entity: Api.User): Promise<string | null> {
    if (!this.client || !entity.photo) return null;
    const safeId = String(entity.id).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return null;
    const avatarDir = getAvatarDir();
    const filename = `tg_${safeId}.jpg`;
    const filePath = path.resolve(avatarDir, filename);
    if (!filePath.startsWith(avatarDir)) return null;

    try {
      if (fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        if (Date.now() - stat.mtimeMs < 1000 * 60 * 60 * 24) {
          return `/uploads/avatars/${filename}`;
        }
      }
      const downloaded = await this.client.downloadProfilePhoto(entity, { isBig: false });
      if (downloaded && Buffer.isBuffer(downloaded) && downloaded.length > 0) {
        fs.writeFileSync(filePath, downloaded);
        return `/uploads/avatars/${filename}`;
      }
    } catch {
      // Ignore missing/private profile photo errors
    }
    return fs.existsSync(filePath) ? `/uploads/avatars/${filename}` : null;
  }

  private upsertSyncedContact(params: {
    accountTelegramId: string;
    conversationId: string;
    chatType: 'private' | 'group';
    telegramUserId: string;
    displayName: string;
    username: string;
    avatarUrl: string | null;
    onlineStatus: ContactRecord['onlineStatus'];
    lastSeenAt: string | null;
    unreadCount: number;
    lastMessageAt: string;
    lastMessagePreview: string;
  }): string {
    const existing = db
      .prepare(
        `SELECT id, avatar_url, last_message_at FROM contacts
         WHERE (account_telegram_id = ? AND telegram_user_id = ?)
            OR (account_telegram_id = 'default' AND telegram_user_id = ?)
         LIMIT 1`
      )
      .get(params.accountTelegramId, params.telegramUserId, params.telegramUserId) as
      | { id: string; avatar_url: string | null; last_message_at: string }
      | undefined;

    if (existing) {
      const nextLastAt =
        new Date(params.lastMessageAt).getTime() > new Date(existing.last_message_at).getTime()
          ? params.lastMessageAt
          : existing.last_message_at;
      db.prepare(`
        UPDATE contacts SET
          account_telegram_id = ?,
          conversation_id = ?,
          chat_type = ?,
          display_name = ?,
          username = CASE WHEN ? != '' THEN ? ELSE username END,
          avatar_url = COALESCE(?, avatar_url),
          online_status = ?,
          last_seen_at = COALESCE(?, last_seen_at),
          unread_count = ?,
          last_message_at = ?,
          last_message_preview = CASE WHEN ? != '' THEN ? ELSE last_message_preview END
        WHERE id = ?
      `).run(
        params.accountTelegramId,
        params.conversationId,
        params.chatType,
        params.displayName,
        params.username,
        params.username,
        params.avatarUrl,
        params.onlineStatus,
        params.lastSeenAt,
        params.unreadCount,
        nextLastAt,
        params.lastMessagePreview,
        params.lastMessagePreview,
        existing.id
      );
      return existing.id;
    }

    const contactId = `c-${crypto.randomUUID().slice(0, 8)}`;
    const defaultAutomationAllowed = params.chatType === 'group' ? 0 : 1;
    db.prepare(`
      INSERT INTO contacts (
        id, telegram_user_id, account_telegram_id, conversation_id, chat_type,
        display_name, username, phone, relationship_category,
        language_override, automation_allowed, manual_takeover, custom_rule_action,
        reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at,
        flirty_mode_enabled, flirt_intensity, flirt_response_delay_seconds, flirt_updated_at,
        personality_mode, custom_personality_prompt, sales_mode_enabled, sales_product_instructions,
        sales_updated_at, avatar_url, online_status, last_seen_at, unread_count, last_message_preview
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      contactId,
      params.telegramUserId,
      params.accountTelegramId,
      params.conversationId,
      params.chatType,
      params.displayName,
      params.username,
      'Hidden',
      'New Contact',
      'auto',
      defaultAutomationAllowed,
      0,
      'auto',
      8,
      0,
      null,
      params.chatType === 'group'
        ? 'Synced automatically from personal Telegram group chat (auto-reply paused by default).'
        : 'Synced automatically from personal Telegram MTProto account.',
      params.lastMessageAt,
      0,
      30,
      15,
      null,
      'normal',
      '',
      0,
      '',
      null,
      params.avatarUrl,
      params.onlineStatus,
      params.lastSeenAt,
      params.unreadCount,
      params.lastMessagePreview
    );
    return contactId;
  }

  private async resolveActiveAccountId(): Promise<string> {
    if (this.activeAccountTelegramId) return this.activeAccountTelegramId;
    const scope = getActiveAccountScopeId();
    if (scope && scope !== 'default') {
      this.activeAccountTelegramId = scope;
      return scope;
    }
    if (this.client?.connected) {
      try {
        const me = (await this.client.getMe()) as Api.User;
        if (me?.id) {
          this.activeAccountTelegramId = String(me.id);
          db.prepare(
            'UPDATE telegram_session SET account_telegram_id = ?, last_active_account_id = ? WHERE id = 1'
          ).run(this.activeAccountTelegramId, this.activeAccountTelegramId);
          return this.activeAccountTelegramId;
        }
      } catch {
        // Fallback below
      }
    }
    return 'default';
  }

  public async syncDialogsAndHistory(options?: {
    dialogLimit?: number;
    messageLimit?: number;
  }): Promise<{ syncedDialogs: number; syncedMessages: number; floodWaitSeconds: number | null }> {
    const remainingFlood = this.getFloodWaitRemainingSeconds();
    if (remainingFlood) {
      return { syncedDialogs: 0, syncedMessages: 0, floodWaitSeconds: remainingFlood };
    }
    if (!this.client || !this.client.connected || this.authStep !== 'connected') {
      const ok = await this.ensureConnected();
      if (!ok || !this.client) {
        return { syncedDialogs: 0, syncedMessages: 0, floodWaitSeconds: null };
      }
    }
    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    const dialogLimit = Math.min(80, Math.max(5, options?.dialogLimit ?? 50));
    const messageLimit = Math.min(80, Math.max(5, options?.messageLimit ?? 40));

    this.syncInFlight = (async () => {
      let syncedDialogs = 0;
      let syncedMessages = 0;
      let floodWaitSeconds: number | null = null;
      this.lastDialogSyncAt = Date.now();
      const touchedContactIds = new Set<string>();

      try {
        const accountTelegramId = await this.resolveActiveAccountId();
        const dialogs = await this.client!.getDialogs({ limit: dialogLimit });

        for (const dialog of dialogs) {
          if (!dialog.entity) continue;
          const isPrivate = Boolean(dialog.isUser);
          const isGroup = Boolean(dialog.isGroup);
          if (!isPrivate && !isGroup) continue;

          let telegramUserId = '';
          let conversationId = '';
          let chatType: 'private' | 'group' = 'private';
          let displayName = 'Telegram Chat';
          let username = '';
          let onlineStatus: ContactRecord['onlineStatus'] = 'unknown';
          let lastSeenAt: string | null = null;
          let avatarUrl: string | null = null;

          if (isPrivate) {
            const entity = dialog.entity as Api.User;
            if (entity.bot || entity.deleted || entity.self) continue;
            telegramUserId = String(entity.id);
            conversationId = `private_${telegramUserId}`;
            chatType = 'private';
            displayName =
              [entity.firstName, entity.lastName].filter(Boolean).join(' ') ||
              (entity.username ? `@${entity.username}` : 'Telegram Contact');
            username = entity.username ? `@${entity.username}` : '';
            const statusInfo = extractUserOnlineStatus(entity);
            onlineStatus = statusInfo.onlineStatus;
            lastSeenAt = statusInfo.lastSeenAt;
            avatarUrl = await this.maybeCacheAvatar(entity);
          } else {
            const groupEntity = dialog.entity as Api.Chat | Api.Channel;
            if ((groupEntity as { deactivated?: boolean }).deactivated) continue;
            // For channels, only sync megagroups (group chats), skip read-only broadcast channels
            if (groupEntity instanceof Api.Channel && !groupEntity.megagroup) continue;
            telegramUserId = String(dialog.id ?? groupEntity.id);
            conversationId = `group_${String(groupEntity.id)}`;
            chatType = 'group';
            displayName = String((groupEntity as { title?: string }).title || 'Telegram Group');
            username = (groupEntity as { username?: string }).username
              ? `@${(groupEntity as { username?: string }).username}`
              : '';
          }

          const unreadCount = Math.max(0, Number(dialog.unreadCount || 0));
          const readInboxMaxId = Number((dialog.dialog as { readInboxMaxId?: number } | undefined)?.readInboxMaxId || 0);

          let rawMessages: Api.Message[] = [];
          try {
            const fetched = await this.client!.getMessages(dialog.entity, { limit: messageLimit });
            rawMessages = Array.from(fetched);
          } catch (msgErr) {
            const fw = parseTelegramFloodWaitSeconds(String((msgErr as Error)?.message || msgErr || ''));
            if (fw) {
              this.floodWaitUntilMs = Date.now() + fw * 1000;
              floodWaitSeconds = fw;
              break;
            }
            continue;
          }

          const chronological = [...rawMessages].reverse();
          const lastMsg = chronological[chronological.length - 1];
          const lastMsgDateIso =
            lastMsg?.date
              ? new Date(lastMsg.date * 1000).toISOString()
              : new Date().toISOString();
          const lastPreview = lastMsg
            ? (lastMsg.message || '').trim() || `[${detectTelegramMessageType(lastMsg).toUpperCase()}]`
            : '';

          const contactId = this.upsertSyncedContact({
            accountTelegramId,
            conversationId,
            chatType,
            telegramUserId,
            displayName,
            username,
            avatarUrl,
            onlineStatus,
            lastSeenAt,
            unreadCount,
            lastMessageAt: lastMsgDateIso,
            lastMessagePreview: lastPreview,
          });

          let maxOutMsgId = 0;
          for (const m of chronological) {
            if (m.out && typeof m.id === 'number' && m.id > maxOutMsgId) {
              maxOutMsgId = m.id;
            }
          }

          let insertedForContact = 0;
          for (const m of chronological) {
            if (!m || typeof m.id !== 'number') continue;
            const msgType = detectTelegramMessageType(m);
            const content =
              (m.message || '').trim() ||
              (msgType !== 'text' ? `[${msgType.toUpperCase()} attachment]` : '');
            if (!content) continue;

            const createdAtIso = m.date
              ? new Date(m.date * 1000).toISOString()
              : new Date().toISOString();
            const isIncoming = !m.out;
            const isUnread = isIncoming && (readInboxMaxId > 0 ? m.id > readInboxMaxId : unreadCount > 0);
            const isRecent = Date.now() - new Date(createdAtIso).getTime() <= RECENT_UNREAD_FALLBACK_MS;

            let processingStatus: MessageRecord['processingStatus'] = 'none';
            if (isIncoming) {
              if (m.id <= maxOutMsgId) {
                processingStatus = 'replied';
              } else if (chatType === 'private' && (isUnread || isRecent)) {
                processingStatus = 'pending';
              } else {
                processingStatus = 'skipped';
              }
            }

            const upserted = upsertTelegramSyncedMessage({
              contactId,
              accountTelegramId,
              conversationId,
              telegramMessageId: m.id,
              sender: isIncoming ? 'contact' : 'owner',
              content,
              messageType: msgType,
              mediaUrl: null,
              status: isIncoming ? 'received' : 'sent',
              readStatus: isUnread ? 'unread' : 'read',
              processingStatus,
              createdAt: createdAtIso,
            });
            if (upserted.inserted) {
              syncedMessages += 1;
              insertedForContact += 1;
            }
          }

          if (insertedForContact > 0) {
            touchedContactIds.add(contactId);
          }

          syncedDialogs += 1;
        }

        for (const cId of touchedContactIds) {
          refreshDeterministicConversationSummary(cId);
        }
      } catch (err) {
        const msg = String((err as Error)?.message || err || '');
        const fw = parseTelegramFloodWaitSeconds(msg);
        if (fw) {
          this.floodWaitUntilMs = Date.now() + fw * 1000;
          floodWaitSeconds = fw;
          logActivity('telegram', 'warning', `Telegram FloodWait triggered during sync: waiting ${fw}s.`);
        } else {
          logActivity('telegram', 'warning', `Telegram dialog sync notice: ${msg}`);
        }
      } finally {
        this.syncInFlight = null;
      }

      return { syncedDialogs, syncedMessages, floodWaitSeconds };
    })();

    return this.syncInFlight;
  }

  public async syncOlderMessagesForContact(
    contactId: string,
    limit = 50
  ): Promise<{
    syncedMessages: number;
    oldestTelegramMessageId: number | null;
    hasMore: boolean;
    floodWaitSeconds: number | null;
  }> {
    const contact = getContactById(contactId);
    if (!contact) {
      throw new Error('Contact not found.');
    }
    const remainingFlood = this.getFloodWaitRemainingSeconds();
    if (remainingFlood) {
      return {
        syncedMessages: 0,
        oldestTelegramMessageId: getOldestTelegramMessageId(contact.id),
        hasMore: true,
        floodWaitSeconds: remainingFlood,
      };
    }
    if (!this.client || !this.client.connected || this.authStep !== 'connected') {
      const ok = await this.ensureConnected();
      if (!ok || !this.client) {
        throw new Error('Telegram client is disconnected. Connect or reconnect your Telegram session to load older history.');
      }
    }

    const peer = this.resolvePeerArg(contact.telegramUserId);
    const oldestId = getOldestTelegramMessageId(contact.id);
    const safeLimit = Math.min(100, Math.max(10, limit));

    try {
      const fetched = await this.client.getMessages(peer, {
        limit: safeLimit,
        ...(oldestId ? { offsetId: oldestId } : {}),
      });
      const rawMessages = Array.from(fetched);
      const chronological = [...rawMessages].reverse();
      let syncedMessages = 0;

      for (const m of chronological) {
        if (!m || typeof m.id !== 'number') continue;
        const msgType = detectTelegramMessageType(m);
        const content =
          (m.message || '').trim() ||
          (msgType !== 'text' ? `[${msgType.toUpperCase()} attachment]` : '');
        if (!content) continue;
        const createdAtIso = m.date
          ? new Date(m.date * 1000).toISOString()
          : new Date().toISOString();
        const isIncoming = !m.out;

        const upserted = upsertTelegramSyncedMessage({
          contactId: contact.id,
          accountTelegramId: contact.accountTelegramId,
          conversationId: contact.conversationId,
          telegramMessageId: m.id,
          sender: isIncoming ? 'contact' : 'owner',
          content,
          messageType: msgType,
          mediaUrl: null,
          status: isIncoming ? 'received' : 'sent',
          readStatus: 'read',
          processingStatus: isIncoming ? 'skipped' : 'replied',
          createdAt: createdAtIso,
        });
        if (upserted.inserted) {
          syncedMessages += 1;
        }
      }

      if (syncedMessages > 0) {
        refreshDeterministicConversationSummary(contact.id);
      }

      return {
        syncedMessages,
        oldestTelegramMessageId: getOldestTelegramMessageId(contact.id),
        hasMore: rawMessages.length >= safeLimit,
        floodWaitSeconds: null,
      };
    } catch (err) {
      const fw = parseTelegramFloodWaitSeconds(String((err as Error)?.message || err || ''));
      if (fw) {
        this.floodWaitUntilMs = Date.now() + fw * 1000;
        return {
          syncedMessages: 0,
          oldestTelegramMessageId: oldestId,
          hasMore: true,
          floodWaitSeconds: fw,
        };
      }
      throw err;
    }
  }

  private triggerSyncAndPendingSweep(): void {
    this.syncDialogsAndHistory()
      .then(async (res) => {
        if (res.syncedDialogs > 0 || res.syncedMessages > 0) {
          logActivity(
            'telegram',
            'info',
            `Synced ${res.syncedDialogs} Telegram dialog(s) and ${res.syncedMessages} new message(s).`
          );
        }
        if (this.onPendingSyncHandler) {
          await this.onPendingSyncHandler();
        }
      })
      .catch(() => {});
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
        await this.ensureConnected();
        return;
      }
    }

    if (now - this.lastDialogSyncAt >= DIALOG_SYNC_INTERVAL_MS && !this.getFloodWaitRemainingSeconds()) {
      this.triggerSyncAndPendingSweep();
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
        if (stored.manualDisconnected) {
          this.manualDisconnect = true;
          return false;
        }

        if (this.client) {
          try {
            if (!this.client.connected) {
              await this.client.connect();
            }
            if (this.client.connected && (await this.client.isUserAuthorized())) {
              this.authStep = 'connected';
              this.lastError = null;
              this.lastKeepaliveAt = Date.now();
              this.attachEventListener(this.client);
              this.startWatchdog();
              this.triggerSyncAndPendingSweep();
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
        this.activeAccountTelegramId = stored.accountTelegramId;
        await this.resolveActiveAccountId();
        this.attachEventListener(client);
        this.startWatchdog();
        this.triggerSyncAndPendingSweep();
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
    const dbManualDisconnected = Boolean(row?.manual_disconnected);
    if (dbManualDisconnected) {
      this.manualDisconnect = true;
    }
    const liveConnected = Boolean(this.client?.connected && this.authStep === 'connected');

    if (
      hasSession &&
      !this.manualDisconnect &&
      !dbManualDisconnected &&
      !liveConnected &&
      this.authStep !== 'awaiting_code' &&
      this.authStep !== 'awaiting_password'
    ) {
      this.startWatchdog();
      this.ensureConnected().catch(() => {});
    }

    return {
      connected: liveConnected,
      authStep: liveConnected ? 'connected' : this.authStep,
      accountTelegramId: row?.account_telegram_id ? String(row.account_telegram_id) : this.activeAccountTelegramId,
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
    if (this.attachedClients.has(client)) return;
    this.attachedClients.add(client);
    client.addEventHandler(async (event: NewMessageEvent) => {
      try {
        const isPrivate = Boolean(event.isPrivate);
        const isGroup = Boolean(event.isGroup);
        if (!isPrivate && !isGroup) return;

        const accountTelegramId = await this.resolveActiveAccountId();
        const msgType = detectTelegramMessageType(event.message);
        const text =
          (event.message.message || '').trim() ||
          (msgType !== 'text' ? `[${msgType.toUpperCase()} attachment]` : '');
        if (!text) return;

        const createdAt = event.message.date
          ? new Date(event.message.date * 1000).toISOString()
          : new Date().toISOString();

        // Capture owner replies sent directly from Telegram Phone / Desktop so AI never double-replies or loses context
        if (event.message.out) {
          const chat = await event.message.getChat().catch(() => undefined);
          if (!chat) return;
          const chatObj = chat as { id?: unknown; firstName?: string; lastName?: string; title?: string; username?: string };
          const peerId = String(event.chatId ?? chatObj.id ?? '');
          if (!peerId) return;
          const chatType: 'private' | 'group' = isGroup ? 'group' : 'private';
          const conversationId = `${chatType}_${String(chatObj.id ?? peerId)}`;
          const displayName =
            chatType === 'group'
              ? String(chatObj.title || 'Telegram Group')
              : [chatObj.firstName, chatObj.lastName].filter(Boolean).join(' ') || 'Telegram Contact';

          const contactId = this.upsertSyncedContact({
            accountTelegramId,
            conversationId,
            chatType,
            telegramUserId: peerId,
            displayName,
            username: chatObj.username ? `@${chatObj.username}` : '',
            avatarUrl: null,
            onlineStatus: 'unknown',
            lastSeenAt: null,
            unreadCount: 0,
            lastMessageAt: createdAt,
            lastMessagePreview: text.slice(0, 160),
          });

          upsertTelegramSyncedMessage({
            contactId,
            accountTelegramId,
            conversationId,
            telegramMessageId: event.message.id,
            sender: 'owner',
            content: text,
            messageType: msgType,
            mediaUrl: null,
            status: 'sent',
            readStatus: 'read',
            processingStatus: 'replied',
            createdAt,
          });
          db.prepare(
            "UPDATE messages SET processing_status = 'replied', read_status = 'read' WHERE contact_id = ? AND sender = 'contact' AND processing_status IN ('pending', 'failed', 'processing')"
          ).run(contactId);
          db.prepare('UPDATE contacts SET unread_count = 0 WHERE id = ?').run(contactId);
          refreshDeterministicConversationSummary(contactId);
          return;
        }

        const sender = (await event.message.getSender()) as Api.User | undefined;
        if (!sender || sender.bot) return;

        let telegramUserId = String(sender.id);
        let conversationId = `private_${telegramUserId}`;
        let chatType: 'private' | 'group' = 'private';
        let senderName =
          [sender.firstName, sender.lastName].filter(Boolean).join(' ') || 'Telegram Contact';
        let senderUsername = sender.username ? `@${sender.username}` : '';
        const { onlineStatus, lastSeenAt } = extractUserOnlineStatus(sender);
        let avatarUrl: string | null = null;

        if (isGroup) {
          const chat = (await event.message.getChat().catch(() => undefined)) as
            | { id?: unknown; title?: string; username?: string }
            | undefined;
          telegramUserId = String(event.chatId ?? chat?.id ?? sender.id);
          conversationId = `group_${String(chat?.id ?? telegramUserId)}`;
          chatType = 'group';
          senderName = chat?.title || 'Telegram Group';
          senderUsername = chat?.username ? `@${chat.username}` : '';
        } else {
          avatarUrl = await this.maybeCacheAvatar(sender);
        }

        if (this.onIncomingHandler) {
          await this.onIncomingHandler({
            accountTelegramId,
            conversationId,
            chatType,
            telegramUserId,
            senderName,
            senderUsername,
            text: isGroup ? `${[sender.firstName, sender.lastName].filter(Boolean).join(' ') || 'Member'}: ${text}` : text,
            telegramMessageId: event.message.id,
            messageType: msgType,
            avatarUrl,
            onlineStatus,
            lastSeenAt,
            createdAt,
          });
        }
      } catch (err) {
        logActivity('telegram', 'alert', `MTProto incoming handler error: ${(err as Error).message}`);
      }
    }, new NewMessage({}));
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
    const accountTelegramId = String(me.id);
    const sessionStr = String(this.client.session.save() ?? '');
    const displayName = [me.firstName, me.lastName].filter(Boolean).join(' ') || 'Personal Account';
    const username = me.username ? `@${me.username}` : '';
    const phoneMasked = this.maskPhone(this.pendingPhone || me.phone || null);
    const now = new Date().toISOString();

    const encApiId = encryptSecret(String(this.pendingApiId));
    const encApiHash = encryptSecret(this.pendingApiHash);
    const encSession = encryptSecret(sessionStr);

    db.prepare(`
      UPDATE telegram_session SET
        api_id_enc = ?, api_hash_enc = ?, session_string_enc = ?,
        phone_masked = ?, account_display_name = ?, account_username = ?,
        last_connected_at = ?, manual_disconnected = 0,
        account_telegram_id = ?, last_active_account_id = ?
      WHERE id = 1
    `).run(
      encApiId,
      encApiHash,
      encSession,
      phoneMasked,
      displayName,
      username,
      now,
      accountTelegramId,
      accountTelegramId
    );

    db.prepare(`
      INSERT INTO telegram_accounts (
        account_telegram_id, api_id_enc, api_hash_enc, session_string_enc,
        phone_masked, account_display_name, account_username, last_connected_at,
        manual_disconnected, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT(account_telegram_id) DO UPDATE SET
        api_id_enc = excluded.api_id_enc,
        api_hash_enc = excluded.api_hash_enc,
        session_string_enc = excluded.session_string_enc,
        phone_masked = excluded.phone_masked,
        account_display_name = excluded.account_display_name,
        account_username = excluded.account_username,
        last_connected_at = excluded.last_connected_at,
        manual_disconnected = 0,
        updated_at = excluded.updated_at
    `).run(
      accountTelegramId,
      encApiId,
      encApiHash,
      encSession,
      phoneMasked,
      displayName,
      username,
      now,
      now
    );

    this.activeAccountTelegramId = accountTelegramId;
    this.manualDisconnect = false;
    this.authStep = 'connected';
    this.pendingPhoneCodeHash = null;
    this.lastKeepaliveAt = Date.now();
    this.attachEventListener(this.client);
    this.startWatchdog();
    this.triggerSyncAndPendingSweep();
    logActivity(
      'telegram',
      'info',
      `Connected personal Telegram account (${displayName} · ID ${accountTelegramId}) via MTProto and restored saved conversations.`
    );
    return this.getStatus();
  }

  public async sendMessage(
    telegramUserId: string,
    text: string,
    replyToMessageId?: number
  ): Promise<{ sent: boolean; telegramMessageId: number | null }> {
    if (this.manualDisconnect) return { sent: false, telegramMessageId: null };
    const remainingFlood = this.getFloodWaitRemainingSeconds();
    if (remainingFlood) {
      throw new Error(`FLOOD_WAIT_${remainingFlood}`);
    }
    if (!this.client || !this.client.connected || this.authStep !== 'connected') {
      const reconnected = await this.ensureConnected();
      if (!reconnected || !this.client) return { sent: false, telegramMessageId: null };
    }
    const peer = this.resolvePeerArg(telegramUserId);
    try {
      const sentMsg = await this.client.sendMessage(peer, {
        message: text,
        replyTo: replyToMessageId,
      });
      await this.client.markAsRead(peer).catch(() => {});
      return {
        sent: true,
        telegramMessageId: typeof sentMsg?.id === 'number' ? sentMsg.id : null,
      };
    } catch (err) {
      const fw = parseTelegramFloodWaitSeconds(String((err as Error)?.message || err || ''));
      if (fw) {
        this.floodWaitUntilMs = Date.now() + fw * 1000;
      }
      throw err;
    }
  }

  public async disconnect(revokeSession = false): Promise<TelegramAccountStatus> {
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
          phone_masked = NULL, account_display_name = NULL, account_username = NULL,
          last_connected_at = NULL, manual_disconnected = 1, account_telegram_id = NULL
        WHERE id = 1
      `).run();
      this.activeAccountTelegramId = null;
      logActivity(
        'security',
        'warning',
        'Telegram MTProto auth revoked. All stored conversations, summaries, AI Guide instructions, and memories remain permanently preserved in SQLite.'
      );
    } else {
      db.prepare('UPDATE telegram_session SET manual_disconnected = 1 WHERE id = 1').run();
      logActivity(
        'telegram',
        'info',
        'Disconnected Telegram MTProto client (encrypted session & all conversation memory preserved).'
      );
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
