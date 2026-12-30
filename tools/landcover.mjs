// v1.12 ground canvas for an airport: real-world satellite imagery → land-cover classes (terrain, green areas,
// built-up, water) on a grid around the ARP. The game paints its ground canvas from these classes and places the
// airport (built from its nodes and edges, or its chart) on top; the terrain colour uses the same classes, so the
// area matches from any distance.
//
//   node tools/landcover.mjs <ICAO> [--size=12000] [--cell=10] [--zoom=15] [--embed=20] [--offline]
//   node tools/landcover.mjs --world [--zoom=10] [--offline]   the west sheet of the map on the grid of data/terrain/world.dem.json (400 m)
//   node tools/landcover.mjs --east [--offline]                v1.14: the east sheet, data/terrain/east.dem.json (800 m, 6×6 sub-samples)
//
// Airport: a v2 graph (data/airports/v2), else a v1 graph (data/airports/v1/<ICAO>), else data/airports.json (ARP =
// its position; airfield = the runway strip). Settings used (keep them when re-running):
//   WIII (CGK) and WIMM (KNO): 12 km box, zoom 15, 10 m cells (the defaults), embedded at 40 m (v1.12 second round: embedM edited from 20)
//   WICC (BDO): node tools/landcover.mjs WICC --size=40000 --zoom=14 --cell=20 --embed=40   (20 km radius, the volcano ring)
//   WIHH (HLP): the same with --dry=3000,60
//   WAHI (YIA) and every other airport: node tools/landcover.mjs <ICAO> --size=40000 --zoom=14 --cell=20 --embed=40   (the same)
//   --world: zoom 10 (≈ 150 m/px), 4×4 sub-samples per 400 m cell; run `node tools/dem.mjs --world` first (grid, open sea)
//
// Imagery: "Sentinel-2 cloudless 2024" by EOX IT Services GmbH (https://s2maps.eu), contains modified Copernicus
// Sentinel data 2024, licence CC BY-NC-SA 4.0 (non-commercial; credit kept in the output and the game). Zoom 15
// Web Mercator JPEG tiles (~4.8 m/px) are cached in tools/out/tiles/ (git-ignored) and decoded with macOS `sips`.
//
// Output:
//   data/airports/landcover/<ICAO>.landcover.json   { bounds, w, h, cellM, embedM, classes, rle, credit } (tools/aerodromes.mjs
//   writeLandcoverModule embeds it at embedM in src/gen/landcover.js)
//   preview/v<version>/<iata>-satellite-overlay.png   the imagery with the generated airport drawn over it (alignment check)
//   preview/v<version>/<iata>-ground-canvas.png       the land-cover canvas with the generated airport on top
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadV2Airports } from './aerodromes.mjs';
import { farOf } from '../src/geo.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((s) => s.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };
const ISEAST = args.includes('--east'), WORLD = args.includes('--world') || ISEAST; // --east: the same pass for the east sheet
const ICAO = ISEAST ? 'EAST' : WORLD ? 'WORLD' : args.find((a) => /^[A-Z]{4}$/.test(a)) || 'WIII';
const SIZE = opt('size', 12000), CELL = opt('cell', 10), Z = opt('zoom', WORLD ? 10 : 15), EMBED = opt('embed', 20);
// v2.0: --name=wide writes a second, coarser grid for the same airport (<ICAO>-wide.landcover.json, key <IATA>-wide; the airports
// off the map: --size=240000 --zoom=10 --cell=240 --embed=240). --sand (Dubai): only clearly green ground is vegetation, warm bright
// ground is sand, the greyer and darker rest is town. --strict (Bangkok, Beijing): grey-olive ground is town, not grass
const NAME = (args.find((a) => a.startsWith('--name=')) || '').slice(7), SUFFIX = NAME ? `-${NAME}` : '', SAND = args.includes('--sand'), STRICT = args.includes('--strict');
const LAYER = 's2cloudless-2024_3857';
const CREDIT = 'Sentinel-2 cloudless 2024 by EOX IT Services GmbH (s2maps.eu), contains modified Copernicus Sentinel data 2024, CC BY-NC-SA 4.0';
const CACHE = path.join('tools', 'out', 'tiles', LAYER, String(Z));

export const CLASSES = [ // colours = the game's palette (src/landcover.js LC_SRGB)
  { id: 0, name: 'none', color: '#000000' },
  { id: 1, name: 'water', color: '#1a384d' },
  { id: 2, name: 'trees', color: '#1f451c' },
  { id: 3, name: 'green', color: '#6b943d' },
  { id: 4, name: 'dry', color: '#948557' },
  { id: 5, name: 'built', color: '#807d78' },
  { id: 6, name: 'roofs', color: '#8c4d38' },
  { id: 7, name: 'airfield', color: '#6b9147' },
];

