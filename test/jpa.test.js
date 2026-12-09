// node test/jpa.test.js <disc image>: the particle file on the player's disc, and the exchange screen's effects
// (emitters 14 and 15 on the winner's circle, 11 on the loser's) and the stand-in's smoke puff (3) run through the simulator.
const fs = require('fs'), Disc = require('../client/disc.js'), JPA = require('../client/jpa.js');
const file = process.argv[2]; if (!file) { console.log('usage: node test/jpa.test.js <image>'); process.exit(2); }
const blob = { slice: (a, b) => ({ arrayBuffer: async () => { const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(b - a); fs.readSync(fd, buf, 0, b - a, a); fs.closeSync(fd); return buf.buffer.slice(buf.byteOffset, buf.byteOffset + (b - a)); } }) };
(async () => {
  const d = await Disc.open(blob);
  let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
  const P = JPA.parse(new Uint8Array(await d.read('PROOT/Effect/pacman_particle00.jpc')));
  ok(P.resources.size > 15 && P.textures.length > 8, `${P.resources.size} emitters, ${P.textures.length} textures`);
  ok(!P.unknown.length || P.unknown.every(t => /^[A-Z0-9]{4}$/.test(t)), 'block tags ' + P.unknown);
  for (const id of [11, 14, 15]) {
    const r = P.resources.get(id);
    ok(r && r.bem && r.bsp && r.esp, `emitter ${id} has its emitter, look and life blocks`);
    const t = P.textures[r.tdb[r.bsp.texIdx]], img = Disc.decodeBTI(t.bti);
    ok(img.w > 0 && img.h > 0 && img.rgba.some(v => v > 0), `emitter ${id} texture ${t.name}`);
    const e = JPA.emitter(r, 7); let most = 0;
    for (let f = 0; f < 300; f++) { e.step(); most = Math.max(most, e.count); }
    const q = e.quads(320, 240, 1);
    ok(q.every(x => x.pts.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])) && Number.isFinite(x.alpha)), `emitter ${id}: no NaNs`);
    ok(most > 0 && most < 200, `emitter ${id}: ${most} particles at most`);
  }
  // the sunburst: twelve rays a burst (one per division of its circle), bursts 91 frames apart
  const sun = JPA.emitter(P.resources.get(14), 1); sun.step();
  ok(sun.count === 12 && P.resources.get(14).bem.div === 12, 'sunburst: twelve rays at once');
  // the loser's streaks: the spawn rate follows its key-framed curve between 0.1 and 0.7 a frame
  const k = P.resources.get(11).keys[0];
  ok(k && k.loop && Math.abs(JPA.curve(k, 0) - 0.1) < 1e-6 && Math.abs(JPA.curve(k, 15) - 0.4) < 1e-3 && Math.abs(JPA.curve(k, 30) - 0.1) < 1e-6, 'streak rate curve, looping every 30 frames');
  // a stand-in woken: emitter 3, a puff of seven smoke clouds thrown out at once, turned at random, gone in about 15 frames
  { const r = P.resources.get(3), e = JPA.emitter(r, 3); e.step(); const n = e.count, q = e.quads(0, 0, 1);
    const ang = q.map(x => Math.atan2(x.pts[1][1] - x.pts[0][1], x.pts[1][0] - x.pts[0][0]).toFixed(2));
    ok(P.textures[r.tdb[r.bsp.texIdx]].name === 'mk_smoke' && n === 7, 'smoke puff: seven clouds at once, ' + n);
    ok(new Set(ang).size > 3, 'the clouds are turned at random');
    e.runTo(20); ok(e.count === 0, 'the puff is gone after 20 frames'); }
  // the leader's row on the panel: emitter 26, a line of thirteen glows 140/12 apart rising 1.4 a frame for 15 frames, every 26
  { const e = JPA.emitter(P.resources.get(26), 1); e.step(); const q = e.quads(0, 0, 1).map(x => (x.pts[0][0] + x.pts[2][0]) / 2).sort((a, b) => a - b);
    ok(q.length === 13 && Math.abs(q[1] - q[0] - 140 / 12) < 0.01 && Math.abs(q[12] - q[0] - 140) < 0.01, 'light row: thirteen glows end to end over 140, ' + q.length);
    const y0 = e.quads(0, 0, 1)[0].pts[0][1]; e.step(); ok(Math.abs(e.quads(0, 0, 1)[0].pts[0][1] - y0 + 1.4) < 0.01, 'the row rises 1.4 a frame');
    e.runTo(16); ok(e.count === 0, 'gone after 15 frames'); e.runTo(27); ok(e.count === 13, 'the next row 26 frames after the first'); }
  // a cleared maze's stars: emitter 0, a box over the whole layout, a star picture mirrored into four, white 4 frames in 11,
  // falling off the picture within about 30 frames (about 10 on it at a time once the opening burst is gone)
  { const r = P.resources.get(0), b = r.bsp, e = JPA.emitter(r, 5);
    ok(r.bem.volume === 'cube' && P.textures[r.tdb[b.texIdx]].name === 'pm_kira00' && b.tileS && b.tileT, 'stars: box volume, the star picture mirrored both ways');
    ok(b.prmAnm && b.prmAnm.length === 11 && b.prmAnm.filter(c => c[0] === 1).length === 4 && b.colorAnmType === 1, 'stars: white 4 frames out of every 11');
    const on = () => e.quads(0, 0, 1).filter(q => { const x = (q.pts[0][0] + q.pts[2][0]) / 2, y = (q.pts[0][1] + q.pts[2][1]) / 2; return x >= 0 && x <= 608 && y >= 0 && y <= 448; });
    e.runTo(17); const xs = on().map(q => q.pts[0][0]);
    ok(xs.length > 40 && Math.min(...xs) < 100 && Math.max(...xs) > 500, 'stars: the opening burst over the whole picture, ' + xs.length);
    e.runTo(120); const lit = on().filter(q => JPA.tinted({ w: 1, h: 1, rgba: new Uint8Array([255, 255, 255, 255]) }, b, q.clr).rgba[0] > 128).length;
    ok(lit >= 3 && lit <= 20, 'stars: about 10 lit on the picture at a time, ' + lit); }
  if (fails) process.exit(1); console.log('particles ok');
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
