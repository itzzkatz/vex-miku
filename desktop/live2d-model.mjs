// Finds a local Live2D Miku model and converts it for the MIT PSD2Live runtime (vendored from
// echan). Model files are never committed: they live in a git-ignored folder.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertModel } from './vendor/echan/cubism/convert.mjs';
import { dataDir } from './paths.mjs';

// fileURLToPath, not URL.pathname: on Windows pathname is '/C:/...' and resolves to '\C:\...'.
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const RUNTIME_DIR = path.join(HERE, 'vendor', 'psd2live');

// Folders searched, in order.
export function modelRoots({ env = process.env, root = path.join(HERE, '..'), data = dataDir() } = {}) {
  const roots = [];
  if (env.MIKU_LIVE2D_DIR) roots.push(path.resolve(env.MIKU_LIVE2D_DIR));
  roots.push(path.join(root, 'desktop', 'models', 'miku-live2d'));
  roots.push(path.join(data, 'models', 'miku-live2d'));
  return roots;
}

function findModel3(dir, depth = 0) {
  if (!existsSync(dir) || depth > 3) return null;
  const entries = readdirSync(dir, { withFileTypes: true });
  const hit = entries.find((e) => e.isFile() && e.name.endsWith('.model3.json'));
  if (hit) return path.join(dir, hit.name);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const found = findModel3(path.join(dir, e.name), depth + 1);
    if (found) return found;
  }
  return null;
}

// Candidate model3 files: PRO first, then FREE, then anything else in the folder.
export function findCandidates(roots = modelRoots()) {
  const out = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const ordered = [
      ['pro', path.join(root, 'pro')],
      ['pro', path.join(root, 'miku_pro', 'runtime')],
      ['pro', path.join(root, 'miku_pro')],
      ['free', path.join(root, 'free')],
      ['free', path.join(root, 'miku_free', 'runtime')],
      ['free', path.join(root, 'miku_free')],
      ['other', root],
    ];
    for (const [variant, dir] of ordered) {
      const model3 = findModel3(dir);
      if (model3 && !out.some((c) => c.model3 === model3)) out.push({ variant, model3 });
    }
  }
  return out;
}

function fingerprint(model3) {
  const dir = path.dirname(model3);
  const h = createHash('sha1');
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const s = statSync(p); h.update(`${p}:${s.size}:${s.mtimeMs}`); }
    }
  };
  walk(dir);
  return h.digest('hex').slice(0, 16);
}

// Converts the first model that loads. Returns { ok, variant, model3, rigPath, cacheDir, tried }.
export function prepareLive2D({ roots = modelRoots(), cacheRoot = path.join(dataDir(), 'live2d-cache'), log = console.log, skip = [] } = {}) {
  const tried = [];
  for (const cand of findCandidates(roots)) {
    if (skip.includes(cand.model3)) { tried.push({ ...cand, error: 'skipped after it failed to render' }); continue; }
    try {
      const cacheDir = path.join(cacheRoot, `${cand.variant}-${fingerprint(cand.model3)}`);
      const rigPath = path.join(cacheDir, 'rig.p2lrt');
      let model3 = {};
      try { model3 = JSON.parse(readFileSync(cand.model3, 'utf8')); } catch { /* ignore */ }
      if (!existsSync(rigPath)) {
        const converted = convertModel(path.dirname(cand.model3), path.basename(cand.model3));
        mkdirSync(cacheDir, { recursive: true });
        writeFileSync(rigPath, converted.bytes);
        writeFileSync(path.join(cacheDir, 'report.json'), JSON.stringify(converted.report, null, 2));
      }
      const groups = Array.isArray(model3.Groups) ? model3.Groups : [];
      const lipSync = groups.find((g) => g?.Name === 'LipSync')?.Ids ?? [];
      const eyeBlink = groups.find((g) => g?.Name === 'EyeBlink')?.Ids ?? [];
      const motions = model3.FileReferences?.Motions ?? {};
      return { ok: true, variant: cand.variant, model3: cand.model3, rigPath, cacheDir, lipSync, eyeBlink, motionGroups: Object.keys(motions), tried };
    } catch (error) {
      tried.push({ ...cand, error: String(error?.message ?? error).split('\n')[0] });
      log(`Live2D model ${cand.model3} could not be prepared: ${String(error?.message ?? error).split('\n')[0]}`);
    }
  }
  return { ok: false, tried };
}
