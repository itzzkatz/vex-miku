// Miku sings short portions of "Anamanaguchi - Miku ft. Hatsune Miku" from the local MP3
// bundled with the app (public/anamanaguchi-miku.mp3), played with an HTML <audio> element.
//
// - Each play is a short portion: a random start, 15 to 30 seconds long, then it stops.
// - On her own, Miku sings at random intervals that average about once every 10 minutes.
// - Automatic singing only happens while "Speak lines aloud" is on, and never starts while she
//   is speaking a line (it waits and tries again shortly after).
// - The Sing button is an explicit request: it plays even when "Speak lines aloud" is off.

export const SONG_SRC = "/anamanaguchi-miku.mp3";
export const SONG_TITLE = "Anamanaguchi - Miku ft. Hatsune Miku";
// Used until the audio element reports the real length (the MP3 is 3:58.65).
export const FALLBACK_DURATION_S = 238.65;

export const PORTION_MIN_S = 15;
export const PORTION_MAX_S = 30;
export const MEAN_INTERVAL_MS = 10 * 60_000;
export const MIN_INTERVAL_MS = 2 * 60_000;
export const MAX_INTERVAL_MS = 30 * 60_000;
export const BUSY_RETRY_MS = 20_000;
export const START_TIMEOUT_MS = 20_000;
export const LOAD_TIMEOUT_MS = 20_000;

const clamp01 = (x) => Math.min(0.9999999, Math.max(0, Number(x) || 0));

// Random start and length for one portion. The portion always ends before the song does.
export function pickPortion(durationS, random = Math.random) {
  const duration = Number.isFinite(durationS) && durationS > PORTION_MIN_S + 1 ? durationS : FALLBACK_DURATION_S;
  const maxLength = Math.min(PORTION_MAX_S, duration - 1);
  const length = PORTION_MIN_S + clamp01(random()) * (maxLength - PORTION_MIN_S);
  const maxStart = Math.max(0, duration - length - 0.5);
  const start = clamp01(random()) * maxStart;
  return { start: Math.round(start * 10) / 10, length: Math.round(length * 10) / 10 };
}

// Exponential waiting time (memoryless, like random events), mean 10 minutes, kept between
// 2 and 30 minutes so it never sings twice in a row or stays quiet for most of an hour.
export function nextIntervalMs(random = Math.random) {
  const u = clamp01(random());
  const wait = -Math.log(1 - u) * MEAN_INTERVAL_MS;
  return Math.round(Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, wait)));
}

// What an automatic singing time should do.
export function autoSingDecision({ speakAloud, speechActive, singing }) {
  if (!speakAloud) return "skip"; // Speak lines aloud is off: automatic singing stays silent
  if (speechActive || singing) return "retry"; // don't sing over a spoken line or another portion
  return "sing";
}

// Bubble text while she sings. No lyrics.
export const SINGING_TEXT = "♪ Singing a little bit of my song for you! ♪";

// Creates the <audio> element for the song inside host (kept in the page, hidden).
export function createSongAudio(host, doc = globalThis.document) {
  const audio = doc.createElement("audio");
  audio.src = SONG_SRC;
  audio.preload = "auto";
  audio.setAttribute("data-testid", "song-audio");
  audio.hidden = true;
  host.appendChild(audio);
  try { audio.load(); } catch { /* ignore */ }
  return audio;
}

