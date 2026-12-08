---
paths:
  - "server/**"
  - "shared/hub.js"
  - "host/**"
  - "android/**"
---
# Rooms, server and hosts

- One hub (`shared/hub.js`) runs in three hosts: `server/server.js`, the Windows exe in `host/`, and the Android app's page. A change to the hub must work in all three; the exe and the APK pack only `client/` and `shared/`.
- Fog of war is enforced on the server: each player is sent only what their role may see. Ghosts must never receive Pac-Man's position.
- A host-supplied maze goes through `sanitizeMaze`. The WebSocket's maxPayload is 2048 bytes.
- Quick-match rooms always use the built-in maze.
