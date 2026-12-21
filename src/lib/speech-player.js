// Plays Miku's lines in the web app: Fish Audio through the local /api/tts route first, and the
// browser's speech synthesis voice if that is unavailable. The API key stays on the server.
//
// One line at a time, no queue, at most one line every MIN_GAP_MS:
// - A new line never cuts off the line being spoken.
// - A line that arrives while a line is being prepared or spoken is dropped (it resolves to null)
//   and is never played later.
// - A line may start only when the previous line has finished AND at least MIN_GAP_MS have
//   passed since the previous line started. A line that arrives during that gap is dropped too.
// - Once the line has finished and the gap has passed, the next line that arrives is spoken.
// - stopSpeaking() (Speak turned off) stops the current line.

const MIN_GAP_MS = 10000;

let audio = null;
let audioUrl = null;
let seq = 0;
let fishDownUntil = 0; // after a failure, skip Fish for a while instead of waiting every line

let current = null; // { line, startedAt, finish(engine) } while a line is being prepared or played
let playingText = null; // text of the current line once it is actually audible
let lastStartAt = -Infinity; // when the previous line started playing

function stopAudio() {
  if (audio) { try { audio.pause(); } catch { /* ignore */ } }
  audio = null;
  if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
}

export function stopSpeaking() {
  seq++;
  lastStartAt = -Infinity;
  const active = current;
  current = null;
  playingText = null;
  stopAudio();
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  active?.finish(null);
}

// For debugging/tests: what is playing. Nothing ever waits (no queue).
export function speechQueueState() {
  return { playing: playingText, waiting: [] };
}

// True while a line is being prepared or spoken, or while the 10 s gap since the last start runs.
export function speechBusy() {
  return Boolean(current) || Date.now() < lastStartAt + MIN_GAP_MS;
}

// True only while a line is being prepared or spoken (not during the 10 s gap afterwards).
export function speechActive() {
  return Boolean(current);
}

// Safety net: if an "ended" event never arrives, move on after a generous estimate of the line.
function maxLineMs(text) {
  return Math.max(8000, text.length * 150 + 4000);
}

function browserSpeak(text, id, done) {
  if (!window.speechSynthesis) return false;
  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.pitch = 1.35;
    const timer = setTimeout(done, maxLineMs(text));
    const finish = () => { clearTimeout(timer); done(); };
    utterance.onstart = () => { if (id === seq) playingText = text; };
    if (current) current.startedAt = Date.now();
    lastStartAt = Date.now();
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch { return false; }
}

// Plays one line and resolves when it has finished: { engine, started }.
async function playOne(line, fetchImpl, id, slot) {
  const ended = slot.ended;
  const finish = (value) => slot.finish(value);
  let engine = null;
  if (Date.now() >= fishDownUntil) {
    try {
      const res = await fetchImpl("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: line }),
        signal: AbortSignal.timeout(15000),
      });
      if (id !== seq) return { engine: null, started: false, ended };
      if (res.ok && (res.headers.get("content-type") || "").includes("audio")) {
        const blob = await res.blob();
        if (id !== seq) return { engine: null, started: false, ended };
        audioUrl = URL.createObjectURL(blob);
        const el = new Audio(audioUrl);
        audio = el;
        const timer = setTimeout(() => finish("fish"), maxLineMs(line));
        const done = () => { clearTimeout(timer); if (audio === el) stopAudio(); finish("fish"); };
        el.addEventListener("ended", done);
        el.addEventListener("error", done);
        try {
          await el.play();
          if (id !== seq) return { engine: null, started: false, ended };
          slot.startedAt = Date.now();
          lastStartAt = slot.startedAt;
          playingText = line;
          return { engine: "fish", started: true, ended };
        } catch {
          clearTimeout(timer);
          if (id !== seq) return { engine: null, started: false, ended };
          stopAudio();
        }
      } else {
        fishDownUntil = Date.now() + (res.status === 503 ? 10 * 60_000 : 30_000);
      }
    } catch {
      if (id !== seq) return { engine: null, started: false, ended };
      fishDownUntil = Date.now() + 30_000;
    }
  }
  if (browserSpeak(line, id, () => finish("browser"))) engine = "browser";
  else finish(null);
  return { engine, started: engine !== null, ended };
}

async function play(line, fetchImpl, resolve) {
  const id = seq;
  const slot = { line, startedAt: null, finish: () => {} };
  slot.ended = new Promise((r) => { slot.finish = r; });
  current = slot;
  let result;
  try {
    result = await playOne(line, fetchImpl, id, slot);
  } catch {
    result = { engine: null, started: false, ended: Promise.resolve(null) };
  }
  resolve(id === seq ? result.engine : null);
  await result.ended;
  if (current !== slot) return; // stopped meanwhile
  current = null;
  playingText = null;
  // If the line never became audible, do not hold the next one back.
  if (slot.startedAt === null) lastStartAt = -Infinity;
}

// Asks Miku to say a line. It starts now if she is free; if she is speaking or still in the
// 10 s gap after the previous start, the line is dropped and never played later (no queue).
// Resolves to "fish", "browser" or null once that line starts playing (or is dropped/stopped).
export function speakLine(text, { fetchImpl = globalThis.fetch } = {}) {
  const line = typeof text === "string" ? text.trim() : "";
  if (!line || line === "…") return Promise.resolve(null);
  if (speechBusy()) return Promise.resolve(null); // dropped: no queue
  return new Promise((resolve) => { void play(line, fetchImpl, resolve); });
}
