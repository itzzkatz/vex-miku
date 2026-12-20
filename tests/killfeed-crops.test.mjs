import test from "node:test";
import assert from "node:assert/strict";
import { feedNameBoxes, findFeedRows, isFeedYellow, namesMatch, removeOutlinePieces, rowHasHighlight } from "../src/lib/perception/hud.js";

const TEAL = [93, 140, 138];
const RED = [218, 91, 89];
const BG = [80, 80, 105];
const WHITE = [245, 245, 245];
const YELLOW = [235, 215, 110];

function blank(width, height, color = BG) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) data.set([...color, 255], p * 4);
  return { data, width, height };
}
function rect(img, x0, y0, x1, y1, color) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) img.data.set([...color, 255], (y * img.width + x) * 4);
}
// Short bright name on the killer side, right-aligned next to the split.
function killerName(img, y0) {
  for (let k = 0; k < 4; k++) rect(img, 470 + k * 14, y0 + 9, 470 + k * 14 + 8, y0 + 22, WHITE);
}

test("killer name box reaches the short, right-aligned killer name", () => {
  const feed = blank(768, 367);
  rect(feed, 330, 40, 560, 70, TEAL);
  rect(feed, 561, 40, 730, 70, RED);
  killerName(feed, 40);
  const [row] = findFeedRows(feed);
  const withFeed = feedNameBoxes(row, undefined, feed);
  assert.ok(withFeed.killer.x0 <= 470, `killer x0 ${withFeed.killer.x0}`);
  assert.ok(withFeed.killer.x1 >= 520);
  // Without the feed image the old portrait-based box is kept.
  const plain = feedNameBoxes(row);
  assert.equal(plain.killer.y0, row.y0);
});

test("victim name box on a highlighted death row keeps the last letter", () => {
  const feed = blank(768, 367);
  rect(feed, 330, 40, 560, 70, RED);
  rect(feed, 561, 40, 730, 70, TEAL);
  for (let k = 0; k < 4; k++) rect(feed, 575 + k * 14, 49, 575 + k * 14 + 8, 62, WHITE); // victim name
  // Yellow outline between the name panel and the victim portrait.
  rect(feed, 640, 40, 643, 70, YELLOW);
  rect(feed, 644, 38, 734, 39, YELLOW);
  rect(feed, 644, 71, 734, 72, YELLOW);
  rect(feed, 733, 40, 736, 70, YELLOW);
  const [row] = findFeedRows(feed);
  const boxes = feedNameBoxes(row, undefined, feed);
  assert.ok(boxes.victim.x1 >= 575 + 3 * 14 + 8, `victim x1 ${boxes.victim.x1}`);
  assert.ok(boxes.victim.x1 < 644, `victim x1 ${boxes.victim.x1} runs into the outline`);
});

test("finds a yellow-outlined death row whose team colours are partly covered", () => {
  const feed = blank(768, 367);
  // Other player's row.
  rect(feed, 400, 40, 560, 70, TEAL);
  rect(feed, 561, 40, 730, 70, RED);
  // Highlighted row: yellow outline covers much of the victim side.
  rect(feed, 400, 84, 560, 114, RED);
  rect(feed, 561, 84, 640, 114, TEAL);
  rect(feed, 641, 84, 730, 114, YELLOW);
  rect(feed, 396, 82, 399, 116, YELLOW);
  const rows = findFeedRows(feed);
  assert.equal(rows.length, 2, JSON.stringify(rows));
  assert.ok(rows[1].y0 >= 80 && rows[1].y1 <= 118);
  assert.ok(isFeedYellow(...YELLOW));
  assert.ok(rowHasHighlight(feed, rows[1]));
  assert.ok(!rowHasHighlight(feed, rows[0]));
  // Highlighted rows drop the outline rules along the top and bottom edges.
  const boxes = feedNameBoxes(rows[1], undefined, feed);
  assert.ok(boxes.victim.y0 > rows[1].y0 && boxes.victim.y1 < rows[1].y1);
  const plain = feedNameBoxes(rows[0], undefined, feed);
  assert.equal(plain.killer.y0, rows[0].y0);
});

test("removeOutlinePieces clears tall bracket strokes and keeps letters", () => {
  const bin = blank(300, 80, WHITE);
  rect(bin, 20, 5, 23, 74, [0, 0, 0]); // bracket stroke
  for (let k = 0; k < 4; k++) rect(bin, 60 + k * 25, 28, 60 + k * 25 + 14, 52, [0, 0, 0]);
  const out = removeOutlinePieces(bin);
  const dark = (img, x, y) => img.data[(y * img.width + x) * 4] < 128;
  assert.ok(!dark(out, 21, 40));
  for (let k = 0; k < 4; k++) assert.ok(dark(out, 65 + k * 25, 40));
});

test("name matching is not loosened", () => {
  assert.ok(namesMatch("Katz", "katz"));
  assert.ok(!namesMatch("Kat", "katz"));
  assert.ok(!namesMatch("kot", "katz"));
  assert.ok(!namesMatch("kat", "katz"));
  assert.ok(!namesMatch("Chamber", "katz"));
});
