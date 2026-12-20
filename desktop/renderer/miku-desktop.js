// Desktop Miku renderer: our 3D Miku (public/hatsune_miku.glb) drawn with Three.js, plus echan's
// dialogue box (styled with vendor/echan/bubble.css). Reactions arrive from the main process.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createLipSync } from './lipsync.mjs';
import { createLive2DAvatar } from './live2d-avatar.mjs';

const host = window.mikuHost;
const canvas = document.getElementById('stage');
const bubbleEl = document.getElementById('bubble');
const errorEl = document.getElementById('error');

const MODEL_HEIGHT = 3.3;
const MODEL_FEET_Y = -1.55;

let renderer;
let scene;
let camera;
let character = null;
let lips = null;
let switching = false;
let live2d = null;
let avatarInfo = null;
const live2dCanvas = document.getElementById('live2d');
let mood = { emotion: 'idle', changedAt: 0 };
let settings = { bubble: true, speak: false, lipSync: true };
let over = false;
const pixel = new Uint8Array(4);

function poseArmsDown(model) {
  const bones = [];
  const seen = new Set();
  model.traverse((node) => {
    if (node.isSkinnedMesh && node.skeleton?.bones) {
      for (const bone of node.skeleton.bones) if (bone && !seen.has(bone)) { seen.add(bone); bones.push(bone); }
    }
  });
  if (!bones.length) return;
  model.updateMatrixWorld(true);
  const positions = new Map();
  for (const bone of bones) positions.set(bone, bone.getWorldPosition(new THREE.Vector3()));
  const reach = Math.max(...bones.map((bone) => Math.abs(positions.get(bone).x)));
  if (!Number.isFinite(reach) || reach <= 0) return;
  const zAxis = new THREE.Vector3(0, 0, 1);
  for (const side of [-1, 1]) {
    let tip = null;
    let farthest = 0;
    for (const bone of bones) {
      const along = positions.get(bone).x * side;
      if (along > farthest) { farthest = along; tip = bone; }
    }
    if (!tip) continue;
    const chain = [];
    let cursor = tip;
    while (cursor) { chain.push(cursor); cursor = positions.has(cursor.parent) ? cursor.parent : null; }
    let pivot = tip;
    for (let i = chain.length - 1; i >= 0; i--) {
      const along = positions.get(chain[i]).x * side;
      if (along > reach * 0.05 && along < reach * 0.3) pivot = chain[i];
    }
    const parentQuat = new THREE.Quaternion();
    if (pivot.parent) pivot.parent.getWorldQuaternion(parentQuat);
    const worldQuat = new THREE.Quaternion();
    pivot.getWorldQuaternion(worldQuat);
    worldQuat.premultiply(new THREE.Quaternion().setFromAxisAngle(zAxis, -side * 1.2));
    pivot.quaternion.copy(parentQuat.invert().multiply(worldQuat));
    pivot.updateMatrixWorld(true);
  }
}

async function loadMiku() {
  const gltf = await new GLTFLoader().loadAsync('../../public/hatsune_miku.glb');
  const model = gltf.scene;
  try { poseArmsDown(model); } catch { /* keep rest pose */ }
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = MODEL_HEIGHT / Math.max(size.y, 0.0001);
  model.traverse((node) => { if (node.isMesh) node.frustumCulled = false; });
  const pivot = new THREE.Group();
  pivot.add(model);
  pivot.scale.setScalar(scale);
  pivot.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  const root = new THREE.Group();
  root.add(pivot);
  root.position.set(0, MODEL_FEET_Y, 0);
  let mixer = null;
  if (gltf.animations?.length) {
    mixer = new THREE.AnimationMixer(model);
    const idle = gltf.animations.find((c) => /idle|stand|breath/i.test(c.name)) || gltf.animations[0];
    mixer.clipAction(idle).play();
  }
  return { root, mixer };
}

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// Click-through: only pixels where Miku (or the dialogue box) is drawn take the mouse.
function alphaAt(x, y) {
  if (live2d) return live2d.alphaAt(x, y);
  const rect = canvas.getBoundingClientRect();
  const px = Math.floor((x - rect.left) * (canvas.width / rect.width));
  const py = Math.floor(canvas.height - 1 - (y - rect.top) * (canvas.height / rect.height));
  if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return 0;
  const gl = renderer.getContext();
  gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return pixel[3];
}
let pointer = null;
let down = null;
function updateOver() {
  const now = down !== null || (pointer !== null && alphaAt(pointer[0], pointer[1]) > 16);
  if (now !== over) {
    over = now;
    host.pointer(over);
    canvas.style.cursor = over ? 'grab' : 'default';
  }
}

