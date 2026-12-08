---
paths:
  - "client/index.html"
  - "client/game.js"
---
# The page and phone layout

- Size any picture from `stageSize()` in `game.js`, never the stage's `clientWidth`/`clientHeight`: on a touch screen held sideways the stage is padded so the board sits between the pad's column (left) and the buttons' column (right).
- Phones held upright: one row of score chips, the board at the top, the pad at the bottom. The disc's pictures are wider than tall (the TV 4:3, the handheld 3:2), so `#game.wide` gives the spare height to a "turn sideways" hint. Do not crop or stretch those pictures to fill a phone.
- Fields on touch screens stay at 16 px or more (iPhone Safari zooms into smaller ones); tap targets at least 44 px.
- Check a layout change on phones before committing: Playwright's `iPhone 13`, `iPhone SE` and `Pixel 7` devices, upright and sideways, on the menu and in play as a ghost and as Pac-Man, with and without a disc loaded. No page may scroll sideways.
