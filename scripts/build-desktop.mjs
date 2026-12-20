// Bundles the OpenUI dialogue renderer (React + OpenUI Renderer + companion library) for the
// desktop Miku window, which loads plain files and cannot resolve bare imports.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function buildDesktopBundle() {
  await build({
    entryPoints: [path.join(ROOT, 'desktop/renderer/openui-entry.jsx')],
    outfile: path.join(ROOT, 'desktop/renderer/openui-bundle.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome130',
    jsx: 'automatic',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'inline',
    logLevel: 'warning',
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildDesktopBundle();
  console.log('desktop/renderer/openui-bundle.js built');
}
