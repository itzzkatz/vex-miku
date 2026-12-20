import { enemySpotsReply, vexReply } from "./vex-reply.js";

const COMPONENTS = ["VexReply", "VexCall", "EnemySpots", "EnemySpot"];

// Removes streaming protocol markers and code fences around OpenUI Lang.
export function normalizeReply(raw) {
  if (typeof raw !== "string") return "";
  let text = raw.replace(/\]\]>openui:[^\n]*\n?/g, "");
  const fenced = text.match(/```(?:openui-lang)?\s*([\s\S]*?)```/);
  if (fenced) text = fenced[1];
  return text.replace(/```/g, "").trim();
}

function parseStatements(code) {
  const statements = new Map();
  const re = /^\s*([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\s*\(([\s\S]*?)\)\s*$/gm;
  let m;
  while ((m = re.exec(code))) statements.set(m[1], { component: m[2], args: m[3] });
  return statements;
}

function stringArgs(args) {
  return [...args.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => {
    try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
  });
}

// True when the reply is OpenUI Lang the companion library can draw.
export function isRenderableReply(raw) {
  const code = normalizeReply(raw);
  if (!code || code.length > 4000) return false;
  const statements = parseStatements(code);
  const root = statements.get("root");
  if (!root || !COMPONENTS.includes(root.component)) return false;
  for (const { component } of statements.values()) if (!COMPONENTS.includes(component)) return false;
  if (root.component === "EnemySpots") {
    const refs = [...root.args.matchAll(/\b(spot\d+)\b/g)].map((m) => m[1]);
    if (!refs.length || !refs.every((ref) => statements.get(ref)?.component === "EnemySpot")) return false;
  }
  return spokenTextFromReply(code).length > 0;
}

// Plain text for speech synthesis and the event log.
export function spokenTextFromReply(raw) {
  const code = normalizeReply(raw);
  if (!code) return "";
  const statements = parseStatements(code);
  const root = statements.get("root");
  if (!root) {
    const strings = stringArgs(code);
    return (strings.length ? strings.join(" ") : code).trim();
  }
  if (root.component === "EnemySpots") {
    const refs = [...root.args.matchAll(/\b(spot\d+)\b/g)].map((m) => m[1]);
    const spots = refs.map((ref) => {
      const [agent, location] = stringArgs(statements.get(ref)?.args || "");
      if (!location) return "";
      return agent && !/^unknown/i.test(agent) ? `${agent} at ${location}` : location;
    }).filter(Boolean);
    const callout = stringArgs(root.args.replace(/\[[^\]]*\]/, "")).join(" ");
    return [spots.length ? `Enemy spotted: ${spots.join(", ")}.` : "", callout].filter(Boolean).join(" ").trim();
  }
  return stringArgs(root.args).join(" ").trim();
}

// Local fallback line as OpenUI Lang. Minimap reactions use EnemySpots.
export function localOpenUiReply(event, line) {
  if (event?.source === "minimap") {
    const places = String(event.where || "").split(/\s+and\s+|,\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
    const spots = (places.length ? places : ["location unclear"]).map((location) => ({ agent: event.agent || "Unknown agent", location }));
    let callout = String(line || "");
    for (const place of places) callout = callout.replace(place, "").replace(/\s{2,}/g, " ");
    // Several spots leave "A and B" behind as a stray "and" once both places are removed.
    if (places.length > 1) callout = callout.replace(/\s+and\s*(?=[!.,?]|$)/, "").replace(/,\s*and\s*(?=[!.,?]|$)/, "");
    callout = callout.replace(/,\s*(and\s*)?!/, "!").replace(/\s+([!.,])/g, "$1").replace(/\s{2,}/g, " ").trim() || String(line || "");
    const reply = enemySpotsReply(spots, callout);
    if (reply) return reply;
  }
  return vexReply(line);
}
