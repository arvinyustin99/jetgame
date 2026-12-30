import * as THREE from 'three';
import { mulberry32, hash2, vnoise, smoothstep, DEG } from './util.js';

// the cumulonimbus of Cloudy weather. Where the towers stand (cbTile, shared by both looks), the ray-marched
// look (CbMarch) and the light shafts. The billboard look (?cb=puffs) is in weather.js.
//
// Ray march: one full-screen pass into a small target of its own, before the world pass. For each pixel it walks through
// the towers in view, nearest first, only inside each one's bounding cylinder, between base and top; empty air is skipped by the
// distance to the tower's envelope, and the walk ends when the transmittance is ~0. The result (colour, coverage,
// depth) is then drawn into the world pass as one quad with a dithered cut-out and its own depth, so terrain, low
// cloud, aircraft, airport lights and the waypoint boxes' stencil all treat it like any other cloud.
const FT = 0.3048;
export const ALTO_Y = 15500 * FT; // height of the altostratus (skylayers.js): what lies lower is in front of it, seen from below
const EARTH_R = 6371000;

// The requested look, in its own units.
export const CB = {
  baseFt: [10500, 12500], topFt: [46000, 52000], // condensation level and overshooting top
  pouch: 760, //               how far down the underside reaches while it fades out (m below the base; what one sees of it ends after 1,000-2,000 ft): hanging pouches, thinner and thinner
  collar: { base: 3000 * FT, fade: 330, out: 7000, cell: 3600 }, // cumulus congestus just round the foot: base of its own (m), how far that fades out downward, reach past the foot, spacing of the heads
  extinction: 0.1, //          per metre at full density (0.08–0.12): opaque within ~40 m
  scatter: { octaves: 3, a: 0.55, b: 0.13 }, // multiple scattering: octave i carries a^i of the light and sees b^i of the optical depth
  powder: 0.8, //              how much the creases and the thick interior darken (0 = off)
  silver: 2.1, //              forward-scattered light through thin edges (silver lining)
  // How often. 0.3 = 11-12 towers per 100,000 km2 (v2.0, the dark and monstrous Cloudy; 0.13 = about 6 before); above that the tiles fill up
  // and the count grows more slowly. Change this one number, then check with tools/test-cb-tiles.mjs and tools/perf/cloud-cover.mjs.
  frequency: 0.3,
  airportChance: 0.6, // that an airport of the flight has a tower 25-40 km away: more than the frequency gives any place (about 0.4), so most flights meet one early
  noise: { size: 64, worley: [4, 8, 16], tile: 14000, detailTile: 3300 }, // one baked 3D texture, read at two scales (m)
  steps: 72, lightSteps: 6, //  most steps along the view ray / toward the sun
  scale: 0.5, //               its target: at most this share of the canvas (and never finer than the world pass)
  rays: { strength: 0.2, cap: 0.45, samples: 24, g: 0.7 }, // light shafts: Mie phase (Henyey-Greenstein g)
};

// How far the horizon lies below the horizontal, seen from h metres up (degrees): 3.4° at 37,000 ft. A cloud at that height keeps
// the sun until the sun is that far down.
export const horizonDip = (h) => Math.acos(EARTH_R / (EARTH_R + Math.max(0, h))) / DEG;

// The weather pattern of a flight: 0 open sky ... 1 stormy, in areas some 200-600 km across. It sets how many towers there are and how much
// of the other layers (skylayers.js).
export const pattern = (x, z, seed) =>
  0.7 * vnoise(x / 330000, z / 330000, seed * 8 + 7) + 0.3 * vnoise(x / 140000, z / 140000, seed * 8 + 9);
export const WIND = 0.5; // where the upper wind blows to (rad from +x toward +z): anvils, cirrus and the fibres of the altostratus

