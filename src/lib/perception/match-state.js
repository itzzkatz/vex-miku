// "In a Valorant match" detection for locking the desktop Miku during play.
// Works on plain { data, width, height } RGBA frames so it can be unit tested in Node.
//
// Signal: the in-match minimap in the top-left crop. Its walkable areas are a light,
// desaturated gray that forms one big connected shape with crisp outlines. Menus, loading
// screens and promo art do not have that shape there. Kill-feed rows, minimap enemy markers
// and in-match banners also count as evidence. A match-won / match-lost banner ends it.
import { REGIONS, cropRegion } from "./hud.js";

// Fixed analysis grid for the minimap crop (the crop is 0.2 x 0.34 of the frame).
const GRID_W = 80;
const GRID_H = 78;

export const MINIMAP_HUD = {
  minGrayShare: 0.12,
  minLargestShare: 0.1,
  minEdgeShare: 0.03,
};

function isMapGray(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx - mn < 28 && mx > 95 && mx < 215;
}

// Box-downscales an RGBA crop to GRID_W x GRID_H and returns luma + gray mask.
function toGrid(img) {
  const { width, height, data } = img;
  const luma = new Float32Array(GRID_W * GRID_H);
  const gray = new Uint8Array(GRID_W * GRID_H);
  for (let gy = 0; gy < GRID_H; gy++) {
    const y0 = Math.floor((gy * height) / GRID_H);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / GRID_H));
    for (let gx = 0; gx < GRID_W; gx++) {
      const x0 = Math.floor((gx * width) / GRID_W);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / GRID_W));
      let r = 0, g = 0, b = 0, n = 0, grayCount = 0;
      for (let y = y0; y < y1 && y < height; y++) {
        for (let x = x0; x < x1 && x < width; x++) {
          const i = (y * width + x) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
          if (isMapGray(data[i], data[i + 1], data[i + 2])) grayCount++;
        }
      }
      const p = gy * GRID_W + gx;
      r /= n; g /= n; b /= n;
      luma[p] = 0.299 * r + 0.587 * g + 0.114 * b;
      // Majority of the source pixels in this cell are map gray.
      gray[p] = grayCount * 2 >= n ? 1 : 0;
    }
  }
  return { luma, gray };
}

function largestComponent(mask) {
  const seen = new Uint8Array(mask.length);
  const stack = [];
  let best = 0;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || seen[p]) continue;
    let n = 0;
    stack.push(p);
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop();
      n++;
      const x = q % GRID_W;
      const y = (q - x) / GRID_W;
      if (x > 0 && mask[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack.push(q - 1); }
      if (x < GRID_W - 1 && mask[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack.push(q + 1); }
      if (y > 0 && mask[q - GRID_W] && !seen[q - GRID_W]) { seen[q - GRID_W] = 1; stack.push(q - GRID_W); }
      if (y < GRID_H - 1 && mask[q + GRID_W] && !seen[q + GRID_W]) { seen[q + GRID_W] = 1; stack.push(q + GRID_W); }
    }
    if (n > best) best = n;
  }
  return best;
}

// Measures the minimap crop: share of map-gray pixels, largest connected gray shape,
// and share of strong luma edges (map outlines).
export function minimapHudFeatures(frame) {
  const crop = cropRegion(frame, REGIONS.minimap);
  const { luma, gray } = toGrid(crop);
  let grayCount = 0;
  for (let p = 0; p < gray.length; p++) grayCount += gray[p];
  let edges = 0, pairs = 0;
  for (let y = 0; y < GRID_H - 1; y++) {
    for (let x = 0; x < GRID_W - 1; x++) {
      const p = y * GRID_W + x;
      if (Math.abs(luma[p + 1] - luma[p]) > 25) edges++;
      if (Math.abs(luma[p + GRID_W] - luma[p]) > 25) edges++;
      pairs += 2;
    }
  }
  const total = GRID_W * GRID_H;
  return { grayShare: grayCount / total, largestShare: largestComponent(gray) / total, edgeShare: edges / pairs };
}

export function minimapHudPresent(frame, limits = MINIMAP_HUD) {
  const f = minimapHudFeatures(frame);
  return f.grayShare >= limits.minGrayShare && f.largestShare >= limits.minLargestShare && f.edgeShare >= limits.minEdgeShare;
}

const IN_MATCH_BANNERS = new Set(["spike-planted", "spike-defused", "ace", "clutch", "round-won", "round-lost"]);
const MATCH_END_BANNERS = new Set(["match-won", "match-lost"]);

// Combines the per-frame observations into { hud, matchOver }.
// obs: { minimapHud, feedRows, spots, bannerScene }
export function matchEvidence({ minimapHud = false, feedRows = 0, spots = 0, bannerScene = "none" } = {}) {
  const matchOver = MATCH_END_BANNERS.has(bannerScene);
  const hud = Boolean(minimapHud) || feedRows > 0 || spots > 0 || IN_MATCH_BANNERS.has(bannerScene);
  return { hud: hud && !matchOver, matchOver };
}

// Hysteresis:
// - enter: HUD evidence for enterMs (brief misses under missGraceMs do not reset it)
// - stay: stays in match while evidence was seen within holdMs (buy menu, scoreboard, menus)
// - end: match-won/lost banner, no evidence for holdMs, or watching stopped
// - after a match-end banner, it does not re-enter until the HUD has been gone for rearmMs
export function createMatchTracker({ enterMs = 1500, missGraceMs = 800, holdMs = 60_000, rearmMs = 4000 } = {}) {
  let inMatch = false;
  let enterStart = null;
  let enterLastHit = null;
  let lastHud = -Infinity;
  let ended = false;
  let endedLastHud = -Infinity;
  let reason = "not watching";

  function reset(why) {
    inMatch = false;
    enterStart = null;
    enterLastHit = null;
    ended = false;
    reason = why;
  }

  return {
    update({ hud = false, matchOver = false, watching = true } = {}, now = Date.now()) {
      if (!watching) {
        reset("not watching");
        return false;
      }
      if (matchOver) {
        if (inMatch || !ended) reason = "match ended";
        inMatch = false;
        enterStart = null;
        enterLastHit = null;
        ended = true;
        endedLastHud = hud ? now : endedLastHud;
        return false;
      }
      if (ended) {
        if (hud) endedLastHud = now;
        else if (now - endedLastHud >= rearmMs || endedLastHud === -Infinity) ended = false;
        if (ended) return false;
      }
      if (hud) lastHud = now;
      if (!inMatch) {
        if (hud) {
          if (enterStart === null) enterStart = now;
          enterLastHit = now;
          if (now - enterStart >= enterMs) {
            inMatch = true;
            reason = "in match";
          }
        } else if (enterStart !== null && now - enterLastHit > missGraceMs) {
          enterStart = null;
          enterLastHit = null;
        }
      } else if (now - lastHud >= holdMs) {
        inMatch = false;
        enterStart = null;
        enterLastHit = null;
        reason = "HUD gone";
      }
      return inMatch;
    },
    get inMatch() { return inMatch; },
    get reason() { return reason; },
    reset() { reset("reset"); lastHud = -Infinity; },
  };
}
