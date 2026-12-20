// Live2D Miku avatar for the desktop window, played by the MIT PSD2Live runtime (p2l.js +
// p2l_runtime.wasm, vendored via echan). The main process converts the local Cubism model to a
// rig and serves the runtime and rig over the miku-asset:// scheme.

// Reaction emote -> motion groups, in order of preference. PRO has Idle/Tap/Flick/FlickUp;
// FREE has Idle/Tap/Flick/Flick3.
const EMOTE_MOTIONS = {
  happy: ['Tap', 'Flick'],
  hype: ['FlickUp', 'Flick3', 'Flick', 'Tap'],
  sad: ['Flick', 'Tap'],
  alert: ['Flick', 'Tap'],
  listening: ['Tap'],
  poke: ['Tap'],
};

export async function createLive2DAvatar(canvas, info) {
  const { P2LPlayer } = await import(info.runtimeUrl);
  const [wasmBytes, rigBytes] = await Promise.all([
    fetch(info.wasmUrl).then((r) => { if (!r.ok) throw new Error('Live2D runtime missing'); return r.arrayBuffer(); }),
    fetch(info.rigUrl).then((r) => { if (!r.ok) throw new Error('Live2D rig missing'); return r.arrayBuffer(); }),
  ]);
  const runtime = (await WebAssembly.instantiate(wasmBytes, {})).instance.exports;
  const player = await P2LPlayer.fromBytes(canvas, runtime, new Uint8Array(rigBytes));
  const clips = player.clips ?? [];
  const parameters = player.parameters ?? [];
  const mouthIds = (info.lipSync?.length ? info.lipSync : ['ParamMouthOpenY', 'PARAM_MOUTH_OPEN_Y']).filter((id) => parameters.includes(id));

  const groups = new Map();
  for (const clip of clips) {
    const group = String(clip).split('#')[0];
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(clip);
  }
  const pick = (names) => {
    for (const name of names) {
      const list = groups.get(name);
      if (list?.length) return list[Math.floor(Math.random() * list.length)];
    }
    return null;
  };

  let current = null;
  let idleTimer = 0;
  let idleIndex = 0;
  function playIdle() {
    const idle = groups.get('Idle');
    if (!idle?.length) return;
    const clip = idle[idleIndex % idle.length];
    idleIndex++;
    current = clip;
    player.play(clip);
  }
  function scheduleIdle(delayMs) {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { playIdle(); scheduleIdle(9000 + Math.random() * 5000); }, delayMs);
  }
  playIdle();
  scheduleIdle(9000);

  function react(emote, poke = false) {
    const names = EMOTE_MOTIONS[poke ? 'poke' : emote];
    if (!names) return null;
    const clip = pick(names);
    if (!clip) return null;
    current = clip;
    player.play(clip);
    // Return to idle after the reaction motion.
    scheduleIdle(3200);
    return clip;
  }

  // Mouth: drive the model's authored LipSync parameter through the runtime's lip sync input.
  let mouth = 0;
  let lipSyncOn = true;
  const samples = [];
  let lastSample = 0;
  function setMouth(value, enabled = true) {
    mouth = Math.max(0, Math.min(1, value));
    lipSyncOn = enabled;
  }
  const baseUpdate = player.update.bind(player);
  player.update = (dt) => {
    // lipSync() also switches on the runtime's blink and breathing.
    player.lipSync(lipSyncOn ? mouth : 0);
    baseUpdate(dt);
  };

  // Click-through needs the alpha under the pointer, but the WebGL buffer is not preserved
  // between frames, so copy the alpha channel right after each draw.
  let alphaMap = null;
  let alphaSize = [0, 0];
  function captureAlpha() {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return;
    const w = canvas.width, h = canvas.height;
    if (!alphaMap || alphaSize[0] !== w || alphaSize[1] !== h) {
      alphaMap = new Uint8Array(w * h * 4);
      alphaSize = [w, h];
    }
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, alphaMap);
  }

  let last = performance.now();
  let running = false;
  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    player.update(dt);
    player.draw();
    captureAlpha();
    if (now - lastSample > 50) {
      lastSample = now;
      const values = player.parameterValues();
      const i = parameters.indexOf(mouthIds[0]);
      samples.push([Math.round(now), i >= 0 ? +values[i].toFixed(3) : null, +mouth.toFixed(3)]);
      if (samples.length > 600) samples.shift();
    }
    requestAnimationFrame(frame);
  }

  return {
    player,
    clips,
    parameters,
    mouthIds,
    samples,
    get currentClip() { return current; },
    start() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } },
    stop() { running = false; clearTimeout(idleTimer); },
    react,
    setMouth,
    get mouth() { return mouth; },
    mouthValue() {
      const i = parameters.indexOf(mouthIds[0]);
      return i >= 0 ? player.parameterValues()[i] : null;
    },
    // Alpha of the drawn pixel under a client point, for click-through.
    alphaAt(x, y) {
      if (!alphaMap) return 0;
      const rect = canvas.getBoundingClientRect();
      const px = Math.floor((x - rect.left) * (canvas.width / rect.width));
      const py = Math.floor((y - rect.top) * (canvas.height / rect.height));
      const [w, h] = alphaSize;
      if (px < 0 || py < 0 || px >= w || py >= h) return 0;
      return alphaMap[(px + (h - 1 - py) * w) * 4 + 3];
    },
  };
}
