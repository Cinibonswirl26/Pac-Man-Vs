// Replay a rig run in our sim, every mover the run drove: the holds come from rigd.out ("ok hold <pad> <DIR>" lines,
// written by both "hold" and "steer"), each mover starts where the original's record stood at Go, and the sim is
// stepped at the original's 60 Hz from there. Reports each mover's worst gap and cell-entry frames, and the frames
// of the round's events in both (the catch, eaten ghosts, the clear) with the original's freeze and score words.
// usage: DISC=<image> node replay.js <log.jsonl> <rigd.out> [options]
//   --map handheld=pac,pad1=0    pad -> mover: "pac", or the sim's ghost index (default: handheld=pac,pad1=0)
//   --recs 0=0,1=3,2=1           sim ghost index -> the original's record (default: from the start cells)
//   --lag 2 --padlag 1           frames from a press being sent to the game seeing it: the handheld's keys take 2
//                                (they cross the link cable), a controller's 1
//   --frames 3000                how long to replay after Go
//   --trace 0,300,340            print the mover's position in both, frame by frame (mover: pac or a sim ghost index)
const L = require('./lib.js'), fs = require('fs');
const [,, file, out, ...rest] = process.argv;
const opt = {}; for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
const TRACE = opt.trace ? opt.trace.split(',').map((v, i) => i ? Number(v) : v) : null;   // --trace mover,k0,k1: print both positions each frame
const LAG = +(opt.lag ?? 2), PADLAG = +(opt.padlag ?? 1), FRAMES = +(opt.frames || 3000);
const MAP = Object.fromEntries((opt.map || 'handheld=pac,pad1=0').split(',').map(s => s.split('=')).map(([p, m]) => [p, m === 'pac' ? 'pac' : +m]));
const DIR = { D_UP: 0, D_RIGHT: 1, D_DOWN: 2, D_LEFT: 3, none: null };
const FREEZE = '801a40cc', PACSCORE = '801a40b8';
(async () => {
  const m = await L.maze(+(opt.stage || 1)), S = L.Sim.create(m), FPS = S.CFG.pacSpeed * 16;
  const holds = fs.readFileSync(out, 'utf8').split('\n').map(l => l.match(/f=(\d+) ok hold (\S+) (\S+)/)).filter(Boolean)
    .filter(a => a[2] in MAP).map(a => ({ f: +a[1] + (a[2] === 'handheld' ? LAG : PADLAG), mover: MAP[a[2]], dir: DIR[a[3]] }));
  const R = L.rows(file).filter(d => d['80147d60']);
  // Go: the frame before the first mover's first step
  const moving = d => [0, 1, 2, 3, 4].some(i => { const p = L.origPos(d, i); return p.tx !== p.fx || p.ty !== p.fy; });
  const goRow = R.find(moving), go = goRow.f - 1, start = R[R.indexOf(goRow) - 1];
  const s = S.newRound([0, 0, 0, 1600], 3, { rng: () => 0.99 }); s.fruitTimer = 1e9;
  // pair each sim ghost with the original's record on the same start cell (the roulette deals the colours)
  const cell = i => { const p = L.origPos(start, i); return [p.x / 8, p.y / 8]; };
  const pacCell = cell(4), recs = opt.recs ? Object.fromEntries(opt.recs.split(',').map(s => s.split('=').map(Number))) : {};
  if (!opt.recs) s.ghosts.forEach((g, gi) => { for (const i of [0, 1, 2, 3]) { const [x, y] = cell(i); if (x === Math.floor(g.x) && y === Math.floor(g.y) && !(x === pacCell[0] && y === pacCell[1])) recs[gi] = i; } });
  s.ghosts.forEach((g, gi) => { if (recs[gi] == null) throw new Error('no record on ghost ' + gi + "'s start cell; pass --recs"); });
  const movers = [['pac', 4], ...s.ghosts.map((g, gi) => [gi, recs[gi]])];
  const ent = k => k === 'pac' ? s.pac : s.ghosts[k];
  const st = Object.fromEntries(movers.map(([k]) => [k, { worst: 0, at: 0, segO: [], segU: [], lastO: null, lastU: null }]));
  const evO = [], evU = [], pel = { o: [], u: [] }; let prev = start, prevScores = s.scores.slice(), prevEvents = 0;
  console.log(`go at f=${go}; ghosts -> records ${JSON.stringify(recs)}; ${holds.length} holds`);
  for (const d of R) {
    if (d.f <= go) continue; const k = d.f - go; if (k > FRAMES) break;
    const want = { pac: null, ghosts: [null, null, null], act: [] };
    for (const h of holds) if (h.f <= d.f) { if (h.mover === 'pac') want.pac = h.dir; else want.ghosts[h.mover] = h.dir; }
    // one sim step per emulated frame: a frame the watch read as zeros was skipped above, but the game still ran it
    const wasOver = s.over; for (let f = prev.f + 1; f <= d.f && !s.over; f++) S.update(s, want, 1 / FPS);
    if (!wasOver) for (const [key, ri] of movers) {    // positions while the round is in play (after a catch the original moves on to its next screen)
      const o = L.origPos(d, ri), u = ent(key), ox = o.x / 8 + 0.5, oy = o.y / 8 + 0.5, t = st[key];
      // out of sight in the tunnel: the original walks the ghost beyond the border cell, ours parks it at x = W + 0.5
      const hidO = ox < 0.5 - 1e-6 || ox > S.W - 0.5 + 1e-6, hidU = u.x >= S.W;
      const e = hidO && hidU ? 0 : Math.hypot(ox - u.x, oy - u.y) * 8;
      if (e > t.worst) { t.worst = e; t.at = k; }
      if (TRACE && TRACE[0] === String(key) && k >= TRACE[1] && k <= TRACE[2]) console.log(`  k=${k} orig ${(ox - .5).toFixed(3)},${(oy - .5).toFixed(3)}  ours ${(u.x - .5).toFixed(3)},${(u.y - .5).toFixed(3)} d${u.dir} ${u.mode || ''}`);
      const cellOf = (x, y, hid) => hid ? 'hidden' : `${Math.round(x - .5 + 1e-6)},${Math.round(y - .5 + 1e-6)}`, oc = cellOf(ox, oy, hidO), uc = cellOf(u.x, u.y, hidU);
      if (oc !== t.lastO) { t.segO.push([k, oc]); t.lastO = oc; } if (uc !== t.lastU) { t.segU.push([k, uc]); t.lastU = uc; }
    }
    // events: the original's freeze word and score words; ours from the sim's own state
    if ((d[FREEZE] || 0) && !(prev[FREEZE] || 0)) evO.push(`k=${k} freeze ${d[FREEZE]}`);
    // scores: every change but a plain pellet's 10 (the pellets are summed and compared at the end)
    const pelO = d[PACSCORE] - prev[PACSCORE] === 10 || (d[PACSCORE] - prev[PACSCORE] === 1610 && !wasOver);   // the last pellet comes with the bonus
    for (const a of ['80123834', '80123838', '8012383c', '80123840', '80123844']) if (d[a] !== prev[a] && !(d[a] - prev[a] === 10 && pelO)) evO.push(`k=${k} ${a.slice(-2)}: ${prev[a] ?? 0}->${d[a]}`);
    if (pelO) pel.o.push(k);
    s.scores.forEach((v, i) => { const dv = v - prevScores[i]; if ((dv === 10 || (dv === 10 + S.CFG.clearBonus && s.overReason === 'cleared')) && i === s.pacPlayer) pel.u.push(k); if (v !== prevScores[i] && dv !== 10) evU.push(`k=${k} score[${i}] ${prevScores[i]}->${v}`); }); prevScores = s.scores.slice();
    if (!wasOver) for (const e of s.events) if (e !== 'pellet') evU.push(`k=${k} ${e}`);
    if (s.freeze > 0 && !st.frozeAt) { st.frozeAt = k; evU.push(`k=${k} freeze ${(s.freeze * FPS).toFixed(0)} frames`); }
    if (s.over && !st.overAt) { st.overAt = k; evU.push(`k=${k} over: ${s.overReason}, catcher ${s.catcher}`); }
    prev = d;
  }
  for (const [key] of movers) {
    const t = st[key]; if (t.segO.length < 2 && t.segU.length < 2) continue;
    // the same cells in the same order: compare each entry frame; stop at the first cell that differs
    const diffs = {}; let same = 0;
    for (; same < Math.min(t.segO.length, t.segU.length) && t.segO[same][1] === t.segU[same][1]; same++) { const x = t.segU[same][0] - t.segO[same][0]; diffs[x] = (diffs[x] || 0) + 1; }
    if (same < Math.max(t.segO.length, t.segU.length)) diffs['paths part at ' + (t.segO[same] || t.segU[same])[0]] = (t.segO[same] || [])[1] + ' / ' + (t.segU[same] || [])[1];
    console.log(`${key === 'pac' ? 'Pac-Man' : 'ghost ' + key}: worst gap ${t.worst.toFixed(2)} px at k=${t.at}; cells orig ${t.segO.length}, ours ${t.segU.length}; entry frames (ours - orig): ${JSON.stringify(diffs)}; end cells ${t.lastO} / ${t.lastU}`);
  }
  const pd = {}; pel.o.forEach((k, i) => { if (pel.u[i] != null) { const x = pel.u[i] - k; pd[x] = (pd[x] || 0) + 1; } });
  console.log(`pellets eaten: orig ${pel.o.length}, ours ${pel.u.length}; frame differences in order (ours - orig): ${JSON.stringify(pd)}`);
  console.log('original:', evO.slice(0, 80).join('; ')); console.log('ours:    ', evU.slice(0, 80).join('; '));
})();
