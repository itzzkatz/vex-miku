import test from "node:test";
import assert from "node:assert/strict";
import { classifySpeech, createVoiceActivity, rmsLevel } from "../src/lib/voice.js";
import { localLine, plainFromReply } from "../src/lib/reactions.js";

test("rms level", () => {
  assert.equal(rmsLevel(new Float32Array(10)), 0);
  assert.ok(Math.abs(rmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5])) - 0.5) < 1e-6);
});

test("voice activity detects speech, shouts and long silence", () => {
  const vad = createVoiceActivity({ silenceMs: 5000 });
  const events = [];
  let t = 0;
  const run = (level, ms) => { for (let i = 0; i < ms; i += 80) { events.push(...vad.push(level, t).map((e) => e.type)); t += 80; } };
  run(0.005, 1600); // quiet room
  run(0.05, 800); // talking
  run(0.005, 1000);
  run(0.4, 400); // shout
  run(0.005, 7000); // silence
  assert.ok(events.includes("speech-start"));
  assert.ok(events.includes("speech-end"));
  assert.ok(events.includes("shout"));
  assert.equal(events.filter((e) => e === "long-silence").length, 1);
});

test("quiet steady noise does not count as shouting", () => {
  const vad = createVoiceActivity();
  const events = [];
  for (let t = 0; t < 5000; t += 80) events.push(...vad.push(0.012, t));
  assert.equal(events.length, 0);
});

test("classifies what the player said", () => {
  assert.equal(classifySpeech("let's go that was clean").intent, "celebrate");
  assert.equal(classifySpeech("ugh I missed that").intent, "frustrated");
  assert.equal(classifySpeech("hey miku").intent, "greeting");
  assert.equal(classifySpeech("what should I do now").intent, "help");
  assert.equal(classifySpeech("thanks miku").intent, "thanks");
  assert.equal(classifySpeech("the weather today").intent, "chat");
  assert.equal(classifySpeech("").intent, "none");
});

test("local lines fill in names, places and multikills for every tone", () => {
  for (const tone of ["sweet", "tease", "roast"]) {
    assert.match(localLine({ key: "ally-kill", killer: "Jett" }, tone, 0), /Jett/);
    assert.match(localLine({ key: "spot", where: "upper left" }, tone, 0), /upper left/);
    assert.match(localLine({ key: "kill", streak: 3 }, tone, 0), /Triple kill/);
    assert.ok(localLine({ key: "death" }, tone, 0).length > 5);
  }
});

test("extracts plain text from OpenUI replies", () => {
  assert.equal(plainFromReply('root = VexReply("Nice shot!")'), "Nice shot!");
  assert.equal(plainFromReply('root = VexCall("Clutch!", "Play safe.")'), "Clutch! Play safe.");
});
