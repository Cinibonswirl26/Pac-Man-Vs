# Rules of the original, read from its program

This is the rule book this game is built to. The numbers were read from the original's own program on the
player's disc (its executable, disassembled with decomp-toolkit and decompiled with angr and then again with Ghidra 11.3,
which read the same values), then checked live in an
emulator with a memory watch on the game's tables. Nothing from the disc is copied here: these are the rules and
values, with the address of the routine each one was read from so the reading can be repeated. The code in
`shared/sim.js` is written from this description, not from the original's code.

Units: the original keeps every position in **handheld pixels** (8 px to a cell, a cell's centre at +4, the maze one cell in from x = 0 and y = 0) and runs
its rules at **60 Hz**. A speed is a number of **frames per cell** (fpc): 16 fpc is 0.5 px per frame, 3.73 cells a
second. Angles are 16-bit (0x4000 a right angle). "Seat" is a controller port 0-3; "slot" is one of the four
ghost records; slot 4 is Pac-Man.

## Movement (routine at 0x8001E104, the per-frame step; 0x8001DC0C turning; 0x8001E79C per-player driver)

| Who / state | Frames per cell | px per frame | Source |
| --- | --- | --- | --- |
| Pac-Man, corridor clear | **16** | 0.5 | constant at 0x801A4DD4 |
| Pac-Man, after a pellet | **17 for the next 17 frames** (the window restarts on every pellet, so along a row of pellets he runs at 8/17 = 0.4706 px per frame throughout) | 0.4706 | pellet routine 0x80014A54 sets the window to 17; the step picks 17 fpc while it runs |
| Ghost, normal (any colour, woken stand-in too) | **16** | 0.5 | per-player field set to 16 (0x801A3134) by the turning routine |
| Ghost, frightened | **21** | 0.381 | constant at 0x801A4D84 |
| Ghost, eyes (eaten, flying home) | **10** | 0.8 | constant at 0x801A4DDC |
| Grey stand-in (not woken) | **24** | 0.333 | constant at 0x801A4DD8 |
| Ghost in the tunnel stretch | the state's value **x 1.25** (normal 20 fpc = 0.4 px) while on the tunnel row with x < 32 px or x > 128 px, x being the cell it last left (watched): the three visible cells at each end and the border cell (the maze sits one cell in from the program's x = 0); Pac-Man is never slowed there | | constant 1.25 at 0x801A4DA8, flag at 0x801A3130 |

Ghosts gain nothing on Pac-Man: both run 16 fpc. (The hair of extra ghost speed measured earlier came from
timing the console's 59.94 Hz frames against the handheld's 59.73 Hz frame counter.)

Each mover has a record (0x80147AE0 + 0xA0 per player, Pac-Man is record 4): the cell it left (+0, +2, px), the cell
it is going to (+4, +6), its direction (+8), a moving flag (+9), a queued direction (+0xA, 0x80 for none), the
progress (+0xC, float px) and a turned-this-move flag (+0x9C). Each frame, for a player-driven mover:

1. **Turning** (0x8001DC0C): a direction pressed this frame is stored as the queued one; with none pressed, the
   queued one is used. It is taken only if the progress is **at most 3.0 px**, it differs from the current direction,
   no turn was taken this move (+0x9C clear), and the cell next to the cell *left* that way is open. Taking it: the
   target becomes that neighbour, the progress goes back to 0, the queue is cleared and +0x9C set. The drawn position
   is not moved, so after a late turn at right angles the mover heads the new way while the old axis steps back to
   the centre line at the same 8/fpc a frame: a short diagonal. A turn back is taken by the same test, so not in the
   second half of a move. A press that is not taken stays queued and is tried every frame.
2. **Carrying on** (0x8001DEEC): standing on a cell (+9 clear), the mover sets off the way it faces if that cell is
   open, else stays put.
3. **Step** (0x8001E104): each axis moves 8/fpc towards the target, and the progress climbs by 8/fpc.
4. **Arrival** (0x8001E79C): at 8 px of progress the mover snaps onto the target, which becomes the cell left;
   +9 and +0x9C clear. The rest of that frame's step is dropped, so every move starts on a frame of its own. At the
   usual whole-frame speeds nothing is lost; it shows when the speed changes part way along a cell (watched: a ghost
   that turned frightened half way along reached the centre with a step of 0.19 px, then went on at 0.381).

