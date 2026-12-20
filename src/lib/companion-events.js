export const TONES = [
  { id: "sweet", label: "Sweet", detail: "Big hype, soft landings." },
  { id: "tease", label: "Tease", detail: "A little bite, still on your side." },
  { id: "roast", label: "Roast", detail: "Roasts the round, never you." },
];

export const REACTIONS = {
  win: [
    "That’s my good boy! Free elo right there, no cap.",
    "King behavior. You just served the whole lobby — diff.",
    "Slayyy! That round was giving main character energy. Free elo heaven.",
    "Go off bestie! You’re cracked, periodt. We take those.",
  ],
  loss: {
    sweet: [
      "Oof, that one stung. Come here good boy, you’re still my favorite — we run it back.",
      "Rough round, good boy. Eco next, shake it off, I got you.",
      "It’s giving delulu but we bounce back. You’re iconic no matter what.",
    ],
    tease: [
      "That round has been moved to the ‘we don’t talk about that’ folder. Still my good boy though — run it back.",
      "Not your bestie moment but I’m still obsessed with you. Save next round, we cook.",
      "The round flopped but you? Never. Rent free in my heart.",
    ],
    roast: [
      "That round was a whole mess but you’re still goated in my eyes. Clutch or kick, let’s run it back.",
      "We don’t claim that round. You though? Still serving.",
      "That round got voted off the island. You stay winning in my book — free elo next round.",
    ],
  },
  hype: [
    "Tiny reminder: you don’t owe the scoreboard perfection. You showed up and that’s my good boy energy. Free elo loading.",
    "Shoulders down, jaw loose. There’s a whole main character on that side of the screen and I’m rooting for them.",
    "Hi bestie. This is your emotional support Miku reminding you to take the win when it comes. We take those.",
  ],
};

export const SCENE_REACTIONS = {
  "spike-planted": { label: "Spike planted", type: "hype", text: "Spike planted, free elo! I’m locked in, good boy." },
  clutch: { label: "Clutch banner", type: "win", text: "CLUTCH on the screen! Clutch or kick, and you ate." },
  ace: { label: "Ace banner", type: "win", text: "ACE banner! That one’s going straight to the highlight reel, periodt." },
  "round-won": { label: "Round won", type: "win" },
  "round-lost": { label: "Round lost", type: "loss" },
  "match-won": { label: "Match won", type: "win", text: "Victory screen! GG ez, free elo, my good boy." },
  "match-lost": { label: "Match lost", type: "loss" },
};

export const SCENE_CALLS = {
  "spike-planted": "Spike’s down — play retake together and save your util for the site, not the chase. Free elo, bestie.",
  clutch: "Clutch time: play your life and make them come to you. Clutch or kick, good boy energy only.",
  ace: "Ace in the bag — reset, buy together, and keep the comms loud. Slayyy.",
  "round-won": "Good round. Buy together and keep your utility ready for the next fight. You’re goated.",
  "round-lost": "Reset as a group: trade first and don’t burn utility on a solo peek. Eco and run it back.",
};

export function tacticalCall(scene, kills, deaths, tone = "sweet") {
  if (Object.hasOwn(SCENE_CALLS, scene)) return SCENE_CALLS[scene];
  if (kills > 1) return `${kills} picks! Use the numbers to take space together. You’re so goated, free elo.`;
  if (kills && deaths) return "Pick and death: trade first, then reset for the next fight. Still proud of you.";
  if (kills) return "Pick secured. Play with your team so it turns into map control. Good boy, that’s free elo.";
  if (deaths) {
    return {
      sweet: "Down a body. Hold for the trade and save your utility for the next round. I still love you.",
      tease: "Down a body. No solo sequel — hold for the trade. Still my good boy though.",
      roast: "Down a body. Let your team avenge you and keep that utility for the next round. You’re still iconic.",
    }[tone];
  }
  return null;
}

function spotLabel(spot) {
  if (typeof spot === "string") return spot;
  const location = (typeof spot?.location === "string" && spot.location.trim()) || (typeof spot?.area === "string" && spot.area.trim()) || "location unclear";
  const rawAgent = typeof spot?.agent === "string" ? spot.agent.trim() : "";
  const agent = /^unknown( agent)?$/i.test(rawAgent) ? "" : rawAgent;
  return agent ? `${agent} at ${location}` : `${location} (agent unclear)`;
}

export function spotCallout(spots, tone = "sweet") {
  if (!Array.isArray(spots) || spots.length === 0) return null;
  return {
    sweet: "Your team has eyes on them — play off that info, you’ve got this good boy. Free elo.",
    tease: "Free intel on the map — don’t spend it on a solo sprint, bestie. That’s a free elo right there.",
    roast: "Spotted enemies are basically neon signs saying “don’t take that fight alone.” Still iconic though.",
  }[tone] || "Your team has eyes on them — play off that info.";
}

export function spotReaction(spots, tone = "sweet") {
  if (!Array.isArray(spots) || spots.length === 0) return null;
  const shown = spots.slice(0, 3).map(spotLabel);
  const where = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0];
  return { type: "spot", label: "Enemy spotted", text: `Mini-map spot: ${where}. ${spotCallout(spots, tone)}` };
}

export function captureHudCrops(video, canvas, includeFeed) {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  // Left: top-left minimap. Middle: upper-center game banners. Right, when requested: enlarged kill feed.
  canvas.width = includeFeed ? 1864 : 1104;
  canvas.height = 480;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const width = video.videoWidth;
  const height = video.videoHeight;
  context.fillStyle = "#111";
  context.fillRect(0, 0, canvas.width, canvas.height);
  function crop(x, y, w, h, destinationX, maxWidth) {
    const scale = Math.min(maxWidth / (width * w), 480 / (height * h));
    context.drawImage(video, width * x, height * y, width * w, height * h,
      destinationX, 0, width * w * scale, height * h * scale);
  }
  crop(0, 0, 0.28, 0.40, 0, 580);
  crop(0.27, 0.025, 0.46, 0.39, 588, 516);
  if (includeFeed) crop(0.665, 0.025, 0.335, 0.30, 1112, 752);
  return canvas.toDataURL("image/jpeg", 0.84);
}

