import * as THREE from 'three';
import { mulberry32 } from './util.js';

// The texture of the high, thin clouds (fairsky.js, skylayers.js), laid without a repeating pattern: Wang tiles with coloured corners.
// Every corner of an endless grid gets one of two colours by a hash of its place, and the four corners of a cell pick one of 2^4 = 16 tiles. What a tile
// shows at a corner depends only on that corner's colour, and along an edge only on the colours of its two corners, so any two tiles that meet fit
// without a seam, while the arrangement never repeats.
//
// Channels. R: hair, fine fibres along u; G: cloudlets; B: broad patches; A: bundles of longer streaks. B and A are spread evenly over 0 ... 1,
// so a cut at 1 - c leaves about the share c.
export const WANG = { size: 192, layers: 16 };
const N = WANG.size;

// the colour of a corner of the grid. The same sums as in WANG_GLSL
const U = (v) => v >>> 0;
export function cornerColour(i, j) {
  let h = U(Math.imul(i, 374761393) + Math.imul(j, 668265263));
  h = U(Math.imul(h ^ (h >>> 13), 1274126177));
  return (h ^ (h >>> 16)) & 1;
}
// corners: bit 0 at u = 0, v = 0; bit 1 at u = 1, v = 0; bit 2 at u = 0, v = 1; bit 3 at u = 1, v = 1
export const tileOf = (i, j) =>
  cornerColour(i, j) | (cornerColour(i + 1, j) << 1) | (cornerColour(i, j + 1) << 2) | (cornerColour(i + 1, j + 1) << 3);

