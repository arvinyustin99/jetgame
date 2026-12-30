// Geometry of a route flown in arcs: straight legs joined by turns. Heading 0 = north (-z), 90 = east (+x); a right turn is positive.
import { DEG, NM, clamp, wrapPi } from './util.js';

const G = 9.81;
export const BANK = 25; // degrees: the size of an arc
export const MAX_BANK = 30; // the most used where the legs are short
export const SHARP = 120; // degrees: a sharper turn crosses the waypoint first, then flies straight to the next one
export const MIN_DIRECT = 1 * NM; // the smallest arc after a point that was crossed first
const STRAIGHT = 3; // seconds wings level between two arcs

export const radius = (V, bankDeg = BANK) => (V * V) / (G * Math.tan(bankDeg * DEG));
export const speedFor = (R, bankDeg) => Math.sqrt(R * G * Math.tan(bankDeg * DEG));
const course = (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z));

// After point p was crossed on course c0: an arc to the side dir until the nose points at q, then straight to q, not back
// onto the line p-q. Returns the turn, the new course and the length of the new leg, or null when q is inside the circle.
export function direct(p, c0, dir, R, q) {
  const o = { x: p.x + Math.cos(c0) * dir * R, z: p.z + Math.sin(c0) * dir * R }, d = Math.hypot(q.x - o.x, q.z - o.z);
  if (d <= R) return null;
  const c = wrapPi(course(o, q) + dir * Math.asin(R / d));
  let turn = (dir * (c - c0)) % (2 * Math.PI);
  if (turn < 0) turn += 2 * Math.PI;
  if (turn > 2 * Math.PI - 1e-6) turn = 0;
  return { th: dir * turn, c, L: Math.sqrt(d * d - R * R) };
}

// pts: start, the corners, end. Each { x, z }, a corner also V (m/s), over (cross it first) and R (an arc already begun).
// Returns the corners with their arcs and the whole path as lines and arcs.
export function planArcs(pts) {
  const n = pts.length - 1, legs = [], C = [null];
  for (let i = 0; i < n; i++) legs.push({ L: Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z), c: course(pts[i], pts[i + 1]) });
  for (let i = 1; i < n; i++) {
    const p = pts[i], c0 = legs[i - 1].c, th = wrapPi(legs[i].c - c0), over = !!p.over || Math.abs(th) > SHARP * DEG, reach = over ? 0 : Math.tan(Math.abs(th) / 2);
    const c = { i, th, over, before: reach, after: reach, want: p.R || Math.max(radius(p.V), over ? MIN_DIRECT : 0), fixed: !!p.R, V: p.V, gap: p.V * STRAIGHT };
    C.push(c);
    if (!over) continue;
    // the leg after it is a new one, straight to the next point: smaller arcs, both alike, until the next turn fits on it
    const q = pts[i + 1], dir = Math.sign(th) || 1;
    for (let f = 1; f > 0.02; f -= 0.02) {
      const R = c.fixed ? c.want : c.want * f, way = direct(p, c0, dir, R, q);
      if (!way) continue;
      c.direct = { R, ...way };
      const t = i + 1 < n ? Math.abs(wrapPi(course(q, pts[i + 2]) - way.c)) : 0;
      const need = t && t <= SHARP * DEG && !q.over ? Math.tan(t / 2) * (q.R || radius(q.V) * f) + Math.max(c.gap, q.V * STRAIGHT) : 0;
      if (way.L >= need) break;
    }
    c.th = c.direct.th;
    legs[i] = { L: c.direct.L, c: c.direct.c };
  }
  // two turns share the leg between them: first in proportion, then each takes what the other leaves
  const room = (i) => Math.max(0, legs[i].L - (C[i] && C[i + 1] ? Math.max(C[i].gap, C[i + 1].gap) : 0));
  const after = (i) => (C[i] ? C[i].R * C[i].after : 0), before = (i) => (C[i] ? C[i].R * C[i].before : 0);
  for (const c of C) if (c) c.R = c.want;
  const scale = legs.map((_, i) => {
    const a = C[i], b = C[i + 1], used = after(i) + before(i + 1);
    if (used <= room(i)) return 1;
    const held = (a && a.fixed ? after(i) : 0) + (b && b.fixed ? before(i + 1) : 0);
    return clamp((room(i) - held) / Math.max(1, used - held), 0.02, 1);
  });
  for (const c of C) if (c && !c.fixed) c.R = c.want * Math.min(c.before ? scale[c.i - 1] : 1, scale[c.i]);
  for (const c of C)
    if (c && !c.fixed && !c.over && Math.abs(c.th) > 1e-3)
      c.R = clamp(Math.min(
        c.before ? (room(c.i - 1) - after(c.i - 1)) / c.before : Infinity,
        (room(c.i) - before(c.i + 1)) / Math.max(1e-6, c.after)
      ), c.R, c.want);

  for (const c of C) if (c && c.over) c.R = c.direct.R;

  const prims = [], at = { x: pts[0].x, z: pts[0].z };
  let part = 0, corner = 1;
  const line = (x, z) => {
    const L = Math.hypot(x - at.x, z - at.z);
    prims.push({ corner, part: part++, x: at.x, z: at.z, c: course(at, { x, z }), L, k: 0 });
    at.x = x;
    at.z = z;
  };
  const arc = (c0, turn, R) => {
    const p = { corner, part: part++, x: at.x, z: at.z, c: c0, L: Math.abs(turn) * R, k: Math.sign(turn) / R };
    prims.push(p);
    const e = pointAt(p, p.L);
    at.x = e.x;
    at.z = e.z;
  };
  for (let i = 1; i < n; i++) {
    const c = C[i], p = pts[i], c0 = legs[i - 1].c;
    corner = i;
    part = 0;
    const lead = c.R * c.before;
    line(p.x - Math.sin(c0) * lead, p.z + Math.cos(c0) * lead);
    c.start = { ...at };
    c.lead = lead;
    arc(c0, c.th, c.R);
    c.end = { ...at };
  }
  corner = n;
  part = 0;
  line(pts[n].x, pts[n].z);
  return { corners: C, prims, legs };
}

