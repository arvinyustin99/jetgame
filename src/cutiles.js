import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { tileOf } from './wangtiles.js';

// The shape of the low thick cloud of Cloudy weather (cufields.js), laid without a repeating pattern: Wang tiles with coloured corners, as for
// the high clouds (wangtiles.js). Before, one square was repeated every 24 km, which showed from cruise.
// R: heads (domes on domes), G: fine billows, B: broad unevenness, A: where the layer opens, spread evenly over 0 ... 1, so a cut at 1 - c leaves about the share c.
export const CUT = { size: 256, cells: 64 }; // texels of a tile; the arrangement comes back after so many tiles (400 to 1,950 km)
const N = CUT.size, M = CUT.cells;

let _data = null;
export function cuTileData() {
  if (_data) return _data;
  const rnd = mulberry32(7717), out = new Float32Array(N * N * 4 * 16), s = (t) => t * t * (3 - 2 * t), any = (n) => Float32Array.from({ length: n }, () => rnd());
  const corners = (t) => [t & 1, (t >> 1) & 1, (t >> 2) & 1, t >> 3];
  // round heads on a jittered grid of g x g places a tile. The outermost places and those just outside belong to the corners and edges, so
  // neighbouring tiles agree about them. → for each tile its N x N heights
  const domes = (g, r0, r1) => {
    const corner = any(8 * 3), across = any(8 * g * 3), down = any(8 * g * 3), W = g + 2;
    return (t) => {
      const c = corners(t), inner = any(g * g * 3), best = new Float32Array(N * N), k = g / (N - 1);
      for (let j = -1; j <= g; j++)
        for (let i = -1; i <= g; i++) {
          const left = i < 1, right = i > g - 2, top = j < 1, low = j > g - 2, sx = left ? i + 1 : i - g + 1, sy = top ? j + 1 : j - g + 1; // 0 before the edge, 1 after it
          let a = inner, q = (j * g + i) * 3;
          if ((left || right) && (top || low)) [a, q] = [corner, ((c[(right ? 1 : 0) + (low ? 2 : 0)] * 2 + sx) * 2 + sy) * 3];
          else if (top || low) [a, q] = [across, (((low ? c[2] * 2 + c[3] : c[0] * 2 + c[1]) * 2 + sy) * g + i) * 3];
          else if (left || right) [a, q] = [down, (((right ? c[1] * 2 + c[3] : c[0] * 2 + c[2]) * 2 + sx) * g + j) * 3];
          const cx = i + a[q], cy = j + a[q + 1], r = r0 + r1 * a[q + 2], up = 0.55 + 0.45 * a[q + 2];
          const x1 = Math.min(N - 1, Math.floor((cx + r) / k)), y1 = Math.min(N - 1, Math.floor((cy + r) / k));
          for (let y = Math.max(0, Math.ceil((cy - r) / k)); y <= y1; y++)
            for (let x = Math.max(0, Math.ceil((cx - r) / k)); x <= x1; x++) {
              const m = 1 - ((cx - x * k) ** 2 + (cy - y * k) ** 2) / (r * r);
              if (m > 0) best[y * N + x] = Math.max(best[y * N + x], up * Math.sqrt(m));
            }
        }
      return best;
    };
  };
  // smooth noise of g x g cells a tile, added with weight w
  const noise = (g, w) => {
    const corner = any(2), across = any(4 * (g + 1)), down = any(4 * (g + 1));
    return (t, F) => {
      const c = corners(t), a = any((g + 1) * (g + 1)), W = g + 1;
      for (let i = 1; i < g; i++) {
        a[i] = across[(c[0] * 2 + c[1]) * W + i];
        a[g * W + i] = across[(c[2] * 2 + c[3]) * W + i];
        a[i * W] = down[(c[0] * 2 + c[2]) * W + i];
        a[i * W + g] = down[(c[1] * 2 + c[3]) * W + i];
      }
      [a[0], a[g], a[g * W], a[g * W + g]] = c.map((v) => corner[v]);
      for (let y = 0, k = 0; y < N; y++) {
        const q = y / (N - 1) * g, j = Math.min(g - 1, q | 0), v = s(q - j);
        for (let x = 0; x < N; x++, k++) {
          const p = x / (N - 1) * g, i = Math.min(g - 1, p | 0), u = s(p - i), h = j * W + i, e = a[h] + (a[h + 1] - a[h]) * u, f = a[h + W] + (a[h + W + 1] - a[h + W]) * u;
          F[k] += w * (e + (f - e) * v);
        }
      }
    };
  };
  const D1 = domes(5, 0.42, 0.5), D2 = domes(13, 0.62, 0.36), D3 = domes(31, 0.62, 0.36);
  const B = [noise(3, 0.65), noise(6, 0.35)], G = [noise(2, 0.2), noise(5, 0.36), noise(11, 0.28), noise(23, 0.16)], gaps = new Float32Array(N * N * 16);
  for (let t = 0; t < 16; t++) {
    const d1 = D1(t), d2 = D2(t), d3 = D3(t), b = new Float32Array(N * N), a = gaps.subarray(t * N * N, (t + 1) * N * N);
    for (const f of B) f(t, b);
    for (const f of G) f(t, a);
    for (let i = 0, k = t * N * N * 4; i < N * N; i++, k += 4) {
      out[k] = (d1[i] * 0.72 + d2[i] * 0.2 + d3[i] * 0.08);
      out[k + 1] = (0.6 * d3[i] + 0.4 * d2[i]);
      out[k + 2] = b[i];
    }
  }
  const h = new Float64Array(4096);
  for (const v of gaps) h[v * 4095 | 0]++;
  for (let i = 1; i < 4096; i++) h[i] += h[i - 1];
  for (let i = 0; i < gaps.length; i++) {
    const q = gaps[i] * 4095, k = q | 0; // between two steps of the table, or its edges show as lines
    out[i * 4 + 3] = ((k ? h[k - 1] : 0) + (h[k] - (k ? h[k - 1] : 0)) * (q - k)) / gaps.length;
  };
  return (_data = out);
}
const at = (i, j) => { // the tile of a cell
  const w = (v) => ((v % M) + M) % M;
  return corner4(w(i), w(j));
};
// a corner beyond the last is the first again, so the arrangement closes
let _index = null;
function corner4(i, j) {
  if (!_index) {
    _index = new Uint8Array(M * M);
    const bit = (a, b) => tileOf(a % M, b % M) & 1;
    for (let b = 0; b < M; b++)
      for (let a = 0; a < M; a++) _index[b * M + a] = bit(a, b) | (bit(a + 1, b) << 1) | (bit(a, b + 1) << 2) | (bit(a + 1, b + 1) << 3);
  }
  return _index[j * M + i];
}

