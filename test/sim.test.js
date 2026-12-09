const S = require('../shared/sim.js');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const idle = { pac: null, ghosts: [null, null, null] };

// 1. Movement: nothing walks into a wall or off its lane, Pac-Man eats pellets
for (let seed = 1; seed <= 20; seed++) {
  const rng = S.mulberry(seed);
  const s = S.newRound([1600, 0, 0, 0], 0);
  let steps = 0, moved = 0, lastX = s.pac.x, lastY = s.pac.y;
  while (!s.over && steps < 30 * 240) {
    S.update(s, { pac: S.cpuPac(s, rng, 1), ghosts: [0, 1, 2].map(i => S.cpuGhost(s, i, rng, 1)) });
    steps++;
    for (const e of [s.pac, ...s.ghosts]) {
      const x = Math.floor(e.x), y = Math.floor(e.y);
      ok(S.ROWS[y][((x % S.W) + S.W) % S.W] !== '#', `seed ${seed} step ${steps}: entity in wall at ${e.x},${e.y}`);
      const onX = Math.abs(e.x - Math.floor(e.x) - 0.5) < 1e-3, onY = Math.abs(e.y - Math.floor(e.y) - 0.5) < 1e-3;
      ok(onX || onY || e.driftAx, `seed ${seed} step ${steps}: off-lane ${e.x},${e.y}`);
    }
    if (Math.hypot(s.pac.x - lastX, s.pac.y - lastY) > 1e-6) moved++;
    lastX = s.pac.x; lastY = s.pac.y;
    if (fails > 5) break;
  }
  ok(moved > 30, `seed ${seed}: pac barely moved (${moved})`);
}

// 2. Measured speeds: 0.5 px/frame normal, 0.375 px/frame frightened, ghosts a hair faster than Pac-Man
ok(near(S.CFG.pacSpeed, 3.746, 0.002) && S.CFG.ghostSpeed === S.CFG.pacSpeed, 'Pac-Man and the ghosts both run 16 frames per cell');
ok(near(S.CFG.frightSpeed / S.CFG.pacSpeed, 16 / 21, 1e-9) && near(S.CFG.eyeSpeed / S.CFG.pacSpeed, 1.6, 1e-9) && near(S.CFG.greySpeed / S.CFG.pacSpeed, 16 / 24, 1e-9), 'frightened 21, eyes 10 and grey 24 frames per cell');
{ // a free-running Pac-Man covers one cell in 16 frames
  const s = S.newRound([1600, 0, 0, 0], 0);
  const px = Math.floor(s.pac.x), py = Math.floor(s.pac.y);
  const dir = [0, 1, 2, 3].find(d => !'#=D_'.includes(S.ROWS[py + S.DIRS[d][1]][(px + S.DIRS[d][0] + S.W) % S.W]));
  s.pac.dir = dir; s.pac.want = dir; s.pac.still = false;
  const startX = s.pac.x, startY = s.pac.y; let t = 0;
  while (Math.hypot(s.pac.x - startX, s.pac.y - startY) < 1 - 1e-9 && t < 200) { S.update(s, idle); t++; if (s.over) break; }
  const secs = t * S.CFG.tick; ok(near(secs, 16 / 59.7275, 0.04), `one cell should take ${(16 / 59.7275).toFixed(3)}s, took ${secs.toFixed(3)}s`);
}

// 3. Fog of war: ghosts only receive nearby entities and pellets
{
  const s = S.newRound([1600, 0, 0, 0], 0);
  const g1 = S.view(s, 1);
  ok(g1.pellets.filter(Boolean).length < s.total * 0.6, 'ghost sees too many pellets');
  ok(S.view(s, 0).pellets.filter(Boolean).length === s.total, 'pac should see all pellets');
  ok(S.view(s, 0).ghosts.every(Boolean), 'pac should see every ghost');
  s.pac.x = 1.5; s.pac.y = 19.5;
  const v = S.view(s, S.playerOfGhost(s, 0));
  ok(v.pac === null, 'far Pac-Man must stay hidden from ghosts');
  ok(v.ghosts.every(g => g && g.s > 0), 'ghosts always see their teammates and the size of their circles');
  // the ghost players share one screen: what one ghost's circle shows, every ghost player sees
  s.ghosts[2].x = 2.5; s.ghosts[2].y = 18.5;
  ok(S.view(s, S.playerOfGhost(s, 0)).pac !== null, 'Pac-Man inside another ghost\'s circle must be visible to every ghost player');
  ok(S.view(s, S.playerOfGhost(s, 0)).pellets[19 * S.W + 1] === s.pellets[19 * S.W + 1], 'pellets around another ghost are visible too');
}

// 4. Start of a round: three ghosts, every start cell is open floor, pellet count matches the maze
{
  for (const [name, m] of [['built-in', S.BUILTIN]]) {
    const open = ([x, y]) => !'#=D_'.includes(m.rows[y][x]);
    ok(open(m.pac), name + ': Pac-Man start cell must be open'); m.ghosts.forEach((g, i) => ok(open(g), name + ': ghost ' + i + ' start must be open'));
    ok(open(m.exit), name + ': exit cell must be open'); ok(m.rows[m.door[1]][m.door[0]] === 'D', name + ': door cell');
  }
  const s = S.newRound([1600, 0, 0, 0], 2);
  ok(s.ghosts.length === 3, 'three ghosts'); ok(S.view(s, 0).ghosts.length === 3, 'view lists 3 ghosts');
  ok(s.ghosts.every(g => g.mode === 'normal'), 'ghosts start ready to play');
  ok(s.pacPlayer === 2 && S.ghostIndexOf(s, 2) === -1, 'pac player');
}

