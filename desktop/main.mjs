// Miku Help desktop: a transparent, frameless, always-on-top window that shows the 3D Miku and a
// dialogue box over other apps. Window, tray, drag, resize, click-through and the local control
// endpoint follow echan (https://github.com/shino369/echan, MIT, Copyright (c) 2026 shino369);
// see vendor/echan/LICENSE. The Live2D renderer is replaced by our Three.js Miku.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage, protocol, screen, net } from 'electron';
import { pathToFileURL } from 'node:url';
import { prepareLive2D, RUNTIME_DIR } from './live2d-model.mjs';
import { clampScale, placeWindow, resizeAnchored, windowSize } from './vendor/echan/geometry.mjs';
import { ensureAuthToken } from './vendor/echan/auth.mjs';
import { startControlServer } from './vendor/echan/server.mjs';
import { bridgeInfoPath, dataDir, endpointPath } from './paths.mjs';
import { normalizeDismiss, normalizeReaction } from './reactions.mjs';
import { canDrag, canResize, createMatchLock, shouldIgnoreMouse } from './match-lock.mjs';
import { createWebHost } from './web-host.mjs';
import { fishTts, readFishKey } from '../src/lib/fish-tts.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const DATA = dataDir();
const STATE = path.join(DATA, 'state.json');


function loadState() {
  try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return {}; }
}
const store = { avatar: 'auto', scale: 1, locked: false, clickThrough: false, bubble: true, speak: false, lipSync: true, ...loadState() };
store.scale = clampScale(store.scale);
let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { mkdirSync(DATA, { recursive: true }); writeFileSync(STATE, JSON.stringify(store, null, 2)); } catch { /* ignore */ }
  }, 300);
}

let win = null;
const webHost = createWebHost({ root: ROOT, preloadPath: path.join(HERE, 'preload.cjs') });
let tray = null;
let live2d = { ok: false, tried: [] };
const failedModels = [];
let activeAvatar = '3d';
let ready = false;
const queue = [];

function sendSettings() {
  win?.webContents.send('miku:settings', { bubble: store.bubble, speak: store.speak, lipSync: store.lipSync, avatar: store.avatar });
}

function deliver(reaction) {
  if (!ready || !win || win.isDestroyed()) {
    queue.push(reaction);
    return;
  }
  // A dismiss only hides a bubble; it never brings the window back.
  if (!reaction?.dismiss && !win.isVisible()) win.showInactive();
  win.webContents.send('miku:reaction', reaction);
}

// Keep the window above fullscreen-ish apps: re-assert on top periodically.
function keepOnTop() {
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
}