Computer movers (+0x16 set) skip 1 and 2 for their own routine (0x8001D330), which picks a direction only while
standing on a cell, so they never turn or turn back mid-move. The tile codes that count as open floor are 15 and
128-132; code 17 (the ghost-house door) is open to every record but Pac-Man's, both ways: watched live, a revived
ghost whose player held down walked up onto the door cell, turned down there and went back into the house, where
it stayed.

Ghost against ghost: the step routine carries a check that would stop a ghost moving to within 8 px of another
unless the distance is growing, but it is behind a flag at 0x801A40B4 that nothing in the program sets, so
ghosts pass through each other.

### The warp tunnel (0x8001E79C, and the tunnel timer in 0x8001EAF0; watched live)

The maze row is 21 cells wide in the program (a one-cell border round the 19 x 21 maze), and the border cells at
the row's two ends are one place: a mover on one border cell's centre, going on outwards, comes out on the other's.
Watched live with a memory watch on the records, centre of the first cell in (cell 1) on one side to the centre of
the first cell in (cell 19) on the other:

- **Pac-Man: 33 frames.** 16 frames to the border cell's centre; the next frame he is on the far border cell's
  centre, with no step that frame; 16 frames on to cell 19.
- **A ghost: 70 frames.** On reaching the border cell's centre it gets a 60-frame timer (record +0x10) and walks
  on out of sight, towards x = -8 px; when the timer reaches 30 it is set down on the far border cell's centre and
  walks in from the next frame: 30 frames from border to border. The two cells either side take 20 frames each
  (the x 1.25 tunnel factor). The tunnel factor is judged by the cell the ghost last left (cells 0-3 and 17-20):
  leaving cell 4 towards the border is full speed, leaving cell 3 is slowed.

## Pellets, fruit and scoring (0x80014274 pellet pickup; 0x80014A54; the round loop 0x8001EAF0)

