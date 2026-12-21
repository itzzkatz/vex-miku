"use client";

import { createPortal } from "react-dom";
import { Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useRef, useState } from "react";
import { streamCoach } from "../lib/coach-client.js";
import { multikillLabel } from "../lib/perception/events.js";
import { EMOTES, TONES, aiPromptFor, labelFor, localLine } from "../lib/reactions.js";
import { isRenderableReply, localOpenUiReply, normalizeReply, spokenTextFromReply } from "../lib/openui-reply.js";
import { vexReply } from "../lib/vex-reply.js";
import { companionLibrary } from "../lib/companion-library.jsx";
import { frameFromImageUrl, useScreenWatcher } from "../lib/use-screen-watcher.js";
import { useMic } from "../lib/use-mic.js";
import { speakLine, speechActive, stopSpeaking } from "../lib/speech-player.js";
import { SINGING_TEXT, SONG_TITLE, createSinger, createSongAudio } from "../lib/singing.js";
import VexModel from "./vex-model.jsx";
import { MAP_NAMES } from "../lib/perception/callouts.js";
import { createAlternator, resolveInteraction } from "../lib/one-voice-line.js";
import { FISH_BUILTIN_KEY, SPEAK_ALOUD_KEY, VOICE_CATEGORIES, VOICE_LINES_KEY, filterEnabledEvents, inputEnabled, normalizeFishBuiltin, normalizeSpeakAloud, normalizeVoiceCategories, scanInputs, voiceAllowedForSource } from "../lib/voice-categories.js";

const PRIORITY = {
  ace: 9, multikill: 8, clutch: 8, "match-won": 8, "match-lost": 8, kill: 7, death: 7,
  "round-won": 6, "round-lost": 6, "spike-defused": 6, "spike-planted": 6, spot: 5,
  "voice-shout": 4, "voice-frustrated": 4, "voice-celebrate": 4, "ally-kill": 3, "enemy-kill": 3, "other-kill": 2,
};
const priority = (e) => (e.streak >= 2 && (e.key === "kill" || e.key === "ally-kill") ? 8 : PRIORITY[e.key] ?? (e.source === "voice" ? 4 : 5));
const HOLD_MS = 6500;

const SOURCE_LABEL = { killfeed: "Kill feed", minimap: "Minimap", banner: "HUD banner", voice: "Your mic", manual: "You", chat: "Chat" };