// Creates the controller around an <audio>-like element factory.
// audioFactory() returns (or resolves to) an element with src/currentTime/duration/paused,
// play(), pause(), readyState and addEventListener/removeEventListener.
export function createSinger({
  audioFactory,
  speakAloud = () => false,
  speechActive = () => false,
  onState = () => {},
  random = Math.random,
  timers = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) },
  auto = true,
} = {}) {
  let audioPromise = null;
  let audio = null;
  let state = "idle"; // idle | loading | singing | blocked | unavailable
  let reason = "";
  let portion = null;
  let stopTimer = 0;
  let startTimer = 0;
  let autoTimer = 0;
  let nextAutoAt = 0;
  let disposed = false;
  let playSeq = 0;
  let manualPlay = false; // the current/last portion was started with the Sing button
  let unlisten = () => {};

  const set = (next, why = "") => {
    state = next;
    reason = why;
    onState({ state, reason, portion, nextAutoAt });
  };

  function listen(a) {
    const onPlaying = () => { if (state === "loading" || state === "blocked") markPlaying(); };
    const onEnded = () => { if (state === "singing") stopPortion("idle"); }; // song ended inside the portion
    const onError = () => {
      if (state !== "loading" && state !== "singing") return;
      playSeq++;
      clearPlayTimers();
      set("unavailable", "The song file could not be loaded.");
    };
    a.addEventListener?.("playing", onPlaying);
    a.addEventListener?.("ended", onEnded);
    a.addEventListener?.("error", onError);
    unlisten = () => {
      a.removeEventListener?.("playing", onPlaying);
      a.removeEventListener?.("ended", onEnded);
      a.removeEventListener?.("error", onError);
    };
  }

  function getAudio() {
    if (!audioPromise) {
      audioPromise = Promise.resolve().then(() => audioFactory()).then((a) => { audio = a; listen(a); return a; })
        .catch((err) => { audioPromise = null; throw err; });
    }
    return audioPromise;
  }

  // Waits until the element knows the song length (metadata loaded).
  function waitMetadata(a) {
    if (a.readyState >= 1 && Number.isFinite(a.duration) && a.duration > 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let timer = 0;
      const done = (err) => {
        timers.clearTimeout(timer);
        a.removeEventListener?.("loadedmetadata", ok);
        a.removeEventListener?.("error", bad);
        if (err) reject(err); else resolve();
      };
      const ok = () => done();
      const bad = () => done(new Error("audio-error"));
      a.addEventListener?.("loadedmetadata", ok);
      a.addEventListener?.("error", bad);
      timer = timers.setTimeout(() => done(), LOAD_TIMEOUT_MS);
    });
  }

  function clearPlayTimers() {
    timers.clearTimeout(stopTimer);
    timers.clearTimeout(startTimer);
    stopTimer = 0;
    startTimer = 0;
  }

  function stopPortion(next = "idle", why = "") {
    playSeq++;
    clearPlayTimers();
    try { audio?.pause?.(); } catch { /* ignore */ }
    if (state === "singing" || state === "loading" || state === "blocked") set(next, why);
  }

  function duration() {
    try { const d = audio?.duration; if (Number.isFinite(d) && d > 0) return d; } catch { /* ignore */ }
    return FALLBACK_DURATION_S;
  }

  function markPlaying(id = playSeq) {
    if (disposed || id !== playSeq || !portion) return;
    if (state === "singing") return;
    timers.clearTimeout(startTimer);
    set("singing");
    timers.clearTimeout(stopTimer);
    stopTimer = timers.setTimeout(() => { if (id === playSeq) stopPortion("idle"); }, portion.length * 1000);
  }

  function isBlockedError(err) {
    return err && (err.name === "NotAllowedError" || /not allowed|user gesture|interact/i.test(String(err.message || "")));
  }

  // Starts one short portion. Resolves to the resulting state.
  async function sing({ manual = false } = {}) {
    if (disposed) return state;
    if (!manual && autoSingDecision({ speakAloud: speakAloud(), speechActive: speechActive(), singing: state === "singing" }) !== "sing") return state;
    const id = ++playSeq;
    manualPlay = manual;
    clearPlayTimers();
    set("loading");
    let a;
    try {
      a = await getAudio();
      await waitMetadata(a);
    } catch {
      if (id === playSeq) set("unavailable", "The song file could not be loaded.");
      return state;
    }
    if (id !== playSeq || disposed) return state;
    portion = pickPortion(duration(), random);
    // Called right away (inside the click for the Sing button) so the browser treats it as a user action.
    let result;
    try {
      a.muted = false;
      a.currentTime = portion.start;
      result = a.play();
    } catch (err) {
      result = Promise.reject(err);
    }
    Promise.resolve(result).then(
      () => { if (id === playSeq && (state === "loading" || state === "blocked") && a.paused === false) markPlaying(id); },
      (err) => {
        if (id !== playSeq || disposed) return;
        timers.clearTimeout(startTimer);
        if (isBlockedError(err)) set("blocked", "The browser blocked playing sound automatically.");
        else set("unavailable", "The song could not be played (" + (err?.name || "error") + ").");
      },
    );
    // If playback has not started soon, the browser most likely blocked autoplay with sound.
    startTimer = timers.setTimeout(() => {
      if (id !== playSeq || state !== "loading") return;
      if (a.paused === false) markPlaying(id);
      else set("blocked", "The browser blocked playing sound automatically.");
    }, START_TIMEOUT_MS);
    return state;
  }

  function scheduleAuto(delay = nextIntervalMs(random)) {
    timers.clearTimeout(autoTimer);
    if (disposed || !auto) return;
    nextAutoAt = Date.now() + delay;
    autoTimer = timers.setTimeout(onAutoDue, delay);
  }

  async function onAutoDue() {
    if (disposed) return;
    const decision = autoSingDecision({ speakAloud: speakAloud(), speechActive: speechActive(), singing: state === "singing" || state === "loading" });
    if (decision === "retry") { scheduleAuto(BUSY_RETRY_MS); return; }
    scheduleAuto();
    if (decision === "sing") await sing({ manual: false });
  }

  if (auto) scheduleAuto();
  // Load the song early so the Sing button can start playback right away.
  void getAudio().catch(() => {});

  return {
    singNow: () => sing({ manual: true }),
    stop: () => stopPortion("idle"),
    // "Speak lines aloud" was switched off: stop a portion she started on her own.
    speakAloudOff() { if (!manualPlay && (state === "singing" || state === "loading")) stopPortion("idle"); },
    getAudio: () => audio,
    getState: () => ({ state, reason, portion, nextAutoAt }),
    dispose() {
      disposed = true;
      playSeq++;
      clearPlayTimers();
      timers.clearTimeout(autoTimer);
      try { audio?.pause?.(); } catch { /* ignore */ }
      unlisten();
    },
  };
}
