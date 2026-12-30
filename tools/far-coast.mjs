// The coastline of Hong Kong's sheet (src/geo.js FAR, sea: true): the signed distance to the shore, + on land, on two grids:
// 30 m round the two airports (HKG, LRK) and 240 m over the rest. From OpenStreetMap coastline ways (ODbL, land on the left).
// Run: node tools/far-coast.mjs coast.json   (Overpass: way[natural=coastline] of 21.35-23.3 N, 112.95-115.2 E, "out geom")
//   → data/coast-hkg.json and src/gen/far-coast.js
import fs from 'node:fs';
import zlib from 'node:zlib';
import { project } from '../src/geo.js';
import { ll } from './kai-tak.mjs';

const CREDIT = '(c) OpenStreetMap contributors, ODbL 1.0';
const ways = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).elements.filter((e) => e.geometry).map((e) => e.geometry.map((q) => project(q.lat, q.lon)));

// box: [north, south, west, east]; C cell (m); unit: metres a step of the stored byte; edits: [land?, polygon] in lat/lon
export function grid([n, s, w, e], C, unit, edits = []) {
  const a = project(n, w), b = project(s, e), X0 = a.x, Z0 = a.z, W = Math.round((b.x - a.x) / C), H = Math.round((b.z - a.z) / C), N = W * H;
  const best = new Float32Array(N).fill(1e9), side = new Int8Array(N), K = 3;
  for (const P of ways) for (let k = 0; k + 1 < P.length; k++) {
    const p = P[k], q = P[k + 1], dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz); if (L < 0.01) continue;
    const i0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - X0) / C) - K), i1 = Math.min(W - 1, Math.floor((Math.max(p.x, q.x) - X0) / C) + K);
    const j0 = Math.max(0, Math.floor((Math.min(p.z, q.z) - Z0) / C) - K), j1 = Math.min(H - 1, Math.floor((Math.max(p.z, q.z) - Z0) / C) + K);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + (i + 0.5) * C - p.x, z = Z0 + (j + 0.5) * C - p.z, t = Math.max(0, Math.min(1, (x * dx + z * dz) / (L * L))), d = Math.hypot(x - dx * t, z - dz * t);
      const cr = (x * dz - z * dx) / L, o = j * W + i; // + = left of the way (x east, z south) = land
      // at a corner both segments are equally near: the one the point stands more square to decides
      const m = d - 1e-3 * Math.abs(cr); if (m < best[o]) { best[o] = m; side[o] = cr >= 0 ? 1 : -1; }
    }
  }
  // the cells away from the shore take their neighbours' side; distance on from there (chamfer)
  const D = new Float32Array(N); let open = [];
  for (let k = 0; k < N; k++) { if (side[k]) open.push(k); D[k] = side[k] ? Math.max(0, best[k]) : 1e9; }
  while (open.length) { const nx = []; for (const k of open) { const i = k % W; for (const [o, ok] of [[k - 1, i > 0], [k + 1, i < W - 1], [k - W, k >= W], [k + W, k < N - W]]) if (ok && !side[o]) { side[o] = side[k]; nx.push(o); } } open = nx; }
  const ed = edits.map(([land, p]) => [land, p.map(([la, lo]) => { const q = project(la, lo); return [q.x, q.z]; })]);
  if (ed.length) for (let k = 0; k < N; k++) { // each edit is a union with land, or a cut
    const x = X0 + ((k % W) + 0.5) * C, z = Z0 + (Math.floor(k / W) + 0.5) * C;
    for (const [land, P] of ed) {
      let inn = false, m = 1e9;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [ax, az] = P[j], [bx, bz] = P[i]; if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inn = !inn; const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))); m = Math.min(m, Math.hypot(x - ax - ex * t, z - az - ez * t)); }
      if (m > 3 * C && !inn) continue;
      const own = (side[k] || -1) * D[k], sd = inn ? m : -m, v = land ? Math.max(own, sd) : Math.min(own, -sd);
      side[k] = v >= 0 ? 1 : -1; D[k] = Math.abs(v);
    }
  }
  // lines one cell wide between two cells of the other side: slips of the side at a corner, and piers too thin to draw
  for (const st of [1, W]) for (let k = W + 1; k < N - W - 1; k++) if (side[k] !== side[k - st] && side[k] !== side[k + st]) { side[k] = side[k - st]; D[k] = C / 2; for (const o of [k - st, k + st]) if (D[o] > 1e8 || D[o] < C) D[o] = C; }
  for (const [f, t, st] of [[0, H, 1], [H - 1, -1, -1]]) for (let j = f; j !== t; j += st) for (let ii = 0; ii < W; ii++) { const i = st > 0 ? ii : W - 1 - ii, k = j * W + i; let v = D[k]; for (const [di, dj, c] of [[-st, 0, 1], [0, -st, 1], [-st, -st, Math.SQRT2], [st, -st, Math.SQRT2]]) { const a2 = i + di, b2 = j + dj; if (a2 < 0 || a2 >= W || b2 < 0 || b2 >= H) continue; const o = b2 * W + a2; if (side[o] === side[k] || !side[k]) v = Math.min(v, D[o] + c * C); } D[k] = v; }
  const o = new Int8Array(N); let land = 0;
  for (let k = 0; k < N; k++) { const v = Math.max(-127, Math.min(127, Math.round(((side[k] || -1) * D[k]) / unit))); o[k] = v; if (v > 0) land++; }
  const dl = new Int8Array(N); for (let k = 0; k < N; k++) dl[k] = o[k] - (k % W ? o[k - 1] : 0);
  return { x: X0, z: Z0, w: W, h: H, c: C, unit, land: +((100 * land) / N).toFixed(1), raw: o, data: zlib.deflateRawSync(Buffer.from(dl.buffer), { level: 9 }).toString('base64') };
}
// 1998: the strip of the runway and the aprons were land all round (drawn in the runway's frame, tools/kai-tak.mjs)
const KT = [[true, [[-300, 95], [3400, 95], [3470, 60], [3470, -110], [3400, -140], [600, -140], [300, -300], [-300, -300]].map(ll)]];
const fine = grid([22.42, 22.18, 113.80, 114.33], 30, 10, KT), wide = grid([23.29, 21.36, 112.96, 115.19], 240, 100);
if (process.env.PNG) fs.writeFileSync(process.env.PNG, Buffer.concat([Buffer.from(`P5\n${fine.w} ${fine.h}\n255\n`), Buffer.from(fine.raw.map((v) => v)).map((v) => { const q = (v << 24) >> 24; return q > 0 ? 200 - Math.min(80, q) : 60 + Math.max(-50, q); })]));
const out = { credit: CREDIT, HKG: [fine, wide].map(({ raw, land, ...g }) => g) };
fs.writeFileSync('data/coast-hkg.json', JSON.stringify(out)); fs.writeFileSync('src/gen/far-coast.js', `// Generated by tools/far-coast.mjs from data/coast-hkg.json — do not edit.\nexport const FAR_COAST = ${JSON.stringify(out)};\n`);
console.log(fine.w, fine.h, fine.land, wide.w, wide.h, wide.land, fs.statSync('src/gen/far-coast.js').size);
