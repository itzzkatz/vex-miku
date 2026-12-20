import test from "node:test";
import assert from "node:assert/strict";
import {
  MAP_NAMES, canonicalMapName, createMapMemory, findMapNameInText, findMinimapBounds, labelSpot, nearestCallout,
} from "../src/lib/perception/callouts.js";
import { MAP_CALLOUTS } from "../src/lib/perception/callout-data.js";
import { relativeLocation } from "../src/lib/perception/hud.js";
import { localLine, aiPromptFor } from "../src/lib/reactions.js";
import { localOpenUiReply } from "../src/lib/openui-reply.js";

test("callout data covers the standard maps with sourced anchor points", () => {
  for (const name of ["Ascent", "Bind", "Haven", "Split", "Lotus", "Sunset", "Icebox", "Breeze", "Fracture", "Pearl", "Abyss", "Corrode"]) {
    assert.ok(MAP_NAMES.includes(name), name);
    const list = MAP_CALLOUTS[name].callouts;
    assert.ok(list.length >= 15, name);
    for (const c of list) {
      assert.ok(c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1, name + " " + c.name);
    }
    assert.equal(new Set(list.map((c) => c.name)).size, list.length, name + " names unique");
  }
  const bind = MAP_CALLOUTS.Bind.callouts.map((c) => c.name);
  assert.ok(bind.includes("B Long"));
  assert.ok(bind.includes("A Short"));
});

test("every callout anchor maps back to its own name", () => {
  for (const name of MAP_NAMES) {
    for (const c of MAP_CALLOUTS[name].callouts) {
      assert.ok(nearestCallout(name, c.x, c.y).name.split(" / ").includes(c.name), name + " " + c.name);
    }
  }
});

test("stacked callouts on different floors are both named", () => {
  const club = MAP_CALLOUTS.Pearl.callouts.find((c) => c.name === "B Club");
  assert.equal(nearestCallout("Pearl", club.x, club.y).name, "Mid Shops / B Club");
});

test("in-game orientation: Ascent sites are at the bottom of the minimap", () => {
  const a = MAP_CALLOUTS.Ascent.callouts.find((c) => c.name === "A Site");
  const b = MAP_CALLOUTS.Ascent.callouts.find((c) => c.name === "B Site");
  const att = MAP_CALLOUTS.Ascent.callouts.find((c) => c.name === "Attacker Spawn");
  const def = MAP_CALLOUTS.Ascent.callouts.find((c) => c.name === "Defender Spawn");
  assert.ok(a.y > 0.5 && b.y > 0.5, "sites in lower half");
  assert.ok(a.x < b.x, "A site left of B site");
  assert.ok(att.y < 0.35, "attacker spawn near top");
  assert.ok(def.y > 0.65, "defender spawn near bottom");
});

test("precise label when the map is known and the minimap is fixed", () => {
  const b = MAP_CALLOUTS.Bind.callouts.find((c) => c.name === "B Long");
  const spot = { nx: b.x + 0.005, ny: b.y - 0.005, location: relativeLocation(b.x, b.y) };
  const label = labelSpot(spot, { map: "Bind", fixedOrientation: true });
  assert.equal(label.where, "B Long");
  assert.equal(label.precise, true);
  assert.equal(label.map, "Bind");
});

test("falls back to the grid label when the map is unknown or the minimap rotates", () => {
  const spot = { nx: 0.2, ny: 0.2, location: relativeLocation(0.2, 0.2) };
  const unknown = labelSpot(spot, { map: null, fixedOrientation: true });
  assert.equal(unknown.where, "upper left");
  assert.equal(unknown.precise, false);
  const rotating = labelSpot(spot, { map: "Ascent", fixedOrientation: false });
  assert.equal(rotating.where, "upper left");
  assert.equal(rotating.precise, false);
  assert.equal(rotating.reason, "minimap rotating");
  const bad = labelSpot(spot, { map: "NotAMap" });
  assert.equal(bad.precise, false);
});

