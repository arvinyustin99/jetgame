export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const FT = 0.3048;
export const KT = 0.514444;
export const NM = 1852;
export const G = 9.80665;
export const FPM = 0.00508;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export function approach(v, target, maxStep) {
  if (v < target) return Math.min(target, v + maxStep);
  return Math.max(target, v - maxStep);
}
export const wrap360 = (h) => ((h % 360) + 360) % 360;
export function wrapPi(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
export function angDiffDeg(a, b) {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}
export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x, z, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// smooth value noise on the integer lattice, 0 ... 1
export function vnoise(x, z, seed) {
  const i = Math.floor(x), j = Math.floor(z), u = smoothstep(0, 1, x - i), v = smoothstep(0, 1, z - j);
  return (hash2(i, j, seed) * (1 - u) + hash2(i + 1, j, seed) * u) * (1 - v)
    + (hash2(i, j + 1, seed) * (1 - u) + hash2(i + 1, j + 1, seed) * u) * v;
}
export function isaDensity(h) {
  const t = Math.max(0.3, 1 - 2.25577e-5 * h);
  return 1.225 * Math.pow(t, 4.2559);
}
export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}
export function fmt(n, d = 0) {
  return Number(n).toFixed(d);
}
export function headingOf(dx, dz) {
  // heading in radians (0 = north = -Z, clockwise)
  return Math.atan2(dx, -dz);
}
