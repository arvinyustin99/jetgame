// Where the replay's two far cameras stand: `field`, 200 m from the runway's edge and about 500 m past the PAPI lights; and
// `terminal`, in front of the closest terminal building, high enough to look over parked aircraft. Both choose a place from
// which most of the landing can be seen: not behind a building, not behind a hill.
import { clamp } from './util.js';

export const FIELD_M = 200, PAST_PAPI_M = 500;
const FIELD_UP = 5, TERMINAL_UP = 14, OFF_WALL = 5; // m
const TALL = 15; // m, a building whose height is not given
const NOT_FOR_PEOPLE = /CARGO|FREIGHT|KERB|ENTRANCE|OLD/i;

const inside = (P, a, b) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if (P[i][1] > b !== P[j][1] > b && a < (P[j][0] - P[i][0]) * (b - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
};
// does the line from A to B cross the outline P?
const crosses = (P, A, B) => {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if (side(A, B, P[i]) > 0 !== side(A, B, P[j]) > 0 && side(P[i], P[j], A) > 0 !== side(P[i], P[j], B) > 0) return true;
  return false;
};
const boxed = (pts) => {
  const a = pts.map((p) => p[0]), b = pts.map((p) => p[1]);
  return { pts, a0: Math.min(...a), a1: Math.max(...a), b0: Math.min(...b), b1: Math.max(...b) };
};

// ap: the airport as landed at (its local frame lies along the runway); path: [{ x, y, z }] the landing from the last
// kilometre on; ground(x, z): height; papi: { along, left }, m past the threshold and to the left of the centre line
export function replaySpots(ap, dir, path, ground, papi) {
  const { sg, thrA } = ap.rwyEnd(dir), base = ap.base || ap; // outlines are in the airport's frame, `ap` is in its runway's
  const here = (a, b) => {
    const w = base.toWorld(a, b), l = ap.toLocal(w.x, w.z);
    return [l.a, l.b];
  };
  const houses = (base.buildingsG || []).filter((q) => q.pts.length > 2)
    .map((q) => ({ name: q.name || '', style: q.style || '', top: (q.roof && q.roof.heightM ? q.roof.heightM + (q.roof.baseM || 0) + (q.roof.riseM || 0) : TALL), ...boxed(q.pts.map((p) => here(p[0], p[1]))) }));
  const aims = path.map((p) => {
    const l = ap.toLocal(p.x, p.z);
    return { a: l.a, b: l.b, y: p.y };
  });
  // the share of the landing that can be seen from [a, b], `up` m above the ground there
  const seen = (a, b, y) => {
    let n = 0;
    for (const t of aims) {
      const A = [a, b], B = [t.a, t.b], a0 = Math.min(a, t.a), a1 = Math.max(a, t.a), b0 = Math.min(b, t.b), b1 = Math.max(b, t.b);
      let clear = !houses.some((q) => q.top > y - ap.elev - 1 && q.a1 > a0 && q.a0 < a1 && q.b1 > b0 && q.b0 < b1 && crosses(q.pts, A, B));
      for (let i = 1; clear && i < 6; i++) {
        const w = ap.toWorld(a + (t.a - a) * i / 6, b + (t.b - b) * i / 6);
        clear = ground(w.x, w.z) < y + (t.y - y) * i / 6 + 1;
      }
      if (clear) n++;
    }
    return n / Math.max(1, aims.length);
  };
  const place = (a, b, up) => {
    const w = ap.toWorld(a, b);
    return { x: w.x, z: w.z, y: Math.max(ground(w.x, w.z), ap.elev) + up, a, b };
  };
  const free = (a, b, m) => !houses.some((q) => a > q.a0 - m && a < q.a1 + m && b > q.b0 - m && b < q.b1 + m
    && (inside(q.pts, a, b) || [[m, 0], [-m, 0], [0, m], [0, -m]].some(([u, v]) => inside(q.pts, a + u, b + v))));
  const best = (list) => list.reduce((w, c) => {
    const at = place(c.a, c.b, c.up), view = seen(c.a, c.b, at.y), cost = c.cost + 1500 * (1 - view);
    return !w || cost < w.cost ? { ...at, view, cost } : w;
  }, null);

  // 200 m from the edge, on the side of the PAPI lights if it can be seen from there
  const field = [];
  for (const side of [Math.sign(papi.left) || 1, -(Math.sign(papi.left) || 1)])
    for (const off of [0, -60, 60, -120, 120, -180, 180]) {
      const a = thrA + sg * clamp(papi.along + PAST_PAPI_M + off, 0, ap.length - 60), b = -sg * side * (ap.W2 + FIELD_M);
      if (free(a, b, 12)) field.push({ a, b, up: FIELD_UP, cost: Math.abs(off) + (side === Math.sign(papi.left) ? 0 : 250) });
    }
  if (!field.length) field.push({ a: thrA + sg * (papi.along + PAST_PAPI_M), b: -sg * (Math.sign(papi.left) || 1) * (ap.W2 + FIELD_M), up: 25, cost: 0 });

  // the terminal: along the walls that look at the runway
  const mid = thrA + sg * Math.min(ap.length / 2, papi.along + 300), far = (a, b) => Math.hypot(a - mid, b);
  const halls = houses.filter((q) => !NOT_FOR_PEOPLE.test(q.name) && /terminal/i.test(q.name + q.style));
  const walls = [];
  for (const q of halls) {
    const P = q.pts;
    P.forEach((p, i) => {
      const r = P[(i + 1) % P.length], L = Math.hypot(r[0] - p[0], r[1] - p[1]);
      if (L < 12) return;
      const n = Math.max(1, Math.round(L / 60));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, a = p[0] + (r[0] - p[0]) * t, b = p[1] + (r[1] - p[1]) * t;
        let u = (r[1] - p[1]) / L, v = -(r[0] - p[0]) / L;
        if (inside(P, a + u, b + v)) [u, v] = [-u, -v];
        if (v * -b + u * (mid - a) <= 0) continue; // looks away from the runway
        const c = [a + u * OFF_WALL, b + v * OFF_WALL];
        if (free(c[0], c[1], 2)) walls.push({ a: c[0], b: c[1], up: TERMINAL_UP, cost: far(c[0], c[1]) });
      }
    });
  }
  // airports without outlines: the terminal's face behind its stands
  if (!walls.length)
    for (const T of ap.terminals || []) {
      if (/cargo/i.test(T.name || '')) continue;
      const S = T.stands || [], p = T.faceA ? T.faceA(T.sc) : S.length
        ? { a: S.reduce((s, q) => s + q.a + 30 * q.na, 0) / S.length, b: S.reduce((s, q) => s + q.b + 30 * q.nb, 0) / S.length }
        : T.a != null && T.b != null ? { a: T.a, b: T.b } : null;
      if (!p) continue;
      const [a, b] = here(p.a, p.b);
      walls.push({ a, b, up: TERMINAL_UP, cost: far(a, b) });
    }
  walls.sort((p, q) => p.cost - q.cost);
  return { field: best(field), terminal: walls.length ? best(walls.slice(0, 50)) : null };
}
