import { fishTts, readFishKey } from "../../../lib/fish-tts.js";
import { isLoopbackRequest } from "../../../lib/desktop-bridge.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

// GET /api/tts: whether a Fish Audio key is configured (never the key itself).
export async function GET(request) {
  if (!isLoopbackRequest(request)) return Response.json({ available: false }, { status: 403, headers });
  return Response.json({ available: Boolean(readFishKey()) }, { headers });
}

// POST /api/tts { text }: MP3 of the line in the Fish Audio Miku voice, or JSON error so the
// page falls back to browser speech synthesis.
export async function POST(request) {
  if (!isLoopbackRequest(request)) return Response.json({ ok: false, error: "local only" }, { status: 403, headers });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 4096) return Response.json({ ok: false, error: "too large" }, { status: 413, headers });
  let body;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: "invalid JSON" }, { status: 400, headers }); }
  const result = await fishTts(body?.text, { apiKey: readFishKey() });
  if (!result.ok) return Response.json({ ok: false, error: result.error }, { status: result.status, headers });
  return new Response(result.audio, { headers: { ...headers, "content-type": "audio/mpeg", "x-tts-model": result.model } });
}
