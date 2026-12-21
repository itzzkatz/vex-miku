import test from "node:test";
import assert from "node:assert/strict";

// Minimal browser stand-ins: Fish Audio is unavailable (503), so lines use speech synthesis,
// whose utterances finish only when the test says so.
const spoken = [];
let currentUtterance = null;
class FakeUtterance {
  constructor(text) { this.text = text; }
}
const synth = {
  cancel() { if (currentUtterance) { const u = currentUtterance; currentUtterance = null; u.onerror?.(); } },
  speak(u) { spoken.push(u.text); currentUtterance = u; u.onstart?.(); },
};
globalThis.SpeechSynthesisUtterance = FakeUtterance;
globalThis.window = { speechSynthesis: synth };
const fetchImpl = async () => ({ ok: false, status: 503, headers: { get: () => "application/json" } });
const tick = () => new Promise((r) => setImmediate(r));
function endCurrent() { const u = currentUtterance; currentUtterance = null; u?.onend?.(); }
const say = (text) => speakLine(text, { fetchImpl });

const { speakLine, stopSpeaking, speechQueueState } = await import("../src/lib/speech-player.js");

test("web: a line arriving while she speaks is dropped, never cuts her off, and is not played later", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  stopSpeaking();
  spoken.length = 0;
  say("first line");
  await tick();
  assert.equal(await say("second line"), null);
  assert.equal(await say("third line"), null);
  await tick();
  assert.deepEqual(spoken, ["first line"]);
  assert.equal(currentUtterance?.text, "first line"); // still the first line
  assert.deepEqual(speechQueueState(), { playing: "first line", waiting: [] });
  endCurrent();
  await tick();
  t.mock.timers.tick(10000);
  await tick();
  assert.deepEqual(spoken, ["first line"]); // nothing was kept to play later
  assert.deepEqual(speechQueueState(), { playing: null, waiting: [] });
  say("next event");
  await tick();
  assert.deepEqual(spoken, ["first line", "next event"]); // an event arriving while free is spoken
  endCurrent();
  await tick();
});

test("web: a line longer than 10 s is never cut off; a line arriving meanwhile is dropped", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  stopSpeaking();
  spoken.length = 0;
  say("long line");
  await tick();
  t.mock.timers.tick(12000);
  assert.equal(await say("during long line"), null);
  await tick();
  assert.deepEqual(spoken, ["long line"]);
  endCurrent();
  await tick();
  t.mock.timers.tick(1000);
  await tick();
  assert.deepEqual(spoken, ["long line"]);
  say("after long line");
  await tick();
  assert.deepEqual(spoken, ["long line", "after long line"]);
  endCurrent();
  await tick();
});

test("web: lines arriving during the 10 s gap are dropped; a line arriving after the gap starts right away", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  stopSpeaking();
  spoken.length = 0;
  say("one");
  await tick();
  endCurrent();
  await tick();
  t.mock.timers.tick(1000);
  assert.equal(await say("two"), null);
  t.mock.timers.tick(1000);
  assert.equal(await say("three"), null);
  await tick();
  assert.deepEqual(speechQueueState().waiting, []);
  t.mock.timers.tick(4000); // 6 s after start: still inside the 10 s gap
  await tick();
  assert.equal(await say("gap line"), null);
  t.mock.timers.tick(4000); // 10 s after start: the gap has ended
  await tick();
  assert.deepEqual(spoken, ["one"]); // nothing kept to play when the gap ended
  t.mock.timers.tick(100);
  say("four");
  await tick();
  assert.deepEqual(spoken, ["one", "four"]);
  endCurrent();
  await tick();
});

test("web: turning Speak off stops the current line, and nothing is waiting", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  stopSpeaking();
  spoken.length = 0;
  say("playing");
  await tick();
  assert.equal(await say("dropped"), null);
  await tick();
  stopSpeaking();
  await tick();
  t.mock.timers.tick(10000);
  await tick();
  assert.deepEqual(spoken, ["playing"]);
  assert.equal(currentUtterance, null);
  assert.deepEqual(speechQueueState(), { playing: null, waiting: [] });
  say("after");
  await tick();
  assert.deepEqual(spoken, ["playing", "after"]);
  endCurrent();
  await tick();
});

test("panel: an event that waited in the reaction queue is shown but not spoken, on the panel or desktop Miku", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/app/vex-web.jsx", import.meta.url), "utf8");
  const drain = src.slice(src.indexOf("const drain = useCallback"), src.indexOf("const pushEvents = useCallback"));
  // events that have to wait, or sit behind another event, are marked as waited
  assert.match(drain, /window\.setTimeout\(drain, Math\.max\(100, showingUntil\.current - now\)\);\s*return;/);
  assert.equal((drain.match(/e\.waited = true/g) || []).length, 2);
  assert.match(drain, /shownLate\.current = next\.waited === true;/);
  const show = src.slice(src.indexOf("const show = useCallback"), src.indexOf("const drain = useCallback"));
  assert.match(show, /const late = shownLate\.current;/);
  assert.match(show, /if \(!late\) say\(shown\.text, event\.source, \{ builtin \}\);/);
  assert.match(show, /toDesktop\(late \|\| builtinVoiceOff\(builtin\) \? \{ \.\.\.shown, textOnly: true \} : shown\);/);
});

test("desktop: no waiting line is kept", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../desktop/renderer/miku-desktop.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /pendingVoice/);
  assert.match(src, /if \(voiceUnavailable\(\)\) return Promise\.resolve\(false\); \/\/ dropped: no queue/);
});
