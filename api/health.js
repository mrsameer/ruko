import { reply } from '../lib/sarvam.js';

export function GET() {
  return reply(200, { key: Boolean(process.env.SARVAM_API_KEY) });
}
