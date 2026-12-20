import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_VOICE_CATEGORIES, VOICE_CATEGORIES, normalizeVoiceCategories, voiceAllowedForSource } from "../src/lib/voice-categories.js";
import { normalizeReaction } from "../desktop/reactions.mjs";

test("voice categories default to on", () => {
  assert.deepEqual(normalizeVoiceCategories(null), { killfeed: true, minimap: true, banner: true });
  assert.deepEqual(normalizeVoiceCategories(undefined), DEFAULT_VOICE_CATEGORIES);
  assert.deepEqual(normalizeVoiceCategories("not json"), DEFAULT_VOICE_CATEGORIES);
  assert.deepEqual(normalizeVoiceCategories("[false]"), DEFAULT_VOICE_CATEGORIES);
  assert.deepEqual(VOICE_CATEGORIES.map((c) => c.label), ["Kill feed", "Minimap", "HUD banners"]);
});

test("saved voice category choices are restored, invalid values fall back to on", () => {
  assert.deepEqual(normalizeVoiceCategories('{"killfeed":false,"minimap":true}'), { killfeed: false, minimap: true, banner: true });
  assert.deepEqual(normalizeVoiceCategories({ banner: false, minimap: "no" }), { killfeed: true, minimap: true, banner: false });
});

test("a category that is off silences only its own source", () => {
  const cats = { killfeed: false, minimap: true, banner: false };
  assert.equal(voiceAllowedForSource("killfeed", cats), false);
  assert.equal(voiceAllowedForSource("banner", cats), false);
  assert.equal(voiceAllowedForSource("minimap", cats), true);
  for (const source of ["voice", "chat", "manual", undefined]) assert.equal(voiceAllowedForSource(source, cats), true);
  assert.equal(voiceAllowedForSource("killfeed", undefined), true);
});

test("desktop reaction keeps the speak flag (false = show text only)", () => {
  assert.equal(normalizeReaction({ text: "Nice shot!", source: "killfeed" }).speak, true);
  assert.equal(normalizeReaction({ text: "Nice shot!", source: "killfeed", speak: false }).speak, false);
  assert.equal(normalizeReaction({ text: "Nice shot!", source: "killfeed", speak: "false" }).speak, true);
});
