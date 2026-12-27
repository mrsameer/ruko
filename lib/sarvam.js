// Shared by the hosted routes in api/. The key stays on the server.
const LIMIT_PER_MINUTE = 120; // a live call uses about 75
const recent = new Map(); // per server instance: slows abuse down, does not fully prevent it

export function reply(status, data) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export const refuse = (status, message) => reply(status, { error: { message } });

// Returns a refusal, or nothing if the request may continue.
export function guard(request, maxBytes) {
  let origin;
  try { origin = new URL(request.headers.get('origin')).host; } catch { /* missing or invalid */ }
  if (!origin || origin !== request.headers.get('host')) return refuse(403, 'Open Ruko in your browser to use this.');
  if (Number(request.headers.get('content-length')) > maxBytes) return refuse(413, 'That is too large.');
  if (!process.env.SARVAM_API_KEY) return refuse(503, 'Ruko is not set up yet: SARVAM_API_KEY is missing.');

  const now = Date.now();
  const ip = request.headers.get('x-real-ip') || 'unknown';
  const times = (recent.get(ip) || []).filter((time) => now - time < 60_000);
  if (times.length >= LIMIT_PER_MINUTE) return refuse(429, 'Too many requests. Wait a minute and try again.');
  times.push(now);
  if (recent.size > 5000) recent.clear();
  recent.set(ip, times);
}

export async function sarvam(path, body) {
  const isForm = body instanceof FormData;
  try {
    const response = await fetch(`https://api.sarvam.ai${path}`, {
      method: 'POST',
      headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, ...(!isForm && { 'Content-Type': 'application/json' }) },
      body: isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(50_000),
    });
    const text = await response.text();
    if (!response.ok) console.error(path, response.status, text.slice(0, 500));
    return new Response(text, {
      status: response.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error(path, error.message);
    return refuse(502, 'Could not reach Sarvam. Try again.');
  }
}
