// v2.0: bad samples of the height source (spikes to 3,125 m and holes to 0 m on the shore of Lake Toba, and a few more), smoothed over
// from the ground round them. Called by tools/dem.mjs for every west-sheet grid it writes; on a file that exists already:
//   node tools/dem-repair.mjs data/terrain/world.dem.json
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

// [north, south, west, east]
export const BAD = [
  [2.4312, 2.4205, 98.8040, 98.8085], [2.4195, 2.4150, 98.8094, 98.8138], // the wall south-west of Samosir
  [2.4101, 2.4040, 99.0798, 99.0844], [2.4850, 2.4796, 98.7619, 98.7655], [2.7500, 2.7420, 98.7500, 98.7580], [2.7225, 2.7155, 98.8025, 98.8095],
  [2.2625, 2.2545, 98.8920, 98.9005], // Dolok Sanggul
  [1.7075, 1.7033, 98.7618, 98.7665], // an islet off Sibolga
];
// H: Int16Array row-major from the north-west corner, changed in place. Returns how many cells were filled
export function repair(H, w, h, b) {
  let n = 0; const dy = (b.north - b.south) / h, dx = (b.east - b.west) / w;
  for (const [N, S, W, E] of BAD) {
    // every cell that touches the box
    const j0 = Math.floor((b.north - N) / dy), j1 = Math.floor((b.north - S) / dy), i0 = Math.floor((W - b.west) / dx), i1 = Math.floor((E - b.west) / dx);
    if (j0 < 1 || i0 < 1 || j1 > h - 2 || i1 > w - 2) continue;
    const cw = i1 - i0 + 3, ch = j1 - j0 + 3, F = new Float32Array(cw * ch); let sum = 0, m = 0;
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) if (!j || !i || j === ch - 1 || i === cw - 1) { sum += F[j * cw + i] = H[(j0 - 1 + j) * w + i0 - 1 + i]; m++; }
    for (let j = 1; j < ch - 1; j++) for (let i = 1; i < cw - 1; i++) F[j * cw + i] = sum / m;
    for (let k = 0; k < 400; k++) for (let j = 1; j < ch - 1; j++) for (let i = 1; i < cw - 1; i++) { const q = j * cw + i; F[q] = (F[q - 1] + F[q + 1] + F[q - cw] + F[q + cw]) / 4; }
    for (let j = 1; j < ch - 1; j++) for (let i = 1; i < cw - 1; i++) { H[(j0 - 1 + j) * w + i0 - 1 + i] = Math.round(F[j * cw + i]); n++; }
  }
  return n;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) for (const f of process.argv.slice(2)) {
  const D = JSON.parse(fs.readFileSync(f, 'utf8')), raw = zlib.inflateRawSync(Buffer.from(D.data, 'base64')), d = new Int16Array(raw.buffer, raw.byteOffset, D.w * D.h), H = new Int16Array(D.w * D.h);
  for (let j = 0; j < D.h; j++) for (let i = 0; i < D.w; i++) { const k = j * D.w + i; H[k] = d[k] + (i ? H[k - 1] : j ? H[k - D.w] : 0); }
  const n = repair(H, D.w, D.h, D.bounds), o = new Int16Array(D.w * D.h);
  for (let j = 0; j < D.h; j++) for (let i = 0; i < D.w; i++) { const k = j * D.w + i; o[k] = H[k] - (i ? H[k - 1] : j ? H[k - D.w] : 0); }
  D.data = zlib.deflateRawSync(Buffer.from(o.buffer), { level: 9 }).toString('base64'); fs.writeFileSync(f, JSON.stringify(D)); console.log(f, n, 'cells filled');
}
