// v1.19: finer ground for the volcanoes with a steam column (src/steam.js VOLCANOES), one row of that list at a time:
//   data/terrain/<world|east>-<name>.dem.json             measured heights at 60 m, 18 km across (tools/dem.mjs, zoom 12 ≈ 38 m/px)
//   data/airports/landcover/volcano-<name>.landcover.json satellite ground at 40 m, 20 km across (14-16 km where an airport is near; zoom 13 ≈ 19 m/px)
//
//   node tools/volcanoes.mjs [Name ...] [--ground-only] [--offline] [--look=DIR]    (--look: the imagery and the classes as pictures)
//
// After adding a volcano to VOLCANOES run it with that name, then `node build.mjs`. The rules of tools/landcover.mjs name the
// classes, with two of the volcanoes' own: 8 rock (bare lava, ash and scree, which the rules take for concrete and
// roofs) and 9 crater lake, each in the volcano's own colour (the mean of its cells), and a light / dark step for every cell
// (tex, 0-7) so the gullies, lava streams and ash fans of the picture stay. The sea is left empty (0): the coastline of the
// game draws the shore. Krakatau's shore is the OpenStreetMap one (data/coast-detail.json), newer than the heights.
// Imagery and licence: see tools/landcover.mjs. The tiles are cached in tools/out/tiles/ (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { VOLCANOES } from '../src/steam.js';
import { unproject, decodeRing, WEST, M_PER_DEG_LAT, M_PER_DEG_LON } from '../src/geo.js';
import { classify, CLASSES, readDem } from './landcover.mjs';

const args = process.argv.slice(2), names = args.filter((a) => !a.startsWith('--')), LOOK = (args.find((a) => a.startsWith('--look=')) || '').slice(7);
const DEM_M = 18000, CELL = 40, Z = 13, LAYER = 's2cloudless-2024_3857', CACHE = path.join('tools', 'out', 'tiles', LAYER, String(Z));
const CREDIT = 'Sentinel-2 cloudless 2024 by EOX IT Services GmbH (s2maps.eu), contains modified Copernicus Sentinel data 2024, CC BY-NC-SA 4.0';
const ROCK = 8, LAKE = 9;
// already measured by the box of an airport or a region, which has the ground of these two as well
const HAVE = { 'Tangkuban Perahu': 'WICC', Agung: 'east-bali', Batur: 'east-bali' };
// islands whose box is not centred on the crater: [north, south, west, east], fade m
const BOX = { Krakatau: [[-6.03, -6.21, 105.32, 105.53], 800] };

const NARROW_M = { Awu: 14000, Karangetang: 16000 }; // Naha and Siau airports keep their own ground (src/landcover.js: a volcano's grid lies on top)

const slug = (n) => n.toLowerCase().replace(/ /g, '-');
const tileXY = (lat, lon) => { const n = 2 ** Z, s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
async function getTile(x, y) {
  const f = path.join(CACHE, `${x}_${y}.jpg`);
  if (fs.existsSync(f) && fs.statSync(f).size > 0) return f;
  if (args.includes('--offline')) throw new Error(`tile ${x},${y} not cached (offline)`);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`https://tiles.maps.eox.at/wmts/1.0.0/${LAYER}/default/g/${Z}/${y}/${x}.jpg`, { headers: { 'User-Agent': 'terrain-build/1.0' } });
      if (!res.ok) throw new Error(`tile ${x},${y}: HTTP ${res.status}`);
      fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
      break;
    } catch (e) { if (attempt >= 5) throw e; await new Promise((r) => setTimeout(r, 3000 * (attempt + 1))); }
  }
  await new Promise((r) => setTimeout(r, 60)); // be gentle with the server
  return f;
}
function decode(jpg) {
  const bmp = jpg.replace(/\.jpg$/, '.bmp');
  if (!fs.existsSync(bmp)) execFileSync('sips', ['-s', 'format', 'bmp', jpg, '--out', bmp], { stdio: 'ignore' });
  const b = fs.readFileSync(bmp), off = b.readUInt32LE(10), w = b.readInt32LE(18), hr = b.readInt32LE(22), Bpp = b.readUInt16LE(28) / 8, h = Math.abs(hr), row = Math.ceil((w * Bpp) / 4) * 4;
  return (x, y) => { const i = off + (hr > 0 ? h - 1 - y : y) * row + x * Bpp; return [b[i + 2], b[i + 1], b[i]]; };
}
function writeBmp(file, w, h, at) { // the pictures of --look
  const row = Math.ceil((w * 3) / 4) * 4, b = Buffer.alloc(54 + row * h);
  b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(-h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = at(i, j), o = 54 + j * row + i * 3; b[o] = c[2]; b[o + 1] = c[1]; b[o + 2] = c[0]; }
  fs.writeFileSync(file, b);
}

