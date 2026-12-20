// One voice line per action.
//
// When "Fresh AI lines" is on, an event first shows its built-in local line, then the AI line
// replaces it on screen. Speaking both would generate two voice lines for one action, so the
// voice waits for the AI result (bounded by the AI timeout) and says only the chosen line:
// - AI line arrived and is usable: say the AI line.
// - AI failed, timed out, or returned nothing usable: say the local line.
// - A newer event took over the screen while waiting: say nothing for this one (latest only).
// With AI lines off, the local line is said right away.

export function waitsForAiLine(useAi, source) {
  return Boolean(useAi) && source !== "chat" && source !== "manual-keep";
}

// ai: { ok: true, text } when the AI returned a usable line, otherwise { ok: false }.
// Returns { speak: string|null, fromAi: boolean }.
export function chooseVoiceLine({ localText, ai, superseded = false }) {
  if (superseded) return { speak: null, fromAi: false };
  const aiText = ai && ai.ok && typeof ai.text === "string" ? ai.text.trim() : "";
  if (aiText && aiText !== "…") return { speak: aiText, fromAi: true };
  const local = typeof localText === "string" ? localText.trim() : "";
  return { speak: local && local !== "…" ? local : null, fromAi: false };
}
