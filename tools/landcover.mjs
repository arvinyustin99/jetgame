// v1.12 ground canvas for a v2 airport: real-world satellite imagery → land-cover classes (terrain, green areas,
// built-up, water) on a grid around the ARP. The game paints its ground canvas from these classes and places the
// airport (built from the v2 nodes and edges) on top; the terrain colour uses the same classes, so the area
// matches from any distance.
//
//   node tools/landcover.mjs [ICAO] [--size=12000] [--cell=10] [--offline]
//
// Imagery: "Sentinel-2 cloudless 2024" by EOX IT Services GmbH (https://s2maps.eu), contains modified Copernicus
// Sentinel data 2024, licence CC BY-NC-SA 4.0 (non-commercial; credit kept in the output and the game). Zoom 15
// Web Mercator JPEG tiles (~4.8 m/px) are cached in tools/out/tiles/ (git-ignored) and decoded with macOS `sips`.
//
// Output:
//   data/airports/v2/<ICAO>.landcover.json   { bounds, w, h, cellM, classes, rle, credit } (read by tools/aerodromes.mjs)
//   preview/v1.12/<iata>-satellite-overlay.png   the imagery with the generated airport drawn over it (alignment check)
//   preview/v1.12/<iata>-ground-canvas.png       the land-cover canvas with the generated airport on top
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { loadV2Airports } from './aerodromes.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((s) => s.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };
const ICAO = args.find((a) => /^[A-Z]{4}$/.test(a)) || 'WIII';
const SIZE = opt('size', 12000), CELL = opt('cell', 10), Z = 15;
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
  const res = await fetch(url, { headers: { 'User-Agent': 'jetline-dev (game terrain build)' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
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
function classify(r, g, b) {
  const v = Math.max(r, g, b), mn = Math.min(r, g, b), sat = v ? (v - mn) / v : 0, exg = 2 * g - r - b;
  if (v < 34) return 1; // very dark: water or deep shade
  if (b >= g - 2 && b > r + 4 && v < 120 && exg < 10) return 1; // bluish, dark: water, fish ponds, flooded paddies
  if (exg > 14 || (g > r + 6 && g > b + 4)) return v < 78 ? 2 : 3; // vegetation: dense trees (dark) or grass / crops
  if (r > g + 10 && r > b + 22 && sat > 0.24) return v > 105 ? 6 : 4; // reddish: tiled roofs, else red soil
  if (sat < 0.16 && v > 96) return 5; // grey and bright: concrete, roads, metal roofs
  if (r >= g) return 4; // brownish: bare ground, dry fields
  return 3;
}

async function main() {
  const A = loadV2Airports().find((a) => a.spec.icao === ICAO);
  if (!A) throw new Error(`${ICAO}: no v2 airport in data/airports/v2`);
  const G = A.graph, lat0 = G.metadata.arp.latitude, lon0 = G.metadata.arp.longitude;
  const mLat = 110574, mLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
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
  const rgb = new Uint8Array(W * H * 3), cls = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const votes = new Uint8Array(8); let R = 0, Gc = 0, B = 0;
    for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const lat = north - ((j + sy) * CELL) / mLat, lon = west + ((i + sx) * CELL) / mLon, [r, g, b] = sample(lat, lon);
      votes[classify(r, g, b)]++; R += r / 4; Gc += g / 4; B += b / 4;
    }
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
  // the airfield: inside the hull of the graph (+120 m) the real pavement and buildings become mown grass, so only
  // the generated airport shows on top
  const XY = (p) => { const t = (p.bearingDeg * Math.PI) / 180; return [p.distanceM * Math.sin(t), p.distanceM * Math.cos(t)]; };
  const pts = G.nodes.map(XY);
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
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const [x, y] = gm(i, j); if (distOut(x, y) < 120) { cls[j * W + i] = 7; air++; } }
  // statistics
  const count = new Array(8).fill(0); for (const c of cls) count[c]++;
  const stats = Object.fromEntries(CLASSES.slice(1).map((c) => [c.name, +((count[c.id] / cls.length) * 100).toFixed(1)]));
  console.log('classes %:', stats);
  // run-length encoding: "<class><length base36>" joined by '.'
  const runs = []; for (let k = 0; k < cls.length;) { let e = k + 1; while (e < cls.length && cls[e] === cls[k]) e++; runs.push(cls[k] + (e - k).toString(36)); k = e; }
  const rle = runs.join('.');
  const out = { icao: ICAO, iata: A.spec.iata, credit: CREDIT, imagery: { layer: LAYER, zoom: Z, tiles: n }, method: 'true-colour rules (water, vegetation by excess green and brightness, reddish roofs, grey built-up, bare ground), 2×2 vote per cell, two 3×3 majority passes; inside the airport graph hull +120 m: airfield grass',
    bounds: { north: +north.toFixed(7), south: +south.toFixed(7), west: +west.toFixed(7), east: +east.toFixed(7) }, w: W, h: H, cellM: CELL,
    classes: CLASSES.map(({ id, name, color }) => ({ id, name, color })), stats, rle };
  const outFile = path.join('data', 'airports', 'v2', `${ICAO}.landcover.json`);
  fs.writeFileSync(outFile, JSON.stringify(out));
  console.log(`${outFile}: ${runs.length} runs, ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB`);

  // ---------- previews: the generated airport drawn over the imagery and over the canvas ----------
  const S = 2, PW = W / S, PH = H / S; // half resolution (20 m/px)
  const toPx = ([x, y]) => { const lon = lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180)), lat = lat0 + y / 111320; return [((lon - west) * mLon) / CELL / S, ((north - lat) * mLat) / CELL / S]; };
  const styles = A.spec.edgeStyles || {};
  const hexRgb = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const pal = CLASSES.map((c) => hexRgb(c.color));
  const base = (fromImagery) => { const im = new Uint8Array(PW * PH * 3); for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) { const k = (j * S) * W + i * S, o = (j * PW + i) * 3; if (fromImagery) { im[o] = rgb[k * 3]; im[o + 1] = rgb[k * 3 + 1]; im[o + 2] = rgb[k * 3 + 2]; } else { const c = pal[cls[k]], n = ((i * 7 + j * 13) % 5) - 2; im[o] = c[0] + n * 2; im[o + 1] = c[1] + n * 2; im[o + 2] = c[2] + n * 2; } } return im; };
  const line = (im, a, b, wPx, col) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(L * 2) + 1; for (let s = 0; s <= steps; s++) { const t = s / steps, cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t; for (let dy = -wPx; dy <= wPx; dy++) for (let dx = -wPx; dx <= wPx; dx++) { if (dx * dx + dy * dy > wPx * wPx + 0.5) continue; const X = Math.round(cx + dx), Y = Math.round(cy + dy); if (X < 0 || Y < 0 || X >= PW || Y >= PH) continue; const o = (Y * PW + X) * 3; im[o] = col[0]; im[o + 1] = col[1]; im[o + 2] = col[2]; } } };
  const fillPoly = (im, P, col) => { const ys = P.map((p) => p[1]); for (let Y = Math.max(0, Math.floor(Math.min(...ys))); Y <= Math.min(PH - 1, Math.ceil(Math.max(...ys))); Y++) { const xs = []; for (let k = 0; k < P.length; k++) { const [x1, y1] = P[k], [x2, y2] = P[(k + 1) % P.length]; if ((y1 <= Y && y2 > Y) || (y2 <= Y && y1 > Y)) xs.push(x1 + ((Y - y1) * (x2 - x1)) / (y2 - y1)); } xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let X = Math.max(0, Math.ceil(xs[k])); X <= Math.min(PW - 1, Math.floor(xs[k + 1])); X++) { const o = (Y * PW + X) * 3; im[o] = col[0]; im[o + 1] = col[1]; im[o + 2] = col[2]; } } };
  const N = new Map(G.nodes.map((nd) => [nd.id, toPx(XY(nd))]));
  const drawAirport = (im) => {
    for (const ap of G.structures.aprons) fillPoly(im, ap.points.map((p) => toPx(XY(p))), [128, 131, 135]);
    for (const e of G.edges) { const st = styles[e.style] || {}; if (e.type === 'runway') continue; line(im, N.get(e.from), N.get(e.to), 1, hexRgb(st.mapColor || '#5f6368')); }
    for (const e of G.edges) if (e.type === 'runway') line(im, N.get(e.from), N.get(e.to), 2, hexRgb((styles.rwy_rwy || {}).mapColor || '#2b2d30'));
    for (const e of G.edges) if (e.type === 'runway') line(im, N.get(e.from), N.get(e.to), 0, [240, 240, 236]);
    for (const b of G.structures.buildings) fillPoly(im, b.points.map((p) => toPx(XY(p))), b.style === 'warehouse' ? [190, 196, 202] : /3$/.test(b.name) ? [235, 238, 240] : [96, 62, 44]);
    for (const nd of G.nodes) if (nd.type === 'gate') line(im, N.get(nd.id), N.get(nd.id), 1, [255, 210, 31]);
  };
  const dir = path.join('preview', 'v1.12'); fs.mkdirSync(dir, { recursive: true });
  const iata = (A.spec.iata || ICAO).toLowerCase();
  const im1 = base(true); drawAirport(im1); fs.writeFileSync(path.join(dir, `${iata}-satellite-overlay.png`), png(PW, PH, im1));
  const im2 = base(false); drawAirport(im2); fs.writeFileSync(path.join(dir, `${iata}-ground-canvas.png`), png(PW, PH, im2));
  console.log(`previews: ${dir}/${iata}-satellite-overlay.png, ${dir}/${iata}-ground-canvas.png`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
