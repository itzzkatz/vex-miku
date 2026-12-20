"use client";

import { useEffect, useRef, useState } from "react";

function createVexCharacter(THREE) {
  const root = new THREE.Group();
  const sphere = new THREE.SphereGeometry(1, 32, 24);
  const eyes = [];
  const tails = [];
  const mat = (color, options = {}) => new THREE.MeshToonMaterial({ color, ...options });
  const palette = {
    hair: mat(0x2ed8cb, { side: THREE.DoubleSide }),
    hairShadow: mat(0x087687),
    hairLight: mat(0x7cf6e8, { side: THREE.DoubleSide }),
    hairHighlight: mat(0xbafff4, { side: THREE.DoubleSide }),
    skin: mat(0xf5c7bb),
    skinShade: mat(0xd98f98),
    top: mat(0xdde4ee),
    sleeve: mat(0x1b2130),
    sleeveDark: mat(0x121823),
    pleat: mat(0x1b2130, { flatShading: true }),
    dark: mat(0x0e141f),
    mint: mat(0x5ce7db),
    headset: mat(0x1a1f2c),
    collar: mat(0x161d2a, { side: THREE.DoubleSide }),
    eyeLine: mat(0x263f5e),
    eyeWhite: mat(0xf4fdff),
    iris: mat(0x12bde7),
    irisLight: mat(0x75f3f2),
    pupil: mat(0x173b60),
    shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    blush: new THREE.MeshBasicMaterial({ color: 0xe97498, transparent: true, opacity: 0.25, depthWrite: false }),
  };

  function orb(parent, material, x, y, z, sx, sy, sz, rotationZ = 0) {
    const mesh = new THREE.Mesh(sphere, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.z = rotationZ;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function block(parent, material, x, y, z, sx, sy, sz, rotationZ = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rotationZ;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function tube(parent, points, radius, material, segments = 28) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, 8, false), material);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function taperedTube(parent, points, startRadius, endRadius, material, segments = 40, highlightMaterial = null) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const frames = curve.computeFrenetFrames(segments, false);
    const radial = 12;
    const positions = [];
    const normals = [];
    const indices = [];
    const highlights = [];
    const front = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const center = curve.getPointAt(t);
      const radius = endRadius + (startRadius - endRadius) * Math.pow(1 - t, 1.25);
      const normal = frames.normals[i];
      const binormal = frames.binormals[i];
      for (let j = 0; j < radial; j++) {
        const angle = (j / radial) * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const nx = normal.x * cos + binormal.x * sin;
        const ny = normal.y * cos + binormal.y * sin;
        const nz = normal.z * cos + binormal.z * sin;
        positions.push(center.x + nx * radius, center.y + ny * radius, center.z + nz * radius);
        normals.push(nx, ny, nz);
      }
      if (highlightMaterial && radius > 0.04) {
        const tangent = frames.tangents[i];
        const facing = front.clone().addScaledVector(tangent, -tangent.dot(front));
        if (facing.lengthSq() > 0.0001) {
          facing.normalize();
          highlights.push([center.x + facing.x * radius * 0.9, center.y + facing.y * radius * 0.9, center.z + facing.z * radius * 0.9]);
        }
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const next = (j + 1) % radial;
        const a = i * radial + j;
        const b = (i + 1) * radial + j;
        const c = (i + 1) * radial + next;
        const d = i * radial + next;
        indices.push(a, b, d, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    parent.add(mesh);
    if (highlightMaterial && highlights.length > 4) {
      taperedTube(parent, highlights, Math.max(startRadius * 0.22, 0.008), 0.006, highlightMaterial, Math.min(segments, 40));
    }
    return mesh;
  }

  function polygon(parent, points, material, z) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) shape.lineTo(x, y);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
    mesh.position.z = z;
    parent.add(mesh);
    return mesh;
  }

  root.position.x = 0.32;

  const backHair = orb(root, palette.hairShadow, 0, 2.76, -0.13, 0.77, 1.02, 0.60);
  backHair.scale.x = 0.80;
  orb(root, palette.hair, 0, 3.02, 0.01, 0.70, 0.73, 0.58);
  orb(root, palette.skin, 0, 2.55, 0.07, 0.59, 0.77, 0.51);

  orb(root, palette.skin, -0.57, 2.53, 0.08, 0.15, 0.21, 0.13);
  orb(root, palette.skin, 0.57, 2.53, 0.08, 0.15, 0.21, 0.13);
  orb(root, palette.skinShade, -0.57, 2.53, 0.19, 0.055, 0.10, 0.018);
  orb(root, palette.skinShade, 0.57, 2.53, 0.19, 0.055, 0.10, 0.018);

  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.22, 2.55, 0.555);
    root.add(eye);
    orb(eye, palette.eyeLine, 0, 0, 0, 0.133, 0.177, 0.052);
    orb(eye, palette.eyeWhite, 0, -0.005, 0.018, 0.113, 0.151, 0.049);
    orb(eye, palette.iris, side * 0.004, -0.012, 0.056, 0.075, 0.105, 0.029);
    orb(eye, palette.irisLight, side * 0.006, -0.004, 0.077, 0.049, 0.074, 0.018);
    orb(eye, palette.pupil, 0, -0.016, 0.089, 0.035, 0.061, 0.015);
    orb(eye, palette.shine, -0.023, 0.035, 0.104, 0.018, 0.025, 0.01);
    orb(eye, palette.shine, 0.025, -0.046, 0.103, 0.009, 0.013, 0.007);
    eyes.push(eye);
  }

  tube(root, [[-0.39, 2.82, 0.535], [-0.25, 2.87, 0.58], [-0.09, 2.82, 0.55]], 0.022, palette.eyeLine, 18);
  tube(root, [[0.09, 2.82, 0.55], [0.25, 2.87, 0.58], [0.39, 2.82, 0.535]], 0.022, palette.eyeLine, 18);
  orb(root, palette.blush, -0.34, 2.34, 0.515, 0.12, 0.045, 0.014);
  orb(root, palette.blush, 0.34, 2.34, 0.515, 0.12, 0.045, 0.014);
  orb(root, palette.skinShade, 0, 2.40, 0.579, 0.025, 0.032, 0.014);
  tube(root, [[-0.085, 2.24, 0.575], [0, 2.215, 0.596], [0.085, 2.24, 0.575]], 0.012, palette.iris, 16);

  const fringe = new THREE.Shape();
  fringe.moveTo(-0.62, 3.08);
  fringe.quadraticCurveTo(-0.38, 3.48, 0.02, 3.42);
  fringe.quadraticCurveTo(0.44, 3.47, 0.63, 3.08);
  fringe.lineTo(0.46, 2.74);
  fringe.lineTo(0.29, 2.93);
  fringe.lineTo(0.12, 2.72);
  fringe.lineTo(-0.04, 2.96);
  fringe.lineTo(-0.24, 2.72);
  fringe.lineTo(-0.39, 2.94);
  fringe.lineTo(-0.57, 2.73);
  fringe.closePath();
  const bangs = new THREE.Mesh(new THREE.ShapeGeometry(fringe, 24), palette.hair);
  bangs.position.z = 0.585;
  bangs.castShadow = true;
  root.add(bangs);

  tube(root, [[-0.48, 3.20, 0.53], [-0.24, 3.38, 0.55], [0.04, 3.39, 0.55], [0.35, 3.24, 0.48]], 0.018, palette.hairLight, 30);
  tube(root, [[-0.29, 3.10, 0.60], [-0.15, 3.23, 0.615], [-0.03, 3.28, 0.61]], 0.014, palette.hairHighlight, 18);
  tube(root, [[0.30, 3.12, 0.60], [0.42, 3.24, 0.55], [0.48, 3.29, 0.48]], 0.014, palette.hairLight, 18);
  for (const side of [-1, 1]) {
    taperedTube(root, [[side * 0.50, 3.08, 0.30], [side * 0.64, 2.76, 0.40], [side * 0.67, 2.34, 0.44], [side * 0.60, 1.96, 0.44], [side * 0.53, 1.66, 0.38], [side * 0.51, 1.42, 0.32]], 0.105, 0.02, palette.hair, 36, palette.hairLight);
  }

  const tailPaths = [
    [-1, [[0, 0.08, 0], [-0.03, -0.30, 0.01], [-0.10, -0.78, 0.04], [-0.22, -1.32, 0.08], [-0.34, -1.92, 0.12], [-0.38, -2.58, 0.16], [-0.34, -3.20, 0.20], [-0.26, -3.68, 0.24]]],
    [1, [[0, 0.08, 0], [0.03, -0.30, 0.01], [0.10, -0.78, 0.04], [0.22, -1.32, 0.08], [0.34, -1.92, 0.12], [0.38, -2.58, 0.16], [0.34, -3.20, 0.20], [0.26, -3.68, 0.24]]],
  ];
  for (const [direction, path] of tailPaths) {
    const tail = new THREE.Group();
    tail.position.set(direction * 0.72, 3.10, -0.06);
    root.add(tail);
    taperedTube(tail, path, 0.185, 0.02, palette.hair, 48, palette.hairLight);
    tails.push({ group: tail, direction });
  }

  for (const side of [-1, 1]) {
    const tie = new THREE.Group();
    tie.position.set(side * 0.74, 3.13, 0.05);
    tie.rotation.z = side * -0.24;
    root.add(tie);
    block(tie, palette.headset, 0, 0, 0, 0.31, 0.34, 0.32);
    block(tie, palette.mint, 0, 0, 0.164, 0.19, 0.2, 0.03);
    block(tie, palette.dark, 0, 0, 0.182, 0.1, 0.1, 0.02);
    block(root, palette.headset, side * 0.66, 2.63, 0.14, 0.16, 0.30, 0.20, side * 0.06);
    block(root, palette.mint, side * 0.66, 2.63, 0.25, 0.07, 0.20, 0.035, side * 0.06);
  }
  tube(root, [[-0.73, 2.59, 0.20], [-0.63, 2.42, 0.38], [-0.43, 2.34, 0.53]], 0.014, palette.headset, 18);
  orb(root, palette.mint, -0.43, 2.34, 0.53, 0.035, 0.025, 0.02);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.34, 18), palette.skin);
  neck.position.set(0, 1.86, 0.06);
  root.add(neck);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.275, 0.17, 22, 1, true), palette.collar);
  collar.position.set(0, 1.80, 0.05);
  collar.castShadow = true;
  root.add(collar);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.49, 1.13, 20, 1), palette.top);
  torso.position.set(0, 1.18, 0.015);
  torso.castShadow = true;
  root.add(torso);
  orb(root, palette.top, 0, 1.60, 0.01, 0.41, 0.24, 0.35);
  orb(root, palette.top, 0, 1.17, 0.31, 0.23, 0.54, 0.17);

  for (const side of [-1, 1]) {
    orb(root, palette.skin, side * 0.42, 1.58, 0.02, 0.20, 0.19, 0.23, side * -0.2);
    orb(root, palette.skin, side * 0.505, 1.32, 0.03, 0.15, 0.28, 0.17, side * -0.15);
    orb(root, palette.sleeve, side * 0.545, 0.99, 0.05, 0.185, 0.27, 0.20, side * 0.08);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.032, 10, 26), palette.mint);
    cuff.position.set(side * 0.545, 1.205, 0.05);
    cuff.rotation.x = Math.PI / 2;
    cuff.castShadow = true;
    root.add(cuff);
    block(root, palette.mint, side * 0.545, 0.74, 0.15, 0.32, 0.085, 0.17, side * 0.15);
    orb(root, palette.skin, side * 0.545, 0.63, 0.16, 0.13, 0.16, 0.13);
  }

  polygon(root, [[-0.125, 1.70], [0.125, 1.70], [0.088, 1.36], [0, 1.21], [-0.088, 1.36]], palette.sleeveDark, 0.487);
  polygon(root, [[-0.10, 1.685], [0.10, 1.685], [0.064, 1.375], [0, 1.245], [-0.064, 1.375]], palette.mint, 0.503);
  block(root, palette.sleeveDark, 0, 1.73, 0.36, 0.18, 0.13, 0.12);
  block(root, palette.mint, 0, 1.73, 0.425, 0.14, 0.10, 0.035);

  const tattoo = new THREE.Group();
  tattoo.position.set(0.505, 1.40, 0.185);
  root.add(tattoo);
  const zero = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0075, 6, 16), palette.hairShadow);
  zero.scale.y = 1.4;
  tattoo.add(zero);
  block(tattoo, palette.hairShadow, 0.06, 0, 0, 0.012, 0.08, 0.01);

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.64, 0.43, 18, 1), palette.pleat);
  skirt.position.set(0, 0.49, 0.015);
  skirt.castShadow = true;
  skirt.receiveShadow = true;
  root.add(skirt);
  const waistBand = new THREE.Mesh(new THREE.TorusGeometry(0.50, 0.036, 10, 42), palette.mint);
  waistBand.rotation.x = Math.PI / 2;
  waistBand.position.set(0, 0.60, 0.015);
  root.add(waistBand);
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.665, 0.028, 10, 42), palette.mint);
  hem.rotation.x = Math.PI / 2;
  hem.position.set(0, 0.285, 0.015);
  root.add(hem);

  return { root, eyes, tails, sphere };
}