async function createWindow() {
  const primary = screen.getPrimaryDisplay().workArea;
  const bounds = placeWindow(store.window, screen.getAllDisplays().map((d) => d.workArea), primary, store.scale);
  win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    show: false,
    title: 'Miku Help desktop',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(HERE, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  keepOnTop();
  win.setIgnoreMouseEvents(true, { forward: true });
  win.once('ready-to-show', () => win.showInactive());
  win.on('moved', () => {
    if (!win) return;
    const [x, y] = win.getPosition();
    store.window = { x, y };
    persist();
  });
  win.on('closed', () => { win = null; });
  await win.loadFile(path.join(HERE, 'renderer', 'index.html'));
  setInterval(keepOnTop, 4000).unref();
}

// ---- renderer messages ----
ipcMain.handle('miku:avatar', (event) => {
  if (!fromWindow(event)) return { live2d: false };
  if (!live2d.ok) return { live2d: false, avatar: '3d' };
  return {
    live2d: true,
    avatar: store.avatar === '3d' ? '3d' : 'live2d',
    variant: live2d.variant,
    lipSync: live2d.lipSync,
    motionGroups: live2d.motionGroups,
    runtimeUrl: 'miku-asset://runtime/p2l.js',
    wasmUrl: 'miku-asset://runtime/p2l_runtime.wasm',
    rigUrl: 'miku-asset://rig/rig.p2lrt',
  };
});
// The renderer could not draw this Live2D model: prepare the next candidate (PRO -> FREE), else 3D.
ipcMain.handle('miku:avatar-failed', (event, variant) => {
  if (!fromWindow(event) || !live2d.ok) return { live2d: false };
  failedModels.push(live2d.model3);
  console.warn('Live2D ' + live2d.variant + ' failed to render; trying the next model.');
  live2d = prepareLive2D({ skip: failedModels });
  if (!live2d.ok) return { live2d: false };
  console.log('Live2D Miku model: ' + live2d.variant + ' (' + live2d.model3 + ')');
  return { live2d: true, avatar: 'live2d', variant: live2d.variant, lipSync: live2d.lipSync, motionGroups: live2d.motionGroups, runtimeUrl: 'miku-asset://runtime/p2l.js', wasmUrl: 'miku-asset://runtime/p2l_runtime.wasm', rigUrl: 'miku-asset://rig/rig.p2lrt' };
});
ipcMain.on('miku:avatar-active', (event, name) => {
  if (fromWindow(event) && (name === 'live2d' || name === '3d')) activeAvatar = name;
});

const fromWindow = (event) => win !== null && event.sender === win.webContents;

// Fish Audio voice. The main process calls Fish Audio and returns only MP3 bytes, so the
// desktop window never sees FISH_AUDIO_API_KEY (from the environment or .env.local).
let fishWarned = false;
ipcMain.handle('miku:tts', async (event, text) => {
  if (!fromWindow(event) || !store.speak) return { ok: false, error: 'speech off' };
  const apiKey = readFishKey(ROOT);
  if (!apiKey) return { ok: false, error: 'Fish Audio key not configured' };
  const result = await fishTts(text, { apiKey });
  if (!result.ok) {
    if (!fishWarned) { fishWarned = true; console.warn('Fish Audio voice unavailable (' + result.error + '); using the system voice.'); }
    return { ok: false, error: result.error };
  }
  return { ok: true, audio: new Uint8Array(result.audio), model: result.model };
});

ipcMain.on('miku:ready', (event, info) => {
  if (!fromWindow(event)) return;
  ready = Boolean(info?.ok);
  sendSettings();
  while (queue.length) deliver(queue.shift());
});

let over = false;
// Match lock: reported by the Miku Help panel through the local control endpoint.
const matchLock = createMatchLock();
let matchLockedShown = false;
function isMatchLocked() {
  return matchLock.isLocked();
}
function refreshMatchLock() {
  const locked = isMatchLocked();
  if (locked === matchLockedShown) return;
  matchLockedShown = locked;
  if (locked) stopDrag();
  updateMouse();
  buildTray();
  tray?.setToolTip(locked ? 'Miku Help desktop (locked for match)' : 'Miku Help desktop');
  console.log(locked ? 'Match lock on: Miku is click-through and cannot be moved or resized.' : `Match lock off (${matchLock.state().reason}): Miku can be moved and resized.`);
}

function updateMouse() {
  const matchLocked = isMatchLocked();
  // During a match, do not forward mouse moves either, so nothing over Miku reacts.
  win?.setIgnoreMouseEvents(shouldIgnoreMouse({ clickThrough: store.clickThrough, over, matchLocked }), { forward: !matchLocked });
}
ipcMain.on('pointer:over', (event, value) => {
  if (!fromWindow(event)) return;
  over = value === true;
  updateMouse();
});

let dragTimer;
ipcMain.on('drag:start', (event) => {
  if (!fromWindow(event) || !win || !canDrag({ locked: store.locked, matchLocked: isMatchLocked() })) return;
  const start = screen.getCursorScreenPoint();
  const [x, y] = win.getPosition();
  clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    if (!win) return;
    const p = screen.getCursorScreenPoint();
    win.setBounds({ x: x + p.x - start.x, y: y + p.y - start.y, ...windowSize(store.scale) });
  }, 16);
});
function stopDrag() {
  clearInterval(dragTimer);
  dragTimer = undefined;
}
ipcMain.on('drag:end', (event) => {
  if (!fromWindow(event) || !win) return;
  stopDrag();
  const [x, y] = win.getPosition();
  store.window = { x, y };
  persist();
});

