import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FISH_VOICE_ID, cleanTtsText, fishTts, parseEnvFile, readFishKey } from "../src/lib/fish-tts.js";

const mp3 = () => new Uint8Array(2048).fill(7);

test("sends the Miku voice request and returns MP3 bytes", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return new Response(mp3(), { status: 200 }); };
  const r = await fishTts("Enemy at B Long!", { apiKey: "test-key", fetchImpl, useCache: false });
  assert.equal(r.ok, true);
  assert.equal(r.model, "s3-pro-free");
  assert.equal(r.audio.length, 2048);
  assert.equal(calls[0].url, "https://api.fish.audio/v1/tts");
  assert.equal(calls[0].init.headers.model, "s3-pro-free");
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-key");
  assert.deepEqual(JSON.parse(calls[0].init.body), { text: "Enemy at B Long!", reference_id: FISH_VOICE_ID, format: "mp3" });
});

test("falls back to s3-pro when the free model is rejected", async () => {
  const models = [];
  const fetchImpl = async (_url, init) => { models.push(init.headers.model); return init.headers.model === "s3-pro-free" ? new Response("no", { status: 402 }) : new Response(mp3(), { status: 200 }); };
  const r = await fishTts("Clean pick!", { apiKey: "k", fetchImpl, useCache: false });
  assert.equal(r.ok, true);
  assert.equal(r.model, "s3-pro");
  assert.deepEqual(models, ["s3-pro-free", "s3-pro"]);
});

test("reports failures without the key, and skips Fish without a key", async () => {
  const r = await fishTts("Hi", { apiKey: "secret-value", fetchImpl: async () => new Response("bad", { status: 401 }), useCache: false });
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r).includes("secret-value"));
  let called = false;
  const none = await fishTts("Hi", { apiKey: "", fetchImpl: async () => { called = true; } });
  assert.equal(none.status, 503);
  assert.equal(called, false);
  assert.equal((await fishTts("   ", { apiKey: "k" })).status, 400);
  assert.equal(cleanTtsText("a\u0000b   c"), "a b c");
});

test("reads the key from the environment or a git-ignored .env.local", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fish-"));
  assert.equal(readFishKey(dir, {}), "");
  writeFileSync(path.join(dir, ".env.local"), "# comment\nTHESYS_API_KEY=x\nFISH_AUDIO_API_KEY=\"from-file\"\n");
  assert.equal(readFishKey(dir, {}), "from-file");
  assert.equal(readFishKey(dir, { FISH_AUDIO_API_KEY: "from-env" }), "from-env");
  assert.deepEqual(parseEnvFile("export A='1'\nB=2"), { A: "1", B: "2" });
});
