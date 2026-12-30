// v1.12 real terrain heights: a measured elevation grid replaces the game's generated relief.
//
//   node tools/dem.mjs --world [--cell=400] [--zoom=9] [--offline]          the west sheet of the map (src/geo.js WEST)
//   node tools/dem.mjs --east [--cell=800] [--offline]                      v1.14: the east sheet (src/geo.js EAST), the mean of --sub=3 × 3 samples a cell
//   node tools/dem.mjs --east --name=ujungpandang --bounds=N,S,W,E --cell=200 [--zoom=10]   a finer box inside the east sheet
//   node tools/dem.mjs --world --name=krakatau --bounds=N,S,W,E --cell=60 --zoom=12 --fade=800   v1.19: a finer box inside the west sheet
//   node tools/dem.mjs <ICAO> [--size=40000] [--cell=90] [--zoom=12] [--extend=N,E,S,W] [--offline]   a box around an airport
//
// Settings used: --world (400 m cells, zoom 9 ≈ 300 m/px). The airport boxes (BDO, YIA at 90 m) were replaced by the
// world grid (asked for: 400 m heights everywhere).
// Airport box: its satellite land-cover box (data/airports/landcover/<ICAO>.landcover.json) when there is one, else
// --size metres centred on the airport; --extend grows it by N,E,S,W kilometres.
//
// Source: "Terrain Tiles" on the AWS Registry of Open Data (https://registry.opendata.aws/terrain-tiles/),
// Terrarium encoding (height = R·256 + G + B/256 − 32768 m), compiled from SRTM, GMTED2010, ETOPO1 and others.
// Tiles are cached in tools/out/tiles/terrarium/<z>/ (git-ignored) and decoded with macOS `sips`.
// The sea (and anything at or below 0 m) is stored as 0: the game draws its own sea floor and coastline.
//
// Output: data/terrain/<ICAO|world>.dem.json  { icao, iata, bounds, w, h, cellM, fadeM, credit, enc: 'delta-deflate',
// data } — data = base64 of raw-deflated Int16 metres, row-major from the north-west corner, each value stored as the
// difference to the one before it (the first of a row: to the first of the row above). The grid is linear in lat/lon
// with square cells in the game's projection (src/geo.js). Embedded by tools/aerodromes.mjs writeDemModule.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { repair } from './dem-repair.mjs';
import { WEST, EAST, farOf, M_PER_DEG_LON as LON_M, M_PER_DEG_LAT as LAT_M } from '../src/geo.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((s) => s.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };
const WORLD = args.includes('--world'), ISEAST = args.includes('--east');
const ICAO = WORLD ? 'WORLD' : ISEAST ? 'EAST' : args.find((a) => /^[A-Z]{4}$/.test(a)) || 'WICC';
const SIZE = opt('size', 40000), CELL = opt('cell', WORLD ? 400 : ISEAST ? 800 : 90), Z = opt('zoom', WORLD || ISEAST ? 9 : 12), SUB = opt('sub', ISEAST ? 3 : 1), FADE = opt('fade', 3000);
const CACHE = path.join('tools', 'out', 'tiles', 'terrarium', String(Z));
const CREDIT = 'Terrain Tiles (AWS Registry of Open Data, Mapzen Terrarium): SRTM (NASA), GMTED2010 (USGS), ETOPO1 (NOAA) and others';

