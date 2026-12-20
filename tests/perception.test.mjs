import test from "node:test";
import assert from "node:assert/strict";
import {
  binarizeForOcr, classifyBannerText, cleanOcrName, cropRegion, feedNameBoxes, findFeedRows,
  findMinimapEnemies, namesMatch, relativeLocation, trimNameGlyphs, REGIONS,
} from "../src/lib/perception/hud.js";
import {
  classifyFeedRows, createBannerTracker, createEventGate, createSpotTracker, multikillLabel,
} from "../src/lib/perception/events.js";

const TEAL = [93, 140, 138];
const RED = [218, 91, 89];
const BG = [80, 80, 105];

function blank(width, height, color = BG) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) data.set([...color, 255], p * 4);
  return { data, width, height };
}
function rect(img, x0, y0, x1, y1, color) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) img.data.set([...color, 255], (y * img.width + x) * 4);
}
function feedFrame({ rows = 1, allyKiller = true } = {}) {
  const img = blank(768, 367);
  for (let i = 0; i < rows; i++) {
    const y0 = 40 + i * 44;
    rect(img, 330, y0, 560, y0 + 30, allyKiller ? TEAL : RED);
    rect(img, 561, y0, 730, y0 + 30, allyKiller ? RED : TEAL);
    // portraits
    rect(img, 336, y0 + 4, 360, y0 + 26, [200, 170, 150]);
    rect(img, 704, y0 + 4, 726, y0 + 26, [200, 170, 150]);
  }
  return img;
}

test("finds kill-feed rows and which side the killer is on", () => {
  const rows = findFeedRows(feedFrame());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].killerSide, "ally");
  assert.equal(rows[0].victimSide, "enemy");
  assert.ok(rows[0].split > rows[0].x0 && rows[0].split < rows[0].x1);
  const flipped = findFeedRows(feedFrame({ allyKiller: false }));
  assert.equal(flipped[0].killerSide, "enemy");
});

test("finds several stacked kill-feed rows and none on an empty feed", () => {
  assert.equal(findFeedRows(feedFrame({ rows: 3 })).length, 3);
  assert.equal(findFeedRows(blank(768, 367)).length, 0);
});

test("name boxes stay inside the row", () => {
  const [row] = findFeedRows(feedFrame());
  const boxes = feedNameBoxes(row);
  assert.ok(boxes.killer.x0 > row.x0 && boxes.killer.x1 < row.split + 1);
  assert.ok(boxes.victim.x0 >= row.split && boxes.victim.x1 < row.x1);
});

test("binarize turns bright text into dark ink and trim drops wide icons", () => {
  const img = blank(300, 40, TEAL);
  rect(img, 20, 12, 26, 28, [250, 250, 250]);
  rect(img, 32, 12, 38, 28, [250, 250, 250]);
  rect(img, 120, 14, 220, 26, [250, 250, 250]); // weapon icon
  const bin = binarizeForOcr(img, { x0: 0, y0: 0, x1: 299, y1: 39 }, { scale: 2 });
  let dark = 0;
  for (let p = 0; p < bin.width * bin.height; p++) if (bin.data[p * 4] < 128) dark++;
  assert.ok(dark > 0 && dark < bin.width * bin.height * 0.5);
  const trimmed = trimNameGlyphs(bin, "killer");
  assert.ok(trimmed.width < bin.width * 0.5, `trimmed ${trimmed.width} of ${bin.width}`);
});

test("cleans OCR output and matches names despite small OCR slips", () => {
  assert.equal(cleanOcrName("  Debug Bot }\n"), "Debug Bot");
  assert.ok(namesMatch("Dannyh", "DannyM"));
  assert.ok(namesMatch("debug bot", "Debug Bot"));
  assert.ok(!namesMatch("DannyM", "Debug Bot"));
  assert.ok(!namesMatch("", "Debug Bot"));
});

test("classifies kill-feed rows only by the player's own name", () => {
  const rows = [
    { killer: "DannyM", victim: "Debug Bot", killerSide: "ally", victimSide: "enemy" },
    { killer: "Debug Bot", victim: "Katz", killerSide: "enemy", victimSide: "ally" },
    { killer: "Sage", victim: "Omen", killerSide: "ally", victimSide: "enemy" },
  ];
  assert.deepEqual(classifyFeedRows(rows, "DannyM").map((e) => e.kind), ["kill"]);
  assert.deepEqual(classifyFeedRows(rows, "katz").map((e) => e.kind), ["death"]);
  // No player name: nothing is tracked (the panel asks for the name instead).
  assert.deepEqual(classifyFeedRows(rows, ""), []);
  assert.deepEqual(classifyFeedRows(rows, "   "), []);
  // Rows between other players never react, whatever their team colors.
  assert.deepEqual(classifyFeedRows([rows[2]], "DannyM"), []);
});