export function cuTextures() {
  // half floats: in 256 steps the smooth heads show contour lines close by
  const tiles = new THREE.DataArrayTexture(Uint16Array.from(cuTileData(), (v) => THREE.DataUtils.toHalfFloat(v)), N, N, 16), D = new Uint8Array(M * M * 4);
  tiles.format = THREE.RGBAFormat;
  tiles.type = THREE.HalfFloatType;
  tiles.wrapS = tiles.wrapT = THREE.ClampToEdgeWrapping;
  tiles.magFilter = THREE.LinearFilter;
  tiles.minFilter = THREE.LinearMipmapLinearFilter;
  tiles.generateMipmaps = true;
  tiles.needsUpdate = true;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) D[(j * M + i) * 4] = at(i, j);
  const index = new THREE.DataTexture(D, M, M);
  index.magFilter = index.minFilter = THREE.NearestFilter;
  index.needsUpdate = true;
  return { tiles, index };
}

// cuT(p, cell, lod): the endless texture at p (m), a tile being `cell` m wide
export const CUT_GLSL = `precision highp sampler2DArray; uniform sampler2DArray tCu; uniform sampler2D tCuI;
  vec4 cuT(vec2 p, float cell, float lod) {
    vec2 q = p / cell, f = floor(q); ivec2 i = ivec2(f) & ${M - 1}; float k = floor(texelFetch(tCuI, i, 0).r * 255.0 + 0.5);
    return textureLod(tCu, vec3((q - f) * ${((N - 1) / N).toFixed(6)} + ${(0.5 / N).toFixed(6)}, k), min(lod, 6.0));
  }`;
// where the low cloud opens: three sizes of tile together, so the edge of a bank breaks up into clusters and single cloudlets.
// A sum is no longer spread evenly; cutFor(c) gives the value above which the share c lies.
export const OPEN = { far: 30500, mid: 12000, near: 4000, w: [0.46, 0.36, 0.18] };
export const openAt = (x, z) => OPEN.w[0] * cuTileAt(x, z, OPEN.far)[3] + OPEN.w[1] * cuTileAt(x, z, OPEN.mid)[3] + OPEN.w[2] * cuTileAt(x, z, OPEN.near)[3];
let _cut = null;
export function cutFor(c) {
  if (!_cut) {
    const n = 20000, v = new Float32Array(n), S = OPEN.far * M;
    for (let i = 0; i < n; i++) v[i] = openAt(((i * 0.754877666) % 1) * S, ((i * 0.569840291) % 1) * S);
    v.sort();
    _cut = Float32Array.from({ length: 101 }, (_, i) => v[Math.min(n - 1, Math.floor(i / 100 * n))]);
  }
  const q = Math.min(0.9999, Math.max(0, 1 - c)) * 100, i = q | 0;
  return _cut[i] + (_cut[i + 1] - _cut[i]) * (q - i);
}
// the same in JavaScript → [heads, billows, broad, opening]
export function cuTileAt(x, z, cell) {
  const D = cuTileData(), i = Math.floor(x / cell), j = Math.floor(z / cell), t = at(i, j) * N * N;
  const u = (x / cell - i) * (N - 1), v = (z / cell - j) * (N - 1), a = Math.min(N - 2, u | 0), b = Math.min(N - 2, v | 0), p = u - a, q = v - b, o = (t + b * N + a) * 4;
  return [0, 1, 2, 3].map((c) => ((D[o + c] * (1 - p) + D[o + 4 + c] * p) * (1 - q) + (D[o + N * 4 + c] * (1 - p) + D[o + N * 4 + 4 + c] * p) * q));
}