let bounds, AP = null, M_PER_DEG_LON = LON_M, M_PER_DEG_LAT = LAT_M;
if (WORLD || ISEAST) {
  const S = WORLD ? WEST : EAST; bounds = { north: S.n, south: S.s, west: S.w, east: S.e };
  const bArg = args.find((a) => a.startsWith('--bounds='));
  if (bArg) { const [N, So, Wb, E] = bArg.split('=')[1].split(',').map(Number); bounds = { north: N, south: So, west: Wb, east: E }; }
} else {
  AP = Object.values(JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports).find((a) => a.icao === ICAO);
  if (!AP) throw new Error(`${ICAO} not in data/airports.json`);
  const FAR = farOf(AP.lat, AP.lon); if (FAR) { M_PER_DEG_LON = FAR.mLon; M_PER_DEG_LAT = FAR.mLat; } // an airport off the map has a sheet of its own
  const lcFile = path.join('data', 'airports', 'landcover', `${ICAO}.landcover.json`);
  if (fs.existsSync(lcFile) && !args.some((a) => a.startsWith('--size='))) bounds = JSON.parse(fs.readFileSync(lcFile, 'utf8')).bounds;
  else { const dLat = SIZE / 2 / M_PER_DEG_LAT, dLon = SIZE / 2 / M_PER_DEG_LON; bounds = { north: AP.lat + dLat, south: AP.lat - dLat, west: AP.lon - dLon, east: AP.lon + dLon }; }
  // v1.12 (second round): --bounds=N,S,W,E sets the box outright (WICC: the Bandung basin and its approaches)
  const bArg = args.find((a) => a.startsWith('--bounds='));
  if (bArg) { const [N, S, Wb, E] = bArg.split('=')[1].split(',').map(Number); bounds = { north: N, south: S, west: Wb, east: E }; }
  const ext = (args.find((a) => a.startsWith('--extend=')) || '--extend=0,0,0,0').split('=')[1].split(',').map(Number);
  bounds = { north: bounds.north + (ext[0] * 1000) / M_PER_DEG_LAT, east: bounds.east + (ext[1] * 1000) / M_PER_DEG_LON, south: bounds.south - (ext[2] * 1000) / M_PER_DEG_LAT, west: bounds.west - (ext[3] * 1000) / M_PER_DEG_LON };
}
if (WORLD && args.some((a) => a.startsWith('--bounds=')) && !args.some((a) => a.startsWith('--name='))) throw new Error('--world --bounds needs --name: without it the box would replace the whole west sheet');
const W = Math.round(((bounds.east - bounds.west) * M_PER_DEG_LON) / CELL), H = Math.round(((bounds.north - bounds.south) * M_PER_DEG_LAT) / CELL);
bounds.east = bounds.west + (W * CELL) / M_PER_DEG_LON; bounds.south = bounds.north - (H * CELL) / M_PER_DEG_LAT; // whole cells

// ---------- tiles ----------
const tileXY = (lat, lon) => { const n = 2 ** Z, s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
async function getTile(x, y) {
  const f = path.join(CACHE, `${x}_${y}.png`);
  if (fs.existsSync(f) && fs.statSync(f).size > 0) return f;
  if (args.includes('--offline')) throw new Error(`tile ${x},${y} not cached (offline)`);
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'terrain-build/1.0' } });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
      break;
    } catch (e) { if (attempt >= 3) throw e; await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); }
  }
  await new Promise((r) => setTimeout(r, 60));
  return f;
}
function decode(file) { // PNG → heights via sips (BMP)
  const bmp = file.replace(/\.png$/, '.bmp');
  if (!fs.existsSync(bmp)) execFileSync('sips', ['-s', 'format', 'bmp', file, '--out', bmp], { stdio: 'ignore' });
  const b = fs.readFileSync(bmp), off = b.readUInt32LE(10), w = b.readInt32LE(18), hRaw = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const h = Math.abs(hRaw), Bpp = bpp / 8, row = Math.ceil((w * Bpp) / 4) * 4, el = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = hRaw > 0 ? h - 1 - y : y;
    for (let x = 0; x < w; x++) { const i = off + sy * row + x * Bpp; el[y * w + x] = b[i + 2] * 256 + b[i + 1] + b[i] / 256 - 32768; }
  }
  return el;
}

