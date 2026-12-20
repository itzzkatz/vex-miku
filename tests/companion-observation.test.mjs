import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyObservation } from "../src/lib/companion-observation.js";
import { captureHudCrops, createObservationGate, momentPrompt, personalReaction, reactionPrompt, spotCallout, spotReaction, tacticalCall, takeFreshMoments } from "../src/lib/companion-events.js";

const read = (scene, feed, player = "Vex") => classifyObservation(JSON.stringify({ scene, feed }), player);
const kill = { killer: "Vex", victim: "Other" };
const death = { killer: "Other", victim: "Vex" };

test("matches complete names, with case and Unicode normalization, in the correct roles", () => {
  const observation = read("ace", [kill, death, { killer: "VexTwo", victim: "A" }, { killer: "Vex", victim: "Vex" }, kill], "vEX");
  assert.equal(observation.scene, "ace");
  assert.deepEqual(observation.feed.map(({ kind }) => kind), ["kill", "death"]);
  assert.notEqual(observation.feed[0].id, observation.feed[1].id);
  assert.equal(read("none", [{ killer: "Café", victim: "Other" }], "Cafe\u0301").feed[0].kind, "kill");
  assert.deepEqual(Object.keys(observation.feed[0]).sort(), ["id", "kind"]);
});

test("ignores unrelated and incomplete rows, keeps banner reactions without a player name", () => {
  assert.deepEqual(read("spike-planted", [kill], ""), { scene: "spike-planted", feed: [], spots: [] });
  assert.deepEqual(read("next-call", [{ killer: "Vex", victim: "" }]), { scene: "none", feed: [], spots: [] });
  assert.equal(classifyObservation("not JSON", "Vex"), null);
  assert.deepEqual(classifyObservation('```json\n{"scene":"round-won","feed":[]}\n```', ""), { scene: "round-won", feed: [], spots: [] });
});

test("normalizes minimap spots, agents, drops duplicates and blanks, and caps the list", () => {
  const observation = classifyObservation(JSON.stringify({
    scene: "none",
    feed: [],
    spots: [
      { location: "A site, upper left", agent: "Jett" },
      { location: "A site, upper left", agent: "Reyna" },
      { location: "  ", agent: "Sova" },
      { location: "B site\nbox", agent: "Sova" },
      { location: "C site", agent: "Unknown" },
      { location: "D site", agent: "Omen" },
    ],
  }), "");
  assert.deepEqual(observation.spots.map(({ location }) => location), ["A site, upper left", "B site box", "C site"]);
  assert.deepEqual(observation.spots.map(({ agent }) => agent), ["Jett", "Sova", ""]);
  assert.ok(observation.spots.every(({ id }) => typeof id === "string" && id.length > 0));
  const legacy = classifyObservation(JSON.stringify({ scene: "none", feed: [], spots: ["Mid, center"] }), "");
  assert.deepEqual(legacy.spots.map(({ location, agent }) => [location, agent]), [["Mid, center", ""]]);
  assert.deepEqual(classifyObservation('{"scene":"none","feed":[]}', "").spots, []);
});

test("does not replay persistent events but allows the same matchup later", () => {
  const gate = createObservationGate();
  const frame = read("clutch", [kill]);
  assert.deepEqual(takeFreshMoments(gate, frame, 0), { scene: "clutch", kills: 1, deaths: 0, spots: [] });
  assert.deepEqual(takeFreshMoments(gate, frame, 4_000), { scene: "none", kills: 0, deaths: 0, spots: [] });
  assert.deepEqual(takeFreshMoments(gate, read("none", [death]), 8_000), { scene: "none", kills: 0, deaths: 1, spots: [] });
  assert.deepEqual(takeFreshMoments(gate, frame, 60_000), { scene: "clutch", kills: 1, deaths: 0, spots: [] });
});

test("calls out fresh minimap spots but does not repeat them every check", () => {
  const gate = createObservationGate();
  const frame = read("none", []);
  frame.spots = [{ id: "a", location: "A site", agent: "Jett" }];
  assert.deepEqual(takeFreshMoments(gate, frame, 0), { scene: "none", kills: 0, deaths: 0, spots: [{ location: "A site", agent: "Jett" }] });
  assert.deepEqual(takeFreshMoments(gate, frame, 4_000), { scene: "none", kills: 0, deaths: 0, spots: [] });
  frame.spots = [{ id: "b", location: "B site", agent: "" }];
  assert.deepEqual(takeFreshMoments(gate, frame, 8_000), { scene: "none", kills: 0, deaths: 0, spots: [{ location: "B site", agent: "" }] });
  assert.deepEqual(takeFreshMoments(gate, frame, 60_000), { scene: "none", kills: 0, deaths: 0, spots: [{ location: "B site", agent: "" }] });
});