| Rule | Value |
| --- | --- |
| Pellet | 10 points, on the frame Pac-Man arrives on the cell's centre (watched: the score and the 17-frame window start on the arrival frame) |
| Power pellet | 100 points on top of the pellet's 10 (110 in all), and every ghost not in the eyes state turns frightened. It keeps its heading (no turn round, watched on a player's ghost) and moves at fright speed from the next frame: the ghosts' records (0-3) have already moved in the frame Pac-Man's (4) eats it |
| Frightened time | **600 frames** (10 s). The program also holds 840 frames (14 s) for a seat whose flag (0x80146F00) is clear, but every seat's flag is set at start-up and never cleared, so that branch never runs |
| Blink | in the last 120 frames the frightened look toggles every 8 frames (bit 3 of the timer) |
| Ghost eaten | Pac-Man gets the chain value and the ghost's owner loses it (not below 0); the chain starts at 200 on each power pellet and **doubles per ghost, capped at 1600**; everything freezes after each one: the freeze word (0x801A40CC) is set to **30** on the contact frame, nothing moves for 29 frames, and everything moves again on the frame it reaches 0 (watched). A chain of three watched live: 200, 400, 800, the eaten ghosts' owners (at 0) staying at 0 |
| Fruit | A timer starts each round at 1080 + 60 x (random 0-19) frames, i.e. 18-37 s. It is set when the round is laid out, held through the start jingle, and counts down through the 120-frame "Ready" (watched: 1,620 at set-up, 1,498 on Pac-Man's first step). When it reaches 480 the fruit appears in the middle of the maze (chime + line); at 0 it bursts (stars) and the timer restarts with a new random value, so a fruit shows **600-1740 frames (10-29 s) after the previous one went, for 480 frames (8 s)**, over and over |
| Fruit taken | 400 points to whoever reaches it; a ghost's view radius goes to 200 px for 720 frames (12 s), easing at 1.3 px per frame (so about 77 frames to grow); a popup "400"; the stars burst (30-frame freeze) |
| Maze cleared | everything stops on the frame the last pellet is eaten; popup 1600; on the next frame Pac-Man gets **1600 if his score is still below the target**; if that puts him at or past the target the game ends, else a 240-frame (4 s) pause and the exchange screen, as after a catch: watched live, the screen's state went from 3 to 0 at bonus + 242, the screen's figure for Pac-Man counted the 1600 up at 10 a frame from bonus + 313 to + 472, the state went to 1 and 3 at + 535 and + 536 (the count's end and the 64-frame fade: the start jingle, with no Start to press, since the same player stays Pac-Man), the movers were set on their start cells at + 269 and the fruit timer began its count (Ready) at + 818 |
| Catch | the catcher gets 1600 and Pac-Man loses 1600, not below 0; a 60-frame freeze, then phase 6 for 180 frames (the amber picture and message), then the exchange screen (below). Watched twice: the scores and the freeze word (60) change on the contact frame, the exchange state goes from 3 to 0 at contact + 242, and the exchange count starts 310 and 314 frames after contact, so the screen came up 250-254 frames after contact: 10-14 frames past the program's 240, varying from run to run (the screen loading) |
| First Pac-Man | starts with 1600 |
| Game end | when a score reaches the target the end line plays and the results follow |

Contact is tested on the 3D positions (px units): **a squared distance below 4**, i.e. centres within 2 px, a
quarter cell. Watched live, a catch and an eaten ghost both came with the centres exactly 2.0 px apart, so 2 px
itself counts (the 3D positions carry the rounding). The same 2 px rule wakes a grey stand-in that a coloured ghost touches (0x8001EAF0), and says
which ghost Pac-Man ran into. Ghosts in the eyes state and grey stand-ins cannot catch; a frightened ghost is
eaten instead.

## Seats, stand-ins and their minds

Ghost slots are filled in seat order with the last human always in slot 3; empty slots are stand-ins (grey, no
owner). A stand-in is a computer mover (routine 0x8001D330): grey, it wanders (0x8001A2E0: straight on where it
can, random turns at junctions); frightened, it flees (0x80019540: away from Pac-Man along the axis with the
larger gap, never reversing); woken by a coloured ghost's touch it takes that colour and hunts
(0x8001B60C: straight for Pac-Man's cell; in a two-player game the stand-in in slot 2 aims 28 px, 3.5 cells,
ahead of him instead). Eyes follow a per-stage flow field home (0x80021DC0) at 0.8 px a frame; on arrival the
ghost is whole again: a seat's ghost in its colour, a stand-in grey. Watched live: the eyes stop on the home cell's
centre, and the next frame the ghost is whole and heads up at 0.5 px a frame, its player's presses counting at once
under the usual turning rules; left alone, it walks up to the wall above the door and stops there.

The wake itself (in the round routine, beside the 2 px test) plays effect 0x1817 and starts the particle file's
emitter 3 on the screen layer. Emitter 3 is a smoke puff: seven `mk_smoke` clouds thrown out at once on a circle,
each turned at random, slowing by 0.78 a frame and gone after about 15 frames. It starts over the woken stand-in's
row of the score panel, from a table at 0x800EDD34 of one point per row: (74, 279), (74, 323), (74, 367) and
(74, 411) in the 608 x 448 layout, the rows' ghost icons. It appears only there, not in the maze, the ghosts'
circles or on the handheld.

The panel's leading row has a light effect of its own: the particle file's emitter 26 (`IP2_glow3_i`, a soft glow, drawn
additively in yellow to white over the row's own colour). It is a line of thirteen glows, 140 layout px end to end, rising
1.4 px a frame for 15 frames, a new line every 26 frames. The program keeps one running on the screen layer and moves it
each frame to the row of the highest shown score above 0, from a table at 0x800EDD64: (95, 279), (95, 323), (95, 367)
and (95, 411). Pac-Man starts with 1,600 points, so this is usually his row. On the 30 fps recordings it reads as a
dim grid of bulbs that brightens a row at a time.

The handheld's picture (0x8001D5A4 builds the packet): each mover's x, y, a flags byte (direction, 64 = flashing
frightened look, 32 = eyes, 16 = frightened, colour x 4) and the slot. A grey stand-in and an eaten ghost are
both drawn as eyes.

The view radius a ghost sees in its circle: 100 px normally, 125 px when the seat's flag is clear (see below),
200 px while the fruit effect lasts.

## Hand-over, slots and the handheld (0x80026114; 0x8001D5A4)

After a catch the catcher's seat takes slot 3, the slot that always belongs to whoever is Pac-Man, and the old
Pac-Man's seat takes the catcher's old slot: the slot table swaps those two entries, so every other circle stays
where it was. The scores the panel shows are a second copy that is kept in step for pellets, fruit and eaten
ghosts but not for the catch, which only the exchange screen's count carries across; the handheld gets each
seat's score capped at 99,990 and a 400/200/1600 popup value in hundreds.

The packet to the handheld (one record per mover) holds the rounded x and y, a flags byte and the slot: the
direction in the low bits, 0x10 frightened, 0x20 eyes (an eaten ghost or a grey stand-in), 0x40 the hidden
ghost of the Pac-Man seat or the frightened flash (every 8 frames through the last 120), the colour x 4; on
Pac-Man's own record 0x20 says the fruit is showing.

## Announcer and sounds

The announcer's sound IDs resolve through the disc's audio init table (its instrument bank 2, one instrument per
ID, each holding one wave or two alternates as key regions) to the narration bank's waves, numbered 0-35 as the
sound lab lists them. Which moments call which ID was read from the round loop and the pickup routine:

| Moment | ID | Line(s) |
| --- | --- | --- |
| Round start, after the start jingle / when the circles have zoomed in and the movers set off | 0x2827 / 0x2828 | 32 Ready / 31 Go |
| Power pellet (every one) | 0x2821 | 0 or 1 (alternates); 2 and 3 are on an ID never called |
| Fruit appears / Pac-Man takes it / a ghost of colour 0-3 takes it | 0x2805 / 0x2819 / 0x2801-0x2804 | 8 or 9 / 26 or 27 / 4-7 |
| Ghost eaten, chain value 200 / 400 / 800 and 1600 | 0x2806 / 0x2807 / 0x2808 | 10 / 11 / 12 |
| Pellets left reach 100 and 50 / 25 / 10 (counted before the pellet being eaten is removed) | 0x2820 / 0x2813 / 0x2810 | 33 or 34 / 20 / 18 |
| Leader within 1,000 / 500 of the target (each once, by a high-water mark) | 0x281A / 0x281B | 28 / 29 |
| Catch, by the catcher's colour 0-3 | 0x280A-0x280D | 13-16 |
| Maze cleared / a score reaches the target | 0x280E / 0x281F | 17 / 30 |
| Champion, by colour 0-3 / title | 0x2815-0x2818 / 0x2829 | 22-25 / 35 |

So there are no timed shouts: "Go go go!" and "You can do it!" are the two takes behind the 100- and 50-pellet
calls. The "ten pellets left" and "fruit appeared" alternate takes (19, 9) sit behind the same IDs as their
twins. The loops are exclusive: the eyes siren while any ghost flies home, else the frightened loop while any is
frightened, else the siren, a sequenced sound per stage whose parameter 8 is set to the percentage of pellets left
(0x80021D24), which raises its pitch.

The effects. An effect ID (0x18nn) is category 1, index nn of the sound table at the start of the audio init file
(its header gives each category's count and first entry, 16 bytes each: priority, pitch, volume; the lookup is
0x80045258). The effect sequence (`Seqs/JaiSeqs.arc`, `jasample.bms`) has a table of 33 three-byte addresses at
0x284, one per index, and each entry picks a bank and program and plays a note. In bank 1 each program holds one
wave of the effect bank, numbered as the sound lab lists them:

| ID | Moment (call site) | Wave |
| --- | --- | --- |
| 0x1800 | pellet eaten (0x80014A54) | 9 |
| 0x1801 | the catch's standstill ends: the death sound (round loop, phase 6) | 14 |
| 0x1802 / 0x1804 | the loops | 12 / 10 |
| 0x1803 | fruit taken (400 points) | 13 |
| 0x1805 | ghost eaten | 11 |
| 0x1809 | fruit appears | 6 |
| 0x180E / 0x180F / 0x1810 / 0x1818 | menus: confirm, back, cursor, switch | 2 / 3 / 5 / 4 |
| 0x1815 | power pellet | 8 |
| 0x180A (fruit sight closes), 0x180B (fruit sight widens), 0x1811-0x1814, 0x1816 (fruit gone), 0x1817 (a stand-in woken), 0x1819 (the exchange count) | | none on the disc: these entries set programs 0xF0-0xF7, which are not bank instruments but the sound chip's own built-in waves (the console's sound microcode generates them). They do sound on the real console. Dolphin's high-level DSP emulation does not implement wave source 2, the one the count uses: it plays nothing and warns "Using an unknown/unimplemented sample source: 0002". Its low-level emulation (LLE) plays it |

The sound engine runs on the console's own processor, so an emulator plays these exactly as the console does; the
recordings agree (silence through the exchange count).

### The round's clock (0x800231C4 and the round loop)

The start jingle plays first; when it ends (or after 360 frames at most) the round is in play but held: "Ready"
sounds and the circles zoom in from 256 to 100 units at 1.3 a frame (120 frames). Then "Go", the siren starts
and the movers set off. A catch: 60 frames of standstill, then 180 frames of the amber picture (phase 6), then
the next scene. A cleared maze: phase 3 for 240 frames (its own amber picture, below), then the exchange screen
counting the bonus, then the next round. A score at or past the target ends play at once (the movers stop, the end
line plays).

### The amber picture and its box (0x80015598, every frame)

The phase word (0x801A40DC) is set to 6 for a catch (0x8001ECB0: with a 180-frame timer at 0x801A40D8 and the death
sound 0x1801, 60 frames after contact) and to 3 for a cleared maze (0x8001F138: with a 240-frame timer, on the
bonus's frame, after the clear jingle 0x280E is started and the particle file's emitter 0 is started on the screen
layer at the layout's corner, its pointer kept at 0x801A408C). While it is 6 or 3, the backdrop pane `MES_back`'s
alpha (the halfword 0x801A40C6, zeroed when a round is set up) climbs 5 a frame to 200, and on the frame it gets
there the frame pane `MES_waku` shows with the box: for 6 the `NULL_got` group of `pac_game_mes.blo` (EXCELLENT, the
catcher's icon and number), for 3 the `Cng_NULL` group (CONGRATULATIONS!, Pac-Man's icon and number). So the box
comes 40 frames into the phase: 100 frames after contact, 40 after the clear's bonus (seen between bonus + 38 and
+ 46).

The box wears one player's colours. A colour index comes from the table at 0x800EDD18 (row: the player count word
0x801A30E0, column: the seat; rows `00 FF FF 01`, `00 01 FF 02`, `00 01 02 03`, so seat n is colour n with four
players), and indexes three tables: 0x800EDDD4, the bright colours FF0000, 00FFFF, FF00FF, 00FF00 (the window's
white); 0x800EDDE4, the dark ones 540000, 004060, 500050, 003D00 (the window's black, alpha 0, and its fill, alpha
FF); 0x800EDDF4, the number's colour FF0000, 00FFFF, FF80FF, 00FF00 (P3's pink; the number picture's white, and its
black with alpha 0). The number picture is `p1.bti`..`p4.bti` from a table of names; the layout's own colours are
P1's in `NULL_got` and P4's in `Cng_NULL`.