// --------------------------------------------------------------------- forms
// Each form is one row; [min, max] is drawn for every tower. To add a form, add a row and put its number in CB_GROUPS (or, with giant: true,
// in CB_GIANTS).
//   R: radius of the trunk (m); prof: its width at the base, half way up and at the top (x R); lean: how far the top stands downwind (m)
//   Ra: half-length of the anvil along the wind (m; 0 = none), asp: its width / length, shift: its middle downwind of the top (x Ra),
//   thick: its thickness (m); dome: top above the anvil (m)
//   turrets: up to two more towers: [distance from the axis (x R), radius (x R), top (share of the height)]; row: true = in line with the wind,
//   one on each side; rough: size of the billows and of the bulges stacked up the trunk (x 1); highTop: use the upper part of the top range
export const CB_FORMS = [
  {
    id: 'tower',
    name: 'single tower, compact top',
    R: [4300, 5200],
    prof: [1.05, 0.86, 1.02],
    lean: [600, 1600],
    Ra: [0, 0],
    turrets: [[1.05, 0.55, 0.5]],
    rough: 1
  },
  {
    id: 'anvil',
    name: 'classic anvil',
    R: [4300, 5600],
    prof: [1.12, 0.93, 0.76],
    lean: [2000, 3200],
    Ra: [13000, 16500],
    asp: 0.78,
    shift: 0.4,
    thick: [3300, 3900],
    dome: 1400,
    turrets: [],
    rough: 1
  },
  {
    id: 'cluster',
    name: 'cluster of turrets',
    R: [3700, 4400],
    prof: [1.15, 0.95, 0.9],
    lean: [500, 1500],
    Ra: [0, 0],
    turrets: [[2.0, 0.84, 0.74], [1.85, 0.74, 0.5]],
    rough: 0.9
  },
  {
    id: 'massive',
    name: 'massive cell, overshooting dome',
    R: [6600, 7800],
    prof: [1.08, 1.0, 0.8],
    lean: [1200, 2200],
    Ra: [12000, 14500],
    asp: 0.88,
    shift: 0.35,
    thick: [3400, 4000],
    dome: 2500,
    turrets: [[1.05, 0.5, 0.42]],
    rough: 1.1
  },
  {
    id: 'leaning',
    name: 'slender, leaning',
    R: [3000, 3600],
    prof: [1.35, 0.9, 0.85],
    lean: [8000, 10500],
    Ra: [5500, 7500],
    asp: 0.7,
    shift: 0.4,
    thick: [2200, 2700],
    dome: 1200,
    turrets: [],
    rough: 0.8
  },
  {
    id: 'old',
    name: 'old cell, wide anvil, thin trunk',
    R: [3900, 4600],
    prof: [0.95, 0.58, 0.95],
    lean: [2600, 3800],
    Ra: [17000, 20000],
    asp: 0.72,
    shift: 0.4,
    thick: [3000, 3600],
    dome: 1100,
    turrets: [],
    rough: 1.15
  },
  {
    id: 'supercell',
    name: 'supercell',
    giant: true,
    R: [10800, 12200],
    prof: [1.02, 1.1, 0.8],
    lean: [1000, 1800],
    Ra: [20500, 22500],
    asp: 0.93,
    shift: 0.22,
    thick: [4200, 4800],
    dome: 3200,
    turrets: [[0.95, 0.42, 0.55], [0.95, 0.36, 0.36]],
    rough: 1.3,
    highTop: true
  },
  {
    id: 'complex',
    name: 'merged storm complex',
    giant: true,
    R: [7000, 7800],
    prof: [1.12, 1.0, 0.86],
    lean: [600, 1200],
    Ra: [23500, 25500],
    asp: 0.66,
    shift: 0.05,
    thick: [3400, 4000],
    dome: 3200,
    turrets: [[1.55, 0.88, 1.0], [1.55, 0.8, 0.95]],
    row: true,
    rough: 1.25,
    highTop: true
  },
];
// radius of the circle (round sx, sz) that holds a tower with its collar; q.rb, for the spacing of the towers, is without it
export const cbReach = (q) => q.cu ? Math.max(q.rb, Math.abs(q.off) + q.foot + CB.collar.out + 2500) : q.rb;
const BILLOW = 1900; // how far the billows can reach past the smooth shape (m)
// one tower of form f with its foot at x, z. All its anvils and lean follow one wind (it turns only a little from place to place), so neighbours stream the same way.
export function cbShape(x, z, seed, f) {
  const F = CB_FORMS[f], r = mulberry32(seed), pick = (a) => a[0] + r() * (a[1] - a[0]);
  const wind = WIND + (vnoise(x / 400000, z / 400000, 85) - 0.5) * 0.5 + (r() - 0.5) * 0.25,
    wx = Math.cos(wind),
    wz = Math.sin(wind);
  const t0 = CB.topFt[0] + (F.highTop ? 4000 : 500),
    top = (t0 + r() * (CB.topFt[1] - t0)) * FT,
    base = (CB.baseFt[0] + r() * (CB.baseFt[1] - CB.baseFt[0])) * FT;
  const q = {
    x,
    z,
    seed,
    form: f,
    giant: !!F.giant,
    wx,
    wz,
    top,
    base,
    R: pick(F.R),
    Ra: pick(F.Ra),
    lean: pick(F.lean),
    prof: F.prof.map((v) => v * (0.94 + r() * 0.12)),
    asp: (F.asp || 1) * (0.93 + r() * 0.12),
    rough: F.rough * (0.9 + r() * 0.2)
  };
  q.anvTop = q.Ra ? top - F.dome : top - q.R * q.prof[2];
  q.anvBase = q.Ra ? q.anvTop - pick(F.thick) : top;
  q.anvAt = q.Ra ? q.lean + F.shift * q.Ra : 0; // the anvil's middle, downwind of the foot
  const turn = r() * Math.PI * 2;
  q.turrets = F.turrets.map(([d, k, h], i) => {
    const a = F.row ? wind + i * Math.PI + (r() - 0.5) * 0.3 : turn + i * (2.4 + r()),
      D = d * q.R * (0.9 + r() * 0.2);
    return [
      Math.cos(a) * D,
      Math.sin(a) * D,
      k * q.R * (0.9 + r() * 0.2),
      base + (top - base) * Math.min(1, h * (0.92 + r() * 0.14))
    ];
  });
  // the bounding circle: parts as [downwind, across, radius]
  const pad = BILLOW * q.rough,
    w = q.R * (Math.max(...q.prof) + 0.07 * q.rough * q.rough) + pad,
    parts = [[0, 0, w], [q.lean, 0, w]];
  if (q.Ra) parts.push([q.anvAt, 0, q.Ra * 1.05 + 900]);
  for (const [tx, tz, tr] of q.turrets)
    for (const l of [0, q.lean]) parts.push([tx * wx + tz * wz + l, -tx * wz + tz * wx, tr + pad]);
  const lo = Math.min(...parts.map((p) => p[0] - p[2])), hi = Math.max(...parts.map((p) => p[0] + p[2]));
  q.off = (lo + hi) / 2;
  q.rb = Math.max(...parts.map((p) => Math.hypot(p[0] - q.off, p[1]) + p[2]));
  q.foot = Math.max(q.R * q.prof[0], ...q.turrets.map((t) => Math.hypot(t[0], t[1]) + t[2]));
  q.cu = CB.collar.base; // cu: base of the collar (0 = none; weather.js sets it over high ground)
  q.sx = x + wx * q.off;
  q.sz = z + wz * q.off;
  return q;
}
// is the point under the tower, a turret or the anvil?
export function cbCovers(q, x, z) {
  const dx = x - q.x, dz = z - q.z;
  if (dx * dx + dz * dz < q.R * q.R) return true;
  if (q.turrets.some(([a, b, r]) => (dx - a) ** 2 + (dz - b) ** 2 < r * r)) return true;
  if (!q.Ra) return false;
  const u = dx * q.wx + dz * q.wz - q.anvAt, v = (-dx * q.wz + dz * q.wx) / q.asp;
  return u * u + v * v < q.Ra * q.Ra;
}

