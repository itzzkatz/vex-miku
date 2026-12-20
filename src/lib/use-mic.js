"use client";

import { useEffect, useRef, useState } from "react";
import { classifySpeech, createVoiceActivity, rmsLevel } from "./voice.js";

// Opt-in microphone listening. Audio is analysed live in memory only:
// nothing is recorded, saved, or uploaded by this app. Browser speech
// recognition (Chrome/Edge) may use the browser vendor's speech service.
export function useMic({ onVoice }) {
  const [state, setState] = useState("off"); // off | starting | on
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [transcript, setTranscript] = useState("");
  const session = useRef(null);
  const cb = useRef(onVoice);
  useEffect(() => { cb.current = onVoice; });

  useEffect(() => {
    setSpeechSupported(Boolean(window.SpeechRecognition || window.webkitSpeechRecognition));
  }, []);

  function release(current) {
    current.stopped = true;
    window.clearInterval(current.timer);
    try { current.recognition?.stop(); } catch { /* ignore */ }
    current.stream?.getTracks().forEach((t) => t.stop());
    current.context?.close().catch(() => {});
  }

  function stop() {
    const current = session.current;
    session.current = null;
    if (current) release(current);
    setState("off");
    setLevel(0);
  }

  useEffect(() => () => {
    const current = session.current;
    session.current = null;
    if (current) release(current);
  }, []);

  async function start() {
    if (session.current) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone access needs desktop Chrome or Edge.");
      return;
    }
    const current = { stopped: false, timer: 0 };
    session.current = current;
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (session.current !== current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      current.stream = stream;
      const context = new AudioContext();
      current.context = context;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      const vad = createVoiceActivity();
      let lastSpeechAt = 0;
      current.timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buffer);
        const level = rmsLevel(buffer);
        setLevel(level);
        for (const event of vad.push(level, Date.now())) {
          if (event.type === "shout" || event.type === "excited") {
            // Give speech recognition a moment to deliver words first.
            window.setTimeout(() => {
              if (session.current === current && Date.now() - lastSpeechAt > 2500) cb.current?.({ key: `voice-${event.type}`, source: "voice" });
            }, 1200);
          } else if (event.type === "long-silence") {
            cb.current?.({ key: "voice-silence", source: "voice" });
          }
        }
      }, 80);

      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        const recognition = new SR();
        current.recognition = recognition;
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.lang = navigator.language || "en-US";
        recognition.onresult = (event) => {
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            if (!result.isFinal) continue;
            const text = result[0]?.transcript?.trim();
            if (!text) continue;
            lastSpeechAt = Date.now();
            setTranscript(text);
            const speech = classifySpeech(text);
            cb.current?.({ key: `voice-${speech.intent}`, source: "voice", text });
          }
        };
        recognition.onerror = (event) => {
          if (event.error === "not-allowed" || event.error === "service-not-allowed") setError("Speech recognition was blocked. Miku still reacts to how loud you are.");
        };
        recognition.onend = () => {
          if (session.current === current && !current.stopped) {
            try { recognition.start(); } catch { /* ignore */ }
          }
        };
        try { recognition.start(); } catch { /* ignore */ }
      }
      stream.getAudioTracks()[0]?.addEventListener("ended", () => { if (session.current === current) stop(); }, { once: true });
      setState("on");
    } catch (cause) {
      if (session.current !== current) return;
      stop();
      setError(cause.name === "NotAllowedError" ? "Microphone permission was denied." : (cause.message || "The microphone couldn't start."));
    }
  }

  return { state, error, level, speechSupported, transcript, start, stop };
}
