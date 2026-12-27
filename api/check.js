import { guard, refuse, sarvam } from '../lib/sarvam.js';
import { checkRequest } from '../public/verdict.js';

const MAX_TRANSCRIPT = 8000;

export async function POST(request) {
  const refusal = guard(request, 100_000);
  if (refusal) return refusal;

  // Rebuild the request from Ruko's own question, so this cannot be used for anything else.
  const body = await request.json().catch(() => null);
  const intro = checkRequest([]).state;
  if (typeof body?.state !== 'string' || !body.state.startsWith(intro)) return refuse(400, 'Only Ruko call checks are allowed.');
  return sarvam('/v2/systemone', checkRequest([body.state.slice(intro.length).slice(-MAX_TRANSCRIPT)]));
}
