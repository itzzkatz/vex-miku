// Lip sync for the desktop 3D Miku.
//
// hatsune_miku.glb has no morph targets, and its MMD mouth bone (mouth_032) has no skin weights,
// so neither can open the mouth. The mouth is painted on the face texture as a closed line.
// This module builds a small mouth at runtime on top of that line: a skin-coloured patch that
// covers the painted line, a darker mouth interior that grows downward as the mouth opens, and
// uses the painted line as the closed mouth again when shut. The mouth is attached to the head
// bone, so it follows her head.
//
// Mouth openness comes from, in priority order:
// 1. audio playback level (AnalyserNode) when audio is played through playAudio(),
// 2. speech synthesis: word boundaries and a syllable rhythm while the utterance is speaking,
// 3. when speech is off: a short talking motion while the dialogue line is shown, lasting as
//    long as it takes to say the line (about 14 characters per second).
import * as THREE from 'three';

const MOUTH_UV = { u: 0.25, v: 0.1175 }; // centre of the painted mouth line on the Face texture
const SKIN = '#fdeee6';
const LIP = '#b0766a';
const INSIDE = '#7a3a40';
const TONGUE = '#d97a84';

function findFaceMesh(model) {
  let face = null;
  model.traverse((node) => {
    if (face || !node.isMesh) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    if (mats.some((m) => m?.name === 'Face') && node.geometry?.attributes?.uv) face = node;
  });
  return face;
}

// Finds the face vertex nearest the painted mouth, in the mesh's local space, and the surface
// normal there.
function mouthAnchor(face) {
  const pos = face.geometry.attributes.position;
  const uv = face.geometry.attributes.uv;
  const nrm = face.geometry.attributes.normal;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const du = uv.getX(i) - MOUTH_UV.u;
    const dv = uv.getY(i) - MOUTH_UV.v;
    if (Math.abs(du) > 0.03) continue;
    const d = du * du + dv * dv;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0) return null;
  // Skinned position, so the point is where the vertex is actually drawn.
  const point = face.getVertexPosition(best, new THREE.Vector3());
  const normal = nrm ? new THREE.Vector3().fromBufferAttribute(nrm, best).normalize() : new THREE.Vector3(0, 0, 1);
  // Estimate units per UV horizontally to size the mouth.
  let scaleU = 0;
  for (let i = 0; i < pos.count; i++) {
    const du = uv.getX(i) - MOUTH_UV.u;
    if (du > 0.02 && du < 0.035 && Math.abs(uv.getY(i) - MOUTH_UV.v) < 0.01) {
      const p = face.getVertexPosition(i, new THREE.Vector3());
      scaleU = Math.max(scaleU, Math.abs(p.x - point.x) / du);
    }
  }
  return { point, normal, width: (scaleU || 6) * 0.052, vertex: best };
}

function headBoneFor(face, vertex) {
  if (!face.isSkinnedMesh) return null;
  const joints = face.geometry.attributes.skinIndex;
  const weights = face.geometry.attributes.skinWeight;
  let bestJoint = -1;
  let bestW = 0;
  for (let c = 0; c < 4; c++) {
    const w = weights.getComponent(vertex, c);
    if (w > bestW) { bestW = w; bestJoint = joints.getComponent(vertex, c); }
  }
  return bestJoint >= 0 ? face.skeleton.bones[bestJoint] : null;
}

