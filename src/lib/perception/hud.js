// Local, in-browser perception of the Valorant HUD. Everything here works on
// plain { data, width, height } RGBA buffers so it can be unit tested in Node.

export const REGIONS = {
  minimap: { x: 0, y: 0, w: 0.2, h: 0.34 },
  banner: { x: 0.3, y: 0.02, w: 0.4, h: 0.3 },
  feed: { x: 0.6, y: 0.015, w: 0.4, h: 0.34 },
};

export function cropRegion(frame, region) {
  const { width, height, data } = frame;
  const x0 = Math.max(0, Math.floor(region.x * width));
  const y0 = Math.max(0, Math.floor(region.y * height));
  const w = Math.max(1, Math.min(width - x0, Math.round(region.w * width)));
  const h = Math.max(1, Math.min(height - y0, Math.round(region.h * height)));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = ((y0 + y) * width + x0) * 4;
    out.set(data.subarray(src, src + w * 4), y * w * 4);
  }
  return { data: out, width: w, height: h, offsetX: x0, offsetY: y0 };
}

// ---------------------------------------------------------------- kill feed

export function isAllyTeal(r, g, b) {
  return g >= 95 && b >= 90 && g - r >= 22 && b - r >= 18 && Math.abs(g - b) <= 48;
}

export function isEnemyRed(r, g, b) {
  return r >= 135 && r - g >= 55 && r - b >= 50 && Math.abs(g - b) <= 60;
}

function rowColorStats(img, y) {
  const { width, data } = img;
  let teal = 0;
  let red = 0;
  const base = y * width * 4;
  for (let x = 0; x < width; x++) {
    const i = base + x * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (isAllyTeal(r, g, b)) teal++;
    else if (isEnemyRed(r, g, b)) red++;
  }
  return { teal: teal / width, red: red / width };
}

// Finds horizontal kill-feed rows: bands where both team colors (ally teal and
// enemy red) cover a good share of the row.
export function findFeedRows(img) {
  const { width, height } = img;
  const minShare = 0.07;
  const flags = new Array(height).fill(false);
  for (let y = 0; y < height; y++) {
    const s = rowColorStats(img, y);
    flags[y] = s.teal >= minShare && s.red >= minShare;
  }
  const minH = Math.max(6, Math.round(height * 0.035));
  const maxH = Math.round(height * 0.2);
  const rows = [];
  let start = -1;
  let gap = 0;
  const close = (end) => {
    const h = end - start + 1;
    if (h >= minH && h <= maxH) rows.push({ y0: start, y1: end });
    start = -1;
  };
  for (let y = 0; y < height; y++) {
    if (flags[y]) {
      if (start < 0) start = y;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap > 1) close(y - gap);
    }
  }
  if (start >= 0) close(height - 1 - (flags[height - 1] ? 0 : gap));
  return rows.map((row) => describeRow(img, row)).filter(Boolean).map((row) => ({ ...row, frameWidth: width }));
}