export function createObservationGate() {
  return { feed: new Map(), scenes: new Map(), spots: new Map() };
}

export function takeFreshMoments(gate, observation, now) {
  const feed = [];
  for (const [id, seenAt] of gate.feed) {
    if (now - seenAt >= 30_000) gate.feed.delete(id);
  }
  for (const event of observation.feed) {
    if (!gate.feed.has(event.id)) feed.push(event);
    gate.feed.set(event.id, now);
  }
  for (const [id, seenAt] of gate.spots) {
    if (now - seenAt >= 30_000) gate.spots.delete(id);
  }
  const spots = [];
  for (const spot of observation.spots ?? []) {
    if (!gate.spots.has(spot.id)) spots.push({ location: spot.location, agent: spot.agent });
    gate.spots.set(spot.id, now);
  }
  let scene = "none";
  if (Object.hasOwn(SCENE_REACTIONS, observation.scene)) {
    const lastSeen = gate.scenes.get(observation.scene) ?? -Infinity;
    if (now - lastSeen >= 30_000) scene = observation.scene;
    gate.scenes.set(observation.scene, now);
  }
  return { scene, kills: feed.filter((event) => event.kind === "kill").length, deaths: feed.filter((event) => event.kind === "death").length, spots };
}

export function personalReaction(kills, deaths, tone) {
  if (kills > 1) {
    return { type: "win", label: `${kills} eliminations spotted`, text: `${kills} eliminations in the feed with your name on them. You’re cracked, that’s free elo, my good boy.` };
  }
  if (kills && deaths) return { type: "hype", label: "Pick and death spotted", text: "A pick and a death in the feed. The pick still counts, and the death doesn’t get to narrate your whole game. Still goated." };
  if (deaths) {
    const text = {
      sweet: "Oof, that one hurt. One death isn’t your whole game. Unclench that mouse hand for me, good boy — we run it back.",
      tease: "That duel goes in the ‘we don’t talk about that’ folder. Deep breath; I’m still obsessed with you.",
      roast: "That duel was a whole flop. End of roast. You’re still iconic, take a breath — free elo next round.",
    }[tone];
    return { type: "loss", label: "Your death spotted", text };
  }
  if (kills) return { type: "win", label: "Your elimination spotted", text: "Saw your name on that elimination. Clean pick. You slayed, my good boy — that’s free elo." };
  return null;
}

const TONE_HINTS = {
  sweet: "warm and encouraging, big hype and soft landings, with modern TikTok slang, Valorant slang and memes like “free elo”, “diff”, “cracked”, “instalock”, “top frag”, “clutch or kick”, “gg ez”, “we take those”, “run it back”, and affectionate praise like “good boy”",
  tease: "playfully teasing but clearly on the player’s side, with modern TikTok slang, Valorant slang and memes like “free elo”, “diff”, “cracked”, “instalock”, “top frag”, “clutch or kick”, “gg ez”, “we take those”, “run it back”, and affectionate praise like “good boy”",
  roast: "a light roast of the round only, never the player, then a kind reset, with modern TikTok slang, Valorant slang and memes like “free elo”, “diff”, “cracked”, “instalock”, “top frag”, “clutch or kick”, “gg ez”, “we take those”, “run it back”, and a “good boy” at the end",
};

function toneHint(tone) {
  return TONE_HINTS[tone] || TONE_HINTS.sweet;
}

export function reactionPrompt(type, tone = "sweet") {
  const hint = toneHint(tone);
  if (type === "win") {
    return `I just won a Valorant round and pressed “We won”. Give me one short VexReply that celebrates it, in this style: ${hint}.`;
  }
  if (type === "loss") {
    return `I just lost a rough Valorant round and pressed “Rough round”. Give me one short VexReply that helps me reset, in this style: ${hint}.`;
  }
  if (type === "hype") {
    return `I pressed “Hype me” after a rough Valorant round. Give me one short pep-talk VexReply, in this style: ${hint}.`;
  }
  return `Give me one short VexReply reaction, in this style: ${hint}.`;
}

export function momentPrompt({ scene, kills, deaths, spots }, tone = "sweet") {
  const hint = toneHint(tone);
  const spotted = Array.isArray(spots) && spots.length > 0;
  const facts = [];
  if (spotted) facts.push(`the minimap just showed red enemy markers at ${spots.slice(0, 3).map(spotLabel).join(", ")}`);
  if (Object.hasOwn(SCENE_REACTIONS, scene)) facts.push(`the game HUD banner showed ${SCENE_REACTIONS[scene].label}`);
  if (kills) facts.push(`the kill feed showed ${kills} elimination${kills === 1 ? "" : "s"} for me`);
  if (deaths) facts.push(`the kill feed showed ${deaths} death${deaths === 1 ? "" : "s"} for me`);
  if (facts.length === 0) return null;
  const seen = `The app just saw that ${facts.join("; ")}.`;
  if (spotted) {
    return `${seen} Give me one short EnemySpots reply that lists those spots as EnemySpot(agent, location) items and adds a playful callout, in this style: ${hint}.`;
  }
  if (kills || deaths) {
    return `${seen} Give me one short VexCall with a reaction to that moment and a playful tactical call for the next fight, in this style: ${hint}.`;
  }
  return `${seen} Give me one short VexCall with a reaction to that banner and a playful tactical call for the next round, in this style: ${hint}.`;
}

