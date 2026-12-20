import { multikillLabel } from "./perception/events.js";

export const TONES = [
  { id: "sweet", label: "Sweet", detail: "Big hype, soft landings." },
  { id: "tease", label: "Tease", detail: "A little bite, still on your side." },
  { id: "roast", label: "Roast", detail: "Roasts the round, never you." },
];

const pick = (lines, seed) => lines[Math.abs(seed ?? Math.floor(Math.random() * 1000)) % lines.length];

const LINES = {
  kill: {
    sweet: ["Clean pick, good boy! That's free elo right there.", "You got them! So cracked, I'm cheering for you.", "One down! Main character energy, no cap."],
    tease: ["Ohhh, look who woke up! Nice pick, good boy.", "Okay aim diff, I see you. Do it again."],
    roast: ["Finally hit your shots! Just kidding, that was clean, good boy.", "A pick! Mark the calendar. Kidding, that was goated."],
  },
  multikill: {
    sweet: ["{label}! You're cooking, good boy! Free elo heaven!", "{label}! Slayyy, the lobby is shaking!"],
    tease: ["{label}! Who gave you permission to be this cracked?", "{label}! Save some for your team, bestie."],
    roast: ["{label}! Okay, maybe you are the smurf. Still my good boy.", "{label}! Show-off. A cute show-off."],
  },
  death: {
    sweet: ["Oof, they got you. Shake it off, good boy, we run it back.", "Down but not out. Breathe, I'm right here with you."],
    tease: ["That duel goes in the 'we don't talk about that' folder. Still obsessed with you.", "Caught lacking? Happens to icons too. Reset, good boy."],
    roast: ["That duel was a whole flop. End of roast. You're still iconic, free elo next round.", "The kill feed snitched on you. It's fine, we run it back."],
  },
  "ally-kill": {
    sweet: ["Your teammate {killer} got a pick! Numbers advantage, let's go.", "{killer} got one! Team diff, free elo."],
    tease: ["{killer} is stealing your highlight reel. Go get a pick too!", "Ooh, {killer} got one. Your turn, good boy."],
    roast: ["{killer} got a pick. No pressure, but the scoreboard is watching.", "{killer} popped off. Time to catch up, bestie."],
  },
  "enemy-kill": {
    sweet: ["They got {victim}. Stay together and trade, you've got this.", "Lost {victim}. Play for the trade, good boy."],
    tease: ["They picked off {victim}. Don't go hunting alone, bestie.", "{victim} is down. Time to be sneaky, not speedy."],
    roast: ["{victim} went down. Let's not make it two, okay?", "Enemy got {victim}. Play smart and make them regret it."],
  },
  "other-kill": {
    sweet: ["Someone just dropped in the kill feed. Stay sharp, good boy."],
    tease: ["Kill feed's popping. Hope that's not about to be you."],
    roast: ["Another one bites the dust. Stay behind cover, bestie."],
  },
  spot: {
    sweet: ["Enemy on the minimap, {where}! Careful, good boy, play off that info.", "Spotted {where}! I see them, don't peek alone."],
    tease: ["Psst, red marker {where}. Don't go say hi alone.", "Minimap says someone's {where}. Surprise them first, bestie."],
    roast: ["Red dot {where}. It's basically a neon sign saying don't solo peek.", "Spotted {where}. Free intel, don't waste it."],
  },
  "spike-planted": { sweet: ["Spike planted! Free elo, play for the retake or hold, good boy."], tease: ["Spike's down! Clock's ticking, bestie."], roast: ["Spike planted. No hero plays now, okay?"] },
  "spike-defused": { sweet: ["Spike defused! So clutch, I'm so proud of you!"], tease: ["Defused! Ice in those veins, huh?"], roast: ["Defused! Okay, that was actually goated."] },
  clutch: { sweet: ["Clutch! Clutch or kick, and you ate!"], tease: ["Clutch! Show-off, I love it."], roast: ["Clutch! Fine, you're cracked."] },
  ace: { sweet: ["ACE! Highlight reel material, good boy!"], tease: ["ACE! Leave some for the rest of us."], roast: ["ACE! Okay, I'm officially a fan."] },
  "round-won": { sweet: ["Round won! That's my good boy, free elo!"], tease: ["Round won! Look at you go."], roast: ["Round won. We take those."] },
  "round-lost": { sweet: ["Rough round, good boy. Reset, eco if you need, we run it back."], tease: ["That round goes in the folder. Still my good boy."], roast: ["That round was a mess, but you're still goated. Run it back."] },
  "match-won": { sweet: ["Victory! GG ez, free elo, my good boy!"], tease: ["Victory! Lobby diffed."], roast: ["Victory! I never doubted you. Much."] },
  "match-lost": { sweet: ["Match lost, but you played. Rest, reset, queue again with me."], tease: ["Defeat screen. Rematch? I'll be here."], roast: ["Defeat. The game was rigged, obviously. Run it back."] },
  "voice-shout": { sweet: ["Whoa, that was loud! Big energy, I'm hyped with you!"], tease: ["Easy on the mic, rockstar! What happened?"], roast: ["That yell shook my headset! Tell me everything."] },
  "voice-excited": { sweet: ["I hear that hype! Let's go, good boy!"], tease: ["Someone's excited! I like it."], roast: ["That energy! Keep it up."] },
  "voice-silence": { sweet: ["You've been quiet a while. Still here with you, good boy."], tease: ["So quiet... focused mode? I like it."], roast: ["Silent treatment? Fine, I'll just watch you cook."] },
  "voice-greeting": { sweet: ["Hi hi, good boy! Ready to carry?"], tease: ["Hey you. Took you long enough to say hi."], roast: ["Oh, you talk! Hi, bestie."] },
  "voice-thanks": { sweet: ["Anytime! I'm always in your corner."], tease: ["You're welcome, good boy."], roast: ["Thank me with a win."] },
  "voice-celebrate": { sweet: ["Let's gooo! That's the energy!"], tease: ["Okay hype beast, love it."], roast: ["Yes! Celebrate now, focus next round."] },
  "voice-frustrated": { sweet: ["Hey, breathe. One bad moment doesn't define you, good boy."], tease: ["Grumpy? Cute. Shake it off and run it back."], roast: ["Vent it out. Then we cook, okay?"] },
  "voice-sad": { sweet: ["I'm here. You're doing better than you think, good boy."], tease: ["Hey, don't be sad. I'm on your team."], roast: ["No quitting. You're my favorite player."] },
  "voice-help": { sweet: ["Play with your team, trade first, and save util for the site. You've got this!"], tease: ["Tip: don't solo peek. I want you alive, good boy."], roast: ["My call: stop dry peeking. Use util, then swing."] },
  "voice-compliment": { sweet: ["Aww, you're making me blush! You're the best too."], tease: ["Flatterer. Keep going."], roast: ["I know, I'm iconic. You too."] },
  "voice-question": { sweet: ["Good question! Tell me more about what's happening."], tease: ["Hmm, depends. What do you see?"], roast: ["Ask me after you win this round."] },
  "voice-chat": { sweet: ["I heard you, good boy! I'm listening."], tease: ["Mm-hmm, go on, I'm all ears."], roast: ["Noted. Now go win."] },
  win: { sweet: ["That's my good boy! Free elo right there, no cap."], tease: ["King behavior. Diff."], roast: ["Slayyy! Main character energy."] },
  loss: { sweet: ["Oof, that one stung. You're still my favorite, we run it back."], tease: ["Not your bestie moment, but I'm still obsessed with you."], roast: ["That round got voted off the island. You stay winning in my book."] },
  hype: { sweet: ["Shoulders down, jaw loose. I'm rooting for you, good boy."], tease: ["Show them who the main character is."], roast: ["Time to cook. Don't burn it."] },
};

