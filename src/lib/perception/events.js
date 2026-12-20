import { namesMatch, normalizeName } from "./hud.js";

// Turns OCR'd kill-feed rows into the player's own kill/death events.
// rows: [{ killer, victim, killerSide, victimSide }]
// Only the player's own kill-feed name matters: the player on the killer side is the player's
// kill, the player on the victim side is the player's death. Rows without the player's name are
// ignored, and so is every row when no player name is set. Other players' names are never put
// into the returned events (only into an internal dedupe id that is not shown or sent anywhere).
export function classifyFeedRows(rows, playerName) {
  const events = [];
  const me = typeof playerName === "string" ? playerName.trim() : "";
  if (!me) return events;
  for (const row of Array.isArray(rows) ? rows : []) {
    const killer = typeof row?.killer === "string" ? row.killer.trim() : "";
    const victim = typeof row?.victim === "string" ? row.victim.trim() : "";
    if (!killer && !victim) continue;
    if (killer && victim && namesMatch(killer, victim)) continue;
    const mine = killer && namesMatch(killer, me);
    const myDeath = victim && namesMatch(victim, me);
    if (!mine && !myDeath) continue;
    const kind = mine ? "kill" : "death";
    const id = `${normalizeName(killer) || "?"}>${normalizeName(victim) || "?"}`;
    events.push(kind === "kill" ? { id, kind, killer: me, victim: "" } : { id, kind, killer: "", victim: me });
  }
  return events;
}

// Dedupes events that stay on screen across frames, and tracks streaks for multikills.
export function createEventGate({ ttlMs = 12_000, streakMs = 9_000 } = {}) {
  const seen = new Map();
  const streaks = new Map();
  return {
    feed(events, now) {
      for (const [id, at] of seen) if (now - at > ttlMs) seen.delete(id);
      const fresh = [];
      for (const event of events) {
        const known = seen.has(event.id);
        seen.set(event.id, now);
        if (known) continue;
        const killerKey = normalizeName(event.killer) || event.id;
        const streak = streaks.get(killerKey);
        const count = streak && now - streak.lastAt <= streakMs ? streak.count + 1 : 1;
        streaks.set(killerKey, { count, lastAt: now });
        fresh.push({ ...event, streak: count });
      }
      return fresh;
    },
    once(key, now, cooldownMs) {
      const at = seen.get(key);
      seen.set(key, now);
      return at === undefined || now - at >= cooldownMs;
    },
    reset() {
      seen.clear();
      streaks.clear();
    },
  };
}

export function multikillLabel(streak) {
  return { 2: "Double kill", 3: "Triple kill", 4: "Quadra kill", 5: "ACE" }[streak] || (streak > 5 ? "ACE" : "");
}

// Requires a minimap marker to be seen in two consecutive checks before reporting it.
export function createSpotTracker({ confirmFrames = 2, cooldownMs = 14_000 } = {}) {
  let previous = [];
  const reported = new Map();
  const key = (spot) => `${Math.round(spot.nx * 12)}:${Math.round(spot.ny * 12)}`;
  return {
    update(spots, now) {
      for (const [k, at] of reported) if (now - at > cooldownMs * 3) reported.delete(k);
      const confirmed = [];
      for (const spot of spots) {
        const near = previous.some((p) => Math.hypot(p.nx - spot.nx, p.ny - spot.ny) < 0.06);
        if (!near && confirmFrames > 1) continue;
        const k = key(spot);
        const at = reported.get(k);
        if (at !== undefined && now - at < cooldownMs) {
          reported.set(k, now);
          continue;
        }
        reported.set(k, now);
        confirmed.push(spot);
      }
      previous = spots;
      return confirmed;
    },
    reset() {
      previous = [];
      reported.clear();
    },
  };
}

// Banners must be read the same way twice in a row, and repeat only after a cooldown.
// A banner that is still on screen (unchanged info) is never reported again, even after the
// cooldown: it must disappear first (goneReads reads in a row that are not this banner).
export function createBannerTracker({ cooldownMs = 20_000, goneReads = 1 } = {}) {
  let last = "none";
  const reported = new Map();
  const active = new Map(); // scene -> consecutive reads that were not this scene
  return {
    update(scene, now) {
      for (const [s, misses] of active) {
        if (s === scene) active.set(s, 0);
        else if (misses + 1 >= goneReads) active.delete(s);
        else active.set(s, misses + 1);
      }
      const stable = scene !== "none" && scene === last;
      last = scene;
      if (!stable) return null;
      if (active.has(scene)) return null; // unchanged banner still on screen
      const at = reported.get(scene);
      if (at !== undefined && now - at < cooldownMs) { active.set(scene, 0); return null; }
      reported.set(scene, now);
      active.set(scene, 0);
      return scene;
    },
    reset() {
      last = "none";
      reported.clear();
      active.clear();
    },
  };
}
