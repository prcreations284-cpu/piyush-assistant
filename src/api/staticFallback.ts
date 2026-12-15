import type {
  AutomationConfig,
  ContactAiGuideMessage,
  ContactAiInstruction,
  ContactRecord,
  ConversationSummaryRecord,
  DashboardPayload,
  LinkResource,
  MemoryItem,
  MessageRecord,
  PendingQueueSummary,
  PersonalityConfig,
  ProductItem,
  PromotionHistoryItem,
  TrainingChatMessage,
  TrainingExample,
  TrainingInstruction,
  VoiceClip,
  WeeklyPromotionSettings,
} from '../types';

const STORAGE_KEY = 'personal_ai_static_preview_v3';

export interface StaticStore {
  personality: PersonalityConfig;
  automation: AutomationConfig;
  contacts: ContactRecord[];
  memories: MemoryItem[];
  summaries: ConversationSummaryRecord[];
  training: TrainingExample[];
  trainingInstructions: TrainingInstruction[];
  trainingChatMessages: TrainingChatMessage[];
  contactAiInstructions: ContactAiInstruction[];
  contactAiGuideMessages: ContactAiGuideMessage[];
  voices: VoiceClip[];
  links: LinkResource[];
  products: ProductItem[];
  promotionSettings: WeeklyPromotionSettings;
  promotionHistory: PromotionHistoryItem[];
  messages: MessageRecord[];
  activityLogs: DashboardPayload['activityLogs'];
}

