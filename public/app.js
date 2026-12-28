import { LANGUAGES } from './verdict.js';
import { api, explain, judge } from './judge.js';
import { TEXT } from './text.js';

const $ = (id) => document.getElementById(id);

// Fictional calls, voiced by Bulbul and kept as sound files so they start at once. Hearing and judging them is live.
const SAMPLE_CLIPS = 3;

// The microphone is cut at a pause in speech when possible, so words are not split.
const MIN_CHUNK_MS = 2000;
const MAX_CHUNK_MS = 5000;
const PAUSE_MS = 300;
const SILENCE = 0.003; // loudness (RMS) below which a chunk holds no speech
let session = null; // one guarded call; replaced or cleared when it ends
let text; // the page's own words in the chosen language
let sourceKey = 'hears';
let judged = null; // the last explained call: its words and verdict, to explain it again in another language
let alarm = null; // the caller's words behind the current alarm, for the family alert
const clipCache = {};

for (const [code, { name }] of Object.entries(LANGUAGES)) $('language').add(new Option(name, code));

// Start in the last language chosen here, else the browser's, else Hindi.
function firstLanguage() {
  const wanted = [localStorage.getItem('language'), ...navigator.languages.map((tag) => `${tag.split('-')[0].replace(/^or$/, 'od')}-IN`)];
  return wanted.find((code) => LANGUAGES[code]) || 'hi-IN';
}

function translatePage() {
  const code = $('language').value;
  text = TEXT[code];
  document.documentElement.lang = code.replace('od-', 'or-');
  for (const element of document.querySelectorAll('[data-text]')) element.textContent = text[element.dataset.text];
  $('source').textContent = text[sourceKey];
  $('check').hidden = true;
  $('phoneNote').textContent = '';
  offerHelp();
  // An explanation already on screen is in the old language: show the fixed wording at once, then the reason again.
  const { state } = document.body.dataset;
  const { stop, caution } = LANGUAGES[code];
  if (state === 'scam') show('scam', stop, caution);
  else if (state === 'suspicious') show('suspicious', text.careful, caution);
  else if (state === 'safe') show('safe', text.safe, text.safeDetail);
  else {
    $('call').hidden = true;
    show('idle', text.idle, text.idleDetail);
  }
  explainAgain(code);
}

// Only the wording changes with the language. The verdict stays, so a language switch can never clear a warning.
async function explainAgain(code) {
  const call = judged;
  if (!call || call.verdict === 'suspicious') return; // a caution always uses the fixed wording
  try {
    const result = await explain(call.lines, LANGUAGES[code]);
    if (judged !== call || session || $('language').value !== code || result.verdict !== call.verdict) return;
    if (call.verdict === 'safe') show('safe', text.safe, result.reason || text.safeDetail);
    else show('scam', LANGUAGES[code].stop, result.warning || result.reason || LANGUAGES[code].caution, result.reply);
  } catch (error) {
    console.warn('Keeping the fixed wording:', error.message);
  }
}

async function speak(words, code, speaker) {
  const data = await api('tts', { text: words.slice(0, 480), language_code: code, speaker, output_audio_codec: 'wav' });
  const bytes = Uint8Array.from(atob(data.audios[0]), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: 'audio/wav' });
}

function play(blob, call) {
  return new Promise((resolve, reject) => {
    const audio = new Audio(URL.createObjectURL(blob));
    const done = () => { URL.revokeObjectURL(audio.src); resolve(); };
    call.audio = audio;
    call.endAudio = () => { audio.pause(); done(); };
    audio.onended = done;
    audio.onerror = () => reject(new Error('This browser could not play the audio.'));
    audio.play().catch(reject);
  });
}

function show(state, headline, detail, reply = '') {
  document.body.dataset.state = state;
  $('headline').textContent = headline;
  $('detail').textContent = detail;
  $('say').textContent = reply && `“${reply}”`;
  $('say').hidden = !reply;
}