A cleared maze's stars are emitter 0: a box volume 420 units across, scaled 1.5 by 1.8, centred at (304, 174) in
the 608 x 448 layout (so it spans the picture and as much again above it), 20 stars a frame for the first 10 frames
and then 1.5 a frame for 400 frames, each living 90 frames; a gravity field pulls them down 1 unit a frame per frame
and a random field pushes them every 20 frames, so a star is off the picture within about 30 frames. The picture
(`pm_kira00`, 16 x 16, a quarter of a star mirrored both ways, its shape in the alpha) is drawn added onto the
screen in the colour of the emitter's table: white for 4 frames out of every 11 and black (nothing) for 7, each star
at its own random place in the cycle. Watched (`clear3`): about 30 stars at bonus + 17, about 10 at a time after.

Watched live after a clear (`clear3`, stills 6-8 frames apart from the bonus B): the amber all but none at B + 17,
full by B + 46 with the box up; the picture going to black from about B + 248 to B + 280 (about 8/255 a frame),
black, then the exchange screen fading in from about B + 286 to B + 314; its count from B + 313.

## Exchange screen (0x80022EC8 the count and ready state, 0x8002386C after Start, 0x80026114 its entry)

Watched live with a memory watch on its state, every frame logged, and compared still by still. Frames are counted
from the moment the screen comes up (`f`), and after Start from the press (`L`). Positions are TV pixels.