window.addEventListener('pointermove', (e) => {
  pointer = [e.clientX, e.clientY];
  if (down && e.buttons === 0) endDrag();
});
window.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !over) return;
  down = { x: e.screenX, y: e.screenY };
  host.dragStart();
});
function endDrag() {
  if (!down) return;
  down = null;
  host.dragEnd();
}
window.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4;
  endDrag();
  if (!moved) react({ text: '', emote: 'happy', label: '', poke: true });
});
window.addEventListener('wheel', (e) => { if (over && e.deltaY !== 0) host.scale(-e.deltaY); }, { passive: true });
window.addEventListener('contextmenu', (e) => { e.preventDefault(); if (over) host.menu(); });

// Fish Audio voice: ask the main process for MP3 bytes and play them through the lip sync
// module, which measures the audio level so the mouth follows the voice.
// Resolves to { played, ended }: ended resolves when that audio has finished.
let speechSeq = 0;
let plainAudio = null;
function stopVoice() {
  speechSeq++;
  if (plainAudio) { try { plainAudio.pause(); } catch { /* ignore */ } plainAudio = null; }
}
const maxLineMs = (text) => Math.max(8000, String(text).length * 150 + 4000);
function audioFinished(el, text) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, maxLineMs(text));
    const done = () => { clearTimeout(timer); resolve(); };
    el.addEventListener('ended', done, { once: true });
    el.addEventListener('error', done, { once: true });
    // Paused by stopVoice()/lips.stop() when Speak is turned off.
    el.addEventListener('pause', () => { if (!el.ended) done(); }, { once: true });
  });
}
async function speakFish(text, seq) {
  if (!host.tts) return { played: false };
  try {
    const result = await host.tts(text);
    if (seq !== speechSeq || !settings.speak) return { played: false, stopped: seq !== speechSeq };
    if (!result?.ok || !result.audio) return { played: false };
    const bytes = result.audio instanceof Uint8Array ? result.audio : new Uint8Array(result.audio);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
    let played = false;
    let el = null;
    if (lips?.playAudio) { played = await lips.playAudio(url); if (played) el = lips.audioElement?.() ?? null; }
    if (seq !== speechSeq) { try { el?.pause(); } catch { /* ignore */ } URL.revokeObjectURL(url); return { played: false, stopped: true }; }
    if (!played) {
      plainAudio = new Audio(url);
      await plainAudio.play();
      el = plainAudio;
      played = true;
    }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    window.__mikuVoice = { engine: 'fish', model: result.model || '' };
    if (played) lastVoiceStartAt = Date.now();
    return { played, ended: el ? audioFinished(el, text) : Promise.resolve() };
  } catch {
    return { played: false };
  }
}

// Voice: one line at a time, no queue, at most one line every MIN_GAP_MS.
// - A new reaction never cuts off the line being spoken.
// - A line that arrives while a line is being fetched or spoken is dropped (resolves false)
//   and is never played later.
// - A line may start only when the previous line has finished AND at least MIN_GAP_MS have
//   passed since the previous line started. A line that arrives during that gap is dropped too.
// - Once the line has finished and the gap has passed, the next line that arrives is spoken.
const MIN_GAP_MS = 10000;
let voiceBusy = false; // a line is being fetched or played
let voicePlayingText = null;
let lastVoiceStartAt = -Infinity; // when the previous line started playing
window.__mikuVoiceQueue = () => ({ playing: voicePlayingText, busy: voiceBusy, waiting: [] });

