// Replay a run with its hold schedule (the "ok hold handheld ..." lines of rigd.out) in our sim; compare Pac-Man per frame.
// usage: DISC=<image> node route.js <log.jsonl> <rigd.out> [lag frames]   (lag 2: presses take effect 2 frames after sending)
const L = require('./lib.js'), fs = require('fs'), [,, file, out, lag0] = process.argv, LAG = +(lag0 || 0);
const DIR = { D_UP: 0, D_RIGHT: 1, D_DOWN: 2, D_LEFT: 3, none: null };
(async () => {
  const m = await L.maze(1), S = L.Sim.create(m), FPS = S.CFG.pacSpeed * 16;
  const sched = fs.readFileSync(out, 'utf8').split('\n').map(l => l.match(/f=(\d+) ok hold handheld (\S+)/)).filter(Boolean).map(a => [+a[1] + LAG, DIR[a[2]]]);
  const R = L.rows(file).filter(d => d['80147d60']);
  const go = R.find(d => { const p = L.origPos(d, 4); return p.tx !== p.fx || p.ty !== p.fy; }).f - 1;
  const s = S.newRound([0, 0, 0, 1600], 3, { rng: () => 0.99 }); s.fruitTimer = 1e9;
  const idle = s.ghosts.map(g => ({ x: g.x, y: g.y }));
  let worst = 0, worstK = 0, firstBad = null, n = 0, lines = [], segO = [], segU = [], lastO = null, lastU = null;
  for (const d of R) {
    if (d.f <= go) continue; const k = d.f - go;
    let want = null; for (const [f, dd] of sched) if (f <= d.f) want = dd;
    S.update(s, { pac: want, ghosts: [null, null, null], act: [] }, 1 / FPS);
    s.ghosts.forEach((g, i) => { g.x = idle[i].x; g.y = idle[i].y; });
    const o = L.origPos(d, 4), ox = o.x / 8 + 0.5, oy = o.y / 8 + 0.5, e = Math.hypot(ox - s.pac.x, oy - s.pac.y) * 8; n++;
    if (e > worst) { worst = e; worstK = k; }
    if (e > 0.6 && firstBad === null) { firstBad = k; lines.push(`first >0.6px at k=${k}: orig(${o.x.toFixed(2)},${o.y.toFixed(2)}) ours(${((s.pac.x-.5)*8).toFixed(2)},${((s.pac.y-.5)*8).toFixed(2)})`); }
    const oc = `${Math.round(ox-.5)},${Math.round(oy-.5)}`, uc = `${Math.round(s.pac.x-.5)},${Math.round(s.pac.y-.5)}`;
    if (oc !== lastO) { segO.push([k, oc]); lastO = oc; } if (uc !== lastU) { segU.push([k, uc]); lastU = uc; }
    if (k > 2400) break;
  }
  console.log(lines.join('\n'));
  console.log(`frames ${n}, worst ${worst.toFixed(2)} px at k=${worstK}`);
  // cell entry frames compared
  const mu = new Map(segU.map(([k, c]) => [c, k])); let diffs = [];
  for (const [k, c] of segO) if (mu.has(c)) diffs.push(mu.get(c) - k);
  console.log('cells visited: orig', segO.length, 'ours', segU.length, '; entry-frame differences (ours - orig):', JSON.stringify(diffs.reduce((a, x) => (a[x] = (a[x] || 0) + 1, a), {})));
  console.log('orig end cell', lastO, 'ours', lastU);
console.log(segO.map(([k,c])=>c+":"+(mu.get(c)-k)).join(" "));
})();
