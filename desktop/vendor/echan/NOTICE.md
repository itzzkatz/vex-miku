# Vendored from echan

Files in this folder come from https://github.com/shino369/echan (commit 7038225), MIT License,
Copyright (c) 2026 shino369. See ./LICENSE, which also explains that the E-chan model and artwork
are not covered by MIT and are not included here.

- `server.mjs`, `listen.mjs`: the local control endpoint (HTTP over a per-user Unix socket or
  Windows named pipe, bearer token). Imports renamed to .mjs; the MotionError check was replaced.
- `auth.mjs`: auth token helpers adapted from echan `src/shared/paths.js`.
- `geometry.mjs`: window size and placement.
- `bubble.css`: dialogue box styles from echan `src/renderer/style.css`.
- `fonts/`: Yusei Magic font and its SIL OFL 1.1 license.