function clearVoiceQueue() {
  lastVoiceStartAt = -Infinity;
}

// True while a line is being fetched or spoken, or while the 10 s gap since the last start runs.
function voiceUnavailable() {
  return voiceBusy || Date.now() < lastVoiceStartAt + MIN_GAP_MS;
}

// Asks Miku to say a line. Resolves to true if the line was spoken (or stopped on purpose),
// false if no voice could play it, Speak is off, or she was busy or in the gap when it arrived
// (dropped: no queue).
function speakLine(text) {
  if (!settings.speak || !text) return Promise.resolve(false);
  if (voiceUnavailable()) return Promise.resolve(false); // dropped: no queue
  return playVoice(text);
}

async function playVoice(text) {
  voiceBusy = true;
  const seq = speechSeq;
  let spoke = false;
  let started = false;
  let resolve;
  const result = new Promise((r) => { resolve = r; });
  (async () => {
    try {
      lips?.stop();
      const fish = await speakFish(text, seq);
      if (fish.played) {
        voicePlayingText = text;
        resolve(true);
        spoke = true;
        started = true;
        await fish.ended;
      } else if (!fish.stopped && seq === speechSeq) {
        window.__mikuVoice = { engine: 'browser' };
        const synth = speakSynth(text);
        spoke = Boolean(synth);
        resolve(spoke);
        if (synth) { voicePlayingText = text; started = true; lastVoiceStartAt = Date.now(); await synth; }
      } else {
        resolve(true);
      }
    } catch {
      resolve(spoke);
    }
    voicePlayingText = null;
    voiceBusy = false;
    if (!started && seq === speechSeq) lastVoiceStartAt = -Infinity; // never audible: no gap needed
  })();
  return result;
}

// Speech synthesis with lip sync. Returns a promise that resolves when the utterance ends,
// or false if speech synthesis is unavailable.
function speakSynth(text) {
  if (!settings.speak || !text || !window.speechSynthesis) return false;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.pitch = 1.35;
    u.rate = 1.05;
    let finish;
    const ended = new Promise((resolve) => { finish = resolve; });
    const timer = setTimeout(() => finish(), maxLineMs(text));
    const done = () => { clearTimeout(timer); finish(); };
    u.onstart = () => lips?.startSpeech();
    u.onboundary = () => lips?.boundary?.();
    u.onend = () => { lips?.endSpeech(); done(); };
    u.onerror = () => {
      lips?.endSpeech();
      if (settings.speak) lips?.silentTalk(text, 7);
      done();
    };
    lips?.startSpeech();
    window.speechSynthesis.speak(u);
    return ended;
  } catch {
    return false;
  }
}

// Tall OpenUI replies (minimap spots, AI lines) grow upward; keep the whole box inside the window.
function keepBubbleOnScreen() {
  bubbleEl.style.bottom = '';
  requestAnimationFrame(() => {
    const rect = bubbleEl.getBoundingClientRect();
    if (rect.top < 6) bubbleEl.style.bottom = `${Math.max(0, parseFloat(getComputedStyle(bubbleEl).bottom) - (6 - rect.top))}px`;
  });
  // OpenUI fades content in, so measure again once it has its final height.
  setTimeout(() => {
    const rect = bubbleEl.getBoundingClientRect();
    if (!bubbleEl.hidden && rect.top < 6) bubbleEl.style.bottom = `${Math.max(0, parseFloat(getComputedStyle(bubbleEl).bottom) - (6 - rect.top))}px`;
  }, 350);
}

