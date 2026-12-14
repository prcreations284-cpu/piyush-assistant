import type { ContactRecord, MessageRecord, PendingQueueSummary } from '../types.ts';

export interface UnansweredBurst {
  contactId: string;
  latestIncomingMessage: MessageRecord;
  coveredMessageIds: string[];
  combinedIncomingText: string;
}

/**
 * Identifies unanswered incoming messages per contact without double-replying.
 * Groups consecutive trailing incoming messages from a contact that have no
 * subsequent owner/AI reply and haven't already been replied or skipped.
 */
export function identifyUnansweredIncomingBursts(messages: MessageRecord[]): UnansweredBurst[] {
  const byContact = new Map<string, MessageRecord[]>();

  for (const msg of messages) {
    const list = byContact.get(msg.contactId) || [];
    list.push(msg);
    byContact.set(msg.contactId, list);
  }

  const bursts: UnansweredBurst[] = [];

  for (const [contactId, thread] of byContact.entries()) {
    const sorted = [...thread].sort((a, b) => {
      const ta = new Date(a.createdAt).getTime();
      const tb = new Date(b.createdAt).getTime();
      if (ta !== tb) return ta - tb;
      return (a.telegramMessageId || 0) - (b.telegramMessageId || 0);
    });

    // Find the index of the latest outbound reply (ai or owner) that is sent or pending approval
    let lastReplyIndex = -1;
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      const m = sorted[i];
      if (
        (m.sender === 'ai' || m.sender === 'owner') &&
        (m.status === 'sent' || m.status === 'pending_approval')
      ) {
        lastReplyIndex = i;
        break;
      }
    }

    const trailingIncoming = sorted
      .slice(lastReplyIndex + 1)
      .filter(
        (m) =>
          m.sender === 'contact' &&
          m.processingStatus !== 'replied' &&
          m.processingStatus !== 'skipped'
      );

    if (trailingIncoming.length === 0) continue;

    const latestIncomingMessage = trailingIncoming[trailingIncoming.length - 1];
    const combinedIncomingText = trailingIncoming
      .map((m) => m.content.trim())
      .filter(Boolean)
      .join('\n');

    if (!combinedIncomingText) continue;

    bursts.push({
      contactId,
      latestIncomingMessage,
      coveredMessageIds: trailingIncoming.map((m) => m.id),
      combinedIncomingText,
    });
  }

  return bursts.sort(
    (a, b) =>
      new Date(a.latestIncomingMessage.createdAt).getTime() -
      new Date(b.latestIncomingMessage.createdAt).getTime()
  );
}

export function parseTelegramFloodWaitSeconds(errorMessage: string): number | null {
  if (!errorMessage) return null;
  const match =
    errorMessage.match(/FLOOD_WAIT[_\s]*(\d+)/i) ||
    errorMessage.match(/wait of (\d+) seconds/i) ||
    errorMessage.match(/retry after (\d+)s?/i);
  if (!match || !match[1]) return null;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(3600, Math.round(parsed));
}

export function calculateRetryDelayMs(attempts: number, floodWaitSeconds: number | null): number {
  if (floodWaitSeconds && floodWaitSeconds > 0) {
    return Math.min(3600, floodWaitSeconds + 2) * 1000;
  }
  const safeAttempts = Math.max(0, Math.round(attempts));
  const seconds = Math.min(300, 15 * Math.pow(2, safeAttempts));
  return seconds * 1000;
}

export function computePendingQueueSummary(
  contacts: ContactRecord[],
  messages: MessageRecord[]
): PendingQueueSummary {
  const bursts = identifyUnansweredIncomingBursts(messages);
  const incomingPendingCount = bursts.reduce((sum, b) => sum + b.coveredMessageIds.length, 0);
  const assistedDraftsCount = messages.filter(
    (m) => m.sender === 'ai' && m.status === 'pending_approval'
  ).length;
  const successfullyReplied = messages.filter(
    (m) =>
      (m.sender === 'contact' && m.processingStatus === 'replied') ||
      (m.sender === 'ai' && m.status === 'sent')
  ).length;
  const failedMessages = messages.filter((m) => m.processingStatus === 'failed').length;

  const contactsNeedingRepliesSet = new Set<string>(bursts.map((b) => b.contactId));
  for (const c of contacts) {
    if ((c.unreadCount || 0) > 0 && !c.manualTakeover && c.automationAllowed) {
      contactsNeedingRepliesSet.add(c.id);
    }
  }

  const unreadMessagesCount = contacts.reduce((sum, c) => sum + Math.max(0, c.unreadCount || 0), 0);

  return {
    pendingMessages: Math.max(incomingPendingCount, unreadMessagesCount) + assistedDraftsCount,
    conversationsNeedingReplies: contactsNeedingRepliesSet.size,
    successfullyReplied,
    failedMessages,
  };
}
