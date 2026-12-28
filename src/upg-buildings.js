import * as THREE from 'three';

// Sultan Hasanuddin, Makassar (WAAA / UPG) buildings, from the verbal description of the supplied chart
// (data/airports/v2/WAAA.structures.json). Footprints are the chart's node outlines in the airport frame [a, b];
// geometry comes back in that frame (x = a, z = b, y = height above the field), the caller places it.
//   upg-folded  the passenger terminal (T_BLD, and the smaller T_BLD_S joined to its south end): glass walls with
//               very thin columns under an overhanging roof folded into a row of triangles, point up, point down,
//               like pizza slices laid side by side
//   upg-wave    the main building north-west of it (T_BLD_L): glass walls under one wavy overhanging roof
//   upg-hangar  a maintenance hangar (BLD_SK05, BLD_SK11) with its sliding doors pushed open to both ends

const geo = (pos, uv) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
};
const ccw = (pts) => {
  let P = pts.map(([a, b]) => [a, b]);
  if (P.length > 2) {
    const f = P[0], l = P[P.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) P.pop();
  }
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s < 0 ? P.reverse() : P;
};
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
const clip = (poly, f) => {
  // keep f(p) >= 0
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
// long axis of a footprint: U along its longest edge, V across
function axes(P) {
  let best = 0, U = [1, 0];
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > best) {
      best = l;
      U = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    }
  }
  return { U, V: [-U[1], U[0]] };
}

