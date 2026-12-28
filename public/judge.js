// Judging a call, shared by the page and the tests in tests/, so both take the same path.
import { VERDICT_SCHEMA, checkRequest, inLanguage, settle, verdictRequest } from './verdict.js';

const RETRY_MS = [1000, 3000, 6000]; // waits after 'too many requests', so one busy moment does not end a call

export async function api(path, body, type = 'application/json', tries = 0) {
  const response = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body: type === 'application/json' ? JSON.stringify(body) : body,
  });
  if (response.status === 429 && tries < RETRY_MS.length) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS[tries]));
    return api(path, body, type, tries + 1);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Sarvam returned error ${response.status}`);
  return data;
}

// The model occasionally returns an empty or cut-off answer, so try once more before giving up.
export async function judge(lines, language) {
  const [result, chance] = await Promise.all([explain(lines, language), scamChance(lines)]);
  return { ...settle(result, chance), chance };
}

export function explain(lines, language) {
  return requestVerdict(lines, language).catch((error) => {
    console.warn('Retrying verdict:', error.message);
    return requestVerdict(lines, language);
  });
}

// The second check only adds caution, so the call goes on without it if it fails.
async function scamChance(lines) {
  try {
    return (await api('check', checkRequest(lines))).answers.kind.probabilities.pressure;
  } catch (error) {
    console.warn('Second check failed:', error.message);
    return null;
  }
}

async function requestVerdict(lines, language) {
  const data = await api('chat', verdictRequest(lines, language));
  const content = data.choices[0].message.content || '';
  const result = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1));
  if (!VERDICT_SCHEMA.properties.verdict.enum.includes(result.verdict)) throw new Error('Ruko could not judge this call.');
  // The model sometimes leaks markup into a sentence. Drop it: the fixed wording is used instead.
  for (const field of ['evidence', 'reason', 'warning', 'reply']) if (/[<>]/.test(result[field])) result[field] = '';
  // It also sometimes answers in the wrong language. The evidence is the caller's own words, so any language is right there.
  for (const field of ['reason', 'warning', 'reply']) if (!inLanguage(result[field], language)) result[field] = '';
  return result;
}
