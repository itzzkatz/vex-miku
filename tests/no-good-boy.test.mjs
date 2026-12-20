import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localLine, aiPromptFor } from "../src/lib/reactions.js";
import { REACTIONS, SCENE_REACTIONS, SCENE_CALLS, personalReaction, spotReaction, tacticalCall, reactionPrompt, momentPrompt } from "../src/lib/companion-events.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const banned = /good\s*boy/i;

test("no tracked file mentions good boy, except the AI instructions that forbid it", () => {
  const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  const allowed = new Set(["src/lib/reactions.js", "src/app/api/coach/route.js", "tests/no-good-boy.test.mjs"]);
  const hits = [];
  for (const file of files) {
    if (allowed.has(file)) continue;
    let text;
    try { text = readFileSync(path.join(ROOT, file), "utf8"); } catch { continue; }
    if (banned.test(text)) hits.push(file);
  }
  assert.deepEqual(hits, []);
  for (const file of ["src/lib/reactions.js", "src/app/api/coach/route.js"]) {
    const lines = readFileSync(path.join(ROOT, file), "utf8").split("\n").filter((l) => banned.test(l));
    for (const line of lines) assert.match(line, /never calls? the player "good boy"/i, `${file}: ${line.slice(0, 80)}`);
  }
});

test("no local Miku line contains good boy", () => {
  const keys = ["kill", "multikill", "death", "ally-kill", "enemy-kill", "other-kill", "spot", "spike-planted", "spike-defused", "clutch", "ace", "round-won", "round-lost", "match-won", "match-lost", "voice-shout", "voice-excited", "voice-silence", "voice-greeting", "voice-thanks", "voice-celebrate", "voice-frustrated", "voice-sad", "voice-help", "voice-compliment", "voice-question", "voice-chat", "win", "loss", "hype", "unknown-key"];
  const lines = [];
  for (const key of keys) for (const tone of ["sweet", "tease", "roast"]) for (let seed = 0; seed < 4; seed++) {
    lines.push(localLine({ key, killer: "Ally", victim: "Mate", where: "B Long", streak: key === "multikill" ? 3 : 1, text: "hello" }, tone, seed));
  }
  const walk = (v) => { if (typeof v === "string") lines.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
  walk(REACTIONS); walk(SCENE_REACTIONS); walk(SCENE_CALLS);
  for (const tone of ["sweet", "tease", "roast"]) {
    for (const [k, d] of [[2, 0], [1, 1], [0, 1], [1, 0]]) walk(personalReaction(k, d, tone));
    walk(spotReaction([{ location: "B Long", agent: "Unknown" }], tone));
    for (const scene of Object.keys(SCENE_CALLS)) walk(tacticalCall(scene, 0, 0, tone));
  }
  assert.ok(lines.length > 100);
  assert.deepEqual(lines.filter((l) => banned.test(l)), []);
});

test("AI prompts tell Miku not to call the player good boy", () => {
  for (const tone of ["sweet", "tease", "roast"]) {
    assert.match(aiPromptFor({ key: "kill", source: "killfeed" }, tone), /never calls the player "good boy"/);
    for (const type of ["win", "loss", "hype"]) assert.doesNotMatch(reactionPrompt(type, tone), banned);
    assert.doesNotMatch(momentPrompt({ scene: "ace", kills: 1, deaths: 0, spots: [] }, tone) || "", banned);
  }
});