function describeRow(img, { y0, y1 }) {
  const { width, data } = img;
  const colTeal = new Float32Array(width);
  const colRed = new Float32Array(width);
  const h = y1 - y0 + 1;
  for (let y = y0; y <= y1; y++) {
    const base = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = base + x * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (isAllyTeal(r, g, b)) colTeal[x] += 1 / h;
      else if (isEnemyRed(r, g, b)) colRed[x] += 1 / h;
    }
  }
  const colored = (x) => colTeal[x] > 0.3 || colRed[x] > 0.3;
  // Horizontal extent: the rightmost and leftmost columns that are mostly team color.
  const colShare = Math.max(3, width * 0.004);
  let x1 = -1;
  let x0 = -1;
  for (let x = width - 1; x >= 0; x--) {
    if (colored(x)) {
      if (x1 < 0) {
        // Skip isolated specks: require a few colored columns nearby.
        let near = 0;
        for (let k = Math.max(0, x - Math.round(colShare * 3)); k <= x; k++) if (colored(k)) near++;
        if (near < colShare) continue;
        x1 = x;
      }
      x0 = x;
    } else if (x1 >= 0 && x1 - x > width * 0.25) {
      break;
    }
  }
  if (x1 < 0) return null;
  // Team boundary: where the dominant color flips.
  const span = x1 - x0 + 1;
  if (span < width * 0.12) return null;
  let best = -1;
  let bestScore = -Infinity;
  const win = Math.max(3, Math.round(span * 0.06));
  const sum = (arr, a, b) => { let s = 0; for (let x = Math.max(x0, a); x <= Math.min(x1, b); x++) s += arr[x]; return s; };
  for (let x = x0 + Math.round(span * 0.2); x <= x1 - Math.round(span * 0.2); x++) {
    const leftDiff = sum(colTeal, x - win, x - 1) - sum(colRed, x - win, x - 1);
    const rightDiff = sum(colRed, x, x + win - 1) - sum(colTeal, x, x + win - 1);
    const scoreA = leftDiff + rightDiff; // teal left, red right
    const scoreB = -leftDiff - rightDiff; // red left, teal right
    if (scoreA > bestScore) { bestScore = scoreA; best = x; }
    if (scoreB > bestScore) { bestScore = scoreB; best = x; }
  }
  if (best < 0) return null;
  const leftTeal = sum(colTeal, x0, best - 1) >= sum(colRed, x0, best - 1);
  return {
    x0, x1, y0, y1, split: best,
    killerSide: leftTeal ? "ally" : "enemy",
    victimSide: leftTeal ? "enemy" : "ally",
  };
}

// Portrait-free name boxes: skip the agent portrait at the outer ends.
export function feedNameBoxes(row, frameHeight) {
  const rh = row.y1 - row.y0 + 1;
  const portrait = Math.round(rh * 0.7);
  const portraitVictim = Math.round(rh * 0.45);
  const pad = Math.max(1, Math.round((row.y1 - row.y0 + 1) * 0.12));
  const killer = { x0: row.x0 + portrait, x1: row.split - pad, y0: row.y0, y1: row.y1 };
  const victim = { x0: row.split + pad, x1: row.x1 - portraitVictim, y0: row.y0, y1: row.y1 };
  return { killer, victim, frameHeight };
}

// Turns a colored HUD patch into black text on white for OCR. Text is bright;
// the team background is mid-tone. Output is upscaled by "scale".
export function binarizeForOcr(img, box, { scale = 3, mode = "auto" } = {}) {
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(img.width - 1, Math.ceil(box.x1));
  const y1 = Math.min(img.height - 1, Math.ceil(box.y1));
  const w = Math.max(1, x1 - x0 + 1);
  const h = Math.max(1, y1 - y0 + 1);
  const lum = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * img.width + x0 + x) * 4;
      const l = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
      lum[y * w + x] = l;
      hist[Math.round(l)]++;
    }
  }
  // Otsu threshold.
  const total = w * h;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  let bright = 0;
  for (let k = 0; k < lum.length; k++) if (lum[k] > threshold) bright++;
  const textIsBright = mode === "bright" ? true : mode === "dark" ? false : bright <= lum.length * 0.5;
  const margin = Math.round(h * scale * 0.35);
  const ow = w * scale + margin * 2;
  const oh = h * scale + margin * 2;
  const out = new Uint8ClampedArray(ow * oh * 4).fill(255);
  for (let y = 0; y < h * scale; y++) {
    for (let x = 0; x < w * scale; x++) {
      const l = lum[Math.floor(y / scale) * w + Math.floor(x / scale)];
      const ink = textIsBright ? l > threshold : l <= threshold;
      const o = ((y + margin) * ow + x + margin) * 4;
      const v = ink ? 0 : 255;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: ow, height: oh, threshold };
}