function makeTexture(draw) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  draw(ctx, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLipSync(model) {
  const face = findFaceMesh(model);
  const anchor = face ? mouthAnchor(face) : null;
  const state = {
    available: Boolean(anchor),
    open: 0,
    mode: 'idle', // idle | speech | audio | silent
    samples: [],
  };
  if (!anchor) return { state, update() {}, startSpeech() {}, endSpeech() {}, silentTalk() {}, playAudio: async () => false, audioElement: () => null, stop() {} };

  const bone = headBoneFor(face, anchor.vertex);
  const group = new THREE.Group();
  group.name = 'miku-mouth';

  // Skin patch covering the painted closed mouth line.
  const patchTex = makeTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.18, s / 2, s / 2, s * 0.5);
    g.addColorStop(0, SKIN);
    g.addColorStop(0.75, SKIN + 'f0');
    g.addColorStop(1, SKIN + '00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.42), new THREE.MeshBasicMaterial({ map: patchTex, transparent: true, depthWrite: false, toneMapped: false }));
  patch.renderOrder = 5;

  // Open mouth: dark interior with a lighter tongue, flat top (upper lip), rounded bottom.
  const mouthTex = makeTexture((ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.06, s * 0.12);
    ctx.quadraticCurveTo(s * 0.5, s * 0.02, s * 0.94, s * 0.12);
    ctx.quadraticCurveTo(s * 0.86, s * 0.95, s * 0.5, s * 0.96);
    ctx.quadraticCurveTo(s * 0.14, s * 0.95, s * 0.06, s * 0.12);
    ctx.closePath();
    ctx.fillStyle = INSIDE;
    ctx.fill();
    ctx.lineWidth = s * 0.035;
    ctx.strokeStyle = LIP;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(s * 0.5, s * 0.78, s * 0.26, s * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = TONGUE;
    ctx.fill();
  });
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: mouthTex, transparent: true, depthWrite: false, toneMapped: false }));
  mouth.renderOrder = 6;
  // Pivot at the top edge so the mouth opens downward.
  mouth.geometry.translate(0, -0.5, 0);
  group.add(patch, mouth);

  // Place the group on the head bone at the mouth point, facing out along the surface normal.
  model.updateMatrixWorld(true);
  const worldPoint = face.localToWorld(anchor.point.clone());
  // The face normal stored in this GLB points up, not out of the face, so orient the mouth
  // toward the camera (+Z), which is where Miku faces.
  void anchor.normal;
  const worldNormal = new THREE.Vector3(0, 0, 1);
  const worldScale = face.getWorldScale(new THREE.Vector3()).x || 1;
  const width = anchor.width * worldScale;
  const target = bone || face.parent;
  target.updateMatrixWorld(true);
  target.add(group);
  const local = target.worldToLocal(worldPoint.clone().addScaledVector(worldNormal, width * 0.02));
  group.position.copy(local);
  const targetQuat = new THREE.Quaternion();
  target.getWorldQuaternion(targetQuat);
  const faceQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), worldNormal);
  group.quaternion.copy(targetQuat.invert().multiply(faceQuat));
  const ts = target.getWorldScale(new THREE.Vector3()).x || 1;
  group.scale.setScalar(width / ts);
  // The plane geometry is 1 wide in group units; group scale = mouth width in target units.

  // ---- driving ----
  let target_ = 0;
  let speech = null; // { startedAt, lastBoundary, boundaries }
  let silent = null; // { until }
  let audio = null; // { ctx, analyser, data, source, el }
  let lastSample = 0;

  function syllable(t, seed) {
    // Uneven open/close rhythm, about 4-6 syllables per second.
    const a = Math.abs(Math.sin(t * 15.5 + seed));
    const b = 0.55 + 0.45 * Math.sin(t * 6.1 + seed * 2.3);
    return Math.min(1, a * b * 1.25);
  }

  function startSpeech() {
    speech = { startedAt: performance.now(), lastBoundary: 0, boundaries: 0 };
    silent = null;
    state.mode = 'speech';
  }
  function boundary() {
    if (speech) { speech.lastBoundary = performance.now(); speech.boundaries++; }
  }
  function endSpeech() {
    speech = null;
    if (state.mode === 'speech') state.mode = 'idle';
  }
  function silentTalk(text, maxSeconds) {
    const chars = [...String(text || '')].length;
    const secs = Math.max(1.0, Math.min(maxSeconds ?? 7, chars / 14));
    silent = { startedAt: performance.now(), until: performance.now() + secs * 1000 };
    state.mode = 'silent';
  }
  function stop() {
    speech = null;
    silent = null;
    if (audio?.el) { try { audio.el.pause(); } catch { /* ignore */ } }
    if (state.mode !== 'audio') state.mode = 'idle';
  }

  async function playAudio(url) {
    try {
      if (!audio) {
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        audio = { ctx, analyser, data: new Uint8Array(analyser.fftSize), el: null };
      }
      await audio.ctx.resume();
      if (audio.el) audio.el.pause();
      const el = new Audio(url);
      el.crossOrigin = 'anonymous';
      const source = audio.ctx.createMediaElementSource(el);
      source.connect(audio.analyser);
      audio.analyser.connect(audio.ctx.destination);
      audio.el = el;
      el.addEventListener('ended', () => { if (state.mode === 'audio') state.mode = 'idle'; });
      speech = null;
      silent = null;
      state.mode = 'audio';
      await el.play();
      return true;
    } catch {
      state.mode = 'idle';
      return false;
    }
  }

  function audioLevel() {
    if (!audio?.el || audio.el.paused || audio.el.ended) return null;
    audio.analyser.getByteTimeDomainData(audio.data);
    let sum = 0;
    for (let i = 0; i < audio.data.length; i++) { const v = (audio.data[i] - 128) / 128; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / audio.data.length) * 4.5);
  }

  function update(now, dt) {
    const level = audioLevel();
    if (level !== null) {
      target_ = level;
      state.mode = 'audio';
    } else if (speech) {
      const t = (now - speech.startedAt) / 1000;
      target_ = syllable(t, speech.boundaries * 0.7);
    } else if (silent) {
      if (now >= silent.until) { silent = null; state.mode = 'idle'; target_ = 0; }
      else target_ = syllable((now - silent.startedAt) / 1000, 0.3) * 0.9;
    } else {
      target_ = 0;
    }
    const k = 1 - Math.exp(-dt * (target_ > state.open ? 28 : 20));
    state.open += (target_ - state.open) * k;
    if (state.open < 0.01 && target_ === 0) state.open = 0;
    const o = state.open;
    patch.visible = o > 0.04;
    mouth.visible = o > 0.06;
    patch.material.opacity = Math.min(1, o * 6);
    mouth.scale.set(0.62 + 0.12 * (1 - o), 0.08 + 0.62 * o, 1);
    mouth.position.y = 0.03;
    if (now - lastSample > 50) {
      lastSample = now;
      state.samples.push([Math.round(now), +o.toFixed(3), state.mode]);
      if (state.samples.length > 600) state.samples.shift();
    }
  }

  return { state, update, startSpeech, boundary, endSpeech, silentTalk, playAudio, audioElement: () => audio?.el ?? null, stop, group };
}
