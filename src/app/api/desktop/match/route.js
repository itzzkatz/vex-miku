import { desktopRequest, isLoopbackRequest } from "../../../../lib/desktop-bridge.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

// POST /api/desktop/match { inMatch: boolean, watching: boolean }: tells the desktop Miku whether
// the player is in a match, so it can lock her (click-through, no drag, no resize) while playing.
// Local only; forwarded over the desktop app's local socket / named pipe.
export async function POST(request) {
  if (!isLoopbackRequest(request)) return Response.json({ ok: false, error: "local only" }, { status: 403, headers });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 1024) return Response.json({ ok: false, error: "too large" }, { status: 413, headers });
  let body;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: "invalid JSON" }, { status: 400, headers }); }
  if (!body || typeof body !== "object" || typeof body.inMatch !== "boolean") return Response.json({ ok: false, error: "inMatch must be true or false" }, { status: 400, headers });
  const watching = body.watching !== false;
  const result = await desktopRequest("POST", "/v1/model", { inMatch: body.inMatch && watching, watching });
  if (!result.ok) return Response.json({ ok: false, error: result.error || result.data?.error || "desktop Miku is not running" }, { status: 503, headers });
  return Response.json({ ok: true, matchLocked: Boolean(result.data?.matchLocked) }, { headers });
}
