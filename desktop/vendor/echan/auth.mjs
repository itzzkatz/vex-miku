// Adapted from echan src/shared/paths.js (MIT, Copyright (c) 2026 shino369): the per-user
// 256-bit auth token and its constant-time check. See ./LICENSE.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const AUTH_TOKEN_RE = /^[0-9a-f]{64}$/;

export function readAuthToken(dir) {
  try {
    const text = readFileSync(path.join(dir, 'auth.token'), 'utf8').trim();
    return AUTH_TOKEN_RE.test(text) ? text : null;
  } catch {
    return null;
  }
}

export function ensureAuthToken(dir) {
  const existing = readAuthToken(dir);
  if (existing) return existing;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'auth.token');
  const tmp = path.join(dir, `.auth.token.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  try {
    linkSync(tmp, file);
    return readAuthToken(dir);
  } catch (error) {
    if (error.code === 'EEXIST') {
      const raced = readAuthToken(dir);
      if (raced) return raced;
    }
    try { renameSync(tmp, file); } catch { /* ignore */ }
    return readAuthToken(dir);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function validAuthToken(header, token) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ') || typeof token !== 'string') return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
