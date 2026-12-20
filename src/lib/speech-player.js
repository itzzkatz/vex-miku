// Plays Miku's lines in the web app: Fish Audio through the local /api/tts route first, and the
// browser's speech synthesis voice if that is unavailable. The API key stays on the server.

let audio = null;
let audioUrl = null;
let seq = 0;
let fishDownUntil = 0; // after a failure, skip Fish for a while instead of waiting every line

function stopAudio() {
  if (audio) { try { audio.pause(); } catch { /* ignore */ } }
  audio = null;
  if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
}

export function stopSpeaking() {
  seq++;
  stopAudio();
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
}

function browserSpeak(text) {
  if (!window.speechSynthesis) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.pitch = 1.35;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch { return false; }
}

// Resolves to "fish", "browser" or null.
export async function speakLine(text, { fetchImpl = globalThis.fetch } = {}) {
  const line = typeof text === "string" ? text.trim() : "";
  if (!line || line === "…") return null;
  const id = ++seq;
  stopAudio();
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  if (Date.now() >= fishDownUntil) {
    try {
      const res = await fetchImpl("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: line }),
        signal: AbortSignal.timeout(15000),
      });
      if (id !== seq) return null;
      if (res.ok && (res.headers.get("content-type") || "").includes("audio")) {
        const blob = await res.blob();
        if (id !== seq) return null;
        audioUrl = URL.createObjectURL(blob);
        const el = new Audio(audioUrl);
        audio = el;
        el.addEventListener("ended", () => { if (audio === el) stopAudio(); });
        try {
          await el.play();
          return "fish";
        } catch {
          if (id !== seq) return null;
          stopAudio();
        }
      } else {
        fishDownUntil = Date.now() + (res.status === 503 ? 10 * 60_000 : 30_000);
      }
    } catch {
      if (id !== seq) return null;
      fishDownUntil = Date.now() + 30_000;
    }
  }
  return browserSpeak(line) ? "browser" : null;
}
