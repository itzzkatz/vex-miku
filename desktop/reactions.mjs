// Validation and mapping for reactions sent from the Miku Help web app to the desktop Miku.
import { isRenderableReply, normalizeReply, spokenTextFromReply } from  '../src/lib/openui-reply.js';
import { vexReply } from  '../src/lib/vex-reply.js';

export const EMOTES = ['idle', 'happy', 'hype', 'sad', 'alert', 'listening'];
export const SOURCES = ['killfeed', 'minimap', 'banner', 'voice', 'manual', 'chat'];

const SOURCE_EMOTE = { killfeed: 'happy', minimap: 'alert', banner: 'alert', voice: 'listening', manual: 'happy', chat: 'listening' };

function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

// Picks the OpenUI Lang reply the desktop dialogue box draws.
// - A valid reply from the web app (local or AI) is used as is.
// - An invalid or missing reply falls back to a local OpenUI line built from the plain text.
// Returns { reply, fallback, spoken }.
export function resolveReply(reply, text) {
  if (typeof reply === 'string' && reply.length <= 4000 && isRenderableReply(reply)) {
    const code = normalizeReply(reply);
    return { reply: code, fallback: false, spoken: spokenTextFromReply(code) };
  }
  return { reply: vexReply(text), fallback: typeof reply === 'string' && reply.trim() !== '', spoken: text };
}

const INPUT_SOURCES = ['killfeed', 'minimap', 'banner'];

// Returns a normalized reaction or null when the payload is unusable.
export function normalizeReaction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  let text = clean(body.text, 400);
  const resolved = resolveReply(body.reply, text);
  if (!text && resolved.spoken) text = clean(resolved.spoken, 400);
  if (!text) return null;
  const withText = resolved;
  const source = SOURCES.includes(body.source) ? body.source : 'manual';
  const emote = EMOTES.includes(body.emote) ? body.emote : SOURCE_EMOTE[source] || 'idle';
  const seconds = Number.isFinite(body.seconds) ? Math.min(30, Math.max(2, body.seconds)) : Math.min(14, Math.max(5, text.length / 12));
  const reaction = {
    text,
    reply: withText.reply,
    replyFallback: withText.fallback,
    emote,
    source,
    label: clean(body.label, 60),
    detail: clean(body.detail, 120),
    key: clean(body.key, 40),
    seconds,
    // false: the panel's Voice lines switch for this source is off, so show the line but do not say it.
    speak: body.speak !== false,
  };
  // The panel's switch for this input is off: the desktop Miku neither shows nor says it.
  if (body.inputOff === true && INPUT_SOURCES.includes(source)) reaction.inputOff = true;
  return reaction;
}

// { dismiss: true, source }: hide the desktop bubble if it shows a line from that input.
export function normalizeDismiss(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.dismiss !== true) return null;
  return INPUT_SOURCES.includes(body.source) ? { dismiss: true, source: body.source } : null;
}
