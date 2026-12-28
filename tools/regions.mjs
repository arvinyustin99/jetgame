// v2.0: finer satellite ground for whole regions, between the sheets (400 m) and the airports (20-40 m): North Sumatra round Lake
// Toba, from Sidikalang and Merek to Sibolga, and the island of Nias → data/airports/landcover/region-<name>.landcover.json (100 m cells).
//
//   node tools/regions.mjs toba|nias|priangan|bali [--roads=FILE] [--look=DIR] [--offline]
//
// --roads: an Overpass answer (ways with geometry, © OpenStreetMap contributors, ODbL): trunk and primary roads are drawn into the
// grid (class 10); a file is only needed the first time, the roads are kept in data/regions-roads.json.
// Classes as tools/landcover.mjs, plus a light / dark step a cell (tex 0-7, as tools/volcanoes.mjs). Water inside a lake of
// data/lakes-west.json is class 1; the sea is 0. Imagery and licence: see tools/landcover.mjs (zoom 12 ≈ 38 m/px), tiles in tools/out/tiles/.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { classify, readDem } from './landcover.mjs';
import { decodeRing } from '../src/geo.js';

// the closed shorelines of data/coast-detail.json that touch a box, ways joined end to end: rings of [lon, lat] (as tools/volcanoes.mjs,
// which cannot be imported without running it)
function shoreRings(b) {
  const D = JSON.parse(fs.readFileSync('data/coast-detail.json', 'utf8')), ways = [], out = [], same = (p, q) => p[0] === q[0] && p[1] === q[1];
  for (const e of D.lines) { const p = decodeRing(e, D.q); if (p.some(([lo, la]) => lo > b.west && lo < b.east && la > b.south && la < b.north)) ways.push(p); }
  while (ways.length) {
    let p = ways.pop();
    for (let k; !same(p[0], p.at(-1)) && (k = ways.findIndex((q) => same(q[0], p.at(-1)))) >= 0;) p = p.concat(ways.splice(k, 1)[0].slice(1));
    if (same(p[0], p.at(-1))) out.push(p);
  }
  return out;
}

const REGIONS = {
  toba: { b: [3.0, 1.6, 98.35, 99.35], dem: 'world-toba' }, nias: { b: [1.58, 0.5, 97.02, 97.98], dem: 'world-nias' },
  // Bekasi, Karawang, Purwakarta, Cimahi, Bandung: 50 m cells (zoom 13), as towns, factories and paddies lie close together; the roads
  // come from tools/corridor.mjs; ponds and rivers are their own class (11)
  priangan: { b: [-6.08, -7.02, 106.93, 107.78], dem: 'world-priangan', cell: 50, z: 13, java: 1, roads: 'priangan', rivers: 'rivers' },
  // Bali with Nusa Penida: the same, but its shore is mapped, so the sea is what lies outside it
  bali: { b: [-8.04, -8.88, 114.42, 115.73], dem: 'east-bali', sheet: 'east', cell: 50, z: 13, java: 1, shore: 1, roads: 'bali', rivers: 'rivers-bali', town: 1,
    // bare lava and ash, no town: [lat, lon, m] (Agung, Batur). Clouds left in the picture over the forest of the west: [n, s, w, e], above m
    rock: [[-8.343, 115.508, 3500], [-8.228, 115.383, 5000]], cloud: [-8.17, -8.32, 114.60, 114.86, 250] },
};
// the towns: [lat, lon, radius m]: built-up ground there where the picture is not forest (OSM place nodes)
const TOWNS = [[2.6075, 98.6959, 900], [2.2601, 98.7500, 1300], [2.2130, 98.9762, 1300], [2.0230, 98.9649, 1500], [1.7370, 98.7846, 1700], [1.6822, 98.8234, 1100], [2.3335, 99.0668, 1300], [2.6618, 98.9392, 900], [2.4448, 99.1561, 900], [2.3526, 99.1263, 700], [2.6509, 98.8635, 450], [2.6706, 98.8608, 450], [2.4340, 98.8849, 500], [2.7584, 98.2985, 1300], [2.9441, 98.5246, 700],
  [1.2901, 97.6151, 1700], [0.5695, 97.8197, 900], [1.3949, 97.1687, 700], [1.3892, 97.3587, 600], [0.8995, 97.5830, 500], [0.8544, 97.8071, 450], [0.9520, 97.4167, 400]];
