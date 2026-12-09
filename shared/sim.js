/* Pac-Man Vs. style simulation. Original code.
 * One Pac-Man (sees everything) against up to three ghosts (each sees only a
 * small radius). Runs identically on the server (online) and in the browser (offline).
 * UMD: window.PacSim in the browser, module.exports in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PacSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // '#' wall, '.' pellet, 'o' power pellet, ' ' empty, '=' ghost-house wall,
  // 'D' ghost-house door (ghosts only), '_' house floor / tunnel
  const HALF = [
    '############', '#o..........', '#.###.####.#', '#.###.####.#', '#...........', '#.###.#.####',
    '#.###.#.....', '#.....#.####', '####.##.....', '####.##..==D', '_...##...=__', '#...##...=__',
    '#.##.##..===', '#...........', '#.###.####.#', '#.###.####.#', '#.....#.....', '###.#.#.####',
    '#...#.#.....', '#o..........', '############'
  ];
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up right down left
  const OPP = [2, 3, 0, 1];

  // Values measured from the original game (see FIDELITY.md). Speeds were 0.5 px per frame (normal) and
  // 0.375 px per frame (frightened) at 8 px per cell and 59.7275 frames per second.
  const FPS = 59.94, CELL = 8;             // the console's frame clock; positions are handheld pixels, 8 to a cell (SPEC.md)
  const CFG = {
    tick: 1 / 30,
    // Speeds are the original's frames per cell (SPEC.md, "Movement"): 16 for Pac-Man and every coloured ghost,
    // 21 frightened, 10 for eyes flying home, 24 for a grey stand-in; a ghost on the tunnel row's outer cells runs
    // at 1.25 times its frames per cell (Pac-Man is never slowed there).
    pacSpeed: 8 / 16 * FPS / CELL,
    pelletSlow: 17,                       // after each pellet Pac-Man runs at 16/17 speed for 17 frames (the window restarts on every pellet)
    ghostSpeed: 8 / 16 * FPS / CELL,
    frightSpeed: 8 / 21 * FPS / CELL,
    greySpeed: 8 / 24 * FPS / CELL,
    eyeSpeed: 8 / 10 * FPS / CELL,
    // The warp tunnel (a row open at both edges): the maze's border cells at the row's two ends are one place
    // (SPEC.md). Pac-Man on one border cell's centre is on the other's the next frame; a ghost walks on out of sight
    // and is set down on the far border cell's centre 30 frames after leaving the near one. A ghost is slowed by the
    // factor below while the cell it last left is one of the four at either end, border included (the original tests
    // x < 32 and x > 128 px on its 21-wide row). Watched live, centre of the first cell in to centre of the first cell
    // in on the other side: Pac-Man 33 frames, a ghost 70.
    tunnelSlow: 1 / 1.25, tunnelEnd: 4, tunnelHold: 30 / FPS,
    frightTime: 600 / FPS, frightFlash: 120 / FPS,   // 600 frames; the frightened look blinks through the last 120
    eatFreeze: 30 / FPS,                  // everything stands still for 30 frames after a ghost is eaten
    // Pac-Man's trail: the original's particle emitter 23 (pm_track01, drawn as a stripe in his player's colour), moved
    // onto him every frame, adds a point every 2 frames and each point lives 130 frames (2.17 s).
    trailTime: 130 / FPS, trailEvery: 2 / FPS,
    ghostSight: 4.6,
    // The 3D circle looks down at an angle, so it shows ground out to about 1.3 times the sight radius ahead of the ghost; what the server sends covers all of it.
    viewReach: 1.35,
    catchDist: 0.25,                     // centres within 2 px (a quarter cell): the original's contact test, used for the catch, the eat and the wake
    // Fruit (SPEC.md): a timer of 1080 + 60 x (0..19) frames starts each round; the fruit shows when it reaches 480
    // and bursts at 0, when the timer restarts: one every 10-29 s after the last went, for 8 s. 400 points to whoever
    // takes it; a ghost's view widens for 720 frames.
    fruitPts: 400, fruitStay: 480 / FPS, fruitGapMin: 1080 / FPS, fruitGapStep: 60 / FPS, fruitGapSteps: 20, fruitSightMult: 1.6, fruitSightTime: 720 / FPS,
    clearBonus: 1600, hideAt: 20,          // the bonus only if Pac-Man is still below the target; at 20 pellets left the ghosts' screens stop showing pellets
    pelletPts: 10, powerPts: 110,
    ghostChain: [200, 400, 800, 1600],   // the program's chain: 200 on each power pellet, doubling per ghost, capped at 1600
    stealPts: 1600, startPts: 1600,
    targets: [7000, 10000, 15000], defaultTarget: 7000,
    // Arrangement levels only (shared/arrange.js). From the 1996 arcade game's demo: a dash runs at about 2.5-3 times
    // walking speed; from the handheld port played in an emulator: an arrow fires once, only when crossed in its own
    // direction, you keep steering during the dash, and a ghost hit by a dashing Pac-Man stands dizzy for about 5 s;
    // a jump takes about two thirds of a second. The dash itself is a burst of momentum, measured on the handheld
    // port of the arcade game (cells of 8 px, walking 65 px/s there): it launches at about 4 times walking speed and
    // fades slowly on a straight (about 1.5 walking speeds per second); a turn keeps about 65% of it and then it
    // fades fast (about 4 walking speeds per second); holding the opposite direction brakes hard (about 17 walking
    // speeds per second), then you walk back; a wall stops it dead with a bonk that leaves you dizzy for 0.4 s.
    dashMult: 4, dashDecay: 1.5, dashTurnKeep: 0.65, dashTurnDecay: 4, dashBrake: 17, bonkTime: 0.4, stunTime: 5, jumpTime: 0.6,
    // Capsules appear where the fruit does; which one (or the fruit) is a weighted draw. Red: double speed for 10 s
    // (a ghost instead holds a dash for 10 s: each press of its button fires one like an arrow, 2 s apart at most);
    // cyan: a mirror clone for 10 s; pink: every ghost into the pot in the house for 4 s (a ghost taking it hops
    // to a cell 2-4 away from Pac-Man instead); orange: pellets digested without pausing for 10 s (a ghost drops big pellets that slow
    // Pac-Man); gold: 100 points and nothing else. Points are fruit-like here (the arcade gave 1000).
    speedMult: 2, capsuleTime: 10, dashCool: 2, hopNear: 2, hopFar: 4, potTime: 4, capsulePts: 400, goldPts: 100, bigSlowTime: 0.8, bigSlowSpeed: 0.7, bigPts: 50, bigMax: 10,
    itemOdds: [['fruit', 3], ['red', 2], ['cyan', 2], ['pink', 2], ['orange', 2], ['gold', 1]]
  };

  /** A maze descriptor. rows use: '#' wall, '=' house wall, 'D' door (ghosts only), '.' pellet,
   *  'o' power pellet, ' ' or '_' empty floor. The house is the rectangle ghosts wait in.
   *  `ghosts` are the three ghost start cells; ghosts start outside the house, ready to play. */
  // The eaten ghosts' way home travels packed: two cells (0-5 each) per character of 0-9a-z, about 280 characters for a
  // maze, so a room's whole maze still fits in one message.
  const PACK = '0123456789abcdefghijklmnopqrstuvwxyz';
  function packEyes(a) { let s = ''; for (let i = 0; i < a.length; i += 2) s += PACK[a[i] * 6 + (a[i + 1] || 0)]; return s; }
  function unpackEyes(str, n) {
    if (typeof str !== 'string' || str.length !== Math.ceil(n / 2)) return null;
    const a = new Array(n);
    for (let i = 0; i < str.length; i++) { const v = PACK.indexOf(str[i]); if (v < 0) return null; a[2 * i] = Math.floor(v / 6); if (2 * i + 1 < n) a[2 * i + 1] = v % 6; }
    return a;
  }
  function makeMaze(rows, o) {
    const m = { rows, W: rows[0].length, H: rows.length, pac: o.pac, ghosts: o.ghosts, door: o.door, exit: o.exit, house: o.house, name: o.name || 'maze' };
    if (o.fruit) m.fruit = o.fruit;
    if (o.arrange) m.arrange = o.arrange;      // the "Arrangement" overlay (see shared/arrange.js): pads and capsules
    if (o.eyes) m.eyes = o.eyes;               // the original's table of the eaten ghosts' way home, one 0-5 per cell (MazeData.eyeTables)
    return m;
  }
  const BUILTIN = makeMaze(HALF.map(h => h + h.slice(0, 11).split('').reverse().join('')), {
    name: 'built-in', pac: [11, 13], ghosts: [[8, 8], [14, 8], [11, 8]], door: [11, 9], exit: [11, 8], house: { x0: 10, x1: 12, y0: 10, y1: 11 }
  });

  /** Builds the rules for one maze. All maze-specific numbers live in `maze`. */
  function build(maze) {
  if (!maze.W) maze = makeMaze(maze.rows, maze);      // accept a bare descriptor (as sent over the network)
  const ROWS = maze.rows, W = maze.W, H = maze.H, START = { pac: maze.pac, ghosts: maze.ghosts }, DOOR = maze.door, EXIT = maze.exit, HOUSE = maze.house, FRUIT = maze.fruit || maze.pac;
  // The Arrangement overlay, if any: PADS[k] is a dash arrow or a jump pad, padAt[cell] its index (or -1)
  const ARR = maze.arrange || null, PADS = ARR ? ARR.pads : [];
  const padAt = new Int8Array(W * H).fill(-1); PADS.forEach((p, k) => { padAt[p.y * W + p.x] = k; });

  function wallAt(x, y, who) {
    if (y < 0 || y >= H) return true;
    x = ((x % W) + W) % W;
    const c = ROWS[y][x];
    if (c === '#' || c === '=') return true;
    if (c === 'D') return who !== 'eyes';      // the door: in the computer players' maps only eyes pass it (ghosts' moves: see canGo)
    return false;
  }
  // house interior is ghost-only
  function inHouse(x, y) { return x >= HOUSE.x0 && x <= HOUSE.x1 && y >= HOUSE.y0 && y <= HOUSE.y1; }
  function blocked(x, y, who) { return wallAt(x, y, who) || ((who === 'pac' || who === 'ghost') && inHouse(x, y)); }
  const cellAt = (x, y) => (y < 0 || y >= H) ? '#' : ROWS[y][((x % W) + W) % W];
  // rows open at both edges join their two border cells (see tunnelHold); a ghost on its way through is out of sight at
  // x = W + 0.5 (renderers skip anything at x >= W)
  const TROW = ROWS.map(r => !/[#=]/.test(r[0]) && !/[#=]/.test(r[W - 1]));
  const ringOf = () => W;
  // the cell a mover last left (or stands on): the original's record keeps it, and its tunnel test reads it
  const cellLeft = e => DIRS[e.dir][0] > 0 ? Math.floor(e.x - 0.5 + 1e-9) : DIRS[e.dir][0] < 0 ? Math.ceil(e.x - 0.5 - 1e-9) : Math.floor(e.x);
  const inTunnel = e => TROW[Math.floor(e.y)] && (cellLeft(e) < CFG.tunnelEnd || cellLeft(e) >= W - CFG.tunnelEnd);

  /** Start a round. `scores` (4 numbers) is kept and updated in place, so points carry over between rounds. */
  function newRound(scores, pacPlayer, opts) {
    opts = opts || {};
    const pellets = new Uint8Array(W * H);
    let total = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = ROWS[y][x];
      if ((c === '.' || c === 'o') && !inHouse(x, y)) { pellets[y * W + x] = c === 'o' ? 2 : 1; total++; }
    }
    if (pellets[START.pac[1] * W + START.pac[0]]) { pellets[START.pac[1] * W + START.pac[0]] = 0; total--; }
    return Object.assign({
      pellets, total, left: total, target: opts.target || CFG.defaultTarget,
      frightLeft: 0, chain: 0, over: false, overReason: '', events: [],
      pac: Object.assign(ent(START.pac), { bigSlow: 0, slow: 0 }, ARR ? { dash: 0, turned: false, bonk: 0, air: null, onPad: -1, speedLeft: 0, digest: 0, clone: null } : {}),
      // opts.standin[i]: ghost slot i has nobody playing it and is a grey stand-in: harmless until a ghost player touches it.
      // opts.claims[i]: the ghost slot stand-in i is already woken by (tests only; a match starts every stand-in grey), or -1
      ghosts: START.ghosts.map((g, i) => Object.assign(ent(g), { mode: 'normal', id: i, sightLeft: 0, grey: !!(opts.standin && opts.standin[i]) && !(opts.claims && opts.claims[i] >= 0), standin: !!(opts.standin && opts.standin[i]), claim: opts.standin && opts.standin[i] && opts.claims && opts.claims[i] >= 0 ? opts.claims[i] : -1 }, ARR ? { dash: 0, turned: false, bonk: 0, air: null, onPad: -1, stun: 0, dashLeft: 0, dashCool: 0, clone: null, dropLeft: 0, dropped: 0, potted: false, hopLeft: 0 } : {})),
      // opts.players[i]: the seat playing ghost slot i (kept across rounds by the match); without it, seat order
      gp: opts.players ? opts.players.slice() : null,
      scores: scores || [0, 0, 0, 0], roundScores: [0, 0, 0, 0],
      pacPlayer, tick: 0, catcher: -1, steal: 0, bonus: 0, winner: -1, time: 0,
      eaten: 0, fruitTimer: fruitGap(opts.rng || Math.random), fruit: null, freeze: 0, trail: [], trailLast: -1
    }, ARR ? { big: new Uint8Array(W * H), pot: 0, rng: opts.rng || Math.random, padsUsed: new Uint8Array(PADS.length) } : {});
  }
  // still: at round start every mover stands until its player first presses a direction (the original starts each with no direction)
  function ent(p) { return { x: p[0] + 0.5, y: p[1] + 0.5, dir: 1, want: 1, still: true }; }
  /** The fruit timer's starting value: 1080 + 60 x (0..19) frames in the original. */
  function fruitGap(rng) { return CFG.fruitGapMin + CFG.fruitGapStep * Math.floor(rng() * CFG.fruitGapSteps); }

  // The three non-Pac players take ghost slots 0..2 in seat order, unless the state says who holds which
  // slot (state.gp): the match keeps the slots from round to round, the old Pac-Man taking the catcher's.
  function ghostIndexOf(state, player) {
    if (player === state.pacPlayer) return -1;
    if (state.gp) return state.gp.indexOf(player);
    let gi = 0;
    for (let p = 0; p < 4; p++) { if (p === state.pacPlayer) continue; if (p === player) return gi; gi++; }
    return -1;
  }
  /** Whose colour ghost gi wears: its own player's, the colour of the ghost that woke it up (a stand-in), or -1 for grey. */
  function colorOf(state, gi) {
    const g = state.ghosts[gi];
    return g.grey ? -1 : playerOfGhost(state, g.claim >= 0 ? g.claim : gi);   // claim: the slot of the ghost that woke it
  }
  function playerOfGhost(state, gi) {
    if (state.gp) return gi >= 0 && gi < state.gp.length ? state.gp[gi] : -1;
    let n = 0;
    for (let p = 0; p < 4; p++) { if (p === state.pacPlayer) continue; if (n === gi) return p; n++; }
    return -1;
  }

  function canGo(e, dir, who) {
    const cx = Math.floor(e.x), cy = Math.floor(e.y), nx = cx + DIRS[dir][0], ny = cy + DIRS[dir][1];
    if (who !== 'ghost') return !blocked(nx, ny, who);
    // The door (code 17) is open to every record but Pac-Man's (SPEC.md), both ways: watched live, a revived ghost
    // whose player held down walked up onto the door cell, turned down there and went back into the house. The
    // computer ghosts' maps (blocked) still leave the house out, so they never choose to go in.
    const c = cellAt(nx, ny);
    return c !== '#' && c !== '=';
  }

  // Tile-centre movement, as the original's turning and step routines (SPEC.md, "Movement"): a mover goes centre to
  // centre. A held direction is taken at a centre, or while the mover is still within LATE (3 px of 8) past the
  // centre it last left, if the cell next to that centre that way is open; it is never taken nearer the next centre.
  // A late turn at right angles starts the move from the centre left behind: the mover heads the new way while the
  // old axis drifts back to the centre line at the same rate, a short diagonal. A turn back is taken by the same rule
  // (so not in the second half of a move). Only one change per move: after one, the next waits for the next centre.
  // Eaten ghosts' eyes steer themselves ('eyes': the original runs them on a routine of their own) and turn at will.
  const LATE = 3 / CELL;
  let CLOCK = 0;   // the round's time (s) at the start of this update: the original's frames fall on whole multiples of 1/FPS
  const PASSED = [];   // the cells whose centres Pac-Man reached during this update's move (he eats on reaching a centre)
  function step(e, speed, dt, who, stop) {
    const all = speed * dt; let rem = all;
    let guard = 8;
    const rules = who !== 'eyes';
    while (rem > 1e-9 && guard-- > 0) {
      const cx = Math.floor(e.x) + 0.5, cy = Math.floor(e.y) + 0.5;
      let dx = DIRS[e.dir][0], dy = DIRS[e.dir][1];
      let ahead = (cx - e.x) * dx + (cy - e.y) * dy;
      if (Math.abs(ahead) <= 1e-9 && !e.driftAx) {
        e.x = cx; e.y = cy; ahead = 0;
        if (who === 'pac') PASSED.push(Math.floor(e.y) * W + Math.floor(e.x));
        if (stop && stop(e)) return;                                       // eyes stop on the home cell's centre
        if (e.want !== e.dir && !(rules && e.lock) && canGo(e, e.want, who)) { e.dir = e.want; dx = DIRS[e.dir][0]; dy = DIRS[e.dir][1]; if (rules) e.lock = 1; }
        if (!canGo(e, e.dir, who)) return;
        if (TROW[Math.floor(e.y)] && ((dx < 0 && cx === 0.5) || (dx > 0 && cx === W - 0.5))) {
          // out through the tunnel: the far border cell is the same place. A ghost walks on out of sight first (update()
          // holds it); Pac-Man comes out there the next frame, and that frame takes no step (watched). Eyes are taken to
          // do as Pac-Man does: not watched, and the program's 30-frame walk is on the ghosts' records, which eyes are
          const far = dx < 0 ? W - 0.5 : 0.5;
          if (who === 'ghost') { e.tunnelTo = far; return; }
          e.x = far; rem -= speed / FPS; continue;
        }
      } else if (!rules) {
        if (e.want === OPP[e.dir] && !EYES) { e.dir = e.want; continue; }   // with the original's table, eyes turn only on a centre
      } else if (e.want !== e.dir && !e.lock && !e.driftAx && ahead < 0 && -ahead <= LATE + 1e-9 && canGo(e, e.want, who)) {
        if (e.want === OPP[e.dir]) { e.dir = e.want; e.lock = 2; continue; }   // back the way it came: through the centre it left, no turn there
        e.driftAx = dx ? 'x' : 'y'; e.driftTo = dx ? cx : cy;                    // at right angles: from the centre left behind
        e.dir = e.want; e.lock = 1; continue;
      }
      // distance to the next centre in the heading direction
      const dn = ahead > 1e-9 ? ahead : 1 + ahead;
      const m = Math.min(rem, dn || 1);
      e.x += dx * m; e.y += dy * m; rem -= m;
      if (e.driftAx) {                                                           // the old axis back to the centre line, at the same rate
        const d = e.driftTo - e[e.driftAx];
        if (Math.abs(d) <= m + 1e-9) { e[e.driftAx] = e.driftTo; e.driftAx = null; } else e[e.driftAx] += Math.sign(d) * m;
      }
      const ring = ringOf(e.y);
      if (e.x < 0) e.x += ring; else if (e.x >= ring) e.x -= ring;
      if (m >= (dn || 1) - 1e-9) {
        // landed on a centre: snap exactly; the move is over (a turn back passes the centre it left without stopping)
        e.x = Math.floor(e.x + 1e-7) + 0.5; e.y = Math.floor(e.y + 1e-7) + 0.5;
        if (dx < 0 || dy < 0) { e.x = Math.round(e.x - 0.5) + 0.5; e.y = Math.round(e.y - 0.5) + 0.5; }
        e.driftAx = null; e.lock = e.lock === 2 ? 1 : 0;
        // The original moves once a frame and snaps onto the centre on arriving, dropping the rest of that frame's step
        // (watched live: a ghost slowed to fright speed half way along a cell reached the centre with a short step).
        // So a move starts on a frame: wait for the next one. Whole-frame speeds land on frames and lose nothing.
        if (!e.dash && speed > 0) {
          const f = (CLOCK + (all - rem) / speed) * FPS, wait = Math.ceil(f - 1e-4) - f;
          if (wait > 0) { rem -= wait / FPS * speed; if (rem <= 1e-9) return; }
        }
      }
    }
  }

  // straight-line distance on the maze, as the original measures between its 3D positions (nothing wraps round the
  // tunnel); a ghost out of sight in the tunnel is nowhere near anything
  function dist(a, b) {
    if (a.x >= W || b.x >= W) return Infinity;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  // The original's contact test: a squared distance below 4 px^2 on its 3D positions, which in its arithmetic takes
  // centres exactly 2 px apart too (watched live: a catch and an eaten ghost both came at exactly 2.0 px)
  const touching = (a, b) => dist(a, b) <= CFG.catchDist + 1e-9;

  // ---------- Arrangement pads (no-ops on a plain maze) ----------
  const atCentreOf = e => Math.abs(e.x - Math.floor(e.x) - 0.5) < 1e-6 && Math.abs(e.y - Math.floor(e.y) - 0.5) < 1e-6;
  /** How far an entity could go straight from its cell in direction d before a wall. */
  function freeRun(e, d, who) {
    let n = 0; const t = { x: e.x, y: e.y };
    while (n < W && canGo(t, d, who)) { t.x += DIRS[d][0]; t.y += DIRS[d][1]; n++; if (t.y < 0 || t.y >= H) break; }
    return n;
  }
  /** On a pad's cell. A dash arrow fires once per round, for whoever crosses it moving in the arrow's own direction:
   *  the entity is hurled on at dashMult times its speed (see moveEnt for how that fades). A jump
   *  pad launches the entity towards its partner pad and does not fire again until the cell has been left. */
  function padCheck(s, e, who) {
    if (!ARR || e.x >= W || e.air) return;
    const idx = Math.floor(e.y) * W + Math.floor(e.x);
    if (!(idx >= 0 && idx < W * H)) return;
    const k = padAt[idx];
    const fresh = k !== e.onPad; e.onPad = k;
    if (k < 0) return;
    const pad = PADS[k];
    if (pad.kind === 'dash') {
      if (s.padsUsed[k] || e.dir !== pad.dir || !e.moved) return;
      s.padsUsed[k] = 1; e.dash = CFG.dashMult; e.turned = false; s.events.push('dash');
    } else if (fresh) {
      const to = PADS[pad.pair];
      e.x = pad.x + 0.5; e.y = pad.y + 0.5;
      e.air = { x0: e.x, y0: e.y, x1: to.x + 0.5, y1: to.y + 0.5, t: 0, dur: CFG.jumpTime, to: pad.pair }; s.events.push('jump');
    }
  }
  /** Walking; a dash (e.dash, the current multiple of walking speed) is momentum that fades: slowly on a straight,
   *  fast once you have turned (the turn itself costs a third of it), hard while the opposite direction is held (no
   *  reversing until it is spent, then you walk back). It ends once it is down to walking pace, or at a wall: a bonk
   *  that leaves you dizzy for bonkTime (a wanted turn at the corner is taken instead). */
  function moveEnt(s, e, speed, dt, who) {
    const x0 = e.x, y0 = e.y, d0 = e.dir;
    if (e.dash) {
      const braking = e.want === OPP[e.dir];
      e.dash -= (braking ? CFG.dashBrake : e.turned ? CFG.dashTurnDecay : CFG.dashDecay) * dt;
      if (e.dash <= 1) { e.dash = 0; e.turned = false; }
    }
    if (e.dash) {
      const want = e.want; if (want === OPP[e.dir]) e.want = e.dir;
      step(e, speed * e.dash, dt, who);
      e.want = want;
      if (e.dir !== d0) { e.dash *= CFG.dashTurnKeep; e.turned = true; }
      if (atCentreOf(e) && !canGo(e, e.dir, who) && !(e.want !== e.dir && canGo(e, e.want, who))) { e.dash = 0; e.turned = false; e.bonk = CFG.bonkTime; s.events.push('bonk'); }
      e.px = x0; e.py = y0;
    } else step(e, speed, dt, who);
    e.moved = e.x !== x0 || e.y !== y0;
  }
  /** Whether a dasher's last step (a straight run from px,py to x,y, up to two thirds of a cell) passed within
   *  catchDist of `b`: at dash speed a plain end-of-tick distance check can miss a body it ran straight through. */
  function sweptHit(e, b) {
    if (!e.dash || e.px === undefined || Math.abs(e.x - e.px) > W / 2) return false;
    const vx = e.x - e.px, vy = e.y - e.py, l2 = vx * vx + vy * vy;
    if (!l2) return false;
    const t = Math.max(0, Math.min(1, ((b.x - e.px) * vx + (b.y - e.py) * vy) / l2));
    return Math.hypot(b.x - (e.px + t * vx), b.y - (e.py + t * vy)) <= CFG.catchDist + 1e-9;
  }
  /** Airborne: along the line between the pads; on landing face the longest open run. */
  function flyStep(s, e, who, dt) {
    const a = e.air; a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    e.x = a.x0 + (a.x1 - a.x0) * k; e.y = a.y0 + (a.y1 - a.y0) * k;
    if (k < 1) return;
    e.x = a.x1; e.y = a.y1; e.air = null; e.onPad = a.to;
    let best = 0, bd = e.dir;
    for (let d = 0; d < 4; d++) { const n = freeRun(e, d, who); if (n > best) { best = n; bd = d; } }
    e.dir = e.want = bd; s.events.push('land');
  }

  // ---------- Arrangement items and effects (no-ops on a plain maze) ----------
  const MIRDIR = [0, 3, 2, 1];
  const mirrorX = e => { const ring = ringOf(e.y); return ((W - e.x) % ring + ring) % ring; };
  /** What appears at the fruit spot: the fruit on a plain maze, otherwise a weighted draw. */
  function spawnItem(s) {
    const f = { x: FRUIT[0] + 0.5, y: FRUIT[1] + 0.5, left: Math.min(CFG.fruitStay, s.fruitTimer) };
    if (ARR && ARR.items) {
      const total = CFG.itemOdds.reduce((a, o) => a + o[1], 0); let r = s.rng() * total;
      f.kind = 'fruit'; for (const [k, w] of CFG.itemOdds) { r -= w; if (r < 0) { f.kind = k; break; } }
    }
    s.fruit = f;
  }
  /** The fruit clock (the program's timer at 0x801A4114): the fruit shows when it reaches fruitStay and bursts when it
   *  reaches 0, and then it restarts. It runs through freezes. */
  function fruitClock(s, dt) {
    const wasUp = s.fruitTimer > CFG.fruitStay;
    s.fruitTimer -= dt;
    if (wasUp && s.fruitTimer <= CFG.fruitStay && !s.fruit && s.left > 0) spawnItem(s);
    if (s.fruit) { s.fruit.left = s.fruitTimer; if (s.fruit.left <= 0) { s.fruit = null; s.events.push('fruitgone'); } }
    if (s.fruitTimer <= 0) s.fruitTimer = fruitGap(s.rng || Math.random);
  }
  /** Pac-Man (gi -1) or ghost gi takes what is at the fruit spot. Returns true if the round ended. */
  function takeItem(s, gi) {
    const kind = s.fruit.kind || 'fruit', g = gi >= 0 ? s.ghosts[gi] : null, who = gi >= 0 ? colorOf(s, gi) : s.pacPlayer;
    s.fruit = null; s.fruitTimer = fruitGap(s.rng || Math.random);     // the clock restarts on a take as on a burst
    if (kind === 'fruit') {
      if (g) g.sightLeft = CFG.fruitSightTime;
      if (!g) s.freeze = CFG.eatFreeze;                          // Pac-Man's take stops everything for 30 frames, as a ghost eaten does
      s.events.push(g ? 'fruitghost' : 'fruit'); award(s, who, CFG.fruitPts); return s.over;
    }
    s.events.push(g ? 'capsuleghost' : 'capsule'); s.lastItem = kind;
    if (kind === 'red') { if (g) { g.dashLeft = CFG.capsuleTime; g.dashCool = 0; } else s.pac.speedLeft = CFG.capsuleTime; }
    else if (kind === 'cyan') { const e = g || s.pac; e.clone = { x: mirrorX(e), y: e.y, dir: MIRDIR[e.dir], left: CFG.capsuleTime }; }
    else if (kind === 'pink') { if (g) g.hopLeft = CFG.capsuleTime; else potGhosts(s); }
    else if (kind === 'orange') { if (g) { g.dropLeft = CFG.capsuleTime; g.dropped = 0; g.dropAt = null; } else s.pac.digest = CFG.capsuleTime; }
    award(s, who, kind === 'gold' ? CFG.goldPts : CFG.capsulePts); return s.over;
  }
  /** The pink capsule: every ghost in play is pulled into the house and held there for a while. */
  function potGhosts(s) {
    for (const g of s.ghosts) {
      if (g.mode === 'eyes' || g.grey) continue;
      g.x = DOOR[0] + 0.5; g.y = HOUSE.y0 + 0.5; g.dir = g.want = 0; g.mode = 'normal'; g.dash = 0; g.bonk = 0; g.air = null; g.clone = null; g.potted = true; g.onPad = -1;
      g.hold = 0; g.tunnelTo = null;                                     // out of the tunnel too, if it was on its way through
    }
    s.pot = CFG.potTime; s.events.push('pot');
  }
  /** An open cell around Pac-Man for a hop: hopNear..hopFar cells from him (walking distance, as the crow flies),
   *  never his own cell, not in the house, not a pad, not the fruit spot. If no cell is in that ring, the nearest ones to it. */
  function hopTarget(s) {
    const px = Math.floor(s.pac.x), py = Math.floor(s.pac.y), cells = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (blocked(x, y, 'ghost') || padAt[y * W + x] >= 0 || (x === FRUIT[0] && y === FRUIT[1])) continue;
      const d = Math.abs(x - px) + Math.abs(y - py);
      if (d > 0) cells.push([x, y, d < CFG.hopNear ? CFG.hopNear - d : d > CFG.hopFar ? d - CFG.hopFar : 0]);
    }
    if (!cells.length) return null;
    const best = Math.min(...cells.map(c => c[2])), ring = cells.filter(c => c[2] === best);
    return ring[Math.floor(s.rng() * ring.length)];
  }
  /** Timers for the capsule effects; clones vanish when their time is up. */
  function tickEffects(s, dt) {
    const p = s.pac;
    if (p.speedLeft > 0) p.speedLeft = Math.max(0, p.speedLeft - dt);
    if (p.digest > 0) p.digest = Math.max(0, p.digest - dt);
    if (p.clone && (p.clone.left -= dt) <= 0) { p.clone = null; s.events.push('clonegone'); }
    for (const g of s.ghosts) {
      if (g.dashLeft > 0) g.dashLeft = Math.max(0, g.dashLeft - dt);
      if (g.dashCool > 0) g.dashCool = Math.max(0, g.dashCool - dt);
      if (g.dropLeft > 0) g.dropLeft = Math.max(0, g.dropLeft - dt);
      if (g.clone && (g.clone.left -= dt) <= 0) { g.clone = null; s.events.push('clonegone'); }
      if (g.hopLeft > 0) g.hopLeft = Math.max(0, g.hopLeft - dt);
    }
    if (s.pot > 0 && (s.pot -= dt) <= 0) { s.pot = 0; s.ghosts.forEach(g => { g.potted = false; }); }
  }
  /** A clone shadows its owner: the same moves mirrored about the maze's centre line. */
  function moveClone(e) { if (e.clone) { e.clone.x = mirrorX(e); e.clone.y = e.y; e.clone.dir = MIRDIR[e.dir]; } }
  /** A ghost with the orange capsule leaves big pellets behind it: on each empty cell it has just left. */
  function dropBig(s, g) {
    if (g.x >= W) return;
    const i = Math.floor(g.y) * W + Math.floor(g.x);
    if (g.dropAt === i) return;
    const j = g.dropAt; g.dropAt = i;
    if (j == null || g.dropped >= CFG.bigMax) return;
    const x = j % W, y = Math.floor(j / W);
    if (inHouse(x, y) || cellAt(x, y) === 'D' || s.pellets[j] || s.big[j] || padAt[j] >= 0 || (x === FRUIT[0] && y === FRUIT[1])) return;
    s.big[j] = 1; s.left++; g.dropped++;   // a new dot in the maze: the pellet counter goes up with it and down when it is eaten
  }
  /** Whether a ghost is out of play for touching anything: in the air, dizzy or in the pot. */
  const outOfPlay = g => g.air || g.stun > 0 || g.bonk > 0 || g.potted;

  function award(s, player, pts) {
    s.scores[player] += pts; s.roundScores[player] += pts;
    if (s.scores[player] >= s.target && !s.over) { s.over = true; s.overReason = 'won'; s.winner = player; }
  }

  /** Pac-Man (or his clone) eats what is on the cell under him once he has reached its centre (the original eats on
   *  arriving at a cell, watched live: the score and the slowdown start on the arrival frame). Returns true if the
   *  round ended. */
  function eatCell(s, e) {
    if (e.x >= W) return false;
    const cx = Math.floor(e.x) + 0.5, cy = Math.floor(e.y) + 0.5;
    if ((cx - e.x) * DIRS[e.dir][0] + (cy - e.y) * DIRS[e.dir][1] > 1e-9) return false;   // still short of the centre
    return eatAt(s, Math.floor(e.y) * W + Math.floor(e.x), e === s.pac);
  }
  /** At 30 updates a second a fast Pac-Man (a capsule's speed, a dash) can reach a cell's centre and leave it in one
   *  update: he eats every centre he reached on the way, in order, and his clone the mirrored cells. */
  function eatPassed(s) {
    const here = Math.floor(s.pac.y) * W + Math.floor(s.pac.x);
    for (const pi of PASSED) {
      if (pi === here) continue;                 // the cell he stands in: eatCell, after
      if (eatAt(s, pi, true)) return true;
      const y = Math.floor(pi / W), x = pi % W;
      if (s.pac.clone && eatAt(s, y * W + (W - 1 - x), false)) return true;
    }
    return false;
  }
  function eatAt(s, pi, real) {
    if (ARR && s.big[pi]) {                     // a big pellet dropped by a ghost: a dot like the rest, worth more, and slow to chew
      s.big[pi] = 0; s.left--; s.eaten++; s.events.push('bigpellet'); award(s, s.pacPlayer, CFG.bigPts);
      if (real && !s.pac.dash && !(s.pac.speedLeft > 0) && !(s.pac.digest > 0)) s.pac.bigSlow = CFG.bigSlowTime;   // a slowdown that restarts on each one, not a stop that adds up
      if (s.over) return true;
      if (s.left <= 0) return clearRound(s);
    }
    if (!s.pellets[pi]) return false;
    const power = s.pellets[pi] === 2;
    s.pellets[pi] = 0; s.left--; s.eaten++;
    if (real && !s.pac.dash && !(s.pac.speedLeft > 0) && !(s.pac.digest > 0)) s.pac.slow = CFG.pelletSlow / FPS;
    s.events.push(power ? 'power' : 'pellet');
    if (power) {
      s.frightLeft = CFG.frightTime; s.chain = 0;
      // grey stand-ins too; each keeps its heading (watched live: a player's ghost carried on the same way, at fright
      // speed from the next frame: the ghosts had already moved in the frame Pac-Man ate it)
      s.ghosts.forEach(g => { if (g.mode === 'normal') { g.mode = 'fright'; g.frightAt = s.tick; } });
    }
    award(s, s.pacPlayer, power ? CFG.powerPts : CFG.pelletPts);
    if (s.over) return true;
    if (s.left <= 0) return clearRound(s);
    return false;
  }
  /** The last dot is gone: nothing moves any more, and on the next frame comes the bonus, if Pac-Man is still below
   *  the target, and the end of the round (watched live: the bonus a frame after the last pellet's 10 points). */
  function clearRound(s) {
    if (!s.over) s.clearing = true;
    return true;
  }
  function clearBonus(s) {
    s.clearing = false;
    if (s.scores[s.pacPlayer] < s.target) { s.bonus = CFG.clearBonus; award(s, s.pacPlayer, CFG.clearBonus); }
    s.over = true; s.overReason = s.winner >= 0 ? 'won' : 'cleared';
  }
  /** A frightened ghost is eaten: Pac-Man gains the chain points and the owner loses them (measured on the disc). */
  function eatGhost(s, i) {
    const g = s.ghosts[i];
    g.mode = 'eyes'; s.events.push('eatghost');
    if (g.standin) { g.grey = true; g.claim = -1; }     // a woken stand-in that is eaten goes back to grey
    const pts = CFG.ghostChain[Math.min(s.chain, CFG.ghostChain.length - 1)], owner = g.grey ? -1 : colorOf(s, i);
    if (owner >= 0) { const lose = Math.min(pts, s.scores[owner]); s.scores[owner] -= lose; s.roundScores[owner] -= lose; }
    award(s, s.pacPlayer, pts); s.chain++; s.freeze = CFG.eatFreeze;
    if (ARR) g.clone = null;
    return s.over;
  }
  /** Ghost i (or its clone) catches Pac-Man: steals points and takes over as Pac-Man next round. */
  function catchPac(s, i) {
    const catcher = colorOf(s, i), steal = Math.min(CFG.stealPts, s.scores[s.pacPlayer]);
    s.scores[s.pacPlayer] -= steal; s.roundScores[s.pacPlayer] -= steal;
    s.catcher = catcher; s.steal = steal; s.events.push('catch');
    award(s, catcher, steal);
    s.over = true; s.overReason = s.winner >= 0 ? 'won' : 'caught';
  }

  // inputs: {pac: dir|null, ghosts: [dir|null x3], act: [bool x3] (the action button, Arrangement levels: a hop or a dash)} already mapped from players
  function update(s, inputs, dt) {
    if (s.over) return;
    dt = dt || CFG.tick;
    CLOCK = s.time; s.tick++; s.time += dt; s.events.length = 0;
    if (s.clearing) { clearBonus(s); return; }
    if (s.freeze > 0) {                                        // the standstill after a ghost or the fruit is eaten: the clocks run, nobody moves
      // the original sets its counter to 30 on the contact frame and everything moves again on the frame it reaches 0:
      // 29 still frames (watched live)
      s.freeze = Math.max(0, s.freeze - dt);
      if (s.freeze > 1e-9) {
        if (s.frightLeft > 0) s.frightLeft = Math.max(0, s.frightLeft - dt);
        fruitClock(s, dt);                                      // the program counts the fruit timer down outside the freeze
        return;
      }
    }
    if (ARR) tickEffects(s, dt);

    // Pac-Man
    if (inputs.pac != null) { s.pac.want = inputs.pac; s.pac.still = false; }
    if (s.pac.still) { /* not pressed yet */ }
    else if (s.pac.air) flyStep(s, s.pac, 'pac', dt);
    else if (s.pac.bonk > 0) s.pac.bonk = Math.max(0, s.pac.bonk - dt);     // dizzy against a wall: going nowhere
    else {
      const chewing = s.pac.slow > 0 ? 16 / 17 : 1;                           // the pellet window: 17 frames per cell instead of 16
      if (s.pac.slow > 0) s.pac.slow = Math.max(0, s.pac.slow - dt);
      const heavy = s.pac.bigSlow > 0 && !s.pac.dash ? CFG.bigSlowSpeed : 1;  // after a big pellet: slower for a moment (a dash is not slowed)
      if (s.pac.bigSlow > 0) s.pac.bigSlow = s.pac.dash ? 0 : Math.max(0, s.pac.bigSlow - dt);
      PASSED.length = 0;
      moveEnt(s, s.pac, CFG.pacSpeed * chewing * heavy * (s.pac.speedLeft > 0 ? CFG.speedMult : 1), dt, 'pac');
      if (eatPassed(s)) return;
      padCheck(s, s.pac, 'pac');
    }
    if (!s.pac.air && s.time - s.trailLast >= CFG.trailEvery - dt / 2) { s.trail.push({ x: s.pac.x, y: s.pac.y, t: s.time }); s.trailLast = s.time; }   // to the nearest tick
    while (s.trail.length && s.time - s.trail[0].t > CFG.trailTime) s.trail.shift();
    if (!s.pac.air && eatCell(s, s.pac)) return;
    if (ARR) { moveClone(s.pac); if (s.pac.clone && eatCell(s, s.pac.clone)) return; }
    fruitClock(s, dt);
    if (s.fruit && !s.pac.air && touching(s.pac, s.fruit) && takeItem(s, -1)) return;   // the 2 px contact, as for everything
    if (s.frightLeft > 0) {
      s.frightLeft -= dt;
      if (s.frightLeft <= 0) { s.frightLeft = 0; s.ghosts.forEach(g => { if (g.mode === 'fright') g.mode = 'normal'; }); }
    }

    // Ghosts
    for (let i = 0; i < s.ghosts.length; i++) {
      const g = s.ghosts[i];
      if (g.sightLeft > 0) g.sightLeft = Math.max(0, g.sightLeft - dt);
      if (g.mode === 'eyes') {
        // An eaten ghost flies back to the house by itself (nobody steers it), then plays again. Watched live: the eyes
        // stop on the centre of the home cell, and from the next frame the ghost is whole and heads up at ghost speed,
        // its player's presses counting at once under the usual turning rules (held down, it turned back on the door
        // cell and stayed in the house; left alone, it walked up to the wall above the door and stopped).
        if (eyesHome(g) && atCentreOf(g)) {
          g.mode = 'normal'; g.dir = g.want = 0; g.still = false; g.lock = 0; g.driftAx = null; s.events.push('respawn');
        } else {
          g.want = eyeWant(g);
          step(g, CFG.eyeSpeed, dt, 'eyes', eyesHome);
          if (s.fruit && !g.standin && touching(g, s.fruit) && takeItem(s, i)) return;   // eyes take the fruit too (the program tests the slot only)
          continue;
        }
      }
      if (g.air) { flyStep(s, g, 'ghost', dt); if (ARR) moveClone(g); continue; }          // in the air: out of play until it lands
      if (g.stun > 0) { g.stun = Math.max(0, g.stun - dt); continue; }   // knocked dizzy by a dash: cannot move, catch or take anything
      if (g.bonk > 0) { g.bonk = Math.max(0, g.bonk - dt); continue; }   // dizzy from its own dash into a wall: the same
      if (g.potted) continue;                                            // held in the pot
      const inp = inputs.ghosts[i];
      if (inp != null) { g.want = inp; g.still = false; }
      if (g.hold > 0) {                                                   // out of sight in the tunnel (the action button waits too)
        g.hold -= dt;
        if (g.hold <= 1e-9) { g.hold = 0; g.x = g.tunnelTo; g.tunnelTo = null; }   // set down on the far border cell's centre; it walks in from the next frame
        continue;
      }
      const pressed = !!(inputs.act && inputs.act[i]) && !g.grey;
      if (g.hopLeft > 0 && pressed) {                                      // the hop, on its player's button: off to a cell near Pac-Man
        const t = hopTarget(s);
        if (t) { g.air = { x0: g.x, y0: g.y, x1: t[0] + 0.5, y1: t[1] + 0.5, t: 0, dur: CFG.jumpTime, to: -1 }; g.dash = 0; s.events.push('hop'); continue; }
      }
      if (g.dashLeft > 0 && pressed && !g.dash && !(g.dashCool > 0)) {     // the red capsule's dash, on the button: fired the way it faces, then a cooldown
        g.dash = CFG.dashMult; g.turned = false; g.dashCool = CFG.dashCool; s.events.push('dash');
      }
      if (!g.still) moveEnt(s, g, (g.mode === 'fright' && g.frightAt !== s.tick ? CFG.frightSpeed : g.grey ? CFG.greySpeed : CFG.ghostSpeed) * (inTunnel(g) ? CFG.tunnelSlow : 1), dt, 'ghost');
      if (g.tunnelTo != null && g.x < W) { g.x = W + 0.5; g.hold = CFG.tunnelHold - dt; }   // this frame is the first of the 30
      padCheck(s, g, 'ghost');
      if (ARR) { moveClone(g); if (g.dropLeft > 0) dropBig(s, g); }
      if ((g.grey && g.mode !== 'fright') || g.air) continue;   // a grey stand-in takes no part: no fruit, Pac-Man passes through it; frightened, it can be eaten
      if (s.pac.air) continue;                    // nobody touches Pac-Man while he is in the air
      // any ghost seat that is not a stand-in's, even woken, and even as eyes going home (the program tests the slot only)
      if (s.fruit && !g.standin && !g.grey && touching(g, s.fruit) && takeItem(s, i)) return;
      if (touching(g, s.pac) || (ARR && (sweptHit(s.pac, g) || sweptHit(g, s.pac)))) {
        if (g.mode === 'fright') { if (eatGhost(s, i)) return; }
        else if (g.mode === 'normal' && s.pac.dash) { g.stun = CFG.stunTime; s.events.push('stun'); }   // a dashing Pac-Man knocks a ghost aside and leaves it dizzy
        else if (g.mode === 'normal') { catchPac(s, i); return; }
      }
    }
    // Clones: Pac-Man's mirror eats frightened ghosts and vanishes when a normal one touches it (nothing is stolen);
    // a ghost's mirror catches Pac-Man for its owner, and is eaten (points for Pac-Man, nothing charged) while its owner is frightened.
    if (ARR && !s.pac.air) {
      for (let i = 0; i < s.ghosts.length; i++) {
        const g = s.ghosts[i];
        if (g.grey || g.mode === 'eyes' || outOfPlay(g)) continue;
        if (s.pac.clone && touching(g, s.pac.clone)) {
          if (g.mode === 'fright') { if (eatGhost(s, i)) return; }
          else { s.pac.clone = null; s.events.push('clonegone'); }
        }
        if (g.clone && touching(g.clone, s.pac)) {
          if (g.mode === 'fright') { g.clone = null; s.events.push('eatghost'); award(s, s.pacPlayer, CFG.ghostChain[Math.min(s.chain, CFG.ghostChain.length - 1)]); s.chain++; if (s.over) return; }
          else { catchPac(s, i); return; }
        }
      }
    }
    // A grey stand-in that a ghost passes through takes that ghost's colour and goes hunting for Pac-Man.
    for (const a of s.ghosts) {
      if (!a.grey || a.mode !== 'normal' || a.air) continue;
      for (let j = 0; j < s.ghosts.length; j++) {
        const b = s.ghosts[j];
        if (b === a || b.grey || b.mode !== 'normal' || b.air || !touching(a, b)) continue;
        a.grey = false; a.claim = b.standin && b.claim >= 0 ? b.claim : j; s.events.push('claim');   // woken by slot j (or by whatever woke j)
        break;
      }
    }
  }

  // Eaten ghosts: the direction towards the house from the centre they are about to reach.
  let eyeField = null;
  /** Steer an eaten ghost: turn round if the centre behind is the shorter way home, and choose the turn to make at
   *  the centre ahead (a ghost passes a centre inside a tick, so the choice has to be made beforehand). */
  // With the original's table (a disc maze), the eyes do as its eyes routine (0x80021DC0) does: they decide only on a
  // cell's centre and take that cell's arrow, even when it turns them back, and they come out of the house the moment
  // they reach the cell marked home. The tables are hand-made, so they are followed rather than worked out.
  const EYE_DIR = [-1, 0, 2, 3, 1, -1];   // table code -> DIRS index: 1 up, 2 down, 3 left, 4 right
  const EYES = typeof maze.eyes === 'string' ? unpackEyes(maze.eyes, W * H) : null;
  const eyeCode = (x, y) => EYES && y >= 0 && y < H ? EYES[y * W + ((x % W) + W) % W] : 0;
  const eyesHome = g => EYES ? eyeCode(Math.floor(g.x), Math.floor(g.y)) === 5 : Math.floor(g.x) === DOOR[0] && Math.floor(g.y) === HOUSE.y0;
  function eyeWant(g) {
    if (EYES) {   // the arrow of the centre it stands on or reaches next (taken there by step, which never turns eyes back between centres)
      const cx = Math.floor(g.x), cy = Math.floor(g.y), dx = DIRS[g.dir][0], dy = DIRS[g.dir][1];
      const ahead = (cx + 0.5 - g.x) * dx + (cy + 0.5 - g.y) * dy, past = ahead < -1e-9;
      const d = EYE_DIR[eyeCode(past ? cx + dx : cx, past ? cy + dy : cy)];
      if (d >= 0) return d;
      if (eyeCode(cx, cy)) return g.dir;
    }
    if (!eyeField) eyeField = distMap(DOOR[0], HOUSE.y0, 'eyes');
    const fieldAt = (x, y) => { if (y < 0 || y >= H) return 1e6; const v = eyeField[tileIdx(x, y)]; return v < 0 ? 1e6 : v; };
    let dx = DIRS[g.dir][0], dy = DIRS[g.dir][1];
    const cx = Math.floor(g.x), cy = Math.floor(g.y);
    let ahead = (cx + 0.5 - g.x) * dx + (cy + 0.5 - g.y) * dy;
    if (Math.abs(ahead) > 1e-9) {
      const frontX = ahead > 0 ? cx : cx + dx, frontY = ahead > 0 ? cy : cy + dy;
      const travelled = ahead > 0 ? 1 - ahead : -ahead;
      if (travelled + fieldAt(frontX - dx, frontY - dy) < (1 - travelled) + fieldAt(frontX, frontY) - 1e-6) {
        g.dir = OPP[g.dir]; dx = -dx; dy = -dy; ahead = (cx + 0.5 - g.x) * dx + (cy + 0.5 - g.y) * dy;
      }
    }
    // the centre this ghost reaches next (or stands on)
    const fx = Math.abs(ahead) <= 1e-9 || ahead > 0 ? cx : cx + dx, fy = Math.abs(ahead) <= 1e-9 || ahead > 0 ? cy : cy + dy;
    if (fieldAt(fx, fy) === 0) return g.dir;
    let best = -1, bv = 1e9;
    for (let d = 0; d < 4; d++) {
      if (d === OPP[g.dir]) continue;
      const nx = (fx + DIRS[d][0] + W) % W, ny = fy + DIRS[d][1];
      if (ny < 0 || ny >= H || blocked(nx, ny, 'eyes')) continue;
      const v = fieldAt(nx, ny); if (v < bv || (v === bv && d === g.dir)) { bv = v; best = d; }
    }
    return best < 0 ? OPP[g.dir] : best;
  }

  // What a given player is allowed to see. Pac-Man sees all. The ghost players share one screen in the
  // original, with a circle of sight around each ghost, so a ghost player sees what any ghost sees.
  const sightOf = g => CFG.ghostSight * (g.sightLeft > 0 ? CFG.fruitSightMult : 1);
  function view(s, player) {
    const gi = ghostIndexOf(s, player);
    const me = gi < 0 ? s.pac : s.ghosts[gi];
    const sight = gi >= 0 ? sightOf(me) : CFG.ghostSight;
    const seen = (x, y) => s.ghosts.some(g => Math.hypot(x - g.x, y - g.y) <= sightOf(g) * CFG.viewReach);
    const vis = e => gi < 0 || seen(e.x, e.y);
    const out = {
      tick: s.tick, target: s.target, frightLeft: Math.round(s.frightLeft * 100) / 100, left: s.left, eaten: s.eaten, over: s.over, why: s.overReason,
      pacPlayer: s.pacPlayer, gp: s.gp, scores: s.scores.slice(), rs: s.roundScores.slice(), me: gi, ev: s.events.slice(),
      catcher: s.catcher, steal: s.steal, bonus: s.bonus, winner: s.winner, sight, boost: gi >= 0 ? me.sightLeft : 0, fruitUp: !!s.fruit,
      fruit: s.fruit && vis(s.fruit) ? { x: s.fruit.x, y: s.fruit.y } : null,
      pac: vis(s.pac) ? q(s.pac) : null,
      // the trail Pac-Man leaves: [x, y, age in seconds]; ghosts only see the parts inside a circle of sight
      // (sent thinned: the ends, every corner and every sixth point, which draws the same ribbon from a third of the points)
      trail: thinTrail(s.trail).filter(p => vis(p)).map(p => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round((s.time - p.t) * 100) / 100]),
      // Every ghost is on the shared screen (its own circle and the minimap); `s` is the radius of its circle.
      ghosts: s.ghosts.map((g, i) => Object.assign(q(g), { m: g.potted ? 'r' : g.mode[0], s: sightOf(g), c: colorOf(s, i) }, ARR ? qa(g) : {}))
    };
    if (ARR) {
      out.arr = 1; if (out.pac) Object.assign(out.pac, qa(s.pac));
      if (out.fruit) out.fruit.k = s.fruit.kind || 'fruit';
      out.pot = Math.round(s.pot * 100) / 100;
      out.padsOff = []; s.padsUsed.forEach((u, k) => { if (u) out.padsOff.push(k); });
      out.clones = [];
      if (s.pac.clone && vis(s.pac.clone)) out.clones.push(Object.assign(q(s.pac.clone), { m: 'p', c: s.pacPlayer, of: -1 }));
      s.ghosts.forEach((g, i) => { if (g.clone && vis(g.clone)) out.clones.push(Object.assign(q(g.clone), { m: g.mode[0], c: colorOf(s, i), of: i })); });
      out.big = []; for (let i = 0; i < W * H; i++) if (s.big[i] && (gi < 0 || seen((i % W) + 0.5, Math.floor(i / W) + 0.5))) out.big.push(i);
    }
    if (gi < 0) out.pellets = Array.from(s.pellets);
    else {
      const p = new Array(W * H).fill(0);
      // with CFG.hideAt pellets or fewer left, the ghosts' screens show none, so they cannot wait beside the last ones
      if (s.left > CFG.hideAt) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const v = s.pellets[y * W + x];
        if (v && seen(x + 0.5, y + 0.5)) p[y * W + x] = v;
      }
      out.pellets = p;
    }
    return out;
  }
  function thinTrail(t) {
    return t.filter((p, i) => i === 0 || i === t.length - 1 || i % 6 === 0 ||
      Math.sign(p.x - t[i - 1].x) !== Math.sign(t[i + 1].x - p.x) || Math.sign(p.y - t[i - 1].y) !== Math.sign(t[i + 1].y - p.y));
  }
  function q(e) { return { x: Math.round(e.x * 100) / 100, y: Math.round(e.y * 100) / 100, d: e.dir }; }
  /** The Arrangement extras of an entity, only the ones in play: a (airborne: from, to, progress), ds (dashing: the speed multiple
   *  left), bk (bonked a wall: seconds of dizziness left), st (knocked dizzy: seconds left), sp (Pac-Man's speed capsule: seconds
   *  left), dg (digestion), hp (a ghost's hop: seconds left), dp/dc (a ghost's dash power: seconds left, cooldown left). */
  function qa(e) {
    const o = {};
    if (e.air) o.a = [e.air.x0, e.air.y0, e.air.x1, e.air.y1, Math.round(Math.min(1, e.air.t / e.air.dur) * 100) / 100];
    if (e.dash) o.ds = Math.round(e.dash * 100) / 100;
    if (e.bonk > 0) o.bk = Math.round(e.bonk * 100) / 100;
    if (e.stun > 0) o.st = Math.round(e.stun * 100) / 100;
    if (e.speedLeft > 0) o.sp = Math.round(e.speedLeft * 100) / 100;
    if (e.digest > 0) o.dg = Math.round(e.digest * 100) / 100;
    if (e.hopLeft > 0) o.hp = Math.round(e.hopLeft * 100) / 100;
    if (e.dashLeft > 0) { o.dp = Math.round(e.dashLeft * 100) / 100; if (e.dashCool > 0) o.dc = Math.round(e.dashCool * 100) / 100; }
    return o;
  }

  // ---------- CPU players ----------
  // Levels: 0 easy, 1 normal, 2 hard. The CPU plays by the same rules as a person; only hard-level
  // ghosts get to know where Pac-Man is regardless of distance.
  const T = W * H;
  const tileIdx = (x, y) => y * W + (((x % W) + W) % W);

  /** Shortest-path distances (in tiles) from (sx,sy) over tiles `who` may enter. -1 = unreachable. */
  function distMap(sx, sy, who, skip) {
    const dist = new Int16Array(T).fill(-1);
    const qx = [], qy = [];
    sx = ((Math.floor(sx) % W) + W) % W; sy = Math.floor(sy);
    dist[tileIdx(sx, sy)] = 0; qx.push(sx); qy.push(sy);
    for (let qi = 0; qi < qx.length; qi++) {
      const x = qx[qi], y = qy[qi], d0 = dist[tileIdx(x, y)];
      for (let d = 0; d < 4; d++) {
        const nx = (x + DIRS[d][0] + W) % W, ny = y + DIRS[d][1];
        if (ny < 0 || ny >= H || blocked(nx, ny, who)) continue;
        const i = tileIdx(nx, ny);
        if (dist[i] !== -1 || (skip && skip(nx, ny))) continue;
        dist[i] = d0 + 1; qx.push(nx); qy.push(ny);
      }
    }
    return dist;
  }
  /** First step (direction) of a shortest path from (sx,sy) to the nearest tile satisfying goal(). */
  function pathStep(sx, sy, who, goal, skip) {
    sx = ((Math.floor(sx) % W) + W) % W; sy = Math.floor(sy);
    const seen = new Int8Array(T), first = new Int8Array(T).fill(-1);
    const qx = [sx], qy = [sy]; seen[tileIdx(sx, sy)] = 1;
    for (let qi = 0; qi < qx.length; qi++) {
      const x = qx[qi], y = qy[qi];
      if ((x !== sx || y !== sy) && goal(x, y)) return first[tileIdx(x, y)];
      for (let d = 0; d < 4; d++) {
        const nx = (x + DIRS[d][0] + W) % W, ny = y + DIRS[d][1];
        if (ny < 0 || ny >= H || blocked(nx, ny, who)) continue;
        const i = tileIdx(nx, ny);
        if (seen[i] || (skip && skip(nx, ny))) continue;
        seen[i] = 1; first[i] = (x === sx && y === sy) ? d : first[tileIdx(x, y)];
        qx.push(nx); qy.push(ny);
      }
    }
    return null;
  }
  function exits(e, who) {
    const cx = Math.floor(e.x), cy = Math.floor(e.y), r = [];
    for (let d = 0; d < 4; d++) if (!blocked(cx + DIRS[d][0], cy + DIRS[d][1], who)) r.push(d);
    return r;
  }
  const atCentre = e => Math.abs(e.x - Math.floor(e.x) - 0.5) < 0.05 && Math.abs(e.y - Math.floor(e.y) - 0.5) < 0.05;
  /** Whether a choice made now is taken at this cell: from just short of its centre to the end of the turning window
   *  past it (LATE, see step), with no turn taken in this move yet. */
  const decides = e => { if (e.lock || e.driftAx) return false;
    const along = (e.x - Math.floor(e.x) - 0.5) * DIRS[e.dir][0] + (e.y - Math.floor(e.y) - 0.5) * DIRS[e.dir][1];
    return along >= -0.07 && along <= LATE; };

  /** Earliest time (s) any dangerous ghost could stand on each tile. */
  function ghostArrival(s) {
    const best = new Float32Array(T).fill(1e9);
    for (const g of s.ghosts) {
      if (g.mode === 'eyes' || (g.grey && g.mode !== 'fright')) continue;
      // a frightened ghost cannot hurt Pac-Man until its fright ends: it creeps at the frightened speed until then,
      // and only a tile it reaches after that is a danger
      const fr = g.mode === 'fright' ? Math.max(0, s.frightLeft) : 0;
      // a ghost still inside the house is counted from the exit, a moment later
      const inside = inHouse(Math.floor(g.x), Math.floor(g.y)) || cellAt(Math.floor(g.x), Math.floor(g.y)) === 'D';
      const sx = inside ? EXIT[0] + 0.5 : g.x, sy = inside ? EXIT[1] + 0.5 : g.y, delay = inside ? 1 : 0;
      const dm = distMap(sx, sy, 'ghost');
      for (let i = 0; i < T; i++) if (dm[i] >= 0) {
        const t = delay + (fr > 0 ? fr + Math.max(0, dm[i] - fr * CFG.frightSpeed) / CFG.ghostSpeed : dm[i] / CFG.ghostSpeed);
        if (t < best[i]) best[i] = t;
      }
    }
    return best;
  }

  const pacMemo = new WeakMap();
  function cpuPac(s, rng, level) {
    level = level == null ? 1 : level;
    const p = s.pac;
    if (p.air || p.bonk > 0) return null;             // no steering in the air or while dizzy against a wall
    // Emergency: a dangerous ghost closing head-on in this corridor, reverse right now. A turn back is only taken in
    // the first 3 px out of a centre (the original's rule, see step), else at the next centre: look that much further
    // ahead, twice over, as the ghost closes in at the same time.
    const along = (p.x - Math.floor(p.x) - 0.5) * DIRS[p.dir][0] + (p.y - Math.floor(p.y) - 0.5) * DIRS[p.dir][1];
    const wait = p.lock || along > LATE + 1e-9 ? (along > 0 ? 1 - along : -along) : 0;
    for (const g of s.ghosts) {
      if (g.mode !== 'normal' || g.grey) continue;
      const dx = g.x - p.x, dy = g.y - p.y, ahead = dx * DIRS[p.dir][0] + dy * DIRS[p.dir][1];
      if (ahead > 0 && ahead < (level === 0 ? 1.2 : 2.0) + 2 * wait && Math.abs(dx * DIRS[p.dir][1]) + Math.abs(dy * DIRS[p.dir][0]) < 0.4 && s.frightLeft < 1) {
        const back = OPP[p.dir];
        if (canGo(p, back, 'pac') || !atCentre(p)) return back;
      }
    }
    if (!decides(p)) return null;
    let mem = pacMemo.get(s); if (!mem) pacMemo.set(s, mem = { left: s.left, t: s.time });
    const here = tileIdx(Math.floor(p.x), Math.floor(p.y));
    if (mem.cell === here && mem.at > s.time - 1 && canGo(p, p.dir, 'pac')) return null;   // one choice per cell (a fresh one if stopped at a wall)
    mem.cell = here; mem.at = s.time;
    // Easy level: sometimes just keeps going or turns at random (a human who is not paying attention).
    if (level === 0 && rng() < 0.05) { const ex = exits(p, 'pac'); return ex[Math.floor(rng() * ex.length)]; }   // once a cell: about as often as the old 12% at the junctions it used to notice

    const pd = distMap(p.x, p.y, 'pac');
    const ga = ghostArrival(s);
    // Pac-Man gets bolder the longer he goes without eating: hiding for ever never wins a round.
    let st = pacMemo.get(s); if (!st) pacMemo.set(s, st = { left: s.left, t: s.time });
    if (st.left !== s.left || s.time < st.t) { st.left = s.left; st.t = s.time; }
    const idle = s.time - st.t, nerve = idle < 6 ? 1 : Math.max(0.15, 1 - (idle - 6) / 12);
    const margin = (level === 0 ? 0.9 : level === 1 ? 0.45 : 0.4) * nerve;
    const safe = i => ga[i] - pd[i] / CFG.pacSpeed > margin;
    const sx = Math.floor(p.x), sy = Math.floor(p.y);
    const skip = (x, y) => !safe(tileIdx(x, y)) && !(x === sx && y === sy);

    // 1. While the ghosts are scared: chase the nearest one he can catch with 2.5 s of fright to spare (cutting it finer
    //    gets him caught as it ends; the pellets will still be there afterwards), unless the last few pellets can be
    //    cleared before he would get to it. Easy only chases close ones.
    if (s.frightLeft > 1.5) {
      let bestG = null, bt = 1e9;
      for (const g of s.ghosts) {
        if (g.mode !== 'fright') continue;
        const gi = tileIdx(Math.floor(g.x), Math.floor(g.y)), t = pd[gi] >= 0 ? pd[gi] / (CFG.pacSpeed - CFG.frightSpeed * 0.5) : 1e9;
        if (t < s.frightLeft - 2.5 && (level >= 1 || t < 3) && t < bt) { bt = t; bestG = g; }
      }
      if (bestG && !(s.left <= 30 && clearTime(s, pd) < bt)) {
        const tx = Math.floor(bestG.x), ty = Math.floor(bestG.y); const d = pathStep(p.x, p.y, 'pac', (x, y) => x === tx && y === ty); if (d != null) return keepHeading(p, d, ga, pd, margin);
      }
    }
    // 2. Close ghost and a power pellet we can safely reach: take it.
    const nearest = ga.reduce((m, v, i) => (pd[i] >= 0 && pd[i] < 1 ? Math.min(m, v) : m), 1e9);
    if (level >= 1 && s.frightLeft <= 0 && nearest < 4) {
      const d = pathStep(p.x, p.y, 'pac', (x, y) => s.pellets[y * W + x] === 2, skip);
      if (d != null) return keepHeading(p, d, ga, pd, margin);
    }
    // 3. Best pellet reachable by a path that is safe the whole way, preferring dense areas, and only
    //    if Pac-Man can still get out afterwards (no walking into a pocket whose exit a ghost can close).
    {
      const cands = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (!s.pellets[i] || pd[i] < 0) continue;
        if (!(safe(i) && ga[i] - pd[i] / CFG.pacSpeed > margin + 0.3)) continue;
        let near = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy; if (yy >= 0 && yy < H && s.pellets[tileIdx(x + dx, yy)]) near++; }
        cands.push([near * 0.6 - pd[i] * 1.0 + (s.pellets[i] === 2 ? powerValue(s, pd, nearest) : 0), i]);
      }
      cands.sort((a, b) => b[0] - a[0]);
      for (let k = 0; k < Math.min(cands.length, 10); k++) {
        const i = cands[k][1], tx = i % W, ty = Math.floor(i / W);
        if (!hasEscape(tx, ty, pd[i] / CFG.pacSpeed, ga, margin, level)) continue;
        const d = pathStep(p.x, p.y, 'pac', (x, y) => x === tx && y === ty, skip);
        if (d != null) return keepHeading(p, d, ga, pd, margin);
      }
    }
    // 3b. Nothing eaten for a long time: stop hiding and go for the nearest pellet that is not about to be cut off.
    if (idle > 8 && level >= 0) {
      const slack = idle > 20 ? -3 : 0.25;      // after a long wait, run the gauntlet
      const d = pathStep(p.x, p.y, 'pac', (x, y) => s.pellets[y * W + x] > 0, (x, y) => ga[tileIdx(x, y)] - pd[tileIdx(x, y)] / CFG.pacSpeed < slack && !(x === sx && y === sy));
      if (d != null) return keepHeading(p, d, ga, pd, 0.1);
    }
    // 4. Nothing safe to eat: run to the neighbouring area with the most room, away from ghosts.
    let bestD = null, bv = -1e9;
    for (const d of exits(p, 'pac')) {
      const nx = (sx + DIRS[d][0] + W) % W, ny = sy + DIRS[d][1], i = tileIdx(nx, ny);
      const dm = distMap(nx, ny, 'pac', (x, y) => x === sx && y === sy);
      let room = 0, slackSum = 0;
      for (let k = 0; k < T; k++) if (dm[k] >= 0 && dm[k] < 9) { room++; slackSum += Math.min(3, ga[k] - (dm[k] + 1) / CFG.pacSpeed); }
      const v = (ga[i] - 1 / CFG.pacSpeed) * 4 + slackSum * 0.1 + room * 0.05 + rng() * 0.2 + (d === OPP[p.dir] ? -0.5 : 0);
      if (v > bv) { bv = v; bestD = d; }
    }
    return bestD;
  }
  /** How much a power pellet is worth right now: a lot when ghosts are close enough to be chased down. */
  function powerValue(s, pd, nearest) {
    if (s.frightLeft > 4) return -8;
    let near = 0;
    for (const g of s.ghosts) if (g.mode === 'normal') { const d = pd[tileIdx(Math.floor(g.x), Math.floor(g.y))]; if (d >= 0 && d <= 14) near++; }
    if (nearest < 7) return 8 + 2 * near;
    return near >= 2 ? 3 * near : -6;
  }
  /** Rough time (s) to eat every pellet left: nearest-neighbour gaps summed, plus the walk to the first one. */
  function clearTime(s, pd) {
    const xs = [], ys = [];
    for (let i = 0; i < T; i++) if (s.pellets[i]) { xs.push(i % W); ys.push(Math.floor(i / W)); }
    const n = xs.length; if (!n) return 1;
    let gap = 0, first = 1e9;
    for (let a = 0; a < n; a++) {
      let m = 1e9; for (let b = 0; b < n; b++) if (b !== a) { const d = Math.abs(xs[a] - xs[b]) + Math.abs(ys[a] - ys[b]); if (d < m) m = d; }
      gap += n > 1 ? m : 0;
      const pdi = pd[ys[a] * W + xs[a]]; if (pdi >= 0 && pdi < first) first = pdi;
    }
    return (gap * 1.25 + (first < 1e9 ? first : 0)) / CFG.pacSpeed;
  }
  /** After reaching (gx,gy) at time t0, can Pac-Man keep going through tiles it reaches before any ghost? */
  function hasEscape(gx, gy, t0, ga, margin, level) {
    const need = level === 0 ? 10 : 18, m = margin * 0.7;
    const seen = new Uint8Array(T), qx = [gx], qy = [gy], qt = [t0];
    seen[tileIdx(gx, gy)] = 1;
    let reach = 0, far = 0;
    for (let qi = 0; qi < qx.length; qi++) {
      const x = qx[qi], y = qy[qi], t = qt[qi];
      for (let d = 0; d < 4; d++) {
        const nx = (x + DIRS[d][0] + W) % W, ny = y + DIRS[d][1];
        if (ny < 0 || ny >= H || blocked(nx, ny, 'pac')) continue;
        const i = tileIdx(nx, ny); if (seen[i]) continue;
        const tn = t + 1 / CFG.pacSpeed;
        if (ga[i] - tn <= m) continue;
        seen[i] = 1; reach++; qx.push(nx); qy.push(ny); qt.push(tn);
        if (Math.abs(nx - gx) + Math.abs(ny - gy) >= 6) far++;
      }
    }
    return reach >= need && far >= 3;
  }
  /** Do not dither: keep the current heading when the planner only wants to reverse and ahead is still safe. */
  function keepHeading(p, d, ga, pd, margin) {
    if (d === OPP[p.dir] && canGo(p, p.dir, 'pac')) {
      const ax = (Math.floor(p.x) + DIRS[p.dir][0] + W) % W, ay = Math.floor(p.y) + DIRS[p.dir][1], i = tileIdx(ax, ay);
      if (ga[i] - 1 / CFG.pacSpeed > margin + 0.5) return p.dir;
    }
    return d;
  }

  /** Whether a computer ghost presses its button this tick (dt seconds): a hop about every 3 s while it holds the hop; a dash
   *  about once a second while it holds the dash, is free to fire it and has a clear run of at least 3 cells ahead. */
  function cpuAct(s, gi, rng, dt) {
    const g = s.ghosts[gi];
    if (!ARR || g.grey || g.air || g.stun > 0 || g.bonk > 0 || g.potted || g.mode !== 'normal') return false;
    if (g.hopLeft > 0) return rng() < dt / 3;
    if (!(g.dashLeft > 0) || g.dash || g.dashCool > 0) return false;
    const [dx, dy] = DIRS[g.dir]; let x = Math.floor(g.x), y = Math.floor(g.y);
    for (let n = 0; n < 3; n++) { x += dx; y += dy; if (x < 0 || x >= W || blocked(x, y, 'ghost')) return false; }
    return rng() < dt;
  }
  function cpuGhost(s, gi, rng, level) {
    level = level == null ? 1 : level;
    const g = s.ghosts[gi];
    if (g.mode === 'eyes') return null;           // eaten ghosts steer themselves
    if (g.air || g.stun > 0 || g.bonk > 0 || g.potted) return null;   // no steering in the air, while dizzy or in the pot
    if (!decides(g)) return null;
    const here = tileIdx(Math.floor(g.x), Math.floor(g.y));
    if (g.aiCell === here && g.aiAt > s.time - 1 && canGo(g, g.dir, 'ghost')) return null;   // one choice per cell (a fresh one if stopped)
    g.aiCell = here; g.aiAt = s.time;
    // Just revived: out through the door
    const gx = Math.floor(g.x), gy = Math.floor(g.y);
    if (inHouse(gx, gy) || cellAt(gx, gy) === 'D') return gx === DOOR[0] ? 0 : (gx < DOOR[0] ? 1 : 3);
    const ex = exits(g, 'ghost'), fwd = ex.filter(d => d !== OPP[g.dir]);
    const pool = fwd.length ? fwd : ex;
    if (g.grey) return pool.includes(g.dir) && rng() < 0.7 ? g.dir : pool[Math.floor(rng() * pool.length)];     // a stand-in just wanders
    if (g.mode === 'fright' && s.frightLeft > 0) {
      const dm = distMap(s.pac.x, s.pac.y, 'ghost');
      let best = pool[0], bv = -1;
      for (const d of pool) { const i = tileIdx(Math.floor(g.x) + DIRS[d][0], Math.floor(g.y) + DIRS[d][1]); const v = (dm[i] < 0 ? 0 : dm[i]) + rng() * 1.5; if (v > bv) { bv = v; best = d; } }
      return best;
    }
    if (s.fruit && level >= 1 && dist(g, s.pac) > 5) {
      const fx = Math.floor(s.fruit.x), fy = Math.floor(s.fruit.y), d = pathStep(g.x, g.y, 'ghost', (x, y) => x === fx && y === fy);
      if (d != null && distMap(g.x, g.y, 'ghost')[tileIdx(fx, fy)] <= 9) return d;
    }
    let tx = -1, ty = -1;
    const tm = team(s, level), me = tm.rank[gi];
    if (g.standin) {
      // A woken stand-in hunts Pac-Man down: it always knows where he is and goes straight for him.
      tx = Math.floor(s.pac.x); ty = Math.floor(s.pac.y);
    } else if (tm.has && !(level === 0 && rng() < 0.2)) {
      // Pac-Man is known (seen now, or just out of sight). The nearest ghost chases; the others cut him off ahead.
      const px = Math.floor(tm.px), py = Math.floor(tm.py);
      tx = px; ty = py;
      if (tm.live && me > 0 && level >= 1) {
        const dm = distMap(g.x, g.y, 'ghost'), route = tm.route, reach = me === 1 ? 5 : 11;
        for (let j = Math.min(reach, route.length) - 1; j >= 0; j--) {
          const i = tileIdx(route[j][0], route[j][1]);
          if (dm[i] > 0 && dm[i] / CFG.ghostSpeed < (j + 1) / CFG.pacSpeed - 0.15) { tx = route[j][0]; ty = route[j][1]; break; }
        }
      }
    } else {
      // Pac-Man is not in sight: patrol where pellets remain, each ghost its own part of the maze.
      const cur = tm.patrol[gi];
      const arrived = cur >= 0 && Math.abs(cur % W + 0.5 - g.x) + Math.abs(Math.floor(cur / W) + 0.5 - g.y) <= 1;
      if (arrived) tm.visit.set(cur, s.time);
      if (cur >= 0 && (s.pellets[cur] || s.left <= CFG.hideAt) && !arrived) { tx = cur % W; ty = Math.floor(cur / W); }
      else {
        const dm = distMap(g.x, g.y, 'ghost'); let bi = -1, bv = -1e9;
        for (let i = 0; i < T; i++) {
          const blind = s.left <= CFG.hideAt;             // pellets are not shown to ghosts any more: roam instead
          if ((!blind && !s.pellets[i]) || dm[i] < 0 || (blind && dm[i] < 3)) continue;
          const x = i % W, y = Math.floor(i / W);
          let near = 0; if (!blind) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy; if (yy >= 0 && yy < H && s.pellets[tileIdx(x + dx, yy)]) near++; }
          let v = near * 0.5 - dm[i] * 0.25 + (s.pellets[i] === 2 ? 3 : 0) + rng() * 0.8;
          const vt = tm.visit.get(i); if (vt != null && s.time - vt < 30) v -= 10 - (s.time - vt) / 4;     // swept recently
          if (tm.seen > -1e8) v -= Math.hypot(x - tm.px, y - tm.py) * 0.35;     // Pac-Man was last seen over there
          for (let o = 0; o < s.ghosts.length; o++) if (o !== gi && tm.patrol[o] >= 0 && Math.abs(tm.patrol[o] % W - x) + Math.abs(Math.floor(tm.patrol[o] / W) - y) < 7) v -= 6;
          if (v > bv) { bv = v; bi = i; }
        }
        tm.patrol[gi] = bi; if (bi >= 0) { tx = bi % W; ty = Math.floor(bi / W); }
      }
    }
    if (tx >= 0) {
      const dt = distMap(tx, ty, 'ghost'), val = d => { const i = tileIdx(Math.floor(g.x) + DIRS[d][0], Math.floor(g.y) + DIRS[d][1]); return dt[i] < 0 ? 1e6 : dt[i]; };
      let best = -1, bv = 1e9;
      for (const d of pool) { const v = val(d) + rng() * 0.3; if (v < bv) { bv = v; best = d; } }
      const back = ex.includes(OPP[g.dir]) ? OPP[g.dir] : -1;
      if (back >= 0 && val(back) < bv - 0.5) best = back;     // turn round only when that is much shorter
      if (best >= 0) return best;
    }
    if (!pool.length) return OPP[g.dir];
    if (pool.includes(g.dir) && rng() < 0.55) return g.dir;
    return pool[Math.floor(rng() * pool.length)];
  }

  // The ghosts play as a team: they share what any of them sees, and take turns being the chaser.
  const teams = new WeakMap();
  function team(s, level) {
    let t = teams.get(s);
    if (!t) teams.set(s, t = { tick: -1, seen: -1e9, px: 0, py: 0, patrol: s.ghosts.map(() => -1), visit: new Map() });
    if (t.tick === s.tick) return t;
    t.tick = s.tick;
    const sight = level === 0 ? CFG.ghostSight : level === 1 ? CFG.ghostSight * CFG.fruitSightMult : 1e9;
    t.live = s.ghosts.some(g => g.mode !== 'eyes' && !g.grey && dist(g, s.pac) <= sight);
    if (t.live) { t.seen = s.time; t.px = s.pac.x; t.py = s.pac.y; }
    t.has = t.live || s.time - t.seen < (level === 0 ? 4 : level === 1 ? 8 : 1e9);
    t.route = [];
    if (t.live) {
      const p = s.pac; let x = Math.floor(p.x), y = Math.floor(p.y), d = p.dir;
      for (let k = 0; k < 12; k++) {
        const ok = e => !blocked((x + DIRS[e][0] + W) % W, y + DIRS[e][1], 'pac');
        if (!ok(d)) { const opts = [0, 1, 2, 3].filter(e => e !== OPP[d] && ok(e)); d = opts.length ? opts[0] : OPP[d]; }
        x = (x + DIRS[d][0] + W) % W; y += DIRS[d][1]; t.route.push([x, y]);
      }
    }
    // ghosts ordered by how close they are to Pac-Man (0 = nearest = the chaser)
    const pd = distMap(s.pac.x, s.pac.y, 'ghost');
    const order = s.ghosts.map((g, i) => [i, g.mode === 'normal' && !g.grey ? (pd[tileIdx(Math.floor(g.x), Math.floor(g.y))] + 1e3) % 1e3 : 1e4]).sort((a, b) => a[1] - b[1]);
    t.rank = []; order.forEach(([i], r) => { t.rank[i] = r; });
    return t;
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  return { W, H, ROWS, DIRS, OPP, CFG, START, maze, newRound, update, view, cpuGhost, cpuPac, cpuAct, ghostIndexOf, playerOfGhost, colorOf, mulberry, wallAt, dist };
  }

  const api = build(BUILTIN);
  api.create = build; api.makeMaze = makeMaze; api.BUILTIN = BUILTIN; api.packEyes = packEyes; api.unpackEyes = unpackEyes;
  return api;
});
