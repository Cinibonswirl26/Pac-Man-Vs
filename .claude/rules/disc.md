---
paths:
  - "client/disc.js"
  - "client/mazedata.js"
  - "client/j3d.js"
  - "client/gx.js"
  - "client/view3d.js"
  - "client/j2d.js"
  - "client/screens.js"
  - "client/jpa.js"
  - "client/handheld.js"
---
# Disc readers

- These modules read the player's own disc image in the browser at run time. Nothing they read is ever written to the repository: no extracted files, textures, samples, dumps or fixtures made from them.
- Everything must still work without a disc: each reader's caller falls back to built-in drawing and the built-in maze.
- Test with the disc tests (`DISC=/path/to/image npm run test:disc`, or one file with the image as argv[2]). Without an image, say so rather than claiming they pass.
- Keep names generic: the second screen is "the handheld".
- Screens and particle effects draw only in a browser (WebGL), so no Node test reaches them. To check one without playing to it: start the server, open the page with Playwright, add an `<input type=file>` and give it the image, then in the page `Screens.create(await Screens.load(await Disc.open(input.files[0])), null)` and call its `render` / `exchange` with a made-up state (no 3D circles without the models). `window.__pacvs.offline.match.sim` reaches a single-player game's round to force a scene (an emptied maze for a clear).
- The particle reader (`jpa.js`) simulates only what the emitters in use need. Before using another emitter, check its flags (volume, each field's type and cycle, colour tables, mirroring) and compare it with the original's stills.