// Keeps only the name glyphs in a binarized feed patch: drops the weapon/ability
// icon and headshot marker, which are much wider than a letter and separated by a gap.
export function trimNameGlyphs(bin, side) {
  const { width: w, height: h, data } = bin;
  const inkCol = new Uint32Array(w);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (data[(y * w + x) * 4] < 128) inkCol[x]++;
  const runs = [];
  let start = -1;
  for (let x = 0; x <= w; x++) {
    const ink = x < w && inkCol[x] > 0;
    if (ink && start < 0) start = x;
    if (!ink && start >= 0) {
      let top = h, bottom = -1;
      for (let xx = start; xx < x; xx++) for (let y = 0; y < h; y++) if (data[(y * w + xx) * 4] < 128) { if (y < top) top = y; if (y > bottom) bottom = y; }
      runs.push({ x0: start, x1: x - 1, top, bottom });
      start = -1;
    }
  }
  if (runs.length === 0) return bin;
  // Portraits and tall icons stick out well above and below the text line.
  const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const medTop = median(runs.map((r) => r.top));
  const medBottom = median(runs.map((r) => r.bottom));
  const lineH = Math.max(4, medBottom - medTop + 1);
  const textRuns = runs.filter((r) => r.top >= medTop - lineH * 0.45 && r.bottom <= medBottom + lineH * 0.45);
  if (textRuns.length) runs.splice(0, runs.length, ...textRuns);
  // Merge runs separated by small gaps (letters of a word / words).
  const gapLimit = Math.max(3, Math.round(h * 0.16));
  const groups = [{ ...runs[0] }];
  for (const run of runs.slice(1)) {
    const last = groups[groups.length - 1];
    if (run.x0 - last.x1 - 1 <= gapLimit) last.x1 = run.x1;
    else groups.push({ ...run });
  }
  const wide = h * 0.95;
  let kept = groups.filter((g) => g.x1 - g.x0 + 1 < wide * 1.2);
  if (kept.length === 0) kept = groups;
  // The name is the widest cluster of letter groups; icons sit apart from it.
  const clusters = [[kept[0]]];
  for (let i = 1; i < kept.length; i++) {
    const prev = clusters[clusters.length - 1];
    if (kept[i].x0 - prev[prev.length - 1].x1 > h * 0.3) clusters.push([kept[i]]);
    else prev.push(kept[i]);
  }
  const clusterWidth = (c) => c[c.length - 1].x1 - c[0].x0 + 1;
  let chosen = clusters[0];
  for (const c of clusters) {
    if (clusterWidth(c) > clusterWidth(chosen) * 1.05) chosen = c;
    else if (side === "victim" && clusterWidth(c) >= clusterWidth(chosen) * 0.95) chosen = c;
  }
  void side;
  // Pad, but never past the midpoint of a gap to a neighbouring group.
  const pad = Math.round(h * 0.3);
  const first = chosen[0], last = chosen[chosen.length - 1];
  const before = groups.filter((g) => g.x1 < first.x0).pop();
  const after = groups.find((g) => g.x0 > last.x1);
  const leftLimit = before ? Math.floor((before.x1 + first.x0) / 2) + 1 : 0;
  const rightLimit = after ? Math.ceil((last.x1 + after.x0) / 2) - 1 : w - 1;
  const x0 = Math.max(0, leftLimit, first.x0 - pad);
  const x1 = Math.min(w - 1, rightLimit, last.x1 + pad);
  const ow = x1 - x0 + 1;
  const out = new Uint8ClampedArray(ow * h * 4);
  for (let y = 0; y < h; y++) {
    const src = (y * w + x0) * 4;
    out.set(data.subarray(src, src + ow * 4), y * ow * 4);
  }
  return { data: out, width: ow, height: h };
}