| When | What happens |
| --- | --- |
| Contact | 60 frames of standstill, then the amber picture (phase 6) for 180 frames, going to black over its last 15: 240 frames in all |
| f 0-26 | the screen fades in from black; the target box stays up throughout, and through the hand-over that follows |
| f 0-60 | nothing moves |
| f 60 on | the shown scores step 10 points a frame towards the new ones (the loser's down, the winner's up) |
| count done | the -steal / +steal texts fade out at 4/255 a frame (64 frames) |
| ready (f = 60 + steal/10 + 64) | the state byte goes 4 then 2: the effects start (particle emitters 14 and 15 at the winner's circle, 11 at the loser's), the tune starts, the handheld icon, arrow and message fade in at 4/255 a frame, and Start (A or START, 0x900) on the handheld counts from here |
| ready + 64 | the icon slides 4 px a frame from the loser's ring x + 28 to the winner's ring x + 12; when it gets there the handheld leaves "look at the TV" for the next round's maze and "Press START!" |
| Start, L 0 | the state byte goes 3; the start jingle starts; the effects stop; the two circles that swap go dark and fade back in at 4/255 a frame with their pictures swapped |
| L 90 | the new Pac-Man's circle shrinks into the icon (to its x + 72, y 368, size 0) over 60 frames; the labels, bars and message fade at 4/255 a frame |
| L 150 | the arrow and icon slide down 8 px a frame |
| L 180 | the other circles fly to the game screen's circles (top-left corners 20,20 / 368,20 / 194,208, 252 across) over 60 frames, each to its ghost slot in the coming round |
| L 240 | the circles fade 6/255 a frame; their P1 / COM tags stay |
| jingle's end (or 360 frames) | the game screen, zoomed out; "Ready" and the zoom-in |