// The point s metres along a line or an arc, with its heading.
export function pointAt(p, s) {
  if (!p.k) return { x: p.x + Math.sin(p.c) * s, z: p.z - Math.cos(p.c) * s, c: p.c };
  const c = p.c + p.k * s;
  return { x: p.x + (Math.cos(p.c) - Math.cos(c)) / p.k, z: p.z + (Math.sin(p.c) - Math.sin(c)) / p.k, c };
}

// Where a position is along a line or an arc: s metres on, x metres to the right of it, c the heading there.
export function locate(p, x, z) {
  if (!p.k) {
    const dx = x - p.x, dz = z - p.z;
    return { s: dx * Math.sin(p.c) - dz * Math.cos(p.c), x: dx * Math.cos(p.c) + dz * Math.sin(p.c), c: p.c };
  }
  const R = 1 / p.k, cx = p.x + Math.cos(p.c) * R, cz = p.z + Math.sin(p.c) * R; // R < 0 for a left turn
  const dx = x - cx, dz = z - cz, dir = Math.sign(R);
  const head = Math.atan2(-dz * dir, -dx * dir); // the heading along the circle there
  let turned = wrapPi(head - p.c) * dir;
  if (turned < -Math.PI / 2) turned += 2 * Math.PI; // an arc may go on past half a circle
  return { s: turned * Math.abs(R), x: dir * (Math.abs(R) - Math.hypot(dx, dz)), c: head };
}

export function sample(prims, step = 400) {
  const out = [];
  for (const p of prims) {
    const n = p.k ? Math.max(2, Math.ceil(p.L / step)) : 1;
    for (let i = 0; i < n; i++) out.push(pointAt(p, (p.L * i) / n));
  }
  const l = prims[prims.length - 1];
  out.push(pointAt(l, l.L));
  return out;
}