// --------------------------------------------------------------------- where they stand: Wang tiles
// The map is covered with 90 km square tiles. Every tile edge has one of two colours, from a hash of the edge's place and the flight's seed,
// so the four edges of any tile are known at once and always the same: nothing is stored or filled in. The colour says WHOSE cloud may
// reach across that edge: the tile on one side may stand up to CROSS over it, the tile on the other side keeps CROSS + GAP away. So
// neighbours always fit, and the seams are neither empty nor crowded. Edges alone say nothing about diagonal neighbours: a tower's
// circle also keeps sqrt(2) x (its radius + GAP / 2) from the tile's corners, which is enough for two circles across a corner never to meet.
// The set: 16 edge combinations x 0-4 towers x 6 variants x 2 groups of forms, and 16 x 6 x 2 with one giant. Tiles that share an
// edge use different groups (chequerboard), so they never show the same form; a giant's eight neighbours never have one.
export const CB_TILE = 90000, CB_CROSS = 16000, CB_GAP = 3000, CB_MAX = 48;
export const CB_GROUPS = [[0, 3, 5], [1, 2, 4]], CB_GIANTS = [6, 7]; // indices into CB_FORMS (a group's forms take turns in a tile; WEIGHT: how often each comes first)
export const CB_COMMON = CB_FORMS.map((_, i) => i).filter((i) => !CB_FORMS[i].giant);
const WEIGHT = [0.7, 1.3, 0.5, 1.3, 0.5, 1.4, 1, 1], JIT = 2000, VARIANTS = 6, NTOW = 4;
const CB_MEAN = 3.85, CB_GIANT = 0.8; // per unit of frequency: towers per tile; the chance that a tile with room for a giant asks for one (of neighbours that ask, one gets it): 10 % of all towers at the shipped frequency
// the largest circle each form can need
export const CB_RMAX = CB_FORMS.map((_, f) => {
  let m = 0;
  for (let i = 0; i < 1500; i++) m = Math.max(m, cbShape(0, 0, i * 7919 + 1, f).rb);
  return m + 700;
});
const _set = new Map();
// tile content: circles { x, z (from the tile's corner), form }. mine: bits W, E, N, S = this tile may cross that edge. forms: tried in turn
export function cbTileContent(mine, n, variant, set) {
  const key = ((mine * 5 + n) * VARIANTS + variant) * 4 + set;
  let out = _set.get(key);
  if (out) return out;
  const forms = set < 2 ? CB_GROUPS[set] : [CB_GIANTS[set - 2]], F = forms.length;
  const rnd = mulberry32(key * 2654435 + 17),
    L = CB_TILE,
    lim = (bit) => (mine & bit ? CB_CROSS : -(CB_CROSS + CB_GAP));
  out = [];
  let first = 0, u = rnd() * forms.reduce((a, f) => a + WEIGHT[f], 0);
  while (first < F - 1 && u >= WEIGHT[forms[first]]) u -= WEIGHT[forms[first++]];
  for (let k = 0; k < n; k++)
    for (let t = 0; t < 900; t++) {
      const form = forms[(first + k + Math.floor(t / 300)) % F], R = CB_RMAX[form] + JIT; // if a form does not fit, the next one
      const x0 = Math.max(0, R - lim(1)),
        x1 = Math.min(L, L + lim(2) - R),
        z0 = Math.max(0, R - lim(4)),
        z1 = Math.min(L, L + lim(8) - R);
      if (x1 < x0 || z1 < z0) continue;
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0), c = Math.SQRT2 * (R + CB_GAP / 2);
      if (Math.min(
        Math.hypot(x, z),
        Math.hypot(L - x, z),
        Math.hypot(x, L - z),
        Math.hypot(L - x, L - z)
      ) < c)
        continue;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < CB_RMAX[o.form] + JIT + R + CB_GAP)) continue;
      out.push({ x, z, form });
      break;
    }
  _set.set(key, out);
  return out;
}
// edge colours: of the west edge and the north edge (h) of tile ix, iz; its east and south ones belong to the next tiles
export const cbEdge = (ix, iz, h, seed) => (hash2(ix, iz, seed * 8 + (h ? 2 : 1)) < 0.5 ? 0 : 1);
const cbMine = (ix, iz, seed) =>
  (cbEdge(ix, iz, false, seed) ? 0 : 1) | (cbEdge(ix + 1, iz, false, seed) ? 2 : 0) | (cbEdge(ix, iz, true, seed) ? 0 : 4) | (cbEdge(ix, iz + 1, true, seed) ? 8 : 0); // colour 1: the tile west (north) of the edge may cross it
// a tile asks for a giant with its own number, if its edges leave room for one
const cbAsk = (ix, iz, seed) => (cbTileContent(cbMine(ix, iz, seed), 1, 0, 2).length ? hash2(ix, iz, seed * 8 + 6) : 9);
export function cbTile(ix, iz, seed, freq = CB.frequency) {
  const mine = cbMine(ix, iz, seed),
    variant = Math.floor(hash2(ix, iz, seed * 8 + 4) * VARIANTS),
    rnd = mulberry32(Math.floor(hash2(ix, iz, seed * 8 + 5) * 1e9));
  let slots = null;
  const g = cbAsk(ix, iz, seed);
  if (g < freq * CB_GIANT) {
    let first = true; // the lowest number of the nine tiles gets it
    for (let b = -1; b <= 1 && first; b++)
      for (let a = -1; a <= 1 && first; a++)
        if ((a || b) && cbAsk(ix + a, iz + b, seed) <= g) first = false;
    if (first) {
      const f = rnd() < 0.5 ? 2 : 3;
      slots = cbTileContent(mine, 1, variant, f);
      if (!slots.length) slots = cbTileContent(mine, 1, variant, 5 - f);
      if (!slots.length) slots = null;
    }
  }
  if (!slots) {
    // how many: Poisson round the mean, which follows the weather pattern, so there are empty skies and now and then a group
    const mean = freq * CB_MEAN * (0.12 + 1.76 * smoothstep(0.25, 0.75, pattern((ix + 0.5) * CB_TILE, (iz + 0.5) * CB_TILE, seed)));
    let u = hash2(ix, iz, seed * 8 + 3), n = 0, p = Math.exp(-mean);
    while (n < NTOW && u >= p) {
      u -= p;
      n++;
      p *= mean / n;
    }
    slots = cbTileContent(mine, n, variant, (ix + iz) & 1);
  }
  const towers = slots.map((c) => {
    const s = Math.floor(rnd() * 1e9),
      a = rnd() * 6.2832,
      d = Math.sqrt(rnd()) * JIT,
      X = ix * CB_TILE + c.x + Math.cos(a) * d,
      Z = iz * CB_TILE + c.z + Math.sin(a) * d;
    const q = cbShape(X, Z, s, c.form); // the slot is where the middle of the bounding circle goes
    q.x -= q.wx * q.off;
    q.z -= q.wz * q.off;
    q.sx = X;
    q.sz = Z;
    return q;
  });
  return {
    ix,
    iz,
    edges: {
      W: cbEdge(ix, iz, false, seed),
      E: cbEdge(ix + 1, iz, false, seed),
      N: cbEdge(ix, iz, true, seed),
      S: cbEdge(ix, iz + 1, true, seed)
    },
    mine,
    variant,
    towers
  };
}

