export type PersonaGender = 'male' | 'female' | 'neutral';
export type LanguagePreference = 'hindi' | 'english' | 'hinglish' | 'auto';
export type OperatingMode = 'manual' | 'assisted' | 'autonomous';

export type RelationshipCategory =
  | 'New Contact'
  | 'Acquaintance'
  | 'Friend'
  | 'Regular Contact'
  | 'Business Contact'
  | 'Potential Customer'
  | 'Existing Customer';

export type DecisionAction =
  | 'reply_immediately'
  | 'reply_delayed'
  | 'wait_for_context'
  | 'ignore'
  | 'ask_followup'
  | 'notify_admin'
  | 'request_approval'
  | 'transfer_manual';

export type TrainingScope = 'contact' | 'category' | 'global';

export type NavSection =
  | 'overview'
  | 'train-assistant'
  | 'telegram'
  | 'personality'
  | 'training'
  | 'contacts'
  | 'media'
  | 'products'
  | 'monitor';

export interface PersonalityConfig {
  id: number;
  personaName: string;
  gender: PersonaGender;
  language: LanguagePreference;
  formality: number;
  humour: number;
  emotionalTone: number;
  sentenceLength: 'short' | 'medium' | 'detailed';
  emojiFrequency: 'none' | 'minimal' | 'moderate';
  vocabularyNotes: string;
  conversationalBehaviour: string;
  professionalBehaviour: string;
  casualBehaviour: string;
  availabilityStatus: string;
  updatedAt: string;
}

export interface AutomationConfig {
  id: number;
  operatingMode: OperatingMode;
  emergencyStopped: boolean;
  defaultDelaySeconds: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  honestAiDisclosure: boolean;
  sensitiveTopicPause: boolean;
  maxRepliesPerHour: number;
  activeAiModel: string;
  aiBaseUrl: string;
  updatedAt: string;
}

export interface ContactRecord {
  id: string;
  telegramUserId: string;
  accountTelegramId?: string;
  conversationId?: string;
  chatType?: 'private' | 'group';
  displayName: string;
  username: string;
  phone: string;
  relationshipCategory: RelationshipCategory;
  languageOverride: LanguagePreference | 'inherit';
  automationAllowed: boolean;
  manualTakeover: boolean;
  customRuleAction: DecisionAction | 'auto';
  replyDelaySeconds: number;
  promotionalOptIn: boolean;
  lastPromotedAt: string | null;
  notes: string;
  lastMessageAt: string;
  flirtyModeEnabled: boolean;
  flirtIntensity: number;
  flirtResponseDelaySeconds: number;
  flirtUpdatedAt: string | null;
  personalityMode: 'normal' | 'custom';
  customPersonalityPrompt: string;
  salesModeEnabled: boolean;
  salesProductInstructions: string;
  salesUpdatedAt: string | null;
  avatarUrl: string | null;
  onlineStatus: 'online' | 'recently' | 'offline' | 'unknown';
  lastSeenAt: string | null;
  unreadCount: number;
  lastMessagePreview: string;
  aiGuideCount?: number;
}

export interface MemoryItem {
  id: string;
  contactId: string;
  memoryType:
    | 'hobby'
    | 'interest'
    | 'topic'
    | 'preference'
    | 'discussion'
    | 'pending_question'
    | 'personal_detail'
    | 'product_interest';
  content: string;
  source: 'conversation' | 'admin';
  createdAt: string;
  updatedAt: string;
}

export interface TrainingExample {
  id: string;
  exampleType: 'conversation_export' | 'qa_pair' | 'correction' | 'instruction' | 'writing_sample';
  inputText: string;
  originalAiReply: string | null;
  preferredReply: string;
  scope: TrainingScope;
  scopeTarget: string;
  approved: boolean;
  createdAt: string;
}

export interface VoiceClip {
  id: string;
  label: string;
  category:
    | 'Greetings'
    | 'Casual replies'
    | 'Thank-you messages'
    | 'General responses'
    | 'Business conversations'
    | 'Availability'
    | 'Custom recordings';
  situationalTags: string;
  transcript: string;
  genderMatch: PersonaGender | 'any';
  language: LanguagePreference;
  fileUrl: string;
  durationSeconds: number;
  createdAt: string;
}

export interface LinkResource {
  id: string;
  title: string;
  category:
    | 'Instagram'
    | 'Website'
    | 'Business page'
    | 'Google Drive'
    | 'Portfolio'
    | 'Product'
    | 'Booking'
    | 'Social media';
  url: string;
  description: string;
  triggerKeywords: string;
  approved: boolean;
  createdAt: string;
}

export interface ProductItem {
  id: string;
  name: string;
  imageUrl: string;
  description: string;
  price: string;
  website: string;
  purchaseLink: string;
  features: string;
  benefits: string;
  targetAudience: string;
  promotionalOffer: string;
  faqs: string;
  active: boolean;
  createdAt: string;
}