function setScale(scale) {
  if (!win) return;
  const next = clampScale(scale);
  const [x, y] = win.getPosition();
  const bounds = resizeAnchored({ x, y, ...windowSize(store.scale) }, next);
  store.scale = next;
  if (process.platform === 'win32') win.setResizable(true);
  win.setBounds(bounds);
  if (process.platform === 'win32') win.setResizable(false);
  persist();
  buildTray();
}
ipcMain.on('window:scale', (event, direction) => {
  if (fromWindow(event) && typeof direction === 'number' && canResize({ matchLocked: isMatchLocked() })) setScale(store.scale + 0.1 * Math.sign(direction));
});
ipcMain.on('window:menu', (event) => {
  if (fromWindow(event)) Menu.buildFromTemplate(menuTemplate()).popup();
});

function menuTemplate() {
  return [
    { label: win?.isVisible() ? 'Hide Miku' : 'Show Miku', click: () => { if (win?.isVisible()) win.hide(); else win?.showInactive(); buildTray(); } },
    { label: 'Dialogue box', type: 'checkbox', checked: store.bubble, click: () => { store.bubble = !store.bubble; sendSettings(); persist(); buildTray(); } },
    { label: 'Speak lines aloud', type: 'checkbox', checked: store.speak, click: () => { store.speak = !store.speak; sendSettings(); persist(); buildTray(); } },
    { label: 'Lip sync', type: 'checkbox', checked: store.lipSync, click: () => { store.lipSync = !store.lipSync; sendSettings(); persist(); buildTray(); } },
    { type: 'separator' },
    { label: 'Open Miku Help panel', click: () => { webHost.openPanel().catch((e) => console.error('Could not open Miku Help:', e?.message ?? e)); } },
    {
      label: 'Size',
      submenu: [0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => ({ label: `${Math.round(s * 100)}%`, type: 'radio', checked: Math.abs(store.scale - s) < 0.01, click: () => setScale(s) })),
    },
    { type: 'separator' },
    ...(isMatchLocked() ? [{ label: 'Locked for match: click-through until the match ends', enabled: false }] : []),
    { label: 'Lock position', type: 'checkbox', checked: store.locked, click: () => { store.locked = !store.locked; persist(); buildTray(); } },
    { label: 'Always click through', type: 'checkbox', checked: store.clickThrough, click: () => { store.clickThrough = !store.clickThrough; updateMouse(); persist(); buildTray(); } },
    {
      label: 'Reset position',
      click: () => {
        delete store.window;
        const primary = screen.getPrimaryDisplay().workArea;
        win?.setBounds(placeWindow(undefined, [primary], primary, store.scale));
        persist();
      },
    },
    { type: 'separator' },
    { label: 'Test reaction', click: () => deliver(normalizeReaction({ text: 'Hi bestie! Desktop Miku is here.', emote: 'happy', source: 'manual', label: 'Test' })) },
    { type: 'separator' },
    {
      label: 'Avatar',
      submenu: [
        { label: live2d.ok ? `Live2D Miku (${live2d.variant.toUpperCase()})` : 'Live2D Miku (model not found)', type: 'radio', enabled: live2d.ok, checked: activeAvatar === 'live2d', click: () => setAvatar('live2d') },
        { label: '3D Miku', type: 'radio', checked: activeAvatar === '3d', click: () => setAvatar('3d') },
      ],
    },
    { label: 'About Miku Help desktop', click: () => showAbout() },
    { label: 'Quit Miku desktop', click: () => app.quit() },
  ];
}

function setAvatar(name) {
  store.avatar = name;
  persist();
  sendSettings();
}

const CREDIT = 'Hatsune Miku © Crypton Future Media, Inc. 2007';
function showAbout() {
  dialog.showMessageBox({
    type: 'info',
    title: 'About Miku Help desktop',
    message: 'Miku Help desktop',
    detail: [
      CREDIT,
      live2d.ok ? `Avatar: Live2D Hatsune Miku sample model (${live2d.variant.toUpperCase()}), illustration by Crypton Future Media, Inc., modeling by Live2D Inc. Used under the Live2D free material license agreement.` : 'Avatar: 3D Miku (Live2D model not installed).',
      'Desktop window, dialogue box and local control endpoint based on echan (MIT, Copyright (c) 2026 shino369).',
      'Live2D playback: PSD2Live runtime (MIT, PSD2Live contributors).',
    ].join('\n'),
    buttons: ['OK'],
  }).catch(() => {});
}

function buildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(ROOT, 'public', 'vex-portrait.svg')).resize({ width: 22, height: 22 });
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
    tray.setToolTip('Miku Help desktop');
    buildTray();
  } catch (error) {
    console.warn('Tray unavailable:', error?.message ?? error);
  }
}

