// Validation and mapping for reactions sent from the Miku Help web app to the desktop Miku.
export const EMOTES = ['idle', 'happy', 'hype', 'sad', 'alert', 'listening'];
export const SOURCES = ['killfeed', 'minimap', 'banner', 'voice', 'manual', 'chat'];

const SOURCE_EMOTE = { killfeed: 'happy', minimap: 'alert', banner: 'alert', voice: 'listening', manual: 'happy', chat: 'listening' };

function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

// Returns a normalized reaction or null when the payload is unusable.
export function normalizeReaction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const text = clean(body.text, 400);
  if (!text) return null;
  const source = SOURCES.includes(body.source) ? body.source : 'manual';
  const emote = EMOTES.includes(body.emote) ? body.emote : SOURCE_EMOTE[source] || 'idle';
  const seconds = Number.isFinite(body.seconds) ? Math.min(30, Math.max(2, body.seconds)) : Math.min(14, Math.max(5, text.length / 12));
  return {
    text,
    emote,
    source,
    label: clean(body.label, 60),
    detail: clean(body.detail, 120),
    key: clean(body.key, 40),
    seconds,
  };
}
