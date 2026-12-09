# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A browser remake of Pac-Man Vs. One Pac-Man sees the whole maze; three ghosts see only a circle around themselves. A ghost that catches Pac-Man steals 1,600 points and becomes the next Pac-Man. It runs offline against CPU players, or online through a room server.

It is an original reimplementation. When the player loads their own disc image, the browser reads the original game data from it locally: mazes, models, screens, particles, sounds, music and the handheld screen.

- `SPEC.md` holds the original's rules, as read from its program, with addresses.
- `FIDELITY.md` tracks what has been measured against the original and what is still a guess. Update it when a change affects accuracy.

## Hard rules

- **Never commit game data**: no disc files, extracted assets, samples, textures or dumps, not even to a private repository. Everything from the game is read from the user's disc at run time, in the browser.
- **Keep code and UI generic: no console or brand names.** Call the second-screen device the "handheld". Arrangement-level art is made in code (`client/blockstage.js`); nothing is taken from the arcade game.
- The seven extra disc mazes that the original never lists carry this project's own names (listed in the README).
- `.claude/hooks/commit-guard.js` blocks a `git commit` that would add game data or brand names to code, or that fails `npm test`. If it blocks, fix the cause.

## Commands

```
npm install
npm start                      # http://localhost:8080  (PORT=3000 npm start)
npm test                       # the full suite, no disc needed (about 25 s)
node test/sim.test.js          # one test: every test is a plain Node script
DISC=/path/to/image.ciso npm run test:disc   # disc reader tests (optional)
node test/j3d.test.js /path/to/image.ciso    # one disc test: the image path is argv[2]
node test/handheld.test.js /path/to/image    # in neither script: run directly (sound.test.js also takes the image; handoff.test.js none)
npm run bench                  # CPU skill benchmark (test/ai.bench.js; node test/ai.bench.js 200 for 200 rounds a row)
npm run build:exe              # Windows host program -> host/dist/PacManVs.exe
gradle -p android assembleDebug   # Android app -> android/app/build/outputs/apk/debug/app-debug.apk
```

No test framework, linter or page bundler. CI (`.github/workflows/`): `exe.yml` runs `npm test`, builds and smoke-tests the exe; `apk.yml` builds the APK.

## Map

- `shared/`: game logic with no network or DOM code. `sim.js` (deterministic simulation, `CFG` holds the original's frame counts), `match.js` (match flow), `arrange.js` (Arrangement levels, this project's extras), `hub.js` (room server without its transport).
- `client/`: the page. `game.js` wires together one module per disc format and the sound modules; without a disc everything falls back to built-in drawing and the built-in maze.
- One hub, three hosts: `server/server.js`, the Windows exe (`host/`), the Android app (`android/`).
- Area rules load on their own from `.claude/rules/` (sim, tests, disc readers, sound, network) when those files are touched.

## Gotchas

- Modules are UMD: `module.exports` in Node, a `window.Pac*` global in the page. Keep the wrapper in a new module and add a `<script>` tag to `client/index.html` (and `client/soundlab.html` if needed). Tests `require()` client files directly.
- The page is served as-is; esbuild only packs the exe. The exe and the APK pack only `client/` and `shared/`.
- Movers stand still until their first input (as in the original), so a test that places one must give it an input or clear `still`.
- Seed randomness in tests (`S.mulberry(n)`); an unseeded fruit timer has caused flaky failures.
- The bench's 96-round rows wander by 3-4 points of pellets from run to run: compare levels or rule changes at 200 rounds before calling a difference real. The simulation runs at 30 updates a second in the game and the bench, but the parity replays run at 59.94.
- Ghosts must never receive Pac-Man's position from the server.

## Workflow

- Finish work with the `wrap-up` skill: tests, FIDELITY.md/SPEC.md, a CLAUDE.md check, commit, push.
- For an independent check of a gameplay, sound, screen or network change, use the `fidelity-reviewer` subagent.
- The user works on `main` and pushes directly; no pull request unless asked; never force-push.
- Parity checks: `tools/parity/` (see its README) builds the emulator, runs the original from the user's disc with a per-frame memory watch, and replays the same presses into `sim.js`. Its work folder (logs, RAM snapshots) stays outside the repository. The memory map is in SPEC.md; the results are in FIDELITY.md ("Parity check"). The handheld's presses take effect 2 frames after they are sent, a controller's 1; `tools/parity/sim/replay.js` compares every mover frame by frame.
- `.claude/skills/` also holds a general game-modding toolkit copied from three open-source projects (see `.claude/vendor/README.md`). It is not this project's code. Its command-line tools are fetched by `.claude/hooks/modding-tools.sh`, which is deliberately not registered as a hook: run it by hand when needed.

## Keeping this file current

Update this file from time to time, as part of finishing work (the `wrap-up` skill), whenever a session learns something lasting: a command, a gotcha, a convention, a correction or standing preference from the user. Keep it short (under 200 lines) and only what cannot be read from the code: file-specific notes go in `.claude/rules/`, procedures in skills, and game facts in SPEC.md or FIDELITY.md. Remove what a change makes stale.

## Memory

Auto memory is on for this repo (`.claude/settings.json`). In cloud sessions the auto-memory folder lives in the container and is wiped when the session ends, so anything that must outlast the session goes in this file (or the files above) instead.
