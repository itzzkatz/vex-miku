// Where the desktop Miku keeps its data, control endpoint and auth token.
// Endpoint layout follows echan src/shared/paths.js (MIT, Copyright (c) 2026 shino369): a Unix
// socket in the per-user data folder, or a per-user named pipe on Windows.
import os from 'node:os';
import path from 'node:path';

export const APP_DIR_NAME = 'miku-help-desktop';

export function dataDir({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (env.MIKU_DESKTOP_HOME) return path.resolve(env.MIKU_DESKTOP_HOME);
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', APP_DIR_NAME);
  if (platform === 'win32') return path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), APP_DIR_NAME);
  return path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), APP_DIR_NAME);
}

export function endpointPath(ctx = {}) {
  const platform = ctx.platform ?? process.platform;
  if (platform === 'win32') {
    const env = ctx.env ?? process.env;
    let user = ctx.user ?? env.USERNAME;
    if (!user) {
      try { user = os.userInfo().username; } catch { user = 'user'; }
    }
    return `\\\\.\\pipe\\miku-help-${String(user).replace(/[^A-Za-z0-9_.-]/g, '_')}`;
  }
  return path.join(dataDir(ctx), 'control.sock');
}

// Small file the web app's local server reads to find the endpoint and token.
export function bridgeInfoPath(ctx = {}) {
  return path.join(dataDir(ctx), 'bridge.json');
}
