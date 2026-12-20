import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseVoiceLine, waitsForAiLine } from "../src/lib/one-voice-line.js";

test("AI lines are awaited for game events, mic reactions and buttons, not for chat", () => {
  for (const source of ["killfeed", "minimap", "banner", "voice", "manual"]) assert.equal(waitsForAiLine(true, source), true);
  assert.equal(waitsForAiLine(true, "chat"), false);
  assert.equal(waitsForAiLine(false, "killfeed"), false);
});

test("with AI lines on, only the AI line is spoken when it arrives", () => {
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "Insane flick, bestie!" } }), { speak: "Insane flick, bestie!", fromAi: true });
});

test("if the AI fails, times out or returns nothing usable, the local line is spoken once", () => {
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: false } }), { speak: "Clean pick!", fromAi: false });
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "" } }), { speak: "Clean pick!", fromAi: false });
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "…" } }), { speak: "Clean pick!", fromAi: false });
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!" }), { speak: "Clean pick!", fromAi: false });
});

test("an event replaced by a newer one while waiting is not spoken", () => {
  assert.equal(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "Wow" }, superseded: true }).speak, null);
});

test("the panel speaks at most once per action and sends the first desktop line as text only while waiting for AI", () => {
  const src = readFileSync(new URL("../src/app/vex-web.jsx", import.meta.url), "utf8");
  const show = src.slice(src.indexOf("const show = useCallback"), src.indexOf("const drain = useCallback"));
  // no immediate local speech when the AI line is awaited
  assert.match(show, /if \(!waitForAi\) \{\s*if \(!late\) say\(entry\.text, event\.source, \{ builtin: true \}\);\s*toDesktop\(late \|\| builtinVoiceOff\(true\) \? \{ \.\.\.entry, textOnly: true \} : entry\);\s*\} else \{\s*toDesktop\(\{ \.\.\.entry, textOnly: true \}\);/);
  assert.equal((show.match(/say\(/g) || []).length, 2); // one in the no-AI branch, one in finishVoice
  assert.match(src, /speak: !line\.textOnly && voiceAllowedForSource/);
  // chat replies speak once each
  const chat = src.slice(src.indexOf("async function replyToText"), src.indexOf("// Debug helpers"));
  assert.equal((chat.match(/say\(/g) || []).length, 2); // success path and failure path, one each
});
