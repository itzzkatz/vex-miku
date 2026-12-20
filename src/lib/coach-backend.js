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
  if (typeof env.THESYS_API_KEY === "string" && env.THESYS_API_KEY.trim()) return "";
  if (env.NODE_ENV === "development" && isLocalHost(host)) return PREVIEW_BASE_URL;
  return "";
}
