import assert from "node:assert/strict";
import { test } from "node:test";
import { enemySpotsReply, vexReply } from "../src/lib/vex-reply.js";

test("wraps local Vex replies as OpenUI Lang for the VexReply root", () => {
  assert.equal(vexReply("Hello"), 'root = VexReply("Hello")');
  assert.ok(vexReply('She said "hi"').includes('\\"hi\\"'));
  assert.ok(vexReply("Line one\nLine two").startsWith("root = VexReply("));
});

test("builds an OpenUI EnemySpots popup program with agent and location rows", () => {
  const program = enemySpotsReply([
    { agent: "Jett", location: "A site, upper left" },
    { agent: "", location: "B site" },
  ], "Play off it.");
  assert.match(program, /^root = EnemySpots\(\[spot0, spot1\], "Play off it\."\)/);
  assert.ok(program.includes('spot0 = EnemySpot("Jett", "A site, upper left")'));
  assert.ok(program.includes('spot1 = EnemySpot("Unknown agent", "B site")'));
  assert.equal(enemySpotsReply([], "x"), null);
});
