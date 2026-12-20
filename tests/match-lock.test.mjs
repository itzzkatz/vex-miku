import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createMatchTracker, matchEvidence, minimapHudFeatures, minimapHudPresent } from "../src/lib/perception/match-state.js";
import { canDrag, canResize, createMatchLock, shouldIgnoreMouse } from "../desktop/match-lock.mjs";

// ---- synthetic frames ----
function blank(width, height, [r, g, b]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) data.set([r, g, b, 255], p * 4);
  return { data, width, height };
}
function fill(img, x0, y0, x1, y1, [r, g, b]) {
  for (let y = Math.round(Math.max(0, y0)); y <= Math.round(Math.min(img.height - 1, y1)); y++)
    for (let x = Math.round(Math.max(0, x0)); x <= Math.round(Math.min(img.width - 1, x1)); x++) img.data.set([r, g, b, 255], (y * img.width + x) * 4);
}
// A minimap-like shape: light gray blocks with dark gaps, on a darker tinted background.
function minimapFrame(width = 1920, height = 1080) {
  const img = blank(width, height, [120, 80, 70]);
  const s = height / 1080;
  const gray = [165, 165, 168];
  fill(img, 40 * s, 60 * s, 300 * s, 300 * s, gray);
  // Thin dark outlines, like the walls drawn on the minimap.
  for (let k = 0; k < 6; k++) fill(img, 40 * s, (70 + k * 40) * s, 300 * s, (72 + k * 40) * s, [70, 60, 60]);
  // Dark rooms inside the map; the gray stays connected around them.
  for (let k = 0; k < 3; k++) fill(img, (70 + k * 80) * s, (90 + k * 60) * s, (110 + k * 80) * s, (130 + k * 60) * s, [70, 60, 60]);
  return img;
}

test("minimap HUD detector sees a minimap-like shape and ignores plain or smooth frames", () => {
  assert.equal(minimapHudPresent(minimapFrame()), true);
  assert.equal(minimapHudPresent(minimapFrame(1280, 720)), true);
  assert.equal(minimapHudPresent(blank(1920, 1080, [120, 80, 70])), false);
  // Smooth light-gray area without outlines (e.g. menu art) is not a minimap.
  const smooth = blank(1920, 1080, [170, 172, 170]);
  assert.equal(minimapHudPresent(smooth), false);
  // Dark buy-menu-like panel.
  assert.equal(minimapHudPresent(blank(1920, 1080, [40, 40, 42])), false);
  const f = minimapHudFeatures(minimapFrame());
  assert.ok(f.grayShare > 0.12 && f.largestShare > 0.1 && f.edgeShare > 0.03, JSON.stringify(f));
});

const real = {
  hud: ["/workspace/miku-xf15/frames/cand/Spike_Defusing.png", "/workspace/miku-xf15/frames/cand/Spike_Initiating.png", "/workspace/miku-help-shots/callout-00-simulated-bind-frame.png"],
  noHud: ["/workspace/miku-xf15/frames/buymenu.png", "/workspace/miku-xf15/frames/loading-ascent.png", "/workspace/miku-xf15/frames/cand/Alpha_Vs._Omega_Conflict_In_Game.png"],
};
test("minimap HUD detector on reference screenshots", { skip: ![...real.hud, ...real.noHud].every(existsSync) }, async () => {
  const sharp = (await import("sharp")).default;
  const load = async (file) => {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
  };
  for (const file of real.hud) assert.equal(minimapHudPresent(await load(file)), true, file);
  for (const file of real.noHud) assert.equal(minimapHudPresent(await load(file)), false, file);
});

test("match evidence combines minimap, kill feed, spots and banners", () => {
  assert.deepEqual(matchEvidence({ minimapHud: true }), { hud: true, matchOver: false });
  assert.deepEqual(matchEvidence({ feedRows: 1 }), { hud: true, matchOver: false });
  assert.deepEqual(matchEvidence({ spots: 2 }), { hud: true, matchOver: false });
  assert.deepEqual(matchEvidence({ bannerScene: "spike-planted" }), { hud: true, matchOver: false });
  assert.deepEqual(matchEvidence({}), { hud: false, matchOver: false });
  assert.deepEqual(matchEvidence({ minimapHud: true, bannerScene: "match-won" }), { hud: false, matchOver: true });
  assert.deepEqual(matchEvidence({ bannerScene: "match-lost" }), { hud: false, matchOver: true });
});

