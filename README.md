# Vex: Miku watches your Valorant game (web app)

Vex is a browser app for desktop Chrome or Edge. You share your Valorant window or monitor, and Hatsune Miku (the existing `public/hatsune_miku.glb` model) reacts in a speech bubble to what she can see and hear while you play:

- **Kill feed** (top right): kills and deaths involving your name, multikills (double, triple, quadra, ace), and eliminations by teammates or enemies.
- **Minimap** (top left): red enemy markers, with an approximate spot such as "upper left".
- **HUD banners** (upper center): spike planted, spike defused, clutch, ace, round won/lost, victory/defeat.
- **Your mic** (opt-in): what you say (browser speech recognition) and how you sound (shouting, excitement, long silence).

The web app itself reads no game memory and injects nothing. An optional **desktop Miku** (see below) puts the same 3D Miku in a transparent, always-on-top window over your desktop and other apps. Optionally pop Miku out into a floating Picture-in-Picture panel that stays above other windows (use Borderless or Windowed Fullscreen in Valorant).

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

## Desktop Miku (always on top of your apps)

The desktop Miku is a small Electron app in `desktop/`. It opens a frameless, transparent, always-on-top window with the 3D Miku (`public/hatsune_miku.glb`, drawn with Three.js) and a dialogue box. It reuses parts of [echan](https://github.com/shino369/echan) (MIT, Copyright (c) 2026 shino369): the local control server, its per-user socket/named pipe and auth token, the dialogue box look and the window geometry. The code is vendored in `desktop/vendor/echan/` with echan's `LICENSE`. echan draws a Live2D character; here the renderer is our own Three.js Miku, so no Live2D model is needed. The E-chan model and artwork are not included and must not be added (they are personal-use only).

How it connects:

1. The desktop app listens only on a local endpoint: the named pipe `\\.\pipe\miku-help-<user>` on Windows, or `~/.config/miku-help-desktop/control.sock` on Linux/macOS. Every request needs the bearer token in `auth.token` in the same data folder (`%APPDATA%\miku-help-desktop` on Windows). It does not open a TCP port.
2. The desktop app writes `bridge.json` (endpoint path and token file path, no token) so the web app's server can find it.
3. When the web app shows a reaction (kill feed, minimap, HUD banner, mic, manual buttons or a typed chat reply), the page posts the line, source, emote, label and detail to `/api/desktop` on its own local Next.js server. That route only answers requests to `localhost`/`127.0.0.1`, and forwards the reaction to the desktop endpoint with the token. The browser never sees the token.
4. The desktop Miku shows the line in her dialogue box with the source label (for example "YOUR ELIMINATION") and the detail (for example "You → Debug Bot"), and plays the matching emote. The line hides after about 7 seconds.
5. If a fresh AI line replaces the local line in the web app, the new line is sent to the desktop too.

The web app shows a **Desktop Miku connected** pill when the desktop app is running, and has a **Send reactions to desktop Miku** checkbox to pause forwarding.

Desktop controls: drag Miku by her body (unless locked), scroll the wheel over her to resize, right-click her for the menu. The tray icon menu has Hide/Show, Dialogue box, Speak lines aloud, Size, Lock position, Always click through, Reset position, Test reaction and Quit. Empty (transparent) pixels let clicks through to the app underneath.

Screen sharing and the mic stay in the browser app. They already work there with the browser's permission prompts, the OCR and mic code is tested there, and moving them into Electron would mean rebuilding capture and permissions without improving detection. The desktop app only displays Miku and her lines.

### Run on Windows

1. Install [Node.js](https://nodejs.org/) 22 or newer (24 is fine).
2. Open PowerShell in the project folder and install dependencies (this also downloads Electron):

   ```powershell
   npm install
   ```

3. Start the desktop Miku in its own terminal:

   ```powershell
   npm run desktop
   ```

   Miku appears at the bottom right of the screen, above other windows. Leave this terminal open.
4. Start the web app in a second terminal:

   ```powershell
   npm run dev
   ```

   (or `npm run build` then `npm start`).
5. Open http://localhost:3000 in desktop Chrome or Edge. The pill under Miku should say **Desktop Miku connected**.
6. Enter your kill-feed name if you want, click **Share Valorant screen**, pick the VALORANT window or your monitor, and turn the mic on if you want voice reactions. Each reaction now also appears in the desktop Miku's dialogue box, on top of your other apps.
7. In Valorant, set **Settings > Video > General > Display Mode** to **Windowed Fullscreen** (Borderless). Exclusive Fullscreen can cover always-on-top windows.

To try it without playing, open http://localhost:3000/?debug=1 and use the simulation buttons.

To stop: close the web app terminal with Ctrl+C, and quit the desktop Miku from its tray menu (**Quit Miku desktop**).

Optional environment variable: `MIKU_DESKTOP_HOME` moves the desktop data folder (token, `bridge.json`, saved position and size).

### Desktop limitations

- Exclusive fullscreen games can draw over always-on-top windows; use Windowed Fullscreen / Borderless in Valorant.
- The bridge only works when the web app runs on the same computer as the desktop Miku and is opened via localhost. A deployed copy of the web app cannot reach your desktop.
- The desktop dialogue box shows plain text extracted from the OpenUI reply; the OpenUI rendering stays in the web app.
- The desktop Miku does not lip sync to audio and does not capture the screen or mic itself.

## Test and debug

- `npm test` runs unit tests for the desktop bridge and reaction validation, plus for kill-feed row detection, name matching, event classification, dedupe/multikill streaks, minimap spots, banners, and mic/voice logic.
- Open `http://localhost:3000/?debug=1` for simulation buttons (kill, death, triple kill, minimap spot, mic phrases, spike planted) and a **Sample frame(s)** file picker that runs the real perception pipeline on screenshots.

## Limitations

- Kill-feed reading depends on the feed being visible and on OCR. Unusual fonts, streamer mode, or non-English HUD can cause misses. Team colors assume the default ally teal / enemy red.
- Minimap spots are approximate positions on the minimap, not map callouts, and the agent is not identified locally.
- Regions assume a 16:9-ish HUD layout.
- The Picture-in-Picture panel floats above windows but does not follow the Valorant window's position.