const name = process.argv[2], R = REGIONS[name], args = process.argv.slice(3), opt = (k) => (args.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
if (!R) throw new Error('region?');
const LAYER = 's2cloudless-2024_3857', Z = R.z || 12, CACHE = path.join('tools', 'out', 'tiles', LAYER, String(Z)), CELL = R.cell || 100;
const [north, south, west, east] = R.b, DN = readDem(`data/terrain/${R.dem}.dem.json`), DW = readDem(`data/terrain/${R.sheet || 'world'}.dem.json`), inD = (la, lo) => la < DN.bounds.north && la > DN.bounds.south && lo > DN.bounds.west && lo < DN.bounds.east, W = Math.round((east - west) * 111320 / CELL), H = Math.round((north - south) * 110574 / CELL);
const tileXY = (lat, lon) => { const n = 2 ** Z, s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
const tiles = new Map();
async function load(x, y) {
  const f = path.join(CACHE, `${x}_${y}.jpg`), bmp = path.join(CACHE, `${x}_${y}.bmp`);
  if (!fs.existsSync(f)) {
    if (args.includes('--offline')) throw new Error(`tile ${x},${y} not cached (offline)`);
    const res = await fetch(`https://tiles.maps.eox.at/wmts/1.0.0/${LAYER}/default/g/${Z}/${y}/${x}.jpg`, { headers: { 'User-Agent': 'terrain-build/1.0' } });
    if (!res.ok) throw new Error(`tile ${x},${y}: HTTP ${res.status}`);
    fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, Buffer.from(await res.arrayBuffer())); await new Promise((r) => setTimeout(r, 60));
  }
  if (!fs.existsSync(bmp)) execFileSync('sips', ['-s', 'format', 'bmp', f, '--out', bmp], { stdio: 'ignore' });
  const b = fs.readFileSync(bmp), off = b.readUInt32LE(10), hr = b.readInt32LE(22), Bpp = b.readUInt16LE(28) / 8, row = Math.ceil((256 * Bpp) / 4) * 4;
  tiles.set(x * 65536 + y, { b, off, Bpp, row, up: hr > 0 });
}
const [ax, ay] = tileXY(north, west).map(Math.floor), [bx, by] = tileXY(south, east).map(Math.floor);
for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) await load(x, y);
const lat = (j) => north - (j / H) * (north - south), lon = (i) => west + (i / W) * (east - west);
// rings of [lat, lon] filled into a mask
function fill(rings, M, v) {
  for (let j = 0; j < H; j++) {
    const la = lat(j + 0.5), xs = [];
    for (const r of rings) for (let k = 0, m = r.length - 1; k < r.length; m = k++) if (r[k][0] > la !== r[m][0] > la) xs.push(r[k][1] + ((r[m][1] - r[k][1]) * (la - r[k][0])) / (r[m][0] - r[k][0]));
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil(((xs[k] - west) / (east - west)) * W - 0.5)); i < W && lon(i + 0.5) < xs[k + 1]; i++) M[j * W + i] = v;
  }
}
const lake = new Uint8Array(W * H), land = new Uint8Array(W * H), box = { north, south, west, east };
for (const L of JSON.parse(fs.readFileSync('data/lakes-west.json', 'utf8')).lakes) fill([L.poly, ...L.holes], lake, 1);
fill(shoreRings(box).map((r) => r.map(([lo, la]) => [la, lo])), land, 1); // the islands; the mainland's shore is not a ring: its heights decide
// Java from above: towns are a pinkish grey, factory roofs white to blue-grey, paddies a dark even green that is no forest
function javaClass(r, g, b) {
  const v = Math.max(r, g, b), mn = Math.min(r, g, b), sat = v ? (v - mn) / v : 0;
  if (v >= 92 && sat < 0.24) return 5;
  if (b > g + 1 && b > r + 5) return 1;
  if (r > g + 26 && b < g * 0.86) return 4; // red soil
  if (r > g + 2 && v >= 52 && b > g * 0.72) return 6;
  if (r >= g - 4 && v >= 56 && b > g * 0.8) return 5;
  if (r >= g - 4 && v >= 44) return 4;
  return v < 58 ? 2 : 3;
}
function java(q, v, h, sl, r, g, b) {
  if (lake[q]) return 1;
  if (R.shore ? h <= 1 && !land[q] : h <= 1 && b > r + 4) return 0;
  if (v[1] > 2 && h < 60 && sl < 0.03) return 11;
  const town = v[5] + v[6];
  if (R.rock && r >= g - 5 && R.rock.some(([la, lo, m]) => Math.hypot((la - lat((q / W | 0) + 0.5)) * 110574, (lo - lon((q % W) + 0.5)) * 110100) < m)) return 4;
  if (R.cloud && h > R.cloud[4] && lat(q / W | 0) < R.cloud[0] && lat(q / W | 0) > R.cloud[1] && lon(q % W) > R.cloud[2] && lon(q % W) < R.cloud[3]) { if (b > 62) lum[q] = 34; if (v[3] <= 2 || b > 62) return 2; }
  if (town > (R.town || 2) && sl < 0.35) return v[5] > v[6] ? 5 : 6;
  if (v[4] + town > 2) return 4;
  if (h < 75 && sl < 0.035) return lum[q] < 24 ? 2 : 3; // the plain
  return v[3] > v[2] ? 3 : 2;
}
const cls = new Uint8Array(W * H), lum = new Float32Array(W * H), roof = new Uint8Array(W * H), rgb = new Uint8Array(W * H * 3);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const q = j * W + i, v = new Uint8Array(8); let r = 0, g = 0, b = 0;
  for (const [sx, sy] of [[0.2, 0.2], [0.8, 0.2], [0.5, 0.5], [0.2, 0.8], [0.8, 0.8]]) {
    const [fx, fy] = tileXY(lat(j + sy), lon(i + sx)), X = Math.floor(fx * 256), Y = Math.floor(fy * 256), t = tiles.get((X >> 8) * 65536 + (Y >> 8)), o = t.off + (t.up ? 255 - (Y & 255) : Y & 255) * t.row + (X & 255) * t.Bpp;
    const p = [t.b[o + 2], t.b[o + 1], t.b[o]]; v[R.java ? javaClass(...p) : classify(...p, 62)]++; r += p[0]; g += p[1]; b += p[2];
  }
  r /= 5; g /= 5; b /= 5; rgb[q * 3] = r; rgb[q * 3 + 1] = g; rgb[q * 3 + 2] = b; lum[q] = 0.3 * r + 0.59 * g + 0.11 * b; roof[q] = v[5] + v[6];
  const D = inD(lat(j + 0.5), lon(i + 0.5)) ? DN : DW, dj = Math.min(D.h - 1, Math.floor(((D.bounds.north - lat(j + 0.5)) / (D.bounds.north - D.bounds.south)) * D.h)), di = Math.min(D.w - 1, Math.floor(((lon(i + 0.5) - D.bounds.west) / (D.bounds.east - D.bounds.west)) * D.w)), h = D.heights[dj * D.w + di];
  const sl = dj > 0 && di > 0 && dj < D.h - 1 && di < D.w - 1 ? Math.hypot(D.heights[dj * D.w + di + 1] - D.heights[dj * D.w + di - 1], D.heights[(dj + 1) * D.w + di] - D.heights[(dj - 1) * D.w + di]) / 200 : 0;
  let best = 3; for (let k = 1; k < 8; k++) if (v[k] > v[best]) best = k;
  if (R.java) { cls[q] = java(q, v, h, sl, r, g, b); continue; }
  if (lake[q]) best = 1;
  else if (h <= 0 && !land[q]) best = 0;
  else if (best === 1) best = sl > 0.12 || lum[q] < 40 ? 2 : 3; // no lake there: a slope in the shade, or a flooded paddy
  else if ((best === 2 || best === 3) && r >= g - 3 && lum[q] > 42) best = 4; // the dry grass and ploughed fields of the plateau
  else if (sl > 0.35 && (best === 5 || best === 6)) best = 4; // bare rock and landslips on a steep wall, not a town
  cls[q] = best;
}
if (R.java && !R.shore) { // the sea: blue cells at sea level that hang together; what else is blue there are fish ponds
  const seen = new Uint8Array(W * H);
  for (let q0 = 0; q0 < W * H; q0++) if (cls[q0] === 0 && !seen[q0]) {
    const S = [q0]; seen[q0] = 1; for (let k = 0; k < S.length; k++) { const q = S[k], i = q % W; for (const p of [i ? q - 1 : -1, i < W - 1 ? q + 1 : -1, q - W, q + W]) if (p >= 0 && p < W * H && cls[p] === 0 && !seen[p]) { seen[p] = 1; S.push(p); } }
    if (S.length < 3000) for (const q of S) cls[q] = 11;
  }
}
for (let pass = 0; pass < 1; pass++) { // 3×3 majority; the water stays
  const s = cls.slice();
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (s[q] < 2) continue; if (s[q] === 11) { let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (s[q + b * W + a] === 11) n++; if (n < 5) cls[q] = 3; continue; } const v = new Uint8Array(8); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v[s[q + b * W + a]]++; let best = s[q]; for (let k = 2; k < 8; k++) if (v[k] > v[best] + (k === best ? 0 : 1)) best = k; cls[q] = best; }
}
for (const [la, lo, rad] of TOWNS) {
  const ci = ((lo - west) / (east - west)) * W, cj = ((north - la) / (north - south)) * H, rc = rad / CELL; if (ci < 0 || cj < 0 || ci >= W || cj >= H) continue;
  let n = 0; for (let j = Math.max(1, Math.floor(cj - rc)); j <= Math.min(H - 2, cj + rc); j++) for (let i = Math.max(1, Math.floor(ci - rc)); i <= Math.min(W - 2, ci + rc); i++) {
    const q = j * W + i, d = Math.hypot(i + 0.5 - ci, j + 0.5 - cj) / rc; if (d > 1 || cls[q] < 2) continue;
    let ro = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) ro += roof[q + b * W + a];
    if (ro >= 45 * (0.08 + 0.3 * d * d) || d < 0.25) { cls[q] = d < 0.35 ? 5 : 6; n++; }
  }
  if (args.includes('-v')) console.log('  town', la, lo, n, 'cells');
}
if (R.shore) { // beaches: bright cells along the sea are sand, not town
  const s = cls.slice(); let n = 0;
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (s[q] < 2 || lum[q] < 74 || ![q - 1, q + 1, q - W, q + W].some((p) => s[p] === 0)) continue; cls[q] = 4; n++; }
  console.log('beaches', n, 'cells');
}
// the main roads
const RF = 'data/regions-roads.json', all = fs.existsSync(RF) ? JSON.parse(fs.readFileSync(RF, 'utf8')) : { source: '© OpenStreetMap contributors, ODbL', roads: [] };
if (opt('roads')) {
  all.roads = JSON.parse(fs.readFileSync(opt('roads'), 'utf8')).elements.filter((e) => e.type === 'way' && /^(trunk|primary)$/.test(e.tags.highway)).map((e) => e.geometry.filter((_, k, a) => k % 4 === 0 || k === a.length - 1).map((p) => [+p.lat.toFixed(4), +p.lon.toFixed(4)]));
  fs.writeFileSync(RF, JSON.stringify(all));
}
let nr = 0;
for (const r of all[R.roads || 'roads']) for (let k = 0; k + 1 < r.length; k++) {
  const p = r[k], q = r[k + 1], n = Math.ceil(Math.hypot((q[0] - p[0]) * 110574, (q[1] - p[1]) * 111320) / 40) + 1;
  for (let t = 0; t <= n; t++) { const i = Math.floor(((p[1] + ((q[1] - p[1]) * t) / n - west) / (east - west)) * W), j = Math.floor(((north - p[0] - ((q[0] - p[0]) * t) / n) / (north - south)) * H); if (i >= 0 && j >= 0 && i < W && j < H && cls[j * W + i] >= 2 && cls[j * W + i] < 5) { cls[j * W + i] = 10; nr++; } }
}
// the rivers (tools/corridor.mjs): the wide ones as outlines, the Citarum as a line
if (R.rivers) {
  const rivers = all[R.rivers], m = new Uint8Array(W * H); fill(rivers.areas, m, 1);
  for (const r of rivers.lines) for (let k = 0; k + 1 < r.length; k++) for (let t = 0, n = Math.ceil(Math.hypot(r[k + 1][0] - r[k][0], r[k + 1][1] - r[k][1]) * 5500) + 1; t <= n; t++) { const i = Math.floor(((r[k][1] + ((r[k + 1][1] - r[k][1]) * t) / n - west) / (east - west)) * W), j = Math.floor(((north - r[k][0] - ((r[k + 1][0] - r[k][0]) * t) / n) / (north - south)) * H); if (i >= 0 && j >= 0 && i < W && j < H) m[j * W + i] = 1; }
  for (let q = 0; q < W * H; q++) if (m[q] && cls[q] > 1 && cls[q] !== 10) cls[q] = 11;
}
const tex = new Uint8Array(W * H);
for (let k = 2; k < 8; k++) {
  const l = []; for (let q = 0; q < W * H; q++) if (cls[q] === k) l.push(lum[q]); if (!l.length) continue;
  const mid = Float32Array.from(l).sort()[l.length >> 1]; for (let q = 0; q < W * H; q++) if (cls[q] === k) tex[q] = Math.max(0, Math.min(7, Math.round(3.5 + Math.log2((lum[q] + 6) / (mid + 6)) * 3.5)));
}
const cnt = new Array(12).fill(0); for (const c of cls) cnt[c]++;
const pack = (u) => zlib.deflateRawSync(Buffer.from(u), { level: 9 }).toString('base64');
const out = { icao: `REGION-${name.toUpperCase()}`, iata: `REGION-${name.toUpperCase()}`, credit: 'Sentinel-2 cloudless 2024 by EOX IT Services GmbH (s2maps.eu), contains modified Copernicus Sentinel data 2024, CC BY-NC-SA 4.0; roads and lakes © OpenStreetMap contributors, ODbL', bounds: { north, south, west, east }, w: W, h: H, cellM: CELL, embedM: CELL, enc: 'deflate', data: pack(cls), tex: pack(tex) };
const file = `data/airports/landcover/region-${name}.landcover.json`; fs.writeFileSync(file, JSON.stringify(out));
console.log(file, `${W}×${H}`, (fs.statSync(file).size / 1024).toFixed(0), 'KB; % of land:', ['sea', 'water', 'trees', 'green', 'dry', 'built', 'roofs', , , , 'road', 'ponds'].map((n, k) => `${n} ${((cnt[k] / (W * H - cnt[0])) * 100).toFixed(1)}`).join(', '));
if (opt('look')) {
  const pal = [[20, 50, 80], [30, 80, 110], [31, 69, 28], [107, 148, 61], [148, 133, 87], [150, 150, 145], [140, 76, 56], , , , [230, 220, 120], [60, 80, 75]], bmp = (f, at) => { const row = Math.ceil((W * 3) / 4) * 4, b = Buffer.alloc(54 + row * H); b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(W, 18); b.writeInt32LE(-H, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const c = at(j * W + i), o = 54 + j * row + i * 3; b[o] = c[2]; b[o + 1] = c[1]; b[o + 2] = c[0]; } fs.writeFileSync(f, b); };
  bmp(`${opt('look')}/${name}-sat.bmp`, (q) => [rgb[q * 3], rgb[q * 3 + 1], rgb[q * 3 + 2]]); bmp(`${opt('look')}/${name}-cls.bmp`, (q) => pal[cls[q]].map((c) => Math.min(255, c * 2 ** ((tex[q] - 3.5) / 5))));
}