function createInitialStore(): StaticStore {
  const now = new Date().toISOString();
  const t1 = new Date(Date.now() - 1000 * 60 * 14).toISOString();
  const t2 = new Date(Date.now() - 1000 * 60 * 48).toISOString();
  const t3 = new Date(Date.now() - 1000 * 60 * 130).toISOString();
  const t4 = new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString();
  const t5 = new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString();

  return {
    personality: {
      id: 1,
      personaName: 'Sakshi',
      gender: 'female',
      language: 'hinglish',
      formality: 3,
      humour: 7,
      emotionalTone: 8,
      sentenceLength: 'short',
      emojiFrequency: 'minimal',
      vocabularyNotes:
        'Natural Indian WhatsApp Hinglish: "Haan samajh gayi", "Achhaaa", "Arey sach mein?", "Phir kya hua?", "Achha baba", "Ruko batati hoon". Allowed emojis ONLY: 😂 ❤️ 😢 💔 👍 — at most 1 emoji once in every 10 messages.',
      conversationalBehaviour:
        'Fictional Indian Hinglish persona living in Delhi NCR and working as a massage therapist at a spa serving male clients. Financially independent, supporting an elderly mother and a father with paralysis. Keeps workplace name/location private.',
      professionalBehaviour:
        'Polite, respectful, and firm with inappropriate behaviour. Explains legitimate online services and transparent pricing honestly without inventing spa names, locations, or paid services.',
      casualBehaviour:
        'Natural WhatsApp Hinglish, warm, relatable, and lightly teasing. Uses ONLY 😂 ❤️ 😢 💔 👍 at most once in every 10 messages.',
      availabilityStatus:
        'Massage therapist in Delhi NCR; replies warmly between sessions and whenever free while keeping workplace details private.',
      updatedAt: now,
    },
    automation: {
      id: 1,
      operatingMode: 'assisted',
      emergencyStopped: false,
      defaultDelaySeconds: 8,
      quietHoursEnabled: true,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:30',
      honestAiDisclosure: true,
      sensitiveTopicPause: true,
      maxRepliesPerHour: 30,
      activeAiModel: 'meta/llama-3.1-8b-instruct',
      aiBaseUrl: 'https://integrate.api.nvidia.com/v1',
      updatedAt: now,
    },
    contacts: [
      {
        id: 'c-rohan',
        telegramUserId: 'tg_8820141',
        displayName: 'Rohan Sharma',
        username: '@rohansharma',
        phone: '+91 98*** **410',
        relationshipCategory: 'Friend',
        languageOverride: 'hinglish',
        automationAllowed: true,
        manualTakeover: false,
        customRuleAction: 'auto',
        replyDelaySeconds: 5,
        promotionalOptIn: true,
        lastPromotedAt: null,
        notes: 'College friend, enjoys morning strength workouts and tech gadgets.',
        lastMessageAt: t1,
        flirtyModeEnabled: false,
        flirtIntensity: 30,
        flirtResponseDelaySeconds: 15,
        flirtUpdatedAt: null,
        personalityMode: 'normal',
        customPersonalityPrompt: '',
        salesModeEnabled: false,
        salesProductInstructions: '',
        salesUpdatedAt: null,
        avatarUrl: null,
        onlineStatus: 'online',
        lastSeenAt: t1,
        unreadCount: 1,
        lastMessagePreview: 'Bhai Sunday morning run ke baad protein shake ya coffee pe milte hain?',
        aiGuideCount: 0,
      },
      {
        id: 'c-ananya',
        telegramUserId: 'tg_4419205',
        displayName: 'Ananya Verma',
        username: '@ananyaverma',
        phone: '+91 99*** **218',
        relationshipCategory: 'Potential Customer',
        languageOverride: 'english',
        automationAllowed: true,
        manualTakeover: false,
        customRuleAction: 'request_approval',
        replyDelaySeconds: 10,
        promotionalOptIn: true,
        lastPromotedAt: null,
        notes: 'Asked about Vitamin C skincare routine and morning serum pricing.',
        lastMessageAt: t2,
        flirtyModeEnabled: false,
        flirtIntensity: 30,
        flirtResponseDelaySeconds: 15,
        flirtUpdatedAt: null,
        personalityMode: 'normal',
        customPersonalityPrompt: '',
        salesModeEnabled: false,
        salesProductInstructions: '',
        salesUpdatedAt: null,
        avatarUrl: null,
        onlineStatus: 'recently',
        lastSeenAt: t2,
        unreadCount: 0,
        lastMessagePreview:
          'Hi Ananya! Yes, the Aura Vitamin C Radiance Serum (INR 1,499) is completely fragrance-free...',
        aiGuideCount: 0,
      },
      {
        id: 'c-vikram',
        telegramUserId: 'tg_1904412',
        displayName: 'Vikram Patel',
        username: '@vikrampatel_biz',
        phone: '+91 97*** **883',
        relationshipCategory: 'Business Contact',
        languageOverride: 'english',
        automationAllowed: true,
        manualTakeover: false,
        customRuleAction: 'auto',
        replyDelaySeconds: 12,
        promotionalOptIn: true,
        lastPromotedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 9).toISOString(),
        notes: 'Founder of Patel Logistics; evaluating 1:1 growth advisory.',
        lastMessageAt: t3,
        flirtyModeEnabled: false,
        flirtIntensity: 30,
        flirtResponseDelaySeconds: 15,
        flirtUpdatedAt: null,
        personalityMode: 'normal',
        customPersonalityPrompt: '',
        salesModeEnabled: false,
        salesProductInstructions: '',
        salesUpdatedAt: null,
        avatarUrl: null,
        onlineStatus: 'offline',
        lastSeenAt: t3,
        unreadCount: 0,
        lastMessagePreview: 'Asked for available slots next Tuesday.',
        aiGuideCount: 0,
      },
      {
        id: 'c-meera',
        telegramUserId: 'tg_6732190',
        displayName: 'Meera Joshi',
        username: '@meerajoshi',
        phone: '+91 96*** **109',
        relationshipCategory: 'Existing Customer',
        languageOverride: 'hindi',
        automationAllowed: true,
        manualTakeover: false,
        customRuleAction: 'auto',
        replyDelaySeconds: 6,
        promotionalOptIn: false,
        lastPromotedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 12).toISOString(),
        notes: 'Purchased hydration kit last month; prefers polite Hindi.',
        lastMessageAt: t4,
        flirtyModeEnabled: false,
        flirtIntensity: 30,
        flirtResponseDelaySeconds: 15,
        flirtUpdatedAt: null,
        personalityMode: 'normal',
        customPersonalityPrompt: '',
        salesModeEnabled: false,
        salesProductInstructions: '',
        salesUpdatedAt: null,
        avatarUrl: null,
        onlineStatus: 'recently',
        lastSeenAt: t4,
        unreadCount: 0,
        lastMessagePreview: 'Purchased hydration kit last month; prefers polite Hindi.',
        aiGuideCount: 0,
      },
      {
        id: 'c-kabir',
        telegramUserId: 'tg_3390112',
        displayName: 'Kabir Nair',
        username: '@kabir_nair',
        phone: '+91 91*** **772',
        relationshipCategory: 'Acquaintance',
        languageOverride: 'auto',
        automationAllowed: false,
        manualTakeover: true,
        customRuleAction: 'transfer_manual',
        replyDelaySeconds: 0,
        promotionalOptIn: false,
        lastPromotedAt: null,
        notes: 'Paused for manual handling during sensitive family update.',
        lastMessageAt: t5,
        flirtyModeEnabled: false,
        flirtIntensity: 30,
        flirtResponseDelaySeconds: 15,
        flirtUpdatedAt: null,
        personalityMode: 'normal',
        customPersonalityPrompt: '',
        salesModeEnabled: false,
        salesProductInstructions: '',
        salesUpdatedAt: null,
        avatarUrl: null,
        onlineStatus: 'offline',
        lastSeenAt: t5,
        unreadCount: 0,
        lastMessagePreview: 'Paused for manual handling during sensitive family update.',
        aiGuideCount: 0,
      },
    ],
    memories: [
      {
        id: 'm-1',
        contactId: 'c-rohan',
        memoryType: 'hobby',
        content: 'Follows 5-day strength & mobility training routine at 6:30 AM.',
        source: 'conversation',
        createdAt: t1,
        updatedAt: t1,
      },
      {
        id: 'm-3',
        contactId: 'c-ananya',
        memoryType: 'product_interest',
        content: 'Interested in Aura Vitamin C Serum for sensitive skin without fragrance.',
        source: 'conversation',
        createdAt: t2,
        updatedAt: t2,
      },
    ],
    summaries: [],
    training: [
      {
        id: 'tr-1',
        exampleType: 'correction',
        inputText: 'Bhai weekend pe gym plan banate hain?',
        originalAiReply: 'Okay, I will check my schedule and inform you.',
        preferredReply: 'Haan bhai, dekh ke batata hoon — Saturday morning slot mostly free hai.',
        scope: 'category',
        scopeTarget: 'Friend',
        approved: true,
        createdAt: now,
      },
    ],
    trainingInstructions: [],
    trainingChatMessages: [
      {
        id: 'tc-welcome',
        role: 'assistant',
        content:
          'Hi! Main Sakshi hoon. Mujhse normal ChatGPT ki tarah baat karke batao mujhe kaise baat karni chahiye!',
        extractedInstructionIds: [],
        createdAt: now,
      },
    ],
    contactAiInstructions: [],
    contactAiGuideMessages: [],
    voices: [
      {
        id: 'v-1',
        label: 'Quick Hinglish Greeting',
        category: 'Greetings',
        situationalTags: 'hey, hi, hello, namaste, kya haal',
        transcript: 'Haan ji, kaise ho? Main abhi thoda busy tha, batao kya update hai.',
        genderMatch: 'male',
        language: 'hinglish',
        fileUrl: '',
        durationSeconds: 6,
        createdAt: now,
      },
    ],
    links: [
      {
        id: 'l-1',
        title: 'Strategy Call Booking Calendar',
        category: 'Booking',
        url: 'https://cal.example.com/aarav-advisory',
        description: '30-minute consultation booking link for business enquiries.',
        triggerKeywords: 'book, schedule, meeting, call, advisory, consult',
        approved: true,
        createdAt: now,
      },
      {
        id: 'l-2',
        title: 'Aura Skincare Catalog & Store',
        category: 'Product',
        url: 'https://store.example.com/aura-skincare',
        description: 'Official product specifications, ingredients, and checkout page.',
        triggerKeywords: 'serum, skincare, vitamin c, aura, buy, price',
        approved: true,
        createdAt: now,
      },
    ],
    products: [
      {
        id: 'p-1',
        name: 'Aura Vitamin C Radiance Serum (30ml)',
        imageUrl: '/src/assets/images/product_skincare_serum_1797060147346.jpg',
        description: 'Fragrance-free 15% L-Ascorbic Acid + Ferulic daily antioxidant serum.',
        price: 'INR 1,499',
        website: 'https://store.example.com/aura-skincare',
        purchaseLink: 'https://store.example.com/aura-skincare/vitamin-c-serum',
        features: '15% stabilized Vitamin C, Ferulic Acid, Hyaluronic hydration base',
        benefits: 'Brightens uneven tone without stickiness',
        targetAudience: 'Skincare enthusiasts and sensitive-skin buyers',
        promotionalOffer: '15% off first bottle with code GLOW15 (valid this week)',
        faqs: 'Q: Suitable for sensitive skin? A: Yes, fragrance-free.',
        active: true,
        createdAt: now,
      },
      {
        id: 'p-2',
        name: 'Kinetic Smart Hydration & Mobility Kit',
        imageUrl: '/src/assets/images/product_fitness_guide_1797060148737.jpg',
        description: 'UV-C self-cleaning insulated bottle paired with 3-tier fabric resistance bands.',
        price: 'INR 2,899',
        website: 'https://store.example.com/kinetic-kit',
        purchaseLink: 'https://store.example.com/kinetic-kit/checkout',
        features: '750ml matte insulated bottle, USB-C UV-C cap, fabric loop bands',
        benefits: 'Keeps water cold 24h and supports full-body warmups anywhere',
        targetAudience: 'Regular gym-goers, runners, and travelers',
        promotionalOffer: 'Free travel pouch included for orders placed before Sunday',
        faqs: 'Q: Battery life? A: Up to 30 days per charge.',
        active: true,
        createdAt: now,
      },
      {
        id: 'p-3',
        name: 'Executive AI Workflow Advisory Session',
        imageUrl: '/src/assets/images/product_advisory_desk_1797060149790.jpg',
        description: '1:1 60-minute systems architecture and workflow automation blueprint.',
        price: 'INR 6,500',
        website: 'https://aaravmehta.example.com/advisory',
        purchaseLink: 'https://cal.example.com/aarav-advisory',
        features: '60-min live audit, written roadmap, 7-day async follow-up',
        benefits: 'Identifies high-ROI automation without disrupting client relationships',
        targetAudience: 'Founders, agency owners, and operations leads',
        promotionalOffer: 'Complimentary 15-min discovery check before booking',
        faqs: 'Q: Custom bots? A: Tailored architecture advisory.',
        active: true,
        createdAt: now,
      },
    ],
    promotionSettings: {
      id: 1,
      enabled: true,
      frequency: 'once_per_week',
      preferredDay: 'Wednesday',
      preferredTime: '11:00',
      selectedProductIds: ['p-1', 'p-2', 'p-3'],
      eligibleCategories: ['Friend', 'Regular Contact', 'Business Contact', 'Potential Customer'],
      promotionMessageTemplate:
        'Quick transparent share in case this helps with what we discussed recently: {{product_name}} ({{price}}). {{offer}} Details: {{link}}',
      updatedAt: now,
    },
    promotionHistory: [
      {
        id: 'ph-1',
        contactId: 'c-vikram',
        contactName: 'Vikram Patel',
        productId: 'p-3',
        productName: 'Executive AI Workflow Advisory Session',
        status: 'interested',
        note: 'Asked for available slots next Tuesday.',
        createdAt: t3,
      },
    ],
    messages: [
      {
        id: 'msg-1',
        contactId: 'c-rohan',
        sender: 'contact',
        content: 'Bhai Sunday morning run ke baad protein shake ya coffee pe milte hain?',
        messageType: 'text',
        mediaUrl: null,
        replyToMessageId: null,
        status: 'received',
        decisionAction: null,
        decisionReason: null,
        detectedLanguage: 'hinglish',
        matchedVoiceId: null,
        matchedLinkId: null,
        matchedProductId: null,
        telegramMessageId: null,
        readStatus: 'unread',
        processingStatus: 'pending',
        processingError: null,
        replyAttempts: 0,
        createdAt: t1,
      },
      {
        id: 'msg-4',
        contactId: 'c-ananya',
        sender: 'ai',
        content:
          'Hi Ananya! Yes, the Aura Vitamin C Radiance Serum (INR 1,499) is completely fragrance-free and pH-balanced for sensitive skin. The 15% offer is active this week with code GLOW15.',
        messageType: 'text',
        mediaUrl: null,
        replyToMessageId: null,
        status: 'pending_approval',
        decisionAction: 'request_approval',
        decisionReason: 'Potential Customer enquiry matched Product #p-1; queued for Assisted Mode approval.',
        detectedLanguage: 'english',
        matchedVoiceId: null,
        matchedLinkId: 'l-2',
        matchedProductId: 'p-1',
        telegramMessageId: null,
        readStatus: 'read',
        processingStatus: 'pending',
        processingError: null,
        replyAttempts: 0,
        createdAt: t2,
      },
    ],
    activityLogs: [
      {
        id: 'log-1',
        category: 'telegram',
        level: 'info',
        message: 'Static preview mode active — start the Node.js server (npm start) for live MTProto & NVIDIA NIM AI.',
        contactId: null,
        createdAt: now,
      },
    ],
  };
}