export function cleanOcrName(text) {
  if (typeof text !== "string") return "";
  const cleaned = text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[|]/g, "l")
    .replace(/[^\p{L}\p{N} _.\-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Drop stray single glyphs that OCR picks up from icons.
  const tokens = cleaned.split(" ").filter((t, idx, arr) => t.length > 1 || arr.length === 1);
  const name = tokens.join(" ");
  return name.length >= 2 && name.length <= 24 ? name : "";
}

export function normalizeName(value) {
  if (typeof value !== "string") return "";
  return value.normalize("NFKC").toLowerCase().replace(/[\s_.\-]/g, "")
    .replace(/[0o]/g, "o").replace(/[1il|]/g, "l").replace(/5/g, "s");
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function namesMatch(a, b) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const tolerance = Math.min(x.length, y.length) >= 6 ? 2 : Math.min(x.length, y.length) >= 4 ? 1 : 0;
  if (levenshtein(x, y) <= tolerance) return true;
  return y.length >= 4 && x.length > y.length && x.includes(y);
}

// ----------------------------------------------------------------- minimap

export function isMinimapEnemyRed(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  return r >= 175 && r - g >= 95 && r - b >= 75 && sat >= 0.5 && g <= 115;
}

export function relativeLocation(nx, ny) {
  const col = nx < 0.36 ? "left" : nx > 0.64 ? "right" : "center";
  const row = ny < 0.36 ? "top" : ny > 0.64 ? "bottom" : "middle";
  if (col === "center" && row === "middle") return "center";
  if (col === "center") return row === "top" ? "top center" : "bottom center";
  if (row === "middle") return col === "left" ? "middle left" : "middle right";
  return (row === "top" ? "upper " : "lower ") + col;
}

// Red enemy markers on the minimap: compact, roughly square blobs of saturated red.
export function findMinimapEnemies(img) {
  const { width, height, data } = img;
  const mask = new Uint8Array(width * height);
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    if (isMinimapEnemyRed(data[i], data[i + 1], data[i + 2])) mask[p] = 1;
  }
  const seen = new Uint8Array(width * height);
  const unit = Math.min(width / 0.2, height / 0.34) / 1920 * 1; // marker scale relative to a 1080p frame
  const scale = Math.max(0.35, (height / 0.34) / 1080);
  const minSize = Math.max(3, Math.round(5 * scale));
  const maxSize = Math.round(34 * scale);
  const blobs = [];
  const stack = [];
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || seen[p]) continue;
    let count = 0, minX = width, maxX = 0, minY = height, maxY = 0, sx = 0, sy = 0;
    stack.push(p);
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop();
      const x = q % width, y = (q - x) / width;
      count++; sx += x; sy += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (mask[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bw < minSize || bh < minSize || bw > maxSize || bh > maxSize) continue;
    const aspect = bw / bh;
    if (aspect < 0.45 || aspect > 2.2) continue;
    if (count < bw * bh * 0.3) continue;
    const cx = sx / count, cy = sy / count;
    blobs.push({ x: cx, y: cy, w: bw, h: bh, pixels: count, nx: cx / width, ny: cy / height, location: relativeLocation(cx / width, cy / height) });
  }
  void unit;
  blobs.sort((a, b) => b.pixels - a.pixels);
  return blobs.slice(0, 5);
}

// ------------------------------------------------------------- HUD banners

export const BANNER_PATTERNS = [
  ["spike-defused", /\b(spike\s*defused|defused)\b/i],
  ["spike-planted", /\b(spike\s*planted|planted)\b/i],
  ["ace", /\bace\b/i],
  ["clutch", /\bclutch(ed)?\b/i],
  ["match-won", /\bvictory\b/i],
  ["match-lost", /\bdefeat\b/i],
  ["round-won", /\b(round\s*won|won)\b/i],
  ["round-lost", /\b(round\s*lost|lost)\b/i],
];

export function classifyBannerText(text) {
  if (typeof text !== "string" || !text.trim()) return "none";
  const flat = text.replace(/[^a-z\s]/gi, " ").replace(/\s+/g, " ");
  for (const [scene, pattern] of BANNER_PATTERNS) if (pattern.test(flat)) return scene;
  return "none";
}

// Mean absolute luma difference between two same-size buffers, 0..1.
export function frameDifference(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let sum = 0;
  const n = a.length / 4;
  for (let i = 0; i < a.length; i += 4) {
    const la = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    const lb = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
    sum += Math.abs(la - lb);
  }
  return sum / n / 255;
}
