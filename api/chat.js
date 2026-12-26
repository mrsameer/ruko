import { guard, refuse, sarvam } from '../lib/sarvam.js';
import { LANGUAGES, systemPrompt, verdictRequest } from '../public/verdict.js';

const MAX_TRANSCRIPT = 8000;

export async function POST(request) {
  const refusal = guard(request, 100_000);
  if (refusal) return refusal;

  // Rebuild the request from Ruko's own prompt, so this cannot be used as a general chatbot.
  const body = await request.json().catch(() => null);
  const language = Object.values(LANGUAGES).find((item) => systemPrompt(item) === body?.messages?.[0]?.content);
  const transcript = body?.messages?.[1]?.content;
  if (!language || typeof transcript !== 'string') return refuse(400, 'Only Ruko call checks are allowed.');

  const safe = verdictRequest([], language);
  safe.messages[1].content = transcript.slice(-MAX_TRANSCRIPT);
  return sarvam('/v2/chat/completions', safe);
}
