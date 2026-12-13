import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { clampFlirtDelay, clampFlirtIntensity } from './engine/flirtyMode.ts';
import {
  DEFAULT_ASSISTANT_NAME,
  getDefaultSakshiPersonality,
} from './engine/promptBuilder.ts';
import type {
  ActivityLog,
  AutomationConfig,
  ContactRecord,
  LinkResource,
  MemoryItem,
  MessageRecord,
  PersonalityConfig,
  ProductItem,
  PromotionHistoryItem,
  TrainingChatMessage,
  TrainingExample,
  TrainingInstruction,
  VoiceClip,
  WeeklyPromotionSettings,
} from './types.ts';

function resolveWritableDataDir(): string {
  const candidates = [
    process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : null,
    path.resolve(process.cwd(), 'data'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next writable candidate
    }
  }

  const tmpDir = path.resolve(os.tmpdir(), 'personal-ai-data');
  fs.mkdirSync(tmpDir, { recursive: true });
  return tmpDir;
}

const DATA_DIR = resolveWritableDataDir();
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'personal_ai.db');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

// Derive a stable 32-byte encryption key from env or local persistent key file (never hardcoded)
function getEncryptionKey(): Buffer {
  const envKey = process.env.SESSION_ENCRYPTION_KEY;
  if (envKey && envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const keyFile = path.resolve(DATA_DIR, '.session.key');
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, 'utf8').trim();
    const buf = Buffer.from(raw, 'hex');
    if (buf.length === 32) {
      return buf;
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

export function encryptSecret(plainText: string): string {
  if (!plainText) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText) return '';
  try {
    const parts = cipherText.split(':');
    if (parts.length !== 3) return '';
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function initDatabase(): void {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS personality_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      persona_name TEXT NOT NULL,
      gender TEXT NOT NULL,
      language TEXT NOT NULL,
      formality INTEGER NOT NULL,
      humour INTEGER NOT NULL,
      emotional_tone INTEGER NOT NULL,
      sentence_length TEXT NOT NULL,
      emoji_frequency TEXT NOT NULL,
      vocabulary_notes TEXT NOT NULL,
      conversational_behaviour TEXT NOT NULL,
      professional_behaviour TEXT NOT NULL,
      casual_behaviour TEXT NOT NULL,
      availability_status TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      operating_mode TEXT NOT NULL,
      emergency_stopped INTEGER NOT NULL,
      default_delay_seconds INTEGER NOT NULL,
      quiet_hours_enabled INTEGER NOT NULL,
      quiet_hours_start TEXT NOT NULL,
      quiet_hours_end TEXT NOT NULL,
      honest_ai_disclosure INTEGER NOT NULL,
      sensitive_topic_pause INTEGER NOT NULL,
      max_replies_per_hour INTEGER NOT NULL,
      active_ai_model TEXT NOT NULL,
      ollama_base_url TEXT NOT NULL DEFAULT 'https://integrate.api.nvidia.com/v1',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS telegram_session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      api_id_enc TEXT NOT NULL,
      api_hash_enc TEXT NOT NULL,
      session_string_enc TEXT NOT NULL,
      phone_masked TEXT,
      account_display_name TEXT,
      account_username TEXT,
      last_connected_at TEXT,
      manual_disconnected INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      telegram_user_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      username TEXT NOT NULL,
      phone TEXT NOT NULL,
      relationship_category TEXT NOT NULL,
      language_override TEXT NOT NULL,
      automation_allowed INTEGER NOT NULL,
      manual_takeover INTEGER NOT NULL,
      custom_rule_action TEXT NOT NULL,
      reply_delay_seconds INTEGER NOT NULL,
      promotional_opt_in INTEGER NOT NULL,
      last_promoted_at TEXT,
      notes TEXT NOT NULL,
      last_message_at TEXT NOT NULL,
      flirty_mode_enabled INTEGER NOT NULL DEFAULT 0,
      flirt_intensity INTEGER NOT NULL DEFAULT 30,
      flirt_response_delay_seconds INTEGER NOT NULL DEFAULT 15,
      flirt_updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      contact_id TEXT NOT NULL,
      memory_type TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS training_examples (
      id TEXT PRIMARY KEY,
      example_type TEXT NOT NULL,
      input_text TEXT NOT NULL,
      original_ai_reply TEXT,
      preferred_reply TEXT NOT NULL,
      scope TEXT NOT NULL,
      scope_target TEXT NOT NULL,
      approved INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS voice_clips (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      category TEXT NOT NULL,
      situational_tags TEXT NOT NULL,
      transcript TEXT NOT NULL,
      gender_match TEXT NOT NULL,
      language TEXT NOT NULL,
      file_url TEXT NOT NULL,
      duration_seconds INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS link_resources (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      url TEXT NOT NULL,
      description TEXT NOT NULL,
      trigger_keywords TEXT NOT NULL,
      approved INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      image_url TEXT NOT NULL,
      description TEXT NOT NULL,
      price TEXT NOT NULL,
      website TEXT NOT NULL,
      purchase_link TEXT NOT NULL,
      features TEXT NOT NULL,
      benefits TEXT NOT NULL,
      target_audience TEXT NOT NULL,
      promotional_offer TEXT NOT NULL,
      faqs TEXT NOT NULL,
      active INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weekly_promotion_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL,
      frequency TEXT NOT NULL,
      preferred_day TEXT NOT NULL,
      preferred_time TEXT NOT NULL,
      selected_product_ids TEXT NOT NULL,
      eligible_categories TEXT NOT NULL,
      promotion_message_template TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS promotion_history (
      id TEXT PRIMARY KEY,
      contact_id TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      contact_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      content TEXT NOT NULL,
      message_type TEXT NOT NULL,
      media_url TEXT,
      reply_to_message_id TEXT,
      status TEXT NOT NULL,
      decision_action TEXT,
      decision_reason TEXT,
      detected_language TEXT,
      matched_voice_id TEXT,
      matched_link_id TEXT,
      matched_product_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      contact_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS training_instructions (
      id TEXT PRIMARY KEY,
      instruction TEXT NOT NULL,
      category TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      source_message_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS training_chat_messages (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      extracted_instruction_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
  `);

  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();
  const sakshi = getDefaultSakshiPersonality(now);
  const hasPersonality = db.prepare('SELECT COUNT(*) as count FROM personality_config').get() as { count: number };

  if (hasPersonality.count === 0) {
    db.prepare(`
      INSERT INTO personality_config (
        id, persona_name, gender, language, formality, humour, emotional_tone,
        sentence_length, emoji_frequency, vocabulary_notes, conversational_behaviour,
        professional_behaviour, casual_behaviour, availability_status, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sakshi.personaName,
      sakshi.gender,
      sakshi.language,
      sakshi.formality,
      sakshi.humour,
      sakshi.emotionalTone,
      sakshi.sentenceLength,
      sakshi.emojiFrequency,
      sakshi.vocabularyNotes,
      sakshi.conversationalBehaviour,
      sakshi.professionalBehaviour,
      sakshi.casualBehaviour,
      sakshi.availabilityStatus,
      now
    );
  } else {
    // Upgrade legacy untouched default starter persona or prior Sakshi defaults to latest identity rules
    const existingP = db
      .prepare('SELECT persona_name, gender, conversational_behaviour, casual_behaviour FROM personality_config WHERE id = 1')
      .get() as
      | {
          persona_name: string;
          gender: string;
          conversational_behaviour: string;
          casual_behaviour: string;
        }
      | undefined;
    const instrCount = db.prepare('SELECT COUNT(*) as count FROM training_instructions').get() as { count: number };
    const isLegacyStarter =
      existingP && existingP.persona_name === 'Aarav Mehta' && existingP.gender === 'male' && instrCount.count === 0;
    const isPriorSakshiDefault =
      existingP &&
      existingP.persona_name === 'Sakshi' &&
      (existingP.casual_behaviour.includes('🥰') ||
        existingP.conversational_behaviour.startsWith('Normal Indian girl working at a spa.'));
    if (isLegacyStarter || isPriorSakshiDefault) {
      updatePersonalityConfig(sakshi);
    }
  }

  const hasTrainingChat = db.prepare('SELECT COUNT(*) as count FROM training_chat_messages').get() as { count: number };
  if (hasTrainingChat.count === 0) {
    db.prepare(`
      INSERT INTO training_chat_messages (id, role, content, extracted_instruction_ids, created_at)
      VALUES (?, 'assistant', ?, '[]', ?)
    `).run(
      `tc-${crypto.randomUUID().slice(0, 8)}`,
      'Hi! Main Sakshi hoon 👍 Mujhse bilkul normal ChatGPT ki tarah baat karke batao mujhe kaise baat karni chahiye — jaise "Be more funny and playful", "Don\'t entertain disrespectful people", ya "Use natural Hinglish". Jo bhi bologe main permanently yaad rakhungi!',
      now
    );
  } else {
    db.prepare(
      `UPDATE training_chat_messages SET content = REPLACE(content, 'Main Sakshi hoon 😊', 'Main Sakshi hoon 👍') WHERE role = 'assistant'`
    ).run();
  }

  try {
    db.exec("ALTER TABLE automation_config ADD COLUMN ollama_base_url TEXT NOT NULL DEFAULT 'https://integrate.api.nvidia.com/v1'");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE telegram_session ADD COLUMN manual_disconnected INTEGER NOT NULL DEFAULT 0");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE contacts ADD COLUMN flirty_mode_enabled INTEGER NOT NULL DEFAULT 0");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE contacts ADD COLUMN flirt_intensity INTEGER NOT NULL DEFAULT 30");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE contacts ADD COLUMN flirt_response_delay_seconds INTEGER NOT NULL DEFAULT 15");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE contacts ADD COLUMN flirt_updated_at TEXT");
  } catch {
    // Column already exists
  }
  const envDefaultModel = (process.env.NVIDIA_MODEL || '').trim() || 'meta/llama-3.1-8b-instruct';
  const envDefaultBaseUrl = (process.env.NVIDIA_BASE_URL || '').trim() || 'https://integrate.api.nvidia.com/v1';

  db.prepare(
    "UPDATE automation_config SET active_ai_model = ? WHERE active_ai_model LIKE 'gemini%' OR active_ai_model = 'llama3.1:8b' OR active_ai_model = 'glm-5.3-flash'"
  ).run(envDefaultModel);
  db.prepare(
    "UPDATE automation_config SET ollama_base_url = ? WHERE ollama_base_url = 'http://127.0.0.1:11434' OR ollama_base_url = 'https://ollama.com'"
  ).run(envDefaultBaseUrl);

  const hasAutomation = db.prepare('SELECT COUNT(*) as count FROM automation_config').get() as { count: number };
  if (hasAutomation.count === 0) {
    db.prepare(`
      INSERT INTO automation_config (
        id, operating_mode, emergency_stopped, default_delay_seconds, quiet_hours_enabled,
        quiet_hours_start, quiet_hours_end, honest_ai_disclosure, sensitive_topic_pause,
        max_replies_per_hour, active_ai_model, ollama_base_url, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('assisted', 0, 8, 1, '23:00', '07:30', 1, 1, 30, envDefaultModel, envDefaultBaseUrl, now);
  }

  const hasSession = db.prepare('SELECT COUNT(*) as count FROM telegram_session').get() as { count: number };
  if (hasSession.count === 0) {
    db.prepare(`
      INSERT INTO telegram_session (
        id, api_id_enc, api_hash_enc, session_string_enc, phone_masked, account_display_name, account_username, last_connected_at
      ) VALUES (1, '', '', '', NULL, NULL, NULL, NULL)
    `).run();
  }

  const hasContacts = db.prepare('SELECT COUNT(*) as count FROM contacts').get() as { count: number };
  if (hasContacts.count === 0) {
    const insertContact = db.prepare(`
      INSERT INTO contacts (
        id, telegram_user_id, display_name, username, phone, relationship_category,
        language_override, automation_allowed, manual_takeover, custom_rule_action,
        reply_delay_seconds, promotional_opt_in, last_promoted_at, notes, last_message_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const t1 = new Date(Date.now() - 1000 * 60 * 14).toISOString();
    const t2 = new Date(Date.now() - 1000 * 60 * 48).toISOString();
    const t3 = new Date(Date.now() - 1000 * 60 * 130).toISOString();
    const t4 = new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString();
    const t5 = new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString();

    insertContact.run('c-rohan', 'tg_8820141', 'Rohan Sharma', '@rohansharma', '+91 98*** **410', 'Friend', 'hinglish', 1, 0, 'auto', 5, 1, null, 'College friend, enjoys morning strength workouts and tech gadgets.', t1);
    insertContact.run('c-ananya', 'tg_4419205', 'Ananya Verma', '@ananyaverma', '+91 99*** **218', 'Potential Customer', 'english', 1, 0, 'request_approval', 10, 1, null, 'Asked about Vitamin C skincare routine and morning serum pricing.', t2);
    insertContact.run('c-vikram', 'tg_1904412', 'Vikram Patel', '@vikrampatel_biz', '+91 97*** **883', 'Business Contact', 'english', 1, 0, 'auto', 12, 1, new Date(Date.now() - 1000 * 60 * 60 * 24 * 9).toISOString(), 'Founder of Patel Logistics; evaluating 1:1 growth advisory.', t3);
    insertContact.run('c-meera', 'tg_6732190', 'Meera Joshi', '@meerajoshi', '+91 96*** **109', 'Existing Customer', 'hindi', 1, 0, 'auto', 6, 0, new Date(Date.now() - 1000 * 60 * 60 * 24 * 12).toISOString(), 'Purchased hydration kit last month; prefers polite Hindi.', t4);
    insertContact.run('c-kabir', 'tg_3390112', 'Kabir Nair', '@kabir_nair', '+91 91*** **772', 'Acquaintance', 'auto', 0, 1, 'transfer_manual', 0, 0, null, 'Paused for manual handling during sensitive family update.', t5);

    const insertMemory = db.prepare(`
      INSERT INTO memories (id, contact_id, memory_type, content, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertMemory.run('m-1', 'c-rohan', 'hobby', 'Follows 5-day strength & mobility training routine at 6:30 AM.', 'conversation', t1, t1);
    insertMemory.run('m-2', 'c-rohan', 'preference', 'Prefers quick Hinglish voice notes or 1-2 line replies.', 'admin', t1, t1);
    insertMemory.run('m-3', 'c-ananya', 'product_interest', 'Interested in Aura Vitamin C Serum for sensitive skin without fragrance.', 'conversation', t2, t2);
    insertMemory.run('m-4', 'c-ananya', 'pending_question', 'Asked whether a 15% starter bundle discount is still active this week.', 'conversation', t2, t2);
    insertMemory.run('m-5', 'c-vikram', 'discussion', 'Discussed Q1 operations automation and booking a 30-minute strategy call.', 'conversation', t3, t3);
    insertMemory.run('m-6', 'c-meera', 'preference', 'Prefers pure conversational Hindi without heavy English jargon; opted out of weekly promotions.', 'admin', t4, t4);

    const insertTraining = db.prepare(`
      INSERT INTO training_examples (id, example_type, input_text, original_ai_reply, preferred_reply, scope, scope_target, approved, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTraining.run(
      'tr-1',
      'correction',
      'Bhai weekend pe gym plan banate hain?',
      'Okay, I will check my schedule and inform you.',
      'Haan bhai, dekh ke batata hoon — Saturday morning slot mostly free hai.',
      'category',
      'Friend',
      1,
      now
    );
    insertTraining.run(
      'tr-2',
      'qa_pair',
      'Are you an AI or actually Aarav replying right now?',
      null,
      'Main Aarav ka personal AI assistant hoon jo unke unavailable hone par messages handle karta hai. Agar aap chahein toh main unhe turant notify kar sakta hoon.',
      'global',
      'all',
      1,
      now
    );
    insertTraining.run(
      'tr-3',
      'instruction',
      'Business pricing inquiries',
      null,
      'Always quote the exact configured price, mention any active offer transparently, and share the approved booking or purchase link.',
      'category',
      'Business Contact',
      1,
      now
    );

    const insertVoice = db.prepare(`
      INSERT INTO voice_clips (id, label, category, situational_tags, transcript, gender_match, language, file_url, duration_seconds, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertVoice.run('v-1', 'Quick Hinglish Greeting', 'Greetings', 'hey, hi, hello, namaste, kya haal', 'Haan ji, kaise ho? Main abhi thoda busy tha, batao kya update hai.', 'male', 'hinglish', '', 6, now);
    insertVoice.run('v-2', 'Busy — Will Check Shortly', 'Availability', 'free, available, call, meet, time', 'Abhi ek meeting mein hoon, free hote hi dekh ke batata hoon.', 'male', 'hinglish', '', 5, now);
    insertVoice.run('v-3', 'Warm Thank You Note', 'Thank-you messages', 'thanks, thank you, shukriya, dhanyawad', 'Thank you so much! Really appreciate you reaching out.', 'any', 'english', '', 4, now);

    const insertLink = db.prepare(`
      INSERT INTO link_resources (id, title, category, url, description, trigger_keywords, approved, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertLink.run('l-1', 'Strategy Call Booking Calendar', 'Booking', 'https://cal.example.com/aarav-advisory', '30-minute consultation booking link for business enquiries.', 'book, schedule, meeting, call, advisory, consult', 1, now);
    insertLink.run('l-2', 'Aura Skincare Catalog & Store', 'Product', 'https://store.example.com/aura-skincare', 'Official product specifications, ingredients, and checkout page.', 'serum, skincare, vitamin c, aura, buy, price', 1, now);
    insertLink.run('l-3', 'Portfolio & Case Studies', 'Portfolio', 'https://aaravmehta.example.com/work', 'Selected automation and advisory case studies.', 'portfolio, work, examples, case study, website', 1, now);

    const insertProduct = db.prepare(`
      INSERT INTO products (id, name, image_url, description, price, website, purchase_link, features, benefits, target_audience, promotional_offer, faqs, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertProduct.run(
      'p-1',
      'Aura Vitamin C Radiance Serum (30ml)',
      '/src/assets/images/product_skincare_serum_1797060147346.jpg',
      'Fragrance-free 15% L-Ascorbic Acid + Ferulic daily antioxidant serum formulated for humid climates.',
      'INR 1,499',
      'https://store.example.com/aura-skincare',
      'https://store.example.com/aura-skincare/vitamin-c-serum',
      '15% stabilized Vitamin C, Ferulic Acid, Hyaluronic hydration base, dermatologist tested',
      'Brightens uneven tone, protects against daily UV oxidative stress without stickiness',
      'Skincare enthusiasts and sensitive-skin buyers looking for lightweight morning glow',
      '15% off first bottle with code GLOW15 (valid this week)',
      'Q: Suitable for sensitive skin? A: Yes, completely fragrance-free and pH balanced at 3.5.',
      1,
      now
    );
    insertProduct.run(
      'p-2',
      'Kinetic Smart Hydration & Mobility Kit',
      '/src/assets/images/product_fitness_guide_1797060148737.jpg',
      'UV-C self-cleaning insulated bottle paired with 3-tier fabric resistance bands for home and travel workouts.',
      'INR 2,899',
      'https://store.example.com/kinetic-kit',
      'https://store.example.com/kinetic-kit/checkout',
      '750ml matte insulated bottle, USB-C UV-C cap, heavy-duty fabric loop bands',
      'Keeps water cold 24h and supports full-body warmups anywhere',
      'Regular gym-goers, runners, and travelers',
      'Free travel pouch included for orders placed before Sunday',
      'Q: Battery life of UV-C cap? A: Up to 30 days per charge.',
      1,
      now
    );
    insertProduct.run(
      'p-3',
      'Executive AI Workflow Advisory Session',
      '/src/assets/images/product_advisory_desk_1797060149790.jpg',
      '1:1 60-minute systems architecture and workflow automation blueprint for founders and small teams.',
      'INR 6,500',
      'https://aaravmehta.example.com/advisory',
      'https://cal.example.com/aarav-advisory',
      '60-min live audit, written architecture roadmap, 7-day async follow-up',
      'Identifies high-ROI automation without disrupting existing client relationships',
      'Founders, agency owners, and operations leads',
      'Complimentary 15-min discovery check before booking',
      'Q: Do you build custom bots? A: Architecture and implementation advisory tailored to your stack.',
      1,
      now
    );

    db.prepare(`
      INSERT INTO weekly_promotion_settings (
        id, enabled, frequency, preferred_day, preferred_time, selected_product_ids, eligible_categories, promotion_message_template, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      1,
      'once_per_week',
      'Wednesday',
      '11:00',
      JSON.stringify(['p-1', 'p-2', 'p-3']),
      JSON.stringify(['Friend', 'Regular Contact', 'Business Contact', 'Potential Customer']),
      'Quick transparent share in case this helps with what we discussed recently: {{product_name}} ({{price}}). {{offer}} Details: {{link}}',
      now
    );

    const insertPromoHist = db.prepare(`
      INSERT INTO promotion_history (id, contact_id, contact_name, product_id, product_name, status, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPromoHist.run('ph-1', 'c-vikram', 'Vikram Patel', 'p-3', 'Executive AI Workflow Advisory Session', 'interested', 'Asked for available slots next Tuesday.', new Date(Date.now() - 1000 * 60 * 60 * 24 * 9).toISOString());
    insertPromoHist.run('ph-2', 'c-meera', 'Meera Joshi', 'p-1', 'Aura Vitamin C Radiance Serum (30ml)', 'declined', 'Opted out of promotional updates; future promos suppressed.', new Date(Date.now() - 1000 * 60 * 60 * 24 * 12).toISOString());

    const insertMsg = db.prepare(`
      INSERT INTO messages (
        id, contact_id, sender, content, message_type, media_url, reply_to_message_id,
        status, decision_action, decision_reason, detected_language, matched_voice_id,
        matched_link_id, matched_product_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMsg.run('msg-1', 'c-rohan', 'contact', 'Bhai Sunday morning run ke baad protein shake ya coffee pe milte hain?', 'text', null, null, 'received', null, null, 'hinglish', null, null, null, new Date(Date.now() - 1000 * 60 * 20).toISOString());
    insertMsg.run('msg-2', 'c-rohan', 'ai', 'Haan bhai badhiya idea hai, main ek baar Sunday schedule dekh ke batata hoon.', 'text', null, 'msg-1', 'sent', 'reply_immediately', 'Friend category with casual Hinglish preference; non-committal availability check.', 'hinglish', null, null, null, t1);
    insertMsg.run('msg-3', 'c-ananya', 'contact', 'Hi! Is the Aura Vitamin C Serum fragrance-free? Also is the 15% starter offer still live?', 'text', null, null, 'received', null, null, 'english', null, null, null, new Date(Date.now() - 1000 * 60 * 52).toISOString());
    insertMsg.run('msg-4', 'c-ananya', 'ai', 'Hi Ananya! Yes, the Aura Vitamin C Radiance Serum (INR 1,499) is completely fragrance-free and pH-balanced for sensitive skin. The 15% offer is active this week with code GLOW15. Here is the direct product link if you would like to check full details: https://store.example.com/aura-skincare/vitamin-c-serum', 'text', null, 'msg-3', 'pending_approval', 'request_approval', 'Potential Customer enquiry matched approved Product #p-1 and Link #l-2; queued for Assisted Mode approval.', 'english', null, 'l-2', 'p-1', t2);
    insertMsg.run('msg-5', 'c-vikram', 'contact', 'Aarav, please share your advisory booking link for next week so my team can lock a slot.', 'text', null, null, 'received', null, null, 'english', null, null, null, t3);
    insertMsg.run('msg-6', 'c-vikram', 'ai', 'Sure Vikram, sharing the booking calendar here: https://cal.example.com/aarav-advisory — feel free to pick a 30-minute slot that suits your team.', 'text', null, 'msg-5', 'sent', 'reply_immediately', 'Business Contact requesting approved booking link (#l-1).', 'english', null, 'l-1', 'p-3', t3);

    const insertLog = db.prepare(`
      INSERT INTO activity_logs (id, category, level, message, contact_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertLog.run('log-1', 'ai_decision', 'info', 'Drafted assisted reply for Ananya Verma matching Aura Vitamin C Serum and official store link.', 'c-ananya', t2);
    insertLog.run('log-2', 'automation', 'warning', 'Manual takeover active for Kabir Nair due to sensitive personal topic.', 'c-kabir', t5);
    insertLog.run('log-3', 'promotion', 'info', 'Suppressed weekly promotion for Meera Joshi (opted out).', 'c-meera', t4);
    insertLog.run('log-4', 'telegram', 'info', 'MTProto client ready — awaiting personal Telegram phone verification.', null, now);
  }
}

export function logActivity(
  category: ActivityLog['category'],
  level: ActivityLog['level'],
  message: string,
  contactId: string | null = null
): ActivityLog {
  const entry: ActivityLog = {
    id: `log-${crypto.randomUUID().slice(0, 8)}`,
    category,
    level,
    message,
    contactId,
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    'INSERT INTO activity_logs (id, category, level, message, contact_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(entry.id, entry.category, entry.level, entry.message, entry.contactId, entry.createdAt);
  return entry;
}

export function getPersonalityConfig(): PersonalityConfig {
  const row = db.prepare('SELECT * FROM personality_config WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    const def = getDefaultSakshiPersonality();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO personality_config (
        id, persona_name, gender, language, formality, humour, emotional_tone,
        sentence_length, emoji_frequency, vocabulary_notes, conversational_behaviour,
        professional_behaviour, casual_behaviour, availability_status, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      def.personaName,
      def.gender,
      def.language,
      def.formality,
      def.humour,
      def.emotionalTone,
      def.sentenceLength,
      def.emojiFrequency,
      def.vocabularyNotes,
      def.conversationalBehaviour,
      def.professionalBehaviour,
      def.casualBehaviour,
      def.availabilityStatus,
      now
    );
    return { ...def, id: 1, updatedAt: now };
  }
  return {
    id: Number(row.id),
    personaName: String(row.persona_name || DEFAULT_ASSISTANT_NAME),
    gender: row.gender as PersonalityConfig['gender'],
    language: row.language as PersonalityConfig['language'],
    formality: Number(row.formality),
    humour: Number(row.humour),
    emotionalTone: Number(row.emotional_tone),
    sentenceLength: row.sentence_length as PersonalityConfig['sentenceLength'],
    emojiFrequency: row.emoji_frequency as PersonalityConfig['emojiFrequency'],
    vocabularyNotes: String(row.vocabulary_notes),
    conversationalBehaviour: String(row.conversational_behaviour),
    professionalBehaviour: String(row.professional_behaviour),
    casualBehaviour: String(row.casual_behaviour),
    availabilityStatus: String(row.availability_status),
    updatedAt: String(row.updated_at),
  };
}

export function updatePersonalityConfig(patch: Partial<PersonalityConfig>): PersonalityConfig {
  const current = getPersonalityConfig();
  const next: PersonalityConfig = {
    ...current,
    ...patch,
    id: 1,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(`
    UPDATE personality_config SET
      persona_name = ?, gender = ?, language = ?, formality = ?, humour = ?,
      emotional_tone = ?, sentence_length = ?, emoji_frequency = ?, vocabulary_notes = ?,
      conversational_behaviour = ?, professional_behaviour = ?, casual_behaviour = ?,
      availability_status = ?, updated_at = ?
    WHERE id = 1
  `).run(
    next.personaName,
    next.gender,
    next.language,
    next.formality,
    next.humour,
    next.emotionalTone,
    next.sentenceLength,
    next.emojiFrequency,
    next.vocabularyNotes,
    next.conversationalBehaviour,
    next.professionalBehaviour,
    next.casualBehaviour,
    next.availabilityStatus,
    next.updatedAt
  );
  return next;
}

export function getAutomationConfig(): AutomationConfig {
  const row = db.prepare('SELECT * FROM automation_config WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  const envDefaultModel = (process.env.NVIDIA_MODEL || '').trim() || 'meta/llama-3.1-8b-instruct';
  const envDefaultBaseUrl =
    (process.env.NVIDIA_BASE_URL || '').trim() || 'https://integrate.api.nvidia.com/v1';

  if (!row) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO automation_config (
        id, operating_mode, emergency_stopped, default_delay_seconds, quiet_hours_enabled,
        quiet_hours_start, quiet_hours_end, honest_ai_disclosure, sensitive_topic_pause,
        max_replies_per_hour, active_ai_model, ollama_base_url, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('assisted', 0, 8, 1, '23:00', '07:30', 1, 1, 30, envDefaultModel, envDefaultBaseUrl, now);

    return {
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
      activeAiModel: envDefaultModel,
      aiBaseUrl: envDefaultBaseUrl,
      updatedAt: now,
    };
  }

  return {
    id: Number(row.id),
    operatingMode: row.operating_mode as AutomationConfig['operatingMode'],
    emergencyStopped: Boolean(row.emergency_stopped),
    defaultDelaySeconds: Number(row.default_delay_seconds),
    quietHoursEnabled: Boolean(row.quiet_hours_enabled),
    quietHoursStart: String(row.quiet_hours_start),
    quietHoursEnd: String(row.quiet_hours_end),
    honestAiDisclosure: Boolean(row.honest_ai_disclosure),
    sensitiveTopicPause: Boolean(row.sensitive_topic_pause),
    maxRepliesPerHour: Number(row.max_replies_per_hour),
    activeAiModel: (process.env.NVIDIA_MODEL || '').trim() || String(row.active_ai_model),
    aiBaseUrl: (process.env.NVIDIA_BASE_URL || '').trim() || String(row.ollama_base_url || 'https://integrate.api.nvidia.com/v1'),
    updatedAt: String(row.updated_at),
  };
}

export function updateAutomationConfig(patch: Partial<AutomationConfig>): AutomationConfig {
  const current = getAutomationConfig();
  const next: AutomationConfig = {
    ...current,
    ...patch,
    id: 1,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(`
    UPDATE automation_config SET
      operating_mode = ?, emergency_stopped = ?, default_delay_seconds = ?,
      quiet_hours_enabled = ?, quiet_hours_start = ?, quiet_hours_end = ?,
      honest_ai_disclosure = ?, sensitive_topic_pause = ?, max_replies_per_hour = ?,
      active_ai_model = ?, ollama_base_url = ?, updated_at = ?
    WHERE id = 1
  `).run(
    next.operatingMode,
    next.emergencyStopped ? 1 : 0,
    next.defaultDelaySeconds,
    next.quietHoursEnabled ? 1 : 0,
    next.quietHoursStart,
    next.quietHoursEnd,
    next.honestAiDisclosure ? 1 : 0,
    next.sensitiveTopicPause ? 1 : 0,
    next.maxRepliesPerHour,
    next.activeAiModel,
    next.aiBaseUrl,
    next.updatedAt
  );
  return next;
}

function mapContactRow(row: Record<string, unknown>): ContactRecord {
  return {
    id: String(row.id),
    telegramUserId: String(row.telegram_user_id),
    displayName: String(row.display_name),
    username: String(row.username),
    phone: String(row.phone),
    relationshipCategory: row.relationship_category as ContactRecord['relationshipCategory'],
    languageOverride: row.language_override as ContactRecord['languageOverride'],
    automationAllowed: Boolean(row.automation_allowed),
    manualTakeover: Boolean(row.manual_takeover),
    customRuleAction: row.custom_rule_action as ContactRecord['customRuleAction'],
    replyDelaySeconds: Number(row.reply_delay_seconds),
    promotionalOptIn: Boolean(row.promotional_opt_in),
    lastPromotedAt: row.last_promoted_at ? String(row.last_promoted_at) : null,
    notes: String(row.notes),
    lastMessageAt: String(row.last_message_at),
    flirtyModeEnabled: Boolean(row.flirty_mode_enabled),
    flirtIntensity: clampFlirtIntensity(row.flirt_intensity),
    flirtResponseDelaySeconds: clampFlirtDelay(row.flirt_response_delay_seconds),
    flirtUpdatedAt: row.flirt_updated_at ? String(row.flirt_updated_at) : null,
  };
}

export function listContacts(): ContactRecord[] {
  const rows = db.prepare('SELECT * FROM contacts ORDER BY last_message_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map(mapContactRow);
}

export function getContactById(id: string): ContactRecord | null {
  const row = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return mapContactRow(row);
}

export function listMemoriesForContact(contactId: string): MemoryItem[] {
  const rows = db.prepare('SELECT * FROM memories WHERE contact_id = ? ORDER BY updated_at DESC').all(contactId) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    contactId: String(row.contact_id),
    memoryType: row.memory_type as MemoryItem['memoryType'],
    content: String(row.content),
    source: row.source as MemoryItem['source'],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function listTrainingExamples(): TrainingExample[] {
  const rows = db.prepare('SELECT * FROM training_examples ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    exampleType: row.example_type as TrainingExample['exampleType'],
    inputText: String(row.input_text),
    originalAiReply: row.original_ai_reply ? String(row.original_ai_reply) : null,
    preferredReply: String(row.preferred_reply),
    scope: row.scope as TrainingExample['scope'],
    scopeTarget: String(row.scope_target),
    approved: Boolean(row.approved),
    createdAt: String(row.created_at),
  }));
}

export function listVoiceClips(): VoiceClip[] {
  const rows = db.prepare('SELECT * FROM voice_clips ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    label: String(row.label),
    category: row.category as VoiceClip['category'],
    situationalTags: String(row.situational_tags),
    transcript: String(row.transcript),
    genderMatch: row.gender_match as VoiceClip['genderMatch'],
    language: row.language as VoiceClip['language'],
    fileUrl: String(row.file_url),
    durationSeconds: Number(row.duration_seconds),
    createdAt: String(row.created_at),
  }));
}

export function listLinks(): LinkResource[] {
  const rows = db.prepare('SELECT * FROM link_resources ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    category: row.category as LinkResource['category'],
    url: String(row.url),
    description: String(row.description),
    triggerKeywords: String(row.trigger_keywords),
    approved: Boolean(row.approved),
    createdAt: String(row.created_at),
  }));
}

export function listProducts(): ProductItem[] {
  const rows = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    imageUrl: String(row.image_url),
    description: String(row.description),
    price: String(row.price),
    website: String(row.website),
    purchaseLink: String(row.purchase_link),
    features: String(row.features),
    benefits: String(row.benefits),
    targetAudience: String(row.target_audience),
    promotionalOffer: String(row.promotional_offer),
    faqs: String(row.faqs),
    active: Boolean(row.active),
    createdAt: String(row.created_at),
  }));
}

function safeJsonArray<T>(raw: unknown, fallback: T[]): T[] {
  try {
    const parsed = JSON.parse(String(raw || ''));
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function getWeeklyPromotionSettings(): WeeklyPromotionSettings {
  const row = db.prepare('SELECT * FROM weekly_promotion_settings WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    const now = new Date().toISOString();
    return {
      id: 1,
      enabled: false,
      frequency: 'once_per_week',
      preferredDay: 'Wednesday',
      preferredTime: '11:00',
      selectedProductIds: [],
      eligibleCategories: [],
      promotionMessageTemplate: '',
      updatedAt: now,
    };
  }
  return {
    id: Number(row.id),
    enabled: Boolean(row.enabled),
    frequency: row.frequency as WeeklyPromotionSettings['frequency'],
    preferredDay: String(row.preferred_day),
    preferredTime: String(row.preferred_time),
    selectedProductIds: safeJsonArray<string>(row.selected_product_ids, []),
    eligibleCategories: safeJsonArray(row.eligible_categories, []),
    promotionMessageTemplate: String(row.promotion_message_template),
    updatedAt: String(row.updated_at),
  };
}

export function listPromotionHistory(): PromotionHistoryItem[] {
  const rows = db.prepare('SELECT * FROM promotion_history ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    contactId: String(row.contact_id),
    contactName: String(row.contact_name),
    productId: String(row.product_id),
    productName: String(row.product_name),
    status: row.status as PromotionHistoryItem['status'],
    note: String(row.note),
    createdAt: String(row.created_at),
  }));
}

export function listMessages(contactId?: string): MessageRecord[] {
  const rows = contactId
    ? (db.prepare('SELECT * FROM messages WHERE contact_id = ? ORDER BY created_at ASC').all(contactId) as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 100').all() as Array<Record<string, unknown>>);

  return rows.map((row) => ({
    id: String(row.id),
    contactId: String(row.contact_id),
    sender: row.sender as MessageRecord['sender'],
    content: String(row.content),
    messageType: row.message_type as MessageRecord['messageType'],
    mediaUrl: row.media_url ? String(row.media_url) : null,
    replyToMessageId: row.reply_to_message_id ? String(row.reply_to_message_id) : null,
    status: row.status as MessageRecord['status'],
    decisionAction: row.decision_action ? (row.decision_action as MessageRecord['decisionAction']) : null,
    decisionReason: row.decision_reason ? String(row.decision_reason) : null,
    detectedLanguage: row.detected_language ? String(row.detected_language) : null,
    matchedVoiceId: row.matched_voice_id ? String(row.matched_voice_id) : null,
    matchedLinkId: row.matched_link_id ? String(row.matched_link_id) : null,
    matchedProductId: row.matched_product_id ? String(row.matched_product_id) : null,
    createdAt: String(row.created_at),
  }));
}

export function listActivityLogs(limit = 40): ActivityLog[] {
  const rows = db.prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    category: row.category as ActivityLog['category'],
    level: row.level as ActivityLog['level'],
    message: String(row.message),
    contactId: row.contact_id ? String(row.contact_id) : null,
    createdAt: String(row.created_at),
  }));
}

export function getUploadDir(): string {
  return UPLOAD_DIR;
}

export function resetPersonalityToDefault(): PersonalityConfig {
  return updatePersonalityConfig(getDefaultSakshiPersonality());
}

export function restoreDefaultAssistantName(): PersonalityConfig {
  return updatePersonalityConfig({ personaName: DEFAULT_ASSISTANT_NAME });
}

export function listTrainingInstructions(): TrainingInstruction[] {
  const rows = db
    .prepare('SELECT * FROM training_instructions ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    instruction: String(row.instruction),
    category: row.category as TrainingInstruction['category'],
    active: Boolean(row.active),
    sourceMessageId: row.source_message_id ? String(row.source_message_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function addTrainingInstruction(
  instruction: string,
  category: TrainingInstruction['category'] = 'behaviour',
  sourceMessageId: string | null = null
): TrainingInstruction {
  const now = new Date().toISOString();
  const record: TrainingInstruction = {
    id: `ti-${crypto.randomUUID().slice(0, 8)}`,
    instruction: instruction.trim(),
    category,
    active: true,
    sourceMessageId,
    createdAt: now,
    updatedAt: now,
  };
  db.prepare(`
    INSERT INTO training_instructions (id, instruction, category, active, source_message_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.instruction,
    record.category,
    1,
    record.sourceMessageId,
    record.createdAt,
    record.updatedAt
  );
  return record;
}

export function updateTrainingInstruction(
  id: string,
  patch: Partial<Pick<TrainingInstruction, 'instruction' | 'category' | 'active'>>
): TrainingInstruction | null {
  const row = db.prepare('SELECT * FROM training_instructions WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const now = new Date().toISOString();
  const next: TrainingInstruction = {
    id: String(row.id),
    instruction: typeof patch.instruction === 'string' ? patch.instruction.trim() : String(row.instruction),
    category: (patch.category || row.category) as TrainingInstruction['category'],
    active: typeof patch.active === 'boolean' ? patch.active : Boolean(row.active),
    sourceMessageId: row.source_message_id ? String(row.source_message_id) : null,
    createdAt: String(row.created_at),
    updatedAt: now,
  };

  db.prepare(`
    UPDATE training_instructions
    SET instruction = ?, category = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(next.instruction, next.category, next.active ? 1 : 0, next.updatedAt, id);

  return next;
}

export function deleteTrainingInstruction(id: string): void {
  db.prepare('DELETE FROM training_instructions WHERE id = ?').run(id);
}

export function resetTrainingInstructions(): void {
  db.prepare('DELETE FROM training_instructions').run();
}

export function listTrainingChatMessages(): TrainingChatMessage[] {
  const rows = db
    .prepare('SELECT * FROM training_chat_messages ORDER BY created_at ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    role: row.role as TrainingChatMessage['role'],
    content: String(row.content),
    extractedInstructionIds: JSON.parse(String(row.extracted_instruction_ids || '[]')) as string[],
    createdAt: String(row.created_at),
  }));
}

export function addTrainingChatMessage(
  role: TrainingChatMessage['role'],
  content: string,
  extractedInstructionIds: string[] = []
): TrainingChatMessage {
  const record: TrainingChatMessage = {
    id: `tc-${crypto.randomUUID().slice(0, 8)}`,
    role,
    content: content.trim(),
    extractedInstructionIds,
    createdAt: new Date().toISOString(),
  };
  db.prepare(`
    INSERT INTO training_chat_messages (id, role, content, extracted_instruction_ids, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.role,
    record.content,
    JSON.stringify(record.extractedInstructionIds),
    record.createdAt
  );
  return record;
}

export function clearTrainingChatMessages(welcomeName = DEFAULT_ASSISTANT_NAME): void {
  db.prepare('DELETE FROM training_chat_messages').run();
  addTrainingChatMessage(
    'assistant',
    `Hi! Main ${welcomeName} hoon 😊 Mujhe batao mujhe kaise baat karni chahiye ya koi rule add karo — main sab permanently yaad rakhungi!`
  );
}

