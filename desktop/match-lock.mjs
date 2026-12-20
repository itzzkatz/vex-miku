// Match lock for the desktop Miku: while the Miku Help panel reports that the player is in a
// Valorant match, the window is click-through and cannot be dragged or resized.
// The panel sends its state every couple of seconds. If it stops sending (panel closed,
// crashed or reloaded), the lock is released after timeoutMs so Miku cannot get stuck locked.
// Nothing here is saved to disk: the lock is runtime only and never changes position or size.

export const MATCH_LOCK_TIMEOUT_MS = 10_000;

export function createMatchLock({ timeoutMs = MATCH_LOCK_TIMEOUT_MS, now = () => Date.now() } = {}) {
  let locked = false;
  let lastAt = -Infinity;
  let watching = false;
  let reason = 'no panel report yet';

  function expire() {
    if (locked && now() - lastAt > timeoutMs) {
      locked = false;
      reason = 'panel stopped reporting';
    }
    return locked;
  }

  return {
    // body: { inMatch: boolean, watching?: boolean }
    report(body) {
      if (!body || typeof body !== 'object' || typeof body.inMatch !== 'boolean') return null;
      lastAt = now();
      watching = body.watching !== false;
      const next = body.inMatch === true && watching;
      locked = next;
      reason = next ? 'in match' : watching ? 'not in match' : 'not watching';
      return locked;
    },
    isLocked() {
      return expire();
    },
    state() {
      const l = expire();
      return { matchLocked: l, watching, reason, lastReportAgeMs: Number.isFinite(lastAt) ? now() - lastAt : null, timeoutMs };
    },
  };
}

// Whether the window ignores mouse events (clicks and the wheel go to the app underneath).
export function shouldIgnoreMouse({ clickThrough = false, over = false, matchLocked = false } = {}) {
  return Boolean(clickThrough || matchLocked || !over);
}

export function canDrag({ locked = false, matchLocked = false } = {}) {
  return !locked && !matchLocked;
}

export function canResize({ matchLocked = false } = {}) {
  return !matchLocked;
}