let pokeTimer = 0;
let lastMotion = null;
let bubbleSource = '';
function react(reaction) {
  if (reaction?.dismiss) {
    // The panel switched this input off: hide its bubble if it is showing.
    if (bubbleSource === reaction.source) {
      clearTimeout(react.hideTimer);
      bubbleEl.hidden = true;
      bubbleSource = '';
      if (window.__mikuDesktopState) window.__mikuDesktopState.dismissed = reaction.source;
    }
    return;
  }
  if (reaction?.inputOff) return; // this input is switched off in the panel
  const emote = reaction.emote || 'idle';
  mood = { emotion: emote, changedAt: performance.now() };
  lastMotion = live2d ? live2d.react(emote, Boolean(reaction.poke)) : null;
  document.body.dataset.emote = emote;
  if (reaction.poke) {
    clearTimeout(pokeTimer);
    pokeTimer = window.setTimeout(() => { mood = { emotion: 'idle', changedAt: performance.now() }; }, 1800);
    return;
  }
  if (settings.bubble && reaction.text) {
    bubbleEl.replaceChildren();
    if (reaction.label) {
      const label = document.createElement('span');
      label.className = 'bubble-label';
      label.textContent = reaction.label;
      bubbleEl.append(label);
    }
    // The line itself is drawn by the OpenUI Renderer (openui-bundle.js), like the web app.
    const openui = document.createElement('div');
    openui.className = 'bubble-openui';
    bubbleEl.append(openui);
    const reply = typeof reaction.reply === 'string' && reaction.reply ? reaction.reply : 'root = VexReply(' + JSON.stringify(reaction.text) + ')';
    if (window.mikuOpenUi) window.mikuOpenUi.renderReply(openui, reply);
    else openui.textContent = reaction.text;
    if (reaction.detail) {
      const detail = document.createElement('span');
      detail.className = 'bubble-detail';
      detail.textContent = reaction.detail;
      bubbleEl.append(detail);
    }
    bubbleEl.dataset.emote = emote;
    clearTimeout(react.hideTimer);
    react.hideTimer = window.setTimeout(() => { bubbleEl.hidden = true; }, (reaction.seconds || 7) * 1000);
    bubbleEl.hidden = false;
    bubbleSource = reaction.source || '';
    keepBubbleOnScreen();
  }
  // Keep the mouth following the line that is still being spoken; only reset it when idle.
  if (!voiceBusy) lips?.stop();
  const state = { text: reaction.text, reply: reaction.reply || '', replyFallback: Boolean(reaction.replyFallback), emote, label: reaction.label || '', source: reaction.source || '', spoke: false, mouth: lips?.state ?? null, avatar: live2d ? 'live2d' : '3d', motion: lastMotion, live2dMouth: live2d ? live2d.mouthValue() : null };
  window.__mikuDesktopState = state;
  // reaction.speak === false: this source's Voice lines switch is off in the panel (text only).
  const willSpeak = Boolean(settings.speak && reaction.text && reaction.speak !== false);
  // Speech off (or unavailable): a short talking motion while the line is shown.
  if (!willSpeak && !voiceBusy && settings.lipSync !== false) lips?.silentTalk(reaction.text, reaction.seconds || 7);
  if (willSpeak) {
    void speakLine(reaction.text).then((spoke) => {
      if (window.__mikuDesktopState !== state) return;
      state.spoke = spoke;
      state.voice = window.__mikuVoice?.engine || '';
      if (!spoke && !voiceBusy && settings.lipSync !== false) lips?.silentTalk(reaction.text, reaction.seconds || 7);
    });
  }
}

