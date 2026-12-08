// Replay: Pac-Man with one direction held from Go, ghosts idle; compare our sim with the original frame by frame.
// usage: DISC=<image> node move.js <log.jsonl> <dir 0-3> [frame of Go]
const L = require('./lib.js'), [,, file, dirArg, go0] = process.argv;
(async () => {
  const m = await L.maze(1), S = L.Sim.create(m), FPS = S.CFG.pacSpeed * 16;
  const R = L.rows(file); let go = +go0 || R.find(d => { const p = L.origPos(d, 4); return p.tx !== p.fx || p.ty !== p.fy; }).f - 1;
  const s = S.newRound([0, 0, 0, 1600], 3, { rng: () => 0.99 });
  s.fruitTimer = 1e9;                                   // keep the fruit out of a movement test
  const idle = s.ghosts.map(g => ({ x: g.x, y: g.y }));
  let worst = 0, worstF = 0, n = 0, firstBad = null, out = [];
  for (const d of R) {
    if (d.f <= go) continue;
    const k = d.f - go;
    S.update(s, { pac: +dirArg, ghosts: [null, null, null], act: [] }, 1 / FPS);
    s.ghosts.forEach((g, i) => { g.x = idle[i].x; g.y = idle[i].y; });   // hold the ghosts where they stand, as idle players' ghosts do
    const o = L.origPos(d, 4), ox = o.x / 8 + 0.5, oy = o.y / 8 + 0.5;
    const e = Math.hypot(ox - s.pac.x, oy - s.pac.y) * 8; n++;
    if (e > worst) { worst = e; worstF = k; }
    if (e > 0.6 && firstBad === null) firstBad = k;
    if (k % 60 === 0 || (firstBad !== null && k < firstBad + 5)) out.push(`k=${k} orig(${(o.x).toFixed(2)},${(o.y).toFixed(2)}) ours(${((s.pac.x - 0.5) * 8).toFixed(2)},${((s.pac.y - 0.5) * 8).toFixed(2)}) err ${e.toFixed(2)}px score o=${d['80123844']||d['8012384c']} us=${s.scores[3]}`);
    if (s.over || k > 1300) break;
  }
  console.log(out.slice(0, 40).join('\n'));
  console.log(`frames ${n}, worst ${worst.toFixed(2)} px at k=${worstF}, first >0.6px at ${firstBad}`);
})();
