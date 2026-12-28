import * as THREE from 'three';

// Dark brown traditional Javanese joglo terminal from a 2D footprint.
// A low podium (glazed lower band, teak upper wall, flat slab), a pendopo colonnade of dark wooden
// pillars under a sloping perimeter eave, and a field of joglo roofs on a grid aligned to the footprint's
// oriented bounding box: each roof has a shallow outer skirt (emper), a steeper middle tier (penanggap)
// and a tall steep brunjung that ends in a short ridge (molo). One larger, taller main joglo sits near the
// centroid (or opts.anchor).
//
// Geometry: x = a, y = up (base y = 0), z = b. Non-indexed, flat-shaded, one geometry per material.

export const JOGLO_COLORS = {
  wall: 0x5a3a24,  // teak walls
  wood: 0x2e1c10,  // pillars, beams, tier bands
  roof: 0x4a2c1a,  // roof tiles
  roof2: 0x3b2214, // middle tier / main hall
  glass: 0x3a3328, // warm dark glazing (caller may make it emissive at night)
};

export function buildJoglo(footprint, opts = {}) {
  const H = opts.height ?? 11;            // podium height (wall top)
  const glassTop = opts.glassTop ?? H * 0.6;
  const pitch = opts.pitch ?? 62;         // roof module pitch target
  const colOff = opts.colonnade ?? 3.2;   // pillar line offset outside the wall
  const eaveOff = colOff + 1.6;           // perimeter eave reach
  const pillarStep = opts.pillarStep ?? 12;

  const out = { walls: [], roofs: [], roofs2: [], wood: [], glass: [] };
  const buf = { walls: [], roofs: [], roofs2: [], wood: [], glass: [] };

  // ---- polygon prep: drop duplicate closing point, make CCW in (a, b) ----
  let P = footprint.map(([a, b]) => [a, b]);
  if (P.length > 2) {
    const f = P[0], l = P[P.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) P.pop();
  }
  P = P.filter((p, i) => {
    const q = P[(i + 1) % P.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6;
  });
  if (P.length < 3) return out;
  let area2 = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    area2 += p[0] * q[1] - q[0] * p[1];
  }
  if (area2 < 0) P.reverse();
  const n = P.length;
  const edgeN = (i) => {
    const p = P[i], q = P[(i + 1) % n];
    const da = q[0] - p[0], db = q[1] - p[1], l = Math.hypot(da, db);
    return [db / l, -da / l];
  }; // outward

  // ---- primitive helpers ----
  const tri = (arr, p0, p1, p2, want) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-10) return; // degenerate
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) {
      const t = p1;
      p1 = p2;
      p2 = t;
    }
    arr.push(...p0, ...p1, ...p2);
  };
  const quad = (arr, p0, p1, p2, p3, want) => {
    tri(arr, p0, p1, p2, want);
    tri(arr, p0, p2, p3, want);
  };
  // oriented box: centre (a, b), half sizes along u (angle ang) and v, from y0 to y1, no bottom
  const box = (arr, a, b, hu, hv, y0, y1, ang = 0) => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => [
      a + su * hu * ca - sv * hv * sa,
      b + su * hu * sa + sv * hv * ca
    ]);
    for (let i = 0; i < 4; i++) {
      const p = C[i], q = C[(i + 1) % 4];
      const want = [(p[0] + q[0]) / 2 - a, 0, (p[1] + q[1]) / 2 - b];
      quad(arr, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], want);
    }
    quad(
      arr,
      [C[0][0], y1, C[0][1]],
      [C[1][0], y1, C[1][1]],
      [C[2][0], y1, C[2][1]],
      [C[3][0], y1, C[3][1]],
      [0, 1, 0]
    );
  };
  const inside = (a, b) => {
    let c = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [ai, bi] = P[i], [aj, bj] = P[j];
      if ((bi > b) !== (bj > b) && a < ((aj - ai) * (b - bi)) / (bj - bi) + ai) c = !c;
    }
    return c;
  };
  const edgeDist = (a, b) => {
    let d = Infinity;
    for (let i = 0; i < n; i++) {
      const p = P[i], q = P[(i + 1) % n], da = q[0] - p[0], db = q[1] - p[1], l2 = da * da + db * db;
      let f = l2 ? ((a - p[0]) * da + (b - p[1]) * db) / l2 : 0;
      f = Math.max(0, Math.min(1, f));
      d = Math.min(d, Math.hypot(p[0] + da * f - a, p[1] + db * f - b));
    }
    return d;
  };
  // mitred outward offset of the polygon
  const offset = (off) => P.map((p, i) => {
    const n0 = edgeN((i - 1 + n) % n), n1 = edgeN(i);
    let k = 1 + n0[0] * n1[0] + n0[1] * n1[1];
    k = Math.max(k, 0.35); // limit very sharp mitres
    return [p[0] + ((n0[0] + n1[0]) / k) * off, p[1] + ((n0[1] + n1[1]) / k) * off];
  });

  // ---- podium: plinth, glazed band, teak wall, flat slab ----
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], nn = edgeN(i), want = [nn[0], 0, nn[1]];
    const w = (y0, y1, arr) =>
      quad(arr, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], want);
    w(0, 0.7, buf.walls);
    w(0.7, glassTop, buf.glass);
    w(glassTop, H, buf.walls);
  }
  {
    const contour = P.map(([a, b]) => new THREE.Vector2(a, b));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      tri(buf.walls, [P[i][0], H, P[i][1]], [P[j][0], H, P[j][1]], [P[k][0], H, P[k][1]], [0, 1, 0]);
    }
  }

  // ---- pendopo colonnade: pillars on stone bases, a beam on top, a sloping eave over it ----
  const col = offset(colOff), eave = offset(eaveOff);
  const pillarTop = H - 0.4;
  for (let i = 0; i < n; i++) {
    const p = col[i], q = col[(i + 1) % n];
    const da = q[0] - p[0], db = q[1] - p[1], L = Math.hypot(da, db), ang = Math.atan2(db, da);
    const cnt = Math.max(1, Math.round(L / pillarStep));
    for (let k = 0; k < cnt; k++) {
      // vertex pillar at k = 0, the next edge adds the far one
      const a = p[0] + (da * k) / cnt, b = p[1] + (db * k) / cnt;
      box(buf.walls, a, b, 0.75, 0.75, 0, 0.5, ang);          // umpak (base)
      box(buf.wood, a, b, 0.42, 0.42, 0.5, pillarTop, ang);   // saka
    }
    box(buf.wood, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, L / 2 + 0.4, 0.35, pillarTop - 0.8, pillarTop, ang); // blandar
  }
  const eaveHi = H + 1.4, eaveLo = H - 0.5;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, nn = edgeN(i);
    const want = [nn[0] * 0.4, 1, nn[1] * 0.4];
    const a0 = [P[i][0], eaveHi, P[i][1]], a1 = [P[j][0], eaveHi, P[j][1]];
    const b0 = [eave[i][0], eaveLo, eave[i][1]], b1 = [eave[j][0], eaveLo, eave[j][1]];
    quad(buf.roofs, a0, a1, b1, b0, want);
    quad(buf.wood, a0, a1, b1, b0, [-want[0], -1, -want[2]]); // soffit
    quad(
      buf.wood,
      b0,
      b1,
      [eave[j][0], eaveLo - 0.6, eave[j][1]],
      [eave[i][0], eaveLo - 0.6, eave[i][1]],
      [nn[0], 0, nn[1]]
    ); // fascia
  }

  // ---- oriented bounding box (edge-aligned minimum area) ----
  let obb = null;
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [a, b] of P) {
      const u = a * ca + b * sa, v = -a * sa + b * ca;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const ar = (u1 - u0) * (v1 - v0);
    if (!obb || ar < obb.ar) obb = { ar, ca, sa, ang, u0, u1, v0, v1 };
  }
  if (obb.u1 - obb.u0 < obb.v1 - obb.v0) {
    // make u the long axis
    const { ca, sa } = obb;
    obb = {
      ...obb,
      ca: -sa,
      sa: ca,
      ang: obb.ang + Math.PI / 2,
      u0: obb.v0,
      u1: obb.v1,
      v0: -obb.u1,
      v1: -obb.u0
    };
  }
  const { ca, sa } = obb;
  const toAB = (u, v) => [u * ca - v * sa, u * sa + v * ca];
  const Lu = obb.u1 - obb.u0, Lv = obb.v1 - obb.v0;
  const nu = Math.max(1, Math.round(Lu / pitch)), nv = Math.max(1, Math.round(Lv / pitch));
  const pu = Lu / nu, pv = Lv / nv;

  // ---- one joglo roof; (a, b) centre, half sizes along the ridge (hu) and across (hv) ----
  const joglo = (a, b, hu, hv, y0, main, alongV = false) => {
    const eu = alongV ? [-sa, ca] : [ca, sa], ev = alongV ? [-ca, -sa] : [-sa, ca];
    const rang = obb.ang + (alongV ? Math.PI / 2 : 0);
    const at = (u, v, y) => [a + eu[0] * u + ev[0] * v, y, b + eu[1] * u + ev[1] * v];
    const m = Math.min(hu, hv);
    // frustum ring between rect (U0, V0) at y0 and (U1, V1) at y1
    const ring = (arr, U0, V0, ya, U1, V1, yb) => {
      const o = [[-U0, -V0], [U0, -V0], [U0, V0], [-U0, V0]],
        i = [[-U1, -V1], [U1, -V1], [U1, V1], [-U1, V1]];
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        const mu = (o[k][0] + o[k2][0]) / 2, mv = (o[k][1] + o[k2][1]) / 2;
        const want = [
          eu[0] * mu + ev[0] * mv,
          Math.max(Math.abs(mu), Math.abs(mv)) * 0.5,
          eu[1] * mu + ev[1] * mv
        ];
        quad(
          arr,
          at(o[k][0], o[k][1], ya),
          at(o[k2][0], o[k2][1], ya),
          at(i[k2][0], i[k2][1], yb),
          at(i[k][0], i[k][1], yb),
          want
        );
      }
    };
    const under = (arr, U, V, y) =>
      quad(arr, at(-U, -V, y), at(U, -V, y), at(U, V, y), at(-U, V, y), [0, -1, 0]);
    const band = (arr, U, V, ya, yb) => {
      // vertical ring
      const c = [[-U, -V], [U, -V], [U, V], [-U, V]];
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4, mu = (c[k][0] + c[k2][0]) / 2, mv = (c[k][1] + c[k2][1]) / 2;
        quad(
          arr,
          at(c[k][0], c[k][1], ya),
          at(c[k2][0], c[k2][1], ya),
          at(c[k2][0], c[k2][1], yb),
          at(c[k][0], c[k][1], yb),
          [eu[0] * mu + ev[0] * mv, 0, eu[1] * mu + ev[1] * mv]
        );
      }
    };
    const T = Math.tan;
    const ov = main ? 4 : 3;
    // tier 1: emper — wide, shallow
    let U0 = hu + ov, V0 = hv + ov;
    const r1 = 0.42 * m + ov, rise1 = r1 * T((main ? 22 : 20) * Math.PI / 180);
    let U1 = U0 - r1, V1 = V0 - r1, y1 = y0 + rise1;
    const roofA = main ? buf.roofs2 : buf.roofs, roofB = main ? buf.roofs : buf.roofs2;
    ring(roofA, U0, V0, y0, U1, V1, y1);
    under(buf.wood, U0, V0, y0);
    // tier 2: penanggap — steeper, its eave lifted over the emper (a short clerestory band)
    const gap = main ? 2.2 : 1.5;
    const U2 = U1 + 1.5, V2 = V1 + 1.5, y2 = y1 + gap;
    band(buf.wood, U1 - 0.3, V1 - 0.3, y1 - 0.5, y2 + 0.2);
    const r2 = 0.3 * m + 1.5, rise2 = r2 * T((main ? 38 : 35) * Math.PI / 180);
    const U3 = U2 - r2, V3 = V2 - r2, y3 = y2 + rise2;
    ring(roofB, U2, V2, y2, U3, V3, y3);
    under(buf.wood, U2, V2, y2);
    // tier 3: brunjung — tall, steep, up to the molo ridge
    const gap2 = main ? 1.6 : 1.1;
    const U4 = U3 + 1, V4 = V3 + 1, y4 = y3 + gap2;
    band(buf.wood, U3 - 0.3, V3 - 0.3, y3 - 0.5, y4 + 0.2);
    const ridge = Math.max(U4 - V4, U4 * 0.3);   // ridge half length
    const rise3 = V4 * T((main ? 56 : 50) * Math.PI / 180);
    const y5 = y4 + rise3;
    ring(roofA, U4, V4, y4, ridge, 0.0001, y5);
    under(buf.wood, U4, V4, y4);
    // molo: ridge beam with small upturned ends
    const rb = main ? 0.7 : 0.5;
    const c0 = at(0, 0, 0);
    box(buf.wood, c0[0], c0[2], ridge + 0.8, rb, y5 - 0.3, y5 + rb, rang);
    for (const s of [-1, 1]) {
      const e = at(s * (ridge + 0.6), 0, 0);
      box(buf.wood, e[0], e[2], 0.5, 0.5, y5, y5 + (main ? 3 : 2), rang);
    }
    return y5;
  };

  // ---- main joglo ----
  let anchor = opts.anchor;
  if (!anchor) {
    let A = 0, ca2 = 0, cb2 = 0;
    for (let i = 0; i < n; i++) {
      const p = P[i], q = P[(i + 1) % n], cr = p[0] * q[1] - q[0] * p[1];
      A += cr;
      ca2 += (p[0] + q[0]) * cr;
      cb2 += (p[1] + q[1]) * cr;
    }
    anchor = [ca2 / (3 * A), cb2 / (3 * A)];
  }
  const cells = [];
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const u = obb.u0 + (i + 0.5) * pu, v = obb.v0 + (j + 0.5) * pv;
      const [a, b] = toAB(u, v);
      if (inside(a, b)) cells.push({ a, b, u, v });
    }
  if (!inside(anchor[0], anchor[1]) && cells.length) {
    let best = cells[0], bd = Infinity;
    for (const c of cells) {
      const d = Math.hypot(c.a - anchor[0], c.b - anchor[1]);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    anchor = [best.a, best.b];
  }
  const au = anchor[0] * ca + anchor[1] * sa, av = -anchor[0] * sa + anchor[1] * ca;
  const dA = edgeDist(anchor[0], anchor[1]);
  const mhu = Math.max(14, Math.min(pu * 0.95, Lu * 0.3, dA + 12)),
    mhv = Math.max(12, Math.min(pv * 0.72, Lv * 0.4, dA + 8, mhu * 0.85));
  const mainBase = H + 3.5;
  // ---- the roof field (cells under the main joglo are left to it) ----
  for (const c of cells) {
    if (Math.abs(c.u - au) < mhu * 0.9 && Math.abs(c.v - av) < mhv * 0.9) continue;
    const d = edgeDist(c.a, c.b);
    const hu0 = pu / 2, hv0 = pv / 2;
    const s = Math.max(0.55, Math.min(1, (d + 4) / Math.min(hu0, hv0)));
    // ridge along the longer side of the cell
    const alongV = hv0 > hu0 * 1.05;
    joglo(c.a, c.b, Math.max(hu0, hv0) * s - 1, Math.min(hu0, hv0) * s - 1, H + 0.6, false, alongV);
  }
  if (cells.length || inside(anchor[0], anchor[1])) {
    const [ma, mb] = anchor;
    joglo(ma, mb, mhu, mhv, mainBase, true);
    // saka guru drum under the main roof (fills the gap above the slab)
    box(buf.wood, ma, mb, mhu * 0.55, mhv * 0.55, H - 0.2, mainBase + 0.5, obb.ang);
  }

  // ---- to geometries ----
  for (const k of Object.keys(buf)) {
    const arr = buf[k];
    if (!arr.length) continue;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(arr);
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
      uv[j] = (pos[i] + pos[i + 2]) / 8;
      uv[j + 1] = pos[i + 1] / 8;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    out[k].push(g);
  }
  return out;
}