test("falls back when the marker is outside the minimap, never invents a name", () => {
  const far = labelSpot({ nx: 1.5, ny: 1.5, location: "lower right" }, { map: "Bind" });
  assert.equal(far.precise, false);
  assert.equal(far.where, "lower right");
});

test("marker position is corrected for the minimap square inside the crop", () => {
  const c = MAP_CALLOUTS.Haven.callouts.find((x) => x.name === "C Long");
  const crop = { width: 400, height: 360 };
  const bounds = { x0: 20, y0: 10, x1: 340, y1: 330 };
  const px = bounds.x0 + c.x * 320;
  const py = bounds.y0 + c.y * 320;
  const spot = { nx: px / crop.width, ny: py / crop.height, location: "x" };
  assert.equal(labelSpot(spot, { map: "Haven" }, crop, bounds).where, "C Long");
});

test("finds the minimap square from light grey walls, or returns null", () => {
  const width = 384, height = 367;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) data.set([90, 60, 50, 255], p * 4);
  assert.equal(findMinimapBounds({ data, width, height }), null);
  for (let y = 30; y < 330; y++) for (let x = 24; x < 324; x++) {
    if (x < 30 || x > 317 || y < 36 || y > 323) data.set([170, 172, 175, 255], (y * width + x) * 4);
  }
  const b = findMinimapBounds({ data, width, height });
  assert.ok(b, "bounds found");
  assert.ok(Math.abs(b.x0 - 24) < 6 && Math.abs(b.x1 - 324) < 6, JSON.stringify(b));
  assert.ok(Math.abs((b.x1 - b.x0) - (b.y1 - b.y0)) < 1, "square");
});

test("reads map names from OCR text, tolerating one mistake", () => {
  assert.equal(findMapNameInText("COMPETITIVE // ASCENT"), "Ascent");
  assert.equal(findMapNameInText("Loading bind"), "Bind");
  assert.equal(findMapNameInText("HAVEN"), "Haven");
  assert.equal(findMapNameInText("ASCENI"), "Ascent");
  assert.equal(findMapNameInText("Corrode"), "Corrode");
  assert.equal(findMapNameInText("Spike planted"), null);
  assert.equal(findMapNameInText("Ascent Bind"), null);
  assert.equal(findMapNameInText(""), null);
  assert.equal(canonicalMapName("icebox"), "Icebox");
});

test("map memory needs two agreeing reads, manual pick wins, and remembers the match", () => {
  const mem = createMapMemory();
  assert.deepEqual(mem.current(), { map: null, how: "unknown" });
  assert.equal(mem.observe("ASCENT"), null);
  assert.equal(mem.observe("random text"), null);
  assert.equal(mem.observe("Ascent"), "Ascent");
  assert.deepEqual(mem.current(), { map: "Ascent", how: "detected" });
  mem.observe("");
  assert.equal(mem.current().map, "Ascent", "remembered when the name is no longer on screen");
  mem.setManual("Bind");
  assert.deepEqual(mem.current(), { map: "Bind", how: "manual" });
  mem.setManual("");
  assert.equal(mem.current().map, "Ascent");
  mem.observe("LOTUS");
  mem.observe("LOTUS");
  assert.equal(mem.current().map, "Lotus", "new map after two reads");
});

test("precise callout flows into local line, OpenUI reply and AI facts", () => {
  const ev = { key: "spot", source: "minimap", where: "B Long", callout: "B Long", precise: true, map: "Bind" };
  const line = localLine(ev, "sweet", 0);
  assert.ok(line.includes("B Long"), line);
  const reply = localOpenUiReply(ev, line);
  assert.ok(reply.includes('EnemySpot("Unknown agent", "B Long")'), reply);
  assert.ok(aiPromptFor(ev, "sweet").includes("at B Long on Bind"));
  const grid = { key: "spot", source: "minimap", where: "upper left", precise: false };
  assert.ok(localOpenUiReply(grid, localLine(grid, "sweet", 0)).includes('"upper left"'));
  assert.ok(aiPromptFor(grid, "sweet").includes("approximate area"));
});
