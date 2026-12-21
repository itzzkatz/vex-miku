import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import {
  BUSY_RETRY_MS, FALLBACK_DURATION_S, MAX_INTERVAL_MS, MEAN_INTERVAL_MS, MIN_INTERVAL_MS, PORTION_MAX_S, PORTION_MIN_S,
  SONG_SRC, START_TIMEOUT_MS, autoSingDecision, createSinger, nextIntervalMs, pickPortion,
} from "../src/lib/singing.js";

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

test("singing uses the local song file bundled in public/", () => {
  assert.equal(SONG_SRC, "/anamanaguchi-miku.mp3");
  const file = new URL("../public" + SONG_SRC, import.meta.url);
  assert.ok(existsSync(file), "public" + SONG_SRC + " exists");
  assert.ok(statSync(file).size > 1_000_000);
});

test("portions are 15 to 30 seconds and stay inside the song", () => {
  const rnd = seeded(7);
  for (const duration of [FALLBACK_DURATION_S, 200, 60, undefined, 0]) {
    const d = Number.isFinite(duration) && duration > 16 ? duration : FALLBACK_DURATION_S;
    for (let i = 0; i < 2000; i++) {
      const { start, length } = pickPortion(duration, rnd);
      assert.ok(length >= PORTION_MIN_S && length <= PORTION_MAX_S, `length ${length}`);
      assert.ok(start >= 0 && start + length <= d, `start ${start} length ${length} duration ${d}`);
    }
  }
});

test("automatic singing intervals are random and average about 10 minutes", () => {
  const rnd = seeded(42);
  const n = 200000;
  let sum = 0;
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const ms = nextIntervalMs(rnd);
    assert.ok(ms >= MIN_INTERVAL_MS && ms <= MAX_INTERVAL_MS);
    seen.add(ms);
    sum += ms;
  }
  const mean = sum / n;
  assert.ok(Math.abs(mean - MEAN_INTERVAL_MS) < 0.05 * MEAN_INTERVAL_MS, `mean ${mean}`);
  assert.ok(seen.size > 1000, "intervals vary");
});

test("automatic singing follows Speak lines aloud and waits for spoken lines", () => {
  assert.equal(autoSingDecision({ speakAloud: false, speechActive: false, singing: false }), "skip");
  assert.equal(autoSingDecision({ speakAloud: true, speechActive: true, singing: false }), "retry");
  assert.equal(autoSingDecision({ speakAloud: true, speechActive: false, singing: true }), "retry");
  assert.equal(autoSingDecision({ speakAloud: true, speechActive: false, singing: false }), "sing");
});

// Fake timers and a fake <audio> element.
function harness({ speakAloud = true, speechActive = false, random = seeded(3), playResult = "ok" } = {}) {
  let now = 0;
  let id = 0;
  const timers = new Map();
  const t = {
    setTimeout(fn, ms) { const k = ++id; timers.set(k, { fn, at: now + ms }); return k; },
    clearTimeout(k) { timers.delete(k); },
  };
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      let next = null;
      for (const [k, v] of timers) if (v.at <= end && (!next || v.at < next[1].at)) next = [k, v];
      if (!next) break;
      timers.delete(next[0]);
      now = next[1].at;
      next[1].fn();
      await flush();
    }
    now = end;
    await flush();
  }
  const calls = [];
  const listeners = new Map();
  const audio = {
    paused: true,
    currentTime: 0,
    duration: 238.65,
    readyState: 4,
    muted: false,
    playResult,
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name) { for (const fn of [...(listeners.get(name) || [])]) fn({ type: name }); },
    play() {
      calls.push(["play", this.currentTime]);
      if (this.playResult === "blocked") {
        const err = new Error("play() failed because the user didn't interact with the document first.");
        err.name = "NotAllowedError";
        return Promise.reject(err);
      }
      if (this.playResult === "fail") { const err = new Error("nope"); err.name = "NotSupportedError"; return Promise.reject(err); }
      this.paused = false;
      return Promise.resolve();
    },
    pause() { calls.push(["pause"]); this.paused = true; },
  };
  const flags = { speakAloud, speechActive };
  const states = [];
  const singer = createSinger({
    audioFactory: () => audio,
    speakAloud: () => flags.speakAloud,
    speechActive: () => flags.speechActive,
    onState: (s) => states.push(s.state),
    random,
    timers: t,
  });
  return { singer, audio, calls, flags, advance, states, pending: () => timers.size };
}
const flush = () => new Promise((r) => setImmediate(r));
const plays = (h) => h.calls.filter((c) => c[0] === "play");