function timeLabel(at) {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function VexWeb() {
  const [tone, setTone] = useState("sweet");
  const [playerName, setPlayerName] = useState("");
  // "Speak lines aloud" is remembered across restarts (keeps the last choice, default off).
  const [speak, setSpeak] = useState(false);
  const [speakLoaded, setSpeakLoaded] = useState(false);
  useEffect(() => {
    try { setSpeak(normalizeSpeakAloud(window.localStorage.getItem(SPEAK_ALOUD_KEY))); } catch { /* ignore */ }
    setSpeakLoaded(true);
  }, []);
  useEffect(() => {
    if (!speakLoaded) return;
    try { window.localStorage.setItem(SPEAK_ALOUD_KEY, speak ? "true" : "false"); } catch { /* ignore */ }
  }, [speak, speakLoaded]);
  const [useAi, setUseAi] = useState(true);
  // "Fish Audio for built-in lines": remembered across restarts, default on.
  const [fishBuiltin, setFishBuiltin] = useState(true);
  const [fishBuiltinLoaded, setFishBuiltinLoaded] = useState(false);
  const fishBuiltinRef = useRef(true);
  fishBuiltinRef.current = fishBuiltin;
  useEffect(() => {
    try { setFishBuiltin(normalizeFishBuiltin(window.localStorage.getItem(FISH_BUILTIN_KEY))); } catch { /* ignore */ }
    setFishBuiltinLoaded(true);
  }, []);
  useEffect(() => {
    if (!fishBuiltinLoaded) return;
    try { window.localStorage.setItem(FISH_BUILTIN_KEY, fishBuiltin ? "true" : "false"); } catch { /* ignore */ }
  }, [fishBuiltin, fishBuiltinLoaded]);
  // A built-in (local) line may be voiced only while "Fish Audio for built-in lines" is on.
  const builtinVoiceOff = (builtin) => Boolean(builtin) && !fishBuiltinRef.current;
  const [current, setCurrent] = useState({ key: "idle", reply: vexReply("Hey bestie! Share your Valorant screen and I'll watch the kill feed, minimap and banners with you."), label: "Miku", source: "manual", emote: "idle", id: 0 });
  const [emotion, setEmotion] = useState("idle");
  const [reactKey, setReactKey] = useState(0);
  const [log, setLog] = useState([]);
  const [pip, setPip] = useState(null);
  const [pipSupported, setPipSupported] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [debug, setDebug] = useState(false);
  const [stats, setStats] = useState(null);
  const [desktop, setDesktop] = useState("checking"); // checking | connected | off
  const [desktopOn, setDesktopOn] = useState(true);
  const [typed, setTyped] = useState("");
  const [aiState, setAiState] = useState("");
  const [manualMap, setManualMap] = useState("");
  const [detectedMap, setDetectedMap] = useState("");
  const [fixedMinimap, setFixedMinimap] = useState(true);
  const mapSettings = useRef({ manualMap: "", fixedOrientation: true });
  useEffect(() => { mapSettings.current = { manualMap, fixedOrientation: fixedMinimap }; }, [manualMap, fixedMinimap]);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("miku-help-map") || "{}");
      if (MAP_NAMES.includes(saved.manualMap)) setManualMap(saved.manualMap);
      if (saved.fixedMinimap === false) setFixedMinimap(false);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { window.localStorage.setItem("miku-help-map", JSON.stringify({ manualMap, fixedMinimap })); } catch { /* ignore */ }
  }, [manualMap, fixedMinimap]);
  // Inputs per source (Kill feed / Minimap / HUD banners). Off = not scanned, not shown, not spoken.
  const [voiceCats, setVoiceCats] = useState(() => normalizeVoiceCategories(null));
  const [voiceCatsLoaded, setVoiceCatsLoaded] = useState(false);
  const voiceCatsRef = useRef(voiceCats);
  voiceCatsRef.current = voiceCats;
  useEffect(() => {
    try { setVoiceCats(normalizeVoiceCategories(window.localStorage.getItem(VOICE_LINES_KEY))); } catch { /* ignore */ }
    setVoiceCatsLoaded(true);
  }, []);
  useEffect(() => {
    if (!voiceCatsLoaded) return;
    try { window.localStorage.setItem(VOICE_LINES_KEY, JSON.stringify(voiceCats)); } catch { /* ignore */ }
  }, [voiceCats, voiceCatsLoaded]);
  const inputsLoaded = voiceCatsLoaded;
  const queue = useRef([]);
  const showingUntil = useRef(0);
  const currentPriority = useRef(0);
  const toneRef = useRef(tone);
  const speakRef = useRef(speak);
  const aiRef = useRef(useAi);
  const nameRef = useRef(playerName);
  const pipRef = useRef(null);
  const idRef = useRef(0);
  const idleTimer = useRef(0);
  const desktopRef = useRef({ connected: false, on: true });
  const shownId = useRef(0);
  useEffect(() => { desktopRef.current.on = desktopOn; }, [desktopOn]);

  // Desktop Miku: poll the local bridge for the Electron desktop app.
  useEffect(() => {
    let alive = true;
    const check = async () => {
      let connected = false;
      try {
        const res = await fetch("/api/desktop", { cache: "no-store" });
        connected = res.ok && Boolean((await res.json()).connected);
      } catch { connected = false; }
      if (!alive) return;
      desktopRef.current.connected = connected;
      setDesktop(connected ? "connected" : "off");
    };
    void check();
    const timer = window.setInterval(check, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  // Match lock: tell desktop Miku every 2 s whether the player is in a match, so she becomes
  // click-through and cannot be moved or resized while playing. Sent even when reactions are paused.
  const matchStateRef = useRef({ inMatch: false, watching: false });
  useEffect(() => {
    const send = () => {
      const { inMatch, watching } = matchStateRef.current;
      fetch("/api/desktop/match", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inMatch, watching }),
        keepalive: true,
      }).catch(() => {});
    };
    send();
    const timer = window.setInterval(send, 2000);
    const bye = () => {
      try { navigator.sendBeacon?.("/api/desktop/match", new Blob([JSON.stringify({ inMatch: false, watching: false })], { type: "application/json" })); } catch { /* ignore */ }
    };
    window.addEventListener("pagehide", bye);
    return () => { window.clearInterval(timer); window.removeEventListener("pagehide", bye); };
  }, []);

  const toDesktop = useCallback((line) => {
    const { connected, on } = desktopRef.current;
    if (!connected || !on || !line?.text || line.text === "…") return;
    if (!inputEnabled(line.source, voiceCatsRef.current)) return; // input switched off: no bubble on desktop Miku
    fetch("/api/desktop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // line.textOnly: show the line on desktop Miku but do not say it (the chosen voice line follows).
      body: JSON.stringify({ text: line.text, reply: line.reply, source: line.source, speak: !line.textOnly && voiceAllowedForSource(line.source, voiceCatsRef.current), emote: line.emote, label: line.label, detail: line.detail || "", key: line.key, seconds: 7 }),
    }).then((res) => { if (res.status === 503) { desktopRef.current.connected = false; setDesktop("off"); } }).catch(() => {});
  }, []);
  // An input was switched off: hide desktop Miku's bubble if it shows a line from that input.
  const dismissDesktop = useCallback((source) => {
    const { connected, on } = desktopRef.current;
    if (!connected || !on) return;
    fetch("/api/desktop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dismiss: true, source }),
    }).catch(() => {});
  }, []);
  const idleEntry = useRef(current);
  useEffect(() => {
    if (!inputsLoaded) return;
    for (const { source } of VOICE_CATEGORIES) {
      if (voiceCats[source] !== false) continue;
      queue.current = queue.current.filter((e) => e.source !== source);
      setLog((prev) => (prev.some((item) => item.source === source) ? prev.filter((item) => item.source !== source) : prev));
      setCurrent((cur) => {
        if (cur.source !== source || cur.key === "idle") return cur;
        shownId.current = -1; // an AI line still on its way for this input is dropped
        return idleEntry.current;
      });
      dismissDesktop(source);
    }
  }, [voiceCats, inputsLoaded, dismissDesktop]);
  useEffect(() => { toneRef.current = tone; speakRef.current = speak; aiRef.current = useAi; nameRef.current = playerName; });

  useEffect(() => {
    setPipSupported(Boolean(window.documentPictureInPicture?.requestWindow));
    setCanShare(Boolean(navigator.mediaDevices?.getDisplayMedia));
    setDebug(new URLSearchParams(window.location.search).has("debug"));
  }, []);

  // Fish Audio (Miku voice) through /api/tts, falling back to browser speech synthesis.
  const say = useCallback((text, source, { builtin = false } = {}) => {
    if (!speakRef.current || !text) return;
    if (builtinVoiceOff(builtin)) return; // built-in lines: Fish Audio switch off, shown but silent
    if (!voiceAllowedForSource(source, voiceCatsRef.current)) return; // category turned off: text only
    void speakLine(text);
  }, []);
  useEffect(() => { if (!speak) stopSpeaking(); }, [speak]);

  // Singing: short random portions of the local song MP3, played by this panel.
  const [sing, setSing] = useState({ state: "idle", reason: "" });
  const singerRef = useRef(null);
  const singHostRef = useRef(null);
  useEffect(() => {
    const host = singHostRef.current;
    if (!host) return undefined;
    const singer = createSinger({
      audioFactory: () => createSongAudio(host),
      speakAloud: () => speakRef.current,
      speechActive,
      onState: (next) => setSing(next),
    });
    singerRef.current = singer;
    return () => { singer.dispose(); singerRef.current = null; host.replaceChildren(); };
  }, []);
  const speakWasOn = useRef(speak);
  useEffect(() => {
    if (speakWasOn.current && !speak) singerRef.current?.speakAloudOff();
    speakWasOn.current = speak;
  }, [speak]);

  // Alternation between AI lines and built-in lines, shared by game events, buttons and chat.
  const alternator = useRef(null);
  if (!alternator.current) alternator.current = createAlternator("ai");

  const show = useCallback((event) => {
    if (!inputEnabled(event.source, voiceCatsRef.current)) return; // input switched off
    const id = ++idRef.current;
    shownId.current = id;
    const reply = localOpenUiReply(event, localLine(event, toneRef.current));
    const emote = EMOTES[event.streak >= 2 && (event.key === "kill" || event.key === "ally-kill") ? "multikill" : event.key] || "idle";
    const entry = { id, key: event.key, reply, text: spokenTextFromReply(reply), label: labelFor(event), source: event.source, emote, detail: event.detail || "", at: Date.now(), ai: false };
    setEmotion(emote);
    setReactKey(id);
    showingUntil.current = Date.now() + HOLD_MS;
    currentPriority.current = priority(event);
    // One voice line per interaction. With "Fresh AI lines" on, interactions alternate: an AI
    // turn waits for the AI line (built-in line once if the AI fails), a built-in turn uses the
    // built-in line right away. The bubble and desktop Miku get the line only once it is chosen,
    // so each interaction shows and says exactly one line.
    const late = shownLate.current; // waited in the queue: bubble only, no voice line
    const turn = alternator.current.start(aiRef.current);
    const present = (shown, builtin) => {
      setCurrent(shown);
      setLog((prev) => [shown, ...prev].slice(0, 30));
      if (!late) say(shown.text, event.source, { builtin });
      toDesktop(late || builtinVoiceOff(builtin) ? { ...shown, textOnly: true } : shown);
    };
    if (turn.planned === "builtin") {
      const result = resolveInteraction({ planned: "builtin", localText: entry.text });
      alternator.current.finish(turn.ticket, result);
      present(entry, true);
    } else {
      // AI turn: keep the previous bubble until the AI line (or the fallback) is known.
      const controller = new AbortController();
      let finished = false;
      const finishVoice = (ai, fresh = null) => {
        if (finished) return; // one result per interaction
        finished = true;
        // Input switched off while waiting for the AI: no line, no bubble.
        const off = !inputEnabled(event.source, voiceCatsRef.current);
        const result = resolveInteraction({ planned: "ai", localText: entry.text, ai, superseded: off || shownId.current !== id });
        alternator.current.finish(turn.ticket, result);
        if (result.superseded || !result.speak) return;
        if (result.fromAi && fresh) present({ ...entry, reply: fresh, text: result.speak, ai: true }, false);
        else present(entry, true); // AI failed: the built-in local line is used, once
      };
      streamCoach({ mode: "companion", tone: toneRef.current, prompt: aiPromptFor(event, toneRef.current) }, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
      }).then((raw) => {
        if (!isRenderableReply(raw)) { finishVoice({ ok: false }); return; } // keep the local OpenUI line
        const fresh = normalizeReply(raw);
        setAiState("");
        finishVoice({ ok: true, text: spokenTextFromReply(fresh) }, fresh);
      }).catch(() => {
        setAiState("AI lines unavailable, using local lines");
        finishVoice({ ok: false });
      });
    }
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => { setEmotion("idle"); currentPriority.current = 0; }, HOLD_MS);
  }, [say, toDesktop]);

  const drain = useCallback(() => {
    if (!queue.current.length) return;
    const now = Date.now();
    queue.current.sort((a, b) => priority(b) - priority(a));
    const next = queue.current[0];
    if (now < showingUntil.current && priority(next) <= currentPriority.current) {
      for (const e of queue.current) e.waited = true; // had to wait: shown later, bubble only
      window.setTimeout(drain, Math.max(100, showingUntil.current - now));
      return;
    }
    queue.current.shift();
    shownLate.current = next.waited === true;
    show(next);
    for (const e of queue.current) e.waited = true; // behind another event: shown later, bubble only
    if (queue.current.length) window.setTimeout(drain, HOLD_MS);
  }, [show]);
  // No queuing of voice lines: an event that had to wait (an earlier reaction was still showing,
  // or another event went first) is still shown as a bubble later, but it is not spoken, on the
  // panel or on desktop Miku, and never spoken later.
  const shownLate = useRef(false); // the event being shown now waited in the queue

  const pushEvents = useCallback((events) => {
    const now = Date.now();
    // Collapse several spots in one tick into one reaction.
    const spots = events.filter((e) => e.key === "spot");
    const rest = events.filter((e) => e.key !== "spot");
    const merged = spots.length ? [(() => {
      const where = [...new Set(spots.map((s) => s.where))].join(" and ");
      return { ...spots[0], where, callout: spots.every((s) => s.precise) ? where : spots[0].callout, precise: spots.every((s) => s.precise) };
    })()] : [];
    // Inputs that are switched off are not scanned; also drop anything from them here.
    for (const event of filterEnabledEvents([...rest, ...merged], voiceCatsRef.current)) {
      const detail = event.source === "killfeed" ? (event.key === "death" ? "your death" : event.streak >= 2 ? `your kill (${multikillLabel(event.streak).toLowerCase()})` : "your kill")
        : event.source === "minimap" ? `red marker: ${event.where}${event.precise && event.map ? ` (${event.map} callout)` : ""}`
        : event.source === "voice" && event.text ? `“${event.text}”` : "";
      queue.current.push({ ...event, detail, queuedAt: now });
      setLog((prev) => [{ id: `seen-${now}-${Math.random()}`, seen: true, key: event.key, label: labelFor(event), source: event.source, detail, at: now }, ...prev].slice(0, 30));
    }
    queue.current = queue.current.filter((e) => now - e.queuedAt < 8000).slice(0, 6);
    drain();
  }, [drain]);

  const watcher = useScreenWatcher({
    onEvents: pushEvents,
    getPlayerName: () => nameRef.current.trim(),
    onStats: setStats,
    getMapSettings: () => mapSettings.current,
    onMapDetected: (map) => setDetectedMap(map),
    onMatchState: (match) => { matchStateRef.current = { inMatch: match.inMatch === true, watching: match.watching === true }; },
    getInputs: () => scanInputs(voiceCatsRef.current),
  });
  const activeMap = manualMap || detectedMap;
  const mic = useMic({ onVoice: (event) => pushEvents([event]) });

  async function togglePip() {
    if (pipRef.current && !pipRef.current.closed) {
      pipRef.current.close();
      return;
    }
    if (!window.documentPictureInPicture?.requestWindow) return;
    try {
      const overlay = await window.documentPictureInPicture.requestWindow({ width: 360, height: 420 });
      pipRef.current = overlay;
      overlay.document.title = "Vex";
      overlay.document.body.className = "vw-pip-body";
      for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) overlay.document.head.append(overlay.document.importNode(node, true));
      overlay.addEventListener("pagehide", () => {
        if (pipRef.current === overlay) {
          pipRef.current = null;
          setPip(null);
        }
      }, { once: true });
      setPip(overlay);
    } catch { /* user cancelled */ }
  }

  function manual(key) {
    show({ key, source: "manual" });
  }

  function sendTyped(event) {
    event.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    void replyToText(text);
  }


  async function replyToText(text) {
    const id = ++idRef.current;
    shownId.current = id;
    setEmotion("listening");
    const localReply = vexReply(localLine({ key: "voice-chat", text }, tone));
    // Typed chat takes part in the AI / built-in alternation while "Fresh AI lines" is on.
    const turn = alternator.current.start(aiRef.current);
    const showReply = (reply, builtin) => {
      // A newer interaction took over while waiting: this reply is dropped (latest only).
      const text = spokenTextFromReply(reply);
      const result = resolveInteraction({ planned: builtin ? "builtin" : "ai", localText: builtin ? text : spokenTextFromReply(localReply), ai: builtin ? { ok: false } : { ok: true, text }, superseded: shownId.current !== id });
      alternator.current.finish(turn.ticket, result);
      if (result.superseded) return;
      setCurrent({ id, key: "chat", reply, text: spokenTextFromReply(reply), label: "Miku replies", source: "chat", at: Date.now() });
      say(spokenTextFromReply(reply), "chat", { builtin });
      toDesktop({ text: spokenTextFromReply(reply), reply, source: "chat", emote: "listening", label: "Miku replies", key: "chat", textOnly: builtinVoiceOff(builtin) });
    };
    if (turn.planned === "builtin") {
      showReply(localReply, true);
      setEmotion("idle");
      return;
    }
    setCurrent({ id, key: "chat", reply: vexReply("One sec bestie, I'm listening…"), text: "…", label: "Miku replies", source: "chat", at: Date.now() });
    try {
      const raw = await streamCoach({ mode: "companion", tone, prompt: `The player typed: "${text.slice(0, 300)}". Reply in one short sentence (max 30 words) as Vex, a playful Hatsune Miku Valorant companion.` }, { signal: AbortSignal.timeout(12000) });
      const fromAi = isRenderableReply(raw);
      const reply = fromAi ? normalizeReply(raw) : localReply;
      showReply(reply, !fromAi);
    } catch {
      showReply(localReply, true);
    }
    setEmotion("idle");
  }

  // Debug helpers for testing reactions without live gameplay.
  const debugApi = useRef({});
  debugApi.current = {
    trigger: (event) => pushEvents([event]),
    frames: async (urls) => {
      const frames = [];
      for (const url of urls) frames.push(await frameFromImageUrl(url));
      return watcher.analyzeSamples(frames);
    },
  };
  useEffect(() => {
    window.__vexDebug = {
      trigger: (event) => debugApi.current.trigger(event),
      frames: (urls) => debugApi.current.frames(urls),
    };
    return () => { delete window.__vexDebug; };
  }, []);

  async function onSampleFile(event) {
    const files = [...(event.target.files || [])];
    if (!files.length) return;
    const urls = files.map((file) => URL.createObjectURL(file));
    // Two passes so confirmation trackers (spots, banners) can confirm.
    await debugApi.current.frames([...urls, ...urls]);
    urls.forEach((url) => URL.revokeObjectURL(url));
  }

  const watching = watcher.state === "watching";
  const micOn = mic.state === "on";
  const invalidName = playerName.includes("#");

  const stage = (mini) => (
    <div className={`vw-stage${mini ? " vw-stage--mini" : ""}`}>
      <div className={`vw-bubble vw-bubble--${current.emote || "idle"}`} role="status" aria-live="polite" data-testid="bubble">
        <div className="vw-bubble-meta">
          <span>{current.label}</span>
          {current.source && current.key !== "idle" && <span className="vw-chip">{SOURCE_LABEL[current.source] || current.source}</span>}
          {current.ai && <span className="vw-chip vw-chip--ai">AI line</span>}
        </div>
        <div className="vw-openui" data-testid="openui-reply"><Renderer library={companionLibrary} response={current.reply} /></div>
        {current.detail && <small>{current.detail}</small>}
      </div>
      {sing.state === "singing" && (
        <div className="vw-sing-bubble" role="status" aria-live="polite" data-testid="sing-bubble">{SINGING_TEXT}</div>
      )}
      <div className="vw-model"><VexModel centered emotion={emotion} reactKey={reactKey} /></div>
      <div className="vw-status-row">
        <span className="vw-pill" data-on={watching}><i />{watching ? "Watching screen" : "Screen off"}</span>
        <span className="vw-pill vw-pill--mic" data-on={micOn} data-testid="mic-pill"><i />{micOn ? "Mic on" : "Mic off"}</span>
        <span className="vw-pill" data-on={desktop === "connected" && desktopOn} data-testid="desktop-pill"><i />{desktop === "connected" ? (desktopOn ? "Desktop Miku connected" : "Desktop Miku paused") : "Desktop Miku off"}</span>
      </div>
    </div>
  );

  return (
    <div className="vw-app">
      <header className="vw-nav">
        <div className="vw-brand"><span aria-hidden="true">✦</span> vex<span className="vw-dot">.</span> <small>Miku companion for Valorant</small></div>
        <div className="vw-nav-actions">
          {micOn && <span className="vw-live-mic" data-testid="mic-live"><i style={{ transform: `scale(${1 + Math.min(1.5, mic.level * 8)})` }} /> Mic is listening</span>}
          <button type="button" className="vw-btn" disabled={!pipSupported} onClick={togglePip} title={pipSupported ? undefined : "Picture-in-Picture needs desktop Chrome or Edge"}>{pip ? "Close floating Miku" : "Pop out floating Miku"}</button>
        </div>
      </header>

      <main className="vw-main">
        <section className="vw-left" aria-label="Miku">
          {pip ? <div className="vw-popped">Miku is in the floating panel. <button type="button" className="vw-btn" onClick={togglePip}>Bring her back</button></div> : stage(false)}
        </section>

        <section className="vw-right" aria-label="Controls">
          <div className="vw-card">
            <h2>What Miku watches</h2>
            <label className="vw-field">Your kill-feed name <span>(needed to track your kills and deaths, without #tag)</span>
              <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} maxLength={40} placeholder="Name shown in the kill feed" aria-invalid={invalidName || undefined} autoComplete="off" spellCheck={false} />
            </label>
            {!playerName.trim() && <p className="vw-muted" data-testid="name-hint">Add your kill-feed name so Miku can track your kills and deaths. Without it she ignores the kill feed.</p>}
            <div className="vw-row">
              {watching
                ? <button type="button" className="vw-btn" onClick={watcher.stop}>Stop watching</button>
                : <button type="button" className="vw-btn vw-btn--primary" disabled={!canShare || watcher.state === "starting" || invalidName} onClick={watcher.start}>{watcher.state === "starting" ? "Choose your screen…" : "Share Valorant screen"}</button>}
              <span className="vw-muted">{watching ? (() => { const on = VOICE_CATEGORIES.filter(({ source }) => voiceCats[source] !== false).map(({ label }) => label.toLowerCase()); return on.length ? "Reading " + (on.length > 1 ? on.slice(0, -1).join(", ") + " and " + on[on.length - 1] : on[0]) + " locally" : "All inputs are off: only watching for a match (to lock desktop Miku)"; })() : "Pick the VALORANT window or your monitor"}</span>
            </div>
            {watcher.ocrState === "loading" && <p className="vw-muted">Loading the local text reader…</p>}
            <div className="vw-row">
              <label className="vw-field">Map
                <select className="vw-select" value={manualMap} onChange={(e) => setManualMap(e.target.value)} data-testid="map-picker" aria-label="Valorant map">
                  <option value="">Auto-detect from screen</option>
                  {MAP_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <label className="vw-toggle"><input type="checkbox" checked={fixedMinimap} onChange={(e) => setFixedMinimap(e.target.checked)} data-testid="fixed-minimap" /> Minimap is fixed (Rotate off)</label>
            </div>
            <p className="vw-muted" data-testid="map-status">
              {activeMap
                ? `Map: ${activeMap} (${manualMap ? "picked by you" : "read from the screen"}). ${fixedMinimap ? "Enemy markers use callout names." : "Rotating minimap: using approximate spots."}`
                : "Map: not known yet. Miku reads the map name from the scoreboard or loading screen, or pick it above. Until then, spots are approximate."}
              {detectedMap && !manualMap && <> <button type="button" className="vw-btn" onClick={() => { watcher.resetDetectedMap(); setDetectedMap(""); }}>Forget detected map</button></>}
            </p>
            {watcher.error && <p className="vw-error" role="alert">{watcher.error}</p>}
            <ul className="vw-legend">
              <li><b>Kill feed</b> (top right): only your kills, your deaths and your multikills, matched by your kill-feed name. Other players' eliminations are ignored.</li>
              <li><b>Minimap</b> (top left): red enemy markers, named by the nearest map callout like “B Long” when the map is known, otherwise an approximate spot like “upper left”.</li>
              <li><b>HUD banners</b>: spike planted or defused, clutch, ace, round and match results.</li>
            </ul>
            <div className="vw-voice-lines" role="group" aria-labelledby="vw-voice-lines-title" data-testid="voice-lines">
              <h3 id="vw-voice-lines-title">Voice lines</h3>
              <p className="vw-muted" data-testid="voice-lines-help">Choose which inputs Miku uses. When one is off, she stops scanning for it and nothing from it appears as a text bubble, on this panel or on desktop Miku, or in “What Miku noticed”. Turn it back on to scan for it again. Mic and chat lines follow the “Speak lines aloud” switch.</p>
              <div className="vw-row">
                {VOICE_CATEGORIES.map(({ source, label }) => {
                  const on = voiceCats[source] !== false;
                  return (
                    <button key={source} type="button" className="vw-btn vw-voice-btn" aria-pressed={on} data-on={on} data-testid={"voice-" + source}
                      aria-label={label + " input: " + (on ? "on" : "off")}
                      onClick={() => setVoiceCats((prev) => ({ ...prev, [source]: prev[source] === false }))}>
                      <span className="vw-voice-dot" aria-hidden="true" />{label}: {on ? "On" : "Off"}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="vw-card" data-mic={micOn}>
            <h2>Your mic {micOn && <span className="vw-live-mic"><i /> ON</span>}</h2>
            <div className="vw-row">
              {micOn
                ? <button type="button" className="vw-btn" onClick={mic.stop}>Turn mic off</button>
                : <button type="button" className="vw-btn vw-btn--primary" disabled={mic.state === "starting"} onClick={mic.start}>{mic.state === "starting" ? "Waiting for permission…" : "Turn mic on"}</button>}
              <span className="vw-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, mic.level * 400)}%` }} /></span>
            </div>
            {mic.transcript && micOn && <p className="vw-muted">Heard: “{mic.transcript}”</p>}
            {mic.error && <p className="vw-error" role="alert">{mic.error}</p>}
            <p className="vw-muted">Opt-in. Miku reacts to what you say{mic.speechSupported ? "" : " (speech-to-text isn't available in this browser, so only loudness is used)"} and to shouting, excitement or long silence. Audio is processed live in your browser and never recorded or stored.</p>
          </div>

          <div className="vw-card">
            <h2>Miku's vibe</h2>
            <div className="vw-row" role="group" aria-label="Tone">
              {TONES.map(({ id, label }) => <button key={id} type="button" className="vw-btn" aria-pressed={tone === id} onClick={() => setTone(id)}>{label}</button>)}
            </div>
            <div className="vw-row">
              <label className="vw-toggle"><input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} /> Speak lines aloud</label>
              <label className="vw-toggle"><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Fresh AI lines</label>
              <label className="vw-toggle" title="Built-in (pre-written) lines are voiced by the Fish Audio Miku voice. Off: built-in lines are shown but not spoken."><input type="checkbox" checked={fishBuiltin} onChange={(e) => setFishBuiltin(e.target.checked)} data-testid="fish-builtin" /> Fish Audio for built-in lines</label>
            </div>
            {aiState && <p className="vw-muted">{aiState}</p>}
            <div className="vw-row">
              <label className="vw-toggle"><input type="checkbox" checked={desktopOn} onChange={(e) => setDesktopOn(e.target.checked)} /> Send reactions to desktop Miku</label>
              <span className="vw-muted" data-testid="desktop-status">{desktop === "connected" ? "Desktop Miku is running on this computer." : "Desktop Miku not detected. Start it with npm run desktop."}</span>
            </div>
            <div className="vw-row">
              <button type="button" className="vw-btn" onClick={() => manual("win")}>We won</button>
              <button type="button" className="vw-btn" onClick={() => manual("loss")}>Rough round</button>
              <button type="button" className="vw-btn" onClick={() => manual("hype")}>Hype me</button>
              <button type="button" className="vw-btn vw-btn--sing" onClick={() => singerRef.current?.singNow()} data-testid="sing-button" title={`Miku sings a short random part of ${SONG_TITLE}`}>♪ Sing</button>
              {sing.state === "singing" && <button type="button" className="vw-btn" onClick={() => singerRef.current?.stop()} data-testid="sing-stop">Stop singing</button>}
            </div>
            <p className="vw-muted" data-testid="sing-status">
              {sing.state === "singing" ? "Miku is singing a short part of her song."
                : sing.state === "loading" ? "Starting the song…"
                : sing.state === "blocked" ? "Your browser blocked the song from playing on its own. Press Sing to hear it."
                : sing.state === "unavailable" ? `Miku can't play the song here: ${sing.reason}`
                : speak ? "Miku sometimes sings a short part of her song on her own, about once every 10 minutes on average."
                : "Turn on “Speak lines aloud” for Miku to sing short parts of her song on her own. Sing plays a part any time."}
            </p>
            {/* Hidden <audio> element for the local song file. */}
            <div ref={singHostRef} hidden data-testid="song-player" />
            <form className="vw-row" onSubmit={sendTyped}>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type to Miku" maxLength={300} aria-label="Type to Miku" />
              <button type="submit" className="vw-btn">Send</button>
            </form>
          </div>

          {debug && (
            <div className="vw-card" data-testid="debug">
              <h2>Debug: simulate reactions</h2>
              <div className="vw-row">
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "kill", source: "killfeed", streak: 1 }])}>Kill feed: your kill</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "death", source: "killfeed", streak: 1 }])}>Kill feed: your death</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "kill", source: "killfeed", streak: 3 }])}>Kill feed: triple kill</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "spot", source: "minimap", where: "upper left" }])}>Minimap: enemy spot</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "voice-celebrate", source: "voice", text: "let's go that was clean" }])}>Mic: “let's go that was clean”</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "voice-shout", source: "voice" }])}>Mic: shout</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "spike-planted", source: "banner" }])}>Banner: spike planted</button>
              </div>
              <label className="vw-field">Sample frame(s)<input type="file" accept="image/*" multiple onChange={onSampleFile} data-testid="sample-input" /></label>
              {stats && <pre className="vw-stats" data-testid="stats">{JSON.stringify({ scanning: stats.scanning, rows: stats.rows, spots: stats.spots?.map((s) => s.location), map: stats.map, mapText: stats.mapText, bannerText: stats.bannerText }, null, 1)}</pre>}
            </div>
          )}

          <div className="vw-card">
            <h2>What Miku noticed</h2>
            {log.length === 0 ? <p className="vw-muted">Nothing yet. Events stay in this tab only.</p> : (
              <ol className="vw-log" data-testid="log">
                {log.map((item) => (
                  <li key={item.id} data-seen={item.seen || undefined}>
                    <time>{timeLabel(item.at)}</time> <b>{item.label}</b> <span className="vw-chip">{SOURCE_LABEL[item.source] || item.source}</span>
                    {item.detail && <span className="vw-muted"> {item.detail}</span>}
                    {!item.seen && item.reply && <div className="vw-openui"><Renderer library={companionLibrary} response={item.reply} /></div>}
                  </li>
                ))}
              </ol>
            )}
          </div>

          <footer className="vw-foot">Only small HUD crops are read, and they are read inside your browser. Nothing is recorded or stored on the server. No game memory reading or injection. Not affiliated with Riot Games.</footer>
        </section>
      </main>

      {pip && createPortal(<main className="vw-mini">{stage(true)}</main>, pip.document.body)}
    </div>
  );
}
