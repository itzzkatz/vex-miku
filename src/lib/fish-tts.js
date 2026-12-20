// Fish Audio text-to-speech for Miku's voice. Server side only: this module reads the
// FISH_AUDIO_API_KEY secret and must never be imported by browser or renderer code.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const FISH_TTS_URL = "https://api.fish.audio/v1/tts";
// "Hatsune Miku (Text To Speech)" on Fish Audio (a community voice, not an official Crypton one).
export const FISH_VOICE_ID = "acc8237220d8470985ec9be6c4c480a9";
export const FISH_MODELS = ["s3-pro-free", "s3-pro"];
export const MAX_TTS_CHARS = 400;

const cache = new Map(); // text -> mp3 Buffer (small LRU, avoids paying for repeated lines)
const CACHE_MAX = 60;

// Reads KEY=VALUE lines from a .env file. Only used for keys missing from the environment.
export function parseEnvFile(text) {
  const out = {};
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[m[1]] = value;
  }
  return out;
}

// The key from the environment, or from .env.local / .env in the project folder (git-ignored).
// Never log or return this value to a client.
export function readFishKey(root = process.cwd(), env = process.env) {
  const fromEnv = typeof env.FISH_AUDIO_API_KEY === "string" ? env.FISH_AUDIO_API_KEY.trim() : "";
  if (fromEnv) return fromEnv;
  for (const name of [".env.local", ".env"]) {
    const file = path.join(root, name);
    try {
      if (!existsSync(file)) continue;
      const value = (parseEnvFile(readFileSync(file, "utf8")).FISH_AUDIO_API_KEY || "").trim();
      if (value) return value;
    } catch { /* ignore unreadable files */ }
  }
  return "";
}

export function cleanTtsText(text) {
  if (typeof text !== "string") return "";
  return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TTS_CHARS);
}

// Returns { ok: true, audio: Buffer, model } or { ok: false, status, error }.
export async function fishTts(text, { apiKey, fetchImpl = globalThis.fetch, timeoutMs = 15000, useCache = true } = {}) {
  const clean = cleanTtsText(text);
  if (!clean) return { ok: false, status: 400, error: "text required" };
  if (!apiKey) return { ok: false, status: 503, error: "Fish Audio key not configured" };
  if (useCache && cache.has(clean)) {
    const hit = cache.get(clean);
    cache.delete(clean);
    cache.set(clean, hit);
    return { ok: true, audio: hit.audio, model: hit.model, cached: true };
  }
  let last = { ok: false, status: 502, error: "Fish Audio request failed" };
  for (const model of FISH_MODELS) {
    let res;
    try {
      res = await fetchImpl(FISH_TTS_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", model },
        body: JSON.stringify({ text: clean, reference_id: FISH_VOICE_ID, format: "mp3" }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      return { ok: false, status: 502, error: error?.name === "TimeoutError" ? "Fish Audio timed out" : "Fish Audio unreachable" };
    }
    if (res.ok) {
      const audio = Buffer.from(await res.arrayBuffer());
      if (audio.length < 64) { last = { ok: false, status: 502, error: "Fish Audio returned no audio" }; continue; }
      if (useCache) {
        cache.set(clean, { audio, model });
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      }
      return { ok: true, audio, model };
    }
    last = { ok: false, status: 502, upstream: res.status, error: `Fish Audio returned ${res.status}` };
    // Free model rejected (not available on this account or plan): try the paid model once.
    if (![400, 402, 403, 404, 422].includes(res.status)) break;
  }
  return last;
}
