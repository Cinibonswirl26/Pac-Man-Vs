// Hold each direction until Pac-Man stops at a wall (+margin) in our sim; print the holds (frames) for rig/route.sh.
// usage: DISC=<image> node plan.js <dirs, e.g. 3,2,3>   (0 up, 1 right, 2 down, 3 left)
const L = require('./lib.js'); const ROUTE = process.argv[2].split(',').map(Number), MARGIN = 20;
(async () => {
  const m = await L.maze(1), S = L.Sim.create(m), FPS = S.CFG.pacSpeed * 16;
  const s = S.newRound([0, 0, 0, 1600], 3, { rng: () => 0.99 }); s.fruitTimer = 1e9;
  const idle = s.ghosts.map(g => ({ x: g.x, y: g.y })); const holds = [];
  for (const d of ROUTE) {
    let still = 0, n = 0, px = s.pac.x, py = s.pac.y;
    while (still < 3 && n < 3000) { S.update(s, { pac: d, ghosts: [null, null, null], act: [] }, 1 / FPS); s.ghosts.forEach((g, i) => { g.x = idle[i].x; g.y = idle[i].y; }); n++;
      still = (s.pac.x === px && s.pac.y === py) ? still + 1 : 0; px = s.pac.x; py = s.pac.y; }
    for (let i = 0; i < MARGIN; i++) { S.update(s, { pac: d, ghosts: [null, null, null], act: [] }, 1 / FPS); s.ghosts.forEach((g, j) => { g.x = idle[j].x; g.y = idle[j].y; }); }
    holds.push(n + MARGIN); console.error('dir', d, 'stops at', Math.floor(s.pac.x), Math.floor(s.pac.y), 'after', n, 'frames; score', s.scores[3]);
  }
  console.log(holds.join(','));
})();