async function start() {
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(0, 0.2, 6.2);
  camera.lookAt(0, 0.1, 0);
  scene.add(new THREE.HemisphereLight(0xfff3f8, 0x463449, 1.25));
  const key = new THREE.DirectionalLight(0xfff6f8, 2.5);
  key.position.set(-3, 5, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xc6f7e5, 1.1);
  rim.position.set(3, 3, -2);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xd9ecff, 0.8);
  fill.position.set(2, 1.5, 5);
  scene.add(fill);
  character = await loadMiku();
  scene.add(character.root);
  lips = createLipSync(character.root);
  window.__mikuLips = lips;
  try {
    avatarInfo = await host.avatar?.();
  } catch { avatarInfo = null; }
  if (avatarInfo?.live2d && avatarInfo.avatar !== '3d') {
    // PRO first; if it fails to draw, ask for the next model (FREE), then fall back to 3D.
    let info = avatarInfo;
    for (let attempt = 0; info?.live2d && attempt < 4; attempt++) {
      try {
        live2d = await createLive2DAvatar(live2dCanvas, info);
        live2dCanvas.hidden = false;
        canvas.style.visibility = 'hidden';
        live2d.start();
        host.avatarActive?.('live2d');
        avatarInfo = { ...avatarInfo, variant: info.variant };
        break;
      } catch (error) {
        console.warn('Live2D Miku (' + info.variant + ') could not load:', error?.message ?? error);
        live2d = null;
        try { info = await host.avatarFailed?.(info.variant); } catch { info = null; }
      }
    }
    if (!live2d) console.warn('No Live2D Miku model could be drawn; using the 3D Miku.');
  }
  if (!live2d) host.avatarActive?.('3d');
  document.body.dataset.avatar = live2d ? 'live2d' : '3d';
  window.__mikuLive2D = live2d;
  resize();
  window.addEventListener('resize', resize);

  host.onSettings((next) => {
    settings = { ...settings, ...next };
    if (!settings.bubble) bubbleEl.hidden = true;
    if (settings.lipSync === false) lips?.stop();
    if (!settings.speak) { clearVoiceQueue(); stopVoice(); try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } lips?.stop(); }
    if (avatarInfo?.live2d && next.avatar && next.avatar !== 'auto') {
      const want = next.avatar;
      const have = live2d ? 'live2d' : '3d';
      if (want !== have && !switching) { switching = true; location.reload(); }
    }
  });
  host.onReaction((reaction) => react(reaction));

  const startedAt = performance.now();
  let last = startedAt;
  const draw = () => {
    const now = performance.now();
    const time = (now - startedAt) / 1000;
    const delta = Math.min((now - last) / 1000, 0.1);
    last = now;
    const since = (now - mood.changedAt) / 1000;
    const pulse = Math.max(0, 1 - since / 1.8);
    const root = character.root;
    let y = MODEL_FEET_Y + Math.sin(time * 1.15) * 0.018;
    let rotY = Math.sin(time * 0.42) * 0.03;
    let rotZ = 0;
    let rotX = 0;
    let scale = 1;
    switch (mood.emotion) {
      case 'happy':
        y += Math.abs(Math.sin(since * 7)) * 0.16 * pulse;
        rotZ = Math.sin(since * 9) * 0.05 * pulse;
        break;
      case 'hype':
        y += Math.abs(Math.sin(since * 9)) * 0.26 * Math.max(pulse, 0.25);
        rotY += Math.sin(since * 6) * 0.35 * pulse;
        scale = 1 + 0.03 * pulse;
        break;
      case 'sad':
        y -= 0.08 * Math.min(1, since * 2);
        rotX = 0.08 * Math.min(1, since * 2);
        break;
      case 'alert':
        rotZ = Math.sin(time * 14) * 0.035 * Math.max(pulse, 0.3);
        rotY += 0.18 * Math.max(pulse, 0.3);
        break;
      case 'listening':
        rotZ = 0.09;
        break;
      default:
        break;
    }
    root.position.y = y;
    root.rotation.set(rotX, rotY, rotZ);
    root.scale.setScalar(scale);
    character.mixer?.update(delta);
    lips?.update(now, delta);
    if (live2d) live2d.setMouth(lips?.state.open ?? 0, settings.lipSync !== false);
    renderer.render(scene, camera);
    updateOver();
    requestAnimationFrame(draw);
  };
  draw();
  host.ready({ ok: true });
}

start().catch((error) => {
  errorEl.textContent = `Miku could not load: ${error?.message ?? error}`;
  errorEl.hidden = false;
  host.ready({ ok: false, error: String(error?.message ?? error) });
});
