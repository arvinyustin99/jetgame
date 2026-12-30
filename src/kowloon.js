import * as THREE from 'three';
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { CITY } from './gen/kowloon.js';
import { b64bytes } from './landcover.js';
import { houseK } from './windows.js';
import { patch as patchCloudShadow } from './cloudshadow.js';
import { FAR } from './geo.js';
import { buildBridges } from './hk-bridges.js';
import { srgbToLinear, mulberry32 } from './util.js';

// Kowloon round the old airport at Kai Tak (LRK), Hong Kong Island's skyline across the harbour and Tung Chung beside today's airport:
// the towns and bridges between the two (src/hk-bridges.js): some 37,700 buildings and 16,800 pieces of street from the real map (tools/kowloon.mjs). The buildings of a square kilometre
// are one mesh; the walls (windows, balconies, air conditioners, shops, stains) are drawn by the shader, by the kind of building, and turn into
// their average far away, so nothing flickers. On the roofs: stair heads, tanks, huts and television aerials. Along the
// streets: sign boards, cars, red taxis and double-deckers. And the approach of runway 13: the checkerboard hill with its
// mast, and the flashing lead-in lights on the roofs under the turn.
const TILE = 1000, FARTHEST = 24000, FINE = 2500, LOW = 9000; // m
const lin = (h) => [16, 8, 0].map((s) => srgbToLinear(((h >> s) & 255) / 255));
const byte = (c) => c.map((v) => Math.round(v * 255));
// wall colours of the 1990s: grey render, cream, washed-out pink, green and blue mosaic, beige
const WALLS = [
  [0xb9b4a8, 0xa8a398, 0xc9c0ab, 0xc4a99b, 0xa9b3a4, 0xb8b9b6, 0x9c9789, 0xd0c8b8, 0xb59f8c, 0xa7b0b4, 0xcfa79a, 0xd8c48e, 0x9fbcab, 0xa3b9c9, 0xc98f7c], // old tenements
  [0xd9d6cc, 0xcfd3d0, 0xd8c9b4, 0xc7cfd6, 0xe0dccd, 0xcbbfae, 0xe3c3a6, 0xb9d0c2, 0xe0b9ae], // public housing
  [0xd8cfc2, 0xc9b6a8, 0xdcd9d2, 0xbfb8ac, 0xcbb9b4, 0xb9c2bf], // private towers
  [0xb3b0a6, 0xa49f94, 0xc3bfb2, 0x9fa6a6], // factories
  [0x8fa0aa, 0x9b9a96, 0x7f8f98, 0xb0a48f, 0x6e7f8a], // offices
  [0xcfc8ba, 0xb8b0a2, 0xd9d5ca, 0xa99a8b, 0xc0b5a4] // low buildings
].map((l) => l.map((h) => byte(lin(h))));
const BAY = [3, 3.4, 3.1, 4.6, 1.7, 3.5];

