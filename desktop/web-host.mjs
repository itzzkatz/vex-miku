// Hosts the Miku Help web app inside the desktop app, so one app can run Miku on the desktop
// and the control panel (screen sharing, mic) without a separate browser tab.
//
// - Reuses a Miku Help server already listening on 127.0.0.1:3000, otherwise starts the built
//   Next.js server (next start) on 127.0.0.1, picking the next free port if 3000 is taken.
// - Opens the web app in a normal window (or the default browser with --browser).
// - Lets that window share the screen and use the mic. Electron has no screen picker, so a small
//   picker window lists screens and windows (VALORANT first).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { BrowserWindow, desktopCapturer, ipcMain, session, shell } from 'electron';

const HOST = '127.0.0.1';

function probe(port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port, path: '/', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 200000) body += c; });
      res.on('end', () => resolve({ up: true, ours: body.includes('Miku companion for Valorant') || body.includes('vw-app') }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ up: false }); });
    req.on('error', () => resolve({ up: false }));
  });
}

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, HOST, () => srv.close(() => resolve(true)));
  });
}

async function waitFor(port, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await probe(port)).up) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

export function createWebHost({ root, preloadPath, log = console.log }) {
  let child = null;
  let url = null;
  let panel = null;
  let picker = null;
  let pickResolve = null;

  async function ensureServer() {
    if (url) return url;
    const preferred = Number(process.env.MIKU_HELP_PORT) || 3000;
    const existing = await probe(preferred);
    if (existing.up && existing.ours) {
      url = `http://localhost:${preferred}`;
      log(`Miku Help web app already running at ${url}`);
      return url;
    }
    let usePort = preferred;
    for (let p = preferred; p < preferred + 20; p++) {
      if (await portFree(p)) { usePort = p; break; }
    }
    const nextBin = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
    const built = existsSync(path.join(root, '.next', 'BUILD_ID'));
    const args = built ? [nextBin, 'start', '--hostname', HOST, '-p', String(usePort)] : [nextBin, 'dev', '--hostname', HOST, '-p', String(usePort)];
    // Run Next.js with Node. Under Electron, run the Electron binary as Node, but drop
    // Electron's own flags (e.g. remote debugging) so the server does not inherit them.
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1';
    child = spawn(process.env.npm_node_execpath || 'node', args, {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.on('data', (d) => log(`[web] ${String(d).trim()}`));
    child.stderr.on('data', (d) => log(`[web] ${String(d).trim()}`));
    child.on('exit', () => { child = null; });
    const ok = await waitFor(usePort, built ? 30000 : 90000);
    if (!ok) throw new Error(`the Miku Help web server did not start on port ${usePort}`);
    url = `http://localhost:${usePort}`;
    log(`Miku Help web app started at ${url}`);
    return url;
  }

  function isLocalApp(target) {
    try { return new URL(target).hostname === 'localhost' || new URL(target).hostname === '127.0.0.1'; } catch { return false; }
  }

  function setupCapture() {
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      const from = details?.requestingUrl || wc.getURL();
      const allowed = isLocalApp(from) && ['media', 'display-capture', 'speech-recognition'].includes(permission);
      callback(Boolean(allowed));
    });
    ses.setPermissionCheckHandler((wc, permission, origin) => isLocalApp(origin) && ['media', 'display-capture', 'speech-recognition'].includes(permission));
    ses.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
        const list = sources
          .filter((s) => !/Miku Help/i.test(s.name))
          .map((s) => ({ id: s.id, name: s.name, screen: s.id.startsWith('screen:'), thumb: s.thumbnail?.toDataURL?.() || '' }))
          .sort((a, b) => Number(/valorant/i.test(b.name)) - Number(/valorant/i.test(a.name)) || Number(b.screen) - Number(a.screen));
        const id = await chooseSource(list);
        const chosen = sources.find((s) => s.id === id);
        callback(chosen ? { video: chosen } : {});
      } catch {
        callback({});
      }
    }, { useSystemPicker: true });
  }

  function chooseSource(list) {
    return new Promise((resolve) => {
      if (pickResolve) pickResolve(null);
      pickResolve = resolve;
      picker = new BrowserWindow({
        width: 760,
        height: 560,
        title: 'Choose what Miku watches',
        alwaysOnTop: true,
        autoHideMenuBar: true,
        webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      picker.on('closed', () => {
        picker = null;
        if (pickResolve) { pickResolve(null); pickResolve = null; }
      });
      picker.loadFile(path.join(root, 'desktop', 'renderer', 'picker.html')).then(() => {
        picker?.webContents.send('picker:sources', list);
      });
    });
  }

  ipcMain.on('picker:choose', (event, id) => {
    if (!picker || event.sender !== picker.webContents) return;
    const resolve = pickResolve;
    pickResolve = null;
    picker.close();
    resolve?.(typeof id === 'string' ? id : null);
  });

  async function openPanel() {
    const target = await ensureServer();
    if (process.argv.includes('--browser')) {
      await shell.openExternal(target);
      return target;
    }
    if (panel && !panel.isDestroyed()) {
      panel.show();
      panel.focus();
      return target;
    }
    panel = new BrowserWindow({
      width: 1280,
      height: 860,
      title: 'Miku Help',
      autoHideMenuBar: true,
      // Keep screen watching and the match-lock reports running while the panel is behind the game.
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    panel.on('closed', () => { panel = null; });
    panel.webContents.setWindowOpenHandler(({ url: next }) => {
      if (!isLocalApp(next)) shell.openExternal(next);
      return { action: 'deny' };
    });
    await panel.loadURL(target);
    return target;
  }

  function stop() {
    if (child) {
      try { child.kill(); } catch { /* ignore */ }
      child = null;
    }
  }

  return { ensureServer, openPanel, setupCapture, stop, get url() { return url; } };
}
