"use client";

import { createPortal } from "react-dom";
import { Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useRef, useState } from "react";
import { streamCoach } from "../lib/coach-client.js";
import { EMOTES, TONES, aiPromptFor, labelFor, localLine } from "../lib/reactions.js";
import { isRenderableReply, localOpenUiReply, normalizeReply, spokenTextFromReply } from "../lib/openui-reply.js";
import { vexReply } from "../lib/vex-reply.js";
import { companionLibrary } from "../lib/companion-library.jsx";
import { frameFromImageUrl, useScreenWatcher } from "../lib/use-screen-watcher.js";
import { useMic } from "../lib/use-mic.js";
import { speakLine, stopSpeaking } from "../lib/speech-player.js";
import VexModel from "./vex-model.jsx";
import { MAP_NAMES } from "../lib/perception/callouts.js";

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
  const [speak, setSpeak] = useState(false);
  const [useAi, setUseAi] = useState(true);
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

  const toDesktop = useCallback((line) => {
    const { connected, on } = desktopRef.current;
    if (!connected || !on || !line?.text || line.text === "…") return;
    fetch("/api/desktop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: line.text, reply: line.reply, source: line.source, emote: line.emote, label: line.label, detail: line.detail || "", key: line.key, seconds: 7 }),
    }).then((res) => { if (res.status === 503) { desktopRef.current.connected = false; setDesktop("off"); } }).catch(() => {});
  }, []);
  useEffect(() => { toneRef.current = tone; speakRef.current = speak; aiRef.current = useAi; nameRef.current = playerName; });

  useEffect(() => {
    setPipSupported(Boolean(window.documentPictureInPicture?.requestWindow));
    setCanShare(Boolean(navigator.mediaDevices?.getDisplayMedia));
    setDebug(new URLSearchParams(window.location.search).has("debug"));
  }, []);

  // Fish Audio (Miku voice) through /api/tts, falling back to browser speech synthesis.
  const say = useCallback((text) => {
    if (!speakRef.current || !text) return;
    void speakLine(text);
  }, []);
  useEffect(() => { if (!speak) stopSpeaking(); }, [speak]);

  const show = useCallback((event) => {
    const id = ++idRef.current;
    shownId.current = id;
    const reply = localOpenUiReply(event, localLine(event, toneRef.current));
    const emote = EMOTES[event.streak >= 2 && (event.key === "kill" || event.key === "ally-kill") ? "multikill" : event.key] || "idle";
    const entry = { id, key: event.key, reply, text: spokenTextFromReply(reply), label: labelFor(event), source: event.source, emote, detail: event.detail || "", at: Date.now(), ai: false };
    setCurrent(entry);
    setEmotion(emote);
    setReactKey(id);
    setLog((prev) => [entry, ...prev].slice(0, 30));
    showingUntil.current = Date.now() + HOLD_MS;
    currentPriority.current = priority(event);
    say(spokenTextFromReply(reply));
    toDesktop(entry);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => { setEmotion("idle"); currentPriority.current = 0; }, HOLD_MS);

    if (aiRef.current && event.source !== "chat" && event.source !== "manual-keep") {
      const controller = new AbortController();
      streamCoach({ mode: "companion", tone: toneRef.current, prompt: aiPromptFor(event, toneRef.current) }, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
      }).then((raw) => {
        if (!isRenderableReply(raw)) return; // keep the local OpenUI line
        const fresh = normalizeReply(raw);
        setCurrent((cur) => (cur.id === id ? { ...cur, reply: fresh, text: spokenTextFromReply(fresh), ai: true } : cur));
        setLog((prev) => prev.map((item) => (item.id === id ? { ...item, reply: fresh, text: spokenTextFromReply(fresh), ai: true } : item)));
        setAiState("");
        if (shownId.current === id) {
          toDesktop({ ...entry, text: spokenTextFromReply(fresh), reply: fresh });
          // The AI line replaced the local one on screen, so say the line that is now shown.
          const aiText = spokenTextFromReply(fresh);
          if (aiText && aiText !== entry.text) say(aiText);
        }
      }).catch(() => setAiState("AI lines unavailable, using local lines"));
    }
  }, [say, toDesktop]);

  const drain = useCallback(() => {
    if (!queue.current.length) return;
    const now = Date.now();
    queue.current.sort((a, b) => priority(b) - priority(a));
    const next = queue.current[0];
    if (now < showingUntil.current && priority(next) <= currentPriority.current) {
      window.setTimeout(drain, Math.max(100, showingUntil.current - now));
      return;
    }
    queue.current.shift();
    show(next);
    if (queue.current.length) window.setTimeout(drain, HOLD_MS);
  }, [show]);

  const pushEvents = useCallback((events) => {
    const now = Date.now();
    // Collapse several spots in one tick into one reaction.
    const spots = events.filter((e) => e.key === "spot");
    const rest = events.filter((e) => e.key !== "spot");
    const merged = spots.length ? [(() => {
      const where = [...new Set(spots.map((s) => s.where))].join(" and ");
      return { ...spots[0], where, callout: spots.every((s) => s.precise) ? where : spots[0].callout, precise: spots.every((s) => s.precise) };
    })()] : [];
    for (const event of [...rest, ...merged]) {
      const detail = event.source === "killfeed" ? `${event.killer || "?"} → ${event.victim || "?"}`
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
    setCurrent({ id, key: "chat", reply: vexReply("One sec bestie, I'm listening…"), text: "…", label: "Miku replies", source: "chat", at: Date.now() });
    try {
      const raw = await streamCoach({ mode: "companion", tone, prompt: `The player typed: "${text.slice(0, 300)}". Reply in one short sentence (max 30 words) as Vex, a playful Hatsune Miku Valorant companion.` }, { signal: AbortSignal.timeout(12000) });
      const reply = isRenderableReply(raw) ? normalizeReply(raw) : vexReply(localLine({ key: "voice-chat", text }, tone));
      setCurrent({ id, key: "chat", reply, text: spokenTextFromReply(reply), label: "Miku replies", source: "chat", at: Date.now() });
      say(spokenTextFromReply(reply));
      toDesktop({ text: spokenTextFromReply(reply), reply, source: "chat", emote: "listening", label: "Miku replies", key: "chat" });
    } catch {
      const reply = vexReply(localLine({ key: "voice-chat", text }, tone));
      setCurrent({ id, key: "chat", reply, text: spokenTextFromReply(reply), label: "Miku replies", source: "chat", at: Date.now() });
      say(spokenTextFromReply(reply));
      toDesktop({ text: spokenTextFromReply(reply), reply, source: "chat", emote: "listening", label: "Miku replies", key: "chat" });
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
            <label className="vw-field">Your kill-feed name <span>(optional, without #tag)</span>
              <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} maxLength={40} placeholder="Name shown in the kill feed" aria-invalid={invalidName || undefined} autoComplete="off" spellCheck={false} />
            </label>
            <div className="vw-row">
              {watching
                ? <button type="button" className="vw-btn" onClick={watcher.stop}>Stop watching</button>
                : <button type="button" className="vw-btn vw-btn--primary" disabled={!canShare || watcher.state === "starting" || invalidName} onClick={watcher.start}>{watcher.state === "starting" ? "Choose your screen…" : "Share Valorant screen"}</button>}
              <span className="vw-muted">{watching ? "Reading kill feed, minimap and banners locally" : "Pick the VALORANT window or your monitor"}</span>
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
              <li><b>Kill feed</b> (top right): your kills and deaths, multikills, teammates' and enemies' eliminations.</li>
              <li><b>Minimap</b> (top left): red enemy markers, named by the nearest map callout like “B Long” when the map is known, otherwise an approximate spot like “upper left”.</li>
              <li><b>HUD banners</b>: spike planted or defused, clutch, ace, round and match results.</li>
            </ul>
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
            </div>
            <form className="vw-row" onSubmit={sendTyped}>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type to Miku" maxLength={300} aria-label="Type to Miku" />
              <button type="submit" className="vw-btn">Send</button>
            </form>
          </div>

          {debug && (
            <div className="vw-card" data-testid="debug">
              <h2>Debug: simulate reactions</h2>
              <div className="vw-row">
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "kill", source: "killfeed", killer: playerName || "You", victim: "Debug Bot", streak: 1 }])}>Kill feed: your kill</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "death", source: "killfeed", killer: "Debug Bot", victim: playerName || "You", streak: 1 }])}>Kill feed: your death</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "kill", source: "killfeed", killer: playerName || "You", victim: "Debug Bot 2", streak: 3 }])}>Kill feed: triple kill</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "spot", source: "minimap", where: "upper left" }])}>Minimap: enemy spot</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "voice-celebrate", source: "voice", text: "let's go that was clean" }])}>Mic: “let's go that was clean”</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "voice-shout", source: "voice" }])}>Mic: shout</button>
                <button type="button" className="vw-btn" onClick={() => pushEvents([{ key: "spike-planted", source: "banner" }])}>Banner: spike planted</button>
              </div>
              <label className="vw-field">Sample frame(s)<input type="file" accept="image/*" multiple onChange={onSampleFile} data-testid="sample-input" /></label>
              {stats && <pre className="vw-stats" data-testid="stats">{JSON.stringify({ rows: stats.rows, spots: stats.spots?.map((s) => s.location), map: stats.map, mapText: stats.mapText, bannerText: stats.bannerText }, null, 1)}</pre>}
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
