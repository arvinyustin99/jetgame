import { createNoise2D } from './noise.js';
import { clamp, lerp, smoothstep, hash2, srgbToLinear } from './util.js';
import { Landcover, LandcoverSlots, LC, LC_LIN, FAR_LIN, TEX_K } from './landcover.js';
import { sharedDem } from './dem.js';
import { project, unproject, farAt, WEST, EAST, decodeRing, LAT0, LON0, M_PER_DEG_LAT, M_PER_DEG_LON } from './geo.js';
import { ShoreLake } from './lakes.js';
import { farShore } from './far-coast.js';
import { CorridorMap } from './corridor.js';
import { SPINES, PEAKS, PLATEAUS, LAKES, CITIES, CITIES_NORTH, CITIES_EAST, SETTLED } from './region.js';

const lin = (r, g, b) => [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
const C = {
  sand: lin(0.80, 0.75, 0.58),
  mud: lin(0.45, 0.42, 0.32),
  mangrove: lin(0.16, 0.30, 0.17),
  rain: lin(0.13, 0.30, 0.12),
  rain2: lin(0.18, 0.36, 0.15),
  montane: lin(0.15, 0.29, 0.19),
  shrub: lin(0.40, 0.42, 0.30),
  volcanic: lin(0.40, 0.37, 0.34),
  rock: lin(0.46, 0.41, 0.34),
  palm: lin(0.22, 0.40, 0.17),
  palmRow: lin(0.30, 0.44, 0.22),
  estate: lin(0.17, 0.32, 0.14), // oil palm estate (mature canopy)
  rice: [lin(0.45, 0.62, 0.24), lin(0.56, 0.66, 0.30), lin(0.38, 0.55, 0.30), lin(0.62, 0.62, 0.36)],
  cleared: lin(0.60, 0.46, 0.32),
  scrub: lin(0.36, 0.47, 0.23),
  airport: lin(0.42, 0.57, 0.28),
  city: lin(0.44, 0.43, 0.41),
  lake: lin(0.10, 0.22, 0.30),
  // Java land cover
  kampung: [
    lin(0.62, 0.63, 0.63),
    lin(0.55, 0.56, 0.57),
    lin(0.60, 0.33, 0.26),
    lin(0.36, 0.48, 0.52),
    lin(0.74, 0.72, 0.68)
  ], // zinc, zinc, red, teal, cream
  roof: [lin(0.55, 0.30, 0.22), lin(0.62, 0.36, 0.26), lin(0.48, 0.27, 0.21), lin(0.58, 0.58, 0.57)], // clay tiles, a few zinc roofs
  garden: lin(0.13, 0.27, 0.11), // pekarangan: the dense home-garden canopy around village houses
  tegal: lin(0.52, 0.52, 0.30), // dry fields and sugar cane
  teak: lin(0.34, 0.36, 0.20),
  terrace: lin(0.40, 0.48, 0.24), // vegetable terraces on the volcano slopes
  karst: lin(0.54, 0.51, 0.39), // Gunung Kidul limestone hills
  tambak: lin(0.30, 0.40, 0.37), // fish ponds
  blackSand: lin(0.32, 0.31, 0.29),
  // the North Sulawesi archipelago (Bunaken, Sangihe, Siau, Talaud, Miangas): white coral
  // sand, a turquoise lagoon over the reef flat, the reef crest with dark coral heads, then the drop-off to deep water
  coralSand: lin(0.90, 0.87, 0.74),
  lagoonIn: lin(0.42, 0.80, 0.76),
  lagoon: lin(0.13, 0.62, 0.66),
  reefCrest: lin(0.47, 0.66, 0.58),
  coral: lin(0.24, 0.36, 0.33),
  dropOff: lin(0.07, 0.36, 0.52),
  seaEdge: lin(0.165, 0.435, 0.584), // the sea plane's colour (world.js waterMat 0x2a6f95): the reef fades into it
};
const CELL = 1000; // relief grid: 1 km (west sheet)
const EAST_CELL = 2000; // the east sheet, 2 km (its relief is all measured heights, so the grid only carries the coast distance and the towns)
// the line between the two sheets (111.9°E)
export const SEAM_X = WEST.x1;
const FINE_CELL = 100, FINE_TILE = 64, FINE_PAD = 16; // detailed coast: 100 m cells, 6.4 km tiles, 1.6 km margin

// the grid work shared by the two sheets of the map: rasterising the coast, the signed coast distance, the detailed
// coast tiles, town weights and the bilinear sampling. this.C = cell size in metres.
class MapGrid {
  // ---------------------------------------------------------------- grids
  gx(x) { return (x - this.X0) / this.C; }
  gz(z) { return (z - this.Z0) / this.C; }

  // even-odd scanline fill of polygons given in [lat, lon] into a grid (value v)
  fillPolys(rings, grid, v) {
    const W = this.W, H = this.H, rows = new Map();
    for (const ring of rings) {
      const n = ring.length;
      for (let k = 0; k < n; k++) {
        const p = ring[k], q = ring[(k + 1) % n];
        const a = project(p[0], p[1]), b = project(q[0], q[1]);
        const ay = this.gz(a.z), by = this.gz(b.z);
        if (ay === by) continue;
        const ax = this.gx(a.x), bx = this.gx(b.x);
        const y0 = Math.max(0, Math.ceil(Math.min(ay, by))),
          y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by)) - 1);
        for (let j = y0; j <= y1; j++) {
          const t = (j - ay) / (by - ay);
          let l = rows.get(j);
          if (!l) rows.set(j, (l = []));
          l.push(ax + (bx - ax) * t);
        }
      }
    }
    for (const [j, xs] of rows) {
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil(xs[k])), i1 = Math.min(W - 1, Math.ceil(xs[k + 1]) - 1);
        for (let i = i0; i <= i1; i++) grid[j * W + i] = v;
      }
    }
  }

  buildMask(coast) {
    this.land = new Uint8Array(this.W * this.H);
    // coast rings are [lon, lat]; flip to [lat, lon]
    const rings = coast.land.map((a) => decodeRing(a, coast.q).map(([lon, lat]) => [lat, lon]));
    this.fillPolys(rings, this.land, 1);
  }

  // signed distance to the coast in km (+ land, − sea), two-pass chamfer transform
  buildDistance() {
    for (const _ of this.distanceSteps());
  }
  *distanceSteps() {
    // yields every few rows, so the east sheet can build over several frames
    const W = this.W, H = this.H, N = W * H, INF = 1e9, km = this.C / 1000;
    const dl = new Float32Array(N), ds = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const l = this.land[k];
      dl[k] = l ? INF : 0;
      ds[k] = l ? 0 : INF;
    }
    const D = Math.SQRT2;
    for (const d of [dl, ds]) {
      for (let j = 0; j < H; j++) {
        if (j % 64 === 63) yield;
        for (let i = 0; i < W; i++) {
          const k = j * W + i;
          let v = d[k];
          if (v === 0) continue;
          if (i > 0) v = Math.min(v, d[k - 1] + 1);
          if (j > 0) {
            v = Math.min(v, d[k - W] + 1);
            if (i > 0) v = Math.min(v, d[k - W - 1] + D);
            if (i < W - 1) v = Math.min(v, d[k - W + 1] + D);
          }
          d[k] = v;
        }
      }
      for (let j = H - 1; j >= 0; j--) {
        if (j % 64 === 0) yield;
        for (let i = W - 1; i >= 0; i--) {
          const k = j * W + i;
          let v = d[k];
          if (v === 0) continue;
          if (i < W - 1) v = Math.min(v, d[k + 1] + 1);
          if (j < H - 1) {
            v = Math.min(v, d[k + W] + 1);
            if (i < W - 1) v = Math.min(v, d[k + W + 1] + D);
            if (i > 0) v = Math.min(v, d[k + W - 1] + D);
          }
          d[k] = v;
        }
      }
    }
    // stored in 0.1 km steps (Int16) to keep the grids small (~25 MB for the whole region)
    const out = new Int16Array(N);
    for (let k = 0; k < N; k++)
      out[k] = Math.round(10 * km * (this.land[k] ? Math.min(dl[k], 2000 / km) - 0.5 : -(Math.min(ds[k], 2000 / km) - 0.5)));
    this.dist = out;
  }

  // the detailed coastline (OpenStreetMap, data/coast-detail.json) on a 100 m grid, kept only in 6.4 km
  // tiles the coast passes through. Each coastline segment marks its cells as shore, the cells just left of it as
  // land votes and just right as sea votes (OSM keeps the land on the left); the free cells of a tile are grouped
  // (4-connected) and each group takes the side with the most votes, or the 1 km mask's side when it has none.
  // A chamfer transform then gives the signed distance to the shore (25 m steps, ±3.2 km), which overrides the
  // 1 km distance near the coast (macro): the Johor Strait, Singapore's reclaimed land, Batam's bays.
  buildDetail(det) {
    this.fine = null;
    if (!det || !det.lines || !det.lines.length) return;
    const FC = FINE_CELL, T = FINE_TILE, P = FINE_PAD, TW = T + 2 * P;
    const NTX = Math.ceil((this.W * this.C) / (FC * T)), NTZ = Math.ceil((this.H * this.C) / (FC * T));
    const segs = new Map(); // tile → [ax, az, bx, bz, …] in fine cells
    const fx = (x) => (x - this.X0) / FC, fz = (z) => (z - this.Z0) / FC;
    for (const enc of det.lines) {
      const pts = decodeRing(enc, det.q).map(([lon, lat]) => {
        const p = project(lat, lon);
        return [fx(p.x), fz(p.z)];
      });
      for (let k = 0; k + 1 < pts.length; k++) {
        const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
        const t0x = Math.floor((Math.min(ax, bx) - P) / T), t1x = Math.floor((Math.max(ax, bx) + P) / T);
        const t0z = Math.floor((Math.min(az, bz) - P) / T), t1z = Math.floor((Math.max(az, bz) + P) / T);
        for (let tz = Math.max(0, t0z); tz <= Math.min(NTZ - 1, t1z); tz++)
          for (let tx = Math.max(0, t0x); tx <= Math.min(NTX - 1, t1x); tx++) {
            const key = tz * NTX + tx;
            let l = segs.get(key);
            if (!l) segs.set(key, (l = []));
            l.push(ax, az, bx, bz);
          }
      }
    }
    // no detailed tile where the added coast just stops (the edge of its box): the 1 km coastline serves there
    for (const [x, y] of det.open || []) {
      const p = project(y / det.q, x / det.q), ex = fx(p.x), ez = fz(p.z);
      for (let tz = Math.floor((ez - P) / T); tz <= Math.floor((ez + P) / T); tz++)
        for (let tx = Math.floor((ex - P) / T); tx <= Math.floor((ex + P) / T); tx++)
          if (tx >= 0 && tx < NTX) segs.delete(tz * NTX + tx);
    }
    const N = TW * TW,
      shore = new Uint8Array(N),
      lv = new Int16Array(N),
      sv = new Int16Array(N),
      comp = new Int32Array(N);
    const isLand = new Uint8Array(N),
      dl = new Float32Array(N),
      ds = new Float32Array(N),
      stack = new Int32Array(N),
      compLand = new Uint8Array(N);
    const tiles = new Map();
    for (const [key, L] of segs) {
      const tx = key % NTX, tz = (key - tx) / NTX, ox = tx * T - P, oz = tz * T - P;
      shore.fill(0);
      lv.fill(0);
      sv.fill(0);
      comp.fill(-1);
      const cell = (x, z) => {
        const i = Math.floor(x - ox), j = Math.floor(z - oz);
        return i >= 0 && j >= 0 && i < TW && j < TW ? j * TW + i : -1;
      };
      for (let s4 = 0; s4 < L.length; s4 += 4) {
        const ax = L[s4],
          az = L[s4 + 1],
          bx = L[s4 + 2],
          bz = L[s4 + 3],
          dx = bx - ax,
          dz = bz - az,
          len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        const nx = dz / len, nz = -dx / len; // left of the direction of travel (x east, z south) = the land side
        const steps = Math.ceil(len * 2) + 1;
        for (let k = 0; k <= steps; k++) {
          const px = ax + (dx * k) / steps, pz = az + (dz * k) / steps;
          const c = cell(px, pz);
          if (c >= 0) shore[c] = 1;
          const cl = cell(px + nx * 0.9, pz + nz * 0.9);
          if (cl >= 0) lv[cl]++;
          const cs = cell(px - nx * 0.9, pz - nz * 0.9);
          if (cs >= 0) sv[cs]++;
        }
      }
      // group the free cells, vote
      let nComp = 0;
      for (let k0 = 0; k0 < N; k0++) {
        if (shore[k0] || comp[k0] >= 0) continue;
        let sp = 0, votesL = 0, votesS = 0, sumI = 0, sumJ = 0, n = 0;
        stack[sp++] = k0;
        comp[k0] = nComp;
        while (sp) {
          const k = stack[--sp];
          if (!shore[k]) {
            votesL += lv[k];
            votesS += sv[k];
          }
          const i = k % TW, j = (k - i) / TW;
          sumI += i;
          sumJ += j;
          n++;
          if (i > 0 && !shore[k - 1] && comp[k - 1] < 0) {
            comp[k - 1] = nComp;
            stack[sp++] = k - 1;
          }
          if (i < TW - 1 && !shore[k + 1] && comp[k + 1] < 0) {
            comp[k + 1] = nComp;
            stack[sp++] = k + 1;
          }
          if (j > 0 && !shore[k - TW] && comp[k - TW] < 0) {
            comp[k - TW] = nComp;
            stack[sp++] = k - TW;
          }
          if (j < TW - 1 && !shore[k + TW] && comp[k + TW] < 0) {
            comp[k + TW] = nComp;
            stack[sp++] = k + TW;
          }
        }
        let land;
        if (votesL !== votesS) land = votesL > votesS;
        else {
          // no vote: the 1 km mask at the group's middle
          const gi = Math.round(((ox + sumI / n) * FC) / this.C),
            gj = Math.round(((oz + sumJ / n) * FC) / this.C);
          land = gi >= 0 && gj >= 0 && gi < this.W && gj < this.H ? !!this.land[gj * this.W + gi] : false;
        }
        compLand[nComp++] = land ? 1 : 0;
      }
      for (let k = 0; k < N; k++) isLand[k] = shore[k] ? 1 : compLand[comp[k]];
      // signed distance (cells), chamfer
      for (let k = 0; k < N; k++) {
        dl[k] = isLand[k] ? 1e9 : 0;
        ds[k] = isLand[k] ? 0 : 1e9;
      }
      const D2 = Math.SQRT2;
      for (const d of [dl, ds]) {
        for (let j = 0; j < TW; j++)
          for (let i = 0; i < TW; i++) {
            const k = j * TW + i;
            let v = d[k];
            if (v === 0) continue;
            if (i > 0) v = Math.min(v, d[k - 1] + 1);
            if (j > 0) {
              v = Math.min(v, d[k - TW] + 1);
              if (i > 0) v = Math.min(v, d[k - TW - 1] + D2);
              if (i < TW - 1) v = Math.min(v, d[k - TW + 1] + D2);
            }
            d[k] = v;
          }
        for (let j = TW - 1; j >= 0; j--)
          for (let i = TW - 1; i >= 0; i--) {
            const k = j * TW + i;
            let v = d[k];
            if (v === 0) continue;
            if (i < TW - 1) v = Math.min(v, d[k + 1] + 1);
            if (j < TW - 1) {
              v = Math.min(v, d[k + TW] + 1);
              if (i < TW - 1) v = Math.min(v, d[k + TW + 1] + D2);
              if (i > 0) v = Math.min(v, d[k + TW - 1] + D2);
            }
            d[k] = v;
          }
      }
      const out = new Int8Array(T * T);
      for (let j = 0; j < T; j++)
        for (let i = 0; i < T; i++) {
          const k = (j + P) * TW + (i + P);
          const m = isLand[k] ? (dl[k] - 0.5) * FC : -(ds[k] - 0.5) * FC; // metres
          out[j * T + i] = Math.max(-127, Math.min(127, Math.round(m / 25)));
        }
      tiles.set(key, out);
    }
    this.fine = { tiles, NTX, NTZ };
    this.fineTiles = tiles.size;
  }
  // signed distance to the detailed shore in km (+ land), or null outside the detailed tiles
  fineD(x, z) {
    const F = this.fine;
    if (!F) return null;
    const FC = FINE_CELL, T = FINE_TILE;
    const gx = (x - this.X0) / FC - 0.5, gz = (z - this.Z0) / FC - 0.5;
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
    const tx = Math.floor(i / T), tz = Math.floor(j / T);
    const t = F.tiles.get(tz * F.NTX + tx);
    if (!t) return null;
    const li = i - tx * T, lj = j - tz * T;
    if (li >= 0 && lj >= 0 && li < T - 1 && lj < T - 1) {
      // fast path: all four inside one tile
      const k = lj * T + li;
      return ((t[k] * (1 - u) + t[k + 1] * u) * (1 - v) + (t[k + T] * (1 - u) + t[k + T + 1] * u) * v) * 0.025;
    }
    const at = (ii, jj) => {
      const a = F.tiles.get(Math.floor(jj / T) * F.NTX + Math.floor(ii / T));
      return a
        ? a[(jj - Math.floor(jj / T) * T) * T + (ii - Math.floor(ii / T) * T)]
        : t[Math.min(T - 1, Math.max(0, lj)) * T + Math.min(T - 1, Math.max(0, li))];
    };
    return ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v)
      + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v) * 0.025;
  }

  // list: the towns of this sheet; built(x, z), optional: the satellite saw a built-up area there (east sheet)
  buildCities(list) {
    for (const _ of this.citySteps(list));
  }
  *citySteps(list, built = null) {
    const W = this.W, H = this.H;
    this.cityG = new Uint8Array(W * H); // city weight × 255
    this.cities = list.map(([lat, lon, r, name]) => {
      const p = project(lat, lon);
      return { x: p.x, z: p.z, r: r * 1000, name };
    });
    for (const c of this.cities) {
      yield;
      const cx = this.gx(c.x), cy = this.gz(c.z), R = c.r / this.C;
      for (let j = Math.max(0, Math.floor(cy - R)); j <= Math.min(H - 1, Math.ceil(cy + R)); j++) {
        for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(W - 1, Math.ceil(cx + R)); i++) {
          const d = Math.hypot(i - cx, j - cy) / R;
          const w = Math.round(255 * (1 - smoothstep(0.3, 1, d)));
          const k = j * W + i;
          if (w > this.cityG[k]
            && this.land[k]
            && (!built || d < 0.35 || built(this.X0 + i * this.C, this.Z0 + j * this.C)))
            this.cityG[k] = w;
        }
      }
    }
    // settled lowland belts (SETTLED, kampung villages) on the same 1 km grid
    this.settleG = new Uint8Array(W * H);
    yield;
    for (const [la1, lo1, la2, lo2, wkm] of SETTLED) {
      const a = project(la1, lo1), b = project(la2, lo2), Rw = (wkm * 1000) / this.C;
      const ax = this.gx(a.x),
        az = this.gz(a.z),
        bx = this.gx(b.x),
        bz = this.gz(b.z),
        L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      for (let j = Math.max(0, Math.floor(Math.min(az, bz) - Rw)); j <= Math.min(H - 1, Math.ceil(Math.max(az, bz) + Rw)); j++) {
        for (let i = Math.max(0, Math.floor(Math.min(ax, bx) - Rw)); i <= Math.min(W - 1, Math.ceil(Math.max(ax, bx) + Rw)); i++) {
          const t = clamp(((i - ax) * (bx - ax) + (j - az) * (bz - az)) / L2, 0, 1);
          const d = Math.hypot(i - (ax + t * (bx - ax)), j - (az + t * (bz - az))) / Rw;
          const w = Math.round(255 * (1 - smoothstep(0.55, 1, d)));
          const k = j * W + i;
          if (w > this.settleG[k] && this.land[k]) this.settleG[k] = w;
        }
      }
    }
    // the built-up areas of the real map (Natural Earth urban areas) on top of the town circles
    if (this.urban) {
      const tmp = new Uint8Array(W * H);
      const rings = this.urban.rings.map((a) => decodeRing(a, this.urban.q).map(([lon, lat]) => [lat, lon]));
      this.fillPolys(rings, tmp, 1);
      for (let j = 1; j < H - 1; j++)
        for (let i = 1; i < W - 1; i++) {
          const k = j * W + i;
          if (!this.land[k]) continue;
          const n = tmp[k - 1] + tmp[k + 1] + tmp[k - W] + tmp[k + W];
          const w = tmp[k] ? (n === 4 ? 215 : 170) : n ? 70 : 0; // soft edge one cell wide
          if (w > this.cityG[k]) this.cityG[k] = w;
        }
    }
  }

  // bilinear sample of the grids into this.S
  macro(x, z) {
    const S = this.S, W = this.W;
    let fx = (x - this.X0) / this.C, fz = (z - this.Z0) / this.C;
    if (fx < 0) fx = 0; else if (fx > W - 1.001) fx = W - 1.001;
    if (fz < 0) fz = 0; else if (fz > this.H - 1.001) fz = this.H - 1.001;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = j * W + i;
    const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
    const B = this.base, D = this.dist, L = this.lakeI, CG = this.cityG, LV = this.lakeLv;
    S.b = B[k] * w00 + B[k + 1] * w10 + B[k + W] * w01 + B[k + W + 1] * w11;
    S.d = (D[k] * w00 + D[k + 1] * w10 + D[k + W] * w01 + D[k + W + 1] * w11) * 0.1;
    S.lk = L[k] * w00 + L[k + 1] * w10 + L[k + W] * w01 + L[k + W + 1] * w11;
    S.lv = Math.max(LV[k], LV[k + 1], LV[k + W], LV[k + W + 1]);
    S.c = (CG[k] * w00 + CG[k + 1] * w10 + CG[k + W] * w01 + CG[k + W + 1] * w11) / 255;
    // the detailed shore wins near the coast; further out it keeps its side and the 1 km distance
    S.f = 0;
    if (this.fine) {
      const fd = this.fineD(x, z);
      if (fd !== null) {
        S.f = 1;
        const a = Math.abs(fd);
        if (a < 1.4) S.d = fd;
        else {
          const far = Math.sign(fd) === Math.sign(S.d) ? Math.max(Math.abs(S.d), 1.4) : 1.4;
          S.d = Math.sign(fd) * lerp(a, far, smoothstep(1.4, 2.4, a));
        }
      }
    }
    const SG = this.settleG;
    S.s = SG ? (SG[k] * w00 + SG[k + 1] * w10 + SG[k + W] * w01 + SG[k + W + 1] * w11) / 255 : 0;
    return S;
  }
}

