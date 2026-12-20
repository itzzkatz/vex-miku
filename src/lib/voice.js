// Microphone logic that can be unit tested: loudness classification and
// interpreting what the player said. No audio is stored anywhere.

export function rmsLevel(samples) {
  if (!samples || !samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

// Tracks a noise floor and classifies the player's voice level.
export function createVoiceActivity({ shoutRatio = 3.2, excitedRatio = 2.0, silenceMs = 45_000 } = {}) {
  let floor = 0.01;
  let speaking = false;
  let speechStarted = 0;
  let lastVoiceAt = 0;
  let peak = 0;
  let silenceReported = false;
  let lastLoudAt = -Infinity;
  return {
    // level: RMS 0..1, now: ms. Returns events.
    push(level, now) {
      const events = [];
      const threshold = Math.max(0.02, floor * 2.2);
      const voiced = level > threshold;
      if (!voiced) floor = floor * 0.97 + level * 0.03;
      else floor = Math.min(floor * 1.002, floor * 0.995 + level * 0.005);
      if (voiced) {
        if (!speaking) {
          speaking = true;
          speechStarted = now;
          peak = level;
          events.push({ type: "speech-start" });
        }
        peak = Math.max(peak, level);
        lastVoiceAt = now;
        silenceReported = false;
        const ratio = level / Math.max(floor, 0.005);
        if (ratio >= shoutRatio && level > 0.12 && now - lastLoudAt > 6_000) {
          lastLoudAt = now;
          events.push({ type: "shout", level, ratio });
        } else if (ratio >= excitedRatio && level > 0.06 && now - lastLoudAt > 8_000) {
          lastLoudAt = now;
          events.push({ type: "excited", level, ratio });
        }
      } else if (speaking && now - lastVoiceAt > 700) {
        speaking = false;
        events.push({ type: "speech-end", durationMs: lastVoiceAt - speechStarted, peak });
      }
      if (!speaking && lastVoiceAt && !silenceReported && now - lastVoiceAt >= silenceMs) {
        silenceReported = true;
        events.push({ type: "long-silence" });
      }
      return events;
    },
    get speaking() {
      return speaking;
    },
    get floor() {
      return floor;
    },
  };
}

const INTENTS = [
  ["greeting", /\b(hi|hey|hello|yo|sup)\b/i],
  ["thanks", /\b(thanks|thank you|ty|appreciate)\b/i],
  ["sad", /\b(i'?m (so )?(sad|tired|done)|give up|can'?t do this|want to quit)\b/i],
  ["celebrate", /\b(let'?s go+|lets go|yes+|woo+|yeah+|gg|nice|clean|easy|ez|clutch|ace|got (him|her|them|one)|headshot|one tap)\b/i],
  ["frustrated", /\b(damn|dammit|ugh+|no+|wtf|what the|stupid|idiot|trash|bad|missed|whiff(ed)?|lost|died|dead|why|seriously|bruh|rigged|unfair|hate)\b/i],
  ["help", /\b(help|what should|what do i|should i|any tips?|strategy|plan|call)\b/i],
  ["compliment", /\b(love you|cute|best|amazing|awesome|good girl|proud)\b/i],
  ["question", /\?\s*$|^(who|what|when|where|why|how|can|do|are|is)\b/i],
];

export function classifySpeech(transcript) {
  const text = typeof transcript === "string" ? transcript.trim() : "";
  if (!text) return { intent: "none", text: "" };
  for (const [intent, pattern] of INTENTS) if (pattern.test(text)) return { intent, text };
  return { intent: "chat", text };
}