const FRAG_HEAD = `
varying vec3 vW; varying vec4 vC; flat varying vec4 vK; uniform float uHouseK;
float ch(vec2 p, float s) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + s * 57.31) * 43758.5453); }
vec3 cityGlow;
vec3 facade() {
  float st = floor(vK.x * 255.0 + 0.5), seed = vK.y * 255.0, u = vW.x, v = vW.y, top = vW.z; vec3 wall = vC.rgb; cityGlow = vec3(0.0);
  if (st > 5.5) { // 6: a roof, 7: huts, tanks and stair heads
    if (st < 6.5) { vec2 q = vW.xy; float n = ch(floor(q / 5.0), seed), m = ch(floor(q / 1.7), seed + 3.0), a = smoothstep(0.4, 1.4, max(fwidth(q.x), fwidth(q.y))); return mix(vec3(0.23, 0.225, 0.21), wall, 0.22) * mix(0.8 + 0.3 * n + 0.14 * m, 1.02, a); }
    return wall;
  }
  float fl = st == 3.0 ? 4.1 : st == 4.0 ? 3.7 : 3.05;
  vec2 g = vec2(u, v / fl), pw = max(fwidth(g), vec2(1e-4)), c = floor(g), f = g - c;
  float away = smoothstep(0.3, 0.85, max(pw.x, pw.y));
  vec4 b = st == 0.0 ? vec4(0.17, 0.83, 0.34, 0.82) : st == 1.0 ? vec4(0.13, 0.87, 0.36, 0.84) : st == 2.0 ? vec4(0.2, 0.8, 0.32, 0.82) : st == 3.0 ? vec4(0.05, 0.95, 0.34, 0.84) : st == 4.0 ? vec4(0.05, 0.95, 0.12, 0.92) : vec4(0.2, 0.8, 0.34, 0.8);
  vec2 lo = smoothstep(b.xz - pw, b.xz + pw, f), hi = 1.0 - smoothstep(b.yw - pw, b.yw + pw, f);
  float in1 = step(0.0, u) * step(v, top - 1.1) * step(0.0, v), win = lo.x * lo.y * hi.x * hi.y * in1, cover = (b.y - b.x) * (b.w - b.z) * in1;
  float r1 = ch(c, seed), r2 = ch(c, seed + 7.0), col = ch(vec2(c.x, 3.0), seed);
  vec3 glass = mix(vec3(0.022, 0.03, 0.036), vec3(0.10, 0.11, 0.10), step(0.72, r1) * 0.8);
  if (st == 4.0) glass = mix(vec3(0.05, 0.085, 0.10), vec3(0.09, 0.13, 0.15), r1);
  vec3 near = wall * (1.0 - 0.16 * smoothstep(0.35, 1.0, ch(vec2(floor(u * 2.3), 9.0), seed)) * smoothstep(1.0, 0.2, f.y)); // streaks under the sills
  near *= 1.0 - 0.28 * (1.0 - smoothstep(0.03, 0.03 + pw.y, f.y)) * step(st, 3.5); // floor lines
  if (st < 2.5) {
    if (st == 0.0 && col < 0.4) { // closed-in balconies: a painted railing, a cage above it
      vec3 rail = mix(wall * 1.15, r2 < 0.3 ? vec3(0.10, 0.22, 0.17) : r2 < 0.5 ? vec3(0.12, 0.2, 0.3) : vec3(0.42, 0.4, 0.36), step(0.4, r2));
      float inb = smoothstep(0.06 - pw.x, 0.06 + pw.x, f.x) * (1.0 - smoothstep(0.94 - pw.x, 0.94 + pw.x, f.x)); near = mix(near, rail, inb * (1.0 - smoothstep(0.36, 0.36 + pw.y, f.y)));
    }
    // an air conditioner under every second window, with its shadow
    vec2 q = f - vec2(0.3 + 0.4 * step(0.5, r2), 0.2); float ac = step(0.45, r1) * (1.0 - smoothstep(0.1, 0.1 + pw.x, abs(q.x))) * (1.0 - smoothstep(0.075, 0.075 + pw.y, abs(q.y)));
    near = mix(near, vec3(0.5, 0.5, 0.46), ac); near *= 1.0 - 0.45 * (1.0 - smoothstep(0.1, 0.1 + pw.x, abs(q.x))) * step(0.45, r1) * smoothstep(0.03, 0.07, 0.115 - f.y) * in1;
    // washing on poles
    float wash = step(0.8, r2) * step(0.2, f.x) * step(f.x, 0.8) * step(0.12, f.y) * step(f.y, 0.33); near = mix(near, 0.35 + 0.4 * vec3(ch(floor(vec2(u * 9.0, c.y)), 1.0), ch(floor(vec2(u * 9.0, c.y)), 2.0), ch(floor(vec2(u * 9.0, c.y)), 3.0)), wash * 0.8 * in1);
  }
  vec3 o = mix(mix(near, glass, win), mix(wall * 0.9, glass, cover), away);
  // the shops of the ground floor: shutters and dark doorways under a band of signs
  float shop = step(v, 4.3) * step(0.0, v) * step(st, 4.5) * step(0.0, u) * step(8.0, top);
  if (shop > 0.5) {
    float s = floor(u * 0.7), h1 = ch(vec2(s, 1.0), seed), h2 = ch(vec2(s, 2.0), seed); vec3 sign = h1 < 0.3 ? vec3(0.42, 0.03, 0.02) : h1 < 0.5 ? vec3(0.45, 0.32, 0.02) : h1 < 0.65 ? vec3(0.02, 0.2, 0.08) : h1 < 0.8 ? vec3(0.03, 0.09, 0.3) : vec3(0.45, 0.43, 0.38);
    vec3 door = h2 < 0.5 ? vec3(0.03) : h2 < 0.8 ? vec3(0.22) : vec3(0.1, 0.13, 0.12); float band = smoothstep(3.0, 3.1, v); o = mix(door, sign, band);
    cityGlow = uHouseK * mix(vec3(0.5, 0.42, 0.3) * step(h2, 0.5) * 0.55, sign * 1.5, band) * step(h2, 0.72);
  } else if (uHouseK > 0.0) {
    float on = st == 3.0 ? 0.12 : st == 4.0 ? 0.3 : 0.42; vec3 lamp = r2 < 0.55 ? vec3(1.0, 0.66, 0.34) : r2 < 0.9 ? vec3(0.8, 0.95, 0.9) : vec3(1.0, 0.86, 0.6);
    // far away: single lit cells of a coarser grid stand for the windows, so a tower keeps its dark parts
    float k = exp2(clamp(ceil(log2(max(max(pw.x, pw.y) * 1.6, 1.0))), 0.0, 5.0)); vec2 e = floor(g / k); float r3 = ch(e, seed + 3.0);
    vec3 far = lamp * step(r3, on * 0.55) * in1 * cover * (0.35 + 0.5 * ch(e, seed + 5.0));
    cityGlow = uHouseK * 0.5 * mix(lamp * win * step(r1, on) * (0.45 + 0.55 * r2), far, away);
  }
  return o * mix(0.62, 1.0, smoothstep(0.0, 16.0, v)); // deep streets are dark
}`;
function cityMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHouseK = houseK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aW; attribute vec4 aC; attribute vec4 aK; varying vec3 vW; varying vec4 vC; flat varying vec4 vK;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = aW; vC = aC; vK = aK;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = facade();')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += cityGlow;');
  };
  m.customProgramCacheKey = () => 'kowloon-walls';
  patchCloudShadow(m);
  return m;
}
function streetMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHouseK = houseK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aR; varying vec4 vR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aR;');
    // aR: metres from the middle, metres along, half width, kind (0 two ways, 1 one way, 2 concrete side)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vR; uniform float uHouseK;').replace('#include <color_fragment>', `#include <color_fragment>
      { float x = vR.x, hw = vR.z, px = fwidth(x) + 0.001, py = fwidth(vR.y); vec3 a = vec3(0.075, 0.077, 0.08);
        if (vR.w > 1.5) a = vec3(0.36, 0.35, 0.33);
        else {
          a = mix(vec3(0.27, 0.265, 0.25), a, 1.0 - smoothstep(hw - 1.5 - px, hw - 1.5 + px, abs(x))); // pavements
          float n = max(1.0, floor((hw * 2.0 - 3.0) / 3.3)), w = (hw * 2.0 - 3.0) / n, q = (x + hw - 1.5) / w, d = abs(q - floor(q + 0.5)) * w, k = floor(q + 0.5);
          float line = (1.0 - smoothstep(0.07, 0.07 + px, d)) * step(0.5, k) * step(k, n - 0.5), mid = vR.w < 0.5 ? step(abs(k - n * 0.5), 0.6) : 0.0, dash = mix(step(fract(vR.y / 9.0), 0.4), 1.0, mid);
          a = mix(a, vec3(0.6), line * mix(dash, 0.4, smoothstep(2.0, 7.0, py)) * min(1.0, 0.16 / px));
        }
        diffuseColor.rgb = a; }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (uHouseK > 0.0 && vR.w < 1.5) { float p = fract(vR.y / 32.0) - 0.5, far = smoothstep(6.0, 18.0, fwidth(vR.y)); totalEmissiveRadiance += vec3(1.0, 0.58, 0.24) * uHouseK * 0.055 * mix(0.25 + 0.8 * exp(-p * p * 18.0), 0.6, far); }`);
  };
  m.customProgramCacheKey = () => 'kowloon-streets';
  patchCloudShadow(m);
  return m;
}
// boxes one metre a side with their own colours; glow: how much of the colour shines after dark; glyphs: lines of strokes like characters
function boxMaterial(glow, glyphs) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHouseK = houseK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; flat varying vec4 vS;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vB = position; vS = vec4(s, fract(instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71)); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; flat varying vec4 vS; uniform float uHouseK; float gl;').replace('#include <color_fragment>', `#include <color_fragment>
      gl = 1.0;
      ${glyphs ? `{ vec2 p = vec2(vB.z * vS.z, vB.y * vS.y); float cell = vS.z * 0.86; vec2 g = vec2(p.x / cell + 0.5, p.y / cell), c = floor(g), f = (g - c - 0.5) / 0.78 + 0.5; float a = max(fwidth(p.x), fwidth(p.y)) / cell;
        vec2 s = floor(f * 6.0); float bar = step(0.42, fract(sin(dot(vec2(s.y, c.y), vec2(41.3, 17.9)) + vS.w * 91.0) * 951.1)) * step(0.35, fract(f.y * 6.0)), post = step(0.7, fract(sin(dot(vec2(s.x, c.y), vec2(23.7, 61.1)) + vS.w * 47.0) * 713.7)) * step(0.3, fract(f.x * 6.0));
        float ink = max(bar, post) * step(0.0, f.x) * step(f.x, 1.0) * step(0.0, f.y) * step(f.y, 1.0); ink = mix(ink, 0.4, smoothstep(0.06, 0.2, a));
        vec3 pen = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) > 0.3 ? vec3(0.4, 0.02, 0.01) : vec3(0.75, 0.68, 0.45); diffuseColor.rgb = mix(diffuseColor.rgb, pen, ink); gl = 0.6 + ink; }` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (uHouseK * ${glow.toFixed(2)} * gl);`);
  };
  m.customProgramCacheKey = () => `kowloon-boxes-${glow}-${glyphs ? 1 : 0}`;
  patchCloudShadow(m);
  return m;
}
const ints = (s) => { const u = inflateSync(b64bytes(s)); return new Int16Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)); };

export class City {
  constructor(field) {
    this.field = field;
    this.F = FAR.find((f) => f.id === 'HKG');
    this.group = new THREE.Group();
    this.group.position.set(this.F.x, 0, this.F.z);
    this.group.visible = false;
    this.tiles = [];
    this.flash = null;
  }
  // no random trees and houses where the real city stands (src/chunks.js)
  covers(x, z, tree = false) {
    if (z > this.F.z + 40000 || z < this.F.z - 40000) return false;
    const a = x - this.F.x, b = z - this.F.z;
    if (!CITY.boxes.some((q) => a > q[0] && a < q[2] && b > q[1] && b < q[3])) return false;
    if (!tree) return true;
    if (!this.taken) this.mark();
    return this.taken.has(Math.floor(a / 40) * 4096 + Math.floor(b / 40));
  }
  mark() {
    this.taken = new Set();
    const D = (this.data = this.data || ints(CITY.buildings));
    for (let o = 0; o < D.length; o += 5 + D[o] * 2) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < D[o]; k++) {
        const x = D[o + 3] + D[o + 5 + k * 2] / 5, z = D[o + 4] + D[o + 6 + k * 2] / 5;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      for (let i = Math.floor((x0 - 5) / 40); i <= Math.floor((x1 + 5) / 40); i++) for (let j = Math.floor((z0 - 5) / 40); j <= Math.floor((z1 + 5) / 40); j++) this.taken.add(i * 4096 + j);
    }
    const S = (this.streets = this.streets || ints(CITY.roads));
    for (let o = 0; o < S.length; o += 5 + S[o] * 3) for (let k = 0; k < S[o]; k++) this.taken.add(Math.floor((S[o + 3] + S[o + 5 + k * 3] / 5) / 40) * 4096 + Math.floor((S[o + 4] + S[o + 6 + k * 3] / 5) / 40));
  }
  // everything at once, while the stage loads; ap: the old airport (its approach carries the lead-in lights)
  build(ap) {
    if (this.built) return;
    this.built = true;
    const F = this.F, ground = (x, z) => this.field.height(x + F.x, z + F.z), rnd = mulberry32(1998);
    const D = this.data || ints(CITY.buildings), S = this.streets || ints(CITY.roads);
    const path = ap ? Array.from({ length: 40 }, (_, i) => { const p = ap.finalPoint(0, 300 + i * 130); return [p.x - F.x, p.z - F.z]; }) : [];
    const near = (x, z) => path.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x, p[1] - z)), 1e9);
    this.roofs = []; // the roofs under the last part of the approach: x, y, z
    const huts = [], aerials = [], signs = [], mat = cityMaterial();
    for (let o = 0; o < D.length;) {
      // the buildings of one tile (they are stored tile by tile)
      const tx = Math.floor(D[o + 3] / TILE), tz = Math.floor(D[o + 4] / TILE), start = o, now = D[o + 2] > 7;
      while (o < D.length && Math.floor(D[o + 3] / TILE) === tx && Math.floor(D[o + 4] / TILE) === tz && D[o + 2] > 7 === now) o += 5 + D[o] * 2;
      this.tile(D, start, o, tx * TILE, tz * TILE, ground, near, rnd, mat, { huts, aerials, signs }, now);
    }
    this.street(S, ground, rnd);
    const B = buildBridges(this.group, (la, lo) => [(lo - F.lon) * F.mLon, -(la - F.lat) * F.mLat], ground);
    this.tiles.push(...B.parts);
    this.bridges = B;
    this.boxes(signs, boxMaterial(0.55, true));
    const lines = new Float32Array(aerials.length * 36);
    aerials.forEach(([x, y, z, h, a], i) => { // a mast with a fish-bone aerial
      const dx = Math.cos(a), dz = Math.sin(a), q = i * 36, seg = (k, ...v) => lines.set(v, q + k * 6);
      seg(0, x, y, z, x, y + h, z);
      seg(1, x - dx * 0.9, y + h, z - dz * 0.9, x + dx * 0.9, y + h, z + dz * 0.9);
      for (let k = 0; k < 4; k++) { const t = -0.8 + k * 0.5, w = 0.55 - k * 0.07; seg(2 + k, x + dx * t - dz * w, y + h, z + dz * t + dx * w, x + dx * t + dz * w, y + h, z + dz * t - dx * w); }
    });
    if (aerials.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(lines, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x4c4c4a }));
      this.group.add(l);
      this.tiles.push({ m: l, x: path[10][0], z: path[10][1], r: 2500, far: 1500 });
    }
    if (ap) {
      this.hill(ground);
      this.lead(ap);
    }
    this.group.traverse((q) => { q.layers.set(1); q.updateMatrix(); q.matrixAutoUpdate = false; });
    this.group.updateMatrixWorld(true);
    this.data = this.streets = this.roofs = null;
  }
  tile(D, from, to, X, Z, ground, near, rnd, mat, out, now) {
    const P = [], N = [], W = [], C = [], K = [], big = [], low = [], small = []; // low: buildings under 16 m, left out from LOW m, where they are a pixel high; small: what stands on the roofs, left out from FINE m
    let I = big;
    const quad = (a, b, y0, y1, u0, u1, top, c, k, s, off = 0) => { // from a to b seen from outside, right to left
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = Math.round(((b[1] - a[1]) / l) * 127), nz = Math.round((-(b[0] - a[0]) / l) * 127), n = P.length / 3;
      P.push(b[0] - X, y0, b[1] - Z, a[0] - X, y0, a[1] - Z, a[0] - X, y1, a[1] - Z, b[0] - X, y1, b[1] - Z);
      W.push(u1, y0 - off, top, u0, y0 - off, top, u0, y1 - off, top, u1, y1 - off, top);
      for (let i = 0; i < 4; i++) { N.push(nx, 0, nz, 0); C.push(...c, 255); K.push(k, s, 0, 0); }
      I.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const lid = (R, y, c, k, s) => {
      const n = P.length / 3, T = THREE.ShapeUtils.triangulateShape(R.map((p) => new THREE.Vector2(p[0], p[1])), []);
      for (const p of R) { P.push(p[0] - X, y, p[1] - Z); N.push(0, 127, 0, 0); W.push(p[0] - X, p[1] - Z, 0); C.push(...c, 255); K.push(k, s, 0, 0); }
      for (const [a, b, d] of T) { const f = (R[b][0] - R[a][0]) * (R[d][1] - R[a][1]) - (R[b][1] - R[a][1]) * (R[d][0] - R[a][0]) > 0; I.push(n + a, n + (f ? d : b), n + (f ? b : d)); }
    };
    let hi = 0;
    for (let o = from; o < to; o += 5 + D[o] * 2) {
      const n = D[o], h = D[o + 1] / 10, k = D[o + 2] & 7, x0 = D[o + 3], z0 = D[o + 4], R = [];
      for (let i = 0; i < n; i++) R.push([x0 + D[o + 5 + i * 2] / 5, z0 + D[o + 6 + i * 2] / 5]);
      let y = Infinity;
      for (let i = 0; i < n; i += Math.max(1, n >> 2)) y = Math.min(y, ground(R[i][0], R[i][1]));
      if (y < 1) y = Math.max(y, 2); // quays
      const seed = Math.floor(rnd() * 255), pal = WALLS[k], q = pal[Math.floor(rnd() * pal.length)], sh = 0.86 + rnd() * 0.24, c = q.map((v) => Math.min(255, Math.round(v * sh))), top = y + h;
      hi = Math.max(hi, top);
      const body = h < 16 ? low : big;
      I = body;
      let long = 0, li = 0;
      for (let i = 0; i < n; i++) {
        const a = R[i], b = R[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), bays = l < 2.2 ? 0 : Math.max(1, Math.round(l / BAY[k]));
        quad(a, b, y - 5, top, bays ? 0 : -1, bays || -1, h, c, k, seed, y);
        if (l > long) { long = l; li = i; }
      }
      lid(R, top, c, 6, seed);
      // what stands on the roof, along the longest wall
      const a = R[li], b = R[(li + 1) % n], ux = (b[0] - a[0]) / long, uz = (b[1] - a[1]) / long, ix = -uz, iz = ux; // inwards
      let A = 0, cx = 0, cz = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) { A += R[j][0] * R[i][1] - R[i][0] * R[j][1]; cx += R[i][0] / n; cz += R[i][1] / n; }
      A /= 2;
      const dn = near(cx, cz), put = (t, d, w, e, v, col) => { // a box with its middle at t along the wall and d inwards
        const m = [a[0] + ux * t + ix * d, a[1] + uz * t + iz * d], at = (p, r) => [m[0] + ux * p + ix * r, m[1] + uz * p + iz * r];
        const B = [at(-w / 2, -e / 2), at(w / 2, -e / 2), at(w / 2, e / 2), at(-w / 2, e / 2)];
        if (!B.every((p) => pip(p, R))) return;
        I = small;
        for (let i = 0; i < 4; i++) quad(B[i], B[(i + 1) % 4], top, top + v, -1, -1, v, col, 7, seed, top);
        lid(B, top + v, col, 7, seed);
        I = body;
      };
      if (A > 110 && h > 9 && long > 7) {
        const e = Math.min(5, A / long - 2), light = c.map((v) => Math.min(255, v + 14));
        if (e > 1.6) {
          put(long * (0.25 + 0.2 * rnd()), 1.4 + e / 2, Math.min(5.5, long * 0.4), e, 2.7 + rnd() * 1.6, light);
          if (long > 14) put(long * (0.65 + 0.2 * rnd()), 1.4 + e / 2, 3 + rnd() * 3, Math.min(e, 3.4), 2 + rnd() * 1.6, light);
        }
        if (k === 0 && dn < 2600) for (let i = 0; i < 3; i++) if (rnd() < 0.6) put(long * rnd(), 1.5 + rnd() * (A / long - 3), 2.5 + rnd() * 3.5, 2.2 + rnd() * 2, 2 + rnd() * 0.7, HUTS[Math.floor(rnd() * HUTS.length)]);
      }
      if (dn < 1300 && h > 12 && k < 3) {
        for (let i = 0; i < 3; i++) { const p = [a[0] + ux * long * rnd() + ix * (0.8 + rnd() * 5), a[1] + uz * long * rnd() + iz * (0.8 + rnd() * 5)]; if (pip(p, R)) out.aerials.push([p[0], top, p[1], 2.5 + rnd() * 3, rnd() * 3.1]); }
        if (this.roofs) this.roofs.push([cx, top, cz]);
      } else if (this.roofs && dn < 260) this.roofs.push([cx, top, cz]);
      // sign boards at right angles to the walls of the old streets
      if ((k === 0 || k === 4) && h > 14 && dn < 2600) for (let i = 0; i < n * 2; i++) if (rnd() < 0.6) {
        const p = R[i % n], q2 = R[(i + 1) % n], l = Math.hypot(q2[0] - p[0], q2[1] - p[1]); if (l < 7) continue;
        const t = 0.15 + rnd() * 0.7, nx = (q2[1] - p[1]) / l, nz = -(q2[0] - p[0]) / l, w = 0.9 + rnd() * 1.3, v = 2.2 + rnd() * 5, by = y + 4.5 + rnd() * Math.max(1, Math.min(9, h - v - 6));
        out.signs.push([p[0] + (q2[0] - p[0]) * t + nx * (0.3 + w / 2), by, p[1] + (q2[1] - p[1]) * t + nz * (0.3 + w / 2), 0.25, v, w, Math.atan2(nx, nz), SIGNS[Math.floor(rnd() * SIGNS.length)]]);
      }
    }
    I = big.concat(low, small);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(N), 4, true));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(W, 3));
    g.setAttribute('aC', new THREE.BufferAttribute(Uint8Array.from(C), 4, true));
    g.setAttribute('aK', new THREE.BufferAttribute(Uint8Array.from(K), 4, true));
    g.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(X, 0, Z);
    this.group.add(m);
    this.tiles.push({ m, x: X + TILE / 2, z: Z + TILE / 2, r: 900, far: hi > 90 ? FARTHEST : 16000, big: big.length, low: big.length + low.length, now });
  }
  street(S, ground, rnd) {
    const T = new Map(), lamps = [], carsAll = [], carsNow = [], up = (x, z) => ground(x, z);
    for (let o = 0; o < S.length; o += 5 + S[o] * 3) {
      const n = S[o], hw = S[o + 1] / 20 + 1.5, one = S[o + 2] & 2 ? 1 : 0, hung = S[o + 2] & 4, now = !!(S[o + 2] & 8), cars = now ? carsNow : carsAll, busy = S[o + 2] & 1, x0 = S[o + 3], z0 = S[o + 4], P = [];
      for (let k = 0; k < n; k++) P.push([x0 + S[o + 5 + k * 3] / 5, z0 + S[o + 6 + k * 3] / 5, S[o + 7 + k * 3] / 10]);
      const key = `${Math.floor(x0 / 2000)},${Math.floor(z0 / 2000)},${now}`;
      if (!T.has(key)) T.set(key, { X: Math.floor(x0 / 2000) * 2000, Z: Math.floor(z0 / 2000) * 2000, P: [], N: [], R: [], I: [], now });
      const t = T.get(key), E = [];
      let len = 0;
      for (let k = 0; k < n; k++) {
        const a = P[Math.max(0, k - 1)], b = P[Math.min(n - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, rx = -(b[1] - a[1]) / l, rz = (b[0] - a[0]) / l, p = P[k];
        if (k) len += Math.hypot(p[0] - P[k - 1][0], p[1] - P[k - 1][1]);
        const L = [p[0] - rx * hw, p[1] - rz * hw], Q = [p[0] + rx * hw, p[1] + rz * hw], y0 = Math.max(1.5, up(p[0], p[1]), up(...L), up(...Q)) + 0.3, y = p[2] >= 1000 ? Math.max(y0, p[2] - 1000) : y0 + p[2]; // (from 1000: height over the sea)
        E.push({ L, Q, y, len, lift: y - y0, dx: rz, dz: -rx });
      }
      const face = (a, b, w0, w1, kind, y0, y1, nx, ny, nz) => { // a strip between two cross sections
        const i = t.P.length / 3;
        t.P.push(a[0][0] - t.X, y0[0], a[0][1] - t.Z, a[1][0] - t.X, y0[1], a[1][1] - t.Z, b[0][0] - t.X, y1[0], b[0][1] - t.Z, b[1][0] - t.X, y1[1], b[1][1] - t.Z);
        t.R.push(w0, a[2], hw, kind, w1, a[2], hw, kind, w0, b[2], hw, kind, w1, b[2], hw, kind);
        for (let j = 0; j < 4; j++) t.N.push(nx, ny, nz, 0);
        t.I.push(i, i + 1, i + 3, i, i + 3, i + 2);
      };
      for (let k = 0; k + 1 < n; k++) {
        const a = E[k], b = E[k + 1];
        face([a.L, a.Q, a.len], [b.L, b.Q, b.len], -hw, hw, one, [a.y, a.y], [b.y, b.y], 0, 127, 0);
        if (Math.max(a.lift, b.lift) > 0.8) { // the deck of a flyover: its sides, and a column
          const s = 1.3, nx = Math.round(-a.dz * 127), nz = Math.round(a.dx * 127);
          face([a.Q, a.Q, a.len], [b.Q, b.Q, b.len], hw, hw, 2, [a.y + 0.8, a.y - s], [b.y + 0.8, b.y - s], nx, 0, nz);
          face([a.L, a.L, a.len], [b.L, b.L, b.len], hw, hw, 2, [a.y - s, a.y + 0.8], [b.y - s, b.y + 0.8], -nx, 0, -nz);
          if (a.lift > 3 && !hung) cars.push([P[k][0], a.y - a.lift - 1, P[k][1], a.lift > 15 ? 3 : 1.6, a.lift + 1 - s, a.lift > 15 ? 3 : 1.6, 0, COLUMN]);
        }
        // traffic, keeping left
        const l = b.len - a.len, dir = Math.atan2(b.dx, b.dz);
        if (busy && l > 8) for (let j = 0; j < l / 16; j++) if (rnd() < 0.3) {
          const f = rnd(), side = one ? (rnd() * 2 - 1) * Math.max(0, hw - 3.4) : (rnd() < 0.5 ? -1 : 1) * Math.max(1.7, (hw - 1.5) * (0.3 + 0.35 * rnd())), v = rnd(), bus = v < 0.1, van = v > 0.82;
          const x = P[k][0] + (P[k + 1][0] - P[k][0]) * f - a.dz * side, z = P[k][1] + (P[k + 1][1] - P[k][1]) * f + a.dx * side, y = a.y + (b.y - a.y) * f;
          const size = bus ? [2.5, 4.3, 11.5] : van ? [2, 2.6, 5.6] : [1.75, 1.4, 4.4];
          cars.push([x, y, z, size[0], size[1], size[2], dir, bus ? CARS[0] : v < 0.38 ? CARS[1] : CARS[2 + Math.floor(rnd() * (CARS.length - 2))]]);
        }
        if (busy && !now && Math.floor(b.len / 32) !== Math.floor(a.len / 32)) lamps.push(P[k + 1][0], b.y + 8, P[k + 1][1]);
      }
    }
    const mat = streetMaterial();
    for (const t of T.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(t.N), 4, true));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(t.R, 4));
      g.setIndex(t.I);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.position.set(t.X, 0, t.Z);
      m.renderOrder = 1;
      this.group.add(m);
      this.tiles.push({ m, x: t.X + 1000, z: t.Z + 1000, r: 1600, far: 9000, now: t.now });
    }
    const paint = boxMaterial(0.03, false);
    this.boxes(carsAll, paint);
    this.boxes(carsNow, paint, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
    this.lamps = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffb060, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.add(this.lamps);
  }
  // instanced boxes standing on their y: [x, y, z, w, h, l, bearing, colour], a mesh a square of 1.5 km
  boxes(L, mat, now = false) {
    const T = new Map(), geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    for (const b of L) { const k = `${Math.floor(b[0] / 1500)},${Math.floor(b[2] / 1500)}`; if (!T.has(k)) T.set(k, []); T.get(k).push(b); }
    for (const l of T.values()) {
      const im = new THREE.InstancedMesh(geo, mat, l.length), X = Math.floor(l[0][0] / 1500) * 1500, Z = Math.floor(l[0][2] / 1500) * 1500;
      l.forEach((b, i) => { im.setMatrixAt(i, m4.compose(p.set(b[0] - X, b[1], b[2] - Z), q.setFromAxisAngle(Y, b[6]), s.set(b[3], b[4], b[5]))); im.setColorAt(i, col.setRGB(...b[7])); });
      im.position.set(X, 0, Z);
      im.computeBoundingSphere();
      this.group.add(im);
      this.tiles.push({ m: im, x: X + 750, z: Z + 750, r: 1100, far: 3500, now });
    }
  }
  // the checkerboard hill: a wooded hill whose cut slopes, facing the beam in the west, are painted in white and orange-red
  // squares, two fields either side of a red and white mast (photographs of 1997; sizes ESTIMATED)
  hill(ground) {
    const F = this.F, x0 = (114.1843 - F.lon) * F.mLon, z0 = -(22.3357 - F.lat) * F.mLat, H = 80, R0 = 185, base = ground(x0 + 230, z0) - 6;
    const P = [], I = [], N = 72, M = 30, th = -Math.PI / 2; // th: the way the painted slope looks (west)
    for (let j = 0; j <= M; j++) for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, t = j / M, r = t * R0; // from the top outwards
      let y = H * (t < 0.16 ? 1 : Math.pow(Math.cos(((t - 0.16) / 0.84) * Math.PI * 0.5), 1.25));
      const face = Math.max(0, Math.cos(a - th)); // the cut: steeper below the top
      if (face > 0.55 && t > 0.16 && t < 0.62) y = Math.min(y, H - (r - 0.16 * R0) * 0.95);
      const bump = t > 0.2 && t < 1 ? Math.sin(a * 7 + j) * 1.5 + Math.sin(a * 13 - j * 2) : 0;
      P.push(Math.sin(a) * r, base + Math.max(0, y + (face > 0.55 && t < 0.62 ? 0 : bump)), Math.cos(a) * r);
      if (j < M) { const i1 = (i + 1) % N, k = j * N; I.push(k + i, k + N + i, k + N + i1, k + i, k + N + i1, k + i1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHouseK = houseK;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvP = vec3(position.x, position.y - ${base.toFixed(1)}, position.z);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uHouseK; float board;').replace('#include <color_fragment>', `#include <color_fragment>
        { float n = fract(sin(dot(floor(vP.xz / 3.0), vec2(12.99, 78.23))) * 43758.5), m = fract(sin(dot(floor(vP.xz / 9.0), vec2(39.3, 11.1))) * 24634.6);
          vec3 c = mix(vec3(0.035, 0.075, 0.022), vec3(0.075, 0.12, 0.04), 0.6 * n + 0.4 * m);
          float side = abs(vP.z), h = vP.y, in1 = step(vP.x, 0.0) * step(4.0, side) * step(side, 58.0) * step(${(H - 34).toFixed(1)}, h) * step(h, ${(H - 1.2).toFixed(1)}); board = in1;
          float bare = step(vP.x, 0.0) * step(side, 66.0) * step(${(H - 48).toFixed(1)}, h); c = mix(c, vec3(0.30, 0.25, 0.17) * (0.8 + 0.3 * n), bare * 0.85);
          vec2 q = vec2(side - 4.0, h - ${(H - 34).toFixed(1)}) / vec2(6.0, 4.6); float a = mod(floor(q.x) + floor(q.y), 2.0); vec3 paint = mix(vec3(0.66, 0.65, 0.61), vec3(0.55, 0.075, 0.03), a) * (0.88 + 0.16 * n);
          diffuseColor.rgb = mix(c, paint, in1); }`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * board * uHouseK * 0.5;'); // floodlit
    };
    mat.customProgramCacheKey = () => 'checkerboard';
    patchCloudShadow(mat);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x0, 0, z0);
    this.group.add(m);
    const mast = [];
    for (let k = 0; k < 9; k++) mast.push([x0 - 22, base + H - 4 + k * 4.5, z0, 1.5, 4.5, 1.5, 0, lin(k % 2 ? 0xe8e4da : 0xc4351c)]);
    mast.push([x0 + 6, base + H, z0 + 16, 9, 4, 13, 0.2, lin(0xe6e3d8)]);
    this.boxes(mast, boxMaterial(0.06, false));
    this.hillAt = { x: x0 + F.x, z: z0 + F.z, y: base + H };
  }
  // the lead-in lights of the turn: white flashes that run along the roofs from the hill to the runway, a pair of steady ones at each
  lead(ap) {
    const F = this.F, B = ap.bendOf(0), at = [];
    for (let d = B.start + 900; d > 760; d -= 150) {
      const p = ap.finalPoint(0, d), x = p.x - F.x, z = p.z - F.z;
      let y = this.field.height(p.x, p.z) + 6, best = 45, bx = x, bz = z;
      for (const r of this.roofs) { const q = Math.hypot(r[0] - x, r[2] - z); if (q < best) { best = q; bx = r[0]; bz = r[2]; y = r[1] + 5; } }
      at.push([bx, y, bz]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at.flat(), 3));
    g.setAttribute('aN', new THREE.Float32BufferAttribute(at.map((_, i) => i), 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uN: { value: at.length }, uK: { value: 1 } },
      vertexShader: `attribute float aN; uniform float uT, uN, uK; varying float vA; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float t = fract(uT * 0.5) * (uN + 6.0) - aN, f = step(0.0, t) * exp(-t * 1.6);
        float d = length(p.xyz); vA = (0.5 + 1.6 * f) * uK * (1.0 - smoothstep(5000.0, 9000.0, d)); gl_PointSize = clamp(2600.0 / d, 2.5, 9.0) * (1.0 + 1.3 * f); }`,
      fragmentShader: 'varying float vA; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * vA * pow(max(0.0, 1.0 - r), 1.5), 1.0); }'
    });
    this.flash = new THREE.Points(g, mat);
    this.flash.frustumCulled = false;
    this.flash.renderOrder = 6;
    this.group.add(this.flash);
  }
  update(cp, clock) {
    const on = !!this.built && Math.abs(cp.x - this.F.x) < 60000 && Math.abs(cp.z - this.F.z) < 60000;
    this.group.visible = on;
    if (!on) return;
    const x = cp.x - this.F.x, z = cp.z - this.F.z, n = houseK.value; // old: a flight at Kai Tak, in 1998 (src/world.js prepareEast)
    this.bridges.night(n);
    for (const t of this.tiles) {
      const d = Math.hypot(t.x - x, t.z - z, cp.y * 0.7) - t.r;
      t.m.visible = d < t.far && !(t.now && this.old) && (!t.night || n > 0.02);
      if (t.low) t.m.geometry.setDrawRange(0, d < FINE ? Infinity : d < LOW ? t.low : t.big);
    }
    this.lamps.visible = n > 0.02;
    this.lamps.material.opacity = Math.min(1, n) * 0.55;
    if (this.flash) { this.flash.material.uniforms.uT.value = clock; this.flash.material.uniforms.uK.value = 0.55 + 0.45 * Math.min(1, n); }
  }
}
const HUTS = [0x6d7a80, 0x8c5a44, 0x5e7a6c, 0x9a958a, 0x7c8790, 0xa39a86].map((h) => byte(lin(h)));
const SIGNS = [0xb5201a, 0xb5201a, 0xd9b31c, 0xe6e0cf, 0x14713a, 0x1c4d9c, 0xc8501e, 0xe9e4d6].map(lin);
const CARS = [0xb0181a, 0xb01818, 0xe4e4e0, 0x2c2e31, 0x8d9196, 0x35527a, 0xc7c2b2, 0x1f5a40].map(lin); // red double-deckers, red taxis, the others
const COLUMN = lin(0xa6a39a);
function pip(p, R) {
  let c = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++)
    if ((R[i][1] > p[1]) !== (R[j][1] > p[1]) && p[0] < ((R[j][0] - R[i][0]) * (p[1] - R[i][1])) / (R[j][1] - R[i][1]) + R[i][0]) c = !c;
  return c;
}