// the closed shorelines of data/coast-detail.json that touch a box, ways joined end to end: rings of [lon, lat]
export function shoreRings(b) {
  const D = JSON.parse(fs.readFileSync('data/coast-detail.json', 'utf8')), ways = [], rings = [];
  for (const e of D.lines) { const p = decodeRing(e, D.q); if (p.some(([lo, la]) => lo > b.west && lo < b.east && la > b.south && la < b.north)) ways.push(p); }
  const same = (p, q) => p[0] === q[0] && p[1] === q[1];
  while (ways.length) {
    let p = ways.pop();
    for (let k; !same(p[0], p.at(-1)) && (k = ways.findIndex((q) => same(q[0], p.at(-1)))) >= 0;) p = p.concat(ways.splice(k, 1)[0].slice(1));
    if (same(p[0], p.at(-1))) rings.push(p);
  }
  return rings;
}
const inside = (rings, lo, la) => { let c = false; for (const p of rings) for (let k = 0, m = p.length - 1; k < p.length; m = k++) if (p[k][1] > la !== p[m][1] > la && lo < ((p[m][0] - p[k][0]) * (la - p[k][1])) / (p[m][1] - p[k][1]) + p[k][0]) c = !c; return c; };

async function ground(v, demFile) {
  const SIZE = NARROW_M[v.name] || 20000, W = SIZE / CELL, c = unproject(v.x, v.z), dLa = SIZE / 2 / M_PER_DEG_LAT, dLo = SIZE / 2 / M_PER_DEG_LON;
  const b = { north: c.lat + dLa, south: c.lat - dLa, west: c.lon - dLo, east: c.lon + dLo };
  const [x0, y0] = tileXY(b.north, b.west).map(Math.floor), [x1, y1] = tileXY(b.south, b.east).map(Math.floor), tiles = new Map();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.set(`${x}_${y}`, decode(await getTile(x, y)));
  const px = (lat, lon) => { const [fx, fy] = tileXY(lat, lon), X = Math.floor(fx * 256), Y = Math.floor(fy * 256); return tiles.get(`${X >> 8}_${Y >> 8}`)(X & 255, Y & 255); };
  const D = readDem(demFile), hAt = (lat, lon) => {
    const i = Math.max(0, Math.min(D.w - 1, Math.floor(((lon - D.bounds.west) / (D.bounds.east - D.bounds.west)) * D.w))), j = Math.max(0, Math.min(D.h - 1, Math.floor(((D.bounds.north - lat) / (D.bounds.north - D.bounds.south)) * D.h)));
    return D.heights[j * D.w + i];
  };
  const cls = new Uint8Array(W * W), rgb = new Uint8Array(W * W * 3), roof = new Uint8Array(W * W), H = new Float32Array(W * W), slope = new Float32Array(W * W), sea = new Uint8Array(W * W);
  const lat = (j) => b.north - ((j + 0.5) / W) * (b.north - b.south), lon = (i) => b.west + ((i + 0.5) / W) * (b.east - b.west);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] = hAt(lat(j), lon(i));
  for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; slope[q] = Math.hypot(H[q + 1] - H[q - 1], H[q + W] - H[q - W]) / (2 * CELL); }
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i, votes = new Uint8Array(8); let R = 0, G = 0, B = 0;
    for (const [sx, sy] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) { const p = px(lat(j + sy), lon(i + sx)); votes[classify(...p)]++; R += p[0] / 4; G += p[1] / 4; B += p[2] / 4; }
    let best = 3; for (let k = 1; k < 8; k++) if (votes[k] > votes[best]) best = k;
    rgb[q * 3] = R; rgb[q * 3 + 1] = G; rgb[q * 3 + 2] = B; roof[q] = votes[5] + votes[6];
    // the open sea: the height cell and its neighbours are at 0 m, and the picture shows water or something as dark
    let flat = H[q] <= 0; for (const o of [-1, 1, -W, W, -W - 1, W + 1]) if (H[q + o] > 0) flat = false;
    if (flat && (best === 1 || Math.max(R, G, B) < 70)) sea[q] = 1;
    const far = Math.hypot((i + 0.5) * CELL - SIZE / 2, (j + 0.5) * CELL - SIZE / 2), vol = far < 4500 || slope[q] > 0.3 || H[q] > 2000; // the volcano itself
    if (best === 1 && !sea[q] && H[q] > 5) { // blue on a mountain: a crater lake where it is flat and bright, else a slope in the shade
      if (far < 4500 && slope[q] < 0.25 && G > R + 18 && G > 70) best = LAKE; else if (slope[q] > 0.02) best = 2;
    }
    const top = Math.max(R, G, B), exg = 2 * G - R - B;
    if (far < 4500 && slope[q] < 0.4 && G > R + 35 && B > R + 35 && top > 105) best = LAKE; // Ijen: bright turquoise
    else if (far < 4500 && top > 120 && top - Math.min(R, G, B) < 0.35 * top) best = ROCK; // pale sulphur ground, steam
    if (H[q] > 5 && top < 45 && [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1].every((o) => H[q + o] === H[q])) best = 1; // a lake: dead level in the heights and dark
    if (vol && (best === 5 || best === 6)) best = ROCK;
    if (far < 2500 && best === 4) best = ROCK;
    if ((far < 4500 && R >= G + 2 && exg < 6) || (far < 1200 && top < 45 && exg < 8)) best = ROCK; // dark ash and lava, a crater floor in the shade
    cls[q] = best;
  }
  for (let pass = 0; pass < 2; pass++) { // 3×3 majority (speckle → patches)
    const src = cls.slice();
    for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) {
      const v9 = new Uint8Array(10); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) v9[src[(j + dj) * W + i + di]]++;
      let best = src[j * W + i]; for (let k = 1; k < 10; k++) if (v9[k] > v9[best] + (k === best ? 0 : 1)) best = k;
      cls[j * W + i] = best;
    }
  }
  { // lava streams and lahars run on from the rock through what the rules call concrete, roofs or dry ground
    const stack = []; for (let q = 0; q < W * W; q++) if (cls[q] === ROCK) stack.push(q);
    while (stack.length) {
      const q = stack.pop(), i = q % W, j = (q - i) / W;
      for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) { const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= W || y >= W) continue; const p = y * W + x; if (cls[p] >= 4 && cls[p] <= 6) { cls[p] = ROCK; stack.push(p); } }
    }
  }
  const T = 25; // villages off the volcano: a 5×5 neighbourhood with ≥ 25 % roofs (as tools/landcover.mjs)
  for (let j = 2; j < W - 2; j++) for (let i = 2; i < W - 2; i++) {
    const q = j * W + i, far = Math.hypot(i * CELL - SIZE / 2, j * CELL - SIZE / 2);
    if (far < 4500 || H[q] > 2000 || slope[q] > 0.3 || cls[q] === 1 || cls[q] >= 5) continue;
    let n = 0; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) n += roof[(j + dj) * W + i + di];
    if (n >= T) cls[q] = 6;
  }
  if (v.name === 'Krakatau') {
    const rings = shoreRings(b);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const q = j * W + i; if (!inside(rings, lon(i), lat(j))) cls[q] = 0; else if (Math.hypot(i - W / 2, j - W / 2) * CELL < 2000) cls[q] = ROCK; /* Anak Krakatau: ash all over since 2018 */ else if (cls[q] <= 1) cls[q] = 2; }
  } else for (let q = 0; q < W * W; q++) if (sea[q] || H[q] <= 0) cls[q] = 0;
  // the light and dark of the picture inside each class, 0-7 round its median (3.5), and the colours of rock and lake
  const tex = new Uint8Array(W * W), lum = new Float32Array(W * W), own = {};
  for (let q = 0; q < W * W; q++) lum[q] = 0.3 * rgb[q * 3] + 0.59 * rgb[q * 3 + 1] + 0.11 * rgb[q * 3 + 2];
  for (let k = 1; k < 10; k++) {
    const l = []; let R = 0, G = 0, B = 0;
    for (let q = 0; q < W * W; q++) if (cls[q] === k) { l.push(lum[q]); R += rgb[q * 3]; G += rgb[q * 3 + 1]; B += rgb[q * 3 + 2]; }
    if (!l.length) continue;
    const mid = Float32Array.from(l).sort()[l.length >> 1];
    for (let q = 0; q < W * W; q++) if (cls[q] === k) tex[q] = Math.max(0, Math.min(7, Math.round(3.5 + Math.log2((lum[q] + 6) / (mid + 6)) * 3.5)));
    if (k >= ROCK) own[k] = [R, G, B].map((c) => +(c / l.length / 255).toFixed(3));
  }
  const names9 = [...CLASSES.slice(0, 8).map((k) => k.name), 'rock', 'crater lake'], cnt = names9.map((_, k) => cls.reduce((s, c2) => s + (c2 === k), 0));
  const file = path.join('data', 'airports', 'landcover', `volcano-${slug(v.name)}.landcover.json`);
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, +n.toFixed(7)]));
  fs.writeFileSync(file, JSON.stringify({ iata: `VOLCANO-${slug(v.name)}`, volcano: v.name, credit: CREDIT, bounds: round(b), w: W, h: W, cellM: CELL, embedM: CELL, classes: names9, own, enc: 'deflate', tex: zlib.deflateRawSync(Buffer.from(tex), { level: 9 }).toString('base64'), data: zlib.deflateRawSync(Buffer.from(cls), { level: 9 }).toString('base64') }));
  if (LOOK) {
    fs.mkdirSync(LOOK, { recursive: true });
    const pal = [[60, 100, 130], ...CLASSES.slice(1).map((k) => [1, 3, 5].map((o) => parseInt(k.color.slice(o, o + 2), 16))), [84, 76, 72], [96, 190, 182]];
    writeBmp(path.join(LOOK, `${slug(v.name)}.bmp`), W * 2, W, (i, j) => (i < W ? [...rgb.subarray((j * W + i) * 3, (j * W + i) * 3 + 3)] : (own[cls[j * W + i - W]] || pal[cls[j * W + i - W]].map((c) => c / 255)).map((c) => Math.min(255, c * 255 * 2 ** ((tex[j * W + i - W] - 3.5) / 5)))));
  }
  console.log(`${v.name}: ground ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${names9.map((n, k) => `${n} ${((cnt[k] / cls.length) * 100).toFixed(1)}`).join(' · ')}`);
}

for (const v of VOLCANOES) {
  if (names.length && !names.includes(v.name)) continue;
  const c = unproject(v.x, v.z), DEM = Math.min(DEM_M, NARROW_M[v.name] || DEM_M), sheet = v.x > WEST.x1 ? 'east' : 'world', demFile = path.join('data', 'terrain', `${HAVE[v.name] || `${sheet}-${slug(v.name)}`}.dem.json`);
  const [box, fade] = BOX[v.name] || [[c.lat + DEM / 2 / M_PER_DEG_LAT, c.lat - DEM / 2 / M_PER_DEG_LAT, c.lon - DEM / 2 / M_PER_DEG_LON, c.lon + DEM / 2 / M_PER_DEG_LON], 2000];
  if (!args.includes('--ground-only') && !HAVE[v.name]) process.stdout.write(execFileSync('node', ['tools/dem.mjs', `--${sheet}`, `--name=${slug(v.name)}`, `--bounds=${box.map((n) => n.toFixed(6))}`, '--cell=60', '--zoom=12', '--sub=1', `--fade=${fade}`, ...(args.includes('--offline') ? ['--offline'] : [])]).toString());
  await ground(v, demFile);
}