const MODEL_URL = "/hatsune_miku.glb";
const MODEL_HEIGHT = 3.3;
const MODEL_FEET_Y = 0.3;

function poseArmsDown(THREE, model) {
  const bones = [];
  const seen = new Set();
  model.traverse((node) => {
    if (node.isSkinnedMesh && node.skeleton?.bones) {
      for (const bone of node.skeleton.bones) {
        if (bone && !seen.has(bone)) {
          seen.add(bone);
          bones.push(bone);
        }
      }
    }
  });
  if (bones.length === 0) return;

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
      if (along > farthest) {
        farthest = along;
        tip = bone;
      }
    }
    if (!tip) continue;
    const chain = [];
    let cursor = tip;
    while (cursor) {
      chain.push(cursor);
      cursor = positions.has(cursor.parent) ? cursor.parent : null;
    }
    const near = reach * 0.3;
    const min = reach * 0.05;
    let pivot = tip;
    for (let index = chain.length - 1; index >= 0; index--) {
      const along = positions.get(chain[index]).x * side;
      if (along > min && along < near) pivot = chain[index];
    }
    const parentQuat = new THREE.Quaternion();
    if (pivot.parent) pivot.parent.getWorldQuaternion(parentQuat);
    const worldQuat = new THREE.Quaternion();
    pivot.getWorldQuaternion(worldQuat);
    worldQuat.premultiply(new THREE.Quaternion().setFromAxisAngle(zAxis, -side * 1.2));
    pivot.quaternion.copy(parentQuat.invert().multiply(worldQuat));
    pivot.updateMatrixWorld(true);
  }
  model.updateMatrixWorld(true);
}