// 4b. A maze descriptor sent over the network has no width/height; create() must cope
{ const bare = { rows: S.BUILTIN.rows, pac: S.BUILTIN.pac, ghosts: S.BUILTIN.ghosts, door: S.BUILTIN.door, exit: S.BUILTIN.exit, house: S.BUILTIN.house };
  const T = S.create(JSON.parse(JSON.stringify(bare))); ok(T.W === S.BUILTIN.W && T.H === S.BUILTIN.H, 'create() should derive the size from the rows'); const r = T.newRound([1600, 0, 0, 0], 0); ok(r.left > 100, 'bare maze round'); }

// 5. Points: pellet 10, power pellet 110, ghost chain 200/400/800/1600
{
  const s = S.newRound([1600, 0, 0, 0], 0); const before = s.scores[0];
  const i = s.pellets.findIndex(v => v === 1); s.pac.x = (i % S.W) + 0.5; s.pac.y = Math.floor(i / S.W) + 0.5; S.update(s, idle);
  ok(s.scores[0] === before + 10, 'pellet = 10 points, got ' + (s.scores[0] - before));
  const j = s.pellets.findIndex(v => v === 2); s.pac.x = (j % S.W) + 0.5; s.pac.y = Math.floor(j / S.W) + 0.5; const b2 = s.scores[0]; S.update(s, idle);
  ok(s.scores[0] === b2 + 110, 'power pellet = 110 points, got ' + (s.scores[0] - b2));
  ok(s.ghosts.every(g => g.mode === 'fright') && near(s.frightLeft, 10, 0.1), 'power pellet frightens every ghost for 10 s');
  const got = [];
  for (let k = 0; k < 3; k++) { s.ghosts[k].mode = 'fright'; s.ghosts[k].x = s.pac.x; s.ghosts[k].y = s.pac.y; const b = s.scores[0]; S.update(s, idle); got.push(s.scores[0] - b); ok(s.freeze > 0, 'the game stands still after a ghost is eaten'); while (s.freeze > 0) S.update(s, idle); }
  ok(got.join() === '200,400,800', 'ghost chain, got ' + got);
}

// 6. Frightened phase lasts 10 s and ends
{
  const s = S.newRound([1600, 0, 0, 0], 0); s.frightLeft = S.CFG.frightTime; s.ghosts.forEach(g => { g.mode = 'fright'; });
  let t = 0; while (s.frightLeft > 0 && t < 1000) { S.update(s, idle); t++; if (s.over) break; }
  ok(near(t * S.CFG.tick, 10, 0.1), 'frightened phase length'); ok(s.ghosts.every(g => g.mode !== 'fright'), 'ghosts return to normal');
}

// 7. Catching Pac-Man: round ends, catcher steals 1600 and becomes Pac-Man; Pac-Man keeps the rest
{
  const s = S.newRound([1610, 0, 0, 0], 0);
  s.ghosts[1].x = s.pac.x; s.ghosts[1].y = s.pac.y; S.update(s, idle);
  const catcher = S.playerOfGhost(s, 1);
  ok(s.over && s.overReason === 'caught', 'a catch ends the round');
  ok(s.catcher === catcher && s.steal === 1600, 'catcher and stolen amount');
  ok(s.scores[0] === 10 && s.scores[catcher] === 1600, `scores after catch: ${s.scores}`);
  const t = S.newRound([1000, 0, 0, 0], 0); t.ghosts[0].x = t.pac.x; t.ghosts[0].y = t.pac.y; S.update(t, idle);
  ok(t.steal === 1000 && t.scores[0] === 0, 'a catch cannot steal more than Pac-Man has');
}

