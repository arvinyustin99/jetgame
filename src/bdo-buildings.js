import * as THREE from 'three';

// Husein Sastranegara (BDO) buildings from data/airports/v2/WICC.structures.json, drawn from the
// verbal description of the WICC chart. Footprints are [a, b] in the airport's local frame; geometry comes back in that
// frame (x = a, z = b, y = height above the field), the caller places it at the field elevation.
//   terminal  one long building: a concrete ground floor, a glazed second floor inside a thick concrete frame
//             (columns, a floor beam and a deep roof fascia), and a row of square tiered roofs along the top
//   hangar    a tall shed under a barrel roof, its front (door) face filled by big sliding door leaves
//   shed      a workshop / warehouse under a low gable roof

// oriented rectangle of a 4-point footprint: centre, unit axis along the longest edge, half sizes
function rect(pts) {
  let ca = 0, cb = 0;
  for (const [a, b] of pts) {
    ca += a / pts.length;
    cb += b / pts.length;
  }
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!best || L > best.L) best = { L, ua: (q[0] - p[0]) / L, ub: (q[1] - p[1]) / L };
  }
  const { ua, ub } = best, va = -ub, vb = ua;
  let hu = 0, hv = 0;
  for (const [a, b] of pts) {
    hu = Math.max(hu, Math.abs((a - ca) * ua + (b - cb) * ub));
    hv = Math.max(hv, Math.abs((a - ca) * va + (b - cb) * vb));
  }
  return { ca, cb, ua, ub, va, vb, hu, hv };
}
// a geometry built along x (u) and z (v) moved into the rectangle's frame, offset (du, dv) from its centre
function put(g, R, du = 0, dv = 0, h = 0) {
  const m = new THREE.Matrix4().makeTranslation(R.ca + R.ua * du + R.va * dv, h, R.cb + R.ub * du + R.vb * dv)
    .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(-R.ub, R.ua)));
  return g.applyMatrix4(m);
}
const boxG = (lx, hy, lz) => new THREE.BoxGeometry(lx, hy, lz).translate(0, hy / 2, 0);
// four-sided pyramid (or frustum: top = top size / base size), lx × lz at the base
const pyr = (lx, lz, hy, top) =>
  new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, hy, 4, 1).rotateY(Math.PI / 4)
    .scale(lx, 1, lz)
    .translate(0, hy / 2, 0);

export function buildBdoTerminal(pts, opt = {}) {
  const R = rect(pts), L = 2 * R.hu, D = 2 * R.hv;
  const g1 = opt.groundM || 5.5, g2 = opt.upperM || 5.5, top = g1 + g2; // floor heights
  const out = { wall: [], frame: [], glass: [], roof: [], roof2: [], dark: [] };
  // ground floor (concrete) and the glazed upper floor, set back behind the frame
  out.wall.push(put(boxG(L - 1.2, g1, D - 1.2), R));
  out.glass.push(put(boxG(L - 2.4, g2, D - 2.4), R, 0, 0, g1));
  // thick concrete frame: columns round the building, the floor beam and the roof fascia
  const nCol = Math.max(2, Math.round(L / 12)), sCol = L / nCol;
  for (let i = 0; i <= nCol; i++)
    for (const s of [-1, 1])
      out.frame.push(put(boxG(1.8, top + 0.6, 1.8), R, -R.hu + i * sCol, s * (R.hv - 0.3)));
  const nEnd = Math.max(2, Math.round(D / 12));
  for (let j = 1; j < nEnd; j++)
    for (const s of [-1, 1])
      out.frame.push(put(boxG(1.8, top + 0.6, 1.8), R, s * (R.hu - 0.3), -R.hv + (j * D) / nEnd));
  out.frame.push(put(boxG(L + 0.6, 1.0, D + 0.6), R, 0, 0, g1 - 0.5)); // floor beam (a band round the building)
  out.frame.push(put(boxG(L + 2.4, 1.6, D + 2.4), R, 0, 0, top)); // roof slab and deep fascia
  // mullions on the glass (dark), one between every two columns
  for (let i = 0; i < nCol; i++)
    for (const s of [-1, 1])
      out.dark.push(put(boxG(0.35, g2 - 1, 0.35), R, -R.hu + (i + 0.5) * sCol, s * (R.hv - 1.1), g1 + 0.5));
  // row of square roofs: each a hipped pyramid with a glazed lantern and a small cap
  const n = Math.max(1, Math.round(L / D)), side = L / n, base = top + 1.6;
  for (let i = 0; i < n; i++) {
    const du = -R.hu + side * (i + 0.5), w = Math.min(side, D) - 3;
    out.roof.push(put(pyr(w + 4, w + 4, w * 0.2, 0.42), R, du, 0, base));
    const h1 = base + w * 0.2;
    out.glass.push(put(boxG(w * 0.42 * 0.9, 2.2, w * 0.42 * 0.9), R, du, 0, h1));
    out.roof2.push(put(pyr(w * 0.5, w * 0.5, w * 0.14, 0.06), R, du, 0, h1 + 2.2));
  }
  return out;
}

