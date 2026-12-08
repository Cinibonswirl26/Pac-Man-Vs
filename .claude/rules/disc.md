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