async function createMikuModel(THREE, centered) {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(MODEL_URL);
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  try {
    poseArmsDown(THREE, model);
  } catch {
    // Keep the model's rest pose if the skeleton cannot be posed safely.
  }
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) throw new Error("The Miku model has no visible geometry.");
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = MODEL_HEIGHT / Math.max(size.y, 0.0001);

  model.traverse((node) => {
    if (node.isMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
      node.frustumCulled = false;
    }
  });

  const pivot = new THREE.Group();
  pivot.add(model);
  pivot.scale.setScalar(scale);
  pivot.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);

  const root = new THREE.Group();
  root.add(pivot);
  root.position.set(centered ? 0 : 0.32, MODEL_FEET_Y, 0);

  let mixer = null;
  if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    const clips = gltf.animations;
    const idle = clips.find((clip) => /idle|stand|breath/i.test(clip.name)) || clips[0];
    mixer.clipAction(idle).play();
  }

  return { root, eyes: [], tails: [], mixer, baseY: MODEL_FEET_Y, bob: 0.018, sway: 0.03 };
}

function disposeScene(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (Array.isArray(object.material)) object.material.forEach((material) => materials.add(material));
    else if (object.material) materials.add(object.material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  const textures = new Set();
  materials.forEach((material) => {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  });
  textures.forEach((texture) => texture.dispose());
}

export default function VexModel({ centered = false, emotion = "idle", reactKey = 0 }) {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const [ready, setReady] = useState(false);
  const emotionRef = useRef({ emotion, reactKey, changedAt: 0 });
  useEffect(() => {
    emotionRef.current = { emotion, reactKey, changedAt: performance.now() };
  }, [emotion, reactKey]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return undefined;

    let alive = true;
    let renderer;
    let scene;
    let camera;
    let character;
    let animationFrame = 0;
    let resizeObserver;
    let startedAt = 0;
    let lastFrame = 0;

    function resize() {
      if (!renderer || !camera || !stage.clientWidth || !stage.clientHeight) return;
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }

    async function initialize() {
      try {
        const THREE = await import("three");
        if (!alive) return;

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
        camera.position.set(0, 2.04, 5.8);
        camera.lookAt(0, 2.02, 0);
        renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;

        let model = null;
        try {
          model = await createMikuModel(THREE, centered);
        } catch {
          model = null;
        }
        if (!alive) {
          disposeScene(model?.root);
          return;
        }

        const usingModel = Boolean(model);
        renderer.toneMappingExposure = usingModel ? 1.02 : 1.15;
        scene.add(new THREE.HemisphereLight(usingModel ? 0xfff3f8 : 0xffe2ee, usingModel ? 0x463449 : 0x3a2640, usingModel ? 1.25 : 2.2));
        const keyLight = new THREE.DirectionalLight(usingModel ? 0xfff6f8 : 0xffe0ea, usingModel ? 2.5 : 3.2);
        keyLight.position.set(-3, 5, 6);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0xc6f7e5, usingModel ? 1.1 : 2.3);
        rimLight.position.set(3, 3, -2);
        scene.add(rimLight);
        if (usingModel) {
          const fillLight = new THREE.DirectionalLight(0xd9ecff, 0.8);
          fillLight.position.set(2, 1.5, 5);
          scene.add(fillLight);
        }

        character = model || createVexCharacter(THREE);
        character.root.position.x = centered ? 0 : 0.32;
        scene.add(character.root);
        resize();
        startedAt = performance.now();
        lastFrame = startedAt;
        setReady(true);

        const draw = () => {
          if (!alive) return;
          const now = performance.now();
          const time = (now - startedAt) / 1000;
          const delta = Math.min((now - lastFrame) / 1000, 0.1);
          lastFrame = now;
          const mood = emotionRef.current.emotion || "idle";
          const since = (now - (emotionRef.current.changedAt || 0)) / 1000;
          const pulse = Math.max(0, 1 - since / 1.6);
          const base = character.baseY || 0;
          let y = base + Math.sin(time * 1.15) * (character.bob ?? 0.025);
          let rotY = Math.sin(time * 0.42) * (character.sway ?? 0.055);
          let rotZ = 0;
          let rotX = 0;
          let scale = 1;
          if (mood === "happy") {
            y += Math.abs(Math.sin(since * 7)) * 0.16 * pulse;
            rotZ = Math.sin(since * 9) * 0.05 * pulse;
          } else if (mood === "hype") {
            y += Math.abs(Math.sin(since * 9)) * 0.26 * Math.max(pulse, 0.25);
            rotY += Math.sin(since * 6) * 0.35 * pulse;
            scale = 1 + 0.03 * pulse;
          } else if (mood === "sad") {
            y -= 0.08 * Math.min(1, since * 2);
            rotX = 0.08 * Math.min(1, since * 2);
            rotZ = Math.sin(time * 0.8) * 0.02;
          } else if (mood === "alert") {
            rotZ = Math.sin(time * 14) * 0.035 * Math.max(pulse, 0.3);
            rotY += 0.18 * Math.max(pulse, 0.3);
            y += 0.03;
          } else if (mood === "listening") {
            rotZ = 0.09;
            y += Math.sin(time * 2.2) * 0.015;
          }
          character.root.position.y = y;
          character.root.rotation.y = rotY;
          character.root.rotation.z = rotZ;
          character.root.rotation.x = rotX;
          character.root.scale.setScalar(scale);
          character.tails.forEach(({ group, direction }) => {
            group.rotation.z = Math.sin(time * 1.35 + direction) * 0.025;
          });
          const blinkPhase = time % 5.6;
          const blink = Math.max(0, 1 - Math.abs(blinkPhase - 0.09) / 0.08);
          character.eyes.forEach((eye) => { eye.scale.y = 1 - blink * 0.9; });
          character.mixer?.update(delta);
          renderer.render(scene, camera);
          animationFrame = window.requestAnimationFrame(draw);
        };
        draw();

        if ("ResizeObserver" in window) {
          resizeObserver = new ResizeObserver(resize);
          resizeObserver.observe(stage);
        } else {
          window.addEventListener("resize", resize);
        }
      } catch {
        if (alive) setReady(false);
      }
    }

    void initialize();
    return () => {
      alive = false;
      window.cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      character?.mixer?.stopAllAction?.();
      disposeScene(scene);
      renderer?.dispose();
    };
  }, [centered]);

  return (
    <div ref={stageRef} data-emotion={emotion} className={`vex-model-stage vex-model-stage--${emotion}${ready ? " vex-model-stage--ready" : ""}`} aria-hidden="true">
      <img className="vex-model-fallback" src="/vex-portrait.svg" alt="" />
      <canvas ref={canvasRef} className="vex-model-canvas" />
    </div>
  );
}