// door: index i of the footprint edge pts[i] → pts[i + 1] that carries the sliding doors
export function buildHangar(pts, opt = {}) {
  const R = rect(pts), H = opt.heightM || 22, out = { wall: [], roof: [], door: [], dark: [] };
  // which long/short side is the door face: its mid-point in the rectangle frame
  const i = opt.door || 0, p = pts[i], q = pts[(i + 1) % pts.length];
  const ma = (p[0] + q[0]) / 2 - R.ca, mb = (p[1] + q[1]) / 2 - R.cb;
  const du = ma * R.ua + mb * R.ub, dv = ma * R.va + mb * R.vb;
  const alongU = Math.abs(dv) > Math.abs(du); // the door face runs along u (a long side)
  const W = alongU ? 2 * R.hu : 2 * R.hv,
    Dp = alongU ? 2 * R.hv : 2 * R.hu,
    sgn = alongU ? Math.sign(dv) : Math.sign(du);
  out.wall.push(put(boxG(2 * R.hu, H, 2 * R.hv), R));
  // barrel roof spanning the door width, its arch seen on the door face
  const rise = W * 0.12, seg = 16, pos = [];
  for (let k = 0; k < seg; k++) {
    const x0 = -W / 2 + (W * k) / seg, x1 = x0 + W / seg;
    const y0 = rise * (1 - (2 * x0 / W) ** 2), y1 = rise * (1 - (2 * x1 / W) ** 2);
    pos.push(
      x0,
      y0,
      -Dp / 2,
      x1,
      y1,
      Dp / 2,
      x1,
      y1,
      -Dp / 2,
      x0,
      y0,
      -Dp / 2,
      x0,
      y0,
      Dp / 2,
      x1,
      y1,
      Dp / 2
    );
    for (const z of [-Dp / 2, Dp / 2])
      pos.push(x0, 0, z, x1, 0, z, x1, y1, z, x0, 0, z, x1, y1, z, x0, y0, z); // arched end walls
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.computeVertexNormals();
  if (!alongU) rg.rotateY(Math.PI / 2);
  out.roof.push(put(rg, R, 0, 0, H));
  // sliding door leaves across the face (proud of the wall), dark guide rails above and below
  const leaves = Math.max(4, Math.round(W / 12)), lw = (W - 4) / leaves, dh = H * 0.86;
  for (let k = 0; k < leaves; k++) {
    const off = -W / 2 + 2 + lw * (k + 0.5), depth = 0.5 + (k % 2) * 0.5;
    const g = alongU ? boxG(lw - 0.3, dh, depth) : boxG(depth, dh, lw - 0.3);
    out.door.push(alongU
      ? put(g, R, off, sgn * (R.hv + depth / 2))
      : put(g, R, sgn * (R.hu + depth / 2), off));
  }
  const rail = alongU ? boxG(W, 0.8, 1.4) : boxG(1.4, 0.8, W);
  out.dark.push(alongU ? put(rail, R, 0, sgn * (R.hv + 0.7), dh) : put(rail, R, sgn * (R.hu + 0.7), 0, dh));
  return out;
}

export function buildShed(pts, opt = {}) {
  const R = rect(pts), H = opt.heightM || 14, out = { wall: [], roof: [] };
  out.wall.push(put(boxG(2 * R.hu, H, 2 * R.hv), R));
  const s = new THREE.Shape([
    new THREE.Vector2(-R.hv - 1, 0),
    new THREE.Vector2(R.hv + 1, 0),
    new THREE.Vector2(0, R.hv * 0.22)
  ]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 2 * R.hu + 2, bevelEnabled: false }).translate(
    0,
    0,
    -R.hu - 1
  ).rotateY(Math.PI / 2);
  out.roof.push(put(g, R, 0, 0, H));
  return out;
}
