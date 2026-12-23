// v1.17: checks the cumulonimbus layout (Wang tiles, src/cumulonimbus.js) and prints its statistics.
// usage: node tools/test-cb-tiles.mjs [--seeds=30] [--svg=FILE] [--freq=X]     exit code 1 if a check fails
// Area: 60 x 60 tiles (5,400 x 5,400 km) per seed, flat ground, no airports: the layout itself.
import fs from 'node:fs';
import { CB, CB_TILE, CB_CROSS, CB_GAP, CB_FORMS, CB_RMAX, cbTile, cbCovers } from '../src/cumulonimbus.js';
import { hash2, mulberry32 } from '../src/util.js';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=')[1];
const N = 60, SEEDS = +arg('seeds', 30), FREQ = +arg('freq', CB.frequency), L = CB_TILE, LAG = Math.round(L / 10000);
let bad = 0; const check = (name, n, of) => { if (n) bad++; console.log(`${n ? 'FAIL' : 'pass'}  ${name}: ${n} of ${of}`); };
let mism = 0, edges = 0, seam = 0, total = 0, over = 0, limits = 0, sameEdge = 0, edgePairs = 0, giants = 0, giantNext = 0;
const forms = CB_FORMS.map(() => 0), area = CB_FORMS.map(() => 0), nn = [], perTile = [0, 0, 0, 0, 0], acf = [], acfOld = [], layouts = []; let sameNN = 0, cov = 0, pts = 0;
// autocorrelation of the towers' density map (10 km pixels) along the two axes, for lags of 10 to 200 km
const corr = (T, W) => {
  const P = 10000, n = Math.floor(W / P), m = new Float64Array(n * n), out = [];
  for (const q of T) { const i = Math.floor(q.sx / P), j = Math.floor(q.sz / P); if (i >= 0 && j >= 0 && i < n && j < n) m[j * n + i]++; }
  const mu = m.reduce((a, b) => a + b, 0) / m.length, va = m.reduce((a, b) => a + (b - mu) ** 2, 0) / m.length;
  for (let l = 1; l <= 20; l++) { let s = 0, c = 0; for (let j = 0; j < n; j++) for (let i = 0; i + l < n; i++) { s += (m[j * n + i] - mu) * (m[j * n + i + l] - mu) + (m[i * n + j] - mu) * (m[(i + l) * n + j] - mu); c += 2; } out.push(s / c / va); }
  return out;
};
for (let s = 0; s < SEEDS; s++) {
  const seed = 1000 + s * 77, tiles = new Map(), T = [], at = (i, j) => tiles.get(i + ',' + j);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) { const t = cbTile(ix, iz, seed, FREQ); tiles.set(ix + ',' + iz, t); perTile[t.towers.length]++; for (const q of t.towers) { q.t = t; T.push(q); } }
  layouts.push({ tiles, T });
  for (const t of tiles.values()) {
    const e = at(t.ix + 1, t.iz), b = at(t.ix, t.iz + 1);
    if (e) { edges++; if (t.edges.E !== e.edges.W || !!(t.mine & 2) === !!(e.mine & 1)) mism++; }
    if (b) { edges++; if (t.edges.S !== b.edges.N || !!(t.mine & 8) === !!(b.mine & 4)) mism++; }
    for (const n of [e, b]) if (n) for (const p of t.towers) for (const q of n.towers) { edgePairs++; if (p.form === q.form) sameEdge++; }
    for (const q of t.towers) {
      const x = q.sx - t.ix * L, z = q.sz - t.iz * L, r = q.rb, lim = (bit) => (t.mine & bit ? CB_CROSS : -(CB_CROSS + CB_GAP)) + 1; total++;
      if (x - r < -lim(1) || x + r > L + lim(2) || z - r < -lim(4) || z + r > L + lim(8)) seam++;
      const f = 0.3048; if (q.top < CB.topFt[0] * f || q.top > CB.topFt[1] * f + 1e-6 || q.base < CB.baseFt[0] * f || q.base > CB.baseFt[1] * f + 1e-6 || q.rb > CB_RMAX[q.form] || q.turrets.some((u) => u[3] > q.top + 1e-6)) limits++;
      if (q.giant) { giants++; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const o = (a || b) && at(t.ix + a, t.iz + b); if (o && o.towers.some((w) => w.giant)) giantNext++; } }
      forms[q.form]++;
    }
  }
  const near = (q) => { const o = []; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const t = at(q.t.ix + a, q.t.iz + b); if (t) o.push(...t.towers); } return o; };
  for (const q of T) { let m = 1e9, w = null; for (const o of near(q)) if (o !== q) { const d = Math.hypot(o.sx - q.sx, o.sz - q.sz); if (d < o.rb + q.rb) over += 0.5; if (d < m) { m = d; w = o; } } if (w) { nn.push(m); if (w.form === q.form) sameNN++; } }
  const rnd = mulberry32(s + 5);
  for (let i = 0; i < 80000; i++) { const x = (2 + rnd() * (N - 4)) * L, z = (2 + rnd() * (N - 4)) * L, ix = Math.floor(x / L), iz = Math.floor(z / L); pts++; let c = null; for (let b = -1; b <= 1 && !c; b++) for (let a = -1; a <= 1 && !c; a++) c = at(ix + a, iz + b).towers.find((q) => cbCovers(q, x, z)); if (c) { cov++; area[c.form]++; } }
  acf.push(corr(T, N * L));
  const O = [], M = Math.floor(N * L / 40000); for (let iz = 0; iz < M; iz++) for (let ix = 0; ix < M; ix++) { const h = hash2(ix, iz, 81 + s); if (h > 0.09) continue; const r = mulberry32(Math.floor(h * 1e9)); O.push({ sx: (ix + 0.2 + r() * 0.6) * 40000, sz: (iz + 0.2 + r() * 0.6) * 40000 }); }
  acfOld.push(corr(O, N * L));
}
const share = forms.map((n) => n / total), chance = share.reduce((a, b) => a + b * b, 0); nn.sort((a, b) => a - b);
console.log(`${SEEDS} seeds, ${N * L / 1000} x ${N * L / 1000} km each, frequency ${FREQ}: ${total} towers`);
check('edge pairs that do not match', mism, edges); check('towers further over a seam than its colour allows', seam, total);
check('overlapping towers (bounding circles)', over, total); check('towers outside the height or size limits', limits, total);
check('same form across a shared edge', sameEdge, edgePairs); check('giants with a giant in a neighbouring tile', giantNext, giants);
const used = new Set(); for (const l of layouts) for (const t of l.tiles.values()) used.add(t.mine); check('edge combinations never used', 16 - used.size, 16);
check('forms that never appear', forms.filter((n) => !n).length, forms.length);
const mean = (A) => A[0].map((_, i) => A.reduce((a, b) => a + b[i], 0) / A.length), m = mean(acf), o = mean(acfOld);
check(`strong repeat at the tile spacing (autocorrelation at ${L / 1000} km above 0.05)`, m[LAG - 1] > 0.05 ? 1 : 0, 1);
const pc = (v) => (100 * v).toFixed(1) + ' %';
console.log(`towers per 100,000 km2: ${(total / SEEDS / (N * L / 1000) ** 2 * 1e5).toFixed(2)}, cover ${pc(cov / pts)}`);
console.log('towers per tile 0/1/2/3/4:', perTile.map((n) => Math.round(100 * n / (N * N * SEEDS)) + ' %').join(' '));
console.log('forms, by count | by area:', CB_FORMS.map((f, i) => `${f.id} ${pc(share[i])} | ${pc(area[i] / cov)}`).join(', '));
console.log(`nearest neighbour: min ${(nn[0] / 1000).toFixed(1)} km, 5 % ${(nn[Math.floor(nn.length * 0.05)] / 1000).toFixed(1)}, median ${(nn[nn.length >> 1] / 1000).toFixed(1)}; same form as the nearest: ${pc(sameNN / nn.length)} (chance ${pc(chance)})`);
console.log('autocorrelation, km:value ', m.map((v, i) => `${(i + 1) * 10}:${v.toFixed(3)}`).join(' '));
console.log('the plain 40 km grid of v1.16', o.map((v, i) => `${(i + 1) * 10}:${v.toFixed(3)}`).join(' '));
if (arg('svg', '')) { // the map: tiles, edge colours, towers by form
  const n = 14, K = 80, C = ['#e8862e', '#4f8fd0', '#9b5fc0', '#2f9e8f', '#c9a21a', '#7a6a55', '#c2185b', '#5b2a86'], { tiles } = layouts[0], P = (v) => (v / L * K).toFixed(1); let g = '';
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) { const t = tiles.get(ix + ',' + iz), x = ix * K, z = iz * K, c = (e) => (e ? '#d2483f' : '#3f6fd2'); g += `<path d="M${x} ${z + 4}V${z + K - 4}" stroke="${c(t.edges.W)}" stroke-width="2.5"/><path d="M${x + 4} ${z}H${x + K - 4}" stroke="${c(t.edges.N)}" stroke-width="2.5"/>`; }
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) for (const q of tiles.get(ix + ',' + iz).towers) {
    const a = Math.atan2(q.wz, q.wx) * 57.2958; g += `<g fill="${C[q.form]}">`;
    if (q.Ra) g += `<ellipse rx="${P(q.Ra)}" ry="${P(q.Ra * q.asp)}" fill-opacity="0.45" transform="translate(${P(q.x + q.wx * q.anvAt)} ${P(q.z + q.wz * q.anvAt)}) rotate(${a.toFixed(1)})"/>`;
    for (const [x, z, r] of q.turrets) g += `<circle cx="${P(q.x + x)}" cy="${P(q.z + z)}" r="${P(r)}" fill-opacity="0.8"/>`; g += `<circle cx="${P(q.x)}" cy="${P(q.z)}" r="${P(q.R)}"/></g>`;
  }
  const W = n * K, leg = CB_FORMS.map((f, i) => `<circle cx="${12 + (i % 4) * 278}" cy="${W + 24 + (i >> 2) * 24}" r="7" fill="${C[i]}"/><text x="${26 + (i % 4) * 278}" y="${W + 28 + (i >> 2) * 24}">${f.name}</text>`).join('');
  fs.writeFileSync(arg('svg', ''), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 ${W + 12} ${W + 96}" font-family="sans-serif" font-size="13"><rect x="-6" y="-6" width="${W + 12}" height="${W + 96}" fill="#f4f3ee"/><svg width="${W}" height="${W}" viewBox="0 0 ${W} ${W}">${g}</svg>${leg}<text x="6" y="${W + 78}">${L / 1000} km tiles, ${n * L / 1000} km across, north up. Edge colour: red = the tile to its west / north may reach over it, blue = the tile to its east / south. Pale: anvil.</text></svg>`);
}
console.log(bad ? `FAIL: ${bad} checks` : 'PASS: all checks');
process.exitCode = bad ? 1 : 0;
