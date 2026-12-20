// Input switches: which screen inputs Miku uses (Kill feed, Minimap, HUD banners).
// Off = that input is not scanned or read at all, and nothing from it is shown as a bubble,
// logged as noticed, or spoken. Turning it back on resumes scanning.
// Exception: while HUD banners is off, the banner is still read only for the match lock
// (so she still unlocks on victory or defeat); that read produces no reaction.
// Mic, chat and manual buttons stay controlled by the main Speak switch.

export const VOICE_LINES_KEY = "miku-help-voice-lines";

// Panel "Speak lines aloud": remembered across restarts. The desktop Miku tray setting is
// saved separately by the desktop app; the two are not linked.
export const SPEAK_ALOUD_KEY = "miku-help-speak-aloud";

// "Fish Audio for built-in lines": built-in (local, pre-written) lines are voiced through the
// Fish Audio API. Remembered across restarts, default on. Off: built-in lines are shown but
// not spoken. AI lines and chat replies from the AI are not affected.
export const FISH_BUILTIN_KEY = "miku-help-fish-builtin";

export function normalizeFishBuiltin(saved) {
  if (saved === false || saved === "false") return false;
  return true;
}

// Saved speak choice. Missing or invalid values keep the default (off).
export function normalizeSpeakAloud(saved) {
  if (saved === true || saved === "true") return true;
  return false;
}

export const VOICE_CATEGORIES = [
  { source: "killfeed", label: "Kill feed" },
  { source: "minimap", label: "Minimap" },
  { source: "banner", label: "HUD banners" },
];

export const DEFAULT_VOICE_CATEGORIES = Object.freeze({ killfeed: true, minimap: true, banner: true });

// Reads saved choices (a JSON string or object). Missing or invalid values default to on.
export function normalizeVoiceCategories(saved) {
  let value = saved;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  const out = { ...DEFAULT_VOICE_CATEGORIES };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const { source } of VOICE_CATEGORIES) if (typeof value[source] === "boolean") out[source] = value[source];
  }
  return out;
}

// May Miku speak a line that came from this source?
export function voiceAllowedForSource(source, categories) {
  if (!VOICE_CATEGORIES.some((c) => c.source === source)) return true;
  return categories?.[source] !== false;
}

// Is this input switched on? Sources without a switch (mic, chat, manual) are always on.
export function inputEnabled(source, categories) {
  return voiceAllowedForSource(source, categories);
}

// Which screen inputs the watcher should scan for reactions.
export function scanInputs(categories) {
  return {
    killfeed: inputEnabled("killfeed", categories),
    minimap: inputEnabled("minimap", categories),
    banner: inputEnabled("banner", categories),
  };
}

// Drops events that came from an input that is switched off.
export function filterEnabledEvents(events, categories) {
  return (Array.isArray(events) ? events : []).filter((e) => inputEnabled(e?.source, categories));
}
