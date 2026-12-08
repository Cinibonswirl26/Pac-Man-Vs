---
paths:
  - "client/sound.js"
  - "client/soundmap.js"
  - "client/tones.js"
  - "client/handsound.js"
  - "client/soundlab.html"
---
# Sound

- `tones.js` (the TV's chip tones) and `handsound.js` (the handheld's driver mix) hold frame tables measured from the original; SPEC.md documents the arithmetic. Their tests pin the tables: change a table, its test and its SPEC.md source together.
- Samples come from the player's disc at run time (`useRom`); the recreations are the no-disc fallback and must keep working.
- `soundmap.js` is editable per browser in `client/soundlab.html`; keep its defaults matching FIDELITY.md's "Which sound plays when".
