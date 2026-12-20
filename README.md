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

Reactions show as speech bubbles, and Miku's 3D model moves to match: happy bounces on kills, a big hype jump on multikills, a sad slump on deaths, an alert shake on minimap spots and spike plants, and a head tilt while listening to you. Sweet / Tease / Roast keep her playful personality. "Speak lines aloud" speaks each line in a Fish Audio Miku voice when a Fish Audio key is set up, and otherwise uses browser speech synthesis (see "Miku's voice" below). "Fresh AI lines" swaps in a line from `/api/coach` when the backend is reachable.

## Run locally

1. Install Node.js 22 or newer.
2. `npm install`
3. Optional AI lines: copy `.env.example` to `.env.local` and set `THESYS_API_KEY`, or set `COACH_API_BASE_URL` to a deployment that has the key. Without either, local lines are used.
4. `npm run dev`, then open http://localhost:3000 in desktop Chrome or Edge. For production: `npm run build && npm start`.
5. Enter your kill-feed name (optional, without #tag), click **Share Valorant screen** and pick the VALORANT window or monitor. Turn on the mic if you want voice reactions.

Screen sharing and microphone need a secure context: `localhost` or HTTPS.

## Desktop Miku (always on top of your apps)

The desktop Miku is an Electron app in `desktop/`. It opens a frameless, transparent, always-on-top window with the 3D Miku (`public/hatsune_miku.glb`, drawn with Three.js) and a dialogue box. It also hosts the Miku Help control panel in its own window, so one app is enough. It reuses parts of [echan](https://github.com/shino369/echan) (MIT, Copyright (c) 2026 shino369): the local control server, its per-user socket/named pipe and auth token, the dialogue box look and the window geometry. The code is vendored in `desktop/vendor/echan/` with echan's `LICENSE` and a `NOTICE.md`. echan draws a Live2D character; here the renderer is our own Three.js Miku, so no Live2D model is needed. The E-chan model and artwork are not included and must not be added (they are personal-use only).

How it connects:

1. The desktop app listens only on a local endpoint: the named pipe `\\.\pipe\miku-help-<user>` on Windows, or `~/.config/miku-help-desktop/control.sock` on Linux/macOS. Every request needs the bearer token in `auth.token` in the same data folder (`%APPDATA%\miku-help-desktop` on Windows). It does not open a TCP port.
2. The desktop app writes `bridge.json` (endpoint path and token file path, no token) so the web app's server can find it.
3. The desktop app starts the Miku Help web server on `127.0.0.1` (port 3000, or the next free port) and opens the **Miku Help panel** window with it. If a Miku Help server is already running on port 3000, it uses that one. You can also open the same address in Chrome or Edge; the browser path still works.
4. When the web app shows a reaction (kill feed, minimap, HUD banner, mic, manual buttons or a typed chat reply), the page posts the plain line **and the OpenUI Lang reply** (local or AI), plus source, emote, label and detail, to `/api/desktop` on its own local Next.js server. That route only answers requests to `localhost`/`127.0.0.1`, and forwards the reaction to the desktop endpoint with the token. The browser never sees the token.
5. The desktop Miku draws the reply in her dialogue box with the **OpenUI Renderer and the companion library** (`VexReply`, `VexCall`, `EnemySpot`, `EnemySpots`), the same as the web app, styled to fit the dialogue box. If a reply is missing or invalid, it draws a local OpenUI line built from the plain text. The plain text is still used for speech.
6. Her mouth moves while she talks (lip sync, see below), and she plays the matching emote. The line hides after about 7 seconds.

The web app shows a **Desktop Miku connected** pill when the desktop app is running, and has a **Send reactions to desktop Miku** checkbox to pause forwarding.

### Lip sync

`hatsune_miku.glb` has no morph targets (no mouth shapes), and its mouth bone has no skin weights, so the mouth cannot be opened by the model itself. The desktop app builds a small mouth at runtime on top of the closed mouth painted on the face texture, attached to her head bone. It opens and closes:

- with the Fish Audio voice audio, while "Speak lines aloud" is on and a Fish Audio key is set up (the played audio's sound level);
- with speech synthesis, while "Speak lines aloud" is on and the Fish Audio voice is unavailable (word boundaries plus a syllable rhythm);
- with the sound level when audio is played through the lip sync module;
- when speech is off, with a short talking motion while the line is shown, lasting about as long as the line takes to say (about 14 characters per second).

The tray menu has a **Lip sync** switch to turn this off.

### Screen and mic in the desktop panel

The Miku Help panel inside the desktop app uses the same screen watcher and mic code as the browser. Electron has no built-in screen picker, so **Share Valorant screen** opens a small **Choose what Miku watches** window listing screens and windows (VALORANT first). Screen and microphone permissions are only granted to the local Miku Help page. Speech-to-text (the words you say) depends on the browser's speech recognition service, which may not be available inside Electron; loudness reactions (shouting, excitement, silence) still work. If you want word recognition, open the same local address in Chrome or Edge.

Desktop controls: drag Miku by her body (unless locked), scroll the wheel over her to resize, right-click her for the menu. The tray icon menu has Hide/Show, Dialogue box, Speak lines aloud, Lip sync, Open Miku Help panel, Size, Lock position, Always click through, Reset position, Test reaction and Quit. Empty (transparent) pixels let clicks through to the app underneath.

### Run on Windows

1. Install [Node.js](https://nodejs.org/) 22 or newer (24 is fine).
2. Open PowerShell in the project folder and install dependencies (this also downloads Electron):

   ```powershell
   npm install
   ```

3. Build the web app once (the desktop app serves this build):

   ```powershell
   npm run build
   ```

4. Start the desktop Miku:

   ```powershell
   npm run desktop
   ```

   Miku appears at the bottom right of the screen, above other windows, and the **Miku Help** panel window opens with the control panel. Leave this terminal open.
5. In the Miku Help panel, enter your kill-feed name if you want, click **Share Valorant screen**, pick the VALORANT window or your monitor in **Choose what Miku watches**, and turn the mic on if you want voice reactions. Each reaction appears in the desktop Miku's dialogue box, drawn with OpenUI, and her mouth moves while the line shows.
6. In Valorant, set **Settings > Video > General > Display Mode** to **Windowed Fullscreen** (Borderless). Exclusive Fullscreen can cover always-on-top windows.

Browser option: run `npm run dev` (or `npm run build` then `npm start`) and open http://localhost:3000 in desktop Chrome or Edge while the desktop Miku is running. Reactions from that tab also reach the desktop Miku. If you skipped step 3, the desktop app starts the dev server itself, which takes longer.

To try it without playing, open the panel or tab with `?debug=1` (for example http://localhost:3000/?debug=1) and use the simulation buttons.

To stop: quit the desktop Miku from its tray menu (**Quit Miku desktop**). This also stops the web server it started. Close other terminals with Ctrl+C.

Optional environment variables: `MIKU_DESKTOP_HOME` moves the desktop data folder (token, `bridge.json`, saved position and size). `MIKU_HELP_PORT` changes the preferred web port (default 3000). Start with `--no-panel` to skip the panel window, or `--browser` to open the panel in your default browser instead.

### Live2D Miku avatar (desktop)

The desktop Miku can be the Live2D Hatsune Miku sample model instead of the 3D GLB. The Live2D model files are **not** in this repository and must not be committed or uploaded with it. Put your own downloaded sample in a local folder; the app looks for it in this order:

1. the folder in `MIKU_LIVE2D_DIR`, if set
2. `desktop/models/miku-live2d/` in the project (git-ignored)
3. `models/miku-live2d/` in the desktop data folder (`%APPDATA%\miku-help-desktop\models\miku-live2d\` on Windows, `~/.config/miku-help-desktop/models/miku-live2d/` on Linux)

Inside that folder, keep the downloaded layout: `miku_pro/runtime/` (with `miku_sample_t04.model3.json`, the `.moc3`, textures, physics and motions) and/or `miku_free/runtime/`. Copies named `pro/` and `free/` also work. The PRO model is used first; if it is missing or cannot be loaded or drawn, the FREE model is tried; if neither works, the 3D Miku is shown.

At startup the app converts the Cubism model to a rig for the PSD2Live runtime and caches it in the desktop data folder (`live2d-cache/`). The renderer is the MIT PSD2Live runtime (`desktop/vendor/psd2live/`, Copyright (c) 2026 PSD2Live contributors) with the MIT Cubism converter vendored from echan (`desktop/vendor/echan/cubism/`). No proprietary Live2D Cubism Core file is included.

Use the tray menu **Avatar** to switch between **Live2D Miku** and **3D Miku**. Start with `--3d` to force the 3D Miku.

With the Live2D avatar, reactions play motions: happy and listening play Tap, hype plays FlickUp, sad and alert play Flick, and clicking Miku plays Tap. Idle motions rotate, and blinking and physics come from the model. Lip sync drives the model's own LipSync parameter (`ParamMouthOpenY` on PRO, `PARAM_MOUTH_OPEN_Y` on FREE) from speech timing and audio loudness, so the drawn mouth used for the 3D Miku is not used.

Credit shown in the desktop window, the tray **About** box and here: **Hatsune Miku © Crypton Future Media, Inc. 2007**. The sample model is Live2D's and Crypton Future Media's; follow the license that comes with the download. Keep it for your own use and do not redistribute the model files.

### Desktop limitations

- Exclusive fullscreen games can draw over always-on-top windows; use Windowed Fullscreen / Borderless in Valorant.
- The bridge only works when the web app runs on the same computer as the desktop Miku and is opened via localhost. A web app deployed on another machine cannot reach your desktop: its server runs elsewhere, and a browser will not let a remote page drive a local app safely. Use the desktop app's own panel or a local server instead.
- Lip sync follows speech timing and audio loudness, not individual vowels, because the model has no mouth shapes.

## Test and debug

- `npm test` runs unit tests for the desktop bridge, OpenUI reply passing and reaction validation, plus for kill-feed row detection, name matching, event classification, dedupe/multikill streaks, minimap spots, banners, and mic/voice logic.
- Open `http://localhost:3000/?debug=1` for simulation buttons (kill, death, triple kill, minimap spot, mic phrases, spike planted) and a **Sample frame(s)** file picker that runs the real perception pipeline on screenshots.

## Limitations

- Kill-feed reading depends on the feed being visible and on OCR. Unusual fonts, streamer mode, or non-English HUD can cause misses. Team colors assume the default ally teal / enemy red.
- Minimap spots use named callouts (for example "B Long") only when the map is known and "Minimap is fixed (Rotate off)" is checked. Otherwise they fall back to the approximate 3x3 grid spot ("upper left"). The agent is not identified locally.
- Precise callouts assume the minimap fills the top-left crop with default minimap size and zoom. Changed minimap size or zoom settings shift positions and can name the wrong callout. The app cannot detect a rotating minimap, so untick the fixed-minimap box yourself if Rotate is on.
- Each callout is one anchor point from the game data, not an area. A marker near the edge between two callouts can be named after the neighbour, and callouts stacked on different floors that share one minimap point are named together (Pearl "Mid Shops / B Club").
- Map detection reads the map name with OCR from the scoreboard, buy phase header, or loading screen, and needs the same name twice. It only works while that text is visible; pick the map in the Map dropdown otherwise. A detected map is kept until another map name is read twice, so use "Forget detected map" between matches if needed.
- Regions assume a 16:9-ish HUD layout.
- The Picture-in-Picture panel floats above windows but does not follow the Valorant window's position.

## Precise minimap callouts

Under **What Miku watches** there is a **Map** dropdown (Auto-detect from screen, or pick a map) and a **Minimap is fixed (Rotate off)** checkbox. Both are remembered in the browser.

- **Map detection:** the local Tesseract OCR reads the top-center band of the frame (scoreboard and buy phase headers), then the whole frame (loading and agent select screens). A map name must be read twice before it is trusted, and it is remembered for the match. One OCR mistake is tolerated for names of 5 or more letters. A manual pick always wins. **Forget detected map** clears it.
- **Callout mapping:** each red marker position inside the minimap crop, as normalized (nx, ny), is matched to the nearest callout anchor of the known map. The result is used in Miku's local line, in the OpenUI `EnemySpot` location (web and desktop), and in the facts sent to the AI.
- **Fallback:** the old grid label is used when the map is unknown, when the fixed-minimap box is unticked, or when the marker is far (over 0.16 of the minimap) from every callout.

### Callout data and sources

`src/lib/perception/callout-data.js` holds 13 maps: Ascent, Bind, Haven, Split, Lotus, Sunset, Icebox, Breeze, Fracture, Pearl, Abyss, Corrode and Summit.

- Source: the in-game callout list served by the community API https://valorant-api.com/v1/maps (`callouts[].regionName` and `location`, plus each map's `xMultiplier`, `yMultiplier`, `xScalarToAdd`, `yScalarToAdd`). These are the names the game shows for pings and callouts, which match common community names. No names or positions were invented.
- Conversion: game coordinates were turned into minimap coordinates with `u = y * xMultiplier + xScalarToAdd`, `v = x * yMultiplier + yScalarToAdd`, then rotated 90 degrees counter-clockwise, `(x, y) = (v, 1 - u)`, because the in-game minimap draws the map image that way. The rotation was checked against an in-game Ascent minimap, and the unrotated placement was checked by overlaying the anchors on each map's `displayIcon`.
- Uncertainty: the orientation was verified on Ascent only; the other maps assume the same rotation. Summit is included as listed by the API; its orientation was not checked separately.

## Miku's voice (Fish Audio)

With "Speak lines aloud" on, Miku says the line she is showing (local reactions, AI lines, chat answers and typed or manual lines) in the Fish Audio voice "Hatsune Miku (Text To Speech)". This is a community voice from Fish Audio's library, not an official Crypton voice, so keep it to personal use.

Setup:

1. Copy `.env.example` to `.env.local` (git-ignored) and set `FISH_AUDIO_API_KEY=your-key`, or set `FISH_AUDIO_API_KEY` in the environment before starting the app.
2. Restart the web app or the desktop app, then tick **Speak lines aloud** (web page) or turn it on in the desktop tray menu.

How it works:

- The key stays on the server. The web page sends the line to the local route `/api/tts`, which calls Fish Audio (model `s3-pro-free`, falling back to `s3-pro` if that is rejected) and returns MP3 audio. `/api/tts` only answers requests to localhost. The desktop app's main process calls Fish Audio itself and passes only the MP3 bytes to the desktop window.
- If no key is set, Fish Audio fails, or the browser blocks playback, Miku uses the browser or system speech synthesis voice as before.
- On the desktop, the Fish Audio audio is played through the lip sync module, which measures its sound level, so her mouth moves with the voice.
- The web page and the desktop Miku each have their own "Speak lines aloud" switch and do not coordinate. If both are on while both are open, a line can be spoken twice.
