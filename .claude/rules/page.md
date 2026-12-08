---
paths:
  - "client/index.html"
  - "client/game.js"
---
# The page and phone layout

- Size any picture from `stageSize()` in `game.js`, never the stage's `clientWidth`/`clientHeight`: the stage can carry padding, and the picture must fit inside it.
- Phones held upright: one row of score chips, the board at the top, the pad at the bottom. The disc's pictures are wider than tall (the TV 4:3, the handheld 3:2), so `#game.wide` gives the spare height to a "turn sideways" hint. Do not crop or stretch those pictures to fill a phone.
- Phones held sideways: `#game` becomes a three-column grid (status over the pad on the left, the board at full height in the middle, the score chips on the right; the fullscreen and hop buttons float bottom right). With `#game.wide` the chips are hidden, since the disc's pictures carry every score. Screens up to 640 px wide get narrower side columns.
- Short screens held sideways (up to 540 px tall): the menu and the lobby become two-column grids. Their columns use `minmax(0, …fr)` so a long field cannot squeeze the other column; the lobby keeps 52 px clear on the right for the fullscreen button.
- The status line is two spans (`.who`, `.goal`): one line with a dot between them on wide screens, two lines on a phone held sideways.
- Fields on touch screens stay at 16 px or more (iPhone Safari zooms into smaller ones); tap targets at least 44 px.
- Check a layout change on phones before committing: Playwright's `iPhone 13`, `iPhone SE` and `Pixel 7` devices, upright and sideways (also an iPad sideways), on the menu, in the lobby and in play as a ghost and as Pac-Man, with and without a disc loaded. No page may scroll sideways.
