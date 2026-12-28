import * as THREE from 'three';
import { TRENCH } from './landcover.js';

// a road in a cutting under a taxiway bridge (CGK: taxiways EC1 and EC2 over the airport toll road). The ground of an
// airport is flat, so the road goes down instead of the taxiway up: a ramp, a level stretch under the decks, a ramp up again.
// The terrain is left out over the cutting (TRENCH in src/landcover.js); the taxiways' own paving runs on over the decks.
// T (structures "trench", local frame): pts [west end, east end], w, depth, flat [from, to], lanes [{ off, w, n }], bridges [[from, to]]
// Returns { part: [geometry in x = a, y = up (0 = ground), z = b] }, part 'cars' = [[a, b, turn, colour]] on the level stretch.
export const SAIL_M = 5.5; // height of the white steel sails beside the decks (ESTIMATED)

export function buildTrench(T) {
  const [p, q] = T.pts,
    L = Math.hypot(q[0] - p[0], q[1] - p[1]),
    ua = (q[0] - p[0]) / L,
    ub = (q[1] - p[1]) / L,
    hw = T.w / 2,
    [f0, f1] = T.flat,
    out = {};
  const depth = (t) => {
    const k = Math.max(0, Math.min(1, t < f0 ? t / f0 : t > f1 ? (L - t) / (L - f1) : 1));
    return T.depth * k * k * (3 - 2 * k);
  };
  const at = (t, o, h) => [p[0] + ua * t - ub * o, h, p[1] + ub * t + ua * o];
  const cuts = [...new Set([...Array(Math.ceil(L / 12) + 1).keys()].map((i) => Math.min(L, i * 12)).concat(
    f0,
    f1,
    ...T.bridges.flat()
  ))].sort((a, b) => a - b);
  const mesh = (part, pos) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    (out[part] ||= []).push(g);
  };
  const quad = (o, a, b, c, d) => o.push(...a, ...b, ...c, ...a, ...c, ...d);
  const strip = (part, o0, o1, h, t0 = 0, t1 = L) => {
    // along the road's floor, facing up
    const o = [], C = [t0, ...cuts.filter((t) => t > t0 && t < t1), t1];
    for (let i = 0; i + 1 < C.length; i++) {
      const a = C[i], b = C[i + 1];
      quad(
        o,
        at(a, o0, h - depth(a)),
        at(a, o1, h - depth(a)),
        at(b, o1, h - depth(b)),
        at(b, o0, h - depth(b))
      );
    }
    mesh(part, o);
  };
  const box = (part, lx, ly, lz, t, o, h) => {
    const g = new THREE.BoxGeometry(lx, ly, lz).rotateY(Math.atan2(-ub, ua)), c = at(t, o, h);
    g.translate(c[0], c[1], c[2]);
    (out[part] ||= []).push(g.index ? g.toNonIndexed() : g);
  };
  // floor, side walls, kerb on their top
  strip('nus_concrete', -hw, hw, 0);
  for (const s of [-1, 1]) {
    const o = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i],
        b = cuts[i + 1],
        P = [
          at(a, s * hw, -depth(a) - 0.1),
          at(b, s * hw, -depth(b) - 0.1),
          at(b, s * hw, 0.05),
          at(a, s * hw, 0.05)
        ];
      if (s < 0) quad(o, ...P);
      else quad(o, P[1], P[0], P[3], P[2]);
    }
    mesh('wall', o);
    let t = 0;
    for (const [b0, b1] of [...T.bridges, [L, L]]) {
      if (b0 - t > 1) box('wall', b0 - t, 1.3, 0.4, (t + b0) / 2, s * (hw + 0.12), 0.25);
      t = b1;
    }
  }
  // the carriageways
  const paint = [0xe4e6e6, 0xe4e6e6, 0x9aa0a4, 0x1c1e20, 0x6d7276, 0x8c2420, 0x2f4d74];
  out.cars = [];
  for (const [k, C] of T.lanes.entries()) {
    strip('road', C.off - C.w / 2, C.off + C.w / 2, 0.1);
    for (const s of [-1, 1])
      strip('roadline', C.off + s * (C.w / 2 - 0.5) - 0.1, C.off + s * (C.w / 2 - 0.5) + 0.1, 0.15);
    for (let j = 1; j < C.n; j++) {
      const o = C.off - C.w / 2 + (C.w * j) / C.n;
      for (let t = 3; t < L - 5; t += 14) strip('roadline', o - 0.08, o + 0.08, 0.15, t, t + 4);
    }
    for (let j = 0; j < C.n; j++)
      for (let t = f0 + 4 + ((j * 17 + k * 9) % 23); t < f1 - 4; t += 25 + ((j * 13 + t * 7) % 19)) {
        const c = at(t, C.off - C.w / 2 + (C.w * (j + 0.5)) / C.n, 0);
        out.cars.push([
          c[0],
          c[2],
          Math.atan2(-ub, ua) + (k ? Math.PI : 0),
          paint[Math.floor(t * 3 + j) % paint.length]
        ]);
      }
  }
  // decks: slab, fascia, a row of columns between the carriageways, the sails
  const mid = T.lanes.length > 1 ? (T.lanes[0].off + T.lanes[1].off) / 2 : 0;
  for (const [b0, b1] of T.bridges) {
    const w = b1 - b0, c = (b0 + b1) / 2;
    box('nus_concrete', w, 1.3, T.w + 6, c, 0, -0.66);
    for (let t = b0 + 5; t < b1; t += 13) box('wall', 1.1, T.depth, 1.1, t, mid, -T.depth / 2);
    for (const t of [b0, b1]) sail(t);
  }
  function sail(t) {
    // a bowed truss across the road: three curved tubes, ribs and a lattice
    const half = hw + 28,
      n = 28,
      H = SAIL_M,
      z = (i) => -half + (2 * half * i) / n,
      y = (i, k) => 0.5 + H * k * Math.max(0, 1 - (z(i) / half) ** 2);
    const bar = (a, b, r) => {
      const A = new THREE.Vector3(...at(...a)), B = new THREE.Vector3(...at(...b)), l = A.distanceTo(B);
      if (l < 0.05) return;
      const g = new THREE.BoxGeometry(r, r, l).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        B.clone().sub(A).divideScalar(l)
      )).translate(
        (A.x + B.x) / 2,
        (A.y + B.y) / 2,
        (A.z + B.z) / 2
      );
      (out.nus_white ||= []).push(g.toNonIndexed());
    };
    for (let i = 0; i < n; i++) {
      for (const [k, r] of [[1, 0.4], [0.5, 0.2], [0, 0.35]])
        bar([t, z(i), y(i, k)], [t, z(i + 1), y(i + 1, k)], r);
      if (i) bar([t, z(i), 0], [t, z(i), y(i, 1)], 0.22);
      bar([t, z(i), y(i, i % 2)], [t, z(i + 1), y(i + 1, (i + 1) % 2)], 0.14);
    }
  }
  return out;
}

// the hole in the ground: on while the airport stands, off without it. A little smaller than the walls, so no gap shows
export function openTrench(ap, on) {
  if (!ap.trenchG) return;
  const T = ap.trenchG,
    [p, q] = T.pts,
    w = (a, b) => [ap.x + ap.fx * a + ap.rx * b, ap.z + ap.fz * a + ap.rz * b];
  if (!on) {
    if (TRENCH.owner === ap) {
      TRENCH.owner = null;
      TRENCH.size.value.set(0, 0);
    }
    return;
  }
  const P = w(...p), Q = w(...q), L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
  TRENCH.owner = ap;
  TRENCH.box.value.set((P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (Q[0] - P[0]) / L, (Q[1] - P[1]) / L);
  TRENCH.size.value.set(L / 2, T.w / 2);
}
