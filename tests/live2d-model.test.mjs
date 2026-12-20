// Live2D model discovery and fallback: PRO first, then FREE, then no Live2D (3D Miku).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findCandidates, prepareLive2D, modelRoots } from '../desktop/live2d-model.mjs';

function fakeModel(dir, name) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name + '.model3.json'), JSON.stringify({ Version: 3, FileReferences: { Moc: name + '.moc3' } }));
  writeFileSync(path.join(dir, name + '.moc3'), 'not a real moc');
}

test('model roots include the env folder, the git-ignored models folder and the data folder', () => {
  const roots = modelRoots({ env: { MIKU_LIVE2D_DIR: '/tmp/somewhere' } });
  assert.equal(roots[0], '/tmp/somewhere');
  assert.ok(roots.some((r) => r.endsWith(path.join('desktop', 'models', 'miku-live2d'))));
  assert.ok(roots.some((r) => r.endsWith(path.join('models', 'miku-live2d')) && !r.includes(path.join('desktop', 'models')) + path.sep));
});

test('candidates list PRO before FREE, in downloaded-zip and copied layouts', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2d-'));
  fakeModel(path.join(root, 'miku_free', 'runtime'), 'miku');
  fakeModel(path.join(root, 'pro'), 'miku_sample_t04');
  const c = findCandidates([root]);
  assert.deepEqual(c.map((x) => x.variant), ['pro', 'free']);
  rmSync(root, { recursive: true, force: true });
});

test('no model anywhere means no Live2D, so the 3D Miku is used', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2d-'));
  const cacheRoot = mkdtempSync(path.join(tmpdir(), 'l2d-cache-'));
  const r = prepareLive2D({ roots: [path.join(root, 'missing')], cacheRoot, log() {} });
  assert.equal(r.ok, false);
  assert.deepEqual(r.tried, []);
  rmSync(root, { recursive: true, force: true });
  rmSync(cacheRoot, { recursive: true, force: true });
});

test('a broken PRO model falls back to FREE; broken both falls back to none; skip moves on', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2d-'));
  const cacheRoot = mkdtempSync(path.join(tmpdir(), 'l2d-cache-'));
  fakeModel(path.join(root, 'pro'), 'pro');
  fakeModel(path.join(root, 'free'), 'free');
  const r = prepareLive2D({ roots: [root], cacheRoot, log() {} });
  assert.equal(r.ok, false);
  assert.deepEqual(r.tried.map((x) => x.variant), ['pro', 'free']);
  rmSync(root, { recursive: true, force: true });
  rmSync(cacheRoot, { recursive: true, force: true });
});

const local = path.resolve('desktop/models/miku-live2d');
test('local PRO model converts and is preferred; skip PRO uses FREE; skip both gives none', { skip: !existsSync(path.join(local, 'pro')) || !existsSync(path.join(local, 'free')) }, () => {
  const cacheRoot = mkdtempSync(path.join(tmpdir(), 'l2d-cache-'));
  const pro = prepareLive2D({ roots: [local], cacheRoot, log() {} });
  assert.equal(pro.ok, true);
  assert.equal(pro.variant, 'pro');
  assert.ok(pro.lipSync.includes('ParamMouthOpenY'));
  assert.ok(existsSync(pro.rigPath));
  const free = prepareLive2D({ roots: [local], cacheRoot, log() {}, skip: [pro.model3] });
  assert.equal(free.ok, true);
  assert.equal(free.variant, 'free');
  assert.ok(free.lipSync.some((id) => id.toUpperCase() === 'PARAM_MOUTH_OPEN_Y'));
  const none = prepareLive2D({ roots: [local], cacheRoot, log() {}, skip: [pro.model3, free.model3] });
  assert.equal(none.ok, false);
  // FREE alone
  const onlyFree = mkdtempSync(path.join(tmpdir(), 'l2d-'));
  cpSync(path.join(local, 'free'), path.join(onlyFree, 'free'), { recursive: true });
  const f2 = prepareLive2D({ roots: [onlyFree], cacheRoot, log() {} });
  assert.equal(f2.variant, 'free');
  for (const d of [cacheRoot, onlyFree]) rmSync(d, { recursive: true, force: true });
});

test('the Live2D model folder and converted rigs are not tracked by git rules', async () => {
  const { readFileSync } = await import('node:fs');
  const ignore = readFileSync('.gitignore', 'utf8');
  assert.match(ignore, /^desktop\/models\/$/m);
});