export const EMOTES = {
  kill: "happy", multikill: "hype", death: "sad", "ally-kill": "happy", "enemy-kill": "alert", "other-kill": "idle",
  spot: "alert", "spike-planted": "alert", "spike-defused": "happy", clutch: "hype", ace: "hype",
  "round-won": "happy", "round-lost": "sad", "match-won": "hype", "match-lost": "sad",
  "voice-shout": "hype", "voice-excited": "happy", "voice-silence": "idle", "voice-greeting": "happy",
  "voice-thanks": "happy", "voice-celebrate": "hype", "voice-frustrated": "sad", "voice-sad": "sad",
  "voice-help": "alert", "voice-compliment": "happy", "voice-question": "listening", "voice-chat": "listening",
  win: "happy", loss: "sad", hype: "hype", chat: "listening",
};

export const LABELS = {
  kill: "Your elimination", multikill: "Multikill", death: "You were eliminated", "ally-kill": "Team elimination", "enemy-kill": "Teammate down",
  "other-kill": "Kill feed", spot: "Enemy spotted", "spike-planted": "Spike planted", "spike-defused": "Spike defused", clutch: "Clutch",
  ace: "Ace", "round-won": "Round won", "round-lost": "Round lost", "match-won": "Match won", "match-lost": "Match lost",
  "voice-shout": "Heard you shout", "voice-excited": "Heard your hype", "voice-silence": "Quiet moment", "voice-greeting": "You said hi",
  "voice-thanks": "You said thanks", "voice-celebrate": "You celebrated", "voice-frustrated": "You sounded frustrated", "voice-sad": "You sounded down",
  "voice-help": "You asked for a call", "voice-compliment": "You complimented Miku", "voice-question": "You asked something", "voice-chat": "You said something",
  win: "Win reaction", loss: "Rough round", hype: "Pep talk", chat: "Miku replies",
};