export function loadStaticStore(): StaticStore {
  const initial = createInitialStore();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StaticStore> | null;
      if (parsed && typeof parsed === 'object') {
        const contactAiInstructions = Array.isArray(parsed.contactAiInstructions)
          ? parsed.contactAiInstructions
          : initial.contactAiInstructions;

        const contacts = Array.isArray(parsed.contacts)
          ? parsed.contacts.map((c) => ({
              ...c,
              flirtyModeEnabled: Boolean(c.flirtyModeEnabled),
              flirtIntensity:
                typeof c.flirtIntensity === 'number'
                  ? Math.min(100, Math.max(30, Math.round(c.flirtIntensity)))
                  : 30,
              flirtResponseDelaySeconds:
                typeof c.flirtResponseDelaySeconds === 'number'
                  ? Math.max(15, Math.round(c.flirtResponseDelaySeconds))
                  : 15,
              flirtUpdatedAt: c.flirtUpdatedAt || null,
              personalityMode: (c.personalityMode === 'custom' ? 'custom' : 'normal') as 'normal' | 'custom',
              customPersonalityPrompt: c.customPersonalityPrompt || '',
              salesModeEnabled: Boolean(c.salesModeEnabled),
              salesProductInstructions: c.salesProductInstructions || '',
              salesUpdatedAt: c.salesUpdatedAt || null,
              avatarUrl: c.avatarUrl ?? null,
              onlineStatus: c.onlineStatus || 'unknown',
              lastSeenAt: c.lastSeenAt ?? null,
              unreadCount: typeof c.unreadCount === 'number' ? c.unreadCount : 0,
              lastMessagePreview: c.lastMessagePreview || '',
              aiGuideCount: contactAiInstructions.filter((i) => i.contactId === c.id && i.active).length,
            }))
          : initial.contacts;

        const messages = Array.isArray(parsed.messages)
          ? parsed.messages.map((m) => ({
              ...m,
              telegramMessageId: m.telegramMessageId ?? null,
              readStatus: (m.readStatus === 'unread' ? 'unread' : 'read') as 'read' | 'unread',
              processingStatus: m.processingStatus || 'none',
              processingError: m.processingError ?? null,
              replyAttempts: typeof m.replyAttempts === 'number' ? m.replyAttempts : 0,
            }))
          : initial.messages;

        return {
          ...initial,
          ...parsed,
          personality: {
            ...initial.personality,
            ...(parsed.personality || {}),
            personaName: parsed.personality?.personaName || initial.personality.personaName,
          },
          automation: {
            ...initial.automation,
            ...(parsed.automation || {}),
          },
          promotionSettings: {
            ...initial.promotionSettings,
            ...(parsed.promotionSettings || {}),
          },
          contacts,
          memories: Array.isArray(parsed.memories) ? parsed.memories : initial.memories,
          summaries: Array.isArray(parsed.summaries) ? parsed.summaries : initial.summaries,
          training: Array.isArray(parsed.training) ? parsed.training : initial.training,
          trainingInstructions: Array.isArray(parsed.trainingInstructions)
            ? parsed.trainingInstructions
            : initial.trainingInstructions,
          trainingChatMessages: Array.isArray(parsed.trainingChatMessages)
            ? parsed.trainingChatMessages
            : initial.trainingChatMessages,
          contactAiInstructions,
          contactAiGuideMessages: Array.isArray(parsed.contactAiGuideMessages)
            ? parsed.contactAiGuideMessages
            : initial.contactAiGuideMessages,
          voices: Array.isArray(parsed.voices) ? parsed.voices : initial.voices,
          links: Array.isArray(parsed.links) ? parsed.links : initial.links,
          products: Array.isArray(parsed.products) ? parsed.products : initial.products,
          promotionHistory: Array.isArray(parsed.promotionHistory)
            ? parsed.promotionHistory
            : initial.promotionHistory,
          messages,
          activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : initial.activityLogs,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  saveStaticStore(initial);
  return initial;
}

export function saveStaticStore(store: StaticStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage errors
  }
}

export function computeStaticPendingSummary(messages: MessageRecord[]): PendingQueueSummary {
  const pendingIncoming = messages.filter(
    (m) => m.sender === 'contact' && (m.processingStatus === 'pending' || m.processingStatus === 'processing')
  );
  const pendingApprovals = messages.filter((m) => m.status === 'pending_approval');
  const contactSet = new Set([
    ...pendingIncoming.map((m) => m.contactId),
    ...pendingApprovals.map((m) => m.contactId),
  ]);
  const successfullyReplied = messages.filter(
    (m) => (m.sender === 'ai' || m.sender === 'owner') && m.status === 'sent'
  ).length;
  const failedMessages = messages.filter(
    (m) => m.sender === 'contact' && m.processingStatus === 'failed'
  ).length;
  return {
    pendingMessages: pendingIncoming.length + pendingApprovals.length,
    conversationsNeedingReplies: contactSet.size,
    successfullyReplied,
    failedMessages,
  };
}

export function buildStaticDashboard(): DashboardPayload {
  const s = loadStaticStore();
  const pending = s.messages.filter((m) => m.status === 'pending_approval');
  const enrichedContacts = s.contacts.map((c) => ({
    ...c,
    aiGuideCount: (s.contactAiInstructions || []).filter((i) => i.contactId === c.id && i.active).length,
  }));
  return {
    telegram: {
      connected: false,
      authStep: 'disconnected',
      phoneMasked: null,
      accountDisplayName: null,
      accountUsername: null,
      sessionStoredEncrypted: false,
      lastConnectedAt: null,
      protocol: 'MTProto (GramJS User Client)',
      errorMessage: null,
    },
    automation: s.automation,
    personality: s.personality,
    metrics: {
      totalConversations: enrichedContacts.length,
      activeContacts: enrichedContacts.filter((c) => c.automationAllowed && !c.manualTakeover).length,
      messagesReceived: s.messages.filter((m) => m.sender === 'contact').length,
      messagesSent: s.messages.filter((m) => m.sender !== 'contact' && m.status === 'sent').length,
      pendingApprovals: pending.length,
      weeklyPromotionsSent: s.promotionHistory.length,
    },
    pendingSummary: computeStaticPendingSummary(s.messages),
    recentMessages: s.messages.slice(-12).reverse(),
    pendingQueue: pending.map((m) => {
      const c = enrichedContacts.find((x) => x.id === m.contactId);
      return {
        id: m.id,
        contact_id: m.contactId,
        contact_name: c?.displayName || 'Contact',
        relationship_category: c?.relationshipCategory || 'New Contact',
        content: m.content,
        decision_reason: m.decisionReason,
        detected_language: m.detectedLanguage,
        created_at: m.createdAt,
      };
    }),
    activityLogs: s.activityLogs,
    contacts: enrichedContacts,
    trainingInstructionsCount: (s.trainingInstructions || []).filter((i) => i.active).length,
  };
}
