import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FISH_BUILTIN_KEY, normalizeFishBuiltin } from "../src/lib/voice-categories.js";

test("Fish Audio for built-in lines: default on, remembers off", () => {
  assert.equal(FISH_BUILTIN_KEY, "miku-help-fish-builtin");
  assert.equal(normalizeFishBuiltin(null), true);
  assert.equal(normalizeFishBuiltin("true"), true);
  assert.equal(normalizeFishBuiltin("false"), false);
  assert.equal(normalizeFishBuiltin(false), false);
  assert.equal(normalizeFishBuiltin("junk"), true);
});

test("panel: toggle exists, is saved, and silences built-in lines on the panel and desktop Miku when off", () => {
  const src = readFileSync(new URL("../src/app/vex-web.jsx", import.meta.url), "utf8");
  assert.match(src, /data-testid="fish-builtin"/);
  assert.match(src, /Fish Audio for built-in lines<\/label>/);
  assert.match(src, /localStorage\.setItem\(FISH_BUILTIN_KEY/);
  assert.match(src, /if \(builtinVoiceOff\(builtin\)\) return;/);
  assert.match(src, /if \(!late\) say\(shown\.text, event\.source, \{ builtin \}\);/);
  assert.match(src, /present\(entry, true\); \/\/ AI failed: the built-in local line is used, once/);
  assert.match(src, /textOnly: builtinVoiceOff\(builtin\)/);
  assert.match(src, /say\(spokenTextFromReply\(reply\), "chat", \{ builtin \}\);/);
});

test("voice players ask Fish Audio first and fall back to speech synthesis only if Fish fails", () => {
  const web = readFileSync(new URL("../src/lib/speech-player.js", import.meta.url), "utf8");
  assert.ok(web.indexOf('fetchImpl("/api/tts"') < web.indexOf("browserSpeak(line, id"));
  const desk = readFileSync(new URL("../desktop/renderer/miku-desktop.js", import.meta.url), "utf8");
  assert.ok(desk.indexOf("const fish = await speakFish(text, seq)") < desk.indexOf("const synth = speakSynth(text)"));
});