Layout: circles 144 across at x 20 + 152 n, top 140, in the panel's row order; portrait inset 18; tag 38 x 25 at
(+53, +56) from the centre; LOSER / WINNER 144 x 52 at y 96; score bars 144 x 40 at y 288; points moved centred at
y 350; handheld icon 120 x 69 at y 343; arrow 115 x 35 at y 360 centred under the loser, its picture pointing left
and mirrored when the winner is to the right; message 588 x 37 at (26, 428), alpha 159 - 96 cos(2 pi (f - 90) / 120).
(This game draws a plain handheld and its own wording for the icon and the message: the disc's pictures of them
show and name a particular console.)
Each circle wears its seat's colour, the loser's too; the loser's Pac-Man portrait is darkened to 0xA0. A catch
that reaches the target counts the points across and goes to the results, with no icon, arrow or tune.
After a cleared maze (no loser) the screen shows WINNER over Pac-Man's own circle and +1600 under his bar, counted
the same way; no LOSER, arrow, message or effects, and no portrait darkened; the handheld icon fades in under his
circle (its x + 12) at the ready state without sliding, and with nobody to press Start the screen leaves at once
(the start jingle at the ready state, then the after-Start sequence from L 90). Its fade-in comes about 30 frames
later than after a catch, just before the count (above).

