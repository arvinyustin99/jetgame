// lakes with an exact shore (Lake Toba round Samosir and the two small lakes on the island; outlines from OpenStreetMap,
// data/lakes-west.json, tools/lakes-west.mjs; also the reservoirs of the Citarum and the caldera lakes of Bali). The distance to the shore, measured on a grid of 40-60 m, decides three things:
//  - the ground (src/field.js): it passes through the water level at the shore with about the same slope on both sides, so the water
//    line cuts a coarse triangle at the right place at any grid spacing;
//  - the water surface: a flat grid, cut off at the shore, in the sea's colour made darker (LAKE_TINT);
//  - the colours of the shallows in it: a pale rim, green, turquoise, then the deep blue water.
import * as THREE from 'three';
import { project } from './geo.js';
import { smoothstep, lerp } from './util.js';

// The open water is far darker than the sea's (Sentinel-2: about 6, 20, 22 of 255, up to 500 m deep): the sea's colour, which follows
// the time of day, times this. The sun's reflection is not darkened, so it stands out.
export const LAKE_TINT = [0.35, 0.2, 0.38];
// The sun on the lake: a silver sheen broken up by the wind, less than half as strong as the sea's (which burnt out to white here).
const NOISE = `float lkH(vec2 p) { p = fract(p * vec2(0.1031, 0.1131)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float lkN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(lkH(i), lkH(i + vec2(1.0, 0.0)), f.x), mix(lkH(i + vec2(0.0, 1.0)), lkH(i + 1.0), f.x), f.y); }
`;
const GLINT = `{ vec2 p = vMapUv * vec2(textureSize(map, 0)) * 0.9; float w = max(fwidth(p.x), fwidth(p.y));
  float n = 0.6 * lkN(p * vec2(0.06, 0.11)) + 0.4 * mix(lkN(p * vec2(0.3, 0.55)), 0.5, clamp(w * 0.8, 0.0, 1.0));
  material.specularStrength *= 0.38 * (0.55 + 0.9 * n); }`;
const R = 1000; // m: the distance is measured to here on both sides, then stays

