import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseVoiceLine, createAlternator, plannedSource, resolveInteraction, turnAfter, waitsForAiLine } from "../src/lib/one-voice-line.js";

test("AI lines are awaited for game events, mic reactions and buttons, not for chat", () => {
  for (const source of ["killfeed", "minimap", "banner", "voice", "manual"]) assert.equal(waitsForAiLine(true, source), true);
  assert.equal(waitsForAiLine(true, "chat"), false);
  assert.equal(waitsForAiLine(false, "killfeed"), false);
});

test("with AI lines on, only the AI line is spoken when it arrives", () => {
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "Insane flick, bestie!" } }), { speak: "Insane flick, bestie!", fromAi: true });
});

test("if the AI fails, times out or returns nothing usable, the local line is spoken once", () => {
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: false } }), { speak: "Clean pick!", fromAi: false });
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "" } }), { speak: "Clean pick!", fromAi: false });
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "…" } }), { speak: "Clean pick!", fromAi: false });
  assert.deepEqual(chooseVoiceLine({ localText: "Clean pick!" }), { speak: "Clean pick!", fromAi: false });
});

test("an event replaced by a newer one while waiting is not spoken", () => {
  assert.equal(chooseVoiceLine({ localText: "Clean pick!", ai: { ok: true, text: "Wow" }, superseded: true }).speak, null);
});

// Runs a sequence of interactions through the alternator. Each item: { ai } result, or
// { ai, superseded: true }. Returns the source used by each interaction ("ai", "builtin", null).
function run(items, { useAi = true } = {}) {
  const alt = createAlternator("ai");
  const used = [];
  const pending = [];
  for (const item of items) {
    const turn = alt.start(useAi);
    const finish = () => {
      const result = resolveInteraction({ planned: turn.planned, localText: "Built-in line", ai: item.ai, superseded: item.superseded === true });
      alt.finish(turn.ticket, result);
      used.push(result.speak === null ? null : result.fromAi ? "ai" : "builtin");
    };
    if (item.defer) pending.push(finish); else finish();
  }
  for (const f of pending) f();
  return used;
}

test("alternation: AI, built-in, AI, built-in across interactions", () => {
  const ok = { ok: true, text: "AI line" };
  assert.deepEqual(run([{ ai: ok }, {}, { ai: ok }, {}, { ai: ok }, {}]), ["ai", "builtin", "ai", "builtin", "ai", "builtin"]);
});

test("a built-in turn never uses an AI line even if one is available", () => {
  const r = resolveInteraction({ planned: "builtin", localText: "Built-in line", ai: { ok: true, text: "AI line" } });
  assert.deepEqual(r, { speak: "Built-in line", fromAi: false, nextTurn: "ai", superseded: false });
});

test("AI turn failure falls back to the built-in line once and counts as the built-in turn", () => {
  for (const ai of [{ ok: false }, { ok: true, text: "" }, { ok: true, text: "…" }, undefined]) {
    const r = resolveInteraction({ planned: "ai", localText: "Built-in line", ai });
    assert.equal(r.speak, "Built-in line");
    assert.equal(r.fromAi, false);
    assert.equal(r.nextTurn, "ai"); // next interaction tries the AI again
  }
  const ok = { ok: true, text: "AI line" };
  // AI fails on its turn: built-in fallback, then AI is tried again, then built-in turn.
  assert.deepEqual(run([{ ai: { ok: false } }, { ai: ok }, {}]), ["builtin", "ai", "builtin"]);
  // AI down for a while: every interaction still gets exactly one built-in line.
  assert.deepEqual(run([{ ai: { ok: false } }, { ai: { ok: false } }, { ai: { ok: false } }]), ["builtin", "builtin", "builtin"]);
});

test("with Fresh AI lines off, every interaction uses the built-in line", () => {
  assert.equal(plannedSource(false, "ai"), "builtin");
  assert.equal(plannedSource(true, "ai"), "ai");
  assert.equal(plannedSource(true, "builtin"), "builtin");
  assert.equal(turnAfter("ai"), "builtin");
  assert.equal(turnAfter("builtin"), "ai");
  assert.deepEqual(run([{}, {}, {}], { useAi: false }), ["builtin", "builtin", "builtin"]);
});

test("a newer interaction superseding an older one: the older one says nothing and does not move the turn", () => {
  const alt = createAlternator("ai");
  const older = alt.start(true); // AI turn, waiting for the AI
  const newer = alt.start(true); // newer interaction arrives: same AI turn, older is superseded
  assert.equal(newer.planned, "ai");
  const oldResult = resolveInteraction({ planned: older.planned, localText: "Old built-in", ai: { ok: true, text: "Old AI" }, superseded: true });
  assert.equal(oldResult.speak, null);
  assert.equal(alt.finish(older.ticket, oldResult), false);
  assert.equal(alt.peek(), "ai");
  const newResult = resolveInteraction({ planned: newer.planned, localText: "New built-in", ai: { ok: true, text: "New AI" } });
  assert.equal(newResult.speak, "New AI");
  assert.equal(alt.finish(newer.ticket, newResult), true);
  assert.equal(alt.peek(), "builtin");
  // An older built-in result finishing late cannot move the turn either.
  const late = { ticket: older.ticket };
  assert.equal(alt.finish(late.ticket, { nextTurn: "ai" }), false);
  assert.equal(alt.peek(), "builtin");
});

test("the panel shows and speaks exactly one line per interaction, on the panel and desktop Miku", () => {
  const src = readFileSync(new URL("../src/app/vex-web.jsx", import.meta.url), "utf8");
  const show = src.slice(src.indexOf("const show = useCallback"), src.indexOf("const drain = useCallback"));
  // The built-in line is not put in the bubble up front; present() shows the chosen line once.
  assert.doesNotMatch(show, /setCurrent\(entry\);/);
  assert.equal((show.match(/setCurrent\(/g) || []).length, 1);
  assert.equal((show.match(/say\(/g) || []).length, 1);
  assert.equal((show.match(/toDesktop\(/g) || []).length, 1);
  assert.match(show, /alternator\.current\.start\(aiRef\.current\)/);
  // chat replies: one say and one desktop send, dropped if a newer interaction took over
  const chat = src.slice(src.indexOf("async function replyToText"), src.indexOf("// Debug helpers"));
  assert.equal((chat.match(/say\(/g) || []).length, 1);
  assert.equal((chat.match(/toDesktop\(/g) || []).length, 1);
  assert.match(chat, /superseded: shownId\.current !== id/);
  assert.match(chat, /alternator\.current\.start\(aiRef\.current\)/);
});

test("singing never speaks a line or sends one to desktop Miku", () => {
  const sing = readFileSync(new URL("../src/lib/singing.js", import.meta.url), "utf8");
  assert.doesNotMatch(sing, /speakLine|toDesktop|fetch\(/);
  const src = readFileSync(new URL("../src/app/vex-web.jsx", import.meta.url), "utf8");
  assert.match(src, /data-testid="sing-button"/);
});
