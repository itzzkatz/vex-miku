// Turns a red minimap marker into a named Valorant callout when the map is known and the
// minimap is fixed. Otherwise the caller keeps the old 3x3 grid label.
import { MAP_CALLOUTS, MAP_NAMES } from "./callout-data.js";

export { MAP_CALLOUTS, MAP_NAMES };

// Where the map name can show up on screen, as fractions of the frame:
// the scoreboard (Tab) header, the buy phase header, and the loading / agent select screens.
export const MAP_TEXT_REGIONS = [
  { x: 0.2, y: 0.0, w: 0.6, h: 0.2 },
  { x: 0.0, y: 0.0, w: 1.0, h: 1.0 },
];

const normalizeMapKey = (value) => String(value || "").toLowerCase().replace(/[^a-z]/g, "");

export function canonicalMapName(value) {
  const key = normalizeMapKey(value);
  return MAP_NAMES.find((name) => normalizeMapKey(name) === key) || null;
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Finds a map name in OCR text. Exact word match first; otherwise one OCR mistake is allowed
// for names of 5+ letters (for example "ASCENT" read as "ASCENI"). Returns null when unsure.
export function findMapNameInText(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const words = text.toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return null;
  const found = new Set();
  for (const word of words) {
    const exact = canonicalMapName(word);
    if (exact) found.add(exact);
  }
  if (found.size === 1) return [...found][0];
  if (found.size > 1) return null;
  for (const word of words) {
    if (word.length < 4) continue;
    for (const name of MAP_NAMES) {
      const target = normalizeMapKey(name);
      const tolerance = target.length >= 5 ? 1 : 0;
      if (tolerance && Math.abs(word.length - target.length) <= 1 && editDistance(word, target) <= tolerance) found.add(name);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

// Remembers the map for the match. A manual pick wins over detection. A detected map must be
// read the same way twice before it is trusted, and replaces an earlier detected map only
// when a different name is read twice (a new match on another map).
export function createMapMemory({ confirmReads = 2 } = {}) {
  let manual = null;
  let detected = null;
  let candidate = null;
  let candidateCount = 0;
  return {
    setManual(name) {
      manual = canonicalMapName(name);
      return manual;
    },
    observe(text) {
      const name = findMapNameInText(text);
      if (!name) return null;
      if (name === candidate) candidateCount++;
      else { candidate = name; candidateCount = 1; }
      if (candidateCount >= confirmReads && detected !== name) {
        detected = name;
        return name;
      }
      return null;
    },
    current() {
      if (manual) return { map: manual, how: "manual" };
      if (detected) return { map: detected, how: "detected" };
      return { map: null, how: "unknown" };
    },
    resetDetected() {
      detected = null;
      candidate = null;
      candidateCount = 0;
    },
  };
}

const TIE_DISTANCE = 0.004;

// Nearest callout anchor to a normalized minimap point.
export function nearestCallout(mapName, nx, ny) {
  const map = MAP_CALLOUTS[canonicalMapName(mapName)];
  if (!map || !Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  const ds = map.callouts.map((c) => ({ name: c.name, d: Math.hypot(c.x - nx, c.y - ny) })).sort((p, q) => p.d - q.d);
  if (!ds.length) return null;
  // Callouts stacked on different floors (Pearl Mid Shops and B Club) share one minimap point.
  // Name both rather than guess the floor.
  const tied = ds.filter((c) => c.d - ds[0].d <= TIE_DISTANCE);
  const next = ds.find((c) => c.d - ds[0].d > TIE_DISTANCE);
  return { name: tied.map((c) => c.name).join(" / "), distance: ds[0].d, margin: next ? next.d - ds[0].d : Infinity };
}


// Maps a detected marker's crop-relative position to minimap-relative position.
// bounds: { x0, y0, x1, y1 } of the minimap square inside the crop, in crop pixels.
export function markerToMinimap(spot, crop, bounds) {
  if (!bounds) return { nx: spot.nx, ny: spot.ny };
  const px = spot.nx * crop.width;
  const py = spot.ny * crop.height;
  return {
    nx: (px - bounds.x0) / Math.max(1, bounds.x1 - bounds.x0),
    ny: (py - bounds.y0) / Math.max(1, bounds.y1 - bounds.y0),
  };
}

// Finds the square the minimap is drawn in, inside the top-left crop, using the bright
// grey/white minimap lines and walls. Returns null when it cannot find a plausible square,
// in which case the whole crop is treated as the minimap.
export function findMinimapBounds(img) {
  const { width, height, data } = img;
  if (width < 40 || height < 40) return null;
  const colScore = new Float32Array(width);
  const rowScore = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Minimap walls are light and low saturation; ignore saturated HUD colours.
      if (lum >= 120 && max - min <= 60) {
        colScore[x]++;
        rowScore[y]++;
      }
    }
  }
  const span = (score, n, minCount) => {
    let a = -1, b = -1;
    for (let i = 0; i < n; i++) if (score[i] >= minCount) { if (a < 0) a = i; b = i; }
    return [a, b];
  };
  const minCount = Math.max(2, Math.round(Math.min(width, height) * 0.015));
  const [x0, x1] = span(colScore, width, minCount);
  const [y0, y1] = span(rowScore, height, minCount);
  if (x0 < 0 || y0 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w < width * 0.45 || h < height * 0.45) return null;
  if (w / h < 0.8 || w / h > 1.25) return null;
  // Make it square around its centre, using the larger side.
  const side = Math.max(w, h);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { x0: cx - side / 2, y0: cy - side / 2, x1: cx + side / 2, y1: cy + side / 2 };
}

// Decides the label for one marker.
// context: { map, fixedOrientation }
// Returns { where, callout, grid, precise, map }.
export function labelSpot(spot, context = {}, crop = null, bounds = null) {
  const grid = spot.location;
  const map = canonicalMapName(context.map);
  if (!map || context.fixedOrientation === false) {
    return { where: grid, callout: null, grid, precise: false, map: map || null, reason: !map ? "map unknown" : "minimap rotating" };
  }
  const p = crop ? markerToMinimap(spot, crop, bounds) : { nx: spot.nx, ny: spot.ny };
  if (p.nx < -0.02 || p.nx > 1.02 || p.ny < -0.02 || p.ny > 1.02) {
    return { where: grid, callout: null, grid, precise: false, map, reason: "marker outside minimap" };
  }
  const near = nearestCallout(map, p.nx, p.ny);
  // Far from every anchor means the point is off the playable map (or bounds were wrong).
  if (!near || near.distance > 0.16) {
    return { where: grid, callout: null, grid, precise: false, map, reason: "no callout nearby" };
  }
  return { where: near.name, callout: near.name, grid, precise: true, map, distance: near.distance, mx: p.nx, my: p.ny };
}