// Terrain of the real region. A 1 km grid (land mask + coast distance from the Natural Earth
// coastline, relief rebuilt from the ranges/volcanoes/plateaus in region.js, lakes, cities) is
// sampled bilinearly and finished with noise detail. Shared by rendering, physics and the minimap.
export class TerrainField extends MapGrid {
  constructor(seed, airports, route, coast) {
    super();
    this.nA = createNoise2D(seed * 7 + 1);
    this.nB = createNoise2D(seed * 7 + 2);
    this.nC = createNoise2D(seed * 7 + 3);
    this.nD = createNoise2D(seed * 7 + 4);
    this.nE = createNoise2D(seed * 7 + 5);
    this.nF = createNoise2D(seed * 7 + 6);
    this.airports = airports;
    this.landcover = new Landcover(airports); // satellite land cover (whole map at 400 m, airports 20–40 m)
    this.lcSlots = new LandcoverSlots(this.landcover); // the shader side (world texture, nearest airport canvases)
    this.dem = sharedDem(); // measured terrain heights (whole map 400 m, WIEE 100 m)
    this.apQuick = airports.map((ap) => ({
      ap,
      x: ap.x,
      z: ap.z,
      r2: (Math.max(ap.L2, ap.flatR) + 31500) ** 2,
      f2: (ap.flatR + 300) ** 2
    }));
    this.initRoutes(route);
    this.urban = coast && coast.urban ? coast.urban : null;
    this.C = CELL;
    this.X0 = WEST.x0;
    this.Z0 = WEST.z0;
    this.W = Math.ceil((WEST.x1 - WEST.x0) / CELL) + 1 + 20; // 20 km past the seam, so a coast just east of it counts
    this.H = Math.ceil((WEST.z1 - WEST.z0) / CELL) + 1;
    this.coast = coast;
    this.east = null; // the east sheet (loadEast)
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    this.buildMask(coast);
    this.buildDistance();
    this.buildDetail(coast && coast.detail);
    this.buildLakes();
    this.shoreLakes = ((coast && coast.lakesWest) || []).map((L) => new ShoreLake(L));
    this.landcover.shoreLakes = this.shoreLakes;
    this.shoreWest = this.shoreLakes.filter((L) => L.x0 < SEAM_X);
    this.shoreEast = this.shoreLakes.filter((L) => L.x0 >= SEAM_X);
    this.corridor = new CorridorMap(); // roads, railways and big buildings of Bekasi to Bandung and of Bali
    this.buildRelief();
    this.buildCities([...CITIES, ...CITIES_NORTH]);
    this.land = null; // only needed while building
    this.buildMs = Math.round((typeof performance !== 'undefined' ? performance : Date).now() - t0);
    this.S = { b: 0, d: 0, lk: 0, lv: 0, c: 0, s: 0, f: 0, sl: null, sd: 0 };
  }