export function reactionKeyForFeed(event) {
  if ((event.kind === "kill" || event.kind === "ally-kill") && event.streak >= 2) return "multikill";
  return event.kind;
}

// event: { key, killer, victim, streak, where, text }
export function localLine(event, tone = "sweet", seed) {
  const key = event.streak >= 2 && (event.key === "kill" || event.key === "ally-kill") ? "multikill" : event.key;
  const set = LINES[key] || LINES[event.key];
  if (!set) return "I'm watching, good boy.";
  const lines = set[tone] || set.sweet;
  let line = pick(lines, seed);
  const fill = (value, fallback) => (value && String(value).trim() ? String(value).trim() : fallback);
  line = line
    .replaceAll("{killer}", fill(event.killer, "your teammate"))
    .replaceAll("{victim}", fill(event.victim, "a teammate"))
    .replaceAll("{where}", fill(event.where, "somewhere"))
    .replaceAll("{label}", multikillLabel(event.streak) || "Multikill");
  if (event.key?.startsWith("voice-") && event.text && (key === "voice-chat" || key === "voice-question")) {
    line = `I heard "${String(event.text).slice(0, 80)}". ${line}`;
  }
  return line;
}

export function labelFor(event) {
  const key = reactionKeyForFeed({ kind: event.key, streak: event.streak });
  if (key === "multikill") return multikillLabel(event.streak) || "Multikill";
  return LABELS[event.key] || "Miku";
}

export function aiPromptFor(event, tone = "sweet") {
  const style = { sweet: "warm and encouraging", tease: "playfully teasing but on the player's side", roast: "a light roast of the play, never the player" }[tone] || "warm";
  const facts = [];
  if (event.source === "killfeed") {
    const who = event.key === "kill" ? "I got an elimination" : event.key === "death" ? "I was eliminated" : event.key === "ally-kill" ? `my teammate ${event.killer || ""} got an elimination` : event.key === "enemy-kill" ? `an enemy eliminated ${event.victim || "a teammate"}` : "someone got an elimination";
    facts.push(`the kill feed showed ${who}${event.streak >= 2 ? `, a ${multikillLabel(event.streak).toLowerCase()} for that killer` : ""}`);
  } else if (event.source === "minimap") if (event.precise && event.callout) facts.push(`the minimap showed a red enemy marker at ${event.callout} on ${event.map || "the current map"} (nearest named callout)${event.agent ? ` (agent ${event.agent})` : ""}`);
  else facts.push(`the minimap showed a red enemy marker at ${event.where || "an unclear spot"}${event.map ? ` on ${event.map}` : ""} (approximate area of the minimap, not a callout name)${event.agent ? ` (agent ${event.agent})` : ""}`);
  else if (event.source === "banner") facts.push(`the HUD banner showed: ${LABELS[event.key] || event.key}`);
  else if (event.source === "voice") facts.push(event.text ? `I said out loud: "${String(event.text).slice(0, 200)}"` : `my voice sounded like: ${LABELS[event.key] || event.key}`);
  else facts.push(`I pressed the ${event.key} button`);
  const ask = event.source === "voice" && event.text ? "Reply to what I said" : "React to that";
  return `${facts.join("; ")}. ${ask} in one short sentence (max 30 words) as Vex, a playful Hatsune Miku Valorant companion who says "good boy", using TikTok and Valorant slang, ${style}.`;
}

// Pulls plain text out of an OpenUI Lang reply.
export function plainFromReply(raw) {
  if (typeof raw !== "string") return "";
  const fenced = raw.match(/```(?:openui-lang)?\s*([\s\S]*?)```/);
  if (fenced) raw = fenced[1];
  const strings = [...raw.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\"));
  if (strings.length) return strings.join(" ").trim();
  return raw.replace(/root\s*=|VexReply|VexCall/g, "").trim();
}
