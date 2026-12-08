---
paths:
  - "shared/sim.js"
  - "shared/match.js"
  - "shared/arrange.js"
---
# Simulation and match rules

- Every speed and timing in `CFG` is one of the original's frame counts converted at the top of `sim.js`. Change one only from a value in SPEC.md or a new measurement, and update FIDELITY.md (what was measured, and how) in the same change.
- The sim is deterministic: randomness comes from `opts.rng` (seed it with `S.mulberry(n)`), never `Math.random` in new code paths.
- Movers start each round with `still: true` and do not move until their player first presses a direction (measured on the original). Code or tests that set `dir`/`want` by hand must also clear `still`, or pass an input.
- `match.js` owns everything outside a round in play: countdown (jingle 4.6 s + Ready 2 s, the sim not stepped), catch, exchange, the fruit timer's head start through Ready.
- `arrange.js` levels are this project's own extras, not the original: keep them out of FIDELITY.md's measured table.