// Shown only with an alarm. A web page cannot send a WhatsApp message by itself: the listener presses send.
function offerHelp() {
  $('help').hidden = !alarm;
  if (!alarm) return;
  const phone = localStorage.getItem('family') || ''; // without a number, WhatsApp asks whom to send to
  const message = `${alarm.sample ? `${text.test}\n\n` : ''}${text.alert.replace('{words}', () => alarm.words)}`;
  $('tell').href = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  $('callFamily').hidden = !phone;
  $('callFamily').href = `tel:+${phone}`;
}

// Returns the number with its country code, or '' if it is not a mobile number. India is assumed without a +.
function cleanPhone(typed) {
  const digits = typed.replace(/\D/g, '');
  if (typed.trim().startsWith('+') && !digits.startsWith('91')) return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
  const mobile = digits.match(/^(?:91|0)?([6-9]\d{9})$/);
  return mobile ? `91${mobile[1]}` : '';
}

function setBusy(busy) {
  $('family').hidden = busy;
  for (const id of ['listen', 'scam', 'normal']) $(id).hidden = busy;
  $('stop').hidden = !busy;
  $('language').disabled = busy;
}

function begin(source) {
  sourceKey = source;
  end();
  alarm = null;
  judged = null;
  offerHelp();
  const code = $('language').value;
  session = { code, language: LANGUAGES[code], lines: [], pending: 0, work: Promise.resolve(), verdict: 'safe', judged: false };
  $('transcript').replaceChildren();
  $('check').hidden = true;
  $('source').textContent = text[source];
  $('call').hidden = false;
  setBusy(true);
  return session;
}

function releaseMicrophone(call) {
  clearInterval(call.timer);
  if (call.recorder?.state === 'recording') call.recorder.stop();
  call.stream?.getTracks().forEach((track) => track.stop());
  if (call.context?.state !== 'closed') call.context?.close();
}

function end() {
  const call = session;
  session = null;
  if (!call) return;
  releaseMicrophone(call);
  call.endAudio?.();
  setBusy(false);
}

function fail(call, error, message = text.error) {
  if (session !== call) return;
  console.error(error);
  end();
  judged = null;
  show('idle', text.stopped, message);
}

// Chunks are handled in order. A verdict waits until the queue is empty, so it uses the latest words.
function hear(blob, call) {
  call.pending++;
  call.work = call.work.then(async () => {
    if (session !== call || call.verdict === 'scam') return;
    const { transcript } = await api('stt', blob, blob.type.split(';')[0]);
    call.pending--;
    if (session !== call) return;
    if (transcript?.trim()) {
      call.lines.push(transcript.trim());
      const item = document.createElement('li');
      item.textContent = transcript.trim();
      $('transcript').append(item);
      call.unjudged = true;
    }
    if (call.pending || !call.unjudged) return;
    call.unjudged = false;
    const result = await judge(call.lines, call.language);
    if (session === call) await act(result, call);
  }).catch((error) => fail(call, error));
  return call.work;
}

async function act(result, call) {
  const alarmed = result.verdict === 'scam' && result.chance >= 0.5; // a figure on a normal call would only worry people
  $('check').hidden = !alarmed;
  if (alarmed) $('check').textContent = text.check.replace('{n}', Math.round(result.chance * 100));
  if (!result.reason.trim() && result.verdict === call.verdict && call.judged) return; // keep the last explanation
  call.judged = true;
  call.verdict = result.verdict;
  judged = { lines: [...call.lines], verdict: result.verdict };
  if (result.verdict === 'safe') return show('safe', text.safe, result.reason || text.safeDetail);
  if (result.verdict === 'suspicious') return show('suspicious', text.careful, call.language.caution);

  const words = result.warning || result.reason || call.language.caution;
  // Stop the microphone first, so Ruko does not hear itself.
  releaseMicrophone(call);
  call.endAudio?.();
  show('scam', call.language.stop, words, result.reply);
  alarm = { words: result.evidence.trim().slice(0, 300), sample: sourceKey === 'hearsSample' };
  offerHelp();
  const voice = await speak(`${call.language.stop} ${words}`, call.code, call.language.speaker);
  if (session !== call) return;
  await play(voice, call);
  if (session === call) end();
}

