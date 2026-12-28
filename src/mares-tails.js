import { smoothstep } from './util.js';
import { wangAt } from './wangtiles.js';

// The cirrus of Fair (fairsky.js) and Cloudy (skylayers.js): mare's tails. p: metres along the wind, across it; amt: 0 ... 1. Two bends sweep the hair, a long one for the group and a short one for the single
// tail; neighbours bend differently, so they fan out. Where a group thins out it ends in single hairs.
export const TAILS = `
  float tails(vec2 p, float amt) {
    float w = p.y + 7000.0 * sin(p.x / 43000.0 + 1.5 * sin(p.y / 37000.0)), hook = sin(p.x / 27000.0 + w / 11000.0) * sin(w / 19000.0 - p.x / 61000.0);
    float v = w + 2600.0 * hook * sin(p.x / 10500.0 + 2.2 * sin(w / 16000.0)) + 450.0 * sin(p.x / 4300.0 + w / 3700.0);
    float n = T(p / vec2(190000.0, 150000.0) + 0.13).b * 0.5 + T(vec2(p.x / 46000.0, v / 25000.0) + 0.41).a * 0.5, th = 1.0 - amt * 1.1, body = smoothstep(th - 0.1, th + 0.33, n);
    float hair = T(vec2(p.x / 34000.0, v / 14000.0)).r * 0.5 + T(vec2(p.x / 17000.0, v / 4300.0) + 0.37).r * 0.32 + T(vec2(p.x / 9000.0, v / 1500.0) + 0.71).r * 0.18, soft = T(vec2(p.x / 15000.0, v / 12000.0) + 0.2).b;
    return body * (smoothstep(0.6 - 0.4 * body, 1.25 - 0.3 * body, hair + 0.4 * (soft - 0.5)) * (0.3 + 0.7 * body) * (0.45 + 0.55 * soft) / max(body, 0.25) + 0.12 * soft);
  }`;
// the same in JavaScript, for the sun behind it and for the tests
export function tailsAt(x, y, amt) {
  const w = y + 7000 * Math.sin(x / 43000 + 1.5 * Math.sin(y / 37000)),
    hook = Math.sin(x / 27000 + w / 11000) * Math.sin(w / 19000 - x / 61000),
    v = w + 2600 * hook * Math.sin(x / 10500 + 2.2 * Math.sin(w / 16000)) + 450 * Math.sin(x / 4300 + w / 3700),
    n = (wangAt(x / 190000 + 0.13, y / 150000 + 0.13, 2) + wangAt(x / 46000 + 0.41, v / 25000 + 0.41, 3)) / 2,
    th = 1 - amt * 1.1,
    body = smoothstep(th - 0.1, th + 0.33, n);
  if (!body) return 0;
  const hair = wangAt(x / 34000, v / 14000, 0) * 0.5 + wangAt(x / 17000 + 0.37, v / 4300 + 0.37, 0) * 0.32 + wangAt(x / 9000 + 0.71, v / 1500 + 0.71, 0) * 0.18,
    soft = wangAt(x / 15000 + 0.2, v / 12000 + 0.2, 2);
  return body * (smoothstep(0.6 - 0.4 * body, 1.25 - 0.3 * body, hair + 0.4 * (soft - 0.5)) * (0.3 + 0.7 * body) * (0.45 + 0.55 * soft) / Math.max(body, 0.25) + 0.12 * soft);
}
