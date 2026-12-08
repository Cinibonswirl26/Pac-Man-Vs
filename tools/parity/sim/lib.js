// Parity harness: our sim on the disc's maze, stepped at the original's 60 Hz frames. Set DISC to your disc image.
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '..', '..', '..');
const Disc = require(REPO + '/client/disc.js'), MazeData = require(REPO + '/client/mazedata.js'), Sim = require(REPO + '/shared/sim.js');
const DISC = process.env.DISC;
if (!DISC) { console.error('set DISC to your disc image'); process.exit(2); }
const blob = { slice: (a, b) => ({ arrayBuffer: async () => { const fd = fs.openSync(DISC, 'r'); const buf = Buffer.alloc(b - a); fs.readSync(fd, buf, 0, b - a, a); fs.closeSync(fd); return buf.buffer.slice(buf.byteOffset, buf.byteOffset + (b - a)); } }) };
async function maze(stage) { const d = await Disc.open(blob), rom = await d.read(MazeData.PATH); return MazeData.all(rom, Sim.makeMaze)[stage - 1]; }
// original mover record i (SPEC.md: 0x80147AE0 + 0xA0 * i; Pac-Man is 4) -> drawn px, from its cell + progress toward the target
function origPos(d, i) {
  const b = 0x80147AE0 + 0xA0 * i, h = a => (d[a.toString(16)] || 0);
  const w0 = h(b), w4 = h(b + 4), pr = new Float32Array(new Uint32Array([h(b + 12)]).buffer)[0];
  const fx = w0 >>> 16, fy = w0 & 0xffff, tx = w4 >>> 16, ty = w4 & 0xffff;
  return { x: fx + Math.sign(tx - fx) * pr, y: fy + Math.sign(ty - fy) * pr, fx, fy, tx, ty, pr, dir: h(b + 8) >>> 24 };
}
// one JSON object per emulated frame; a frame now and then reads all zeros (skip rows where the records are 0)
const rows = file => fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l));
module.exports = { Sim, maze, origPos, rows };
