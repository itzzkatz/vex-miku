import { createHash } from "node:crypto";
import { SCENE_REACTIONS } from "./companion-events.js";

export function classifyObservation(raw, playerName) {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  let data;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!data || !Array.isArray(data.feed)) return null;
  const scene = typeof data.scene === "string" && Object.hasOwn(SCENE_REACTIONS, data.scene) ? data.scene : "none";
  const target = normalizeName(playerName);
  const feed = [];
  const seen = new Set();
  if (target) {
    for (const row of data.feed.slice(0, 6)) {
      const killer = normalizeName(row?.killer);
      const victim = normalizeName(row?.victim);
      if (!killer || !victim || killer === victim) continue;
      const kind = killer === target ? "kill" : victim === target ? "death" : null;
      if (!kind) continue;
      const id = createHash("sha256").update(JSON.stringify([killer, victim])).digest("hex");
      if (seen.has(id)) continue;
      seen.add(id);
      feed.push({ id, kind });
    }
  }
  const spots = [];
  const seenSpots = new Set();
  for (const value of Array.isArray(data.spots) ? data.spots : []) {
    if (spots.length >= 3) break;
    const raw = typeof value === "string" ? { location: value } : value;
    const location = normalizeLocation(raw?.location ?? raw?.area);
    if (!location) continue;
    const id = createHash("sha256").update(location.toLowerCase()).digest("hex");
    if (seenSpots.has(id)) continue;
    seenSpots.add(id);
    spots.push({ id, location, agent: normalizeAgent(raw?.agent) });
  }
  return { scene, feed, spots };
}

function normalizeName(value) {
  if (typeof value !== "string" || /[\r\n#]/u.test(value)) return "";
  const name = value.trim();
  return name.length <= 40 ? name.normalize("NFC").toLowerCase() : "";
}

function normalizeLocation(value) {
  if (typeof value !== "string") return "";
  const location = value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim().normalize("NFC");
  return location.length > 0 && location.length <= 60 ? location : "";
}

function normalizeAgent(value) {
  if (typeof value !== "string") return "";
  const agent = value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim().normalize("NFC");
  if (!agent || agent.length > 24 || /^(unknown|unknown agent|none|unclear)$/i.test(agent) || !/^[\p{L}\p{N} /'-]+$/u.test(agent)) return "";
  return agent;
}
