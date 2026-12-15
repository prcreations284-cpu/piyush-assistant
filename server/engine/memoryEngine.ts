import type {
  ContactRecord,
  ConversationSummaryRecord,
  MemoryItem,
  MessageRecord,
} from '../types.ts';

export interface ExtractedMemoryCandidate {
  memoryType: MemoryItem['memoryType'];
  content: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'any', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old',
  'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too', 'use', 'that',
  'this', 'with', 'from', 'they', 'will', 'have', 'what', 'when', 'your', 'about', 'just',
  'like', 'more', 'some', 'very', 'been', 'were', 'then', 'them', 'also', 'here', 'there',
  'kya', 'hai', 'hain', 'hoon', 'hun', 'ho', 'mein', 'mai', 'main', 'tum', 'aap', 'aur',
  'nahi', 'nahin', 'haan', 'han', 'theek', 'thik', 'accha', 'achha', 'yaar', 'bhai', 'bhi',
  'kar', 'karo', 'kiya', 'karna', 'kaise', 'kaisi', 'kahan', 'kab', 'kyu', 'kyun', 'koi',
  'kuch', 'abhi', 'kal', 'aaj', 'batao', 'bolo', 'please', 'hello', 'hey', 'hii', 'thanks',
]);

function normalizeTextForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDuplicateOrNearDuplicateMemory(
  existingMemories: Array<Pick<MemoryItem, 'content'>>,
  candidateContent: string
): boolean {
  const normCandidate = normalizeTextForCompare(candidateContent);
  if (!normCandidate || normCandidate.length < 4) return true;

  for (const mem of existingMemories) {
    const normExisting = normalizeTextForCompare(mem.content);
    if (!normExisting) continue;
    if (normExisting === normCandidate) return true;
    if (
      normCandidate.length >= 12 &&
      normExisting.length >= 12 &&
      (normExisting.includes(normCandidate) || normCandidate.includes(normExisting))
    ) {
      return true;
    }
  }
  return false;
}