  // ---------------------------------------------------------------- route corridors
  // Planned route profiles keep the terrain below them (only the low parts matter: the highest
  // summit is 3,805 m, so segments that stay above 4,500 m are skipped; not on the east sheet, Papua reaches 4,884 m).
  initRoutes(route) {
    const lines = Array.isArray(route[0]) ? route : [route];
    this.segs = [];
    for (const L of lines)
      for (let i = 0; i < L.length - 1; i++)
        if ((Math.min(L[i].alt, L[i + 1].alt) < 4500 || Math.max(L[i].x, L[i + 1].x) > SEAM_X))
          this.segs.push([L[i], L[i + 1]]);
    this.cell = 6000;
    this.reach = 12000;
    this.grid = new Map();
    for (const sg of this.segs) {
      const [a, b] = sg;
      const x0 = Math.floor((Math.min(a.x, b.x) - this.reach) / this.cell),
        x1 = Math.floor((Math.max(a.x, b.x) + this.reach) / this.cell);
      const z0 = Math.floor((Math.min(a.z, b.z) - this.reach) / this.cell),
        z1 = Math.floor((Math.max(a.z, b.z) + this.reach) / this.cell);
      for (let i = x0; i <= x1; i++)
        for (let j = z0; j <= z1; j++) {
          // skip cells far from the segment itself
          const cx = (i + 0.5) * this.cell, cz = (j + 0.5) * this.cell;
          if (segDist(cx, cz, a, b) > this.reach + this.cell) continue;
          const k = i * 65536 + j;
          let l = this.grid.get(k);
          if (!l) this.grid.set(k, (l = []));
          l.push(sg);
        }
    }
  }