// --------------------------------------------------------------------- baked noise
// Tileable inverted Worley noise (1 at a cell's centre, 0 in the creases between cells: cauliflower), three
// frequencies in R, G, B and smooth value noise in A. 64³ RGBA8 = 1 MB, 1.2 MB with its mip levels.
export let _noise = null;
export const noiseTexture = () => _noise || (_noise = bakeNoise()); // also for the fields (cufields.js)
function bakeNoise() {
  const { size: N, worley } = CB.noise, out = new Uint8Array(N * N * N * 4), rnd = mulberry32(4711);
  worley.forEach((F, ch) => {
    const P = new Float32Array(F * F * F * 3);
    for (let i = 0; i < P.length; i++) P[i] = rnd();
    const s = N / F, D = new Float32Array(27), O = new Int32Array(27 * 3);
    for (let cz = 0; cz < F; cz++)
      for (let cy = 0; cy < F; cy++)
        for (let cx = 0; cx < F; cx++) {
          // the 27 feature points round this cell, in voxels from the cell's corner
          let n = 0;
          const Q = new Float32Array(81);
          for (let c = -1; c <= 1; c++)
            for (let b = -1; b <= 1; b++)
              for (let a = -1; a <= 1; a++) {
                const k = ((((cz + c + F) % F) * F + ((cy + b + F) % F)) * F + ((cx + a + F) % F)) * 3;
                Q[n++] = a + P[k];
                Q[n++] = b + P[k + 1];
                Q[n++] = c + P[k + 2];
              }
          for (let k = 0; k < s; k++)
            for (let j = 0; j < s; j++)
              for (let i = 0; i < s; i++) {
                const x = (i + 0.5) / s, y = (j + 0.5) / s, z = (k + 0.5) / s;
                let m = 9;
                for (let q = 0; q < 81; q += 3) {
                  const dx = Q[q] - x, dy = Q[q + 1] - y, dz = Q[q + 2] - z, d = dx * dx + dy * dy + dz * dz;
                  if (d < m) m = d;
                }
                out[(((cz * s + k) * N + cy * s + j) * N + cx * s + i) * 4 + ch] = 255 * Math.max(0, 1 - Math.sqrt(m));
              }
        }
  });
  const F = 4, V = new Float32Array(F * F * F);
  for (let i = 0; i < V.length; i++) V[i] = rnd();
  const S = (t) => t * t * (3 - 2 * t),
    at = (x, y, z) => V[((z % F) * F + (y % F)) * F + (x % F)],
    L = (a, b, t) => a + (b - a) * t;
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const X = x / N * F,
          Y = y / N * F,
          Z = z / N * F,
          i = X | 0,
          j = Y | 0,
          k = Z | 0,
          u = S(X - i),
          v = S(Y - j),
          w = S(Z - k);
        out[((z * N + y) * N + x) * 4 + 3] = 255 * L(
          L(L(at(i, j, k), at(i + 1, j, k), u), L(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
          L(
            L(at(i, j, k + 1), at(i + 1, j, k + 1), u),
            L(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u),
            v
          ),
          w
        );
      }
  const t = new THREE.Data3DTexture(out, N, N, N);
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export const BAYER = `float bayer(vec2 p){ p = mod(floor(p), 4.0); vec2 q = mod(p, 2.0), r = floor(p * 0.5);
  return ((q.x * 2.0 + q.y * 3.0 - q.x * q.y * 4.0) * 4.0 + r.x * 2.0 + r.y * 3.0 - r.x * r.y * 4.0 + 0.5) / 16.0; }`;
// sunlight at height y with the sun uSunE radians above the horizontal: gone once the sun is below that point's own horizon, reddening before
export const SUNLIGHT = `float overHorizon(float y){ return uSunE + sqrt(2.0 * max(y, 0.0) / ${EARTH_R.toFixed(1)}); } // dip = acos(R / (R + y)) ~ sqrt(2y / R)
  vec3 sunAt(float y){ float e = overHorizon(y);
    return mix(vec3(1.0, 0.36, 0.16), uSun, smoothstep(0.0, 0.16, e)) * smoothstep(-0.006, 0.012, e); }`;

const NONE = [0, 0, 0, 0], NMAX = 24; // towers in view passed to the shader
const VERT = 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const VIEW = 'uniform vec3 uF; uniform vec3 uR; uniform vec3 uU; vec3 viewDir(vec2 uv){ vec2 p = uv * 2.0 - 1.0; return uF + p.x * uR + p.y * uU; }';

const MARCH = `precision highp float; precision highp sampler3D;
  layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oDep; in vec2 vUv;
  uniform sampler3D tNoise; uniform vec4 uA[${NMAX}]; uniform vec4 uB[${NMAX}]; uniform vec4 uC[${NMAX}]; uniform vec4 uD[${NMAX}]; uniform vec4 uE[${NMAX}]; uniform vec4 uG[${NMAX}]; uniform vec4 uH[${NMAX}]; uniform vec4 uK[${NMAX}]; uniform int uN;
  uniform float uCamY; uniform vec3 uL; uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uAmbT; uniform vec3 uAmbB; uniform float uSunE; uniform float uDirect;
  uniform vec3 uFog; uniform vec4 uHaze; uniform float uPix; uniform float uLogF; uniform float uFwd;
  uniform sampler2D tFront; uniform float uFront; // the thick cloud of cufields.js, already drawn, when it lies before the towers (seen from below)
  uniform int uSteps; uniform int uLSteps; uniform float uMs; uniform float uPow; uniform float uSil; uniform float uSigma;
  ${VIEW} ${BAYER} ${SUNLIGHT}
  // the tower being walked through. A: axis x, z (from the camera), base, top; B: trunk radius, anvil radius, wind x, z; C: noise offset, circle's
  // offset downwind, anvil base, anvil top; D: lean, trunk width at the base, half way, top; E, G: turrets (x, z, radius, top; radius 0 = none);
  // H: bounding radius, billow size, anvil width / length, anvil's middle downwind. One set of formulas draws every form.
  // K: the collar of congestus: base (0 = none), reach past the foot
  vec4 A, B, C, D, E, G, H, K; float veil, deep, col, trunk; // set by cloud(): how far below the solid cloud (m), the share of the density left there, 1 in the collar, distance to the tower without its collar
  float turret(vec2 q, float y, vec4 t){ return length(vec2(length(q - t.xy), max(y - t.w + t.z, 0.0))) - t.z; }
  float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
  // cumulus congestus along the foot of the tower: heads on a jittered grid. Against the tower they stand taller than its base, outward they
  // get lower and fewer, as in a flanking line. s: distance from the outline of the foot
  float foot(vec2 q){ float d = length(q) - B.x * D.y; if (E.z > 0.0) d = min(d, length(q - E.xy) - E.z); if (G.z > 0.0) d = min(d, length(q - G.xy) - G.z); return d; }
  float collar(vec2 q, float y){
    float s = foot(q), env = mix(A.z + 2300.0, K.x + 2200.0, smoothstep(500.0, 6500.0, s)), far = max(max(s - K.y - 1800.0, (y - env) * 0.7), K.x - ${CB.collar.fade.toFixed(1)} - y);
    if (far > 600.0) return far;
    vec2 g = q / ${CB.collar.cell.toFixed(1)} - 0.5, i0 = floor(g); float d = 700.0; // the four nearest places are enough: a head reaches at most 2,100 m, any other place is 2,880 m away or more
    for (int k = 0; k < 4; k++) {
      vec2 c = i0 + vec2(k & 1, k >> 1); vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9))) + C.x * 91.0) * 43758.5453);
      vec2 o = (c + 0.5 + (h.xy - 0.5) * 0.4) * ${CB.collar.cell.toFixed(1)}; float e = foot(o), u = smoothstep(200.0, K.y, e); // 0 at the tower ... 1 at the end
      if (h.z < u * 0.75 - 0.12 || e > K.y) continue;
      float r = mix(2000.0, 1100.0, u) * (0.7 + 0.35 * h.x), top = mix(A.z - 500.0 + 2300.0 * fract(h.z * 7.0), K.x + 600.0 + 1100.0 * h.y, pow(u, 0.6)); if (e < -1500.0) top = min(top, A.z - 300.0);
      d = smin(d, turret(q, y, vec4(o, r, top)), 350.0);
    }
    return smin(d, max(s - 3800.0, (y - K.x - 750.0) * 0.8), 350.0); // they stand on one low, closed base
  }
  // distance (m, roughly) to the cloud surface, negative inside. crease: 0 in the folds … 1 on the billows
  float cloud(vec3 p, float px, bool fine, out float crease){
    vec2 q = p.xz - A.xy; float h = clamp((p.y - A.z) / (A.w - A.z), 0.0, 1.1); vec2 ax = q - B.zw * D.x * h * h;
    float r = length(ax), rc = B.x * (mix(mix(D.y, D.z, smoothstep(0.0, 0.5, h)), D.w, smoothstep(0.5, 1.0, h)) + 0.07 * H.y * H.y * sin(h * 12.0 + C.x * 40.0));
    float up = max(p.y - C.w + 900.0, 0.0) * rc / (A.w - C.w + 900.0 - 700.0 * H.y); // the dome
    float d = length(vec2(r, up)) - rc;
    if (E.z > 0.0) d = smin(d, turret(ax, p.y, E), 900.0);
    if (G.z > 0.0) d = smin(d, turret(ax, p.y, G), 900.0);
    if (B.y > 0.0) {
      vec2 a = q - B.zw * H.w; a = vec2(dot(a, B.zw), dot(a, vec2(-B.w, B.z)) / H.z);
      float l = length(a) + 1.0, th = C.w - C.z; vec2 n = a / l; // an uneven outline, and a rim that thins out: the underside rises, the top sinks
      float s = l / B.y * (1.0 + 0.04 * sin(C.x * 50.0) * 2.0 * n.x * n.y + 0.03 * cos(C.x * 90.0) * (4.0 * n.x * n.x - 3.0) * n.x), s2 = s * s;
      vec2 e = vec2((s - 1.0) * B.y * min(1.0, H.z + 0.15), max(C.z + th * 0.68 * s2 - p.y, p.y - C.w + th * 0.14 * s2 * s)) + 400.0;
      d = smin(d, length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 400.0, 2200.0 + 0.12 * B.x); // the wide blend lets the trunk flare into the anvil and the dome grow out of it
    }
    crease = 0.5; veil = 1.0; deep = 0.0; col = 0.0;
    float sk = K.x > 0.0 && p.y < A.z + 5500.0 ? collar(q, p.y) : 1e5;
    if (min(d - 1900.0, sk) > 600.0) { trunk = d - 1900.0; return min(trunk, sk - 100.0); } // the noise moves the collar's surface only where sk < 430
    // the underside is no flat cut: rounded pouches (mammatus) 400-800 m across hang below the base line, with folds between
    // them that reach a little above it; toward the rim it curves up into the side
    float lobe = 0.0, lo = -1e4, under = 1.0 - smoothstep(A.z + 250.0, A.z + 1100.0, p.y);
    if (under > 0.0) {
      vec2 m = textureLod(tNoise, vec3(q.x, C.x * 5000.0 + p.y * 0.7, q.y) / 3300.0, max(0.0, log2(px * 1.6 / 51.6))).rg;
      float big = smoothstep(0.3, 0.7, textureLod(tNoise, vec3(q.y, C.x * 7000.0, q.x) / 21000.0, 0.0).r); // some parts of the base hang much lower than others
      lobe = smoothstep(0.22, 0.78, m.r * 0.72 + m.g * 0.28); lo = A.z + 100.0 - (${CB.pouch.toFixed(1)} + 100.0) * 1.0 - p.y; float w = max(A.z + 1000.0 - p.y, 0.0); d += w * w / 2800.0; // and it narrows downward
      deep = max(A.z + 380.0 + 650.0 * smoothstep(0.45, 1.15, r / rc) - 900.0 * (0.12 + 0.88 * big) * (0.35 + 0.65 * lobe) * (1.0 - 0.75 * smoothstep(0.35, 1.0, r / rc)) - p.y, 0.0); // the middle hangs lowest, the rim curves up
      veil = max(exp(-deep / 24.0), 0.006 * exp(-deep / 150.0) * smoothstep(0.0, 260.0, p.y - A.z + ${CB.pouch.toFixed(1)})); // no floor. A ray from the side crosses 10 km of this, so the density first falls to a veil one can just see through, and then fades out slowly
    }
    float anv = B.y > 0.0 ? smoothstep(C.z - 900.0, C.z + 500.0, p.y) * smoothstep(0.0, 2500.0, r - rc) : 0.0, amp = mix(H.y, 0.5, anv);
    vec3 w = vec3(q.x, p.y - A.z, q.y) + C.x * 9000.0;
    vec3 n = textureLod(tNoise, w / ${CB.noise.tile.toFixed(1)}, max(0.0, log2(px * 1.6 / ${(CB.noise.tile / CB.noise.size).toFixed(1)}))).rgb;
    float b = n.r * 0.5 + n.g * 0.33 + n.b * 0.17;
    d -= (b - 0.47) * 3600.0 * amp; float sn = 1.0 - smoothstep(200.0, 430.0, sk); sk -= (b - 0.47) * 1300.0 * sn; crease = b;
    if (fine && min(d, sk) < 800.0) {
      vec3 m = textureLod(tNoise, w.zxy / ${CB.noise.detailTile.toFixed(1)}, max(0.0, log2(px * 1.6 / ${(CB.noise.detailTile / CB.noise.size).toFixed(1)}))).rgb;
      float f = m.r * 0.5 + m.g * 0.32 + m.b * 0.18; d -= (f - 0.47) * 1500.0 * mix(H.y, 0.45, anv); sk -= (f - 0.47) * 1000.0 * sn; crease = b * 0.55 + f * 0.45;
    }
    if (under > 0.0) {
      float k = 700.0, u = clamp(0.5 + 0.5 * (d - lo) / k, 0.0, 1.0); d = mix(lo, d, u) + k * u * (1.0 - u); // smooth maximum: the rim is round
      if (sk > d || sk > 0.0) crease = mix(crease, 0.28 + 0.36 * lobe, under);
    }
    trunk = d;
    if (sk > 900.0) d = min(d, sk); else {
      float lc = 0.5; if (p.y < K.x + 500.0) lc = textureLod(tNoise, vec3(q.x, C.x * 5000.0, q.y) / 3300.0, max(0.0, log2(px * 1.6 / 51.6))).r;
      float low = K.x + 60.0 - ${CB.collar.fade.toFixed(1)} * smoothstep(0.25, 0.75, lc) - p.y; sk = max(sk, low);
      if (sk < 0.0 ? d > 0.0 || veil < 0.5 : sk < d) { d = sk; col = 1.0; deep = 0.0; veil = exp(-max(K.x + 130.0 - 200.0 * lc - p.y, 0.0) / 42.0); }
    }
    return d;
  }
  float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
  void main(){
    if (uFront > 0.5) { vec2 px = 1.5 / vec2(textureSize(tFront, 0)); // hidden behind it with a texel to spare: nothing to work out, but no light shafts either
      if (min(min(texture(tFront, vUv + px).a, texture(tFront, vUv - px).a), min(texture(tFront, vUv + vec2(px.x, -px.y)).a, texture(tFront, vUv + vec2(-px.x, px.y)).a)) > 0.98) { oCol = vec4(sqrt(uAmbB), 1.0); oDep = vec4(1.0, 0.0, 0.0, 1.0); return; } }
    vec3 v = viewDir(vUv); float vl = length(v); vec3 rd = v / vl; float j = bayer(gl_FragCoord.xy);
    float T = 1.0, tHit = 0.0; vec3 sum = vec3(0.0); float far = 0.0; int left = uSteps;
    float iy = 1.0 / (abs(rd.y) < 1e-5 ? 1e-5 : rd.y), a2 = max(dot(rd.xz, rd.xz), 1e-8);
    for (int i = 0; i < uN; i++) {
      A = uA[i]; B = uB[i]; C = uC[i]; D = uD[i]; E = uE[i]; G = uG[i]; H = uH[i]; K = uK[i]; float bot = K.x > 0.0 ? K.x - ${CB.collar.fade.toFixed(1)} : A.z - ${CB.pouch.toFixed(1)}, cw = 0.0;
      // the part of the ray between the pouches and the top and inside the bounding cylinder
      vec2 c = A.xy + B.zw * C.y; float rb = H.x;
      float y0 = (bot - uCamY) * iy, y1 = (A.w - uCamY) * iy, bq = dot(rd.xz, c), disc = bq * bq - a2 * (dot(c, c) - rb * rb);
      if (disc <= 0.0) continue;
      disc = sqrt(disc);
      float t0 = max(max(min(y0, y1), (bq - disc) / a2), 100.0), t1 = min(max(y0, y1), (bq + disc) / a2);
      if (t1 <= t0) continue;
      float t = t0, tp = t0, dp = -1.0, Ti = 1.0, td = 0.0, tw = 0.0, cr = 0.5, x;
      for (int k = 0; k < uSteps && t < t1; k++) {
        vec3 p = vec3(rd.x * t, uCamY + rd.y * t, rd.z * t); float px = t * uPix, d = cloud(p, px, true, x);
        if (d < 0.0) {
          if (dp > 0.0 && t - tp > 70.0) { for (int r = 0; r < 6; r++) { float g = 0.5 * (tp + t); if (cloud(vec3(rd.x * g, uCamY + rd.y * g, rd.z * g), px, true, x) < 0.0) t = g; else tp = g; } dp = -1.0; continue; } // back to the surface, no dots
          dp = -1.0; float ds = max(45.0, px * 0.6), dens = clamp(-d / mix(140.0, mix(420.0, 90.0, smoothstep(20.0, 200.0, deep)), 1.0 - smoothstep(A.z - 60.0, A.z + 350.0, p.y)), 0.0, 1.0) * smoothstep(150.0, 480.0, t);
          if (col > 0.5) dens = clamp(-d / 170.0, 0.0, 1.0) * smoothstep(150.0, 480.0, t);
          dens *= veil; ds = max(ds, min(deep * 0.5, 300.0));
          float ab = Ti * (1.0 - exp(-uSigma * dens * ds)); // Beer-Lambert
          td += ab * t; cw += ab * col; cr = tw > 0.0 ? cr : x; tw += ab; Ti -= ab; t += ds;
          if (Ti < 0.02) { Ti = 0.0; break; }
        } else { tp = t; dp = d; t += max(d * 0.62, max(40.0, px * 0.5) * (1.0 + 0.05 * float(k))); } // steps grow: a ray skimming a long anvil still gets past it
      }
      if (tw < 0.004) continue;
      td /= tw;
      // one lighting sample per tower, at the mean depth of what the ray saw
      vec3 p = vec3(rd.x * td, uCamY + rd.y * td, rd.z * td); float px = td * uPix, h = clamp((p.y - A.z) / (A.w - A.z), 0.0, 1.0);
      h = mix(h, 0.6 * clamp((p.y - K.x) / 2600.0, 0.0, 1.0), cw / tw); // the collar counts from its own base
      float tau = 0.0, s = 70.0, at = 0.0, y; bool lost = td > uHaze.y; // all haze: its light does not show
      for (int k = 0; k < uLSteps && !lost; k++) { // toward the sun: steps of 70 m growing to 3.6 km, 6.5 km in all
        at += s; vec3 q = p + uL * (at - 0.5 * s);
        if (q.y > bot && q.y < A.w) { float c = cloud(q, max(px, s * 0.5), k < 2, y); tau += clamp(max(-c, 0.35 * smoothstep(500.0, 2000.0, s) * max(320.0, 0.6 * s) - trunk) / max(320.0, 0.6 * s), 0.0, 1.0) * s; } // (not the collar: its distance is capped) long steps count a near miss in part, so they cannot jump over an anvil
        s *= 2.2;
      }
      tau = (tau + 160.0 * cw / tw * (1.0 - smoothstep(K.x - 50.0, K.x + 900.0, p.y))) * uSigma; // the collar's base lies under all of its cloud
      float mu = dot(rd, uL), ph = min(mix(hg(mu, -0.15), hg(mu, 0.45), 0.35), 1.5);
      float lit = exp(-tau) + uMs * (${CB.scatter.a} * exp(-${CB.scatter.b} * tau) + ${(CB.scatter.a ** 2).toFixed(4)} * exp(-${(CB.scatter.b ** 2).toFixed(5)} * tau));
      lit *= mix(1.0, smoothstep(0.24, 0.62, cr), uPow); // powder: folds and thick interior dark, billows bright
      // silver lining: where the ray soon leaves the cloud again the sun behind it comes through
      float thin = uSil > 0.0 && !lost ? smoothstep(-900.0, 100.0, cloud(p + rd * (700.0 + px * 2.0), max(px, 200.0), false, y)) : 0.0;
      float rim = uSil * thin * pow(max(mu, 0.0), 5.0) * 1.6 * exp(-0.006 * tau);
      vec3 key = sunAt(p.y) * uDirect + uMoon;
      vec3 amb = mix(uAmbB, uAmbT, 0.12 + 0.88 * h) * mix(1.0, 0.1 + 1.3 * smoothstep(0.25, 0.65, cr), uPow);
      vec3 col = key * (lit * ph * 0.72 + rim) + amb;
      vec3 cs = col * 0.82; col = mix(col, mix(cs, 0.95 - 0.35 * exp(-(cs - 0.6) / 0.35), step(0.6, cs)), cw / tw); // so close to the ground light the collar would burn out
      float fg = smoothstep(uHaze.x, uHaze.y, td), al = (1.0 - Ti) * (1.0 - smoothstep(uHaze.z, uHaze.w, length(A.xy)));
      col = mix(col, uFog, fg);
      if (T > 0.9) tHit = td;
      sum += T * al * col; T *= 1.0 - al;
      if (T < 0.03) { T = 0.0; break; }
    }
    float al = 1.0 - T;
    oCol = vec4(sqrt(clamp(sum / max(al, 1e-3), 0.0, 1.0)) * al, al); // square root: dark tones keep their steps in 8 bits; times al: see SOFT
    float z = clamp(log2(1.0 + tHit / vl) * uLogF, 0.0, 1.0) * 255.0; // the logarithmic depth of the world pass, in two bytes
    oDep = vec4(floor(z) / 255.0, fract(z), uCamY + rd.y * tHit < ${ALTO_Y.toFixed(1)} ? 1.0 : 0.0, 1.0); // blue: this part stands lower than the altostratus
  }`;

const RAYS = `precision highp float; layout(location = 0) out vec4 oCol; in vec2 vUv; uniform sampler2D tCloud; uniform vec2 uSunUv; uniform vec3 uSunDir; uniform float uDip; uniform float uK;
  ${VIEW} ${BAYER}
  void main(){ // light reaching the haze along this pixel's line to the sun: blocked where that line crosses cloud or the ground
    vec2 d = (uSunUv - vUv) / ${CB.rays.samples.toFixed(1)}, p = vUv + d * (bayer(gl_FragCoord.xy) - 0.5); float l = 0.0, w = 1.0, W = 0.0;
    for (int i = 0; i < ${CB.rays.samples}; i++) { p += d; vec3 r = normalize(viewDir(p));
      float s = max(dot(r, uSunDir), 0.0);
      l += w * (1.0 - texture(tCloud, clamp(p, 0.002, 0.998)).a) * smoothstep(-uDip - 0.012, -uDip + 0.004, r.y); W += w; w *= 0.965; }
    float c = dot(normalize(viewDir(vUv)), uSunDir), g = ${CB.rays.g};
    float ph = (1.0 - g) * (1.0 - g) * (1.0 - g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); // 1 toward the sun
    oCol = vec4(vec3(clamp(uK * min(ph, ${CB.rays.cap}) * pow(l / W, 1.7), 0.0, 1.0)), 1.0);
  }`;

// A cloud picture is smaller than the view: it is spread over it with a round, smooth filter instead of blocks (nine points, a quadratic
// B-spline, read as four samples between points). Its colours are stored weighted by how solid each point is, or the empty points would give the
// clouds a dark outline; the depth is that of the nearest point, at an edge of the most solid one round it.
export const SOFT = `vec4 cpCol; vec4 cpDep;
  float cpSolid(vec2 v){ return textureLod(tCol, v, 0.0).a; }
  void cpDepth(vec2 v){ ivec2 s = textureSize(tCol, 0), c = ivec2(v * vec2(s)), b = c; float m = texelFetch(tCol, c, 0).a;
    if (m < 0.9) for (int i = 0; i < 9; i++) { ivec2 q = clamp(c + ivec2(i % 3, i / 3) - 1, ivec2(0), s - 1); float a = texelFetch(tCol, q, 0).a; if (a > m) { m = a; b = q; } }
    cpDep = texelFetch(tDep, b, 0); }
  bool cp(vec2 v){ vec2 s = vec2(textureSize(tCol, 0)), p = v * s, c = floor(p) + 0.5, f = p - c, g = 0.5 - 0.5 * f, h = 0.5 + 0.5 * f, n = 0.5 * (0.75 - f * f);
    vec2 l = (c - 1.0 + n / g) / s, r = (c + 0.5 * (0.5 + f) * (0.5 + f) / h) / s;
    vec4 q = (textureLod(tCol, l, 0.0) * g.x + textureLod(tCol, vec2(r.x, l.y), 0.0) * h.x) * g.y + (textureLod(tCol, vec2(l.x, r.y), 0.0) * g.x + textureLod(tCol, r, 0.0) * h.x) * h.y;
    if (q.a < 0.03) return false; cpCol = vec4(q.rgb / q.a, q.a); cpDepth(v); return true; }`;
// a cloud picture is blended in, thin edges and all, without writing depth; this second quad then writes the depth of its solid part only, so
// a thin edge hides nothing that is drawn later (it showed as a bright outline)
export function solidQuad(quad, stencil) {
  const m = new THREE.Mesh(quad.geometry, stencil(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, uniforms: quad.material.uniforms, transparent: true, colorWrite: false,
    fragmentShader: `precision highp float; layout(location = 0) out highp vec4 pc_fragColor; in vec2 vUv; uniform sampler2D tCol; uniform sampler2D tDep;
      ${SOFT}
      void main(){ if (cpSolid(vUv) < 0.6) discard; cpDepth(vUv); vec2 d = cpDep.rg; gl_FragDepth = d.r + d.g / 255.0; pc_fragColor = vec4(0.0); }`,
  })));
  m.frustumCulled = false;
  m.visible = false;
  return m;
}
export class CbMarch {
  constructor(stencil) {
    const V3 = () => ({ value: new THREE.Vector3() }),
      Cc = () => ({ value: new THREE.Color() }),
      arr = () => ({ value: Array.from({ length: NMAX }, () => new THREE.Vector4()) });
    this.view = { uF: V3(), uR: V3(), uU: V3() };
    this.u = {
      ...this.view, tNoise: { value: null }, uA: arr(), uB: arr(), uC: arr(), uD: arr(), uE: arr(), uG: arr(), uH: arr(), uK: arr(), uN: { value: 0 }, uCamY: { value: 0 }, uL: V3(), uSun: Cc(), uMoon: Cc(), uAmbT: Cc(), uAmbB: Cc(), uSunE: { value: 0 }, uDirect: { value: 1 },
      uFog: Cc(), uHaze: { value: new THREE.Vector4() }, uPix: { value: 0 }, uLogF: { value: 1 }, tFront: { value: null }, uFront: { value: 0 }, uSteps: { value: CB.steps }, uLSteps: { value: CB.lightSteps }, uMs: { value: 1 }, uPow: { value: CB.powder }, uSil: { value: CB.silver }, uSigma: { value: CB.extinction }
    };
    const full = { depthTest: false, depthWrite: false, glslVersion: THREE.GLSL3, vertexShader: VERT };
    this.march = new THREE.ShaderMaterial({ ...full, uniforms: this.u, fragmentShader: MARCH });
    this.rays = new THREE.ShaderMaterial({
      ...full,
      uniforms: {
        ...this.view,
        tCloud: { value: null },
        uSunUv: { value: new THREE.Vector2() },
        uSunDir: V3(),
        uDip: { value: 0 },
        uK: { value: 0 }
      },
      fragmentShader: RAYS
    });
    const quad = new THREE.PlaneGeometry(2, 2);
    this.pass = new THREE.Mesh(quad, this.march);
    this.pass.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.pass);
    this.cam = new THREE.Camera();
    // drawn into the world pass
    // in two parts. Seen from below, what stands lower than the altostratus is drawn after that sheet (low), or the sheet would show through its soft base
    const tex = { tCol: { value: null }, tDep: { value: null }, uSplit: { value: 0 } },
      part = (late) => new THREE.Mesh(quad, stencil(new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, glslVersion: THREE.GLSL3, vertexShader: VERT, uniforms: tex,
        fragmentShader: `precision highp float; layout(location = 0) out highp vec4 pc_fragColor; in vec2 vUv; uniform sampler2D tCol; uniform sampler2D tDep; uniform float uSplit;
        ${SOFT}
        void main(){ if (!cp(vUv)) discard; vec4 c = cpCol; vec3 d = cpDep.rgb; if (${late ? 'd.b * uSplit < 0.5' : 'd.b * uSplit > 0.5'}) discard; gl_FragDepth = d.r + d.g / 255.0;
          pc_fragColor = linearToOutputTexel(vec4(c.rgb * c.rgb, c.a)); }`,
      })));
    this.quad = part(false);
    this.low = part(true);
    this.solid = solidQuad(this.quad, stencil);
    this.glow = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, uniforms: {
        tRay: { value: null },
        uCol: Cc(),
        uZ: { value: 0.9 }
      }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      fragmentShader: `precision highp float; layout(location = 0) out highp vec4 pc_fragColor; in vec2 vUv; uniform sampler2D tRay; uniform vec3 uCol; uniform float uZ;
        void main(){ gl_FragDepth = uZ; pc_fragColor = linearToOutputTexel(vec4(uCol * texture(tRay, vUv).r, 1.0)); }`,
    }));
    for (const [m, o] of [[this.quad, 1], [this.solid, 1.01], [this.low, 1.65], [this.glow, 5]]) {
      m.frustumCulled = false;
      m.renderOrder = o;
      m.visible = false;
    }
    this.on = { march: true, rays: true };
    this.nView = 0;
    this.rayK = 0;
    this.sz = new THREE.Vector2();
    this.v = new THREE.Vector3();
  }
  // cells: the towers around; a: the light (weather.js cbLight); haze: vec4. k: scale of the world pass
  render(r, cam, k, cells, a, fogColor, haze, front = null) {
    const show = this.on.march && cells.length > 0;
    this.quad.visible = this.low.visible = this.solid.visible = this.glow.visible = false;
    if (!show) return;
    cam.updateMatrixWorld();
    const u = this.u,
      e = cam.matrixWorld.elements,
      cp = this.v.setFromMatrixPosition(cam.matrixWorld),
      th = Math.tan(cam.fov * DEG / 2),
      tw = th * cam.aspect;
    const F = u.uF.value.set(-e[8], -e[9], -e[10]);
    u.uR.value.set(e[0], e[1], e[2]).multiplyScalar(tw);
    u.uU.value.set(e[4], e[5], e[6]).multiplyScalar(th);
    // the towers in view, nearest first (a cone round the view, widened by each one's size)
    const half = Math.atan(Math.hypot(tw, th)), list = [];
    for (const q of cells) {
      const dx = q.sx - cp.x,
        dz = q.sz - cp.z,
        dy = (q.base + q.top) / 2 - cp.y,
        d = Math.hypot(dx, dy, dz),
        rad = Math.hypot(cbReach(q), (q.top - q.base) / 2 + 3000);
      if (d > rad
        && Math.acos(Math.max(-1, Math.min(1, (dx * F.x + dy * F.y + dz * F.z) / d))) > half + Math.asin(rad / d))
        continue;
      list.push([Math.hypot(dx, dz), q]);
    }
    list.sort((x, y) => x[0] - y[0]);
    const n = this.nView = u.uN.value = Math.min(NMAX, list.length);
    if (!n) return;
    if (!u.tNoise.value) {
      const t = performance.now();
      u.tNoise.value = noiseTexture();
      this.bakeMs = performance.now() - t;
    }
    for (let i = 0; i < n; i++) {
      const q = list[i][1];
      u.uA.value[i].set(q.x - cp.x, q.z - cp.z, q.base, q.top);
      u.uB.value[i].set(q.R, q.Ra, q.wx, q.wz);
      u.uC.value[i].set((q.seed % 1000) / 1000, q.off, q.anvBase, q.anvTop);
      u.uD.value[i].set(q.lean, ...q.prof);
      u.uE.value[i].set(...(q.turrets[0] || NONE));
      u.uG.value[i].set(...(q.turrets[1] || NONE));
      u.uK.value[i].set(q.cu, CB.collar.out, 0, 0);
      u.uH.value[i].set(cbReach(q), q.rough, q.asp, q.anvAt);
    }
    r.getDrawingBufferSize(this.sz);
    const near = cp.y < 2000 && list.some(([d, q]) => q.cu && d < cbReach(q)); // under or beside a collar it fills the view: coarser there
    const s = Math.min(k, CB.scale) * (near ? 0.75 : 1),
      w = Math.max(64, Math.floor(this.sz.x * s)),
      h = Math.max(64, Math.floor(this.sz.y * s));
    if (!this.rt) {
      const o = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
      this.rt = new THREE.WebGLRenderTarget(w, h, { ...o, count: 2 });
      this.rt.textures[0].minFilter = this.rt.textures[0].magFilter = THREE.LinearFilter;
      this.rayRT = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false });
      const c = this.quad.material.uniforms;
      c.tCol.value = this.rt.textures[0];
      c.tDep.value = this.rt.textures[1];
      this.rays.uniforms.tCloud.value = this.rt.textures[0];
      this.glow.material.uniforms.tRay.value = this.rayRT.texture;
    }
    if (this.rt.width !== w || this.rt.height !== h) {
      this.rt.setSize(w, h);
      this.rayRT.setSize(w >> 1, h >> 1);
    }
    u.tFront.value = front;
    u.uFront.value = front ? 1 : 0;
    u.uCamY.value = cp.y;
    u.uPix.value = 2 * th / h;
    u.uLogF.value = 1 / Math.log2(cam.far + 1);
    u.uL.value.copy(a.dir);
    u.uSun.value.copy(a.sun);
    u.uMoon.value.copy(a.moon);
    u.uAmbT.value.copy(a.ambTop);
    u.uAmbB.value.copy(a.ambBase);
    u.uSunE.value = a.elev * DEG;
    u.uFog.value.copy(fogColor);
    u.uHaze.value.copy(haze);
    const old = r.getRenderTarget();
    this.pass.material = this.march;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    this.quad.visible = this.solid.visible = true;
    this.low.visible = cp.y < ALTO_Y;
    this.quad.material.uniforms.uSplit.value = this.low.visible ? 1 : 0;
    // light shafts: only with the sun above the camera's horizon and in or near the view
    const S = a.sunDir, f = S.dot(F), dip = horizonDip(cp.y), R = this.rays.uniforms;
    let K = 0;
    if (this.on.rays && f > 0.15) {
      const x = S.dot(u.uR.value) / (tw * tw) / f,
        y = S.dot(u.uU.value) / (th * th) / f,
        out = Math.max(Math.abs(x), Math.abs(y));
      K = CB.rays.strength * (1.9 - 0.9 * smoothstep(5, 18, a.elev)) * (1 - smoothstep(1.05, 1.7, out)) * smoothstep(-0.6, 0.4, a.elev + dip) * a.rayK * (0.45 + 0.55 * smoothstep(3000, 9000, cp.y));
      R.uSunUv.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
    }
    this.rayK = K;
    if (K > 0.01) {
      R.uSunDir.value.copy(S);
      R.uDip.value = dip * DEG;
      R.uK.value = K;
      this.pass.material = this.rays;
      r.setRenderTarget(this.rayRT);
      r.render(this.scene, this.cam);
      const g = this.glow.material.uniforms;
      g.uCol.value.copy(a.rayCol);
      g.uZ.value = Math.log2(1 + 25000) / Math.log2(cam.far + 1); // haze beyond 25 km only: nothing in front of nearer ground
      this.glow.visible = true;
    }
    r.setRenderTarget(old);
  }
}