// ---- local control endpoint (echan protocol subset) ----
let control = null;
let lastReaction = null;
let reactionCount = 0;

async function startServer() {
  mkdirSync(DATA, { recursive: true });
  const token = ensureAuthToken(DATA);
  const socketPath = endpointPath({ token });
  const unsupported = async () => { throw new Error('not supported by Miku Help desktop'); };
  control = await startControlServer({
    socketPath,
    token,
    handlers: {
      health: async () => ({ ok: true, app: 'miku-help-desktop', ready, reactions: reactionCount }),
      state: async () => ({ ok: true, ready, visible: Boolean(win?.isVisible()), lastReaction, ...matchLock.state(), locked: store.locked, clickThrough: store.clickThrough, scale: store.scale, position: win && !win.isDestroyed() ? win.getPosition() : null }),
      // POST /v1/model carries the panel's match state { inMatch, watching } (local endpoint only).
      model: async (body) => {
        const locked = matchLock.report(body);
        if (locked === null) throw new Error('match state needs inMatch true or false');
        refreshMatchLock();
        return { ok: true, ...matchLock.state() };
      },
      rig: unsupported,
      cues: unsupported,
      snapshot: async () => {
        if (!win) throw new Error('no window');
        return (await win.webContents.capturePage()).toPNG();
      },
      command: async (body) => {
        const dismiss = normalizeDismiss(body?.reaction ?? body);
        if (dismiss) {
          if (lastReaction?.source === dismiss.source) lastReaction = null;
          deliver(dismiss);
          return { ok: true, dismiss };
        }
        const reaction = normalizeReaction(body?.reaction ?? body);
        if (reaction?.inputOff) return { ok: true, skipped: 'input off' };
        if (!reaction) throw new Error('reaction needs a text');
        reactionCount++;
        lastReaction = { ...reaction, at: Date.now() };
        deliver(reaction);
        return { ok: true, reaction };
      },
      chunk: unsupported,
      audio: unsupported,
      quit: async () => { setTimeout(() => app.quit(), 50); return { ok: true }; },
    },
  });
  writeFileSync(bridgeInfoPath(), JSON.stringify({ endpoint: socketPath, tokenFile: path.join(DATA, 'auth.token'), pid: process.pid }, null, 2), { mode: 0o600 });
  console.log(`Miku Help desktop listening on ${socketPath}`);
}

function cleanup() {
  try { rmSync(bridgeInfoPath(), { force: true }); } catch { /* ignore */ }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setPath('userData', path.join(DATA, 'electron'));
  protocol.registerSchemesAsPrivileged([{ scheme: 'miku-asset', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
  app.whenReady().then(async () => {
    if (process.platform === 'darwin') app.dock?.hide();
    webHost.setupCapture();
    live2d = process.argv.includes('--3d') ? { ok: false, tried: [] } : prepareLive2D();
    if (live2d.ok) console.log(`Live2D Miku model: ${live2d.variant} (${live2d.model3})`);
    else console.log('Live2D Miku model not found or not loadable; using the 3D Miku.');
    // Serves only the PSD2Live runtime and the converted rig to the desktop window.
    protocol.handle('miku-asset', (request) => {
      const url = new URL(request.url);
      const name = path.basename(url.pathname);
      let file = null;
      if (url.hostname === 'runtime' && ['p2l.js', 'p2l_runtime.wasm'].includes(name)) file = path.join(RUNTIME_DIR, name);
      if (url.hostname === 'rig' && name === 'rig.p2lrt' && live2d.ok) file = live2d.rigPath;
      if (!file || !existsSync(file)) return new Response('not found', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    await startServer();
    // Release the match lock if the panel stops reporting.
    setInterval(refreshMatchLock, 1000).unref();
    await createWindow();
    createTray();
    if (!process.argv.includes('--no-panel')) {
      webHost.openPanel().catch((e) => console.error('Could not open Miku Help:', e?.message ?? e));
    }
  }).catch((error) => {
    console.error('Miku Help desktop could not start:', error);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { cleanup(); webHost.stop(); });
  app.on('second-instance', () => { webHost.openPanel().catch(() => {}); });
}