  routeInfo(x, z) {
    let best = 1e18, alt = 9000;
    const list = this.grid.get(Math.floor(x / this.cell) * 65536 + Math.floor(z / this.cell));
    if (!list) return null;
    for (const [a, b] of list) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const L2 = dx * dx + dz * dz || 1;
      let t = ((x - a.x) * dx + (z - a.z) * dz) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + dx * t - x, pz = a.z + dz * t - z;
      const d2 = px * px + pz * pz;
      if (d2 < best) {
        best = d2;
        alt = a.alt + (b.alt - a.alt) * t;
      }
    }
    return { d: Math.min(this.reach, Math.sqrt(best)), alt };
  }

  buildLakes() {
    const W = this.W, H = this.H, N = W * H;
    this.lakeI = new Uint8Array(N); // 1 inside a lake
    this.lakeLv = new Uint16Array(N); // lake level (m), dilated ~3 km around the shore (keeps the rim above the water)
    this.lakes = [];
    const tmp = new Uint8Array(N);
    LAKES.forEach((L, li) => {
      let poly = L.poly;
      if (L.ellipse) {
        const [lat, lon, ra, rb, rot] = L.ellipse, c = project(lat, lon), r = rot * Math.PI / 180;
        poly = [];
        for (let k = 0; k < 28; k++) {
          const a = (k / 28) * Math.PI * 2, u = Math.cos(a) * ra * 1000, v = Math.sin(a) * rb * 1000;
          const x = c.x + Math.sin(r) * u + Math.cos(r) * v, z = c.z - Math.cos(r) * u + Math.sin(r) * v;
          poly.push([LAT0 - z / M_PER_DEG_LAT, LON0 + x / M_PER_DEG_LON]);
        }
      }
      tmp.fill(0);
      this.fillPolys([poly, ...(L.holes || [])], tmp, 1);
      let i0 = W, i1 = 0, j0 = H, j1 = 0;
      for (let k = 0; k < N; k++)
        if (tmp[k]) {
          this.lakeI[k] = 1;
          const i = k % W, j = (k / W) | 0;
          i0 = Math.min(i0, i);
          i1 = Math.max(i1, i);
          j0 = Math.min(j0, j);
          j1 = Math.max(j1, j);
        }
      const R = 3;
      for (let j = Math.max(0, j0 - R); j <= Math.min(H - 1, j1 + R); j++)
        for (let i = Math.max(0, i0 - R); i <= Math.min(W - 1, i1 + R); i++) {
          let hit = false;
          for (let b = -R; b <= R && !hit; b++)
            for (let a = -R; a <= R; a++) {
              const ii = i + a, jj = j + b;
              if (ii >= 0 && jj >= 0 && ii < W && jj < H && tmp[jj * W + ii]) {
                hit = true;
                break;
              }
            }
          if (hit) this.lakeLv[j * W + i] = Math.max(this.lakeLv[j * W + i], L.level);
        }
      const toW = (ring) => ring.map(([lat, lon]) => project(lat, lon));
      this.lakes.push({ name: L.name, level: L.level, poly: toW(poly), holes: (L.holes || []).map(toW) });
    });
  }

  buildRelief() {
    const W = this.W, H = this.H, N = W * H;
    const mtn = new Float32Array(N);
    const G = (lat, lon) => {
      const p = project(lat, lon);
      return [this.gx(p.x), this.gz(p.z)];
    };
    // spines
    for (const spine of SPINES) {
      for (let s = 0; s < spine.length - 1; s++) {
        const [la0, lo0, c0, w0] = spine[s], [la1, lo1, c1, w1] = spine[s + 1];
        const [ax, ay] = G(la0, lo0), [bx, by] = G(la1, lo1);
        const R = Math.max(w0, w1) * 2.4;
        const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - R)),
          i1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + R));
        const j0 = Math.max(0, Math.floor(Math.min(ay, by) - R)),
          j1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + R));
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            let t = ((i - ax) * dx + (j - ay) * dy) / L2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const d = Math.hypot(ax + dx * t - i, ay + dy * t - j);
            const w = w0 + (w1 - w0) * t;
            if (d > w * 2.4) continue;
            const crest = c0 + (c1 - c0) * t;
            const q = d / w;
            const v = Math.max(crest * Math.exp(-2.4 * q * q), 230 * (1 - smoothstep(0.6, 2.3, q)));
            const k = j * W + i;
            if (v > mtn[k]) mtn[k] = v;
          }
      }
    }
    // plateaus
    for (const [lat, lon, h, ra, rb, rot] of PLATEAUS) {
      const [cx, cy] = G(lat, lon), r = rot * Math.PI / 180, fx = Math.sin(r), fy = -Math.cos(r);
      const R = ra * 1.2;
      for (let j = Math.max(0, Math.floor(cy - R)); j <= Math.min(H - 1, Math.ceil(cy + R)); j++) {
        for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(W - 1, Math.ceil(cx + R)); i++) {
          const px = i - cx, py = j - cy, u = px * fx + py * fy, v = px * -fy + py * fx;
          const q = Math.hypot(u / ra, v / rb);
          if (q > 1.15) continue;
          const val = h * (1 - smoothstep(0.72, 1.15, q));
          const k = j * W + i;
          if (val > mtn[k]) mtn[k] = val;
        }
      }
    }
    // volcanoes / summits
    for (const [lat, lon, h, r] of PEAKS) {
      const [cx, cy] = G(lat, lon);
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(H - 1, Math.ceil(cy + r)); j++) {
        for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(W - 1, Math.ceil(cx + r)); i++) {
          const d = Math.hypot(i - cx, j - cy);
          if (d >= r) continue;
          const val = h * Math.pow(1 - d / r, 1.55);
          const k = j * W + i;
          if (val > mtn[k]) mtn[k] = val;
        }
      }
    }
    // combine: lowlands rise slowly inland (east Sumatra is swamp and plantation only a few metres
    // above the sea, 100 km from the coast), relief fades out toward the shore (coastal plains), shallow seas
    const base = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const d = this.dist[k] / 10;
      if (d > 0) base[k] = 2 + 26 * (1 - Math.exp(-d / 35)) + mtn[k] * smoothstep(0, 14, d);
      else base[k] = -(6 + Math.min(110, -d * 2.2));
    }
    this.base = base;
  }

  macro(x, z) {
    const far = farAt(x, z);
    if (far) {
      // an airport off the map: flat land well inland; the measured heights and the satellite ground do the rest
      const S = this.S;
      // (Hong Kong has a sea: src/far-coast.js)
      S.d = far.sea ? farShore(far.id, x, z) : 60;
      S.b = S.d < 0 ? -(6 + Math.min(40, -S.d * 8)) : far.h;
      S.lk = S.lv = S.c = S.s = S.sd = 0;
      S.f = far.sea ? 2 : 0; // 2: the shore line alone tells land from sea, not the satellite picture

      S.sl = null;
      return S;
    }
    const east = x > SEAM_X && this.east;
    const S = east ? this.east.macro(x, z) : super.macro(x, z);
    // the lakes with an exact shore (src/lakes.js): S.sl the lake, S.sd the metres to its shore (+ on the water)
    S.sl = null;
    for (const L of east ? this.shoreEast : this.shoreWest) {
      const d = L.dist(x, z);
      if (d > -L.reach + 1) {
        S.sl = L;
        S.sd = d;
        S.lk = d > 0 ? 1 : 0;
        S.lv = L.level;
        break;
      }
    }
    return S;
  }

  // the east sheet (Borneo, Sulawesi, Maluku, Papua): its measured heights, satellite ground and 2 km grid. Nothing
  // of it exists until world.js asks for it (the camera within 250 km, World.stepEast), so the start-up and the flights
  // over the west sheet do not pay for it. A generator: each step is a few milliseconds, but for the two unpackings.
  *loadEast() {
    if (this.east) return;
    yield* this.dem.eastSteps();
    this.landcover.enableEast();
    yield;
    yield* this.lcSlots.eastSteps();
    yield;
    const G = new EastGrid(this);
    yield* G.build(this.coast, this.dem, this.landcover);
    if (this.east) return; // ensureEast() finished it meanwhile
    this.east = G;
    this.lakes.push(...G.lakes);
    this.cities.push(...G.cities);
  }
  ensureEast() {
    for (const _ of this.loadEast());
    return this.east;
  } // all at once

  fbm(n, x, z, oct) {
    let a = 1, f = 1, s = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      s += a * n(x * f, z * f);
      norm += a;
      a *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  }

  // Cheap height from the 1 km grid only (minimap overview, far terrain at cruise).
  coarseHeight(x, z) {
    const S = this.macro(x, z);
    let h = S.b;
    // measured heights first (sea: under the water), then the detailed coastline, as in natural()
    const dm = this.dem.list.length ? this.dem.at(x, z) : null;
    const wet = !!dm && dm.h < 1.5 && S.f < 2 && this.landcover.any && this.landcover.water(x, z); // as natural()
    if (dm && dm.h < 1.5 && S.d > 0.3 && !wet)
      dm.h = 1.5 + 2 * smoothstep(0.3, 2, S.d); // low flat ground inland
    if (dm) h = dm.h > 0 ? lerp(h, dm.h, dm.w) : lerp(h, Math.min(h, dm.h), dm.w);
    if (S.f && !wet)
      h = S.d < 0
        ? Math.min(h, -1.2 - 10 * smoothstep(0, 0.8, -S.d))
        : Math.max(h, 1.2 + 2.5 * smoothstep(0, 0.25, S.d));
    if (S.sl)
      h = Math.max(S.sl.level - 15, S.sl.ground(h, S.sd)); // a shallow bed: the far terrain's 3 km triangles
    else if (S.lv > 0) {
      if (h < S.lv + 12) h = S.lv + 12;
      if (S.lk > 0.01) h = lerp(h, S.lv - 15, smoothstep(0.3, 0.6, S.lk));
    }
    return h;
  }

  natural(x, z) {
    const S = this.macro(x, z);
    const b = S.b, d = S.d;
    if (d < -7) return b; // open sea
    const r = smoothstep(120, 1400, b);
    const hill = this.fbm(this.nB, x / 5200, z / 5200, 4);
    const rr = 1 - Math.abs(this.fbm(this.nC, x / 11000, z / 11000, 4));
    const hilly = smoothstep(0.55, 0.85, this.nD(x / 70000, z / 70000) * 0.5 + 0.5);
    const amp = (5 + 210 * hilly) * (1 - r) + 300 * r;
    let h = b + hill * amp + (rr * rr - 0.42) * 980 * r;
    // high ground gets cliffs and escarpments — partial terracing (steps of 120–260 m with a steep
    // riser) in the hills and mountains, varying from place to place
    const ck = smoothstep(160, 650, h) * smoothstep(-0.15, 0.35, this.nD(x / 23000 + 31.7, z / 23000 - 8.3));
    if (ck > 0.01) {
      const T = 120 + 140 * (0.5 + 0.5 * this.nC(x / 41000 + 5.1, z / 41000 + 2.7));
      const f = h / T, fl = Math.floor(f), fr = f - fl;
      h = lerp(h, (fl + smoothstep(0.6, 0.9, fr)) * T, 0.6 * ck);
    }
    // ragged shoreline at sub-kilometre scale
    h += this.fbm(this.nA, x / 2600, z / 2600, 3) * 9 * (1 - smoothstep(1.5, 5, Math.abs(d)));
    // land stays land away from the shoreline (small islands such as Batam or Bintan included)
    if (d > 0) {
      const floor = 2 - 9 * (1 - smoothstep(0.2, 1.6, d));
      if (h < floor) h = floor - 1.5 * (1 - Math.exp((h - floor) / 30));
    }
    // on the detailed coast the sea stays sea (straits narrower than the 1 km grid, e.g. Johor) and the
    // land comes up quickly (reclaimed land the 1 km grid lacks)
    if (S.f) {
      if (d < 0) {
        const ceil = -1.2 - 10 * smoothstep(0, 0.8, -d);
        if (h > ceil) h = ceil;
      }
      else {
        const fl = 1.2 + 2.5 * smoothstep(0, 0.25, d);
        if (h < fl) h = fl;
      }
    }
    // measured heights (whole map, 400 m, src/dem.js) replace the generated relief, with a little fine relief
    // on top (the 400 m grid is smooth); where they say sea the ground drops under the water. The detailed coastline
    // then still decides the shore.
    const dm = this.dem.list.length ? this.dem.at(x, z) : null;
    if (dm) {
      // the source stores low flat ground (swamps, deltas) as 0 m like the sea: inland of the coastline it is land,
      // unless the satellite saw water there too (then it is sea, whatever the 1 km coastline says: Singapore Strait)
      const wet = dm.h < 1.5 && S.f < 2 && this.landcover.any && this.landcover.water(x, z);
      if (dm.h < 1.5 && d > 0.3 && !wet) dm.h = 1.5 + 2 * smoothstep(0.3, 2, d);
      if (dm.h > 0) {
        const fine = this.fbm(this.nB, x / 1700, z / 1700, 3) * Math.min(45, 3 + dm.h * 0.02) * smoothstep(0, 30, dm.h) * (1 - 0.8 * dm.crisp);
        h = lerp(h, dm.h + fine, dm.w);
      } else
        h = lerp(h, Math.min(h, wet ? -3 : h, dm.h), dm.w);
      if (S.f && !wet) {
        if (d < 0) {
          const ceil = -1.2 - 10 * smoothstep(0, 0.8, -d);
          if (h > ceil) h = ceil;
        }
        else {
          const fl = 1.2 + 2.5 * smoothstep(0, 0.25, d);
          if (h < fl) h = fl;
        }
      }
    }
    // planned route profiles keep terrain below them
    // not over the measured Bandung relief (dem.js KEEP_RELIEF): there the profile near the
    // 742 m field pressed a 200 m trench along the runway's extension
    const ri = this.routeInfo(x, z);
    const keep = dm && dm.keep ? dm.keep : 0;
    if (ri && keep < 1) {
      const cap = Math.max(ri.alt - 330, 25) + smoothstep(1500, 6500, ri.d) * 4000;
      if (h > cap) h = lerp(cap + (h - cap) * 0.12, h, keep);
    }
    // lakes: rim above the water, flat bed below it
    if (S.sl) h = S.sl.ground(h, S.sd);
    else if (S.lv > 0) {
      if (h < S.lv + 12) h = S.lv + 12 + (h - S.lv - 12) * 0.15;
      if (S.lk > 0.01) h = lerp(h, S.lv - 18, smoothstep(0.3, 0.6, S.lk));
    }
    return h;
  }

  height(x, z) {
    let h = this.natural(x, z);
    for (const q of this.apQuick) {
      const dx = x - q.x, dz = z - q.z;
      if (dx * dx + dz * dz < q.r2) h = q.ap.shapeTerrain(x, z, h);
    }
    return h;
  }

  forest(x, z) {
    const S = this.macro(x, z);
    const n = this.fbm(this.nF, x / 3600, z / 3600, 3);
    // more forest in the hills, plantations and paddies in the lowlands
    let f = n + smoothstep(80, 500, S.b) * 0.35 - 0.05;
    const java = this.javaWeight(x, z), st = Math.max(java, S.s * 0.8);
    if (st > 0)
      f = lerp(f, Math.max(f - 0.25, this.villageWeight(x, z, st) * 0.6 - 0.1), st); // trees cluster round the villages
    return f;
  }

  cityWeight(x, z) { return this.macro(x, z).c; }

  // Java (east of the Sunda Strait, south of 5.9°S): densely settled, villages every kilometre or two
  javaWeight(x, z) {
    const lat = LAT0 - z / M_PER_DEG_LAT, lon = LON0 + x / M_PER_DEG_LON;
    return smoothstep(-5.88, -6.05, lat) * smoothstep(105.1, 105.3, lon) * (1 - smoothstep(115.75, 115.95, lon)); // Java and Bali, not the islands east of them
  }
  // kampung belts outside Java (0–1), North Sumatra's coast, the Peninsula's west coast, Johor, Batam
  settledWeight(x, z) { return this.macro(x, z).s; }
  // the village density: Java's, or the kampung belts' a little sparser
  settleDensity(x, z) {
    const S = this.macro(x, z);
    return Math.max(this.javaWeight(x, z), S.s * 0.8);
  }
  // village clusters (0–1): houses under a canopy of home-garden trees, much denser on Java
  villageWeight(x, z, java = this.javaWeight(x, z)) {
    const n = this.nE(x / 2600, z / 2600);
    return lerp(smoothstep(0.55, 0.75, n), smoothstep(0.3, 0.56, n), java);
  }

  waterAt(x, z) {
    const S = this.macro(x, z);
    return S.lk > 0.5 ? S.lv : S.d < 0 ? 0 : null;
  }

  nearAirport(x, z, margin) {
    for (const q of this.apQuick) {
      const dx = x - q.x, dz = z - q.z;
      if (dx * dx + dz * dz > q.f2 + margin * margin * 4) continue;
      const { a, b } = q.ap.toLocal(x, z);
      if (q.ap.inFlat(a, b, margin)) return q.ap;
    }
    return null;
  }

  inCorridor(x, z) {
    for (const q of this.apQuick) {
      const dx = x - q.x, dz = z - q.z;
      if (dx * dx + dz * dz > q.r2) continue;
      const { a, b } = q.ap.toLocal(x, z);
      if (q.ap.inCorridor(a, b)) return true;
    }
    return false;
  }

  latLon(x, z) { return unproject(x, z); }

  // oil palm estates: Sumatra's lowlands along the Malacca Strait (North Sumatra's east coast, Riau up
  // to Pekanbaru) — about 30 % of that land, in estates of 800 m × 800 m made of 100 m × 100 m blocks.
  // palmZone: 0–1 weight of the belt; palmEstate: the estate (800 m cell) is planted; palmBlock: a 100 m
  // block (indices bx = floor(x / 100), bz = floor(z / 100)) is planted.
  palmZone(x, z) {
    const lat = LAT0 - z / M_PER_DEG_LAT, lon = LON0 + x / M_PER_DEG_LON;
    if (lon < 95.5 || lon > 104.6 || lat < -3.2 || lat > 5.8) return 0;
    const below = 5.8 - (lon - 97) * 0.697 - lat; // degrees south-west of a line along the strait (Sumatra side)
    if (below <= 0.1) return 0;
    return smoothstep(0.1, 0.3, below) * (1 - smoothstep(2.3, 2.9, below));
  }
  palmEstate(x, z) {
    const ex = Math.floor(x / 800), ez = Math.floor(z / 800), cx = (ex + 0.5) * 800, cz = (ez + 0.5) * 800;
    const w = this.palmZone(cx, cz);
    if (w <= 0 || hash2(ex, ez, 41) > 0.31 * w)
      return false; // ≈ 30 % of the belt's lowland (the Medan paddy plain included)
    const h = this.height(cx, cz);
    return h > 2 && h < 160 && this.forest(cx, cz) < 0.35 && this.cityWeight(cx, cz) < 0.25;
  }
  // the airports with mapped estates (KUL), and the estate at a point
  palmAirport(x, z, margin = 0) {
    for (const q of this.apQuick)
      if (q.ap.palmsG && q.ap.palmsG.length && Math.hypot(x - q.x, z - q.z) < 9000 + margin)
        return q.ap;
    return null;
  }
  palmBlock(bx, bz) {
    const x = (bx + 0.5) * 100, z = (bz + 0.5) * 100;
    const pa = this.palmAirport(x, z);
    if (pa) {
      const l = pa.toLocal(x, z);
      return pa.palmAt(l.a, l.b);
    }
    if (!this.palmEstate(x, z) || hash2(bx, bz, 43) < 0.06)
      return false; // a few blocks: mill, housing, replanting
    const h = this.height(x, z), wa = this.waterAt(x, z);
    if (h < 2 || h > 170 || (wa !== null && h < wa + 3)) return false;
    return !this.nearAirport(x, z, 300) && !this.inCorridor(x, z) && this.cityWeight(x, z) < 0.3;
  }

  // rice paddies: Java's north coast, Lampung, the Medan plain; oil palm elsewhere in the lowlands
  riceWeight(x, z) {
    const lat = LAT0 - z / M_PER_DEG_LAT, lon = LON0 + x / M_PER_DEG_LON;
    const java = smoothstep(-5.55, -5.95, lat) * (1 - smoothstep(116.6, 117.2, lon));
    const medan = (1 - smoothstep(0.35, 0.75, Math.hypot(lat - 3.45, (lon - 98.95) * 0.8)));
    const malaya = smoothstep(2.4, 3.2, lat) * smoothstep(100.6, 100.9, lon) * (1 - smoothstep(101.3, 101.6, lon)) * 0.6;
    return Math.max(java, medan, malaya);
  }

  // linear-space colour for a terrain vertex
  // 0-1, the North Sulawesi archipelago box (Manado Bay to Miangas), where the coast gets
  // white coral sand and a fringing reef
  archipelago(x, z) {
    const lat = LAT0 - z / M_PER_DEG_LAT, lon = LON0 + x / M_PER_DEG_LON;
    if (lon > 96.9 && lon < 98.1)
      return 0.6 * smoothstep(0.42, 0.5, lat) * (1 - smoothstep(1.55, 1.62, lat)); // Nias and the Hinako islands, narrower reefs
    return smoothstep(0.35, 0.75, lat) * (1 - smoothstep(5.9, 6.2, lat)) * smoothstep(123.6, 124.0, lon) * (1 - smoothstep(127.3, 127.6, lon));
  }
  // The fringing reef of the archipelago: on the detailed coast, the sea within a few hundred metres of the shore is drawn
  // just above the water plane (src/chunks.js) in lagoon and reef colours; heights, physics and the sea test are unchanged.
  // Returns false outside the reef, else fills out with the colour.
  // returns the reef's drawn height (m), or false outside the reef
  reefColor(x, z, out) {
    const w = this.archipelago(x, z);
    if (w <= 0) return false;
    const S = this.macro(x, z);
    if (!S.f || S.d >= 0 || S.lk > 0.3) return false;
    const s = -S.d, n = this.nA(x / 2400 + 7.3, z / 2400 - 4.1) * 0.5 + 0.5;
    // exaggerated on purpose (the archipelago look): lagoon and reef 0.35-1.7 km wide, so they read from cruise height
    // and survive the coarser terrain grid there; the outer fifth fades into the sea plane's colour, without an edge
    const W = (0.35 + 1.1 * n * n + 0.25 * (this.nB(x / 700, z / 700) * 0.5 + 0.5)) * w;
    if (s > W + 1.6) return false;
    const t = s / W, mix = (a, b, k) => {
      out[0] = lerp(a[0], b[0], k);
      out[1] = lerp(a[1], b[1], k);
      out[2] = lerp(a[2], b[2], k);
    };
    if (t < 0.08) mix(C.coralSand, C.lagoonIn, smoothstep(0.01, 0.08, t));
    else if (t < 0.5) mix(C.lagoonIn, C.lagoon, smoothstep(0.08, 0.5, t));
    else if (t < 0.68) mix(C.lagoon, C.reefCrest, smoothstep(0.5, 0.68, t));
    else if (t < 0.85) mix(C.reefCrest, C.dropOff, smoothstep(0.68, 0.85, t));
    else
      mix(C.dropOff, C.seaEdge, smoothstep(0.85, 1, t)); // past the reef (t > 1): under the water plane
    // coral heads and sand channels in patches
    const p = this.nE(x / 160, z / 160);
    if (t > 0.3 && p > 0.35) {
      const k = smoothstep(0.35, 0.7, p) * 0.55 * smoothstep(0.3, 0.6, t) * (1 - smoothstep(0.7, 0.85, t));
      out[0] = lerp(out[0], C.coral[0], k);
      out[1] = lerp(out[1], C.coral[1], k);
      out[2] = lerp(out[2], C.coral[2], k);
    }
    else if (t < 0.7 && p < -0.45) {
      const k = smoothstep(-0.45, -0.75, p) * 0.5;
      out[0] = lerp(out[0], C.lagoonIn[0], k);
      out[1] = lerp(out[1], C.lagoonIn[1], k);
      out[2] = lerp(out[2], C.lagoonIn[2], k);
    }
    // the surface height to draw: a plane sloping 4 m/km through the water line at the reef crest (t 0.7), 1.5 m
    // above it inside to 6 m below outside, so the water line cuts every triangle at the crest (a smooth edge at any
    // grid spacing, not the vertex grid's steps); 1.6 km past the reef the sea floor takes over
    return clamp((0.7 * W - s) * 4, -6, 1.5);
  }
  // true when a reef can be inside the square (x0, z0, size): a sea tile next to the archipelago's coast is drawn
  reefNear(x0, z0, size) {
    if (this.archipelago(x0 + size / 2, z0 + size / 2) <= 0) return false;
    for (let j = 0; j <= 4; j++)
      for (let i = 0; i <= 4; i++) {
        const S = this.macro(x0 + (i / 4) * size, z0 + (j / 4) * size);
        if (S.f && S.d > -4.1) return true;
      }
    return false;
  }

  color(x, z, h, slope, out) {
    const S = this.macro(x, z);
    const d = S.d;
    let r, g, b;
    if (S.lk > 0.5 && S.lv > 0 && h < S.lv + 2) {
      out[0] = C.lake[0];
      out[1] = C.lake[1];
      out[2] = C.lake[2];
      return out;
    }
    if (h < 0.5) {
      const k = clamp(-h / 40, 0, 1);
      r = lerp(C.mud[0], 0.02, k);
      g = lerp(C.mud[1], 0.07, k);
      b = lerp(C.mud[2], 0.10, k);
      out[0] = r;
      out[1] = g;
      out[2] = b;
      return out;
    }
    const n = this.nE(x / 900, z / 900) * 0.5 + 0.5;
    r = lerp(C.rain[0], C.rain2[0], n);
    g = lerp(C.rain[1], C.rain2[1], n);
    b = lerp(C.rain[2], C.rain2[2], n);
    const ap = this.nearAirport(x, z, 150), far = farAt(x, z);
    if (far) {
      // an airport off the map: its own fields (or sand), mown along the pavement; the satellite ground goes over it below
      const L = FAR_LIN[far.id] || LC_LIN, on = ap && ap.isPaved(...Object.values(ap.toLocal(x, z)), 170),
        pc = L[on ? LC.AIRFIELD : far.id === 'DXB' ? LC.DRY : LC.GREEN], k = on ? ((Math.floor((x + z) / 40) & 1) ? 0.96 : 1.04) : 0.92 + 0.16 * n;
      r = pc[0] * k;
      g = pc[1] * k;
      b = pc[2] * k;
    } else if (ap && ap.isPaved(...Object.values(ap.toLocal(x, z)), 170)) {
      // mown grass along runways and taxiways
      const stripe = (Math.floor((x + z) / 40) & 1) ? 0.96 : 1.04;
      r = C.airport[0] * stripe;
      g = C.airport[1] * stripe;
      b = C.airport[2] * stripe;
    } else {
      const fo = this.forest(x, z);
      // lowland land use: paddies or oil palm blocks, some cleared land
      const lw = smoothstep(320, 120, h) * smoothstep(0.22, 0.02, fo) * (1 - smoothstep(0.25, 0.5, slope));
      if (lw > 0) {
        const rice = this.riceWeight(x, z);
        const wx = x + this.nE(z / 1800, x / 1800) * 160;
        const cx = Math.floor(wx / 520), cz = Math.floor(z / 440);
        const k = hash2(cx, cz, 11);
        let pc;
        if (k < rice) pc = C.rice[Math.floor(hash2(cx, cz, 5) * C.rice.length)];
        else if (k > 0.93) pc = C.cleared;
        else if (k > 0.86) pc = C.scrub;
        else if (k > 0.72 && this.javaWeight(x, z) > 0.5)
          pc = C.tegal; // Java: dry fields and cane between the paddies
        else pc = ((Math.floor(wx / 9) + Math.floor(z / 9)) & 1) && k > 0.4 ? C.palmRow : C.palm;
        if (this.palmEstate(x, z)) pc = C.estate; // estates read as one even, darker green
        r = lerp(r, pc[0], lw);
        g = lerp(g, pc[1], lw);
        b = lerp(b, pc[2], lw);
      }
      const java = this.javaWeight(x, z);
      if (java > 0 && h < 2200) {
        const lat = LAT0 - z / M_PER_DEG_LAT, lon = LON0 + x / M_PER_DEG_LON;
        // hills: teak, dry fields and vegetable terraces instead of unbroken forest (Java is mostly farmed)
        const hl = smoothstep(150, 450, h) * java;
        if (hl > 0) {
          const k = hash2(Math.floor(x / 380), Math.floor(z / 340), 21);
          const terr = smoothstep(700, 1100, h);
          const pc = k < 0.34 ? (terr > 0.5 ? C.terrace : C.tegal) : k < 0.62 ? C.teak : null;
          if (pc) {
            const m = hl * 0.75;
            r = lerp(r, pc[0], m);
            g = lerp(g, pc[1], m);
            b = lerp(b, pc[2], m);
          }
        }
        // Gunung Kidul and the southern karst: pale limestone, dry fields and teak
        const ka = java * smoothstep(-7.82, -7.92, lat) * smoothstep(110.3, 110.42, lon) * (1 - smoothstep(110.95, 111.15, lon)) * smoothstep(60, 160, h);
        if (ka > 0) {
          const k = hash2(Math.floor(x / 300), Math.floor(z / 300), 23),
            pc = k < 0.55 ? C.karst : k < 0.8 ? C.tegal : C.teak;
          r = lerp(r, pc[0], ka * 0.8);
          g = lerp(g, pc[1], ka * 0.8);
          b = lerp(b, pc[2], ka * 0.8);
        }
        // villages: tiled roofs scattered under home-garden trees
        const v = this.villageWeight(x, z, java) * java * (1 - smoothstep(900, 1500, h)) * (1 - smoothstep(0.35, 0.6, slope));
        if (v > 0.02) {
          const cx = Math.floor(x / 28), cz = Math.floor(z / 28), k = hash2(cx, cz, 31);
          const pc = k > 0.7 ? C.roof[Math.floor(hash2(cx, cz, 33) * C.roof.length)] : C.garden; // roofs show between the trees
          const m = v * 0.8;
          r = lerp(r, pc[0], m);
          g = lerp(g, pc[1], m);
          b = lerp(b, pc[2], m);
        }
      }
      // kampung villages outside Java: zinc and painted roofs under fruit trees and coconut palms
      const kp = S.s * (1 - java) * (1 - smoothstep(300, 600, h)) * (1 - smoothstep(0.35, 0.6, slope));
      if (kp > 0.02) {
        const v = this.villageWeight(x, z, kp * 0.8) * kp;
        if (v > 0.02) {
          const cx = Math.floor(x / 26), cz = Math.floor(z / 26), k = hash2(cx, cz, 37);
          const pc = k > 0.68 ? C.kampung[Math.floor(hash2(cx, cz, 39) * C.kampung.length)] : C.garden;
          const m = v * 0.75;
          r = lerp(r, pc[0], m);
          g = lerp(g, pc[1], m);
          b = lerp(b, pc[2], m);
        }
      }
      const city = S.c;
      if (city > 0) {
        const c = city * (0.55 + 0.25 * hash2(Math.floor(x / 90), Math.floor(z / 90), 3));
        r = lerp(r, C.city[0], c);
        g = lerp(g, C.city[1], c);
        b = lerp(b, C.city[2], c);
      }
      // mangroves and beaches on the shore
      const band = S.f ? 0.18 : 2.5; // the detailed coast has a narrow beach / mangrove fringe
      if (d < band && h < 9) {
        const m = smoothstep(9, 2, h) * (1 - smoothstep(band * 0.4, band, d));
        let pc = this.nA(x / 4000, z / 4000) > 0.1 ? C.mangrove : C.sand;
        if (this.archipelago(x, z) > 0.5)
          pc = this.nA(x / 4000, z / 4000) > 0.45 ? C.mangrove : C.coralSand; // coral beaches, a few mangrove bays
        const jv = this.javaWeight(x, z);
        if (jv > 0.5) {
          // Java: fish ponds (tambak) along the north coast, black volcanic sand on the south coast
          const lat = LAT0 - z / M_PER_DEG_LAT;
          const krakatau = lat > -6.22 && LON0 + x / M_PER_DEG_LON < 105.55; // volcanic sand there too
          const white = lat < -8.62 && LON0 + x / M_PER_DEG_LON > 114.9; // the south of Bali and Nusa Penida
          pc = white ? C.sand : lat < -7.4 || krakatau
            ? C.blackSand
            : hash2(Math.floor(x / 160), Math.floor(z / 120), 41) < 0.7 ? C.tambak : C.mangrove;
        }
        r = lerp(r, pc[0], m);
        g = lerp(g, pc[1], m);
        b = lerp(b, pc[2], m);
      }
    }
    // montane forest, then shrub and bare volcanic rock near the summits (no snow in the tropics)
    const mt = smoothstep(1400, 1900, h);
    r = lerp(r, C.montane[0], mt);
    g = lerp(g, C.montane[1], mt);
    b = lerp(b, C.montane[2], mt);
    const sh = smoothstep(2500, 2900, h);
    r = lerp(r, C.shrub[0], sh);
    g = lerp(g, C.shrub[1], sh);
    b = lerp(b, C.shrub[2], sh);
    const vo = smoothstep(2950, 3300, h);
    r = lerp(r, C.volcanic[0], vo);
    g = lerp(g, C.volcanic[1], vo);
    b = lerp(b, C.volcanic[2], vo);
    const rk = smoothstep(0.75, 1.35, slope);
    r = lerp(r, C.rock[0], rk);
    g = lerp(g, C.rock[1], rk);
    b = lerp(b, C.rock[2], rk);
    // the satellite land-cover classes decide (the airfield keeps its mown grass; above 1,800 m the
    // generated montane colours take over again)
    const lc = this.landcover.any ? this.landcover.at(x, z) : null;
    if (lc && lc.c && lc.c !== LC.AIRFIELD && !(ap && ap.isPaved(...Object.values(ap.toLocal(x, z)), 170))) {
      const pc = lc.L ? lc.L.lin[lc.c] : LC_LIN[lc.c],
        k = (0.94 + hash2(Math.floor(x / 60), Math.floor(z / 60), 17) * 0.12) * (lc.L && lc.L.tex ? TEX_K[lc.L.tex[lc.q]] ** 2.2 : 1),
        m = lc.e * (lc.world ? 1 - smoothstep(1800, 2600, h) : 1);
      r = lerp(r, pc[0] * k, m);
      g = lerp(g, pc[1] * k, m);
      b = lerp(b, pc[2] * k, m);
    }
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }

  // trees and houses follow the land-cover classes (whole map; the airports' finer grids first).
  // Returns null outside the grids (the generated rules apply), else { tree: probability, house: weight, big }
  landUse(x, z) {
    if (!this.landcover.any) return null;
    const lc = this.landcover.at(x, z);
    if (!lc || !lc.c || lc.e < hash2(Math.floor(x / 50), Math.floor(z / 50), 19)) return null;
    const c = lc.c;
    return {
      tree: c === LC.TREES ? 0.9 : c === LC.ROOFS ? 0.3 : c === LC.GREEN ? 0.05 : 0,
      house: c === LC.ROOFS ? 0.8 : c === LC.BUILT ? 0.6 : 0,
      big: c === LC.BUILT
    };
  }

  // cheaper colour from the grids only (minimap overview, far terrain)
  coarseColor(x, z, h, out) {
    const S = this.macro(x, z);
    if (S.lk > 0.5 && S.lv > 0) {
      out[0] = C.lake[0];
      out[1] = C.lake[1];
      out[2] = C.lake[2];
      return out;
    }
    if (h < 0.5) {
      const k = clamp(-h / 40, 0, 1);
      out[0] = lerp(C.mud[0], 0.02, k);
      out[1] = lerp(C.mud[1], 0.07, k);
      out[2] = lerp(C.mud[2], 0.10, k);
      return out;
    }
    const far = farAt(x, z);
    if (far) {
      const pc = (FAR_LIN[far.id] || LC_LIN)[far.id === 'DXB' ? LC.DRY : LC.GREEN], lc = this.landcover.any ? this.landcover.at(x, z) : null,
        q = lc && lc.c && lc.L ? lc.L.lin[lc.c] : pc;
      for (let i = 0; i < 3; i++) out[i] = q[i];
      return out;
    }
    const n = this.nE(x / 9000, z / 9000) * 0.5 + 0.5;
    let r = lerp(C.rain[0], C.rain2[0], n),
      g = lerp(C.rain[1], C.rain2[1], n),
      b = lerp(C.rain[2], C.rain2[2], n);
    const lw = smoothstep(300, 100, h) * 0.55;
    const rice = this.riceWeight(x, z);
    const pc = [
      lerp(C.palm[0], C.rice[0][0], rice),
      lerp(C.palm[1], C.rice[0][1], rice),
      lerp(C.palm[2], C.rice[0][2], rice)
    ];
    r = lerp(r, pc[0], lw);
    g = lerp(g, pc[1], lw);
    b = lerp(b, pc[2], lw);
    const java = this.javaWeight(x, z);
    if (java > 0 && h < 1500) {
      // overview of Java: village roofs and gardens, farmed hills, the pale karst
      const v = this.villageWeight(x, z, java) * java * (1 - smoothstep(900, 1500, h)) * 0.5;
      const vr = C.roof[0][0] * 0.3 + C.garden[0] * 0.7,
        vg = C.roof[0][1] * 0.3 + C.garden[1] * 0.7,
        vb = C.roof[0][2] * 0.3 + C.garden[2] * 0.7;
      r = lerp(r, vr, v);
      g = lerp(g, vg, v);
      b = lerp(b, vb, v);
      const hl = smoothstep(150, 450, h) * java * 0.45 * (0.25 + 0.75 * smoothstep(-0.35, 0.45, this.fbm(this.nE, x / 26000 + 3.1, z / 26000 - 7.7, 3))); // patchy, not a solid band
      r = lerp(r, C.tegal[0], hl);
      g = lerp(g, C.tegal[1], hl);
      b = lerp(b, C.tegal[2], hl);
      const lat = LAT0 - z / M_PER_DEG_LAT, lon = LON0 + x / M_PER_DEG_LON;
      const ka = java * smoothstep(-7.82, -7.92, lat) * smoothstep(110.3, 110.42, lon) * (1 - smoothstep(110.95, 111.15, lon)) * smoothstep(60, 160, h) * 0.6;
      r = lerp(r, C.karst[0], ka);
      g = lerp(g, C.karst[1], ka);
      b = lerp(b, C.karst[2], ka);
    }
    if (S.c > 0) {
      const c = S.c * 0.7;
      r = lerp(r, C.city[0], c);
      g = lerp(g, C.city[1], c);
      b = lerp(b, C.city[2], c);
    }
    const mt = smoothstep(1400, 1900, h);
    r = lerp(r, C.montane[0], mt);
    g = lerp(g, C.montane[1], mt);
    b = lerp(b, C.montane[2], mt);
    const sh = smoothstep(2500, 2900, h);
    r = lerp(r, C.shrub[0], sh);
    g = lerp(g, C.shrub[1], sh);
    b = lerp(b, C.shrub[2], sh);
    const vo = smoothstep(2950, 3300, h);
    r = lerp(r, C.volcanic[0], vo);
    g = lerp(g, C.volcanic[1], vo);
    b = lerp(b, C.volcanic[2], vo);
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }
}