export class ShoreLake {
  constructor(L) {
    const w = (r) => r.map(([la, lo]) => project(la, lo)), rings = [w(L.poly), ...L.holes.map(w)], C = L.cell;
    this.name = L.name;
    this.level = L.level;
    this.murky = L.murky;
    this.C = C;
    const xs = rings[0].map((p) => p.x), zs = rings[0].map((p) => p.z), reach = Math.min(R, L.cell * 17);
    this.reach = reach;
    this.x0 = Math.min(...xs) - reach;
    this.z0 = Math.min(...zs) - reach;
    this.x1 = Math.max(...xs) + reach;
    this.z1 = Math.max(...zs) + reach;
    const W = (this.W = Math.ceil((this.x1 - this.x0) / C) + 2),
      H = (this.H = Math.ceil((this.z1 - this.z0) / C) + 2),
      D = new Float32Array(W * H).fill(reach * reach);
    for (const P of rings)
      for (let k = 0, m = P.length - 1; k < P.length; m = k++) {
        // the distance to every edge, in the cells near it
        const a = P[m], b = P[k], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
        const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach - this.x0) / C)),
          i1 = Math.min(W - 1, Math.ceil((Math.max(a.x, b.x) + reach - this.x0) / C));
        const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach - this.z0) / C)),
          j1 = Math.min(H - 1, Math.ceil((Math.max(a.z, b.z) + reach - this.z0) / C));
        for (let j = j0; j <= j1; j++)
          for (let i = i0, o = j * W + i0; i <= i1; i++, o++) {
            const px = this.x0 + i * C - a.x, pz = this.z0 + j * C - a.z;
            let t = (px * dx + pz * dz) / l2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const ex = px - t * dx, ez = pz - t * dz, d = ex * ex + ez * ez;
            if (d < D[o]) D[o] = d;
          }
      }
    const G = (this.G = new Int16Array(W * H));
    for (let j = 0; j < H; j++) {
      // the sign: + on the water
      const z = this.z0 + j * C, cut = [];
      for (const P of rings)
        for (let k = 0, m = P.length - 1; k < P.length; m = k++)
          if (P[k].z > z !== P[m].z > z)
            cut.push(P[k].x + ((P[m].x - P[k].x) * (z - P[k].z)) / (P[m].z - P[k].z));
      cut.sort((p, q) => p - q);
      for (let i = 0, c = 0; i < W; i++) {
        const x = this.x0 + i * C;
        while (c < cut.length && cut[c] <= x)
          c++;
        const o = j * W + i, d = Math.sqrt(D[o]);
        G[o] = Math.round(c & 1 ? d : -d);
      }
    }
  }
  // metres to the shore: + on the water, - on land; -1e9 outside the grid
  dist(x, z) {
    const fx = (x - this.x0) / this.C, fz = (z - this.z0) / this.C;
    if (fx < 0 || fz < 0 || fx >= this.W - 1 || fz >= this.H - 1) return -1e9;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * this.W + i, G = this.G, W = this.W;
    return (G[k] * (1 - u) + G[k + 1] * u) * (1 - v) + (G[k + W] * (1 - u) + G[k + W + 1] * u) * v;
  }
  // the ground at distance d: the bank over the water, the bed under it
  ground(h, d) {
    if (d > 0) return this.level - Math.min(260, 0.4 + d * 0.55);
    const bank = this.level + 0.5 + Math.min(9, -d * 0.05) - Math.max(0, -d - 300) * 0.4;
    return h < bank ? bank : h;
  }
  // the water: squares of a few hundred metres wherever water is near
  mesh(water) {
    const s = Math.max(120, this.C * 8),
      nx = Math.ceil((this.x1 - this.x0) / s),
      nz = Math.ceil((this.z1 - this.z0) / s),
      id = new Map(),
      pos = [],
      uv = [],
      idx = [];
    const cx = (this.x0 + this.x1) / 2,
      cz = (this.z0 + this.z1) / 2,
      ex = (this.W - 1) * this.C + this.C,
      ez = (this.H - 1) * this.C + this.C;
    const V = (i, j) => {
      const k = j * (nx + 1) + i;
      let v = id.get(k);
      if (v === undefined) {
        v = pos.length / 3;
        id.set(k, v);
        const x = i * s, z = j * s;
        pos.push(this.x0 + x - cx, 0, this.z0 + z - cz);
        uv.push((x + this.C / 2) / ex, (z + this.C / 2) / ez);
      }
      return v;
    };
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        let near = -1e9;
        for (let b = 0; b <= 4; b++)
          for (let a = 0; a <= 4; a++)
            near = Math.max(near, this.dist(this.x0 + (i + a / 4) * s, this.z0 + (j + b / 4) * s));
        if (near < -s * 0.3) continue;
        const a = V(i, j), b = V(i + 1, j), c = V(i, j + 1), d = V(i + 1, j + 1);
        idx.push(a, c, b, b, c, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);
    // cover 0-0.85 in the shallows; 1 = land: no water there, although the coarse far terrain lies under the water level
    const px = new Uint8Array(this.W * this.H * 4), c = [0, 0, 0, 0], k = this.C < 50 ? 4 : 1; // the small lakes: narrow shallows
    for (let o = 0; o < this.G.length; o++) {
      if (this.murky) murky(Math.max(0, this.G[o]), c);
      else shallows(Math.max(0, this.G[o]) * k, c);
      for (let q = 0; q < 4; q++) px[o * 4 + q] = c[q] * 255;
      if (this.G[o] < -this.C) px[o * 4 + 3] = 255;
    }
    const t = new THREE.DataTexture(px, this.W, this.H, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    const mat = new THREE.MeshPhongMaterial({ map: t, shininess: water.shininess });
    mat.color = water.color;
    mat.specular = water.specular; // the sea's own colours: one object, they follow the time of day
    const MURKY = this.murky;
    if (MURKY) mat.customProgramCacheKey = () => 'lake-murky';
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = NOISE
        + sh.fragmentShader.replace(
          '#include <lights_phong_fragment>',
          '#include <lights_phong_fragment>\n' + GLINT
        ).replace(
          '#include <map_fragment>',
          'vec4 lk = texture2D(map, vMapUv); if (lk.a > 0.94) discard; diffuseColor.rgb = mix(diffuseColor.rgb * vec3(' + (MURKY ? MURKY_TINT : LAKE_TINT).map((v) => v.toFixed(3)).join()
          + '), lk.rgb, lk.a);'
        );
    };
    const m = new THREE.Mesh(geo, mat);
    m.position.set(cx, this.level, cz);
    m.userData.lake = this.name;
    return m;
  }
}
// the reservoirs of the Citarum: green, turbid water to the bank, with a narrow muddy rim
export const MURKY_TINT = [1.8, 0.62, 0.21];
export function murky(d, out) {
  out[0] = 0.40;
  out[1] = 0.40;
  out[2] = 0.28;
  out[3] = 0.75 * (1 - smoothstep(10, 90, d));
  return out;
}
// sRGB and cover of the shallows, by the metres to the shore
const RAMP = [
  [0, 0.66, 0.68, 0.52, 0.85],
  [70, 0.40, 0.62, 0.50, 0.8],
  [180, 0.15, 0.46, 0.46, 0.68],
  [420, 0.07, 0.28, 0.40, 0.45],
  [900, 0.05, 0.18, 0.32, 0]
];
export function shallows(d, out) {
  let k = 0;
  while (k < RAMP.length - 2 && d > RAMP[k + 1][0]) k++;
  const a = RAMP[k], b = RAMP[k + 1], t = smoothstep(0, 1, Math.min(1, (d - a[0]) / (b[0] - a[0])));
  for (let q = 0; q < 4; q++) out[q] = lerp(a[q + 1], b[q + 1], t);
  return out;
}