// ---------- tiles ----------
const tileXY = (lat, lon) => { const n = 2 ** Z, s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
async function getTile(x, y) {
  const f = path.join(CACHE, `${x}_${y}.jpg`);
  if (fs.existsSync(f) && fs.statSync(f).size > 0) return f;
  if (args.includes('--offline')) throw new Error(`tile ${x},${y} not cached (offline)`);
  const url = `https://tiles.maps.eox.at/wmts/1.0.0/${LAYER}/default/g/${Z}/${y}/${x}.jpg`;
  for (let attempt = 0; ; attempt++) { // retried with back-off (the server drops connections now and then)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'jetline-dev (game terrain build)' } });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
      break;
    } catch (e) { if (attempt >= 5) throw e; await new Promise((r) => setTimeout(r, 3000 * (attempt + 1))); }
  }
  await new Promise((r) => setTimeout(r, 60)); // be gentle with the server
  return f;
}
// JPEG → RGB via sips (BMP), returns { w, h, px: Uint8Array rgb }
function decode(jpg) {
  const bmp = jpg.replace(/\.jpg$/, '.bmp');
  if (!fs.existsSync(bmp)) execFileSync('sips', ['-s', 'format', 'bmp', jpg, '--out', bmp], { stdio: 'ignore' });
  const b = fs.readFileSync(bmp), off = b.readUInt32LE(10), w = b.readInt32LE(18), hRaw = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const h = Math.abs(hRaw), Bpp = bpp / 8, row = Math.ceil((w * Bpp) / 4) * 4, px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const sy = hRaw > 0 ? h - 1 - y : y;
    for (let x = 0; x < w; x++) { const i = off + sy * row + x * Bpp, o = (y * w + x) * 3; px[o] = b[i + 2]; px[o + 1] = b[i + 1]; px[o + 2] = b[i]; }
  }
  return { w, h, px };
}

// ---------- PNG writer ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const v of buf) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(w, h, rgb) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.subarray(y * w * 3, (y + 1) * w * 3).forEach((v, i) => { raw[y * (w * 3 + 1) + 1 + i] = v; }); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- classification of a true-colour pixel ----------
// treesV: brightness under which vegetation is dense trees (78 at 10–20 m; 56 for the darker, averaged zoom-10
// imagery of the --world pass, about the median brightness of land there)
export function classify(r, g, b, treesV = 78) {
  const v = Math.max(r, g, b), mn = Math.min(r, g, b), sat = v ? (v - mn) / v : 0, exg = 2 * g - r - b;
  if (v < 34) return b > g + 3 && b > r + 6 ? 1 : 2; // very dark: water only when bluish, else shaded forest (mountain slopes)
  if (b > g - 16 && b > r + 12 && v < 190 && sat > 0.12) return 1; // blue to blue-green: ponds, flooded paddies
  if (b > r + 8 && v > 60 && v < 170) return 1; // turbid green sea and estuaries (vegetation keeps blue at or below red)
  if (exg > 14 || (g > r + 6 && g > b + 4)) return v < treesV ? 2 : 3; // vegetation: dense trees (dark) or grass / crops
  // reddish with little green over blue: clay-tiled roofs (dense towns); yellow-brown (green well above blue): soil
  if (r > g + 10 && r > b + 18 && sat > 0.18 && g - b < 0.6 * (r - g) + 12) return v > 70 ? 6 : 4;
  if (sat < 0.17 && v > 55) return 5; // grey: concrete, roads, metal roofs, dense city seen at 10–20 m
  if (r >= g) return 4; // brownish: bare ground, dry fields
  return 3;
}

// the colour rules for the airports off the map (see --sand and --strict)
function classifyFar(r, g, b) {
  const v = Math.max(r, g, b), mn = Math.min(r, g, b), sat = v ? (v - mn) / v : 0, exg = 2 * g - r - b;
  if (SAND) {
    if (b >= r && b >= g - 4 && v < 90) return 1;
    if (g > r + 1 && exg > 6) return v < 70 ? 2 : 3;
    if (v < 40) return b >= r ? 1 : 2;
    return sat > (v > 165 ? 0.3 : v > 120 ? 0.37 : 0.46) ? 4 : 5;
  }
  const c = classify(r, g, b, NAME ? 56 : 78);
  if (c === 3 || c === 4 || (c === 2 && v > 58)) { if (g < r + 5 && exg < 26 && sat < 0.34 && v > (NAME ? 70 : 62)) return r > g + 8 && sat > 0.2 ? 6 : 5; }
  return c;
}

