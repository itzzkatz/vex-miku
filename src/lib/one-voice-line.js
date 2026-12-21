// One voice line per interaction, alternating AI and built-in lines.
//
// An interaction is one game event or user action that makes Miku react (a kill-feed, minimap,
// banner or mic event, a panel button, or a typed chat message).
//
// When "Fresh AI lines" is on, interactions alternate the source of their one line:
// - AI turn: wait for the AI line (bounded by the AI timeout). If it is usable, that is the line.
//   If the AI fails, times out, or returns nothing usable, the built-in line is used once instead.
// - Built-in turn: the built-in line is used right away and the AI is not asked.
// The next turn follows the line that was actually used: after an AI line the next turn is
// built-in, after a built-in line (including an AI turn that fell back) the next turn is AI.
// So a fallback counts as the built-in turn, and the same source is never used twice in a row
// while the AI works.
// - A newer interaction took over while waiting: nothing is said or shown for this one, and the
//   turn does not move on.
// With "Fresh AI lines" off, every interaction uses its built-in line and the turn is left alone.

export function waitsForAiLine(useAi, source) {
  return Boolean(useAi) && source !== "chat" && source !== "manual-keep";
}

// Which source this interaction should try: "ai" or "builtin".
export function plannedSource(useAi, nextTurn) {
  if (!useAi) return "builtin";
  return nextTurn === "builtin" ? "builtin" : "ai";
}

// The turn after an interaction that used `used` ("ai" or "builtin").
export function turnAfter(used) {
  return used === "ai" ? "builtin" : "ai";
}

function usable(text) {
  const t = typeof text === "string" ? text.trim() : "";
  return t && t !== "…" ? t : "";
}

// ai: { ok: true, text } when the AI returned a usable line, otherwise { ok: false }.
// Returns { speak: string|null, fromAi: boolean }.
export function chooseVoiceLine({ localText, ai, superseded = false }) {
  if (superseded) return { speak: null, fromAi: false };
  const aiText = ai && ai.ok ? usable(ai.text) : "";
  if (aiText) return { speak: aiText, fromAi: true };
  const local = usable(localText);
  return { speak: local || null, fromAi: false };
}

// Decides the one line for an interaction.
// planned: "ai" or "builtin" (from plannedSource).
// ai: the AI result, only used on an AI turn.
// Returns { speak, fromAi, nextTurn, superseded }. nextTurn is null when the turn should not move
// (superseded, or nothing to say).
export function resolveInteraction({ planned, localText, ai, superseded = false }) {
  if (superseded) return { speak: null, fromAi: false, nextTurn: null, superseded: true };
  const choice = planned === "ai"
    ? chooseVoiceLine({ localText, ai })
    : chooseVoiceLine({ localText, ai: { ok: false } });
  return { ...choice, nextTurn: choice.speak ? turnAfter(choice.fromAi ? "ai" : "builtin") : null, superseded: false };
}

// Tracks the alternation across interactions. Each interaction takes a ticket; the turn only
// moves on when that ticket is still the latest one, so an older interaction that finishes late
// cannot change the turn of a newer one.
export function createAlternator(first = "ai") {
  let next = first === "builtin" ? "builtin" : "ai";
  let latest = 0;
  return {
    start(useAi) {
      const ticket = ++latest;
      return { ticket, planned: plannedSource(useAi, next) };
    },
    finish(ticket, result) {
      if (ticket !== latest || !result || !result.nextTurn) return false;
      next = result.nextTurn;
      return true;
    },
    peek() { return next; },
  };
}
