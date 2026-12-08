# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

This is a browser remake of Pac-Man Vs. One Pac-Man sees the whole maze. Three ghosts see only a circle around themselves. A ghost that catches Pac-Man steals 1,600 points and becomes the next Pac-Man. The game runs offline against CPU players, or online through a room server.

It is an original reimplementation. When the player loads their own disc image, the browser reads the original game data from it locally: mazes, models, screens, particles, sounds, music and the handheld screen.

- `SPEC.md` holds the original's rules, as read from its program.
- `FIDELITY.md` tracks what has been measured against the original and what is still a guess. Update it when a change affects accuracy.

## Hard rules

- **Never commit game data.** That means no disc files, extracted assets, samples, textures or dumps. Everything from the game is read from the user's disc at run time, in the browser. The exe and the APK pack only `client/` and `shared/`.
- **Keep code and UI generic: no console or brand names.** Call the second-screen device the "handheld". Arrangement-level art is made in code (`client/blockstage.js`); nothing is taken from the arcade game.
- The seven extra disc mazes that the original never lists carry this project's own names. They are listed in the README.

## Commands

```
npm install
npm start                      # http://localhost:8080  (PORT=3000 npm start)
npm test                       # the full suite, no disc needed
node test/sim.test.js          # one test: every test is a plain Node script
DISC=/path/to/image.ciso npm run test:disc   # disc reader tests (optional)
node test/j3d.test.js /path/to/image.ciso    # one disc test: the image path is argv[2]
npm run bench                  # CPU skill benchmark (test/ai.bench.js)
npm run build:exe              # Windows host program -> host/dist/PacManVs.exe
gradle -p android assembleDebug   # Android app -> android/app/build/outputs/apk/debug/app-debug.apk
```

- There is no test framework, linter or page bundler. Each test file does its own checks: an `ok(cond, msg)` helper prints `FAIL …` and the script exits non-zero.
- When adding a test, also add it to the `test` or `test:disc` script in `package.json`.
- `handheld`, `handoff` and `sound` tests exist but are not in either script. Run them directly.
- The page is served as-is: `client/index.html` loads each script with a `<script>` tag. esbuild is used only to pack the exe.
- CI is in `.github/workflows/`:
  - `exe.yml` runs `npm test`, builds and smoke-tests the exe.
  - `apk.yml` builds the APK.

## Architecture

**UMD modules shared between Node and the browser.**
- Each file in `shared/` and most of `client/` wraps itself so that it is `module.exports` in Node and a `window.Pac*` / global in the page.
- Tests `require()` client files directly. That is how the disc readers and sound tables are tested headless.
- Keep that wrapper when adding a module, and add a `<script>` tag for it in `client/index.html` (and `client/soundlab.html` if it needs it).

**Game logic (`shared/`)** has no network or DOM code.
- `sim.js` is the deterministic simulation:
  - `build(maze)` compiles a maze into a sim;
  - it also covers movement, rules, fog-of-war views and the CPU players;
  - speeds and timings are the original's frame counts, converted at the top (`CFG`). See SPEC.md.
- `match.js` holds the match flow: roulette, rounds, catch/exchange states, point stealing, target score.
- `arrange.js` holds the Arrangement levels (dash arrows, jump pads, capsules). They are non-original extras on the disc's unlisted mazes.
- `hub.js` is the room server with the transport taken out: rooms, seats, quick match, message handling, and `sanitizeMaze`, which validates a host-supplied maze.
  - Each player is `connect(send)`. The transport calls `message()` and `close()`.
  - The same code runs in Node and inside the Android app's page.

**Three ways to host one hub.**
- `server/server.js`:
  - serves the static page from `/client/` and `/shared/`;
  - runs a WebSocket at `/ws` (ws, maxPayload 2048);
  - is authoritative at 30 Hz and sends each player only what their role may see. Ghosts must never receive Pac-Man's position.
- `host/`: the single-file Windows exe (`exe.js`, `mode.js` with `--host`/`--lan`/`--join=`, `upnp.js`, `build-exe.js` using Node SEA). `/hostinfo` exposes the PC's links to the local browser only.
- `android/`: a WebView app.
  - `HostServer.java` (NanoWSD) serves the page to the LAN and relays sockets into the page's hub.
  - Gradle copies `client/` and `shared/` in as assets.

Offline single player runs the same sim and match in the browser (`client/game.js`).

**Disc readers (`client/`):** each format has its own module, and `game.js` wires them together.
- `disc.js`: ISO/CISO, archives, textures, streamed AFC audio.
- `mazedata.js`: walls and pellets for all 13 stages.
- `j3d.js`: BMD/BCK/BTK models and animations.
- `gx.js`: materials turned into WebGL shaders.
- `view3d.js`: the ghost's 3D circle.
- `j2d.js`: BLO layouts and BFN fonts.
- `screens.js`: the shared game, exchange and results screens.
- `jpa.js`: particles.
- `handheld.js`: Pac-Man's handheld screen, read from the handheld program on the disc.
- Without a disc, everything falls back to built-in drawing and the built-in maze. Quick-match rooms always use the built-in maze.

**Sound.**
- `sound.js` plays the disc's effects and voice lines.
- `soundmap.js` maps game moments to sounds. It can be edited in `client/soundlab.html` and is kept per browser.
- `tones.js` holds the TV's chip tones, which are not on the disc. Their frame tables were measured from the original.
- `handsound.js` holds the handheld's sounds:
  - the wa-ka is generated;
  - eat-ghost, fruit and death are mixed exactly as the handheld program's driver does, from samples read off the disc (`useRom`);
  - recreations are used when no disc is loaded.
- SPEC.md documents the driver arithmetic. The tests pin the tables, so changing a table means updating its test.

## Memory

Auto memory is on for this repo (`.claude/settings.json`). In cloud sessions the auto-memory folder lives in the container and is wiped when the session ends. So anything that must outlast the session goes in this file instead: project rules, the user's standing preferences, and hard-won facts about the original (with SPEC.md or FIDELITY.md for game facts).