// the east sheet's grid, 2 km. Land = the coastline polygons or a measured height above the sea (so the many small
// islands of Maluku count). Lakes are outlines traced from the satellite water (coast.lakes, tools/lakes-east.mjs), tested
// exactly at the point instead of on the grid: Lake Sentani lies beside Jayapura's airport.
class EastGrid extends MapGrid {
  constructor(field) {
    super();
    this.C = EAST_CELL;
    this.X0 = EAST.x0;
    this.Z0 = EAST.z0;
    this.W = Math.ceil((EAST.x1 - EAST.x0) / EAST_CELL) + 1;
    this.H = Math.ceil((EAST.z1 - EAST.z0) / EAST_CELL) + 1;
    this.S = field.S; // one sample object for both sheets
    this.urban = null;
  }
  *build(coast, dem, landcover) {
    const W = this.W, H = this.H, N = W * H, C = this.C;
    this.buildMask(coast);
    yield;
    const base = new Float32Array(N), hp = new Int16Array(N);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const d = dem.at(this.X0 + i * C, this.Z0 + j * C), k = j * W + i;
        hp[k] = d ? d.h : -30;
        if (hp[k] >= 1) this.land[k] = 1;
      }
      if (j % 16 === 15) yield;
    }
    yield* this.distanceSteps();
    this.buildDetail(coast.detail);
    yield;
    for (let k = 0; k < N; k++) {
      const d = this.dist[k] / 10;
      base[k] = d > 0 ? Math.max(2, hp[k]) : -(6 + Math.min(110, -d * 2.2));
    }
    this.base = base;
    this.lakeI = new Uint8Array(N);
    this.lakeLv = this.lakeI;
    const ll = (la, lo) => project(la, lo);
    this.lakes = (coast.lakes || []).map((L) => {
      const poly = L.poly.map(([la, lo]) => ll(la, lo)), xs = poly.map((p) => p.x), zs = poly.map((p) => p.z);
      return {
        name: L.name,
        level: L.level,
        poly,
        holes: (L.holes || []).map((h) => h.map(([la, lo]) => ll(la, lo))),
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        z0: Math.min(...zs),
        z1: Math.max(...zs),
        shore: 150
      };
    });
    const built = (x, z) => {
      const c = landcover.classAt(x, z);
      return c === LC.BUILT || c === LC.ROOFS;
    };
    yield;
    yield* this.citySteps(CITIES_EAST, built);
    this.land = null;
  }
  macro(x, z) {
    const S = super.macro(x, z);
    for (const L of this.lakes) {
      if (x < L.x0
        || x > L.x1
        || z < L.z0
        || z > L.z1
        || !inside(L.poly, x, z)
        || L.holes.some((h) => inside(h, x, z)))
        continue;
      S.lk = 1;
      S.lv = L.level;
      break;
    }
    return S;
  }
}
function inside(P, x, z) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if (P[i].z > z !== P[j].z > z && x < ((P[j].x - P[i].x) * (z - P[i].z)) / (P[j].z - P[i].z) + P[i].x)
      c = !c;
  return c;
}

function segDist(x, z, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
  let t = ((x - a.x) * dx + (z - a.z) * dz) / L2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
}
