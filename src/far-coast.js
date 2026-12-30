// The sea of the sheets off the map that have one (src/geo.js FAR, sea: true): the signed distance to the shore, measured
// before the game is built (tools/far-coast.mjs): 30 m cells round the airports, 240 m over the rest. Unpacked at the first use.
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { FAR_COAST } from './gen/far-coast.js';
import { b64bytes } from './landcover.js';

const open = new Map();
function grids(id) {
  let L = open.get(id);
  if (!L) {
    L = (FAR_COAST[id] || []).map((g) => {
      const u = inflateSync(b64bytes(g.data)), d = new Int8Array(u.buffer, u.byteOffset, g.w * g.h);
      for (let k = 0; k < d.length; k++) if (k % g.w) d[k] += d[k - 1];
      return { ...g, d };
    });
    open.set(id, L);
  }
  return L;
}
// kilometres to the shore, + on land
export function farShore(id, x, z) {
  const L = grids(id);
  for (let n = 0; n < L.length; n++) {
    const g = L[n], last = n === L.length - 1;
    let u = (x - g.x) / g.c - 0.5, v = (z - g.z) / g.c - 0.5;
    if (!last && (u < 0 || v < 0 || u > g.w - 1.001 || v > g.h - 1.001)) continue;
    u = Math.max(0, Math.min(g.w - 1.001, u));
    v = Math.max(0, Math.min(g.h - 1.001, v));
    const i = u | 0, j = v | 0, k = j * g.w + i, d = g.d;
    u -= i;
    v -= j;
    const m = ((d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + g.w] * (1 - u) + d[k + g.w + 1] * u) * v) * g.unit;
    // farther than the byte reaches: the wide grid knows
    if (!last && Math.abs(m) >= 126 * g.unit) {
      const far = farShoreOf(L[L.length - 1], x, z);
      return Math.sign(m) * Math.max(Math.abs(m), Math.sign(far) === Math.sign(m) ? Math.abs(far) * 1000 : 0) / 1000;
    }
    return m / 1000;
  }
  return 60;
}
function farShoreOf(g, x, z) {
  const i = Math.max(0, Math.min(g.w - 1, Math.floor((x - g.x) / g.c))), j = Math.max(0, Math.min(g.h - 1, Math.floor((z - g.z) / g.c)));
  return (g.d[j * g.w + i] * g.unit) / 1000;
}