// the airport the canvas is built around: its ARP, the points whose hull (+120 m) becomes airfield grass, and
// what to draw in the previews
function resolveAirport(icao) {
  const v2 = loadV2Airports().find((a) => a.spec.icao === icao);
  if (v2) { const G = v2.graph; return { iata: v2.spec.iata, graph: G, lat0: G.metadata.arp.latitude, lon0: G.metadata.arp.longitude, maskPts: [...G.nodes, ...(G.structures.buildings || []).flatMap((b) => b.points)].map(polarXY), styles: v2.spec.edgeStyles, source: 'v2 graph hull (nodes, buildings) + 120 m' }; }
  const dir = path.join('data', 'airports', 'v1', icao);
  if (fs.existsSync(path.join(dir, 'graph.json'))) {
    const spec = JSON.parse(fs.readFileSync(path.join(dir, 'aerodrome.json'), 'utf8')), G = JSON.parse(fs.readFileSync(path.join(dir, spec.graph || 'graph.json'), 'utf8'));
    const pts = G.nodes.map(polarXY);
    for (const a of (G.structures && G.structures.aprons) || []) pts.push(...a.points.map(polarXY));
    for (const b of (G.structures && G.structures.buildings) || []) pts.push(...b.points.map(polarXY));
    return { iata: spec.iata, graph: G, lat0: G.metadata.arp.latitude, lon0: G.metadata.arp.longitude, maskPts: pts, styles: null, source: 'v1 graph hull (nodes, aprons, buildings) + 120 m' };
  }
  const ap = Object.values(JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports).find((a) => a.icao === icao);
  if (!ap) throw new Error(`${icao}: not in data/airports/v2, data/airports/v1 or data/airports.json`);
  // runway strip from the midpoint, heading and length: ±(L/2 + 150 m) along, ±90 m across (+120 m buffer)
  const t = (ap.runway.heading_true * Math.PI) / 180, ue = Math.sin(t), un = Math.cos(t), L = ap.runway.length_m / 2 + 150;
  const maskPts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sa, sb]) => [ue * L * sa + un * 90 * sb, un * L * sa - ue * 90 * sb]);
  return { iata: ap.iata, graph: null, lat0: ap.lat, lon0: ap.lon, maskPts, rwy: [[-ue * ap.runway.length_m / 2, -un * ap.runway.length_m / 2], [ue * ap.runway.length_m / 2, un * ap.runway.length_m / 2]], styles: null, source: 'runway strip ±90 m + 120 m (data/airports.json)' };
}
// heights of a tools/dem.mjs file (plain base64 Int16 or delta-deflate)
export function readDem(file) {
  const D = JSON.parse(fs.readFileSync(file, 'utf8')), buf = Buffer.from(D.data, 'base64');
  if (D.enc !== 'delta-deflate') return { ...D, heights: new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + D.w * D.h * 2)) };
  const raw = zlib.inflateRawSync(buf), d = new Int16Array(raw.buffer, raw.byteOffset, D.w * D.h), h = new Int16Array(D.w * D.h);
  for (let j = 0; j < D.h; j++) for (let i = 0; i < D.w; i++) { const k = j * D.w + i; h[k] = d[k] + (i ? h[k - 1] : j ? h[k - D.w] : 0); }
  return { ...D, heights: h };
}

// zoom-10 imagery averages a town's roofs, roads and gardens into a bright grey-brown with little excess green
// (Jakarta, Medan, Palembang, Bandung: brightness 90–125): bright, low-green cells count as built-up
function classifyWorld(r, g, b) {
  const c = classify(r, g, b, 56), v = Math.max(r, g, b), exg = 2 * g - r - b;
  if ((c === 3 || c === 4) && v >= 72 && exg < 18) return 5;
  return c;
}