export interface WeeklyPromotionSettings {
  id: number;
  enabled: boolean;
  frequency: 'once_per_week' | 'biweekly' | 'monthly';
  preferredDay: string;
  preferredTime: string;
  selectedProductIds: string[];
  eligibleCategories: RelationshipCategory[];
  promotionMessageTemplate: string;
  updatedAt: string;
}

export interface PromotionHistoryItem {
  id: string;
  contactId: string;
  contactName: string;
  productId: string;
  productName: string;
  status: 'sent' | 'interested' | 'declined' | 'pending_approval';
  note: string;
  createdAt: string;
}

export interface MessageRecord {
  id: string;
  contactId: string;
  accountTelegramId?: string;
  conversationId?: string;
  direction?: 'incoming' | 'outgoing';
  sender: 'contact' | 'owner' | 'ai';
  content: string;
  messageType: 'text' | 'voice' | 'image' | 'document' | 'forwarded';
  mediaUrl: string | null;
  replyToMessageId: string | null;
  status: 'received' | 'sent' | 'pending_approval' | 'blocked';
  decisionAction: DecisionAction | null;
  decisionReason: string | null;
  detectedLanguage: string | null;
  matchedVoiceId: string | null;
  matchedLinkId: string | null;
  matchedProductId: string | null;
  telegramMessageId: number | null;
  readStatus: 'read' | 'unread';
  processingStatus: 'none' | 'pending' | 'processing' | 'replied' | 'failed' | 'skipped';
  processingError: string | null;
  replyAttempts: number;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  category: 'telegram' | 'ai_decision' | 'automation' | 'security' | 'promotion' | 'training';
  level: 'info' | 'warning' | 'alert';
  message: string;
  contactId: string | null;
  createdAt: string;
}

export interface TelegramAccountStatus {
  connected: boolean;
  authStep: 'disconnected' | 'awaiting_code' | 'awaiting_password' | 'connected';
  accountTelegramId?: string | null;
  phoneMasked: string | null;
  accountDisplayName: string | null;
  accountUsername: string | null;
  sessionStoredEncrypted: boolean;
  lastConnectedAt: string | null;
  protocol: string;
  errorMessage: string | null;
}

export interface PendingQueueItem {
  id: string;
  contact_id: string;
  contact_name: string;
  relationship_category: RelationshipCategory;
  content: string;
  decision_reason: string | null;
  detected_language: string | null;
  created_at: string;
}

export interface DashboardPayload {
  telegram: TelegramAccountStatus;
  automation: AutomationConfig;
  personality: PersonalityConfig;
  metrics: {
    totalConversations: number;
    activeContacts: number;
    messagesReceived: number;
    messagesSent: number;
    pendingApprovals: number;
    weeklyPromotionsSent: number;
  };
  recentMessages: MessageRecord[];
  pendingQueue: PendingQueueItem[];
  pendingSummary?: PendingQueueSummary;
  activityLogs: ActivityLog[];
  contacts: ContactRecord[];
  trainingInstructionsCount?: number;
}

export interface TrainingInstruction {
  id: string;
  instruction: string;
  category: 'personality' | 'style' | 'behaviour' | 'boundary' | 'example';
  active: boolean;
  sourceMessageId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  extractedInstructionIds: string[];
  createdAt: string;
}

export interface ContactAiInstruction {
  id: string;
  contactId: string;
  instruction: string;
  category: 'tone' | 'boundary' | 'sales' | 'topic' | 'general';
  active: boolean;
  sourceMessageId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContactAiGuideMessage {
  id: string;
  contactId: string;
  role: 'user' | 'assistant';
  content: string;
  extractedInstructionIds: string[];
  createdAt: string;
}

export interface PendingQueueSummary {
  pendingMessages: number;
  conversationsNeedingReplies: number;
  successfullyReplied: number;
  failedMessages: number;
}

export interface PortalAuthStatus {
  authEnabled: boolean;
  authenticated: boolean;
  username: string | null;
}

export interface TelegramSyncResult {
  syncedDialogs: number;
  syncedMessages: number;
  processedReplies: number;
  queuedPendingApproval: number;
  failedReplies: number;
  floodWaitSeconds: number | null;
}

export interface ConversationSummaryRecord {
  contactId: string;
  summary: string;
  ongoingTopics: string[];
  openCommitments: string[];
  lastSummarizedMessageId: string | null;
  summarizedMessageCount: number;
  updatedAt: string;
}

export interface DatabaseBackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DatabaseStorageInfo {
  dbPath: string;
  backupDir: string;
  dbSizeBytes: number;
  totalContacts: number;
  totalMessages: number;
  totalMemories: number;
  totalSummaries: number;
  backups: DatabaseBackupInfo[];
}

