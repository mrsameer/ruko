import { guard, refuse, sarvam } from '../lib/sarvam.js';
import { LANGUAGES, SAMPLE_SPEAKERS } from '../public/verdict.js';

const SPEAKERS = [...Object.values(LANGUAGES).map(({ speaker }) => speaker), ...Object.values(SAMPLE_SPEAKERS)];

export async function POST(request) {
  const refusal = guard(request, 10_000);
  if (refusal) return refusal;

  const { text, language_code, speaker } = (await request.json().catch(() => null)) || {};
  if (typeof text !== 'string' || !text.trim() || text.length > 480 || !LANGUAGES[language_code] || !SPEAKERS.includes(speaker)) {
    return refuse(400, 'Only Ruko warnings can be spoken.');
  }
  return sarvam('/text-to-speech', {
    text, language_code, speaker, output_audio_codec: 'wav', model: process.env.TTS_MODEL || 'bulbul:v4-flash',
  });
}
