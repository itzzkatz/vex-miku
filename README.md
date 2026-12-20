# Vex: Miku watches your Valorant game (web app)

Vex is a browser app for desktop Chrome or Edge. You share your Valorant window or monitor, and Hatsune Miku (the existing `public/hatsune_miku.glb` model) reacts in a speech bubble to what she can see and hear while you play:

- **Kill feed** (top right): kills and deaths involving your name, multikills (double, triple, quadra, ace), and eliminations by teammates or enemies.
- **Minimap** (top left): red enemy markers, with an approximate spot such as "upper left".
- **HUD banners** (upper center): spike planted, spike defused, clutch, ace, round won/lost, victory/defeat.
- **Your mic** (opt-in): what you say (browser speech recognition) and how you sound (shouting, excitement, long silence).

It is a pure web app. There is no desktop build, no game memory reading and no injection. Optionally pop Miku out into a floating Picture-in-Picture panel that stays above other windows (use Borderless or Windowed Fullscreen in Valorant).

## How perception works

The old version sent HUD crops to an AI vision model about every 5 seconds. This version reads the HUD **inside your browser**:

1. Every ~400 ms the app grabs the shared frame and looks at three small regions: minimap, upper-center banners and top-right kill feed.
2. Kill-feed rows are found by their ally-teal / enemy-red colors. Each name is cropped, cleaned up and read with Tesseract OCR (bundled in `public/ocr`, no CDN). The killer/victim names are matched against your entered name (tolerant of small OCR mistakes). The row colors tell whether the killer was on your team.
3. Minimap enemy markers are found as small blobs of saturated red. A marker must be seen on two checks in a row before Miku reacts.
4. Banners are read with OCR when that region changes, and must be read the same way twice.
5. Dedupe: a kill-feed row stays on screen for a few seconds, so the same killer/victim pair only counts once (it can count again after it disappears for ~12 s). Spots and banners have cooldowns.

Only HUD crops are examined, and only in the browser. The screen is never uploaded. The AI backend is only asked for a fresh line of dialogue (text only), and the local line is shown immediately so reactions are never delayed by the network.

## OpenUI replies

Every Miku speech bubble is drawn by the OpenUI `Renderer` with the companion library (`src/lib/companion-library.jsx`), as in the original Vex. Local lines are OpenUI Lang (`VexReply`), and minimap reactions use `EnemySpots` with the detected positions. AI replies arrive as OpenUI Lang and go straight to the Renderer; if a reply is empty or invalid, the local OpenUI line stays. Spoken lines and the event log use plain text extracted from the OpenUI reply.

## Microphone

**Turn mic on** is opt-in. While it is on, a pink "Mic is listening" badge, the mic card outline and the "Mic on" pill show it. Loudness is measured with Web Audio. Words come from the browser's Web Speech API when available (Chrome/Edge). Note: Chrome/Edge may send speech audio to the browser vendor's speech service to transcribe it. The app itself never records, stores or uploads audio.

## Miku's reactions

Reactions show as speech bubbles, and Miku's 3D model moves to match: happy bounces on kills, a big hype jump on multikills, a sad slump on deaths, an alert shake on minimap spots and spike plants, and a head tilt while listening to you. Sweet / Tease / Roast keep her playful personality. "Speak lines aloud" uses browser speech synthesis. "Fresh AI lines" swaps in a line from `/api/coach` when the backend is reachable.

## Run locally

1. Install Node.js 22 or newer.
2. `npm install`
3. Optional AI lines: copy `.env.example` to `.env.local` and set `THESYS_API_KEY`, or set `COACH_API_BASE_URL` to a deployment that has the key. Without either, local lines are used.
4. `npm run dev`, then open http://localhost:3000 in desktop Chrome or Edge. For production: `npm run build && npm start`.
5. Enter your kill-feed name (optional, without #tag), click **Share Valorant screen** and pick the VALORANT window or monitor. Turn on the mic if you want voice reactions.

Screen sharing and microphone need a secure context: `localhost` or HTTPS.

## Test and debug

- `npm test` runs unit tests for kill-feed row detection, name matching, event classification, dedupe/multikill streaks, minimap spots, banners, and mic/voice logic.
- Open `http://localhost:3000/?debug=1` for simulation buttons (kill, death, triple kill, minimap spot, mic phrases, spike planted) and a **Sample frame(s)** file picker that runs the real perception pipeline on screenshots.

## Limitations

- Kill-feed reading depends on the feed being visible and on OCR. Unusual fonts, streamer mode, or non-English HUD can cause misses. Team colors assume the default ally teal / enemy red.
- Minimap spots are approximate positions on the minimap, not map callouts, and the agent is not identified locally.
- Regions assume a 16:9-ish HUD layout.
- The Picture-in-Picture panel floats above windows but does not follow the Valorant window's position.