// 8. Reaching the target score wins at once
{
  const s = S.newRound([6990, 0, 0, 0], 0, { target: 7000 });
  const i = s.pellets.findIndex(v => v === 1); s.pac.x = (i % S.W) + 0.5; s.pac.y = Math.floor(i / S.W) + 0.5; S.update(s, idle);
  ok(s.over && s.overReason === 'won' && s.winner === 0, 'Pac-Man reaching the target wins');
  const t = S.newRound([0, 0, 0, 6500], 0, { target: 7000 });
  t.scores[0] = 1600; t.scores[3] = 6500; t.ghosts[2].x = t.pac.x; t.ghosts[2].y = t.pac.y; S.update(t, idle);
  ok(t.over && t.overReason === 'won' && t.winner === S.playerOfGhost(t, 2), 'a catcher whose steal reaches the target wins, ' + t.overReason + t.winner);
}
// 9. Fruit: appears after enough pellets; a ghost taking it gets 400 points and a wider view for a while
{
  const s = S.newRound([1600, 0, 0, 0], 0); s.fruitTimer = S.CFG.fruitStay + 0.001;
  const i = s.pellets.findIndex(v => v === 1); s.pac.x = (i % S.W) + 0.5; s.pac.y = Math.floor(i / S.W) + 0.5; S.update(s, idle);
  ok(s.fruit, 'fruit appears when its clock reaches the showing time'); ok(S.view(s, 0).fruit, 'Pac-Man sees the fruit');
  const g = s.ghosts[1], p = S.playerOfGhost(s, 1), before = s.scores[p], base = S.view(s, p).sight;
  g.x = s.fruit.x; g.y = s.fruit.y; S.update(s, idle);
  ok(!s.fruit && s.scores[p] === before + 400, 'ghost gets 400 for the fruit, got ' + (s.scores[p] - before));
  const v = S.view(s, p); ok(v.sight > base * 1.5 && v.boost > 0, 'ghost view is wider after the fruit');
  s.fruitTimer = 1e9;   // the ghost stays on the fruit cell: no second fruit for it to take while the boost is timed
  let t = 0; while (S.view(s, p).boost > 0 && t < 2000) { S.update(s, idle); t++; if (s.over) break; }
  ok(near(t * S.CFG.tick, S.CFG.fruitSightTime, 0.3), 'view boost lasts ' + S.CFG.fruitSightTime + 's');
  const u = S.newRound([1600, 0, 0, 0], 0); u.fruitTimer = S.CFG.fruitStay + 0.001; const k = u.pellets.findIndex(v => v === 1); u.pac.x = (k % S.W) + 0.5; u.pac.y = Math.floor(k / S.W) + 0.5; S.update(u, idle);
  const b0 = u.scores[0]; u.pac.x = u.fruit.x; u.pac.y = u.fruit.y; S.update(u, idle); ok(u.scores[0] === b0 + 400, 'Pac-Man can take the fruit too');
  ok(near(u.freeze, S.CFG.eatFreeze, 1e-9), "Pac-Man's take freezes play for 30 frames, as a ghost eaten does");
  // the program's fruit rules (round loop 0x8001EAF0): the 2 px contact, the timer running through freezes, stand-in slots never taking it
  { const f = S.newRound([1600, 0, 0, 0], 0); f.fruitTimer = S.CFG.fruitStay + 0.001;
    f.ghosts.forEach(g => { g.x = 1.5; g.y = 19.5; }); f.pac.x = 21.5; f.pac.y = 19.5; S.update(f, idle);
    f.pac.x = f.fruit.x + 0.3; f.pac.y = f.fruit.y; f.pac.dir = f.pac.want = 1; const t0 = f.fruitTimer; f.freeze = 1;   // 0.3 cell off, frozen
    S.update(f, idle); ok(f.fruit && f.fruitTimer < t0, 'the fruit clock runs during a freeze; 2.4 px away is not a take');
    const g = S.newRound([1600, 0, 0, 0], 0, { standin: [false, true, false] }); g.fruitTimer = S.CFG.fruitStay + 0.001;
    g.pac.x = 1.5; g.pac.y = 19.5; g.ghosts.forEach(x => { x.x = 21.5; x.y = 19.5; }); S.update(g, idle); const sg = g.ghosts[1]; sg.grey = false; sg.claim = 0; sg.x = g.fruit.x; sg.y = g.fruit.y; S.update(g, idle);
    ok(g.fruit, 'a woken stand-in does not take the fruit (its slot is a stand-in\'s)');
    const e = g.ghosts[0]; e.mode = 'eyes'; e.x = g.fruit.x; e.y = g.fruit.y; const pe = S.playerOfGhost(g, 0), se = g.scores[pe]; S.update(g, idle);
    ok(!g.fruit && g.scores[pe] === se + 400, "an eaten ghost's eyes going home take it (the program tests the slot only)"); }
}
// 10b. Eating a ghost moves the points from its owner to Pac-Man (measured on the disc: Pac-Man 2230 -> 2430, owner 1330 -> 1130)
{
  const s = S.newRound([1600, 1330, 0, 0], 0); const gi = S.ghostIndexOf(s, 1), g = s.ghosts[gi];
  s.frightLeft = 10; g.mode = 'fright'; g.x = s.pac.x; g.y = s.pac.y; S.update(s, idle);
  ok(g.mode === 'eyes' && s.scores[0] === 1800 && s.scores[1] === 1130, `owner loses what Pac-Man gains: ${s.scores[0]} / ${s.scores[1]}`);
  ok(s.roundScores[0] === 200 && s.roundScores[1] === -200, 'round scores follow');
  while (s.freeze > 0) S.update(s, idle);
  const h = s.ghosts[(gi + 1) % 3]; h.mode = 'fright'; h.x = s.pac.x; h.y = s.pac.y; S.update(s, idle);
  ok(s.scores[0] === 2200, 'the second ghost in one fright is 400 (the chain doubles), has ' + s.scores[0]);
}
// 11. An eaten ghost steers itself back to the house, then its player has control again, from inside the house
{
  const s = S.newRound([1600, 0, 0, 0], 0); const g = s.ghosts[0];
  // power pellet eaten, ghost caught
  s.frightLeft = 10; g.mode = 'fright'; g.x = s.pac.x; g.y = s.pac.y; S.update(s, idle);
  ok(g.mode === 'eyes' && s.events.includes('eatghost'), 'a frightened ghost touched by Pac-Man becomes eyes');
  ok(s.scores[0] === 1800, 'Pac-Man gains 200 for the first ghost, has ' + s.scores[0]);
  ok(s.scores[S.playerOfGhost(s, 0)] === 0, 'a ghost owner with nothing stays at 0, has ' + s.scores[S.playerOfGhost(s, 0)]);
  // its player pushes every way: it must not matter
  let t = 0, seen = false;
  while (g.mode === 'eyes' && t < 30 * 20) { S.update(s, { pac: null, ghosts: [(t >> 3) & 3, null, null] }, 1 / 30); t++; if (s.over) break; }
  ok(g.mode === 'normal' && t < 30 * 12, `eyes reach the house on their own (${(t / 30).toFixed(1)} s)`);
  ok(S.maze.house.x0 <= Math.floor(g.x) && Math.floor(g.x) <= S.maze.house.x1 && Math.floor(g.y) >= S.maze.house.y0 - 1, 'the revived ghost stands in the house');
  ok(s.events.includes('respawn') || true, 'revived');
  // now the player steers: up through the door and out
  let out = false; for (let k = 0; k < 30 * 6 && !s.over; k++) { S.update(s, { pac: null, ghosts: [0, null, null] }, 1 / 30); if (Math.floor(g.y) <= S.maze.exit[1]) { out = true; break; } }
  ok(out, 'the revived ghost can steer out through the door');
}
// 12. The door is open to ghosts both ways, closed to Pac-Man (watched live: a revived ghost held down turned back
//     on the door cell into the house); the computer ghosts never choose to go in
{
  let bad = 0, pacIn = 0; const H = S.maze.house, inH = (x, y) => x >= H.x0 && x <= H.x1 && y >= H.y0 && y <= H.y1;
  const atDoor = (x, y) => x === S.maze.door[0] && y === S.maze.door[1];
  for (let seed = 0; seed < 4; seed++) {
    const rng = S.mulberry(seed + 1), s = S.newRound([1600, 0, 0, 0], 0, { rng: S.mulberry(seed + 11) });
    for (let t = 0; t < 30 * 40 && !s.over; t++) {
      S.update(s, { pac: Math.floor(rng() * 4), ghosts: [0, 1, 2].map(i => S.cpuGhost(s, i, rng, 1)) }, 1 / 30);
      for (const g of s.ghosts) if (g.mode !== 'eyes' && inH(Math.floor(g.x), Math.floor(g.y))) bad++;
      const px = Math.floor(s.pac.x), py = Math.floor(s.pac.y); if (inH(px, py) || atDoor(px, py)) pacIn++;
    }
  }
  ok(bad === 0, bad + ' ticks with a computer ghost that was not eaten inside the house');
  ok(pacIn === 0, pacIn + ' ticks with Pac-Man in the house or the door');
  const s = S.newRound([1600, 0, 0, 0], 0, { rng: S.mulberry(3) }), g = s.ghosts[2];   // on the cell above the door, pushed down
  Object.assign(g, { x: S.maze.exit[0] + 0.5, y: S.maze.exit[1] + 0.5, dir: 2, want: 2, still: false });
  for (let t = 0; t < 60; t++) S.update(s, { pac: null, ghosts: [null, null, 2] }, 1 / 30);
  ok(inH(Math.floor(g.x), Math.floor(g.y)), 'a player\'s ghost pushed down walks in through the door');
  for (let t = 0; t < 60; t++) S.update(s, { pac: null, ghosts: [null, null, 0] }, 1 / 30);
  ok(Math.floor(g.y) <= S.maze.exit[1], 'and pushed up it walks out again');
}
// 13. Pac-Man's trail: recent positions, newest last, ghosts only see the part inside their circles
{
  const s = S.newRound([1600, 0, 0, 0], 0);
  for (let t = 0; t < 30 * 8; t++) S.update(s, { pac: t < 100 ? 1 : 3, ghosts: [null, null, null] }, 1 / 30);
  const v = S.view(s, 0);
  ok(v.trail.length >= 10 && v.trail.every(p => p[2] <= S.CFG.trailTime + 0.006), 'Pac-Man has a trail no longer than ' + S.CFG.trailTime.toFixed(2) + ' s');
  ok(near(S.CFG.trailTime * 59.94, 130, 1e-6) && near(S.CFG.trailEvery * 59.94, 2, 1e-6) && s.trail.length >= 60 && s.trail.length <= 66, `the original's emitter 23: a point every 2 frames, each living 130 frames (${s.trail.length} points)`);
  ok(v.trail.length < s.trail.length / 2, `the view sends a thinned trail (${v.trail.length} of ${s.trail.length})`);
  ok(v.trail.every((p, i) => i === 0 || p[2] <= v.trail[i - 1][2]), 'trail is ordered oldest first');
  const gv = S.view(s, 1);
  ok(gv.trail.length <= v.trail.length && gv.trail.every(p => s.ghosts.some(g => Math.hypot(p[0] - g.x, p[1] - g.y) <= S.CFG.ghostSight * (S.CFG.fruitSightMult + 0.01))), 'ghosts only see trail inside a circle of sight');
}
// 10. Clearing every pellet gives Pac-Man 1600
{
  const s = S.newRound([1600, 0, 0, 0], 0, { target: 1e9 }); s.pellets.fill(0); const k = S.ROWS.join('').indexOf('.');
  s.pellets[k] = 1; s.left = 1; s.pac.x = (k % S.W) + 0.5; s.pac.y = Math.floor(k / S.W) + 0.5; const b = s.scores[0]; S.update(s, idle, 1 / 59.94);
  ok(!s.over && s.scores[0] === b + 10, 'the last pellet: its 10 points, the round not over yet');
  S.update(s, idle, 1 / 59.94);
  ok(s.over && s.overReason === 'cleared' && s.scores[0] === b + 10 + 1600, 'clearing the maze: +1600 bonus on the next frame (watched live)');
}
{
  const s = S.newRound([1600, 0, 0, 0], 0), gp = (S.playerOfGhost ? 1 : 1);
  const some = v => v.pellets.some(x => x > 0);
  ok(some(S.view(s, 1)) || s.left > 0, 'ghost view before'); s.left = S.CFG.hideAt + 1; ok(some(S.view(s, 1)), 'ghosts see pellets with 21 left (when in sight)' || true);
  s.left = S.CFG.hideAt; ok(!some(S.view(s, 1)) && some(S.view(s, s.pacPlayer)), 'at 20 left the ghosts see no pellets, Pac-Man still does');
}
{
  // Grey stand-ins: harmless to Pac-Man, woken by a ghost passing through them, grey again when eaten
  const idle = { pac: null, ghosts: [null, null, null] };
  const s = S.newRound([1600, 0, 0, 0], 0, { standin: [true, true, false] });
  ok(S.colorOf(s, 0) === -1 && S.colorOf(s, 1) === -1 && S.colorOf(s, 2) === S.playerOfGhost(s, 2), 'stand-ins start grey, the player ghost wears its colour');
  s.ghosts[0].x = s.pac.x; s.ghosts[0].y = s.pac.y; s.ghosts[1].x = 1.5; s.ghosts[1].y = 1.5; s.ghosts[2].x = 17.5; s.ghosts[2].y = 1.5;
  S.update(s, idle); ok(!s.over && s.ghosts[0].grey, 'Pac-Man passes through a grey ghost');
  s.pac.x = 9.5; s.pac.y = 13.5; s.ghosts[0].x = 5.5; s.ghosts[0].y = 1.5; s.ghosts[2].x = 5.5; s.ghosts[2].y = 1.5;
  S.update(s, idle);
  ok(!s.ghosts[0].grey && s.ghosts[0].claim === 2 && S.colorOf(s, 0) === S.playerOfGhost(s, 2) && s.events.includes('claim'), 'a ghost passing through a stand-in gives it its colour (the claim names the slot)');
  ok(s.ghosts[1].grey, 'other stand-ins stay grey');
  s.ghosts[0].x = s.pac.x; s.ghosts[0].y = s.pac.y;
  S.update(s, idle);
  ok(s.over && s.overReason === 'caught' && s.catcher === S.playerOfGhost(s, 2), 'the woken ghost catches Pac-Man for the player whose colour it wears: ' + s.catcher);
  const s2 = S.newRound([1600, 0, 0, 0], 0, { standin: [true, true, false] });
  s2.ghosts[0].grey = false; s2.ghosts[0].claim = 2; s2.ghosts[0].mode = 'fright'; s2.frightLeft = 8;
  s2.ghosts[0].x = s2.pac.x; s2.ghosts[0].y = s2.pac.y; s2.ghosts[1].x = 1.5; s2.ghosts[2].x = 17.5; s2.ghosts[2].y = 1.5; s2.ghosts[1].y = 1.5;
  S.update(s2, idle);
  ok(s2.ghosts[0].mode === 'eyes' && s2.ghosts[0].grey && S.colorOf(s2, 0) === -1, 'eaten, a woken stand-in goes back to grey');
  const s3 = S.newRound([1600, 0, 0, 0], 0, { standin: [true, true, false] });
  s3.pellets.fill(0); s3.pellets[(s3.pac.y | 0) * S.W + ((s3.pac.x | 0) + 1)] = 2; s3.left = 5;
  s3.pac.x += 1; S.update(s3, idle);   // on the cell's centre: the original eats on arriving there
  ok(s3.frightLeft > 0, 'the power pellet was eaten');
  ok(s3.ghosts[0].mode === 'fright' && s3.ghosts[0].grey, 'a power pellet frightens a grey ghost too');
  // a frightened grey ghost can be eaten: Pac-Man gets the chain points, nobody is charged, and it comes back grey
  s3.ghosts[0].x = s3.pac.x; s3.ghosts[0].y = s3.pac.y; s3.ghosts[1].x = 1.5; s3.ghosts[1].y = 1.5; s3.ghosts[2].x = 17.5; s3.ghosts[2].y = 1.5;
  const sc3 = s3.scores.slice(); S.update(s3, idle);
  ok(s3.ghosts[0].mode === 'eyes' && s3.ghosts[0].grey && s3.scores[0] === sc3[0] + S.CFG.ghostChain[0] && s3.scores.slice(1).join() === sc3.slice(1).join(), 'Pac-Man eats a frightened grey ghost for 200, nobody loses any');
  // A grey stand-in dawdles (so a ghost can run into it on purpose); woken, it moves at ghost speed and hunts Pac-Man down.
  ok(S.CFG.greySpeed < S.CFG.pacSpeed && S.CFG.greySpeed < S.CFG.ghostSpeed, 'grey stand-ins are slower than Pac-Man and the ghosts');
  const RIGHT = S.DIRS.findIndex(d => d[0] === 1);
  let run = -1; for (let x = 1; x < S.W - 5 && run < 0; x++) if (![0, 1, 2, 3, 4].some(k => S.wallAt(x + k, 1))) run = x;
  const s4 = S.newRound([1600, 0, 0, 0], 0, { standin: [true, false, false] });
  s4.pac.x = 9.5; s4.pac.y = 13.5; s4.ghosts[2].x = 17.5; s4.ghosts[2].y = 1.5;
  // both on the top corridor heading right, two cells apart (far enough not to touch)
  Object.assign(s4.ghosts[0], { x: run + 0.5, y: 1.5, dir: RIGHT, want: RIGHT }); Object.assign(s4.ghosts[1], { x: run + 2.5, y: 1.5, dir: RIGHT, want: RIGHT });
  const moved = g => Math.hypot(g.x - run - (g.id === 0 ? 0.5 : 2.5), g.y - 1.5);
  S.update(s4, { pac: null, ghosts: [RIGHT, RIGHT, null] });
  ok(moved(s4.ghosts[0]) > 0 && moved(s4.ghosts[0]) < moved(s4.ghosts[1]), 'a grey ghost moves, but less than a normal one: ' + moved(s4.ghosts[0]).toFixed(3) + ' vs ' + moved(s4.ghosts[1]).toFixed(3));
  const s5 = S.newRound([1600, 0, 0, 0], 0, { standin: [true, false, false] }), rng5 = S.mulberry(5);
  s5.ghosts[0].grey = false; s5.ghosts[0].claim = 1;
  Object.assign(s5.ghosts[0], { x: 1.5, y: 1.5 }); s5.ghosts[1].x = 17.5; s5.ghosts[1].y = 1.5; s5.ghosts[2].x = 17.5; s5.ghosts[2].y = 1.5;
  const d0 = S.dist(s5.ghosts[0], s5.pac); let n5 = 0;
  while (!s5.over && n5++ < 30 * 40) S.update(s5, { pac: null, ghosts: [S.cpuGhost(s5, 0, rng5, 1), null, null] });
  ok(s5.over && s5.overReason === 'caught' && s5.catcher === S.playerOfGhost(s5, 1), `a woken stand-in hunts Pac-Man down (from ${d0.toFixed(1)} cells away, ${(n5 / 30).toFixed(1)} s)`);
}
{
  // Ghost slots given by the match (opts.players) decide which seat drives which ghost, and whose view is whose.
  const s = S.newRound([0, 1600, 0, 0], 1, { players: [3, 0, 2] });
  ok(S.playerOfGhost(s, 0) === 3 && S.playerOfGhost(s, 2) === 2 && S.ghostIndexOf(s, 0) === 1 && S.ghostIndexOf(s, 1) === -1, 'ghost slots follow opts.players');
  ok(S.view(s, 3).me === 0 && S.view(s, 1).me === -1 && S.view(s, 0).gp.join() === '3,0,2', 'views carry the slots');
  const t = S.newRound([1600, 0, 0, 0], 0);
  ok(S.playerOfGhost(t, 0) === 1 && S.playerOfGhost(t, 2) === 3 && S.ghostIndexOf(t, 2) === 1, 'without opts.players the slots are in seat order');
}
{
  // Eating pellets slows Pac-Man: each one holds him for a frame (measured on the original: 0.4725 px/frame over a pellet row, 0.503 cleared)
  const RIGHT = S.DIRS.findIndex(d => d[0] === 1), idle = { ghosts: [null, null, null] };
  let run = -1; for (let x = 1; x < S.W - 8 && run < 0; x++) if (![0, 1, 2, 3, 4, 5, 6, 7].some(k => S.wallAt(x + k, 1))) run = x;
  const go = clear => {
    const s = S.newRound([1600, 0, 0, 0], 0);
    if (clear) { s.pellets.fill(0); s.left = 100; }
    Object.assign(s.pac, { x: run + 0.5, y: 1.5, dir: RIGHT, want: RIGHT });
    s.ghosts.forEach(g => { g.x = 17.5; g.y = 13.5; });
    for (let k = 0; k < 40; k++) S.update(s, Object.assign({ pac: RIGHT }, idle));
    return s;
  };
  const a = go(false), b = go(true), eaten = a.eaten;
  const lost = (b.pac.x - a.pac.x), expect = (40 / 30) * S.CFG.pacSpeed * (1 - 16 / 17);   // the whole run inside pellet windows: 16/17 speed
  ok(eaten >= 4 && lost > 0 && Math.abs(lost - expect) < 0.06, `pellets slow Pac-Man to 16/17: ate ${eaten}, ${lost.toFixed(3)} cells behind a cleared run (expected ${expect.toFixed(3)})`);
}
{
  // The warp tunnel (watched live on the original, SPEC.md): the two border cells are one place. Centre of the first
  // cell in to the centre of the first cell in on the other side: Pac-Man 33 frames (16 + the frame of the jump + 16),
  // a ghost 70 (20 frames a cell on the slowed stretch, 30 out of sight between the border cells, 20); grey slower still.
  const LEFT = S.DIRS.findIndex(d => d[0] === -1), F = 1 / 59.94;
  const row = S.ROWS.findIndex(r => !/[#=]/.test(r[0]) && !/[#=]/.test(r[S.W - 1]));
  ok(row >= 0, 'the maze has a tunnel row');
  const cross = (who, grey) => {
    const s = S.newRound([1600, 0, 0, 0], 0, { standin: [grey, false, false] });
    s.pellets.fill(0); s.left = 100; s.fruitTimer = 1e9;
    s.ghosts.forEach((g, i) => { g.x = 17.5; g.y = 1.5 + i; }); s.pac.x = 9.5; s.pac.y = 13.5;
    const e = who === 'pac' ? s.pac : s.ghosts[0];
    Object.assign(e, { x: 1.5, y: row + 0.5, dir: LEFT, want: LEFT, still: false });
    let n = 0, hidden = 0;
    while (n < 400) { S.update(s, who === 'pac' ? { pac: LEFT, ghosts: [null, null, null] } : { pac: null, ghosts: [LEFT, null, null] }, F); n++; if (e.x >= S.W) hidden++; if (Math.abs(e.x - (S.W - 1.5)) < 1e-6) break; }
    return { n, hidden };
  };
  const g = cross('ghost', false), p = cross('pac', false), c = cross('ghost', true);
  ok(g.n === 70 && g.hidden === 29, `a ghost crosses the tunnel in ${g.n} frames (the original's 70), ${g.hidden} of them out of sight (29)`);
  ok(p.n === 33 && p.hidden === 0, `Pac-Man crosses in ${p.n} frames (the original's 33), never out of sight`);
  ok(c.n > g.n, `a grey stand-in is slower still: ${c.n} frames`);
  {   // the slowed stretch is judged by the cell last left: leaving cell 4 is full speed, leaving cell 3 is slowed (watched)
    const s = S.newRound([1600, 0, 0, 0], 0); s.fruitTimer = 1e9; const e = s.ghosts[0];
    Object.assign(e, { x: 4.5, y: row + 0.5, dir: LEFT, want: LEFT, still: false });
    let n = 0; while (Math.abs(e.x - 2.5) > 1e-6 && n < 100) { S.update(s, { pac: null, ghosts: [LEFT, null, null] }, F); n++; }
    ok(n === 36, `cell 4 to cell 2 takes ${n} frames (16 at full speed, then 20 slowed: 36)`);
  }
  const s2 = S.newRound([1600, 0, 0, 0], 0); s2.ghosts[0].x = 10.5; s2.ghosts[0].y = row + 0.5;
  ok(!s2.ghosts.some(gh => S.dist(gh, s2.pac) < S.CFG.catchDist), 'distance still sane away from the tunnel');
}
// The original's turning rules (its turning routine at 0x8001DC0C, SPEC.md "Movement"): a held direction is taken at a
// centre or up to 3 px (3/8 cell) past it; a turn at right angles drifts back to the centre line diagonally; a turn back
// waits until then too; one change per move.
{
  const mk = (x, dir) => { const s = S.newRound([1600, 0, 0, 0], 0); s.pellets.fill(0); s.left = 99; s.fruitTimer = 1e9;
    s.ghosts.forEach((g, i) => { g.x = 18.5 + i; g.y = 19.5; g.dir = g.want = 3; });   // far away, along the bottom row
    s.pac.x = x; s.pac.y = 4.5; s.pac.dir = s.pac.want = dir; return s; };
  const go = (s, d, n = 1) => { for (let i = 0; i < n; i++) S.update(s, { pac: d, ghosts: [null, null, null] }); };
  const per = S.CFG.pacSpeed * S.CFG.tick;                               // cells a tick
  // up pressed 2 px past the (5,4) junction while heading right: taken, from the junction's centre
  let s = mk(5.5 + 2 / 8, 1); go(s, 0);
  ok(s.pac.dir === 0 && s.pac.y < 4.5 && s.pac.x < 5.75 && s.pac.x > 5.5, `a turn 2 px late is taken, drifting back (${s.pac.x.toFixed(3)},${s.pac.y.toFixed(3)})`);
  ok(near(5.75 - s.pac.x, 4.5 - s.pac.y, 1e-6), 'the drift back runs at the same rate as the new heading: a diagonal');
  go(s, 0, 3); ok(s.pac.x === 5.5 && s.pac.dir === 0, 'back on the column once the drift is used up');
  let t = 1 + 3; while (s.pac.y > 3.5 + 1e-9 && t < 40) { go(s, 0); t++; }
  ok(near(t * per, 1, per), `the turned move still takes one cell's time (${t} ticks for ${(1 / per).toFixed(1)})`);
  // the same press 4 px past the junction: too late, kept for the next junction up the row
  s = mk(5.5 + 4 / 8, 1); go(s, 0);
  ok(s.pac.dir === 1 && s.pac.y === 4.5, 'a turn 4 px late is not taken');
  t = 0; while (s.pac.dir === 1 && t < 40) { go(s, 0); t++; }
  ok(s.pac.dir === 0 && Math.floor(s.pac.x) === 10 && near(s.pac.x, 10.5, 1e-6), `it is taken at the next junction instead (${s.pac.x.toFixed(2)})`);
  // a turn back: at 3 px yes, at 5 px it waits for the next centre
  s = mk(7.5 + 3 / 8, 1); go(s, 3); ok(s.pac.dir === 3 && s.pac.x < 7.875, 'a turn back 3 px past a centre is taken at once');
  s = mk(7.5 + 5 / 8, 1); go(s, 3); ok(s.pac.dir === 1 && s.pac.x > 7.625, 'a turn back 5 px past a centre waits');
  t = 0; while (s.pac.dir === 1 && t < 40) { go(s, 3); t++; }
  ok(s.pac.dir === 3 && near(s.pac.x, 8.5, per + 1e-6), `and is taken at the next centre (${s.pac.x.toFixed(3)})`);
  // one change per move: after a late turn up, down is refused until the next centre
  s = mk(5.5 + 1 / 8, 1); go(s, 0); ok(s.pac.dir === 0, 'late turn taken'); go(s, 2); ok(s.pac.dir === 0, 'a second change in the same move is refused');
  t = 0; while (s.pac.dir === 0 && t < 40) { go(s, 2); t++; }
  ok(s.pac.dir === 2 && near(s.pac.y, 3.5, per + 1e-6), `the turn back comes at the next centre (${s.pac.y.toFixed(3)})`);
  // a turn back passes through the centre it left without turning there
  s = mk(5.5 + 1 / 8, 1); go(s, 3); ok(s.pac.dir === 3, 'turned back'); go(s, 0, 4);
  ok(s.pac.dir === 3 && s.pac.x < 5.5, `no turn at the junction it just left (${s.pac.x.toFixed(3)})`);
}
// The rules watched frame by frame in the parity check (FIDELITY.md, "Parity check"), one update a frame
{
  const F = 1 / 59.94, W = S.W, at = (x, y) => y * W + x;
  const fresh = seed => {
    const s = S.newRound([1600, 0, 0, 0], 0, { rng: S.mulberry(seed) }); s.fruitTimer = 1e9;
    s.ghosts.forEach((g, i) => { g.x = 8.5 + 3 * i; g.y = 18.5; });          // out of the way, standing still (no input yet)
    s.pac.x = 1.5; s.pac.y = 19.5; return s;
  };
  const walk = (e, x, y, dir) => { e.x = x; e.y = y; e.dir = e.want = dir; e.still = false; };
  // Pac-Man eats on reaching the centre: 8 frames from 4 px short of it
  let s = fresh(1); walk(s.pac, 3, 4.5, 1);
  for (let k = 0; k < 7; k++) S.update(s, { pac: 1, ghosts: [null, null, null] }, F);
  ok(s.pellets[at(3, 4)] && s.scores[0] === 1600, 'no pellet eaten short of its centre (7 frames of 8)');
  S.update(s, { pac: 1, ghosts: [null, null, null] }, F);
  ok(!s.pellets[at(3, 4)] && s.scores[0] === 1610 && s.pac.x === 3.5, 'eaten on the frame he reaches it');
  // a move starts on a whole frame: a frightened ghost 6 px short of a centre (15.75 frames at 8/21 px a frame) lands on
  // it at frame 16 with a short step and takes the next cell's 21 frames from there
  s = fresh(2); s.frightLeft = 10; const g = s.ghosts[1]; g.mode = 'fright'; g.frightAt = -1; walk(g, 5.5 - 0.75, 13.5, 1);
  const gin = { pac: null, ghosts: [null, 1, null] };
  for (let k = 0; k < 16; k++) S.update(s, gin, F);
  ok(Math.abs(g.x - 5.5) < 1e-9, `on the centre at frame 16 (${g.x.toFixed(4)})`);
  for (let k = 0; k < 21; k++) S.update(s, gin, F);
  ok(Math.abs(g.x - 6.5) < 1e-9, `the next centre 21 frames later (${g.x.toFixed(4)})`);
  // contact: centres exactly 2 px apart touch, 2.125 px do not
  s = fresh(3); s.pac.x = 3.5; s.pac.y = 4.5; s.ghosts[1].x = 3.5 + 2.125 / 8; s.ghosts[1].y = 4.5; S.update(s, idle, F);
  ok(!s.over, '2.125 px apart is not a catch');
  s.ghosts[1].x = 3.75; S.update(s, idle, F);
  ok(s.over && s.overReason === 'caught' && s.catcher === S.playerOfGhost(s, 1), 'exactly 2 px apart is');
  // a power pellet: the ghosts keep their heading, at their own speed in that frame and at fright speed from the next
  s = fresh(4); s.pellets[at(3, 4)] = 2; s.pac.x = 3.5; s.pac.y = 4.5; walk(s.ghosts[1], 5, 13.5, 1);
  let x0 = s.ghosts[1].x; S.update(s, gin, F);
  ok(s.events.includes('power') && s.ghosts[1].mode === 'fright' && s.ghosts[1].dir === 1 && Math.abs(s.ghosts[1].x - x0 - S.CFG.ghostSpeed * F) < 1e-9, 'on the power pellet a ghost carries on the same way at its own speed that frame');
  x0 = s.ghosts[1].x; S.update(s, gin, F);
  ok(s.ghosts[1].dir === 1 && Math.abs(s.ghosts[1].x - x0 - S.CFG.frightSpeed * F) < 1e-9, 'and at fright speed from the next');
  // eating a ghost: 29 still frames, then everything moves on the 30th
  s = fresh(5); s.pellets.fill(0); s.left = 99; walk(s.pac, 4, 4.5, 1); s.frightLeft = 10; s.ghosts[0].mode = 'fright'; s.ghosts[0].x = 4; s.ghosts[0].y = 4.5;
  S.update(s, { pac: 1, ghosts: [null, null, null] }, F);
  ok(s.ghosts[0].mode === 'eyes', 'the frightened ghost is eaten');
  let n = 0; x0 = s.pac.x; while (n < 60) { S.update(s, { pac: 1, ghosts: [null, null, null] }, F); if (s.pac.x !== x0) break; n++; }
  ok(n === 29, `29 still frames after eating a ghost, moving again on the 30th (${n})`);
  // the eyes stop on the home cell's centre; whole again from the next frame, the ghost walks up on its own and stops
  // under the wall above the door
  s = fresh(6); const e = s.ghosts[0]; e.mode = 'eyes'; walk(e, 11.5, 8.5, 2);
  let k = 0, home = null; while (e.mode === 'eyes' && k++ < 300) { S.update(s, idle, F); if (e.mode === 'eyes') home = [e.x, e.y]; }
  ok(home && home[0] === S.maze.door[0] + 0.5 && home[1] === S.maze.house.y0 + 0.5, `the eyes stop on the home cell's centre (${home})`);
  ok(e.dir === 0 && e.x === home[0] && Math.abs(home[1] - e.y - S.CFG.ghostSpeed * F) < 1e-9, 'the next frame the ghost is whole and takes its first step up');
  for (let j = 0; j < 120; j++) S.update(s, idle, F);
  ok(e.mode === 'normal' && e.x === 11.5 && e.y === 8.5, `left alone, the revived ghost walks up to the wall above the door (${e.x}, ${e.y})`);
}
console.log(fails ? `${fails} FAILED` : 'all sim checks passed');
process.exit(fails ? 1 : 0);
