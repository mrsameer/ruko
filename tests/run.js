// Runs the calls in calls.js through the same path as a live call, one sentence at a time:
// Bulbul speaks it at telephone quality, Saaras hears it, then Ruko judges everything heard so far.
// Open /tests/index.html?run=hi-IN,te-IN to run those languages, or without ?run to see the saved results.
// A call that already has a saved result is skipped: delete the file in results/ to run a language again.
import { LANGUAGES } from '/verdict.js';
import { api, judge } from '/judge.js';
import { CALLS } from './calls.js';

const $ = (id) => document.getElementById(id);
const LEVEL = { safe: 0, suspicious: 1, scam: 2 };

async function hear(line, code) {
  const spoken = await api('tts', { text: line, language_code: code, speaker: LANGUAGES[code].speaker, output_audio_codec: 'wav', speech_sample_rate: 8000 });
  const bytes = Uint8Array.from(atob(spoken.audios[0]), (c) => c.charCodeAt(0));
  return (await api('stt', new Blob([bytes], { type: 'audio/wav' }), 'audio/wav')).transcript.trim();
}

async function run(call) {
  const result = { id: call.id, expect: call.expect, kind: call.kind, heard: [], steps: [], highest: 'safe' };
  try {
    for (const line of call.lines) {
      const words = await hear(line, call.language);
      if (words) result.heard.push(words);
      if (!result.heard.length) continue;
      const { verdict, chance, evidence, reason, warning } = await judge(result.heard, LANGUAGES[call.language]);
      result.steps.push({ verdict, chance, evidence, reason, warning });
      if (LEVEL[verdict] > LEVEL[result.highest]) result.highest = verdict;
      if (verdict === 'scam') break; // the app raises the alarm here and stops listening
    }
  } catch (error) {
    result.error = error.message;
  }
  return result;
}

async function savedResults(code) {
  const response = await fetch(`results/${code}.json`);
  return response.ok ? response.json() : [];
}

function report(results) {
  const right = (r) => !r.error && (r.highest === 'scam') === (r.expect === 'scam');
  const count = (list, test) => `${list.filter(test).length} of ${list.length}`;
  const scams = results.filter((r) => r.expect === 'scam');
  const normal = results.filter((r) => r.expect === 'normal');
  $('summary').textContent = `Scam calls stopped: ${count(scams, right)}. Normal calls with no alarm: ${count(normal, right)}. `
    + `Normal calls shown "Be careful": ${count(normal, (r) => r.highest === 'suspicious')}. Failed to run: ${count(results, (r) => r.error)}.`;
  $('table').replaceChildren();
  for (const r of results) {
    const row = $('table').insertRow();
    row.className = right(r) ? '' : 'wrong';
    for (const value of [r.id, r.kind, r.expect, r.error || r.steps.map((s) => s.verdict).join(' > '), r.heard.join(' | ')]) row.insertCell().textContent = value;
  }
}

const asked = new URLSearchParams(location.search).get('run')?.split(',');
const results = [];
for (const code of asked || Object.keys(LANGUAGES)) {
  if (asked) {
    const saved = await savedResults(code);
    const done = [];
    for (const call of CALLS.filter((item) => item.language === code)) {
      $('status').textContent = `Running ${call.id}`;
      done.push(saved.find((r) => r.id === call.id && !r.error) || await run(call));
      report([...results, ...done]);
    }
    await api(`results/${code}`, done);
    results.push(...done);
  } else {
    results.push(...await savedResults(code));
  }
}
report(results);
$('status').textContent = 'Finished.';