The effects (particle file `pacman_particle00.jpc`, emitters started at the circles' centres in the program's
608 x 448 layout space): 14 and 15 are the same ray burst, 15 starting 45 frames later. Each burst puts 12 rays on a
circle of radius 40, one per division, every 91 frames; each ray points out from the centre and lives 91 frames
while a spin field turns them 0.006 rad a frame, so the second emitter's rays fall between the first's. Their colour
runs from white (the texture's bright end, at the centre) to yellow. 11 is a steady drizzle of thin billboards on an
oval band round the loser's circle (spawn rate key-framed 0.1 to 0.7 a frame, looping every 30 frames), falling 1
unit a frame for 45-90 frames, light blue to cyan.

The handheld through the catch (its frames counted from contact, at its own 59.73 a second): Pac-Man stands as he
was for 60 frames; then the death runs through five pictures (sprite tiles 72/73/44/39 at 60, 74/75/106/107 at 64,
76/77/108/109 at 80, 78/79/110/111 at 96, 78/79/160/161 at 112), the spark burst (130/131/162/163) shows from 128
to 144, and he is gone; the maze and the ghosts stay up until the exchange screen at 240. Its death sound starts
with the animation (59 frames after contact) and lasts about 92 frames: a falling warble of six swoops, then two
rising "wah"s.

The handheld makes its own sounds with its own sound chip, apart from the TV's: in the recordings it plays the
"wa-ka" for every pellet (a power pellet too: no sound of its own, no loop while ghosts are frightened), a sweep
down from 430 Hz and back up to 485 when Pac-Man takes the fruit (23 frames), a near-pure tone climbing from about
280 Hz to 1600 when he eats a ghost (29 frames), and its death sound; nothing at the round's start, and nothing else
in the rounds recorded. Here the player looking at the
handheld hears only those, and the TV's sounds while looking at a TV picture.

Its program (`PROOT/gbademo/packman.bin`, Thumb code loaded at 0x02000000) has a small sound driver, read by running
its own code in a CPU emulator (BIOS copy and divide calls supplied) and logging every sound register write and every
mixer call, frame by frame:

- Sounds are started from the messages the TV sends (handler at 0x02004778): a message with top byte 0x0B starts sound
  0 for bit 0x10 (wa-ka), 4 for 0x20 (fruit), 1 for 0x40 (ghost eaten) and 2 for 0x80 (death), through 0x02000EA0,
  which queues a command for the next frame. Sound 3 (a short pulse blip) is in the set but never asked for. There is
  one ghost sound: it does not change along the chain.
- The sound set is at 0x02017100: five 16-bit offsets, then byte-coded tracks (0xC2 n picks instrument n, 0x60-0xBF a
  note with a new length and velocity, below 0x60 a note reusing them, 0xC1 a rest, 0xFF the end).
- The wa-ka is instrument 0, on pulse channel 1: duty 12.5%, envelope 0xF8 (full, steady), frequency registers 1452,
  1575, 1650, 1714, 1750, 1783 (219.9 to 494.6 Hz) a frame each, the envelope set to 0 for one frame and nothing for
  the next, then the same six notes down.
- The other three are samples, mixed in software: timer 0 at 0xF9C4 gives 10,512 samples a second, 176 a frame, sent
  by DMA to FIFO A (left) and FIFO B (right) from double buffers. Each sample has a 16-byte header (length, rate,
  loop start, loop end) and signed 8-bit data: 0x020171D4 (605 samples, 32 kHz) and 0x02017444 (902, 44.1 kHz) for
  the death, 0x020177E4 (201, 44.1 kHz) for the fruit, 0x020178C4 (522, 44.1 kHz) for the ghost. Per frame each voice
  has a step (1/256ths of a sample per output sample) and a volume (0-255); at the centre pan the left volume is
  vol x 63 >> 8 and the right vol x 64 >> 8. The mixer (ARM code copied to 0x030030D4) adds sample x volume into
  16-bit sums, then shifts each down by 7 (towards zero) and clamps it to 8 bits; a voice's position wraps back by the
  loop's length when it passes the loop end. The fruit is two voices on one sample an octave apart (that is the
  "two tones an octave apart" heard in the recordings); the death is the swoops on one sample for 71 frames, then two
  sweeps on another starting at frames 65 and 77, the first overlapping the swoops' fade.

`client/handsound.js` holds those per-frame tables and, with the disc loaded, reads the four samples from the
player's own program and mixes them the same way: its output matches the emulated program's sample for sample, left
and right, for all three sounds. Without the disc the recreations measured from recordings stand in.

The handheld meanwhile: from the start of the exchange a blue screen (palette 3, colour 6) saying "LOOK AT THE TV
SCREEN !", with a TV picture that blinks 32 frames on, 32 off over a still arrow; at the icon's arrival the next
round's maze, panel and blinking "Press START!"; after Start the movers on their start cells until Go.

Sound and music. The exchange state byte (0x801A3184) drives the music; the disc's audio table lists the
streams in order (0 `pacmanBGM00`, 1 `Pac_Arr_Clear`, 2 `Pac_Opening_Comp`, 3 `pacmaniaBGM02`, 4 `BGM03`, 5 `BGM06`,
6 `BGM07`, 7 `Pac_Arr_bgm02`, 8 `Pac_Op_loop73`, 9 `pacmaniaBGM05`) and the program asks for 0xC0000000 + n.

