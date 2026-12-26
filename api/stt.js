import { guard, refuse, sarvam } from '../lib/sarvam.js';

const MAX_BYTES = 1_500_000; // far above one six-second chunk

export async function POST(request) {
  const refusal = guard(request, MAX_BYTES);
  if (refusal) return refusal;

  const type = (request.headers.get('content-type') || '').split(';')[0];
  if (!/^audio\/(webm|wav|mp4|ogg)$/.test(type)) return refuse(415, 'Send audio only.');
  const audio = await request.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > MAX_BYTES) return refuse(413, 'That audio is empty or too large.');

  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `call.${type.split('/')[1]}`);
  form.append('model', 'saaras:v4');
  form.append('mode', 'codemix');
  form.append('language_code', 'unknown');
  return sarvam('/speech-to-text', form);
}
