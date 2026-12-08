---
paths:
  - "test/**"
  - "package.json"
---
# Tests

- Each test is a plain Node script with its own `ok(cond, msg)` helper that prints `FAIL …`; the script exits non-zero on any failure. No framework.
- A new test goes into the `test` script in `package.json` (or `test:disc` if it needs the disc; disc tests take the image path as argv[2]).
- Seed every random source (`S.newRound(..., { rng: S.mulberry(n) })`). An unseeded fruit timer made a test fail about one run in seven.
- Movers stand still until their first input: a test that places a mover and expects it to walk must give it an input or set `still = false`.
- A test that waits near the fruit cell or an Arrangement arrow can be changed by a fruit or a dash: keep the subject off those cells.
- Tests that pin measured tables (sounds, tones, timings) change only together with the table and its source in SPEC.md.