// A glass hall under a roof whose top is top(p) (roof outline = the footprint pushed out by the overhang).
// cells: convex polygons on which the roof is one plane (the folds); without them the roof is refined to maxEdge.
export function buildHall(footprint, K, top, cells) {
  const out = { glass: [], roof: [], soffit: [], fascia: [], columns: [] };
  const P = ccw(footprint);
  if (P.length < 3) return out;
  const n = P.length, tile = 14, R = offset(P, K.overhang);
  // curtain walls up to the roof's underside, in pieces of at most 4 m, and the slim columns outside them
  {
    const pos = [], uv = [];
    let s = 0;
    for (let i = 0; i < n; i++) {
      const p = P[i],
        q = P[(i + 1) % n],
        nn = edgeN(P, i),
        L = Math.hypot(q[0] - p[0], q[1] - p[1]),
        m = Math.max(1, Math.ceil(L / 4));
      for (let j = 0; j < m; j++) {
        const a = [p[0] + ((q[0] - p[0]) * j) / m, p[1] + ((q[1] - p[1]) * j) / m],
          b = [p[0] + ((q[0] - p[0]) * (j + 1)) / m, p[1] + ((q[1] - p[1]) * (j + 1)) / m];
        const ya = top(a) - K.slab, yb = top(b) - K.slab, s0 = s + (L * j) / m, s1 = s + (L * (j + 1)) / m;
        // outward winding (p → q runs counter-clockwise, outward normal nn)
        const v = [[a, 0, s0], [b, 0, s1], [b, yb, s1], [a, ya, s0]];
        for (const k of [0, 2, 1, 0, 3, 2]) {
          pos.push(v[k][0][0], v[k][1], v[k][0][1]);
          uv.push(v[k][2] / tile, v[k][1] / tile);
        }
      }
      const mc = Math.max(1, Math.round(L / K.colStep));
      for (let j = 0; j < mc; j++) {
        const t = j / mc,
          c = [p[0] + (q[0] - p[0]) * t + nn[0] * K.colOut, p[1] + (q[1] - p[1]) * t + nn[1] * K.colOut],
          h = top(c) - K.slab;
        out.columns.push(new THREE.BoxGeometry(K.colW, h, K.colW).translate(c[0], h / 2, c[1]));
      }
      s += L;
    }
    out.glass.push(geo(pos, uv));
  }
  // roof: the outline triangulated, cut along the folds (or refined), top surface and the soffit under it
  const tris = THREE.ShapeUtils.triangulateShape(R.map(([a, b]) => new THREE.Vector2(a, b)), []);
  const topP = [], bot = [];
  const emit = (A, B, C) => {
    const v3 = [A, B, C].map((p) => [p[0], top(p), p[1]]);
    const cy = (v3[1][2] - v3[0][2]) * (v3[2][0] - v3[0][0]) - (v3[1][0] - v3[0][0]) * (v3[2][2] - v3[0][2]);
    const o = cy > 0 ? [0, 1, 2] : [0, 2, 1], ob = cy > 0 ? [0, 2, 1] : [0, 1, 2];
    for (const j of o) topP.push(...v3[j]);
    for (const j of ob) bot.push(v3[j][0], v3[j][1] - K.slab, v3[j][2]);
  };
  const refine = (A, B, C) => {
    const l = [Math.hypot(B[0] - A[0], B[1] - A[1]), Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - C[0], A[1] - C[1])],
      m = Math.max(...l);
    if (cells || m <= K.maxEdge) return emit(A, B, C);
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (m === l[0]) {
      const M = mid(A, B);
      refine(A, M, C);
      refine(M, B, C);
    }
    else if (m === l[1]) {
      const M = mid(B, C);
      refine(A, B, M);
      refine(A, M, C);
    }
    else {
      const M = mid(C, A);
      refine(A, B, M);
      refine(M, B, C);
    }
  };
  for (const [i, j, k] of tris) {
    const T = [R[i], R[j], R[k]];
    if (!cells) {
      refine(...T);
      continue;
    }
    for (const cell of cells) {
      let Q = T;
      for (let e = 0; e < cell.length && Q.length >= 3; e++) {
        const p = cell[e], q = cell[(e + 1) % cell.length];
        Q = clip(Q, (x) => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0])); // left of p → q (cells counter-clockwise)
      }
      for (let t = 1; t < Q.length - 1; t++) emit(Q[0], Q[t], Q[t + 1]);
    }
  }
  out.roof.push(geo(topP));
  const sof = geo(bot), nrm = sof.attributes.normal; // lit from above (light off the apron)
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  out.soffit.push(sof);
  // fascia: the roof edge band
  const pos = [];
  for (let i = 0; i < R.length; i++) {
    const p = R[i],
      q = R[(i + 1) % R.length],
      L = Math.hypot(q[0] - p[0], q[1] - p[1]),
      m = Math.max(1, Math.ceil(L / 3));
    for (let j = 0; j < m; j++) {
      const a = [p[0] + ((q[0] - p[0]) * j) / m, p[1] + ((q[1] - p[1]) * j) / m],
        b = [p[0] + ((q[0] - p[0]) * (j + 1)) / m, p[1] + ((q[1] - p[1]) * (j + 1)) / m];
      const v = [
        [a, top(a) - K.slab - 0.05],
        [b, top(b) - K.slab - 0.05],
        [b, top(b) + 0.08],
        [a, top(a) + 0.08]
      ];
      for (const k of [0, 2, 1, 0, 3, 2]) pos.push(v[k][0][0], v[k][1], v[k][0][1]);
    }
  }
  out.fascia.push(geo(pos));
  return out;
}

