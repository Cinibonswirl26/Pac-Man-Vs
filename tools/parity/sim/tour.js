// Plan a route for Pac-Man that clears the maze while the ghosts stand still, and print it as rigd `steer` waypoints.
//   DISC=<image> node tour.js [--stage 1] [--avoid 10,9] [--lag 2]
// The players' ghosts do not move until pressed, so a ghost standing on a pellet is eaten first: the route takes a
// power pellet, then each such ghost, then every pellet left, nearest first (each power pellet and ghost order is
// tried; the quickest route that works is printed). It never goes back onto Pac-Man's
// start cell (the fruit appears there) or onto the cells in --avoid (where eaten ghosts gather when they revive).
// Before printing, it drives our sim with the same waypoints the rig would send (the presses landing --lag frames
// late) and checks that the maze is cleared with nobody caught.
const L = require('./lib.js');
const opt = {}; { const a = process.argv.slice(2); for (let i = 0; i < a.length; i += 2) opt[a[i].replace(/^--/, '')] = a[i + 1]; }
const LAG = +(opt.lag ?? 2), NAMES = ['D_UP', 'D_RIGHT', 'D_DOWN', 'D_LEFT'];

(async () => {
  const m = await L.maze(+(opt.stage || 1)), S = L.Sim.create(m), W = S.W, H = S.H;
  const fresh = () => { const s = S.newRound([0, 0, 0, 1600], 3, { rng: () => 0.99 }); s.fruitTimer = 1e9; return s; };
  const s0 = fresh(), idx = (x, y) => y * W + x, start = [Math.floor(s0.pac.x), Math.floor(s0.pac.y)];
  const avoid = new Set((opt.avoid || `${m.exit[0]},${m.exit[1]}`).split(';').map(c => idx(...c.split(',').map(Number))));
  const ghostAt = s0.ghosts.map(g => idx(Math.floor(g.x), Math.floor(g.y)));
  const dirOf = (dx, dy) => S.DIRS.findIndex(d => d[0] === dx && d[1] === dy);
  // shortest path over open cells (no tunnel wrap: there are no pellets in it), avoiding `bad`
  function path(from, isGoal, bad) {
    const prev = new Int32Array(W * H).fill(-2), q = [from]; prev[from] = -1;
    for (let h = 0; h < q.length; h++) {
      const c = q[h]; if (c !== from && isGoal(c)) { const p = []; for (let k = c; k !== from; k = prev[k]) p.unshift(k); return p; }
      const x = c % W, y = Math.floor(c / W);
      for (const [dx, dy] of S.DIRS) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const n = idx(nx, ny); if (prev[n] !== -2 || bad(n) || S.wallAt(nx, ny, 'pac') || m.house && nx >= m.house.x0 && nx <= m.house.x1 && ny >= m.house.y0 && ny <= m.house.y1) continue;
        prev[n] = c; q.push(n);
      }
    }
    return null;
  }
  const banned = c => avoid.has(c) || c === idx(...start);
  const powers = [...s0.pellets.keys()].filter(c => s0.pellets[c] === 2), onPellet = ghostAt.filter(c => s0.pellets[c]);
  const orders = onPellet.length < 2 ? [onPellet] : [onPellet, onPellet.slice().reverse()];
  function plan(power, order) {
    const pel = new Uint8Array(s0.pellets), route = [], eaten = new Set(); let here = idx(...start);
    const go = (isGoal, bad) => { const p = path(here, isGoal, bad); if (!p) throw new Error('no way from ' + here); for (const c of p) { route.push(c); pel[c] = 0; } here = p[p.length - 1]; };
    go(c => c === power, c => banned(c) || ghostAt.includes(c));                          // 1. a power pellet, keeping off every ghost
    for (const g of order) { go(c => c === g, c => banned(c) || (ghostAt.includes(c) && c !== g && !eaten.has(c))); eaten.add(g); }   // 2. the ghosts on pellets, frightened
    while (pel.some(v => v)) go(c => pel[c] > 0, c => banned(c) || (ghostAt.includes(c) && !eaten.has(c)));                         // 3. the rest, nearest first
    // waypoints: the first heading at once, then a hold at each cell where the heading changes
    const cells = [idx(...start), ...route], wps = [], step = i => dirOf(cells[i] % W - cells[i - 1] % W, Math.floor(cells[i] / W) - Math.floor(cells[i - 1] / W));
    for (let i = 1; i < cells.length; i++) if (i === 1 || step(i) !== step(i - 1)) wps.push([i > 1 ? cells[i - 1] : -1, step(i)]);
    wps.push([cells[cells.length - 1], -1]);   // let go on the last pellet
    return { route, wps };
  }
  // drive our sim as the rig would (rigd's steer: a waypoint fires once Pac-Man stands on its cell or is at least half
  // way into it; the press reaches the game LAG frames later)
  const at = e => {   // the cell left, the target and the progress in px, as the original's record keeps them
    const cx = Math.floor(e.x), cy = Math.floor(e.y), [dx, dy] = S.DIRS[e.dir], a = (e.x - cx - 0.5) * dx + (e.y - cy - 0.5) * dy;
    if (Math.abs(e.x - cx - 0.5) < 1e-6 && Math.abs(e.y - cy - 0.5) < 1e-6) return { from: idx(cx, cy), to: idx(cx, cy), prog: 0 };
    if (a > 0) return { from: idx(cx, cy), to: idx(cx + dx, cy + dy), prog: a * 8 };
    return { from: idx(cx - dx, cy - dy), to: idx(cx, cy), prog: (1 + a) * 8 };
  };
  function drive(wps) {
    const s = fresh(), FPS = 59.94; let k = 0, w = 0, hold = null; const pending = [];
    while (!s.over && k < 60 * 400) {
      k++;
      while (pending.length && pending[0].f <= k) hold = pending.shift().d;
      S.update(s, { pac: hold, ghosts: [null, null, null] }, 1 / FPS);
      if (process.env.DEBUG && s.events.some(e => e !== 'pellet')) console.error(k, s.events.join(','), 'pac', s.pac.x.toFixed(2), s.pac.y.toFixed(2), 'ghosts', s.ghosts.map(g => g.x.toFixed(1) + ',' + g.y.toFixed(1) + g.mode[0]).join(' '));
      while (w < wps.length) {
        const [c, d] = wps[w], r = at(s.pac);
        if (c >= 0 && !((r.from === c && r.prog === 0) || (r.to === c && r.prog >= 4))) break;
        pending.push({ f: k + LAG, d: d < 0 ? null : d }); w++;
      }
    }
    return { s, k };
  }
  let best = null;
  for (const power of powers) for (const order of orders) {
    const p = plan(power, order), { s, k } = drive(p.wps), good = s.over && s.overReason !== 'caught' && s.left === 0;
    console.error(`power pellet ${power % W},${Math.floor(power / W)}, ghosts ${order.map(c => c % W + ',' + Math.floor(c / W)).join(' then ')}: ${p.route.length} cells, ${p.wps.length} waypoints; our sim: ${s.over ? s.overReason : 'not over'} at frame ${k}, ${s.left} pellets left, scores ${s.scores}`);
    if (good && (!best || k < best.k)) best = { ...p, k };
  }
  if (!best) process.exit(1);
  const wps = best.wps;
  console.log(['handheld 4', ...wps.map(([c, d]) => (c < 0 ? '-,-' : `${c % W},${Math.floor(c / W)}`) + ',' + (d < 0 ? 'none' : NAMES[d]))].join(' '));
})();