// ---------- the whole playable region (--world): 400 m classes on the world height grid ----------
async function worldMain() {
  const D = readDem(path.join('data', 'terrain', ISEAST ? 'east.dem.json' : 'world.dem.json')), W = D.w, H = D.h, dh = D.heights, b = D.bounds, SUB = ISEAST ? 6 : 4;
  const latAt = (j) => b.north - (j / H) * (b.north - b.south), lonAt = (i) => b.west + (i / W) * (b.east - b.west);
  const wet = new Uint8Array(W * H); // open sea: the cell and its eight neighbours at or below 0 m
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let w = 1; for (let dj = -1; dj <= 1 && w; dj++) for (let di = -1; di <= 1; di++) { const x = Math.min(W - 1, Math.max(0, i + di)), y = Math.min(H - 1, Math.max(0, j + dj)); if (dh[y * W + x] > 0) { w = 0; break; } }
    wet[j * W + i] = w;
  }
  // tiles over land only (a tile whose cells are all open sea is not fetched)
  const [tx0, ty0] = tileXY(b.north, b.west).map(Math.floor), [tx1, ty1] = tileXY(b.south, b.east).map(Math.floor);
  const need = [];
  const n2 = 2 ** Z, tileLat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n2))) * 180) / Math.PI, tileLon = (x) => (x / n2) * 360 - 180;
  for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
    const i0 = Math.max(0, Math.floor(((tileLon(x) - b.west) / (b.east - b.west)) * W)), i1 = Math.min(W - 1, Math.ceil(((tileLon(x + 1) - b.west) / (b.east - b.west)) * W));
    const j0 = Math.max(0, Math.floor(((b.north - tileLat(y)) / (b.north - b.south)) * H)), j1 = Math.min(H - 1, Math.ceil(((b.north - tileLat(y + 1)) / (b.north - b.south)) * H));
    let land = false; for (let j = j0; j <= j1 && !land; j++) for (let i = i0; i <= i1; i++) if (!wet[j * W + i]) { land = true; break; }
    if (land) need.push([x, y]);
  }
  console.log(`world: ${W}×${H} cells of ${D.cellM} m; ${need.length} of ${(tx1 - tx0 + 1) * (ty1 - ty0 + 1)} tiles z${Z} over land`);
  const tiles = new Map(); let bytes = 0, k = 0;
  for (const [x, y] of need) { const f = await getTile(x, y); bytes += fs.statSync(f).size; tiles.set(`${x}_${y}`, decode(f)); if (++k % 100 === 0) console.log(`  ${k}/${need.length} tiles`); }
  console.log(`tiles: ${need.length} (${(bytes / 1048576).toFixed(0)} MB, cached in ${CACHE})`);
  const sample = (lat, lon) => {
    const [fx, fy] = tileXY(lat, lon), px = fx * 256 - 0.5, py = fy * 256 - 0.5, x0 = Math.floor(px), y0 = Math.floor(py), u = px - x0, v = py - y0, out = [0, 0, 0];
    let wsum = 0;
    for (const [dx, dy, wt] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
      const X = x0 + dx, Y = y0 + dy, T = tiles.get(`${Math.floor(X / 256)}_${Math.floor(Y / 256)}`); if (!T) continue;
      const i = ((Y & 255) * 256 + (X & 255)) * 3; out[0] += T.px[i] * wt; out[1] += T.px[i + 1] * wt; out[2] += T.px[i + 2] * wt; wsum += wt;
    }
    return wsum ? out.map((c) => c / wsum) : null;
  };
  const cls = new Uint8Array(W * H), rawRoof = new Uint8Array(W * H), rawBuilt = new Uint8Array(W * H), rgb = new Uint8Array(W * H * 3);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i;
    if (wet[q]) { cls[q] = 1; rgb[q * 3 + 2] = 60; continue; }
    const votes = new Uint8Array(8); let R = 0, G = 0, B = 0, m = 0;
    for (let sy = 0; sy < SUB; sy++) for (let sx = 0; sx < SUB; sx++) {
      const c = sample(latAt(j + (sy + 0.5) / SUB), lonAt(i + (sx + 0.5) / SUB)); if (!c) continue;
      votes[classifyWorld(c[0], c[1], c[2])]++; R += c[0]; G += c[1]; B += c[2]; m++;
    }
    rawRoof[q] = votes[6]; rawBuilt[q] = votes[5];
    let best = 3; for (let c = 1; c < 8; c++) if (votes[c] > votes[best]) best = c;
    cls[q] = m ? best : 1; if (m) { rgb[q * 3] = R / m; rgb[q * 3 + 1] = G / m; rgb[q * 3 + 2] = B / m; }
  }
  for (let pass = 0; pass < 2; pass++) { // 3×3 majority (speckle → patches); open sea stays
    const src = cls.slice();
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
      if (wet[j * W + i]) continue;
      const v = new Uint8Array(8); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) v[src[(j + dj) * W + i + di]]++;
      let best = src[j * W + i]; for (let c = 1; c < 8; c++) if (v[c] > v[best] + (c === best ? 0 : 1)) best = c;
      cls[j * W + i] = best;
    }
  }
  { // towns: a 3×3 neighbourhood (1.2 km) with ≥ 25 % roof / built-up sub-samples
    const R = 1, needT = 0.25 * SUB * SUB * (2 * R + 1) ** 2;
    for (let j = R; j < H - R; j++) for (let i = R; i < W - R; i++) {
      const q = j * W + i; if (cls[q] === 1) continue;
      let ro = 0, bu = 0; for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const p = (j + dj) * W + i + di; ro += rawRoof[p]; bu += rawBuilt[p]; }
      if (ro + bu >= needT && cls[q] !== 5 && cls[q] !== 6) cls[q] = bu > ro ? 5 : 6;
    }
  }
  // v1.14, east sheet: cloud left in the imagery over the high mountains of Papua reads as grey (built-up) or blue
  // (water): above 1,800 m those cells are bare ground and forest
  if (ISEAST) for (let q = 0; q < cls.length; q++) if (dh[q] > 1800) { if (cls[q] === 5 || cls[q] === 6) cls[q] = dh[q] > 3000 ? 4 : 3; else if (cls[q] === 1) cls[q] = 2; }
  const count = new Array(8).fill(0); let landN = 0; for (let q = 0; q < cls.length; q++) if (!wet[q]) { count[cls[q]]++; landN++; }
  const stats = Object.fromEntries(CLASSES.slice(1).map((c) => [c.name, +((count[c.id] / landN) * 100).toFixed(1)]));
  console.log('classes % of land:', stats);
  const out = { icao: ICAO, iata: ICAO, credit: CREDIT, imagery: { layer: LAYER, zoom: Z, tiles: need.length }, method: `true-colour rules, ${SUB}×${SUB} vote per cell, two 3×3 majority passes, towns where a 3×3 neighbourhood had ≥ 25 % roof/built-up sub-samples; open sea from data/terrain/${ISEAST ? 'east' : 'world'}.dem.json`,
    bounds: b, w: W, h: H, cellM: D.cellM, embedM: D.cellM, classes: CLASSES.map(({ id, name, color }) => ({ id, name, color })), stats, enc: 'deflate', data: zlib.deflateRawSync(Buffer.from(cls), { level: 9 }).toString('base64') };
  const outFile = path.join('data', 'airports', 'landcover', ISEAST ? 'east.landcover.json' : 'world.landcover.json');
  fs.writeFileSync(outFile, JSON.stringify(out));
  console.log(`${outFile}: ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB`);
  // previews at a quarter of the resolution (1.6 km/px)
  const S = 4, PW = Math.floor(W / S), PH = Math.floor(H / S), hexRgb = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }, pal = CLASSES.map((c) => hexRgb(c.color));
  const im1 = new Uint8Array(PW * PH * 3), im2 = new Uint8Array(PW * PH * 3);
  for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) { const q = j * S * W + i * S, o = (j * PW + i) * 3; for (let c = 0; c < 3; c++) { im1[o + c] = rgb[q * 3 + c]; im2[o + c] = pal[cls[q]][c]; } }
  const ver = /VERSION = '([\d.]+)'/.exec(fs.readFileSync('src/version.js', 'utf8'))[1], dir = path.join('preview', `v${ver}`);
  fs.writeFileSync(path.join(dir, `${ISEAST ? 'east' : 'world'}-satellite.png`), png(PW, PH, im1)); fs.writeFileSync(path.join(dir, `${ISEAST ? 'east' : 'world'}-ground-canvas.png`), png(PW, PH, im2));
  console.log(`previews: ${dir}/${ISEAST ? 'east' : 'world'}-satellite.png, -ground-canvas.png`);
}