let _data = null;
export function wangData() {
  if (_data) return _data;
  const rnd = mulberry32(8642), out = new Uint8Array(N * N * 4 * 16), s = (t) => t * t * (3 - 2 * t);
  // a random lattice of gx * gy cells a tile: the points on a corner come from its colour, on an edge from the colours of its ends, inside from the tile
  const lattice = (gx, gy) => {
    const pick = (n) => Float32Array.from({ length: n }, () => rnd()), corner = pick(2), across = pick(4 * (gx + 1)), down = pick(4 * (gy + 1));
    return Array.from({ length: 16 }, (_, t) => {
      const c = [t & 1, (t >> 1) & 1, (t >> 2) & 1, t >> 3], a = pick((gx + 1) * (gy + 1));
      for (let i = 1; i < gx; i++) {
        a[i] = across[(c[0] * 2 + c[1]) * (gx + 1) + i];
        a[gy * (gx + 1) + i] = across[(c[2] * 2 + c[3]) * (gx + 1) + i];
      }
      for (let j = 1; j < gy; j++) {
        a[j * (gx + 1)] = down[(c[0] * 2 + c[2]) * (gy + 1) + j];
        a[j * (gx + 1) + gx] = down[(c[1] * 2 + c[3]) * (gy + 1) + j];
      }
      a[0] = corner[c[0]];
      a[gx] = corner[c[1]];
      a[gy * (gx + 1)] = corner[c[2]];
      a[gy * (gx + 1) + gx] = corner[c[3]];
      return a;
    });
  };
  // sums of such noises into one field of all 16 tiles. list: [gx, gy, weight]
  const field = (list) => {
    const F = new Float32Array(N * N * 16);
    for (const [gx, gy, w] of list) {
      const L = lattice(gx, gy), X = new Uint16Array(N), W = new Float32Array(N);
      for (let x = 0; x < N; x++) {
        const p = x / (N - 1) * gx;
        X[x] = Math.min(gx - 1, p | 0);
        W[x] = s(p - X[x]);
      }
      for (let t = 0, k = 0; t < 16; t++) {
        const a = L[t];
        for (let y = 0; y < N; y++) {
          const q = y / (N - 1) * gy, j = Math.min(gy - 1, q | 0), v = s(q - j), r0 = j * (gx + 1), r1 = r0 + gx + 1;
          for (let x = 0; x < N; x++, k++) {
            const i = X[x], u = W[x], p0 = a[r0 + i] + (a[r0 + i + 1] - a[r0 + i]) * u, p1 = a[r1 + i] + (a[r1 + i + 1] - a[r1 + i]) * u;
            F[k] += w * (p0 + (p1 - p0) * v);
          }
        }
      }
    }
    return F;
  };
  const even = (F, ch) => {
    let lo = 9, hi = -9;
    for (const v of F) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const h = new Float64Array(4096), k = 4095 / (hi - lo);
    for (const v of F) h[(v - lo) * k | 0]++;
    for (let i = 1; i < 4096; i++) h[i] += h[i - 1];
    for (let i = 0; i < F.length; i++) out[i * 4 + ch] = 255 * h[(F[i] - lo) * k | 0] / F.length;
  };
  const hair = field([[2, 19, 0.4], [3, 41, 0.35], [4, 77, 0.25]]);
  for (let i = 0; i < hair.length; i++) out[i * 4] = 255 * s(Math.min(1, Math.max(0, (hair[i] - 0.28) / 0.44)));
  even(field([[2, 2, 0.5], [5, 5, 0.27], [10, 10, 0.15], [21, 21, 0.08]]), 2);
  even(field([[2, 5, 0.5], [3, 11, 0.32], [5, 24, 0.18]]), 3);
  // cloudlets: small round heaps on an uneven grid. The first and the last row and column of places count as the corner's or the edge's
  const GX = 15, GY = 22, dot = (n) => Float32Array.from({ length: n * 3 }, () => rnd()), corner = dot(8), across = dot(4 * 2 * GX), down = dot(4 * 2 * GY), put = (a, i, b, j) => {
    for (let k = 0; k < 3; k++) a[i * 3 + k] = b[j * 3 + k];
  };
  for (let t = 0; t < 16; t++) {
    const c = [t & 1, (t >> 1) & 1, (t >> 2) & 1, t >> 3], inner = dot(GX * GY), W = GX + 2, P = new Float32Array(W * (GY + 2) * 3); // with a rim of the neighbours' places
    for (let j = -1; j <= GY; j++)
      for (let i = -1; i <= GX; i++) {
        const k = (j + 1) * W + i + 1, left = i < 1, right = i > GX - 2, top = j < 1, low = j > GY - 2;
        const sx = left ? i + 1 : i - GX + 1, sy = top ? j + 1 : j - GY + 1; // 0 before the edge, 1 after it
        if ((left || right) && (top || low)) put(P, k, corner, (c[(right ? 1 : 0) + (low ? 2 : 0)] * 2 + sx) * 2 + sy);
        else if (top || low) put(P, k, across, ((low ? c[2] * 2 + c[3] : c[0] * 2 + c[1]) * 2 + sy) * GX + i);
        else if (left || right) put(P, k, down, ((right ? c[1] * 2 + c[3] : c[0] * 2 + c[2]) * 2 + sx) * GY + j);
        else put(P, k, inner, j * GX + i);
      }
    const best = new Float32Array(N * N), sx = GX / (N - 1), sy = GY / (N - 1);
    for (let j = -1; j <= GY; j++)
      for (let i = -1; i <= GX; i++) {
        const q = ((j + 1) * W + i + 1) * 3, cx = i + 0.5 + (P[q] - 0.5) * 0.55, cy = j + 0.5 + (P[q + 1] - 0.5) * 0.45, r = 0.45 + 0.25 * P[q + 2];
        const x1 = Math.min(N - 1, Math.floor((cx + r) / sx)), y1 = Math.min(N - 1, Math.floor((cy + r) / sy));
        for (let y = Math.max(0, Math.ceil((cy - r) / sy)); y <= y1; y++)
          for (let x = Math.max(0, Math.ceil((cx - r) / sx)); x <= x1; x++) {
            const dx = cx - x * sx, dy = cy - y * sy, m = 1 - (dx * dx + dy * dy) / (r * r);
            if (m > best[y * N + x]) best[y * N + x] = m;
          }
      }
    for (let k = 0; k < N * N; k++) if (best[k]) out[(t * N * N + k) * 4 + 1] = 255 * s(Math.min(1, best[k] * 1.25));
  }
  return (_data = out);
}

let _tex = null;
export function wangTexture() {
  if (_tex) return _tex;
  const t = new THREE.DataArrayTexture(wangData(), N, N, 16);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (_tex = t);
}

// T(q): the endless texture; a unit of q is 2 tiles. Its size on the screen is taken from q itself, which has no jumps, or the edges would show as lines
export const WANG_GLSL = `precision highp sampler2DArray; uniform sampler2DArray tWang;
  int wangC(ivec2 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; return int((h ^ (h >> 16u)) & 1u); }
  vec4 T(vec2 q) {
    q *= 2.0; vec2 f = floor(q); ivec2 i = ivec2(f); int t = wangC(i) + 2 * wangC(i + ivec2(1, 0)) + 4 * wangC(i + ivec2(0, 1)) + 8 * wangC(i + ivec2(1, 1));
    vec2 s = vec2(${((N - 1) / N).toFixed(6)}); return textureGrad(tWang, vec3((q - f) * s + ${(0.5 / N).toFixed(6)}, float(t)), dFdx(q) * s, dFdy(q) * s);
  }`;
// the same in JavaScript, nearest texel, 0 ... 1
export function wangAt(u, v, ch) {
  u *= 2;
  v *= 2;
  const i = Math.floor(u), j = Math.floor(v), D = wangData();
  return D[((tileOf(i, j) * N + Math.round((v - j) * (N - 1))) * N + Math.round((u - i) * (N - 1))) * 4 + ch] / 255;
}