export const UPG_FOLDED = {
  height: 14,
  rise: 8,
  overhang: 9,
  slab: 0.8,
  colStep: 9,
  colOut: 1.6,
  colW: 0.32,
  slice: 0
};
// the folded roof: a strip of triangles along the long axis, their points alternately on the two long edges,
// the corners alternately high and low so every triangle tilts its own way
export function buildFoldedTerminal(footprint, opts = {}) {
  const K = { ...UPG_FOLDED, ...opts };
  const P = ccw(footprint), { U, V } = axes(P), R = offset(P, K.overhang);
  const uOf = (p) => p[0] * U[0] + p[1] * U[1], vOf = (p) => p[0] * V[0] + p[1] * V[1];
  const us = R.map(uOf),
    vs = R.map(vOf),
    u0 = Math.min(...us) - 1,
    u1 = Math.max(...us) + 1,
    v0 = Math.min(...vs) - 1,
    v1 = Math.max(...vs) + 1;
  const depth = v1 - v0,
    count = Math.max(2, Math.round((u1 - u0) / (K.slice || depth * 0.75))),
    w = (u1 - u0) / count;
  const at = (u, v) => [U[0] * u + V[0] * v, U[1] * u + V[1] * v];
  const hi = K.height + K.slab + K.rise, lo = K.height + K.slab;
  // A_k on the v0 edge at u0 + k·w, B_k on the v1 edge at u0 + (k - ½)·w (one more at each end, so the strip covers the outline)
  const A = [], B = [];
  for (let k = 0; k <= count; k++) A.push({ p: at(u0 + k * w, v0), h: k % 2 ? lo : hi });
  for (let k = 0; k <= count + 1; k++) B.push({ p: at(u0 + (k - 0.5) * w, v1), h: k % 2 ? hi : lo });
  const cells = [];
  const add = (a, b, c) => {
    // counter-clockwise in (a, b), with its plane
    const T = [a, b, c], s = (b.p[0] - a.p[0]) * (c.p[1] - a.p[1]) - (b.p[1] - a.p[1]) * (c.p[0] - a.p[0]);
    if (s < 0) T.reverse();
    cells.push(T);
  };
  for (let k = 0; k <= count; k++) {
    add(B[k], A[k], B[k + 1]);
    if (k < count) add(A[k], B[k + 1], A[k + 1]);
  }
  // the edge pieces past the strip's ends (B_0 and B_last stick out half a slice): clipped away by the outline
  const plane = (T, p) => {
    const [a, b, c] = T, d = (b.p[1] - c.p[1]) * (a.p[0] - c.p[0]) + (c.p[0] - b.p[0]) * (a.p[1] - c.p[1]);
    const l1 = ((b.p[1] - c.p[1]) * (p[0] - c.p[0]) + (c.p[0] - b.p[0]) * (p[1] - c.p[1])) / d,
      l2 = ((c.p[1] - a.p[1]) * (p[0] - c.p[0]) + (a.p[0] - c.p[0]) * (p[1] - c.p[1])) / d;
    return { l1, l2, l3: 1 - l1 - l2, y: l1 * a.h + l2 * b.h + (1 - l1 - l2) * c.h };
  };
  const top = (p) => {
    let best = null;
    for (const T of cells) {
      const r = plane(T, p), m = Math.min(r.l1, r.l2, r.l3);
      if (!best || m > best.m) best = { m, y: r.y };
    }
    return best.y;
  };
  return buildHall(footprint, K, top, cells.map((T) => T.map((q) => q.p)));
}

export const UPG_WAVE = {
  height: 17,
  amp: 3.2,
  waves: 2.5,
  slope: 2,
  overhang: 12,
  slab: 0.9,
  colStep: 10,
  colOut: 2.4,
  colW: 0.38,
  maxEdge: 5
};
// one roof rolling in waves along the long axis, rising a little toward the airside
export function buildWaveTerminal(footprint, opts = {}) {
  const K = { ...UPG_WAVE, ...opts };
  const P = ccw(footprint), { U, V } = axes(P), R = offset(P, K.overhang);
  const uOf = (p) => p[0] * U[0] + p[1] * U[1], vOf = (p) => p[0] * V[0] + p[1] * V[1];
  const us = R.map(uOf),
    vs = R.map(vOf),
    u0 = Math.min(...us),
    u1 = Math.max(...us),
    v0 = Math.min(...vs),
    v1 = Math.max(...vs);
  const top = (p) => {
    const s = (uOf(p) - u0) / (u1 - u0), t = (vOf(p) - v0) / (v1 - v0);
    return K.height + K.slab + K.amp * Math.sin(s * K.waves * 2 * Math.PI) + K.slope * (t - 0.5);
  };
  return buildHall(footprint, K, top, null);
}