test("send the minimap and banner regions, plus the kill feed only for personal reactions", () => {
  const crops = [];
  const canvas = { getContext: () => ({ fillRect() {}, drawImage(_video, ...crop) { crops.push(crop); } }), toDataURL: () => "image" };
  const video = { readyState: 2, videoWidth: 1920, videoHeight: 1080 };
  assert.equal(captureHudCrops(video, canvas, false), "image");
  assert.equal(canvas.width, 1104);
  assert.equal(crops.length, 2);
  crops.length = 0;
  assert.equal(captureHudCrops(video, canvas, true), "image");
  assert.equal(canvas.width, 1864);
  assert.equal(crops.length, 3);
  assert.ok(crops[1][0] > crops[0][0]);
  assert.ok(crops[2][0] > crops[1][0]);
});

test("celebrates kills and changes the death reaction with the selected tone", () => {
  assert.equal(personalReaction(0, 0, "sweet"), null);
  assert.equal(personalReaction(1, 0, "sweet").type, "win");
  assert.equal(personalReaction(2, 0, "sweet").label, "2 eliminations spotted");
  assert.notEqual(personalReaction(0, 1, "sweet").text, personalReaction(0, 1, "roast").text);
});

test("gives playful tactical calls from visible moments and personal plays", () => {
  assert.equal(tacticalCall("none", 0, 0, "sweet"), null);
  assert.match(tacticalCall("spike-planted", 0, 0, "sweet"), /retake/i);
  assert.match(tacticalCall("spike-planted", 0, 0, "sweet"), /util/i);
  assert.match(tacticalCall("clutch", 0, 0, "sweet"), /clutch/i);
  assert.match(tacticalCall("round-won", 0, 0, "sweet"), /buy/i);
  assert.match(tacticalCall("none", 1, 0, "sweet"), /pick/i);
  assert.match(tacticalCall("none", 0, 1, "sweet"), /utility/i);
  assert.notEqual(tacticalCall("none", 0, 1, "sweet"), tacticalCall("none", 0, 1, "roast"));
});

test("calls out minimap spots and identified agents in Vex's voice", () => {
  const jett = { agent: "Jett", location: "A site" };
  assert.equal(spotReaction([], "sweet"), null);
  assert.equal(spotReaction([jett], "sweet").type, "spot");
  assert.match(spotReaction([jett], "sweet").text, /Jett at A site/);
  assert.match(spotReaction([{ agent: "", location: "A site" }], "sweet").text, /agent unclear/i);
  assert.match(spotReaction([jett, { agent: "Sova", location: "B site" }], "roast").text, /Jett at A site and Sova at B site/);
  assert.notEqual(spotReaction([jett], "sweet").text, spotReaction([jett], "roast").text);
  assert.match(spotCallout([jett], "sweet"), /play off/i);
});

test("asks OpenUI Gateway for every reaction as OpenUI Lang", () => {
  assert.match(reactionPrompt("win", "sweet"), /VexReply/);
  assert.match(reactionPrompt("loss", "roast"), /VexReply/);
  assert.match(reactionPrompt("hype", "tease"), /VexReply/);
  assert.notEqual(reactionPrompt("loss", "sweet"), reactionPrompt("loss", "roast"));
  assert.equal(momentPrompt({ scene: "none", kills: 0, deaths: 0, spots: [] }, "sweet"), null);
  assert.match(momentPrompt({ scene: "ace", kills: 0, deaths: 0, spots: [] }, "sweet"), /VexCall/);
  assert.match(momentPrompt({ scene: "none", kills: 1, deaths: 0, spots: [] }, "sweet"), /VexCall/);
  const spots = momentPrompt({ scene: "none", kills: 0, deaths: 0, spots: [{ agent: "Jett", location: "A site" }] }, "sweet");
  assert.match(spots, /EnemySpots/);
  assert.match(spots, /Jett at A site/);
});