test("kill-feed events carry no other players' names", () => {
  const [kill] = classifyFeedRows([{ killer: "DannyM", victim: "Debug Bot", killerSide: "ally" }], "DannyM");
  assert.equal(kill.victim, "");
  assert.equal(kill.killer, "DannyM");
  const [death] = classifyFeedRows([{ killer: "Debug Bot", victim: "Katz", killerSide: "enemy" }], "Katz");
  assert.equal(death.killer, "");
  assert.equal(death.victim, "Katz");
  // the dedupe id still tells two different victims apart
  const a = classifyFeedRows([{ killer: "DannyM", victim: "A" }], "DannyM")[0];
  const b = classifyFeedRows([{ killer: "DannyM", victim: "B" }], "DannyM")[0];
  assert.notEqual(a.id, b.id);
});

test("multikill streaks count only the player's own kills", () => {
  const gate = createEventGate();
  const rows = (list) => classifyFeedRows(list, "DannyM");
  assert.equal(gate.feed(rows([{ killer: "DannyM", victim: "A" }]), 1000)[0].streak, 1);
  // teammates' and enemies' eliminations in between are ignored and do not change the streak
  assert.equal(gate.feed(rows([{ killer: "DannyM", victim: "A" }, { killer: "Sage", victim: "B" }]), 2000).length, 0);
  assert.equal(gate.feed(rows([{ killer: "DannyM", victim: "A" }, { killer: "Sage", victim: "B" }, { killer: "DannyM", victim: "C" }]), 3000)[0].streak, 2);
});

test("dedupes a kill-feed row that stays on screen and counts multikills", () => {
  const gate = createEventGate();
  const a = classifyFeedRows([{ killer: "DannyM", victim: "A", killerSide: "ally" }], "DannyM");
  const b = classifyFeedRows([{ killer: "DannyM", victim: "B", killerSide: "ally" }], "DannyM");
  assert.equal(gate.feed(a, 1000).length, 1);
  assert.equal(gate.feed(a, 1500).length, 0);
  assert.equal(gate.feed([...a, ...b], 3000)[0].streak, 2);
  assert.equal(gate.feed(a, 5000).length, 0);
  // after it faded and the ttl passed, the same pairing can count again
  assert.equal(gate.feed(a, 30_000).length, 1);
  assert.equal(multikillLabel(3), "Triple kill");
  assert.equal(multikillLabel(5), "ACE");
});

test("detects red minimap markers and labels their position", () => {
  const img = blank(384, 367, [120, 120, 120]);
  rect(img, 60, 60, 73, 73, [250, 55, 55]);
  rect(img, 300, 300, 313, 313, [250, 55, 55]);
  rect(img, 200, 20, 212, 32, [60, 220, 200]); // teammate, ignored
  const spots = findMinimapEnemies(img);
  assert.equal(spots.length, 2);
  assert.deepEqual(spots.map((s) => s.location).sort(), ["lower right", "upper left"]);
  assert.equal(relativeLocation(0.5, 0.5), "center");
});

test("ignores big red areas and thin red lines on the minimap", () => {
  const img = blank(384, 367, [120, 120, 120]);
  rect(img, 10, 10, 200, 200, [230, 50, 50]);
  rect(img, 250, 100, 370, 102, [230, 50, 50]);
  assert.equal(findMinimapEnemies(img).length, 0);
});

test("minimap spots need two consecutive checks and respect cooldown", () => {
  const tracker = createSpotTracker();
  const spot = { nx: 0.2, ny: 0.2, location: "upper left" };
  assert.equal(tracker.update([spot], 0).length, 0);
  assert.equal(tracker.update([spot], 400).length, 1);
  assert.equal(tracker.update([spot], 800).length, 0);
  assert.equal(tracker.update([spot], 20_000).length, 1);
});

test("classifies HUD banner text", () => {
  assert.equal(classifyBannerText("SPIKE PLANTED"), "spike-planted");
  assert.equal(classifyBannerText("Spike Defused"), "spike-defused");
  assert.equal(classifyBannerText("ACE"), "ace");
  assert.equal(classifyBannerText("CLUTCH"), "clutch");
  assert.equal(classifyBannerText("VICTORY"), "match-won");
  assert.equal(classifyBannerText("DEFEAT"), "match-lost");
  assert.equal(classifyBannerText("ROUND WON"), "round-won");
  assert.equal(classifyBannerText("lost"), "round-lost");
  assert.equal(classifyBannerText("buy phase"), "none");
});

test("banners must be read twice and do not repeat within the cooldown", () => {
  const tracker = createBannerTracker();
  assert.equal(tracker.update("ace", 0), null);
  assert.equal(tracker.update("ace", 500), "ace");
  assert.equal(tracker.update("ace", 1000), null);
  assert.equal(tracker.update("none", 30_000), null);
  assert.equal(tracker.update("ace", 31_000), null);
  assert.equal(tracker.update("ace", 31_500), "ace");
});

test("cropRegion cuts the requested part of the frame", () => {
  const frame = blank(1000, 500);
  const crop = cropRegion(frame, REGIONS.feed);
  assert.equal(crop.width, 400);
  assert.equal(crop.height, 170);
  assert.equal(crop.offsetX, 600);
});
