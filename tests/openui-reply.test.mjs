import test from "node:test";
import assert from "node:assert/strict";
import { isRenderableReply, localOpenUiReply, normalizeReply, spokenTextFromReply } from "../src/lib/openui-reply.js";
import { localLine } from "../src/lib/reactions.js";
import { vexReply } from "../src/lib/vex-reply.js";

test("local lines become valid OpenUI Lang VexReply statements", () => {
  for (const event of [{ key: "kill", source: "killfeed" }, { key: "death", source: "killfeed" }, { key: "spike-planted", source: "banner" }, { key: "voice-celebrate", source: "voice", text: "let's go" }, { key: "win", source: "manual" }]) {
    const reply = localOpenUiReply(event, localLine(event, "sweet", 0));
    assert.match(reply, /^root = VexReply\(".+"\)$/);
    assert.ok(isRenderableReply(reply));
    assert.equal(spokenTextFromReply(reply), localLine(event, "sweet", 0));
  }
});

test("minimap reactions become EnemySpots with each detected position", () => {
  const event = { key: "spot", source: "minimap", where: "middle left and lower right" };
  const reply = localOpenUiReply(event, localLine(event, "sweet", 0));
  assert.match(reply, /^root = EnemySpots\(\[spot0, spot1\], ".+"\)/);
  assert.match(reply, /spot0 = EnemySpot\("Unknown agent", "middle left"\)/);
  assert.match(reply, /spot1 = EnemySpot\("Unknown agent", "lower right"\)/);
  assert.ok(isRenderableReply(reply));
  assert.match(spokenTextFromReply(reply), /middle left, lower right/);
});

test("quotes in local lines are escaped", () => {
  const reply = vexReply('I heard "gg".');
  assert.ok(isRenderableReply(reply));
  assert.equal(spokenTextFromReply(reply), 'I heard "gg".');
});

test("normalizes streamed AI replies and checks they can render", () => {
  const streamed = ']]>openui:content?thesys=true&libraryVersion=vex-overlay-companion\n```openui-lang\nroot = VexCall("Clutch!", "Play safe.")\n```';
  assert.equal(normalizeReply(streamed), 'root = VexCall("Clutch!", "Play safe.")');
  assert.ok(isRenderableReply(streamed));
  assert.equal(spokenTextFromReply(streamed), "Clutch! Play safe.");
  const spots = 'root = EnemySpots([spot0], "Watch it")\nspot0 = EnemySpot("Jett", "A site")';
  assert.ok(isRenderableReply(spots));
  assert.equal(spokenTextFromReply(spots), "Enemy spotted: Jett at A site. Watch it");
});

test("rejects empty or invalid replies so the local line stays", () => {
  assert.equal(isRenderableReply(""), false);
  assert.equal(isRenderableReply(null), false);
  assert.equal(isRenderableReply("Just some plain text"), false);
  assert.equal(isRenderableReply('root = Unknown("x")'), false);
  assert.equal(isRenderableReply("root = EnemySpots([spot0], \"x\")"), false);
  assert.equal(isRenderableReply('root = VexReply("")'), false);
});