const polarXY = (p) => { const t = (p.bearingDeg * Math.PI) / 180; return [p.distanceM * Math.sin(t), p.distanceM * Math.cos(t)]; };

async function main() {
  const A = resolveAirport(ICAO);
  const G = A.graph, lat0 = A.lat0, lon0 = A.lon0;
  const mLat = farOf(lat0, lon0) ? 111320 : 110574, mLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const W = Math.round(SIZE / CELL), H = W;
  const north = lat0 + SIZE / 2 / mLat, south = lat0 - SIZE / 2 / mLat, west = lon0 - SIZE / 2 / mLon, east = lon0 + SIZE / 2 / mLon;
  // tiles covering the box
  const [tx0, ty0] = tileXY(north, west).map(Math.floor), [tx1, ty1] = tileXY(south, east).map(Math.floor);
  const n = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
  console.log(`${ICAO}: ${SIZE / 1000} km box, ${W}×${H} cells of ${CELL} m; ${n} tiles z${Z} x ${tx0}–${tx1}, y ${ty0}–${ty1}`);
  const tiles = new Map(); let bytes = 0;
  for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) { const f = await getTile(x, y); bytes += fs.statSync(f).size; tiles.set(`${x}_${y}`, decode(f)); }
  console.log(`tiles: ${n} (${(bytes / 1024).toFixed(0)} KB, cached in ${CACHE})`);
  const sample = (lat, lon) => { // bilinear in the mosaic
    const [fx, fy] = tileXY(lat, lon), px = fx * 256 - 0.5, py = fy * 256 - 0.5, x0 = Math.floor(px), y0 = Math.floor(py), u = px - x0, v = py - y0, out = [0, 0, 0];
    for (const [dx, dy, wt] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
      const X = x0 + dx, Y = y0 + dy, T = tiles.get(`${Math.floor(X / 256)}_${Math.floor(Y / 256)}`); if (!T) continue;
      const i = ((Y & 255) * 256 + (X & 255)) * 3; out[0] += T.px[i] * wt; out[1] += T.px[i + 1] * wt; out[2] += T.px[i + 2] * wt;
    }
    return out;
  };
  // imagery resampled onto the grid (north up), then classified (majority of 2×2 sub-samples per cell)
  const rgb = new Uint8Array(W * H * 3), cls = new Uint8Array(W * H), rawRoof = new Uint8Array(W * H), rawBuilt = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const votes = new Uint8Array(8); let R = 0, Gc = 0, B = 0;
    for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const lat = north - ((j + sy) * CELL) / mLat, lon = west + ((i + sx) * CELL) / mLon, [r, g, b] = sample(lat, lon);
      votes[SAND || STRICT ? classifyFar(r, g, b) : NAME ? classifyWorld(r, g, b) : classify(r, g, b)]++; R += r / 4; Gc += g / 4; B += b / 4;
    }
    rawRoof[j * W + i] = votes[6]; rawBuilt[j * W + i] = votes[5]; // town evidence before any filtering
    let best = 3; for (let k = 1; k < 8; k++) if (votes[k] > votes[best]) best = k;
    cls[j * W + i] = best; const o = (j * W + i) * 3; rgb[o] = R; rgb[o + 1] = Gc; rgb[o + 2] = B;
  }
  // two passes of a 3×3 majority filter (speckle → patches)
  for (let pass = 0; pass < 2; pass++) {
    const src = cls.slice();
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
      const v = new Uint8Array(8); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) v[src[(j + dj) * W + i + di]]++;
      let best = src[j * W + i]; for (let k = 1; k < 8; k++) if (v[k] > v[best] + (k === best ? 0 : 1)) best = k;
      cls[j * W + i] = best;
    }
  }
  // towns: at 10–20 m a dense kampung is a mix of tiled roofs, garden trees and shade, so a cell whose 5×5
  // neighbourhood had at least 25 % roof / built-up sub-samples (counted before the majority passes) becomes town
  // too (roofs, or built-up where that dominates); water stays water
  {
    const R = 2, need = 0.25 * 4 * (2 * R + 1) ** 2;
    for (let j = R; j < H - R; j++) for (let i = R; i < W - R; i++) {
      if (cls[j * W + i] === 1) continue;
      let ro = 0, bu = 0; for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const q = (j + dj) * W + i + di; ro += rawRoof[q]; bu += rawBuilt[q]; }
      if (ro + bu >= need && cls[j * W + i] !== 5 && cls[j * W + i] !== 6) cls[j * W + i] = bu > ro ? 5 : 6;
    }
  }
  // v1.12: open sea from measured heights (tools/dem.mjs, data/terrain/<ICAO>.dem.json, when there is one): the source
  // stores the sea surface as 0 m, so a cell is water, whatever its colour, where its height cell and all eight
  // neighbours (90 m cells) are at or below 0 m; the shoreline keeps its imagery classes (dark sea read as forest at YIA)
  // (an airport's own grid, else the whole-map grid at 400 m)
  let demFile = path.join('data', 'terrain', `${ICAO}${SUFFIX}.dem.json`);
  if (!fs.existsSync(demFile)) demFile = path.join('data', 'terrain', 'world.dem.json');
  if (fs.existsSync(demFile)) {
    const D = readDem(demFile), dh = D.heights;
    let sea = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const lat = north - ((j + 0.5) * CELL) / mLat, lon = west + ((i + 0.5) * CELL) / mLon;
      const di = Math.floor(((lon - D.bounds.west) / (D.bounds.east - D.bounds.west)) * D.w), dj = Math.floor(((D.bounds.north - lat) / (D.bounds.north - D.bounds.south)) * D.h);
      if (di < 0 || dj < 0 || di >= D.w || dj >= D.h) continue;
      let wet = true;
      for (let b = -1; b <= 1 && wet; b++) for (let a = -1; a <= 1; a++) { const x = Math.min(D.w - 1, Math.max(0, di + a)), y = Math.min(D.h - 1, Math.max(0, dj + b)); if (dh[y * D.w + x] > 0) { wet = false; break; } }
      if (wet && cls[j * W + i] !== 1) { cls[j * W + i] = 1; sea++; }
      if (SAND && dh[dj * D.w + di] > 220 && cls[j * W + i] === 5) cls[j * W + i] = 4; // the bare grey mountains behind Dubai are no town
    }
    console.log(`sea from ${demFile}: ${sea} cells set to water`);
  }
  // v2.0: --dry=RADIUS,CELLS: near the airport, water patches of fewer than CELLS cells become built-up ground (blue roofs
  // and shadows between buildings read as ponds at Halim)
  const dry = (args.find((q) => q.startsWith('--dry=')) || '').slice(6).split(',').map(Number);
  if (dry.length === 2) {
    const seen = new Uint8Array(W * H), rc = dry[0] / CELL; let n = 0;
    for (let k0 = 0; k0 < W * H; k0++) {
      if (cls[k0] !== 1 || seen[k0]) continue;
      const comp = [k0]; seen[k0] = 1;
      for (let q = 0; q < comp.length; q++) { const i = comp[q] % W, j = (comp[q] - i) / W; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= W || y >= H) continue; const k = y * W + x; if (cls[k] === 1 && !seen[k]) { seen[k] = 1; comp.push(k); } } }
      if (comp.length >= dry[1] || Math.hypot((k0 % W) - W / 2, Math.floor(k0 / W) - H / 2) > rc) continue;
      for (const k of comp) cls[k] = 5; n += comp.length;
    }
    console.log(`dry: ${n} cells of small water patches set to built-up`);
  }
  // the airfield: inside the hull of the graph (+120 m) the real pavement and buildings become mown grass, so only
  // the generated airport shows on top
  const XY = (p) => { const t = (p.bearingDeg * Math.PI) / 180; return [p.distanceM * Math.sin(t), p.distanceM * Math.cos(t)]; };
  const pts = A.maskPts;
  const hull = (() => { const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (const p of P.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } return lo.slice(0, -1).concat(up.slice(0, -1)); })();
  const distOut = (x, y) => { // signed distance outside the convex hull (≤ 0 inside)
    let inside = true, d = Infinity;
    for (let k = 0; k < hull.length; k++) {
      const [ax, ay] = hull[k], [bx, by] = hull[(k + 1) % hull.length], ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey;
      if (ex * (y - ay) - ey * (x - ax) < 0) inside = false;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / L2)); d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
    }
    return inside ? -d : d;
  };
  // grid cell → metres from the ARP in the game's metric (the graph's frame)
  const gm = (i, j) => { const lat = north - ((j + 0.5) * CELL) / mLat, lon = west + ((i + 0.5) * CELL) / mLon; return [(lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 111320]; };
  let air = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const [x, y] = gm(i, j); if (!NAME && distOut(x, y) < 120) { cls[j * W + i] = 7; air++; } }
  // statistics
  const count = new Array(8).fill(0); for (const c of cls) count[c]++;
  const stats = Object.fromEntries(CLASSES.slice(1).map((c) => [c.name, +((count[c.id] / cls.length) * 100).toFixed(1)]));
  console.log('classes %:', stats);
  // run-length encoding: "<class><length base36>" joined by '.'
  const runs = []; for (let k = 0; k < cls.length;) { let e = k + 1; while (e < cls.length && cls[e] === cls[k]) e++; runs.push(cls[k] + (e - k).toString(36)); k = e; }
  const rle = runs.join('.');
  const out = { icao: ICAO, iata: A.iata + SUFFIX, credit: CREDIT, imagery: { layer: LAYER, zoom: Z, tiles: n }, airfield: A.source, method: 'true-colour rules (water incl. turbid sea, vegetation by excess green and brightness, reddish roofs, grey built-up, bare ground), 2×2 vote per cell, two 3×3 majority passes, towns where a 5×5 neighbourhood had ≥ 25 % roof/built-up sub-samples; inside the airport graph hull +120 m: airfield grass',
    bounds: { north: +north.toFixed(7), south: +south.toFixed(7), west: +west.toFixed(7), east: +east.toFixed(7) }, w: W, h: H, cellM: CELL, embedM: EMBED,
    classes: CLASSES.map(({ id, name, color }) => ({ id, name, color })), stats, rle };
  fs.mkdirSync(path.join('data', 'airports', 'landcover'), { recursive: true });
  const outFile = path.join('data', 'airports', 'landcover', `${ICAO}${SUFFIX}.landcover.json`);
  fs.writeFileSync(outFile, JSON.stringify(out));
  console.log(`${outFile}: ${runs.length} runs, ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB`);

  // ---------- previews: the generated airport drawn over the imagery and over the canvas ----------
  const S = 2, PW = W / S, PH = H / S; // half resolution (20 m/px)
  const toPx = ([x, y]) => { const lon = lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180)), lat = lat0 + y / 111320; return [((lon - west) * mLon) / CELL / S, ((north - lat) * mLat) / CELL / S]; };
  const styles = A.styles || {};
  const hexRgb = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const pal = CLASSES.map((c) => hexRgb(c.color));
  const base = (fromImagery) => { const im = new Uint8Array(PW * PH * 3); for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) { const k = (j * S) * W + i * S, o = (j * PW + i) * 3; if (fromImagery) { im[o] = rgb[k * 3]; im[o + 1] = rgb[k * 3 + 1]; im[o + 2] = rgb[k * 3 + 2]; } else { const c = pal[cls[k]], n = ((i * 7 + j * 13) % 5) - 2; im[o] = c[0] + n * 2; im[o + 1] = c[1] + n * 2; im[o + 2] = c[2] + n * 2; } } return im; };
  const line = (im, a, b, wPx, col) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(L * 2) + 1; for (let s = 0; s <= steps; s++) { const t = s / steps, cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t; for (let dy = -wPx; dy <= wPx; dy++) for (let dx = -wPx; dx <= wPx; dx++) { if (dx * dx + dy * dy > wPx * wPx + 0.5) continue; const X = Math.round(cx + dx), Y = Math.round(cy + dy); if (X < 0 || Y < 0 || X >= PW || Y >= PH) continue; const o = (Y * PW + X) * 3; im[o] = col[0]; im[o + 1] = col[1]; im[o + 2] = col[2]; } } };
  const fillPoly = (im, P, col) => { const ys = P.map((p) => p[1]); for (let Y = Math.max(0, Math.floor(Math.min(...ys))); Y <= Math.min(PH - 1, Math.ceil(Math.max(...ys))); Y++) { const xs = []; for (let k = 0; k < P.length; k++) { const [x1, y1] = P[k], [x2, y2] = P[(k + 1) % P.length]; if ((y1 <= Y && y2 > Y) || (y2 <= Y && y1 > Y)) xs.push(x1 + ((Y - y1) * (x2 - x1)) / (y2 - y1)); } xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let X = Math.max(0, Math.ceil(xs[k])); X <= Math.min(PW - 1, Math.floor(xs[k + 1])); X++) { const o = (Y * PW + X) * 3; im[o] = col[0]; im[o + 1] = col[1]; im[o + 2] = col[2]; } } };
  const N = new Map((G ? G.nodes : []).map((nd) => [nd.id, toPx(XY(nd))]));
  const drawAirport = (im) => {
    if (!G) { line(im, toPx(A.rwy[0]), toPx(A.rwy[1]), 2, [43, 45, 48]); line(im, toPx(A.rwy[0]), toPx(A.rwy[1]), 0, [240, 240, 236]); return; }
    for (const ap of G.structures.aprons || []) fillPoly(im, ap.points.map((p) => toPx(XY(p))), [128, 131, 135]);
    for (const e of G.edges) { const st = styles[e.style] || {}; if (e.type === 'runway') continue; line(im, N.get(e.from), N.get(e.to), 1, hexRgb(st.mapColor || '#5f6368')); }
    for (const e of G.edges) if (e.type === 'runway') line(im, N.get(e.from), N.get(e.to), 2, hexRgb((styles.rwy_rwy || {}).mapColor || '#2b2d30'));
    for (const e of G.edges) if (e.type === 'runway') line(im, N.get(e.from), N.get(e.to), 0, [240, 240, 236]);
    for (const b of G.structures.buildings || []) fillPoly(im, b.points.map((p) => toPx(XY(p))), b.style === 'warehouse' ? [190, 196, 202] : /3$/.test(b.name) ? [235, 238, 240] : [96, 62, 44]);
    for (const nd of G.nodes) if (nd.type === 'gate') line(im, N.get(nd.id), N.get(nd.id), 1, [255, 210, 31]);
    for (const r of G.structures.roads || []) for (let k = 0; k + 1 < r.points.length; k++) line(im, toPx(XY(r.points[k])), toPx(XY(r.points[k + 1])), 1, [255, 120, 0]); // v1.14: roads (WIMM highway)
  };
  const ver = /VERSION = '([\d.]+)'/.exec(fs.readFileSync('src/version.js', 'utf8'))[1]; // the current version's preview folder
  const dir = path.join('preview', `v${ver}`); fs.mkdirSync(dir, { recursive: true });
  const iata = (A.iata || ICAO).toLowerCase() + SUFFIX;
  const im1 = base(true); drawAirport(im1); fs.writeFileSync(path.join(dir, `${iata}-satellite-overlay.png`), png(PW, PH, im1));
  const im2 = base(false); drawAirport(im2); fs.writeFileSync(path.join(dir, `${iata}-ground-canvas.png`), png(PW, PH, im2));
  console.log(`previews: ${dir}/${iata}-satellite-overlay.png, ${dir}/${iata}-ground-canvas.png`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) (WORLD ? worldMain() : main()).catch((e) => { console.error(e.stack || e.message); process.exit(1); });