// hangar with the door face (footprint edge `door`) open: walls on the other three sides, a header over the
// opening, the door leaves stacked at both ends, a dark inside, a barrel roof spanning the opening
export function buildOpenHangar(pts, opt = {}) {
  const H = opt.heightM || 22, out = { wall: [], roof: [], door: [], dark: [] };
  const P = pts.map(([a, b]) => [a, b]);
  if (P.length < 4) return out;
  const i = opt.door || 0,
    p = P[i],
    q = P[(i + 1) % P.length],
    r = P[(i + 2) % P.length],
    s = P[(i + 3) % P.length];
  // frame: x along the door face (p → q), z from the face into the hangar
  const W = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = [(q[0] - p[0]) / W, (q[1] - p[1]) / W];
  const back = [(r[0] + s[0]) / 2 - (p[0] + q[0]) / 2, (r[1] + s[1]) / 2 - (p[1] + q[1]) / 2],
    Dp = Math.abs(back[0] * -ux[1] + back[1] * ux[0]);
  const into = Math.sign(back[0] * -ux[1] + back[1] * ux[0]) || 1, uz = [-ux[1] * into, ux[0] * into];
  const o = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const m = new THREE.Matrix4().set(ux[0], 0, uz[0], o[0], 0, 1, 0, 0, ux[1], 0, uz[1], o[1], 0, 0, 0, 1);
  const box = (arr, x, y, z, lx, ly, lz) =>
    arr.push(new THREE.BoxGeometry(lx, ly, lz).translate(x, y, z).applyMatrix4(m));
  const t = 0.8, dh = H * 0.84;
  box(out.wall, 0, H / 2, Dp - t / 2, W, H, t);                       // back wall
  for (const sx of [-1, 1]) box(out.wall, sx * (W / 2 - t / 2), H / 2, Dp / 2, t, H, Dp); // side walls
  box(out.wall, 0, dh + (H - dh) / 2, t / 2, W, H - dh, t);           // header over the opening
  box(out.dark, 0, H / 2, Dp - t - 0.15, W - 2 * t, H, 0.2);          // the dark inside
  for (const sx of [-1, 1]) box(out.dark, sx * (W / 2 - t - 0.15), H / 2, Dp / 2, 0.2, H, Dp - 2 * t);
  box(out.dark, 0, dh - 0.3, t + 0.5, W - 2 * t, 0.4, 1.2);           // door track under the header
  const leaves = Math.max(4, Math.round(W / 14)), lw = (W - 4) / leaves, per = Math.ceil(leaves / 2);
  for (const sx of [-1, 1])
    for (let k = 0; k < per; k++) // leaves slid to each end, one behind the other
      box(out.door, sx * (W / 2 - t - lw / 2 - k * 0.3), dh / 2, -0.4 - k * 0.7, lw, dh, 0.5);
  // barrel roof across the door width (arched ends on the door face and the back)
  const rise = W * 0.1, seg = 18, pos = [];
  for (let k = 0; k < seg; k++) {
    const x0 = -W / 2 + (W * k) / seg,
      x1 = x0 + W / seg,
      y0 = H + rise * (1 - (2 * x0 / W) ** 2),
      y1 = H + rise * (1 - (2 * x1 / W) ** 2);
    pos.push(x0, y0, 0, x1, y1, Dp, x1, y1, 0, x0, y0, 0, x0, y0, Dp, x1, y1, Dp);
    for (const z of [0, Dp]) pos.push(x0, H, z, x1, H, z, x1, y1, z, x0, H, z, x1, y1, z, x0, y0, z);
  }
  const g = geo(pos);
  g.applyMatrix4(m);
  out.roof.push(g);
  return out;
}
