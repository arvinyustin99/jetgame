import * as THREE from 'three';

// Kualanamu passenger terminal (v1.14, WIMM.structures.json "kno-terminal"), built from the chart's T_BLD outline:
// glass curtain walls with thin mullions (the T3 curtain-wall texture) and slim columns just outside them, under
// five aluminium roof units laid along the building's long axis. Each unit has two roof sides that curve down to
// the long walls (north-east and south-west at WIMM) from a glazed ridge strip; the units meet at raised aluminium
// ribs. The roof overhangs the walls, so walls and columns reach up to the roof's underside wherever they stand.
//
// Footprint in the airport frame (a, b); geometry x = a, y = up (base 0), z = b. Returns
// { glass, roof, soffit, fascia, skylight, columns } geometry lists.

export const KNO_TERMINAL = {
  height: 16,      // eave height at the roof edge (m)
  rise: 9,         // ridge above the eave
  units: 5,        // roof units along the long axis
  overhang: 7,     // roof edge outside the walls
  slab: 0.9,       // roof thickness at the edge
  ridgeHalf: 2.2,  // half width of the glazed ridge strip
  colStep: 12, colOut: 2.4, colW: 0.45, // slim columns
  ribH: 1.4,       // the rib between two units, above the higher roof
  pane: 3.5, panesPerTile: 4, maxEdge: 9,
};

