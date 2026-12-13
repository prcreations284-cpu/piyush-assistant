import 'dotenv/config';
import {
  callNvidiaChat,
  generatePersonalAiReply,
  resolveNvidiaBaseUrl,
  resolveNvidiaModel,
} from '../server/ai/nvidiaEngine.ts';
import {
  getAutomationConfig,
  getPersonalityConfig,
  getWeeklyPromotionSettings,
  initDatabase,
  listContacts,
  listLinks,
  listMemoriesForContact,
  listMessages,
  listProducts,
  listTrainingExamples,
  listTrainingInstructions,
  listVoiceClips,
} from '../server/db.ts';
import { evaluateDecisionContext } from '../server/engine/decisionEngine.ts';

async function main() {
  const baseUrl = resolveNvidiaBaseUrl();
  const model = resolveNvidiaModel();
  console.log(`Testing NVIDIA NIM API at ${baseUrl} with model ${model}...`);

  const directReply = await callNvidiaChat({
    baseUrl,
    model,
    messages: [{ role: 'user', content: 'Say hello in one short sentence.' }],
  });
  console.log('Direct NVIDIA NIM Chat Completion reply:', directReply);

  initDatabase();

  const contacts = listContacts();
  const contact = contacts[0];
  if (!contact) {
    throw new Error('No contacts found in database for Telegram pipeline test.');
  }

  const incomingText = 'Hey, kya haal hai? Sunday ko free ho kya?';
  const automation = getAutomationConfig();
  const personality = getPersonalityConfig();
  const memories = listMemoriesForContact(contact.id);
  const recentMessages = listMessages(contact.id);

  const plan = evaluateDecisionContext({
    incomingText,
    contact,
    personality,
    automation,
    memories,
    trainingExamples: listTrainingExamples(),
    voiceClips: listVoiceClips(),
    links: listLinks(),
    products: listProducts(),
    promotionSettings: getWeeklyPromotionSettings(),
  });

  const pipelineResult = await generatePersonalAiReply({
    incomingText,
    contact,
    personality,
    automation,
    memories,
    recentMessages,
    trainingInstructions: listTrainingInstructions(),
    plan,
  });

  console.log('Telegram Decision Engine + NVIDIA NIM reply:', pipelineResult.replyText);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
