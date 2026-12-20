import { desktopRequest, isLoopbackRequest } from "../../../lib/desktop-bridge.js";
import { normalizeDismiss, normalizeReaction } from "../../../../desktop/reactions.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

// GET /api/desktop: is the desktop Miku running on this computer?
export async function GET(request) {
  if (!isLoopbackRequest(request)) return Response.json({ connected: false, reason: "local only" }, { status: 403, headers });
  const health = await desktopRequest("GET", "/v1/health");
  return Response.json({ connected: Boolean(health.ok && health.data?.ready), running: health.ok, reason: health.ok ? "" : health.error || "desktop Miku is not running" }, { headers });
}

// POST /api/desktop: forward one reaction { text, reply (OpenUI Lang), source, emote, label, detail, key, seconds }.
export async function POST(request) {
  if (!isLoopbackRequest(request)) return Response.json({ ok: false, error: "local only" }, { status: 403, headers });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 8192) return Response.json({ ok: false, error: "too large" }, { status: 413, headers });
  let body;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: "invalid JSON" }, { status: 400, headers }); }
  const reaction = normalizeDismiss(body) || normalizeReaction(body);
  if (!reaction) return Response.json({ ok: false, error: "reaction needs text" }, { status: 400, headers });
  const result = await desktopRequest("POST", "/v1/command", { reaction });
  if (!result.ok) return Response.json({ ok: false, error: result.error || result.data?.error || "desktop Miku did not accept the reaction" }, { status: 503, headers });
  return Response.json({ ok: true, reaction }, { headers });
}
