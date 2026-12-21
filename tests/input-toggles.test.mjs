import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SPEAK_ALOUD_KEY, filterEnabledEvents, inputEnabled, normalizeSpeakAloud, scanInputs,
} from "../src/lib/voice-categories.js";
import { createBannerTracker } from "../src/lib/perception/events.js";
import { normalizeDismiss, normalizeReaction } from "../desktop/reactions.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("panel Speak lines aloud remembers the last choice and defaults to off", () => {
  assert.equal(SPEAK_ALOUD_KEY, "miku-help-speak-aloud");
  assert.equal(normalizeSpeakAloud("true"), true);
  assert.equal(normalizeSpeakAloud(true), true);
  assert.equal(normalizeSpeakAloud("false"), false);
  assert.equal(normalizeSpeakAloud(null), false);
  assert.equal(normalizeSpeakAloud("yes"), false);
  const src = read("src/app/vex-web.jsx");
  assert.match(src, /normalizeSpeakAloud\(window\.localStorage\.getItem\(SPEAK_ALOUD_KEY\)\)/);
  assert.match(src, /window\.localStorage\.setItem\(SPEAK_ALOUD_KEY, speak \? "true" : "false"\)/);
  // saved only after the stored choice was loaded, so the default never overwrites it
  assert.match(src, /if \(!speakLoaded\) return;\s*try \{ window\.localStorage\.setItem\(SPEAK_ALOUD_KEY/);
});

test("desktop tray Speak lines aloud stays saved in state.json", () => {
  const main = read("desktop/main.mjs");
  assert.match(main, /label: 'Speak lines aloud', type: 'checkbox', checked: store\.speak, click: \(\) => \{ store\.speak = !store\.speak; sendSettings\(\); persist\(\);/);
  assert.match(main, /\.\.\.loadState\(\)/);
});

test("an input that is off is disabled for events, bubbles and speech; other sources are unaffected", () => {
  const cats = { killfeed: false, minimap: true, banner: false };
  assert.equal(inputEnabled("killfeed", cats), false);
  assert.equal(inputEnabled("banner", cats), false);
  assert.equal(inputEnabled("minimap", cats), true);
  for (const s of ["voice", "chat", "manual"]) assert.equal(inputEnabled(s, cats), true);
  assert.deepEqual(scanInputs(cats), { killfeed: false, minimap: true, banner: false });
  assert.deepEqual(scanInputs(undefined), { killfeed: true, minimap: true, banner: true });
  const events = [{ source: "killfeed" }, { source: "minimap" }, { source: "banner" }, { source: "voice" }];
  assert.deepEqual(filterEnabledEvents(events, cats).map((e) => e.source), ["minimap", "voice"]);
});

test("watcher: an input that is off is not scanned for reactions, match-lock evidence stays", () => {
  const w = read("src/lib/use-screen-watcher.js");
  // kill feed off: no kill-feed OCR, no kill-feed events; rows still counted (colour only) for the lock
  assert.match(w, /if \(playerName && scan\.killfeed\) \{/);
  assert.match(w, /const fresh = scan\.killfeed \? gate\.current\.events\.feed\(classified, now\) : \[\];/);
  assert.match(w, /const rows = findFeedRows\(feed\);/);
  // minimap off: no enemy-marker scan, no spot events
  assert.match(w, /const spots = scan\.minimap \? findMinimapEnemies\(minimap\) : \[\];/);
  assert.match(w, /for \(const spot of scan\.minimap \? createSpotTracker_update\(spots, now\) : \[\]\)/);
  // banners off: banner read only feeds the match lock, never the banner tracker or an event
  assert.match(w, /const scene = scan\.banner \? gate\.current\.banners\.update\(rawScene, now\) : null;/);
  assert.match(w, /matchEvidence\(\{ minimapHud, feedRows: rows\.length, spots: spots\.length, bannerScene/);
  assert.match(w, /const minimapHud = minimapHudPresent\(frame\);/);
});

test("panel: events from an input that is off are not queued, logged, shown or sent to desktop Miku", () => {
  const src = read("src/app/vex-web.jsx");
  assert.match(src, /filterEnabledEvents\(\[\.\.\.rest, \.\.\.merged\], voiceCatsRef\.current\)/);
  assert.match(src, /const show = useCallback\(\(event\) => \{\s*if \(!inputEnabled\(event\.source, voiceCatsRef\.current\)\) return;/);
  assert.match(src, /if \(!inputEnabled\(line\.source, voiceCatsRef\.current\)\) return; \/\/ input switched off/);
  assert.match(src, /getInputs: \(\) => scanInputs\(voiceCatsRef\.current\)/);
  // switching off clears that input's bubble, queue and log, and dismisses the desktop bubble
  assert.match(src, /queue\.current = queue\.current\.filter\(\(e\) => e\.source !== source\)/);
  assert.match(src, /prev\.filter\(\(item\) => item\.source !== source\)/);
  assert.match(src, /dismissDesktop\(source\)/);
  assert.match(src, /JSON\.stringify\(\{ dismiss: true, source \}\)/);
  assert.match(src, /Choose which inputs Miku uses\. When one is off, she stops scanning for it/);
  assert.doesNotMatch(src, /Off only silences her voice/);
});

test("one spoken line per action: local line is text only while the AI line is awaited", () => {
  const src = read("src/app/vex-web.jsx");
  const show = src.slice(src.indexOf("const show = useCallback"), src.indexOf("const drain = useCallback"));
  // one place speaks and one place sends to desktop Miku, both inside present(), called once per interaction
  assert.equal((show.match(/say\(/g) || []).length, 1);
  assert.equal((show.match(/toDesktop\(/g) || []).length, 1);
  assert.match(show, /if \(finished\) return; \/\/ one result per interaction/);
  // while the AI line is awaited nothing is sent to desktop Miku; the chosen line follows once
  assert.doesNotMatch(show, /toDesktop\(\{ \.\.\.entry, textOnly: true \}\)/);
});

test("a banner that stays on screen is not reported again after the cooldown", () => {
  const t = createBannerTracker();
  assert.equal(t.update("spike-planted", 0), null);
  assert.equal(t.update("spike-planted", 500), "spike-planted");
  for (let now = 1000; now <= 60_000; now += 500) assert.equal(t.update("spike-planted", now), null);
  // it disappears, then shows again later: that is new info
  assert.equal(t.update("none", 60_500), null);
  assert.equal(t.update("spike-planted", 61_000), null);
  assert.equal(t.update("spike-planted", 61_500), "spike-planted");
});

test("desktop: dismiss messages and inputOff flag are validated", () => {
  assert.deepEqual(normalizeDismiss({ dismiss: true, source: "minimap" }), { dismiss: true, source: "minimap" });
  assert.equal(normalizeDismiss({ dismiss: true, source: "chat" }), null);
  assert.equal(normalizeDismiss({ dismiss: true }), null);
  assert.equal(normalizeDismiss({ text: "hi", source: "minimap" }), null);
  assert.equal(normalizeReaction({ text: "hi", source: "banner", inputOff: true }).inputOff, true);
  assert.equal(normalizeReaction({ text: "hi", source: "chat", inputOff: true }).inputOff, undefined);
  assert.equal(normalizeReaction({ text: "hi", source: "banner" }).inputOff, undefined);
  const main = read("desktop/main.mjs");
  assert.match(main, /if \(reaction\?\.inputOff\) return \{ ok: true, skipped: 'input off' \};/);
  const r = read("desktop/renderer/miku-desktop.js");
  assert.match(r, /if \(reaction\?\.dismiss\) \{/);
  assert.match(r, /if \(bubbleSource === reaction\.source\)/);
});