test("match tracker enters after steady HUD, holds through occlusions, ends when HUD is gone", () => {
  const t = createMatchTracker({ enterMs: 1500, missGraceMs: 800, holdMs: 60_000, rearmMs: 4000 });
  let now = 0;
  const step = (obs, ms = 400) => { now += ms; return t.update(obs, now); };
  // Lobby: no HUD.
  for (let i = 0; i < 10; i++) assert.equal(step({ hud: false }), false);
  // One stray detection does not lock.
  assert.equal(step({ hud: true }), false);
  for (let i = 0; i < 5; i++) assert.equal(step({ hud: false }), false);
  // Match starts: HUD for 1.5 s.
  assert.equal(step({ hud: true }), false);
  step({ hud: true }); step({ hud: true }); step({ hud: true });
  assert.equal(step({ hud: true }), true);
  // Buy menu hides the HUD for 35 s: still locked.
  for (let i = 0; i < 87; i++) assert.equal(step({ hud: false }), true);
  assert.equal(step({ hud: true }), true);
  // Scoreboard for 5 s.
  for (let i = 0; i < 12; i++) assert.equal(step({ hud: false }), true);
  // HUD gone for 60 s: match over.
  let state = true;
  for (let i = 0; i < 150 && state; i++) state = step({ hud: false });
  assert.equal(state, false);
  assert.equal(t.reason, "HUD gone");
});

test("match tracker ends on victory/defeat and does not relock on the end screen", () => {
  const t = createMatchTracker();
  let now = 0;
  const step = (obs) => { now += 400; return t.update(obs, now); };
  for (let i = 0; i < 6; i++) step({ hud: true });
  assert.equal(t.inMatch, true);
  assert.equal(step({ hud: false, matchOver: true }), false);
  assert.equal(t.reason, "match ended");
  // End screen still shows something minimap-like for a while: stays unlocked.
  for (let i = 0; i < 20; i++) assert.equal(step({ hud: true }), false);
  // Back in the menu (no HUD) for a few seconds, then the next match.
  for (let i = 0; i < 12; i++) assert.equal(step({ hud: false }), false);
  for (let i = 0; i < 6; i++) step({ hud: true });
  assert.equal(t.inMatch, true);
});

test("match tracker unlocks when watching stops", () => {
  const t = createMatchTracker();
  let now = 0;
  for (let i = 0; i < 6; i++) { now += 400; t.update({ hud: true }, now); }
  assert.equal(t.inMatch, true);
  assert.equal(t.update({ watching: false }, now + 400), false);
});

test("match tracker tolerates brief misses while entering", () => {
  const t = createMatchTracker({ enterMs: 1500, missGraceMs: 800 });
  let now = 0;
  const seq = [true, true, false, true, true, true];
  let state = false;
  for (const hud of seq) { now += 400; state = t.update({ hud }, now); }
  assert.equal(state, true);
});

// ---- desktop side ----
test("desktop match lock follows reports and releases when the panel stops reporting", () => {
  let clock = 1000;
  const lock = createMatchLock({ timeoutMs: 10_000, now: () => clock });
  assert.equal(lock.isLocked(), false);
  assert.equal(lock.report({ inMatch: true, watching: true }), true);
  assert.equal(lock.isLocked(), true);
  clock += 2000;
  lock.report({ inMatch: true, watching: true });
  clock += 9000;
  assert.equal(lock.isLocked(), true);
  clock += 2000; // 11 s without a report
  assert.equal(lock.isLocked(), false);
  assert.equal(lock.state().reason, "panel stopped reporting");
  lock.report({ inMatch: true, watching: true });
  assert.equal(lock.isLocked(), true);
  lock.report({ inMatch: false, watching: true });
  assert.equal(lock.isLocked(), false);
  lock.report({ inMatch: true, watching: false });
  assert.equal(lock.isLocked(), false);
  assert.equal(lock.report({ inMatch: "yes" }), null);
  assert.equal(lock.report(null), null);
});

test("mouse, drag and wheel rules while locked for a match", () => {
  assert.equal(shouldIgnoreMouse({ over: true }), false);
  assert.equal(shouldIgnoreMouse({ over: false }), true);
  assert.equal(shouldIgnoreMouse({ over: true, clickThrough: true }), true);
  assert.equal(shouldIgnoreMouse({ over: true, matchLocked: true }), true);
  assert.equal(canDrag({}), true);
  assert.equal(canDrag({ locked: true }), false);
  assert.equal(canDrag({ matchLocked: true }), false);
  assert.equal(canResize({}), true);
  assert.equal(canResize({ matchLocked: true }), false);
});