test("Sing button plays a short portion from a random start and stops it after 15 to 30 seconds, even with Speak lines aloud off", async () => {
  const h = harness({ speakAloud: false });
  await flush();
  await h.singer.singNow();
  await flush();
  assert.equal(plays(h).length, 1);
  const start = plays(h)[0][1];
  const { length } = h.singer.getState().portion;
  assert.equal(start, h.singer.getState().portion.start);
  assert.ok(length >= PORTION_MIN_S && length <= PORTION_MAX_S);
  assert.ok(start + length <= 238.65);
  assert.equal(h.singer.getState().state, "singing");
  assert.equal(h.audio.paused, false);
  await h.advance((length - 0.5) * 1000);
  assert.equal(h.singer.getState().state, "singing");
  await h.advance(1000);
  assert.equal(h.singer.getState().state, "idle");
  assert.equal(h.audio.paused, true);
  h.singer.dispose();
});

test("automatic singing stays silent while Speak lines aloud is off", async () => {
  const h = harness({ speakAloud: false });
  await flush();
  await h.advance(MAX_INTERVAL_MS * 4);
  assert.equal(plays(h).length, 0, "never played");
  h.singer.dispose();
});

test("automatic singing plays when Speak lines aloud is on, and waits while a line is spoken", async () => {
  const h = harness({ speakAloud: true, speechActive: true });
  await flush();
  await h.advance(MAX_INTERVAL_MS + BUSY_RETRY_MS);
  assert.equal(plays(h).length, 0, "does not sing over a spoken line");
  h.flags.speechActive = false;
  await h.advance(BUSY_RETRY_MS);
  assert.equal(plays(h).length, 1, "sings once she is free");
  h.singer.dispose();
});

test("blocked autoplay is reported as blocked, and a later Sing press can play", async () => {
  const h = harness({ playResult: "blocked" });
  await flush();
  await h.singer.singNow();
  await flush();
  assert.equal(h.singer.getState().state, "blocked");
  h.audio.playResult = "ok";
  await h.singer.singNow();
  await flush();
  assert.equal(h.singer.getState().state, "singing");
  h.singer.dispose();
});

test("playback that never starts is reported as blocked", async () => {
  const h = harness();
  await flush();
  h.audio.play = () => { h.calls.push(["play", h.audio.currentTime]); return new Promise(() => {}); };
  await h.singer.singNow();
  await h.advance(START_TIMEOUT_MS + 10);
  assert.equal(h.singer.getState().state, "blocked");
  h.singer.dispose();
});

test("a song file that cannot be played is reported as unavailable", async () => {
  const h = harness({ playResult: "fail" });
  await flush();
  await h.singer.singNow();
  await flush();
  assert.equal(h.singer.getState().state, "unavailable");
  h.singer.dispose();

  const g = harness();
  await flush();
  await g.singer.singNow();
  await flush();
  g.audio.emit("error");
  assert.equal(g.singer.getState().state, "unavailable");
  g.singer.dispose();
});

test("turning Speak lines aloud off stops an automatic portion but not one started with Sing", async () => {
  const h = harness({ speakAloud: true });
  await flush();
  for (let i = 0; i < 40 && plays(h).length === 0; i++) await h.advance(60_000);
  assert.ok(plays(h).length >= 1, "automatic portion started");
  assert.equal(h.singer.getState().state, "singing");
  h.singer.speakAloudOff();
  assert.equal(h.singer.getState().state, "idle");
  await h.singer.singNow();
  await flush();
  assert.equal(h.singer.getState().state, "singing");
  h.singer.speakAloudOff();
  assert.equal(h.singer.getState().state, "singing");
  h.singer.dispose();
});