| When | Sound |
| --- | --- |
| Contact | the catcher's "Excellent" (0x280A-D); the playing loop is faded over 60 frames |
| Standstill's end (60 frames) | the death sound (0x1801, wave 14, 1.46 s) on the TV; the handheld plays its own death sound with its death animation (see below) |
| The rest of the amber picture | silence |
| The count | effect 0x1819 every 8th frame while a score still moves, from the sound chip's own waves (see the effect table). Recorded with the low-level DSP emulation: a square-wave G5 (786 Hz) at full level, then five frames later a square-wave B5 (985 Hz) as the G fades over about 4 frames. Left alone, the B dies away over 14 frames (19 frames from the G); the next count cuts it off within a frame. Its loudness (RMS) is 0.46 of the death sound's over its length. Rebuilt as the `count` tone in `client/tones.js`. Fruit gone (0x1816, when the fruit's timer runs out untaken, recorded twice the same way): a square wave running down a semitone every two frames from C5 to C#4 (24 frames), with the same run again ten frames behind at about 0.6 of its level; the run's fundamental is about 1.25 times the count's. Rebuilt as `fruitGone`. The earlier silent recording was made with the high-level emulation, which skips this wave. The three left were recorded by running a copy of the disc whose fruit-expiry call (`li r3, 0x1816` at 0x8001EE0C) was changed to ask for each effect in turn, Pac-Man parked, three expiries each (the copies stay outside the repository). A stand-in woken (0x1817, played by the round routine at 0x8002020C/0x800202D8 when the touch hands over the colour): a near-pure sine hopping to a new pitch about every frame for 18 frames (233, 233, 335, 345, 290, 272, 393, 324, 349, 349, 259, 259, 391, 388, 322, 318, 434, 365 Hz), with a voice an octave under it at about a third of the level on the unsteady notes; the loudest of these tones, 4.7 times the siren's RMS. The fruit sight: a ghost taking the fruit plays 0x180B (0x8001FAA0, after the announcer's colour line); the sight's timer (0x801A40A8) running out plays 0x180A if the sight's size (0x801A40A4) is still above 100, else 0x180B (0x8001EF14). Both are one voice of 27 frames, a tone with its octave at 0.44 and almost nothing above: 0x180B wobbles down from about 600 Hz to 151, 0x180A wobbles up from 152 Hz to about 615, nearly the same run backwards, each at 0.068 of full scale. Rebuilt as `wake`, `sightWide` and `sightBack` |
| Ready | stream 9, `pacmaniaBGM05` (4.05 s, looped), until Start |
| Start | starting stream 0, the start jingle (4.6 s), stops the tune at once; the jingle runs under the hand-over |
| Jingle's end | "Ready" (0x2827), the zoom-in, then "Go" (0x2828) and the siren |

## Memory map (the words the parity rig watches, `tools/parity/rig/Locations.txt`)

| Address | What |
| --- | --- |
| 0x80147AE0 + 0xA0 x slot | the movers' records (slot 4 is Pac-Man): +0 the cell left (x, y halfwords, px, signed: a ghost leaving through the tunnel heads for x = -8), +4 the target, +8 direction (0 left, 1 right, 2 up, 3 down, 0x80 none), moving flag, queued direction, +0xC progress (float px), +0x10 the tunnel timer (halfword), +0x12 frightened (1) or eyes (2), +0x9C turned this move |
| 0x80123834 + 4 x slot | the scores the panel shows, by slot (Pac-Man's last); on the exchange screen the second word holds the figure being counted |
| 0x801A40B8 | Pac-Man's score |
| 0x801A40CC | the freeze counter (30 after an eaten ghost or the fruit, 60 after a catch) |
| 0x801A40D0 | the chain value of the next ghost eaten |
| 0x801A4114 | the fruit timer |
| 0x801A3184 | the exchange screen's state byte |
| 0x801A40A4 | a ghost's view radius (100 normally) |
| 0x801A40DC, 0x801A40C6 | the round's phase word (6 a catch's amber picture, 3 a clear's) and the amber backdrop's alpha (halfword); read from the program, not yet watched |

## Open questions (being checked live)

- (Settled) The per-seat flag at 0x80146F00 is set to 1 for all four seats at start-up (0x8000E774, the settings
  block at 0x80146E60, offset 0xA0) and nothing in the program writes it again, so the fright is always 600 frames
  and the view 100 units: the 840-frame, 125-unit branch is dead code, like the ghost-on-ghost check.