function cleanSnippet(raw: string, maxLen = 120): string {
  const cleaned = raw.replace(/\s+/g, ' ').replace(/^[,\-:\s]+|[,\-:\s]+$/g, '').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

/**
 * Deterministically extracts important personal facts, preferences, declines, interests,
 * and promises from a message so permanent memory works even without an LLM call or during offline sync.
 */
export function extractStructuredFactsFromMessage(
  text: string,
  sender: MessageRecord['sender']
): ExtractedMemoryCandidate[] {
  const raw = text.trim();
  if (!raw || raw.length < 4) return [];

  const results: ExtractedMemoryCandidate[] = [];
  const pushFact = (memoryType: MemoryItem['memoryType'], content: string) => {
    const clean = cleanSnippet(content, 160);
    if (clean.length >= 6 && !isDuplicateOrNearDuplicateMemory(results, clean)) {
      results.push({ memoryType, content: clean });
    }
  };

  if (sender === 'contact') {
    // 1. Birthday / special dates
    const bdayMatch =
      raw.match(
        /\b(?:my|mera|meri)?\s*birthday\s+(?:is\s+(?:on\s+)?|on\s+|hai\s+)?([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+(?:\s+[0-9]{2,4})?|[A-Za-z]+\s+[0-9]{1,2}(?:st|nd|rd|th)?|[0-9]{1,2}[\/-][0-9]{1,2}(?:[\/-][0-9]{2,4})?)/i
      ) ||
      raw.match(
        /\b([0-9]{1,2}(?:st|nd|rd|th)?\s+(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec))\s+(?:ko|is)?\s*(?:my|mera)?\s*birthday/i
      );
    if (bdayMatch?.[1]) {
      pushFact('personal_detail', `Birthday is on ${bdayMatch[1].trim()}.`);
    }

    // 2. Name / preferred name
    const nameMatch =
      raw.match(/\b(?:[Mm]y name is|[Cc]all me|[Ii] am|[Ii]'m|[Mm]era naam)\s+([A-Z][a-zA-Z]{1,24}(?:\s+[A-Z][a-zA-Z]{1,24})?)/) ||
      raw.match(/\b(?:my name is|mera naam)\s+([a-zA-Z]{2,24}(?:\s+[a-zA-Z]{2,24})?)(?:\s+(?:hai|h)\b|[.,!?]|$)/i);
    if (nameMatch?.[1]) {
      const candidateName = nameMatch[1].trim();
      if (!STOP_WORDS.has(candidateName.toLowerCase())) {
        pushFact('personal_detail', `Name / preferred name: ${candidateName}.`);
      }
    }

    // 3. Location / city
    const cityMatch =
      raw.match(/\b(?:i live in|i'm from|i am from|living in|based in)\s+([A-Za-z][A-Za-z\s]{1,30}?)(?:[.,!?]|$)/i) ||
      raw.match(/\b(?:main|mai)\s+([A-Za-z][A-Za-z\s]{1,25}?)\s+(?:se hoon|se hun|mein rehta|mein rehti)\b/i);
    if (cityMatch?.[1]) {
      pushFact('personal_detail', `Based in / from ${cityMatch[1].trim()}.`);
    }

    // 4. Not interested / dislikes / boundaries
    const declineMatch =
      raw.match(/\b(?:not interested in|don't want|do not want|don't like|do not like|dislike|hate|stop sending|no more)\s+([^.!?\n]{3,80})/i) ||
      raw.match(/\bmujhe\s+([^.!?\n]{3,60}?)\s+(?:nahi chahiye|pasand nahi|mat bhejo)/i);
    if (declineMatch?.[1]) {
      pushFact('preference', `Dislikes / declined: ${declineMatch[1].trim()}.`);
    }

    // 5. Likes / interests / product curiosity
    const interestMatch =
      raw.match(/\b(?:i really like|i love|interested in|looking for|want to buy|tell me more about)\s+([^.!?\n]{3,80})/i) ||
      raw.match(/\bmujhe\s+([^.!?\n]{3,60}?)\s+(?:bahut pasand hai|pasand hai|chahiye)/i);
    if (interestMatch?.[1] && !/not interested/i.test(raw)) {
      const topic = interestMatch[1].trim();
      const isProduct = /\b(?:product|serum|kit|cream|course|plan|package|price|advisory|offer|skincare|bottle)\b/i.test(raw);
      pushFact(isProduct ? 'product_interest' : 'interest', `Interested in ${topic}.`);
    }

    // 6. Explicit follow-up / pending question or request
    const questionClause = raw.match(/([^.!?\n]{8,140}\?)/);
    const questionText = (questionClause?.[1] || raw).trim();
    if (
      questionText.includes('?') &&
      questionText.length >= 12 &&
      /\b(?:price|cost|kitna|kitne|when|kab|link|details|discount|offer|deliver|available|free|milenge|bhejoge|bhejogi)\b/i.test(questionText)
    ) {
      pushFact('pending_question', `Asked: "${cleanSnippet(questionText, 110)}"`);
    }
  } else {
    // Outgoing AI or owner commitments/promises
    const commitmentMatch = raw.match(
      /\b(?:i will|i'll|main\s+.*?\s*(?:bhej|check|bata|kar)\s*(?:dungi|dunga|rahi hoon|raha hoon)|kal\s+batati|kal\s+bhej|remind|promise|share kar dungi)\b/i
    );
    if (commitmentMatch && raw.length >= 12) {
      pushFact('discussion', `Committed in chat: "${cleanSnippet(raw, 115)}"`);
    }
  }

  return results;
}

export function extractTopicTokens(text: string): string[] {
  const words = normalizeTextForCompare(text)
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

/**
 * Splits a thread into a large recent window (default 24 messages) plus keyword-matched
 * relevant messages from earlier in history so the AI never forgets older discussions.
 */
export function findRelevantOlderMessages(
  allMessages: MessageRecord[],
  incomingText: string,
  recentWindowCount = 24,
  maxMatches = 8
): {
  recentMessages: MessageRecord[];
  recalledOlderMessages: MessageRecord[];
} {
  const sorted = [...allMessages].sort((a, b) => {
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    if (ta !== tb) return ta - tb;
    return (a.telegramMessageId || 0) - (b.telegramMessageId || 0);
  });

  if (sorted.length <= recentWindowCount) {
    return { recentMessages: sorted, recalledOlderMessages: [] };
  }

  const splitIndex = sorted.length - recentWindowCount;
  const older = sorted.slice(0, splitIndex);
  const recentMessages = sorted.slice(splitIndex);

  const queryTokens = extractTopicTokens(incomingText);
  if (queryTokens.length === 0) {
    // Fallback: include a couple of earliest milestone messages + none noisy
    return {
      recentMessages,
      recalledOlderMessages: older.slice(-Math.min(3, maxMatches)),
    };
  }

  const scored = older
    .map((msg, idx) => {
      const msgTokens = new Set(extractTopicTokens(msg.content));
      let overlap = 0;
      for (const t of queryTokens) {
        if (msgTokens.has(t)) overlap += 1;
      }
      if (overlap === 0) return null;
      return { msg, idx, score: overlap };
    })
    .filter((entry): entry is { msg: MessageRecord; idx: number; score: number } => entry !== null)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.idx - a.idx))
    .slice(0, maxMatches)
    .sort((a, b) => a.idx - b.idx)
    .map((entry) => entry.msg);

  return {
    recentMessages,
    recalledOlderMessages: scored,
  };
}

export function buildDeterministicConversationSummary(params: {
  contact: ContactRecord;
  messages: MessageRecord[];
  memories: MemoryItem[];
  existingSummary?: ConversationSummaryRecord | null;
}): ConversationSummaryRecord {
  const { contact, messages, memories, existingSummary } = params;
  const sorted = [...messages].sort((a, b) => {
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    if (ta !== tb) return ta - tb;
    return (a.telegramMessageId || 0) - (b.telegramMessageId || 0);
  });

  const now = new Date().toISOString();
  if (sorted.length === 0) {
    return (
      existingSummary || {
        contactId: contact.id,
        summary: `No chat messages recorded yet with ${contact.displayName}.`,
        ongoingTopics: [],
        openCommitments: [],
        lastSummarizedMessageId: null,
        summarizedMessageCount: 0,
        updatedAt: now,
      }
    );
  }

  const incomingCount = sorted.filter((m) => m.sender === 'contact').length;
  const outgoingCount = sorted.length - incomingCount;

  // Derive ongoing topics from memories and most recent conversation turns
  const ongoingTopicsSet = new Set<string>();
  for (const mem of memories.slice(0, 6)) {
    if (mem.memoryType === 'product_interest' || mem.memoryType === 'interest' || mem.memoryType === 'topic' || mem.memoryType === 'discussion') {
      ongoingTopicsSet.add(cleanSnippet(mem.content, 90));
    }
  }
  for (const m of sorted.slice(-6)) {
    if (m.sender === 'contact' && m.content.trim().length >= 8) {
      ongoingTopicsSet.add(cleanSnippet(m.content, 85));
    }
  }
  const ongoingTopics = Array.from(ongoingTopicsSet).slice(0, 5);

  // Derive open commitments: unanswered trailing contact questions + explicit pending_question memories + latest promises
  const openCommitmentsSet = new Set<string>();
  for (const mem of memories) {
    if (mem.memoryType === 'pending_question') {
      openCommitmentsSet.add(cleanSnippet(mem.content, 100));
    }
  }

  let lastReplyIdx = -1;
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (sorted[i].sender !== 'contact' && sorted[i].status === 'sent') {
      lastReplyIdx = i;
      break;
    }
  }
  for (const m of sorted.slice(lastReplyIdx + 1)) {
    if (m.sender === 'contact' && (m.content.includes('?') || m.processingStatus === 'pending')) {
      openCommitmentsSet.add(`Unanswered from ${contact.displayName}: "${cleanSnippet(m.content, 90)}"`);
    }
  }

  const latestReply = [...sorted].reverse().find((m) => m.sender !== 'contact' && m.status === 'sent');
  if (
    latestReply &&
    /\b(?:check karke|dekh ke batat|kal |soon|bhej dungi|follow up|will send|i'll check)\b/i.test(
      latestReply.content
    )
  ) {
    openCommitmentsSet.add(`Assistant follow-up promised: "${cleanSnippet(latestReply.content, 90)}"`);
  }

  const openCommitments = Array.from(openCommitmentsSet).slice(0, 5);

  const personalFacts = memories
    .filter((m) => m.memoryType === 'personal_detail' || m.memoryType === 'preference')
    .slice(0, 4)
    .map((m) => cleanSnippet(m.content, 80));

  const lastMessage = sorted[sorted.length - 1];
  const lastSpeaker =
    lastMessage.sender === 'contact'
      ? contact.displayName
      : lastMessage.sender === 'owner'
        ? 'Owner'
        : 'Assistant';

  const parts: string[] = [
    `${contact.displayName} (${contact.relationshipCategory}, ${contact.chatType} chat): ${sorted.length} saved messages (${incomingCount} incoming, ${outgoingCount} outgoing).`,
  ];
  if (personalFacts.length > 0) {
    parts.push(`Known details/preferences: ${personalFacts.join(' | ')}.`);
  }
  if (ongoingTopics.length > 0) {
    parts.push(`Recent topics: ${ongoingTopics.slice(0, 3).join('; ')}.`);
  }
  parts.push(
    `Last message (${lastSpeaker}): "${cleanSnippet(lastMessage.content, 110)}".`
  );

  return {
    contactId: contact.id,
    summary: parts.join(' '),
    ongoingTopics,
    openCommitments,
    lastSummarizedMessageId: lastMessage.id,
    summarizedMessageCount: sorted.length,
    updatedAt: now,
  };
}
