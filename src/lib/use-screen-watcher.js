"use client";

import { useEffect, useRef, useState } from "react";
import {
  REGIONS, binarizeForOcr, cleanOcrName, classifyBannerText, cropRegion, feedNameBoxes,
  findFeedRows, findMinimapEnemies, namesMatch, frameDifference, removeOutlinePieces, trimNameGlyphs,
} from "./perception/hud.js";
import { classifyFeedRows, createBannerTracker, createEventGate, createSpotTracker } from "./perception/events.js";
import { loadOcr, ocrImage } from "./perception/ocr-browser.js";
import { MAP_TEXT_REGIONS, createMapMemory, findMapNameInText, labelSpot } from "./perception/callouts.js";
import { createMatchTracker, matchEvidence, minimapHudPresent } from "./perception/match-state.js";

const MAP_READ_INTERVAL_MS = 3000;

const TICK_MS = 400;
const BANNER_MIN_INTERVAL_MS = 1100;

function grabFrame(video, canvas) {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

// Reads a still image (debug / sample frame) into an ImageData-like object.
export async function frameFromImageUrl(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function downscale(img, factor) {
  const w = Math.max(1, Math.floor(img.width / factor));
  const h = Math.max(1, Math.floor(img.height / factor));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((y * factor) * img.width + x * factor) * 4;
    out.set(img.data.subarray(s, s + 4), (y * w + x) * 4);
  }
  return out;
}

// Runs the local perception pipeline on one frame. Returns raw detections (before dedupe).
export async function analyzeFrame(frame, { readFeed = true, readBanner = true, ocr = true } = {}) {
  const result = { feedRows: [], spots: [], bannerText: "", scene: "none", timings: {} };
  const t0 = performance.now();
  const minimap = cropRegion(frame, REGIONS.minimap);
  result.spots = findMinimapEnemies(minimap);
  const feed = cropRegion(frame, REGIONS.feed);
  const rows = readFeed ? findFeedRows(feed) : [];
  result.timings.detect = performance.now() - t0;
  if (ocr) {
    for (const row of rows.slice(0, 6)) {
      const boxes = feedNameBoxes(row, undefined, feed);
      const names = {};
      for (const side of ["killer", "victim"]) {
        const bin = trimNameGlyphs(removeOutlinePieces(binarizeForOcr(feed, boxes[side], { scale: 4 })), side);
        const { text, confidence } = await ocrImage(bin);
        names[side] = confidence >= 35 ? cleanOcrName(text) : cleanOcrName(text);
      }
      result.feedRows.push({ ...names, killerSide: row.killerSide, victimSide: row.victimSide, box: row });
    }
    if (readBanner) {
      const banner = cropRegion(frame, REGIONS.banner);
      const bin = binarizeForOcr(banner, { x0: 0, y0: 0, x1: banner.width - 1, y1: banner.height - 1 }, { scale: 2 });
      const { text } = await ocrImage(bin, { block: true });
      result.bannerText = text;
      result.scene = classifyBannerText(text);
    }
  } else {
    result.feedRows = rows.map((row) => ({ killer: "", victim: "", killerSide: row.killerSide, victimSide: row.victimSide, box: row }));
  }
  result.timings.total = performance.now() - t0;
  return result;
}

// Reads the map name from the screen with OCR. Tries the top-center band first (scoreboard and
// buy phase headers), then the whole frame (loading and agent select screens).
async function readMapName(frame) {
  for (const [index, region] of MAP_TEXT_REGIONS.entries()) {
    const crop = cropRegion(frame, region);
    const bin = binarizeForOcr(crop, { x0: 0, y0: 0, x1: crop.width - 1, y1: crop.height - 1 }, { scale: index === 0 ? 2 : 1 });
    const text = await ocrImage(bin, { block: true }).then((r) => r.text).catch(() => "");
    if (text && findMapNameInText(text)) return text;
  }
  return "";
}

// getInputs: () => ({ killfeed, minimap, banner }) which inputs are switched on. An input that is
// off is not scanned for reactions. The match lock still gets its evidence: kill-feed rows and
// minimap markers are found by colour only (no OCR), and the banner is still read (OCR) only to
// notice match won / lost and in-match banners. None of that produces an event.
export function useScreenWatcher({ onEvents, getPlayerName, onStats, getMapSettings, onMapDetected, onMatchState, getInputs }) {
  const [state, setState] = useState("off");
  const [error, setError] = useState("");
  const [ocrState, setOcrState] = useState("idle");
  const session = useRef(null);
  const cb = useRef(onEvents);
  const nameRef = useRef(getPlayerName);
  const statsRef = useRef(onStats);
  const mapRef = useRef(getMapSettings);
  const detectedRef = useRef(onMapDetected);
  const matchRef = useRef(onMatchState);
  const inputsRef = useRef(getInputs);
  useEffect(() => { cb.current = onEvents; nameRef.current = getPlayerName; statsRef.current = onStats; mapRef.current = getMapSettings; detectedRef.current = onMapDetected; matchRef.current = onMatchState; inputsRef.current = getInputs; });
  // Whether the player is in a match (locks the desktop Miku). Live capture only.
  const matchTracker = useRef(null);
  if (!matchTracker.current) matchTracker.current = createMatchTracker();
  const [inMatch, setInMatch] = useState(false);
  function reportMatch(next, watching) {
    setInMatch(next);
    matchRef.current?.({ inMatch: next, watching, reason: matchTracker.current.reason });
  }
  // Map remembered for the match, from OCR. A manual pick in the UI takes priority.
  const mapMemory = useRef(null);
  if (!mapMemory.current) mapMemory.current = createMapMemory();

  const gate = useRef(null);
  if (!gate.current) gate.current = { events: createEventGate(), spots: createSpotTracker(), banners: createBannerTracker() };

  function emit(events) {
    if (events.length) cb.current?.(events);
  }

  // Shared by live capture and debug sample frames.
  async function processFrame(frame, now, memo) {
    const out = [];
    const inputs = inputsRef.current?.() || {};
    const scan = { killfeed: inputs.killfeed !== false, minimap: inputs.minimap !== false, banner: inputs.banner !== false };
    const feed = cropRegion(frame, REGIONS.feed);
    const banner = cropRegion(frame, REGIONS.banner);
    // Colour-only row detection (no OCR): also match-lock evidence when the kill feed is off.
    const rows = findFeedRows(feed);
    const minimap = cropRegion(frame, REGIONS.minimap);
    // Minimap off: no enemy-marker scan.
    const spots = scan.minimap ? findMinimapEnemies(minimap) : [];
    const settings = mapRef.current?.() || {};
    mapMemory.current.setManual(settings.manualMap || null);
    // Map name OCR, every few seconds, only while no manual map is picked.
    // Until a map is known, read on every frame so two agreeing reads come quickly.
    const mapInterval = mapMemory.current.current().map ? MAP_READ_INTERVAL_MS : 0;
    if (!settings.manualMap && now - (memo.lastMapRead ?? -1e9) >= mapInterval && (mapInterval > 0 || now !== memo.lastMapRead)) {
      memo.lastMapRead = now;
      const text = await readMapName(frame);
      memo.mapText = text;
      if (text && mapMemory.current.observe(text)) {
        const cur = mapMemory.current.current();
        if (cur.how === "detected") detectedRef.current?.(cur.map);
      }
    }
    const known = mapMemory.current.current();
    const context = { map: known.map, fixedOrientation: settings.fixedOrientation !== false };
    // The minimap is assumed to fill the top-left crop (see README). Bounds detection from the
    // translucent minimap was not reliable on real frames, so no bounds correction is applied.
    const bounds = null;
    for (const spot of scan.minimap ? createSpotTracker_update(spots, now) : []) {
      const label = labelSpot(spot, context, minimap, bounds);
      out.push({
        key: "spot", source: "minimap", where: label.where, nx: spot.nx, ny: spot.ny,
        grid: label.grid, callout: label.callout, precise: label.precise, map: known.map,
      });
    }
    // Kill feed: only the player's own name matters. Both name boxes of a row are read only to
    // check whether the player's name is on the killer side (their kill) or the victim side
    // (their death). Without a player name the kill feed is not read at all.
    const playerName = (nameRef.current?.() || "").trim();
    const readRows = [];
    if (playerName && scan.killfeed) {
      for (const row of rows.slice(0, 6)) {
        const boxes = feedNameBoxes(row, undefined, feed);
        const names = {};
        for (const side of ["killer", "victim"]) {
          names[side] = await ocrImage(trimNameGlyphs(removeOutlinePieces(binarizeForOcr(feed, boxes[side], { scale: 4 })), side)).then((r) => cleanOcrName(r.text)).catch(() => "");
        }
        readRows.push({ ...names, killerSide: row.killerSide, victimSide: row.victimSide });
      }
    }
    const classified = scan.killfeed ? classifyFeedRows(readRows, playerName) : [];
    const fresh = scan.killfeed ? gate.current.events.feed(classified, now) : [];
    for (const event of fresh) {
      out.push({ key: event.kind, source: "killfeed", streak: event.streak });
    }
    // Debug stats: only whether each side matched the player, never other players' names.
    const feedStats = readRows.map((row) => ({
      playerIsKiller: Boolean(row.killer && namesMatch(row.killer, playerName)),
      playerIsVictim: Boolean(row.victim && namesMatch(row.victim, playerName)),
    }));
    // Banner off: still read for the match lock only (matchEvidence), never turned into an event.
    let bannerScene = "none";
    const small = downscale(banner, 4);
    const changed = frameDifference(small, memo.banner) > 0.012;
    memo.banner = small;
    if (changed || memo.bannerPending || now - memo.lastBannerRead > 2500) {
      memo.lastBannerRead = now;
      const bin = binarizeForOcr(banner, { x0: 0, y0: 0, x1: banner.width - 1, y1: banner.height - 1 }, { scale: 2 });
      const text = await ocrImage(bin, { block: true }).then((r) => r.text).catch(() => "");
      const rawScene = classifyBannerText(text);
      memo.bannerPending = rawScene !== "none";
      bannerScene = rawScene;
      const scene = scan.banner ? gate.current.banners.update(rawScene, now) : null;
      if (!scan.banner) memo.bannerPending = false;
      if (scene) {
        memo.bannerPending = false;
        out.push({ key: scene, source: "banner" });
      }
      memo.bannerText = text;
    }
    const minimapHud = minimapHudPresent(frame);
    const evidence = matchEvidence({ minimapHud, feedRows: rows.length, spots: spots.length, bannerScene: bannerScene !== "none" ? bannerScene : classifyBannerText(memo.bannerText || "") });
    memo.match = { minimapHud, ...evidence };
    statsRef.current?.({ scanning: scan, rows: feedStats, feedNeedsName: !playerName && scan.killfeed, spots, bannerText: memo.bannerText || "", at: now, minimapSize: [minimap.width, minimap.height], map: mapMemory.current.current(), mapText: memo.mapText || "", match: memo.match });
    return out;
  }

  function createSpotTracker_update(spots, now) {
    return gate.current.spots.update(spots, now);
  }

  function release(current) {
    current.stopped = true;
    window.clearTimeout(current.timer);
    current.stream?.getTracks().forEach((track) => track.stop());
    if (current.video) {
      current.video.pause();
      current.video.srcObject = null;
    }
  }

  function stop() {
    const current = session.current;
    session.current = null;
    if (current) release(current);
    setState("off");
    matchTracker.current.update({ watching: false }, Date.now());
    reportMatch(false, false);
  }

  useEffect(() => () => {
    const current = session.current;
    session.current = null;
    if (current) release(current);
  }, []);

  async function prepareOcr() {
    setOcrState("loading");
    try {
      await loadOcr();
      setOcrState("ready");
      return true;
    } catch {
      setOcrState("failed");
      return false;
    }
  }

  async function start() {
    if (session.current) return;
    setError("");
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("Screen sharing needs desktop Chrome or Edge.");
      return;
    }
    const current = { timer: 0, stopped: false };
    session.current = current;
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 10, max: 15 } }, audio: false, selfBrowserSurface: "exclude" });
      if (session.current !== current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      current.stream = stream;
      const track = stream.getVideoTracks()[0];
      track?.addEventListener("ended", () => { if (session.current === current) stop(); }, { once: true });
      const video = document.createElement("video");
      current.video = video;
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      await prepareOcr();
      if (session.current !== current) return;
      gate.current = { events: createEventGate(), spots: createSpotTracker(), banners: createBannerTracker() };
      setState("watching");
      const canvas = document.createElement("canvas");
      const memo = { banner: null, lastBannerRead: 0, lastMapRead: -1e9 };
      matchTracker.current.reset();
      const loop = async () => {
        if (session.current !== current) return;
        const started = performance.now();
        try {
          const frame = track?.muted ? null : grabFrame(video, canvas);
          if (frame) emit(await processFrame(frame, Date.now(), memo));
          if (session.current !== current) return;
          // A paused (muted) capture counts as no HUD evidence.
          const evidence = frame && memo.match ? memo.match : { hud: false, matchOver: false };
          reportMatch(matchTracker.current.update({ ...evidence, watching: true }, Date.now()), true);
        } catch (cause) {
          console.warn("Vex perception tick failed", cause);
        }
        if (session.current !== current) return;
        current.timer = window.setTimeout(loop, Math.max(60, TICK_MS - (performance.now() - started)));
      };
      void loop();
    } catch (cause) {
      if (session.current !== current) return;
      stop();
      if (cause.name !== "NotAllowedError") setError(cause.message || "Screen sharing couldn't start.");
    }
  }

  // Debug: analyze a sequence of sample frames as if they were captured.
  async function analyzeSamples(frames, { reset = true } = {}) {
    await prepareOcr();
    if (reset) gate.current = { events: createEventGate(), spots: createSpotTracker(), banners: createBannerTracker() };
    const memo = { banner: null, lastBannerRead: -1e9, lastMapRead: -1e9 };
    const all = [];
    let now = Date.now();
    for (const frame of frames) {
      const events = await processFrame(frame, now, memo);
      all.push(events);
      emit(events);
      now += 500;
    }
    return all;
  }

  return { state, error, ocrState, inMatch, start, stop, analyzeSamples, resetDetectedMap: () => mapMemory.current.resetDetected() };
}
