// Desktop dialogue box drawn by the OpenUI Renderer with the same companion library as the web
// app (VexReply, VexCall, EnemySpot, EnemySpots). Bundled by scripts/build-desktop.mjs into
// desktop/renderer/openui-bundle.js.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Renderer } from '@openuidev/react-lang';
import { companionLibrary } from '../../src/lib/companion-library.jsx';

let root = null;
let mounted = null;

export function renderReply(container, reply) {
  // Each reaction builds a new container, so mount a new root when it changes.
  if (!root || mounted !== container) {
    root?.unmount();
    root = createRoot(container);
    mounted = container;
  }
  root.render(
    React.createElement('div', { className: 'vw-openui', 'data-openui': 'desktop' },
      React.createElement(Renderer, { library: companionLibrary, response: reply })),
  );
}

window.mikuOpenUi = { renderReply };
