import 'dotenv/config';
import { callOllamaChat, DEFAULT_OLLAMA_HOST, DEFAULT_OLLAMA_MODEL } from '../server/ai/ollamaEngine.ts';

async function main() {
  const reply = await callOllamaChat({
    baseUrl: process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_HOST,
    model: DEFAULT_OLLAMA_MODEL,
    messages: [{ role: 'user', content: 'Say hello in one short sentence.' }],
  });
  console.log(reply);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