async function listen() {
  const call = begin('hears');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
    if (session !== call) return stream.getTracks().forEach((track) => track.stop());
    call.stream = stream;
    show('safe', text.listening, text.micDetail);
    call.context = new AudioContext();
    const analyser = call.context.createAnalyser();
    analyser.fftSize = 2048;
    call.context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    const record = () => {
      const recorder = new MediaRecorder(stream);
      const started = performance.now();
      let peak = 0;
      let lastLoud = started;
      call.recorder = recorder;
      recorder.ondataavailable = ({ data }) => {
        if (session !== call || call.verdict === 'scam') return;
        record(); // a fresh recorder makes every chunk a complete file
        // Silence is not sent: speech recognition can invent words for it.
        if (data.size && peak >= SILENCE) hear(data, call);
      };
      recorder.start();
      call.timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
        const now = performance.now();
        peak = Math.max(peak, level);
        if (level > peak * 0.25) lastLoud = now;
        const paused = now - started > MIN_CHUNK_MS && now - lastLoud > PAUSE_MS;
        if (paused || now - started > MAX_CHUNK_MS) {
          clearInterval(call.timer);
          recorder.stop();
        }
      }, 50);
    };
    record();
  } catch (error) {
    fail(call, error, error.name === 'NotAllowedError' ? text.micError : text.error);
  }
}

function loadClips(kind) {
  return Promise.all(Array.from({ length: SAMPLE_CLIPS }, async (_, i) => {
    const response = await fetch(`samples/${kind}-${i + 1}.wav`);
    if (!response.ok) throw new Error(`Sample call missing: ${response.status}`);
    return new Blob([await response.arrayBuffer()], { type: 'audio/wav' });
  }));
}

async function playSample(kind) {
  const call = begin('hearsSample');
  try {
    clipCache[kind] ||= await loadClips(kind);
    if (session !== call) return;
    show('safe', text.listening, text.sampleDetail);
    for (const clip of clipCache[kind]) {
      await play(clip, call);
      if (session !== call || call.verdict === 'scam') return;
      hear(clip, call); // sent only after it was heard, as with the microphone
    }
    await call.work;
    if (session === call && call.verdict !== 'scam') end();
  } catch (error) {
    fail(call, error);
  }
}

$('language').value = firstLanguage();
$('language').onchange = () => {
  localStorage.setItem('language', $('language').value);
  translatePage();
};
$('phone').value = localStorage.getItem('family')?.replace(/^/, '+') || '';
$('family').onsubmit = (event) => {
  event.preventDefault();
  const typed = $('phone').value.trim();
  const phone = cleanPhone(typed);
  if (typed && !phone) return $('phoneNote').textContent = text.badPhone;
  if (phone) localStorage.setItem('family', phone);
  else localStorage.removeItem('family'); // saving an empty box forgets the number
  $('phone').value = phone && `+${phone}`;
  $('phoneNote').textContent = phone ? text.saved : '';
  offerHelp();
};
translatePage();

$('listen').onclick = listen;
$('scam').onclick = () => playSample('scam');
$('normal').onclick = () => playSample('normal');
$('stop').onclick = () => {
  const warned = session?.verdict === 'scam';
  end();
  if (warned) return;
  judged = null;
  show('idle', text.idle, text.idleDetail);
};

fetch('/api/health').then((r) => r.json()).then(({ key }) => {
  if (!key) show('idle', 'One step left.', 'Add your Sarvam key to the .env file, then reload this page.');
}).catch(() => {});