export function buildKnoTerminal(footprint, opts = {}) {
  const K = { ...KNO_TERMINAL, ...opts };
  const out = { glass: [], roof: [], soffit: [], fascia: [], skylight: [], columns: [] };
  let P = footprint.map(([a, b]) => [a, b]);
  if (P.length > 2) {
    const f = P[0], l = P[P.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) P.pop();
  }
  if (P.length < 3) return out;
  let area2 = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    area2 += p[0] * q[1] - q[0] * p[1];
  }
  if (area2 < 0) P.reverse();
  const n = P.length, tile = K.pane * K.panesPerTile;
  const edgeN = (Q, i) => {
    const p = Q[i], q = Q[(i + 1) % Q.length];
    const da = q[0] - p[0], db = q[1] - p[1], l = Math.hypot(da, db) || 1;
    return [db / l, -da / l];
  };
  const offset = (Q, d) => Q.map((p, i) => {
    const n0 = edgeN(Q, (i - 1 + Q.length) % Q.length), n1 = edgeN(Q, i);
    const k = Math.max(1 + n0[0] * n1[0] + n0[1] * n1[1], 0.35);
    return [p[0] + ((n0[0] + n1[0]) / k) * d, p[1] + ((n0[1] + n1[1]) / k) * d];
  });

  // long axis U = the longest edge; V across it
  let best = 0, U = [1, 0];
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > best) {
      best = l;
      U = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    }
  }
  const V = [-U[1], U[0]];
  const uOf = (p) => p[0] * U[0] + p[1] * U[1], vOf = (p) => p[0] * V[0] + p[1] * V[1];
  const R = offset(P, K.overhang); // roof outline
  const us = R.map(uOf), u0 = Math.min(...us), u1 = Math.max(...us), du = (u1 - u0) / K.units;
  const unitAt = (u) => Math.max(0, Math.min(K.units - 1, Math.floor((u - u0) / du)));
  // each unit's ridge: the middle of the roof outline's extent across it within the unit
  const units = [];
  for (let k = 0; k < K.units; k++) {
    const a = u0 + k * du, b = a + du, vs = [];
    for (let i = 0; i < R.length; i++) {
      const p = R[i], q = R[(i + 1) % R.length], up = uOf(p), uq = uOf(q);
      if (up >= a && up <= b) vs.push(vOf(p));
      for (const c of [a, b])
        if ((up - c) * (uq - c) < 0) {
          const t = (c - up) / (uq - up);
          vs.push(vOf(p) + (vOf(q) - vOf(p)) * t);
        }
    }
    const v0 = Math.min(...vs), v1 = Math.max(...vs);
    units.push({ a, b, vc: (v0 + v1) / 2, half: Math.max(10, (v1 - v0) / 2) });
  }
  // roof top height: the eave at the outline's extent, a curve that steepens toward the eaves
  const hAt = (k, v) => {
    const U2 = units[k], s = Math.min(1, Math.abs(v - U2.vc) / U2.half);
    return K.height + K.slab + K.rise * Math.pow(Math.cos((s * Math.PI) / 2), 0.7);
  };
  const H = (p, k = unitAt(uOf(p))) => hAt(k, vOf(p));

  const geo = (pos, uv) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  };
  // a quad between two ground points p → q, bottom y0p/y0q, top y1p/y1q, facing nn (outward)
  const quad = (pos, uv, p, q, y0p, y0q, y1p, y1q, nn, s0) => {
    const v = [[p, y0p], [q, y0q], [q, y1q], [p, y1p]], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const flip = -(q[1] - p[1]) * nn[0] + (q[0] - p[0]) * nn[1] < 0;
    const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    const uu = [s0, s0 + L, s0 + L, s0];
    for (const k of order) {
      pos.push(v[k][0][0], v[k][1], v[k][0][1]);
      if (uv) uv.push(uu[k] / tile, v[k][1] / tile);
    }
  };
  // an edge p → q cut at the unit boundaries, then into pieces of at most `step` m: [p, q, unit] pieces
  const pieces = (p, q, step) => {
    const up = uOf(p), uq = uOf(q), cuts = [0, 1];
    for (let k = 1; k < K.units; k++) {
      const c = u0 + k * du;
      if ((up - c) * (uq - c) < 0) cuts.push((c - up) / (uq - up));
    }
    cuts.sort((x, y) => x - y);
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]), res = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const t0 = cuts[i], t1 = cuts[i + 1], m = Math.max(1, Math.ceil(((t1 - t0) * L) / step));
      const k = unitAt(up + (uq - up) * ((t0 + t1) / 2));
      for (let j = 0; j < m; j++) {
        const a = t0 + ((t1 - t0) * j) / m, b = t0 + ((t1 - t0) * (j + 1)) / m;
        res.push([
          [p[0] + (q[0] - p[0]) * a, p[1] + (q[1] - p[1]) * a],
          [p[0] + (q[0] - p[0]) * b, p[1] + (q[1] - p[1]) * b],
          k,
          a * L
        ]);
      }
    }
    return res;
  };

  // ---- curtain walls up to the roof's underside, and the slim columns outside them
  {
    const pos = [], uv = [];
    let s = 0;
    for (let i = 0; i < n; i++) {
      const p = P[i], q = P[(i + 1) % n], nn = edgeN(P, i), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (const [a, b, k, sa] of pieces(p, q, 6))
        quad(pos, uv, a, b, 0, 0, H(a, k) - K.slab, H(b, k) - K.slab, nn, s + sa);
      const m = Math.max(1, Math.round(L / K.colStep));
      for (let j = 0; j <= m; j++) {
        if (j === m && i < n - 1) continue; // the corner column comes with the next edge
        const t = j / m,
          c = [p[0] + (q[0] - p[0]) * t + nn[0] * K.colOut, p[1] + (q[1] - p[1]) * t + nn[1] * K.colOut],
          h = H(c) - K.slab;
        out.columns.push(new THREE.BoxGeometry(K.colW, h, K.colW).translate(c[0], h / 2, c[1]));
      }
      s += L;
    }
    out.glass.push(geo(pos, uv));
  }

  // ---- roof surfaces: the roof outline triangulated, cut at the unit boundaries and the ridge strips, refined
  const tris = THREE.ShapeUtils.triangulateShape(R.map(([a, b]) => new THREE.Vector2(a, b)), []);
  const clip = (poly, f) => {
    // keep f(p) >= 0 (Sutherland–Hodgman against one line)
    const res = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
      if (fp >= 0) res.push(p);
      if ((fp >= 0) !== (fq >= 0)) {
        const t = fp / (fp - fq);
        res.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
    return res;
  };
  const top = [], bot = [], sky = [];
  const emit = (A, B2, C2, k, glass) => {
    const ys = [A, B2, C2].map((p) => hAt(k, vOf(p)));
    const v3 = [[A[0], ys[0], A[1]], [B2[0], ys[1], B2[1]], [C2[0], ys[2], C2[1]]];
    // upward winding: y of (v1 - v0) × (v2 - v0) > 0
    const cy = (v3[1][2] - v3[0][2]) * (v3[2][0] - v3[0][0]) - (v3[1][0] - v3[0][0]) * (v3[2][2] - v3[0][2]);
    const o = cy > 0 ? [0, 1, 2] : [0, 2, 1], ob = cy > 0 ? [0, 2, 1] : [0, 1, 2];
    if (glass) {
      for (const j of o) sky.push(v3[j][0], v3[j][1] + 0.15, v3[j][2]);
      return;
    }
    for (const j of o) top.push(...v3[j]);
    for (const j of ob) bot.push(v3[j][0], v3[j][1] - K.slab, v3[j][2]);
  };
  const refine = (A, B2, C2, k, glass) => {
    const l = [
      Math.hypot(B2[0] - A[0], B2[1] - A[1]),
      Math.hypot(C2[0] - B2[0], C2[1] - B2[1]),
      Math.hypot(A[0] - C2[0], A[1] - C2[1])
    ];
    const m = Math.max(...l);
    if (m <= K.maxEdge) return emit(A, B2, C2, k, glass);
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (m === l[0]) {
      const M = mid(A, B2);
      refine(A, M, C2, k, glass);
      refine(M, B2, C2, k, glass);
    }
    else if (m === l[1]) {
      const M = mid(B2, C2);
      refine(A, B2, M, k, glass);
      refine(A, M, C2, k, glass);
    }
    else {
      const M = mid(C2, A);
      refine(A, B2, M, k, glass);
      refine(M, B2, C2, k, glass);
    }
  };
  for (const [i, j, k3] of tris) {
    const T = [R[i], R[j], R[k3]];
    for (let k = 0; k < K.units; k++) {
      const a = units[k].a, b = units[k].b, vc = units[k].vc, rh = K.ridgeHalf;
      let S = clip(clip(T, (p) => uOf(p) - a), (p) => b - uOf(p));
      if (S.length < 3) continue;
      for (const [f, glass] of [
        [(p) => vc - rh - vOf(p), false],
        [(p) => vOf(p) - vc - rh, false],
        [(p) => rh - Math.abs(vOf(p) - vc), true]
      ]) {
        const Q = glass ? clip(clip(S, (p) => vOf(p) - (vc - rh)), (p) => vc + rh - vOf(p)) : clip(S, f);
        for (let t = 1; t < Q.length - 1; t++) refine(Q[0], Q[t], Q[t + 1], k, glass);
      }
    }
  }
  out.roof.push(geo(top));
  const sof = geo(bot), nrm = sof.attributes.normal; // lit from above like the T3 soffit (light off the apron)
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  out.soffit.push(sof);
  // skylight slots lengthways, `skylights` rows across the roof, every 18 m
  if (K.skylights) {
    const lo = Math.min(...R.map(vOf)), hi = Math.max(...R.map(vOf)), n = K.skylights;
    for (let i = 0; i < n; i++)
      for (let u2 = u0 + 24; u2 < u1 - 24; u2 += 18) {
        const v = lo + ((hi - lo) * (i + 0.5)) / n,
          k = unitAt(u2),
          at = (du2, dv) => [U[0] * (u2 + du2) + V[0] * (v + dv), U[1] * (u2 + du2) + V[1] * (v + dv)];
        if (unitAt(u2 - 6) !== unitAt(u2 + 6)) continue;
        emit(at(-6, -1), at(6, -1), at(6, 1), k, true);
        emit(at(-6, -1), at(6, 1), at(-6, 1), k, true);
      }
  }
  out.skylight.push(geo(sky));

  // ---- fascia: the roof edge band all round, and a rib where two units meet
  {
    const pos = [];
    for (let i = 0; i < R.length; i++) {
      const p = R[i], q = R[(i + 1) % R.length], nn = edgeN(R, i);
      for (const [a, b, k] of pieces(p, q, 4))
        quad(
          pos,
          null,
          a,
          b,
          H(a, k) - K.slab - 0.05,
          H(b, k) - K.slab - 0.05,
          H(a, k) + 0.1,
          H(b, k) + 0.1,
          nn,
          0
        );
    }
    for (let k = 1; k < K.units; k++) {
      // the line u = boundary, across the roof outline
      const c = u0 + k * du, cross = [];
      for (let i = 0; i < R.length; i++) {
        const p = R[i], q = R[(i + 1) % R.length], up = uOf(p), uq = uOf(q);
        if ((up - c) * (uq - c) < 0) {
          const t = (c - up) / (uq - up);
          cross.push(vOf(p) + (vOf(q) - vOf(p)) * t);
        }
      }
      cross.sort((x, y) => x - y);
      for (let j = 0; j + 1 < cross.length; j += 2) {
        const m = Math.max(1, Math.ceil((cross[j + 1] - cross[j]) / 4));
        for (let t = 0; t < m; t++) {
          const va = cross[j] + ((cross[j + 1] - cross[j]) * t) / m,
            vb = cross[j] + ((cross[j + 1] - cross[j]) * (t + 1)) / m;
          const A = [U[0] * c + V[0] * va, U[1] * c + V[1] * va],
            B2 = [U[0] * c + V[0] * vb, U[1] * c + V[1] * vb];
          const lo = (v) => Math.min(hAt(k - 1, v), hAt(k, v)) - K.slab,
            hi = (v) => Math.max(hAt(k - 1, v), hAt(k, v)) + K.ribH;
          quad(pos, null, A, B2, lo(va), lo(vb), hi(va), hi(vb), U, 0);
        }
      }
    }
    out.fascia.push(geo(pos));
  }
  return out;
}
