# Parity rig

Tools for checking this game against the original, frame by frame. They run the original from your own disc in an
emulator, watch the movers' records and other words in its memory every frame, drive its controllers and handheld
from scripts, and replay the same presses into `shared/sim.js` on the disc's own maze. The results so far are in
`FIDELITY.md` ("Parity check"); the memory map is in `SPEC.md`.

Nothing from the game is in this folder, and nothing these tools produce may enter the repository: the logs and RAM
snapshots hold game data. Everything they write goes to a work folder outside the repository
(`$PARITY_WORK`, default `~/.cache/pmv-parity`); the scripts refuse a work folder inside it.

## What you supply

- Your disc image of the game (`DISC=/path/to/image`; ISO or CISO).
- The handheld's BIOS, dumped from your own handheld: the emulated handheld in seat 4 needs it to boot the program
  the game sends it.

## Setting up (Linux, as root for the packages)

```
tools/parity/emulator/build.sh                  # clone, patch and build the emulator into $PARITY_WORK/emulator
tools/parity/rig/setup.sh /path/to/bios.bin     # its user folder: pipes, controllers, handheld, memory watch list
```

`build.sh` installs the build packages with apt, clones the emulator at tag 2609b with its submodules, applies
`ramdump.patch` and builds the headless front end only. The patch adds one thing: when the file named by
`$PMV_RAMDUMP` plus `.req` exists, the 24 MB of main RAM are written to `$PMV_RAMDUMP` at the next frame end and the
request is removed (`rig.ram()`). It is what found the movers' records.

`setup.sh` makes the user folder: controllers 1-3 and the handheld read from named pipes (`Pipes/pad1..3`,
`Pipes/handheld`), the handheld is device 13 in seat 4, audio is off, and the memory watch reads the addresses in
`rig/Locations.txt`. The folder is linked from `/tmp/pmvu` because the watch's Unix socket path must stay under 108
bytes (`PARITY_USER` changes it).

## Running

```
export DISC=/path/to/image PARITY_WORK=~/.cache/pmv-parity
cd tools/parity/rig
./boot.sh myrun                 # start everything; drive the menus to a round of the Original stage
./c.sh "hold handheld D_LEFT" "wait 300" "hold handheld none" "snap here" "log off"
```

- `boot.sh <name>` restarts the emulator (headless, on a virtual X display `:99`, software GL) and the rig daemon,
  logs every frame to `$PARITY_WORK/log/<name>.jsonl`, and presses through the menus: START, 4 PLAYERS, 7,000,
  Original stage, the roulette, then Start on the handheld. The handheld is Pac-Man; the first controller is a
  player's ghost (it moves only once pressed), and the other two are idle players' ghosts that never move unless
  eaten, so Pac-Man can be measured alone or against one ghost. The roulette deals the colours, so which record is
  which ghost changes from run to run (the replay pairs them by start cell). The menu waits are frame counts from the
  watch's start; the title needs about 1,500 frames.
- `c.sh` sends commands to the daemon (`rigd.py`) and waits for each: `tap <pad> <button> [frames]`,
  `press`/`release <pad> <button>`, `hold <pad> <D_UP|D_DOWN|D_LEFT|D_RIGHT|none>`, `wait <frames>`, `snap <name>`
  (a PNG of the screen), `ram <name>` (a RAM snapshot), `state`, `log <path>|off`, `quit`. Pads: `pad1`-`pad3`,
  `handheld`. Each result goes to `$PARITY_WORK/rigd.out` with the frame number it happened on.
- `steer <pad> <record> <x,y,DIR> ...` drives a mover through its turns: it holds DIR once the record (0-3 ghosts,
  4 Pac-Man) is at least half way into cell (x, y), or standing on it, so the press waits in the queue for that
  centre; `-,-,DIR` holds at once and `none` lets go. `@pad,record` switches the mover the following waypoints
  drive, so two movers' turns can be interleaved in time order. `until <record> <x,y>` waits for a record to reach a
  cell, `untilw <address> <eq|ne> <value>` for a watched word.
- `route.sh <dirs> <holds>` holds each direction for the given frames (dirs as in the sim: 0 up, 1 right, 2 down,
  3 left). Run it right after `boot.sh`; the first hold must cover the jingle and Ready.

Each log line is one frame: `f` (the frame count since the watch started) and every watched address in hex with its
32-bit value. A frame now and then reads all zeros: skip rows whose records are zero.

## Comparing with the sim (`sim/`, Node)

```
cd tools/parity/sim
node replay.js $PARITY_WORK/log/myrun.jsonl $PARITY_WORK/rigd.out            # every mover, frame by frame
node replay.js ... --trace 0,300,340                                          # one mover's positions in both
node tour.js > tour.args       # a route that clears the maze, checked in the sim first; then: c.sh "steer $(cat tour.args)"
```

`replay.js` reads every hold from `rigd.out`, steps the sim once per emulated frame from the frame before the first
mover's first step, and reports for each mover the worst position gap, the frame each cell was entered compared
with the original (in order, until the paths part), the pellets' frames, and the original's freeze and score words
beside the sim's events. A ghost out of sight in the tunnel counts as level with ours. **Presses reach the game 2
frames after they are sent from the handheld (they cross the link cable) and 1 frame after from a controller**
(`--lag`, `--padlag`). `tour.js` plans a route over every pellet that eats the ghosts standing on pellets first (a
power pellet, then each of them), avoids the cell above the door where eaten ghosts gather and Pac-Man's start
cell (the fruit's), drives our sim with the same waypoints and prints them only if the sim clears the maze.

The older single-purpose scripts:

```
cd tools/parity/sim
node plan.js 3,2,3,2,1,2,3,2,1,0,3,0          # how long to hold each leg (until Pac-Man stops at a wall, +20)
node route.js $PARITY_WORK/log/myrun.jsonl $PARITY_WORK/rigd.out 2    # replay the holds; 2 = frames of input lag
node move.js $PARITY_WORK/log/myrun.jsonl 3   # one direction held from Go
```

`route.js` reads the holds and their frame numbers from `rigd.out`, steps the sim at the original's 60 Hz from the
frame before Pac-Man's first step, keeps the idle ghosts where they stand, and reports the worst position gap, the
frames each cell was entered compared with the original, and both end cells. Presses take effect 2 frames after
they are sent; holding each leg until Pac-Man stops keeps the press timing from mattering.

The December 2026 check: the route above gave 64 cells, a worst gap of 0.68 px, every cell entered within one frame
and both scores 2,290.

## Recorded so far

`catch1` (a ghost driven into Pac-Man), `tunnel1` (both through the tunnel, then a catch), `chain1` (a power pellet
and three ghosts eaten, the revival), `clear1` (every pellet). Each replays with every mover at a worst gap of
0.00 px; see `FIDELITY.md` for what each one settled.

`clear2` and `clear3` ran the same clearing route for the screens: `snap` stills every 80 frames from the bonus
through the exchange screen (`clear2`), then every 6-8 frames through the amber picture and every 9-25 through its
fade (`clear3`: `wait 2` / `snap` pairs right after the route's last hold; a still's frame is the `snap` line's `f=`
in `rigd.out`). Find the bonus frame in the log as the jump of 1,600 in Pac-Man's score (0x801A40B8).

## Not yet scripted

Two ghosts driven at once (`pad2`/`pad3` are piped; connect them by setting `SIDevice1`/`SIDevice2 = 6` in the user
folder's `Config/Dolphin.ini`), a ghost taking the fruit, the grey stand-ins of a two-player game, and the sound and the
other screens (recorded earlier, not yet against this rig).
