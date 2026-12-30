// satellite ground canvases: land-cover classes from real satellite imagery (tools/landcover.mjs,
// Sentinel-2 cloudless 2024 by EOX, CC BY-NC-SA 4.0) on lat/lon grids.
//  - the west sheet of the map at 400 m (key WORLD) and, v1.14, the east sheet at 800 m (key EAST), painted
//    into every terrain material (detail tiles and the far terrain) as one colour texture each, so the land reads true from cruise altitude;
//  - a finer grid around each airport (CGK and KNO 20 m, the others 40 m, about 20 km around the airport) painted
//    into canvases. Four shader slots take the airports nearest the camera (LandcoverSlots, painted a slice at a time);
//    the airfield class is painted as mown grass cells (v1.14; was transparent, which showed the blurred terrain colour)
//    under the airport's pavement and buildings, and the last 800 m to
//    a grid's edge dissolve into the world layer.
//  - v1.19: the same grids round the volcanoes (keys VOLCANO-…, tools/volcanoes.mjs), with rock and crater lakes in the
//    volcano's own colour and a light / dark step a cell from the picture (tex). They share the slots with the airports.
//  - TerrainField colours its vertices from the classes and places trees and houses by them (finest grid first).
import * as THREE from 'three';
import { nearAirports, TOWN_GAIN } from './near-airports.js';
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { project } from './geo.js';
import { srgbToLinear, hash2, clamp } from './util.js';
import { shallows, murky, LAKE_TINT, MURKY_TINT } from './lakes.js';
import { LANDCOVER } from './gen/landcover.js';

export const LC = {
  WATER: 1,
  TREES: 2,
  GREEN: 3,
  DRY: 4,
  BUILT: 5,
  ROOFS: 6,
  AIRFIELD: 7,
  ROCK: 8,
  CRATER_LAKE: 9,
  ROAD: 10,
  RIVER: 11
};
// sRGB 0–1, the game's terrain palette (src/field.js C)
export const LC_SRGB = [
  null,
  [0.10, 0.22, 0.30],
  [0.12, 0.27, 0.11],
  [0.42, 0.58, 0.24],
  [0.58, 0.52, 0.34],
  [0.50, 0.49, 0.47],
  [0.55, 0.30, 0.22],
  [0.42, 0.57, 0.28],
  [0.30, 0.27, 0.26],
  [0.10, 0.22, 0.30],
  [0.52, 0.50, 0.40],
  [0.33, 0.35, 0.27]
];
export const LC_LIN = LC_SRGB.map((c) => c && c.map(srgbToLinear));
// the ground of the airports off the map (src/geo.js FAR): Beijing's winter fields, Dubai's sand and watered lawns
export const FAR_SRGB = {
  PKX: { [LC.TREES]: [0.27, 0.30, 0.18], [LC.GREEN]: [0.47, 0.49, 0.30], [LC.DRY]: [0.58, 0.53, 0.39], [LC.AIRFIELD]: [0.50, 0.50, 0.32], [LC.ROOFS]: [0.52, 0.40, 0.35] },
  DXB: { [LC.TREES]: [0.27, 0.35, 0.18], [LC.GREEN]: [0.45, 0.50, 0.29], [LC.DRY]: [0.74, 0.62, 0.45], [LC.AIRFIELD]: [0.66, 0.58, 0.44], [LC.BUILT]: [0.60, 0.56, 0.49], [LC.WATER]: [0.10, 0.30, 0.36] },
  // Hong Kong: dense green hills, grey city ground, lawns between the runways
  ...Object.fromEntries(['HKG', 'LRK'].map((k) => [k, { [LC.TREES]: [0.17, 0.30, 0.14], [LC.GREEN]: [0.31, 0.42, 0.22], [LC.BUILT]: [0.47, 0.47, 0.45], [LC.ROOFS]: [0.50, 0.46, 0.42], [LC.AIRFIELD]: [0.38, 0.47, 0.26], [LC.WATER]: [0.12, 0.27, 0.32] }]))
};
export const FAR_LIN = Object.fromEntries(Object.entries(FAR_SRGB).map(([k, c]) => [
  k,
  LC_SRGB.map((d, i) => d && (c[i] || d).map(srgbToLinear))
]));
const FADE_M = 800, WORLD_FADE_M = 5000, SLOTS = 4;

