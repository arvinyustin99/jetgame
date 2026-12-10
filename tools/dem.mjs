// v1.12 real terrain heights around an airport: a measured elevation grid replaces the game's generated relief
// inside a box around the airport (blended into it over the last 3 km to the edge).
//
//   node tools/dem.mjs <ICAO> [--size=40000] [--cell=90] [--zoom=12] [--extend=N,E,S,W] [--offline]
//
// Box: the airport's satellite land-cover box (data/airports/landcover/<ICAO>.landcover.json) when there is one,
// else --size metres centred on the airport (data/airports.json). Settings used:
//   WICC (BDO): defaults (the 40 km land-cover box, 90 m cells, zoom 12 ≈ 36 m/px)
//   WAHI (YIA): node tools/dem.mjs WAHI --extend=25,35,0,0 --cell=100   (the land-cover box plus 25 km north and 35 km
//               east: the whole Menoreh range and Merapi)
// --extend grows the box beyond the land-cover box by N,E,S,W kilometres.
//
// Source: "Terrain Tiles" on the AWS Registry of Open Data (https://registry.opendata.aws/terrain-tiles/),
// Terrarium encoding (height = R·256 + G + B/256 − 32768 m), compiled from SRTM, GMTED2010, ETOPO1 and others.
// Credit kept in the output. Tiles are cached in tools/out/tiles/terrarium/<z>/ (git-ignored) and decoded with
// macOS `sips`.
//
// Output: data/terrain/<ICAO>.dem.json  { icao, iata, bounds, w, h, cellM, fadeM, credit, data: base64 Int16 metres,
// row-major from the north-west corner } — embedded by tools/aerodromes.mjs writeDemModule in src/gen/dem.js.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((s) => s.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };
const ICAO = args.find((a) => /^[A-Z]{4}$/.test(a)) || 'WICC';
const SIZE = opt('size', 40000), CELL = opt('cell', 90), Z = opt('zoom', 12), FADE = opt('fade', 3000);
const CACHE = path.join('tools', 'out', 'tiles', 'terrarium', String(Z));
const CREDIT = 'Terrain Tiles (AWS Registry of Open Data, Mapzen Terrarium): SRTM (NASA), GMTED2010 (USGS), ETOPO1 (NOAA) and others';

const AP = Object.values(JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports).find((a) => a.icao === ICAO);
if (!AP) throw new Error(`${ICAO} not in data/airports.json`);
let bounds;
const lcFile = path.join('data', 'airports', 'landcover', `${ICAO}.landcover.json`);
if (fs.existsSync(lcFile)) bounds = JSON.parse(fs.readFileSync(lcFile, 'utf8')).bounds;
else {
  const dLat = SIZE / 2 / 110574, dLon = SIZE / 2 / (111320 * Math.cos((AP.lat * Math.PI) / 180));
  bounds = { north: AP.lat + dLat, south: AP.lat - dLat, west: AP.lon - dLon, east: AP.lon + dLon };
}
const ext = (args.find((a) => a.startsWith('--extend=')) || '--extend=0,0,0,0').split('=')[1].split(',').map(Number);
if (ext.some((v) => v)) {
  const mLon = 111320 * Math.cos((AP.lat * Math.PI) / 180);
  bounds = { north: bounds.north + (ext[0] * 1000) / 110574, east: bounds.east + (ext[1] * 1000) / mLon, south: bounds.south - (ext[2] * 1000) / 110574, west: bounds.west - (ext[3] * 1000) / mLon };
}
const midLat = (bounds.north + bounds.south) / 2;
const W = Math.round(((bounds.east - bounds.west) * 111320 * Math.cos((midLat * Math.PI) / 180)) / CELL);
const H = Math.round(((bounds.north - bounds.south) * 110574) / CELL);

// ---------- tiles ----------
const tileXY = (lat, lon) => { const n = 2 ** Z, s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
async function getTile(x, y) {
  const f = path.join(CACHE, `${x}_${y}.png`);
  if (fs.existsSync(f) && fs.statSync(f).size > 0) return f;
  if (args.includes('--offline')) throw new Error(`tile ${x},${y} not cached (offline)`);
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
  const res = await fetch(url, { headers: { 'User-Agent': 'jetline-dev (game terrain build)' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  await new Promise((r) => setTimeout(r, 60));
  return f;
}
function decode(file) { // PNG → RGB via sips (BMP)
  const bmp = file.replace(/\.png$/, '.bmp');
  if (!fs.existsSync(bmp)) execFileSync('sips', ['-s', 'format', 'bmp', file, '--out', bmp], { stdio: 'ignore' });
  const b = fs.readFileSync(bmp), off = b.readUInt32LE(10), w = b.readInt32LE(18), hRaw = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const h = Math.abs(hRaw), Bpp = bpp / 8, row = Math.ceil((w * Bpp) / 4) * 4, el = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = hRaw > 0 ? h - 1 - y : y;
    for (let x = 0; x < w; x++) { const i = off + sy * row + x * Bpp; el[y * w + x] = b[i + 2] * 256 + b[i + 1] + b[i] / 256 - 32768; }
  }
  return { w, h, el };
}

const [fx0, fy0] = tileXY(bounds.north, bounds.west), [fx1, fy1] = tileXY(bounds.south, bounds.east);
const tiles = new Map();
let n = 0;
for (let y = Math.floor(fy0); y <= Math.floor(fy1); y++) for (let x = Math.floor(fx0); x <= Math.floor(fx1); x++) { tiles.set(`${x}_${y}`, decode(await getTile(x, y))); n++; }
// bilinear sample at (lat, lon)
const sample = (lat, lon) => {
  const [tx, ty] = tileXY(lat, lon);
  const get = (gx, gy) => { const x = Math.floor(gx / 256), y = Math.floor(gy / 256), t = tiles.get(`${x}_${y}`); return t.el[(gy - y * 256) * 256 + (gx - x * 256)]; };
  const px = tx * 256 - 0.5, py = ty * 256 - 0.5, ix = Math.floor(px), iy = Math.floor(py), u = px - ix, v = py - iy;
  return get(ix, iy) * (1 - u) * (1 - v) + get(ix + 1, iy) * u * (1 - v) + get(ix, iy + 1) * (1 - u) * v + get(ix + 1, iy + 1) * u * v;
};
const data = new Int16Array(W * H);
let lo = 1e9, hi = -1e9;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const lat = bounds.north - ((j + 0.5) / H) * (bounds.north - bounds.south), lon = bounds.west + ((i + 0.5) / W) * (bounds.east - bounds.west);
  const h = Math.round(sample(lat, lon));
  data[j * W + i] = h; lo = Math.min(lo, h); hi = Math.max(hi, h);
}
const arp = sample(AP.lat, AP.lon);
const out = { icao: ICAO, iata: AP.iata, bounds, w: W, h: H, cellM: CELL, fadeM: FADE, credit: CREDIT, data: Buffer.from(data.buffer).toString('base64') };
fs.mkdirSync(path.join('data', 'terrain'), { recursive: true });
const file = path.join('data', 'terrain', `${ICAO}.dem.json`);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`${ICAO}: ${n} tiles (zoom ${Z}), ${W}×${H} @ ${CELL} m, heights ${lo}–${hi} m, at the airport ${arp.toFixed(0)} m (field ${(AP.elevation_ft * 0.3048).toFixed(0)} m) → ${file} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
