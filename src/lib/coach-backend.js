export const PREVIEW_BASE_URL = "https://valorant-strategy-overlay-rg8u--preview.freemilk.app";

export function isLocalHost(host) {
  if (typeof host !== "string") return false;
  const value = host.trim().toLowerCase();
  if (!value) return false;
  const hostname = value.startsWith("[") ? value.slice(1, value.indexOf("]")) : value.split(":")[0];
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function resolveCoachBackend({ env = {}, host = "" } = {}) {
  const explicit = typeof env.COACH_API_BASE_URL === "string" ? env.COACH_API_BASE_URL.trim() : "";
  if (explicit) return explicit.replace(/\/+$/, "");
  const hasKey = (v) => typeof v === "string" && Boolean(v.trim());
  if (hasKey(env.THESYS_API_KEY) || hasKey(env.THESYS_API_KEY_BACKUP) || hasKey(env.THESYS_API_KEY_THIRD)) return "";
  if (env.NODE_ENV === "development" && isLocalHost(host)) return PREVIEW_BASE_URL;
  return "";
}
