import * as THREE from 'three';
import { T3 } from './terminal3.js';

// contemporary "winged" terminal (PKU Sultan Syarif Kasim II, data/aerodromes/WIBB graph.json building
// style "contemporary-glass-wing"): a glass box with a thin facade on the graph footprint, and a roof in three
// parts — a main central part (30 m wide) along the building and, on each side, a curved aluminium roof that
// overlaps it slightly, curves down past the walls and overhangs them. The wings reach toward the two ends of
// the building (PKU: north and south) and the main roof spans it the short way across the middle. The wings taper toward their outer edge
// and sweep back a little, so from above the building reads as a pair of wings.
//
// Geometry: x = a, y = up (base y = 0), z = b (the airport's local frame, as buildTerminal3).
// Returns { glass, main, alu, dark } geometry lists (curtain wall, main roof, aluminium wings, columns/soffit).

export function buildWingTerminal(footprint, opts = {}) {
  // options left undefined keep their defaults (a graph building without a roof block, e.g. YIA)
  const K = {
    wallH: 15,
    mainW: 30,
    overhang: 9,
    wingsAt: 'ends',
    ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v != null))
  };
  const out = { glass: [], main: [], alu: [], dark: [] };
  let P = footprint.map(([a, b]) => [a, b]);
  if (P.length > 2) {
    const f = P[0], l = P[P.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) P.pop();
  }
  if (P.length < 3) return out;
  const n = P.length, H = K.wallH, tile = T3.pane * T3.panesPerTile;
  const geo = (pos, uv, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (idx) g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // frame of the footprint: long axis u, short axis v (from its longest edge), centre and half sizes
  let best = 0, ux = 1, uz = 0;
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L > best) {
      best = L;
      ux = (q[0] - p[0]) / L;
      uz = (q[1] - p[1]) / L;
    }
  }
  let vx = -uz, vz = ux;
  // wings at the two ends of the building (default, PKU: north and south): the main roof spans the short way
  // across the middle and the wings reach along the long axis; wingsAt: 'sides' puts them on the long sides
  if (K.wingsAt !== 'sides') {
    const ox = ux, oz = uz;
    ux = vx;
    uz = vz;
    vx = -ox;
    vz = -oz;
  }
  let cx = 0, cz = 0;
  for (const [a, b] of P) {
    cx += a / n;
    cz += b / n;
  }
  let L = 0, W = 0;
  for (const [a, b] of P) {
    L = Math.max(L, Math.abs((a - cx) * ux + (b - cz) * uz));
    W = Math.max(W, Math.abs((a - cx) * vx + (b - cz) * vz));
  }
  const at = (s, t, h) => [cx + ux * s + vx * t, h, cz + uz * s + vz * t]; // s along, t across

  // 1. curtain wall on the footprint: glass texture in world metres (thin mullions), an outward winding
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n];
    area2 += p[0] * q[1] - q[0] * p[1];
  }
  if (area2 < 0) P.reverse();
  {
    const pos = [], uv = [];
    let s0 = 0;
    for (let i = 0; i < n; i++) {
      const p = P[i], q = P[(i + 1) % n], Lq = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const v = [[p, 0], [q, 0], [q, H], [p, H]],
        us = [s0, s0 + Lq, s0 + Lq, s0].map((s) => s / tile),
        vs = [0, 0, H, H].map((h) => h / tile);
      for (const k of [0, 2, 1, 0, 3, 2]) {
        pos.push(v[k][0][0], v[k][1], v[k][0][1]);
        uv.push(us[k], vs[k]);
      }
      s0 += Lq;
    }
    out.glass.push(geo(pos, uv));
  }
  // flat roof deck on the glass box (under the wings, closes any gap seen from a low angle)
  {
    const tri = THREE.ShapeUtils.triangulateShape(P.map(([a, b]) => new THREE.Vector2(a, b)), []), pos = [];
    for (const [i0, i1, i2] of tri) for (const k of [i0, i2, i1]) pos.push(P[k][0], H - 0.1, P[k][1]);
    out.dark.push(geo(pos));
  }

  // 2. main roof: a raised box 30 m wide along the whole building, past both ends by the overhang
  const hw = K.mainW / 2, Lm = L + K.overhang * 0.6, mainTop = H + 4;
  {
    const c = [[-Lm, -hw], [Lm, -hw], [Lm, hw], [-Lm, hw]], pos = [];
    const quad = (a, b, cc, d) => {
      for (const p of [a, b, cc, a, cc, d]) pos.push(...p);
    };
    const top = c.map(([s, t]) => at(s, t, mainTop)), bot = c.map(([s, t]) => at(s, t, H - 0.2));
    quad(top[0], top[3], top[2], top[1]); // up
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(bot[i], bot[j], top[j], top[i]);
    }
    out.main.push(geo(pos));
    // clerestory glazing band along both long sides of the main roof
    const gp = [], gu = [];
    for (const sg of [-1, 1]) {
      const t = sg * (hw + 0.05),
        p0 = at(-Lm + 4, t, H + 0.6),
        p1 = at(Lm - 4, t, H + 0.6),
        p2 = at(Lm - 4, t, mainTop - 0.6),
        p3 = at(-Lm + 4, t, mainTop - 0.6);
      const len = 2 * (Lm - 4),
        U = [0, len / tile, len / tile, 0],
        V = [0, 0, 3.4 / tile, 3.4 / tile],
        v = [p0, p1, p2, p3];
      for (const k of sg > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
        gp.push(...v[k]);
        gu.push(U[k], V[k]);
      }
    }
    out.glass.push(geo(gp, gu));
  }

  // 3. the two aluminium wings: from just inside the main roof's edge (overlapping it slightly) across and
  // down past the wall, overhanging it; cambered section, tapered and swept planform
  const NT = 14, t0 = hw - 3, t1 = W + K.overhang;
  const wingH = (k) => mainTop - 0.6 + 2.4 * Math.sin(Math.PI * k) - (mainTop - 0.6 - (H - 1.2)) * k * k; // camber, then curving down
  // over the building the wing keeps its full length (the roof overhangs every wall, the ends included); past
  // the wall line it tapers and sweeps back, which gives the winged outline from above
  const past = (k) => Math.max(0, (t0 + (t1 - t0) * k - W) / (t1 - W));
  const wingHalf = (k) => (L + K.overhang) * (1 - 0.38 * Math.pow(past(k), 1.4)); // taper
  const wingSweep = (k) => -0.2 * L * Math.pow(past(k), 1.4); // swept back
  for (const sg of [-1, 1]) {
    const pos = [], idx = [];
    for (let i = 0; i <= NT; i++) {
      const k = i / NT, t = t0 + (t1 - t0) * k, h = wingH(k), half = wingHalf(k), sweep = wingSweep(k);
      pos.push(...at(sweep - half, sg * t, h), ...at(sweep + half, sg * t, h));
      if (i) {
        const a = (i - 1) * 2;
        idx.push(...(sg > 0 ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]));
      }
    }
    out.alu.push(geo(pos, null, idx));
    // thin fascia along the wing's outer edge and its two ends
    const h1 = wingH(1), half = wingHalf(1), sw = wingSweep(1);
    const e0 = at(sw - half, sg * t1, h1), e1 = at(sw + half, sg * t1, h1);
    const fp = [
      ...e0,
      ...e1,
      e1[0],
      e1[1] - 0.7,
      e1[2],
      ...e0,
      e1[0],
      e1[1] - 0.7,
      e1[2],
      e0[0],
      e0[1] - 0.7,
      e0[2]
    ];
    out.alu.push(geo(fp));
    // slender columns under the overhang, leaning in toward the wall
    const kc = (W + K.overhang * 0.65 - t0) / (t1 - t0);
    for (let s = -L + 12; s <= L - 12; s += 24) {
      if (Math.abs(s + wingSweep(kc)) > wingHalf(kc) - 3) continue;
      const top = at(s + wingSweep(kc), sg * (W + K.overhang * 0.65), wingH(kc) - 0.15),
        base = at(s, sg * (W + 2.5), 0);
      const dx = top[0] - base[0], dy = top[1] - base[1], dz = top[2] - base[2], len = Math.hypot(dx, dy, dz);
      const c = new THREE.CylinderGeometry(0.22, 0.3, len, 6).translate(0, len / 2, 0);
      c.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(dx / len, dy / len, dz / len)
      )));
      c.translate(base[0], base[1], base[2]);
      out.dark.push(c.index ? c.toNonIndexed() : c);
    }
  }
  return out;
}