const [fx0, fy0] = tileXY(bounds.north, bounds.west), [fx1, fy1] = tileXY(bounds.south, bounds.east);
const tiles = new Map();
let n = 0;
const total = (Math.floor(fx1) - Math.floor(fx0) + 1) * (Math.floor(fy1) - Math.floor(fy0) + 1);
for (let y = Math.floor(fy0); y <= Math.floor(fy1); y++) for (let x = Math.floor(fx0); x <= Math.floor(fx1); x++) {
  tiles.set(`${x}_${y}`, decode(await getTile(x, y))); n++;
  if (n % 50 === 0) console.log(`  ${n}/${total} tiles`);
}
const sample = (lat, lon) => { // bilinear
  const [tx, ty] = tileXY(lat, lon);
  const get = (gx, gy) => { const x = Math.floor(gx / 256), y = Math.floor(gy / 256), t = tiles.get(`${x}_${y}`); return t ? t[(gy - y * 256) * 256 + (gx - x * 256)] : 0; };
  const px = tx * 256 - 0.5, py = ty * 256 - 0.5, ix = Math.floor(px), iy = Math.floor(py), u = px - ix, v = py - iy;
  return get(ix, iy) * (1 - u) * (1 - v) + get(ix + 1, iy) * u * (1 - v) + get(ix, iy + 1) * (1 - u) * v + get(ix + 1, iy + 1) * u * v;
};
const data = new Int16Array(W * H);
let hi = -1e9, land = 0;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  let sum = 0;
  for (let b = 0; b < SUB; b++) for (let a = 0; a < SUB; a++) sum += sample(bounds.north - ((j + (b + 0.5) / SUB) / H) * (bounds.north - bounds.south), bounds.west + ((i + (a + 0.5) / SUB) / W) * (bounds.east - bounds.west));
  const h = Math.max(0, Math.round(sum / (SUB * SUB)));
  data[j * W + i] = h; if (h > hi) hi = h; if (h > 0) land++;
}
// v2.0 (Hong Kong): --despike=M drops cells more than M metres off the median of their 5 x 5 neighbours (the source has spikes to 1,594 m there);
// --town=M takes the buildings out of the heights of low ground (below M metres): a 5 x 5 opening; --hill=lat,lon,top,radius puts a small hill back
const med = (H, i, j) => { const v = []; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) v.push(H[Math.max(0, Math.min(H_ - 1, j + b)) * W + Math.max(0, Math.min(W - 1, i + a))]); return v.sort((x, y) => x - y)[12]; }, H_ = H;
const SPIKE = opt('despike', 0), TOWN = opt('town', 0), HILL = (args.find((q) => q.startsWith('--hill=')) || '--hill=').slice(7).split(',').filter(Boolean).map(Number);
for (let pass = 0; SPIKE && pass < 3; pass++) { let k = 0; const o = Int16Array.from(data); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const m = med(o, i, j); if (Math.abs(o[j * W + i] - m) > SPIKE) { data[j * W + i] = m; k++; } } console.log(`  ${k} spikes`); }
if (TOWN) {
  const pick = (src, f) => { const o = new Int16Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let v = src[j * W + i]; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) v = f(v, src[Math.max(0, Math.min(H - 1, j + b)) * W + Math.max(0, Math.min(W - 1, i + a))]); o[j * W + i] = v; } return o; };
  const lo = pick(pick(data, Math.min), Math.max); for (let k = 0; k < W * H; k++) if (data[k] > 0 && data[k] < TOWN) data[k] = Math.max(1, lo[k]);
}
if (HILL.length) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const la = bounds.north - ((j + 0.5) / H) * (bounds.north - bounds.south), lo = bounds.west + ((i + 0.5) / W) * (bounds.east - bounds.west), d = Math.hypot((la - HILL[0]) * M_PER_DEG_LAT, (lo - HILL[1]) * M_PER_DEG_LON) / HILL[3]; if (d < 1) data[j * W + i] = Math.max(data[j * W + i], Math.round(HILL[2] * (1 - d * d) ** 1.2)); }
hi = data.reduce((m, v) => Math.max(m, v), 0);
if (WORLD) console.log(`  ${repair(data, W, H, bounds)} bad cells filled (tools/dem-repair.mjs)`);
const delta = new Int16Array(W * H);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i; delta[k] = data[k] - (i ? data[k - 1] : j ? data[k - W] : 0); }
const packed = zlib.deflateRawSync(Buffer.from(delta.buffer), { level: 9 });
// v1.12 (second round): --name=wide writes a second grid for the same airport (<ICAO>-wide.dem.json, key <IATA>-wide)
const NAME = (args.find((a) => a.startsWith('--name=')) || '').slice(7);
const out = { icao: ICAO, iata: AP ? AP.iata + (NAME ? `-${NAME}` : '') : ICAO + (NAME ? `-${NAME}` : ''), bounds, w: W, h: H, cellM: CELL, fadeM: FADE, credit: CREDIT, enc: 'delta-deflate', data: packed.toString('base64') };
fs.mkdirSync(path.join('data', 'terrain'), { recursive: true });
const file = path.join('data', 'terrain', `${(WORLD ? 'world' : ISEAST ? 'east' : ICAO) + (NAME ? `-${NAME}` : '')}.dem.json`);
fs.writeFileSync(file, JSON.stringify(out));
const arp = AP ? ` at the airport ${sample(AP.lat, AP.lon).toFixed(0)} m (field ${(AP.elevation_ft * 0.3048).toFixed(0)} m),` : '';
console.log(`${ICAO}: ${n} tiles (zoom ${Z}), ${W}×${H} @ ${CELL} m, land ${((land * CELL * CELL) / 1e6).toFixed(0)} km², highest ${hi} m,${arp} → ${file} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