export function b64bytes(s) {
  if (typeof atob === 'function') {
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  return new Uint8Array(Buffer.from(s, 'base64')); // node
}

export function decodeLandcover(lc) {
  let cls;
  if (lc.enc === 'deflate') cls = inflateSync(b64bytes(lc.data));
  else {
    cls = new Uint8Array(lc.w * lc.h);
    let k = 0;
    for (const run of lc.rle.split('.')) {
      const n = parseInt(run.slice(1), 36);
      cls.fill(+run[0], k, k + n);
      k += n;
    }
  }
  const b = lc.bounds, a = project(b.north, b.west), c = project(b.south, b.east);
  // a volcano's grid: its own colours for rock and crater lake (the imagery is darker than the game's palette)
  const srgb = lc.own || FAR_SRGB[String(lc.iata || '').slice(0, 3)] ? [...LC_SRGB] : LC_SRGB;
  if (lc.own)
    for (const k of [LC.ROCK, LC.CRATER_LAKE])
      srgb[k] = (lc.own[k] || [0.30, 0.27, 0.26]).map((c) => Math.min(0.9, c * 1.2));
  const far = FAR_SRGB[String(lc.iata || '').slice(0, 3)];
  if (far) for (const k in far) srgb[k] = far[k];
  return {
    ...lc,
    rle: undefined,
    data: undefined,
    tex: lc.tex ? inflateSync(b64bytes(lc.tex)) : null,
    srgb,
    lin: srgb !== LC_SRGB ? srgb.map((c) => c && c.map(srgbToLinear)) : LC_LIN,
    cls,
    x0: a.x,
    z0: a.z,
    x1: c.x,
    z1: c.z
  };
}

export class Landcover {
  constructor(airports) {
    const byId = new Map(airports.map((ap) => [ap.id, ap]));
    // finest first: where grids overlap (CGK inside Halim's box) the finer one decides
    this.list = Object.keys(LANDCOVER)
      .filter((k) => k !== 'WORLD' && byId.has(k.replace('-wide', '')))
      .map((k) => ({ ap: byId.get(k.replace('-wide', '')), key: k, ...decodeLandcover({ iata: k, ...LANDCOVER[k] }) }))
      .sort((a, b) => a.cellM - b.cellM);
    // the volcanoes' grids first (they end short of the runways)
    this.list.unshift(...Object.keys(LANDCOVER)
      .filter((k) => /^VOLCANO-/.test(k))
      .map((k) => ({ ap: null, volcano: k, ...decodeLandcover(LANDCOVER[k]) })));
    this.world = LANDCOVER.WORLD ? decodeLandcover(LANDCOVER.WORLD) : null;
    // whole regions at 100 m (keys REGION-…, tools/regions.mjs), between the airports' grids and the sheet
    this.regions = Object.keys(LANDCOVER)
      .filter((k) => /^REGION-/.test(k))
      .map((k) => ({ ap: null, region: k, ...decodeLandcover(LANDCOVER[k]) }));
    this.finer = [...this.list, ...this.regions];
    // the airports' grids took forest in the shade for water here and there: the region knows its lakes and its sea
    for (const L of this.list)
      for (const R of this.regions) {
        if (L.x1 < R.x0 || L.x0 > R.x1 || L.z1 < R.z0 || L.z0 > R.z1) continue;
        for (let j = 0, q = 0; j < L.h; j++)
          for (let i = 0; i < L.w; i++, q++)
            if (L.cls[q] === LC.WATER) {
              const x = L.x0 + ((i + 0.5) / L.w) * (L.x1 - L.x0),
                z = L.z0 + ((j + 0.5) / L.h) * (L.z1 - L.z0);
              if (x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1 && cellOf(R, x, z) > LC.WATER)
                L.cls[q] = LC.TREES;
            }
      }
    this.any = this.list.length > 0 || !!this.world;
    this.east = null; // the east sheet (key EAST, 800 m), unpacked by enableEast
  }
  enableEast() {
    if (!this.east && LANDCOVER.EAST) this.east = decodeLandcover(LANDCOVER.EAST);
  }
  // class id on the sheets (0 outside); the west sheet decides where both cover the point
  classAt(x, z) {
    for (const L of [this.world, this.east])
      if (L && x >= L.x0 && x <= L.x1 && z >= L.z0 && z <= L.z1) return cellOf(L, x, z);
    return 0;
  }
  // { c: class id, e: 0–1 weight, world } or null (outside every grid, or world sea / no data)
  at(x, z) {
    for (const L of this.finer) {
      if (x < L.x0 || x > L.x1 || z < L.z0 || z > L.z1) continue;
      const fi = ((x - L.x0) / (L.x1 - L.x0)) * L.w, fj = ((z - L.z0) / (L.z1 - L.z0)) * L.h;
      const i = clamp(Math.floor(fi), 0, L.w - 1), j = clamp(Math.floor(fj), 0, L.h - 1);
      const e = clamp((Math.min(fi, L.w - fi, fj, L.h - fj) * L.cellM) / FADE_M, 0, 1);
      if (e >= 1 || !this.world) return { c: L.cls[j * L.w + i], e, world: false, L, q: j * L.w + i };
      const w = this.worldAt(x, z); // the edge band blends into the world layer
      if (!w || hash2(Math.floor(x / 40), Math.floor(z / 40), 23) < e)
        return { c: L.cls[j * L.w + i], e: 1, world: false, L, q: j * L.w + i };
      return w;
    }
    return this.world ? this.worldAt(x, z) : null;
  }
  // true where the satellite saw water (the finest grid at the point, else the world grid)
  water(x, z) {
    for (const L of this.finer) {
      if (x < L.x0 || x > L.x1 || z < L.z0 || z > L.z1) continue;
      return L.cls[clamp(Math.floor(((z - L.z0) / (L.z1 - L.z0)) * L.h), 0, L.h - 1) * L.w
        + clamp(Math.floor(((x - L.x0) / (L.x1 - L.x0)) * L.w), 0, L.w - 1)] === (L.region ? 0 : LC.WATER); // a region's sea is class 0
    }
    return this.classAt(x, z) === LC.WATER;
  }
  worldAt(x, z) {
    for (const L of [this.world, this.east]) {
      if (!L || x < L.x0 || x > L.x1 || z < L.z0 || z > L.z1) continue;
      const e = clamp(
        (Math.min(
          ((x - L.x0) / (L.x1 - L.x0)) * L.w,
          ((L.x1 - x) / (L.x1 - L.x0)) * L.w,
          ((z - L.z0) / (L.z1 - L.z0)) * L.h,
          ((L.z1 - z) / (L.z1 - L.z0)) * L.h
        ) * L.cellM) / WORLD_FADE_M,
        0,
        1
      );
      const both = L === this.world && this.east && x > this.east.x0; // the two sheets dissolve into each other at the seam
      if (both && e < 1 && hash2(Math.floor(x / 40), Math.floor(z / 40), 29) >= e) continue;
      const c = cellOf(L, x, z);
      if (!c || c === LC.WATER || c === LC.AIRFIELD) return null; // the game's own sea, lakes and airports
      return { c, e: both ? 1 : e, world: true };
    }
    return null;
  }
}
const cellOf = (L, x, z) =>
  L.cls[clamp(Math.floor(((z - L.z0) / (L.z1 - L.z0)) * L.h), 0, L.h - 1) * L.w
  + clamp(Math.floor(((x - L.x0) / (L.x1 - L.x0)) * L.w), 0, L.w - 1)];

// brightness of the light / dark steps of a volcano's grid (tex 0-7, 3.5 = the median of its class)
export const TEX_K = [0, 1, 2, 3, 4, 5, 6, 7].map((t) => 2 ** ((t - 3.5) / 5));
// an airport canvas: up to 3 pixels per class cell (≤ 3000 px), class edges jittered so cells read as organic patches,
// patterned per class. A generator: each step paints a band of rows (LandcoverSlots spreads it over frames).
function* paintCanvas(L) {
  const S = Math.max(1, Math.min(3, Math.floor(3000 / L.w))), W = L.w * S, H = L.h * S;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
  const grey = L.srgb[LC.ROOFS] !== LC_SRGB[LC.ROOFS] && L.srgb[LC.ROOFS]; // the far sheets have their own roofs, not clay tiles
  const roofs = grey ? [0.9, 1, 1.08, 0.96].map((k) => grey.map((v) => v * k)) : [[0.55, 0.30, 0.22], [0.62, 0.36, 0.26], [0.48, 0.27, 0.21], [0.58, 0.58, 0.57]];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = clamp(Math.floor((x + 0.5) / S + (hash2(x, y, 11) - 0.5) * 0.9), 0, L.w - 1),
        j = clamp(Math.floor((y + 0.5) / S + (hash2(x, y, 13) - 0.5) * 0.9), 0, L.h - 1);
      const c = L.cls[j * L.w + i], o = (y * W + x) * 4;
      const edge = Math.min(i, L.w - 1 - i, j, L.h - 1 - j) * L.cellM;
      const h = hash2(x, y, 7), a = c !== 0 ? clamp(edge / FADE_M, 0, 1) : 0; // the airfield is painted too (mown grass cells)
      let col = L.srgb[c] || LC_SRGB[LC.GREEN], k = 0.92 + h * 0.16;
      if (c === LC.ROOFS)
        col = h > 0.35 ? roofs[Math.floor(hash2(x, y, 3) * 4)] : grey ? L.srgb[LC.BUILT] : LC_SRGB[LC.TREES]; // roofs between garden trees
      else if (c === LC.TREES)
        k = h > 0.55 ? 0.78 : 1.05; // canopy crowns and shade
      else if (c === LC.BUILT) k = 0.8 + h * 0.4;
      else if (c === LC.GREEN) {
        const f = hash2(Math.floor(x / 14), Math.floor(y / 11), 5);
        k = 0.88 + f * 0.24 + h * 0.06;
      } // field patches
      else if (c === LC.AIRFIELD) {
        const f = hash2(Math.floor(x / (2 * S)), Math.floor(y / (2 * S)), 23);
        k = 0.9 + f * 0.14 + h * 0.05;
      } // mown grass in two-cell blocks, the same grid as around it
      else if (c === LC.CRATER_LAKE) k = 1;
      if (L.tex) k *= TEX_K[L.tex[j * L.w + i]]; // a volcano's gullies, lava streams and ash
      d[o] = Math.min(255, col[0] * k * 255);
      d[o + 1] = Math.min(255, col[1] * k * 255);
      d[o + 2] = Math.min(255, col[2] * k * 255);
      d[o + 3] = a * 255;
    }
    if (y % 100 === 99) yield;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// a sheet of the map as one colour texture (a pixel per cell, mipmapped); alpha 0 on sea, lakes and airfields. A
// generator (a band of rows per step) that returns the texture
function* worldTexture(L) {
  const d = new Uint8Array(L.w * L.h * 4), row = L.w * 4;
  for (let j = 0; j < L.h; j++) {
    if (j % 128 === 127) yield;
    for (let i = 0; i < L.w; i++) {
      const c = L.cls[j * L.w + i], col = LC_SRGB[c];
      if (!col || c === LC.WATER || c === LC.AIRFIELD) continue;
      const o = j * row + i * 4; // a DataTexture is not flipped: row 0 (north) is v = 0, as the shader's u.y
      d[o] = col[0] * 255;
      d[o + 1] = col[1] * 255;
      d[o + 2] = col[2] * 255;
      d[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(d, L.w, L.h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

// a region as a colour texture, two pixels a cell way with jittered edges, light and dark from the picture; lakes and sea in
// their own colours (for the filtering at the shore); alpha 0 on all water
function* regionTexture(L, lakes) {
  if (!L.nearLake) {
    const N = (L.nearLake = new Uint8Array(L.w * L.h));
    for (let j = 1; j < L.h - 1; j++)
      for (let i = 1; i < L.w - 1; i++)
        if (L.cls[j * L.w + i] === LC.WATER)
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++) N[(j + b) * L.w + i + a] = 1;
  }
  const S = L.cellM < 100 ? 1 : 2, W = L.w * S, H = L.h * S, d = new Uint8Array(W * H * 4), sh = [0, 0, 0, 0];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = clamp(Math.floor((x + 0.5) / S + (hash2(x, y, 11) - 0.5) * 0.9), 0, L.w - 1),
        j = clamp(Math.floor((y + 0.5) / S + (hash2(x, y, 13) - 0.5) * 0.9), 0, L.h - 1),
        q = j * L.w + i,
        o = (y * W + x) * 4;
      let c = L.cls[q], col, k = 1;
      const e = Math.min(x, W - 1 - x, y, H - 1 - y) * (L.cellM / S);
      if (L.nearLake[Math.floor(y / S) * L.w + Math.floor(x / S)]) {
        const X = L.x0 + ((x + 0.5) / W) * (L.x1 - L.x0), Z = L.z0 + ((y + 0.5) / H) * (L.z1 - L.z0);
        let m = -1;
        let at = null;
        for (const K of lakes) {
          const e = K.dist(X, Z);
          if (e > m) {
            m = e;
            at = K;
          }
        }
        if (m > 0) {
          (at.murky ? murky : shallows)(m, sh);
          d[o] = sh[0] * 255;
          d[o + 1] = sh[1] * 255;
          d[o + 2] = sh[2] * 255;
          d[o + 3] = sh[3] * 0.45 * 255;
          continue;
        }
        if (c === LC.WATER) c = LC.GREEN;
      }
      if (!c) {
        d[o] = 0.15 * 255;
        d[o + 1] = 0.40 * 255;
        d[o + 2] = 0.55 * 255;
        continue;
      } // the sea
      col = L.srgb[c];
      const h = hash2(x, y, 7);
      k = 0.94 + h * 0.12;
      if (c === LC.ROOFS) col = h > 0.45 ? col : L.srgb[LC.TREES];
      else if (c === LC.BUILT) k = 0.8 + h * 0.4;
      if (L.tex && c !== LC.ROAD) k *= TEX_K[L.tex[q]] ** 1.6;
      d[o] = Math.min(255, col[0] * k * 255);
      d[o + 1] = Math.min(255, col[1] * k * 255);
      d[o + 2] = Math.min(255, col[2] * k * 255);
      d[o + 3] = 255 * clamp(e / FADE_M, 0, 1);
    }
    if (y % 24 === 23) yield;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

// the regions that can share a texture unit (a shader has only 16): never both within reach, and cells of one size
function shareUnits(regions) {
  const groups = [];
  for (const L of regions) {
    const g = groups.find((g) => g.every((q) => q.cellM === L.cellM && Math.max(q.x0 - L.x1, L.x0 - q.x1, q.z0 - L.z1, L.z0 - q.z1) > 550000));
    if (g) g.push(L);
    else groups.push([L]);
  }
  return groups;
}

// Which airport canvases sit in the four shader slots: the grids nearest the camera (within 60 km of their box), each
// painted once (a band of rows per frame, or all at once when forced, e.g. while a stage loads) and kept while used.
// The uniform objects are shared by every terrain material.
export class LandcoverSlots {
  constructor(landcover) {
    this.lc = landcover;
    this.uni = {};
    for (let k = 0; k < SLOTS; k++) {
      this.uni['uLcMap' + k] = { value: null };
      this.uni['uLcBox' + k] = { value: new THREE.Vector4(0, 0, 0, 0) };
    }
    this.uni.uLcWater = { value: new THREE.Color(0x2a6f95) }; // world.js puts the water material's own colour here
    this.regs = shareUnits(landcover.regions || []); // one texture unit a group, painted when the camera first comes within 250 km
    for (const k of ['uLcWorld', 'uLcEast', ...this.regs.map((_, i) => 'uLcReg' + i)]) {
      this.uni[k] = { value: null };
      this.uni[k + 'Box'] = { value: new THREE.Vector4(0, 0, 0, 0) };
      this.uni[k + 'Wet'] = { value: new THREE.Vector4(1, 1, 1, 0) };
    }
    // the glowing tiles at night: built-up share per cell of the two sheets; x strength, y how far the tiles have grown (log2)
    this.uni.uNlWorld = { value: null };
    this.uni.uNlEast = { value: null };
    this.uni.uNl = { value: new THREE.Vector2(0, 0) };
    this.tex = new Map();
    this.job = null;
    this.blank = null;
    if (typeof document === 'undefined') return;
    for (let k = 0; k < SLOTS; k++) this.uni['uLcMap' + k].value = this.blankTex;
    this.uni.uLcWorld.value = this.uni.uLcEast.value = this.uni.uNlWorld.value = this.uni.uNlEast.value = this.blankTex;
    this.regs.forEach((_, i) => { this.uni['uLcReg' + i].value = this.blankTex; });
    if (landcover.world) for (const _ of this.sheet('uLcWorld', landcover.world));
  }
  *sheet(key, W) {
    const g = worldTexture(W);
    let r;
    while (!(r = g.next()).done) yield;
    this.uni[key].value = r.value;
    this.uni[key + 'Box'].value.set(W.x0, W.z0, W.x1 - W.x0, W.z1 - W.z0);
  }
  setNight(S, G) {
    if (typeof document === 'undefined') return;
    // green is how close the cell is to an airport (near-airports.js), where the tiles shine TOWN_GAIN times as bright
    const D = new Uint8Array(S.w * S.h * 2);
    for (let j = 0, k = 0; j < S.h; j++)
      for (let i = 0; i < S.w; i++, k++) {
        D[k * 2] = G[k];
        if (G[k])
          D[k * 2 + 1] = Math.round(255 * nearAirports(
            S.x0 + ((i + 0.5) / S.w) * (S.x1 - S.x0),
            S.z0 + ((j + 0.5) / S.h) * (S.z1 - S.z0)
          ));
      }
    const t = new THREE.DataTexture(D, S.w, S.h, THREE.RGFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    this.uni[S === this.lc.world ? 'uNlWorld' : 'uNlEast'].value = t;
  }
  *eastSteps() {
    if (typeof document !== 'undefined' && this.lc.east) yield* this.sheet('uLcEast', this.lc.east);
  }
  get blankTex() {
    if (!this.blank) {
      this.blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      this.blank.needsUpdate = true;
    }
    return this.blank;
  }
  update(x, z, force = false, budgetMs = 4) {
    if (typeof document === 'undefined') return;
    const dist = (L) => Math.hypot(Math.max(L.x0 - x, 0, x - L.x1), Math.max(L.z0 - z, 0, z - L.z1));
    // a volcano waits behind the airports up to 8 km further away than it (the runway ahead matters more)
    const rank = (L) => dist(L) + (L.volcano ? 8000 : 0);
    const want = this.lc.list.filter((L) => dist(L) < 60000)
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, SLOTS);
    for (const L of want) {
      if (this.tex.has(L)) continue;
      if (force) {
        if (this.job && this.job.L === L) this.job = null;
        const g = paintCanvas(L);
        let r;
        do r = g.next(); while (!r.done);
        this.tex.set(L, r.value);
        continue;
      }
      if (!this.job) this.job = { L, g: paintCanvas(L) };
    }
    if (this.job) {
      // a slice of the canvas being painted
      const t0 = performance.now();
      let r;
      do r = this.job.g.next(); while (!r.done && performance.now() - t0 < budgetMs);
      if (r.done) {
        this.tex.set(this.job.L, r.value);
        this.job = null;
      }
    }
    this.regs.forEach((group, i) => {
      const L = group.find((r) => dist(r) < 250000), u = this.uni['uLcReg' + i], t0 = performance.now();
      if (!L || L.shown || (this.job && !force)) return;
      L.g = L.g || regionTexture(L, this.lc.shoreLakes || []);
      let r;
      do r = L.g.next(); while (!r.done && (force || performance.now() - t0 < budgetMs));
      if (r.done) {
        for (const q of group) q.shown = q === L;
        L.g = null;
        if (u.value !== this.blankTex) u.value.dispose();
        u.value = r.value;
        // the tint of the water higher than w: lakes, not the sea
        const murky = this.lc.shoreLakes?.some((k) => k.murky && k.x0 > L.x0 && k.x0 < L.x1);
        this.uni['uLcReg' + i + 'Wet'].value.set(...(murky ? MURKY_TINT : LAKE_TINT), murky ? 60 : 100);
        this.uni['uLcReg' + i + 'Box'].value.set(L.x0, L.z0, L.x1 - L.x0, L.z1 - L.z0);
      }
    });
    // free canvases no longer wanted (two spare kept)
    for (const [L, t] of this.tex)
      if (this.tex.size > SLOTS + 2 && !want.includes(L)) {
        t.dispose();
        this.tex.delete(L);
      }
    // inside two boxes at once (Halim and Pondok Cabe) the airport whose middle is nearer goes on top
    const mid = (L) => Math.hypot((L.x0 + L.x1) / 2 - x, (L.z0 + L.z1) / 2 - z);
    // slots in drawing order: coarser / farther grids first, so the finest nearest one ends on top (a volcano's on top of an airport's, as in Landcover.at)
    const ready = want.filter((L) => this.tex.has(L)).sort((a, b) =>
      (a.volcano ? 1 : 0) - (b.volcano ? 1 : 0) || b.cellM - a.cellM || dist(b) - dist(a) || mid(b) - mid(a));
    for (let k = 0; k < SLOTS; k++) {
      const L = ready[k];
      this.uni['uLcMap' + k].value = L ? this.tex.get(L) : this.blankTex;
      if (L) this.uni['uLcBox' + k].value.set(L.x0, L.z0, L.x1 - L.x0, L.z1 - L.z0);
      else this.uni['uLcBox' + k].value.set(0, 0, 0, 0);
    }
  }
}

// the towns at night from above: the ground's built-up share, in square tiles of one colour each. A tile is TILE_M wide
// times 2 for every step up; the step follows the camera's height (uNl.y) and, farther off, the size of a pixel on the ground, and
// two steps blend into each other, so tiles merge without a jump and none is smaller than about two pixels.
const TILE_M = 200;
const NIGHT_DECL = `uniform sampler2D uNlWorld; uniform sampler2D uNlEast; uniform vec2 uNl;
vec2 nlShare(vec2 p, float size) { // built-up share; the same times the closeness to an airport
  vec2 u = (p - uLcWorldBox.xy) / max(uLcWorldBox.zw, vec2(1.0)), v = (p - uLcEastBox.xy) / max(uLcEastBox.zw, vec2(1.0));
  vec2 w = vec2(0.0);
  if (u.x > 0.0 && u.x < 1.0 && u.y > 0.0 && u.y < 1.0) w = textureLod(uNlWorld, u, max(0.0, log2(size / 400.0))).rg;
  if (v.x > 0.0 && v.x < 1.0 && v.y > 0.0 && v.y < 1.0) w = max(w, textureLod(uNlEast, v, max(0.0, log2(size / 800.0))).rg);
  return w;
}
vec3 nlTile(vec2 p, float size) {
  vec2 id = floor(p / size); vec2 q = nlShare((id + 0.5) * size, size); float w = q.x;
  if (w < 0.03) return vec3(0.0);
  float h = lcHash(id * 1.37 + size * 0.013), g = lcHash(id * 0.71 + 19.0 + size * 0.017);
  vec3 c = g < 0.55 ? vec3(1.0, 0.62, 0.26) : g < 0.85 ? vec3(1.0, 0.76, 0.46) : vec3(0.92, 0.90, 0.85); // sodium, warm white, white
  return c * pow(w, 0.7) * (0.35 + 1.1 * h * h) * (1.0 + NEAR_GAIN * clamp(q.y / max(w, 0.001), 0.0, 1.0));
}
`.replace('NEAR_GAIN', (TOWN_GAIN - 1).toFixed(2));
const NIGHT_BODY = `
  if (uNl.x > 0.002) {
    float px = sqrt(length(dFdx(vLcW)) * length(dFdy(vLcW))), st = clamp(max(uNl.y, log2(max(px, 0.01) * 2.5 / ${TILE_M}.0)), 0.0, 5.0), s0 = floor(st), a = ${TILE_M}.0 * exp2(s0);
    totalEmissiveRadiance += uNl.x * NIGHT_K * (1.0 - vLcR) * mix(nlTile(vLcW, a), nlTile(vLcW, a * 2.0), smoothstep(0.5, 1.0, st - s0));
  }
`.replace('NIGHT_K', '0.6');

// a road cutting under a taxiway bridge (src/trench.js): the ground is left out inside this box: middle x, z and direction; half length, half width (0 = none)
export const TRENCH = {
  owner: null,
  box: { value: new THREE.Vector4(0, 0, 1, 0) },
  size: { value: new THREE.Vector2(0, 0) }
};

// Paints the world layer and the airport slots into a terrain material (keeps any onBeforeCompile already set).
// The fragment's world x/z picks the texels. Under an airport grid the world layer gives way (fading over the
// grid's 800 m edge band); the airport canvases then mix in by their alpha.
// far: the far terrain, whose 3 km triangles stand above the water along a coast: in a region they are
// painted as water there and lit as a level surface
export function applyLandcover(material, slots, far = false) {
  if (!slots || (!slots.lc.list.length && !slots.lc.world)) return;
  const K = [...Array(SLOTS).keys()];
  const decl = K.map((k) => `uniform sampler2D uLcMap${k}; uniform vec4 uLcBox${k};`).join('\n') + '\nuniform sampler2D uLcWorld; uniform vec4 uLcWorldBox; uniform sampler2D uLcEast; uniform vec4 uLcEastBox; uniform vec3 uLcWater;\n' + slots.regs.map((_, i) => `uniform sampler2D uLcReg${i}; uniform vec4 uLcReg${i}Box; uniform vec4 uLcReg${i}Wet;\n`).join('')
    + 'varying vec2 vLcW; varying float vLcR; varying float vLcY;\nfloat lcHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }';
  const inBox = (b) =>
    `vec2 u = (vLcW - ${b}.xy) / max(${b}.zw, vec2(1.0)); if (u.x > 0.0 && u.x < 1.0 && u.y > 0.0 && u.y < 1.0)`;
  const edge = (b, m) =>
    `clamp(min(min(u.x, 1.0 - u.x) * ${b}.z, min(u.y, 1.0 - u.y) * ${b}.w) / ${m.toFixed(1)}, 0.0, 1.0)`;
  const cover = K.map((k) => `{ ${inBox('uLcBox' + k)} lcCov = max(lcCov, ${edge('uLcBox' + k, FADE_M)}); }`).join('\n');
  // the east sheet first, the west one over it (it fades out over its last 5 km, where they overlap)
  const world = ['uLcEast', 'uLcWorld'].map((m) => `{ ${inBox(m + 'Box')} { if (lcCov < 1.0) {
      vec4 wc = texture2D(${m}, vec2(u.x, u.y));
      float n = lcHash(floor(vLcW / 45.0)), f = lcHash(floor(vLcW / vec2(150.0, 115.0)) + 7.0);
      vec3 col = wc.rgb * (0.9 + 0.2 * f) * (0.94 + 0.12 * n);
      diffuseColor.rgb = mix(diffuseColor.rgb, col, wc.a * 0.88 * ${edge(m + 'Box', WORLD_FADE_M)} * (1.0 - lcCov));
    } } }`).join('\n');
  // the regions over the sheets, under the airports
  // (cells of 50 m: the edges of fields and woods are bent by some 10 m, so no stairs show from low down)
  const bend = ([L]) =>
    !far && L.cellM < 100
      ? `u += (sin(vLcW.yx * vec2(0.047, 0.041) + 1.2 * sin(vLcW * 0.019)) * 8.0 + sin(vLcW.yx * vec2(0.151, 0.137)) * 3.0) / BOX.zw;`
      : '';
  const regions = slots.regs.map((L, i) =>
    `{ ${inBox(`uLcReg${i}Box`)} { ${bend(L).replace('BOX', `uLcReg${i}Box`)} vec4 rc = texture2D(uLcReg${i}, u); ${far ? 'if (min(min(u.x, 1.0 - u.x), min(u.y, 1.0 - u.y)) > 0.02) { if (rc.a < 0.5) { lcWet = 1.0; rc.rgb = mix(uLcWater * (vLcY > uLcReg' + i + 'Wet.w ? uLcReg' + i + 'Wet.xyz : vec3(1.0)), rc.rgb, rc.a / 0.45); } rc.a = 1.0; }' : ''} diffuseColor.rgb = mix(diffuseColor.rgb, rc.rgb, rc.a * (1.0 - vLcR)); } }`).join('\n');
  // not on a reef (the aReef vertices of src/chunks.js), which keeps its colours (the
  // airport grids paint their sea cells opaque, which the water plane hid until reefs were drawn over it)
  const slotsBody = K.map((k) =>
    `{ ${inBox('uLcBox' + k)} { vec4 lc = texture2D(uLcMap${k}, vec2(u.x, 1.0 - u.y)); diffuseColor.rgb = mix(diffuseColor.rgb, lc.rgb, lc.a * (1.0 - vLcR)); } }`).join('\n');
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, slots.uni);
    sh.uniforms.uTrBox = TRENCH.box;
    sh.uniforms.uTrSize = TRENCH.size;
    // aReef: tiles without it (the far terrain) read the default 0
    sh.vertexShader = 'attribute float aReef; varying vec2 vLcW; varying float vLcR; varying float vLcY;\n'
      + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n { vec4 lw = modelMatrix * vec4(transformed, 1.0); vLcW = lw.xz; vLcY = lw.y; } vLcR = aReef;'
      );
    sh.fragmentShader = decl + '\nuniform vec4 uTrBox; uniform vec2 uTrSize;\n' + NIGHT_DECL
      + sh.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n if (uTrSize.x > 0.0) { vec2 trd = vLcW - uTrBox.xy; if (abs(dot(trd, uTrBox.zw)) < uTrSize.x && abs(dot(trd, vec2(-uTrBox.w, uTrBox.z))) < uTrSize.y) discard; }\n float lcCov = 0.0, lcWet = 0.0;\n' + cover + '\n' + world + '\n' + regions + '\n'
        + slotsBody
      )
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n if (lcWet > 0.5) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + NIGHT_BODY);
  };
  // the key must name the shader edit this wraps (prev). three.js keys a program by the
  // material's onBeforeCompile text, which is this wrapper for every material, so the terrain tiles and the far
  // terrain (whose own edit discards the inner ring) shared one program: in the reduced-resolution world pass the
  // tiles ran with the far terrain's discard, and the sea showed through the mountains (KNO-PDG over Talakmau)
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  const prevKey = prev ? '|' + prev.toString() : '';
  material.customProgramCacheKey = () => key() + '|landcover' + SLOTS + (far ? 'far' : '') + prevKey;
  material.needsUpdate = true;
}
