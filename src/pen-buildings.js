import * as THREE from 'three';
import { buildHall } from './upg-buildings.js';

// Penang International (WMKP / PEN) buildings, from the verbal description of the supplied chart
// (data/airports/v2/WMKP.structures.json) and the owner's photo of the gate building from the apron.
// Footprints are the chart's node outlines in the airport frame [a, b]; geometry comes back in that frame
// (x = a, z = b, y = height above the field), the caller places it.
//   pen-terminal  the gate building (T_BLD): glass walls with thin mullions under one ribbed silver barrel roof that
//                 runs along the apron facade; the middle 200 m (spanM) rises to a third floor under a taller vault
//                 that comes down to the apron facade (the "PENANG INTERNATIONAL AIRPORT" sign sits on it)
//   pen-carpark   the multi-storey car park behind it (T_BLD_1_): open decks between grey aluminium spandrels, a
//                 low barrel canopy on top in the terminal's style
//   pen-block     the two-floor cargo buildings (CRG_BLD, BLK_A, BLK_B): pale walls, a dark window band per floor,
//                 a flat metal roof
//   pen-canopy    the green-roofed squares over the departure and arrival kerbs between terminal and car park

const geo = (pos) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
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
// the longest edge: U along it, V its outward normal (the apron facade of the gate building)
function facade(P) {
  let best = -1, k = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > best) {
      best = l;
      k = i;
    }
  }
  const p = P[k], q = P[(k + 1) % P.length], U = [(q[0] - p[0]) / best, (q[1] - p[1]) / best];
  return { U, V: [U[1], -U[0]], p, len: best }; // counter-clockwise: the outward normal is to the right of p → q
}
const smooth = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// a wall ring (outward), bands [y0, y1, part] stacked
function bandWalls(P, bands, out) {
  for (const [y0, y1, part] of bands) {
    const pos = [];
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      pos.push(
        p[0],
        y0,
        p[1],
        q[0],
        y1,
        q[1],
        q[0],
        y0,
        q[1],
        p[0],
        y0,
        p[1],
        p[0],
        y1,
        p[1],
        q[0],
        y1,
        q[1]
      );
    }
    out[part].push(geo(pos));
  }
}
function flatRoof(P, y, out, part) {
  const tri = THREE.ShapeUtils.triangulateShape(P.map(([a, b]) => new THREE.Vector2(a, b)), []), pos = [];
  for (const [i, j, k] of tri) for (const m of [i, k, j]) pos.push(P[m][0], y, P[m][1]);
  out[part].push(geo(pos));
}

export const PEN_TERMINAL = {
  height: 13,
  rise: 5,
  spanM: 200,
  spanHeightM: 20,
  spanRise: 8,
  overhang: 4,
  slab: 0.8,
  colStep: 12,
  colOut: 1.4,
  colW: 0.45,
  maxEdge: 6,
  ribStep: 7
};
export function buildPenTerminal(footprint, opts = {}) {
  const K = { ...PEN_TERMINAL, ...opts };
  const P = ccw(footprint), F = facade(P);
  const uOf = (p) => (p[0] - F.p[0]) * F.U[0] + (p[1] - F.p[1]) * F.U[1],
    vOf = (p) => -((p[0] - F.p[0]) * F.V[0] + (p[1] - F.p[1]) * F.V[1]); // v: metres in from the apron facade
  const vs = P.map(vOf),
    depth = Math.max(...vs) + K.overhang,
    v0 = -K.overhang,
    uc = F.len / 2,
    hs = K.spanM / 2;
  // wings: eaves at height both sides, crown rise in the middle; centre span: eave on the apron at height + 4, a
  // taller vault crowned a little landside of the middle; a smooth step of 12 m between them
  const top = (p) => {
    const u = uOf(p), t = Math.max(0, Math.min(1, (vOf(p) - v0) / (depth - v0)));
    const wing = K.height + K.slab + K.rise * Math.sin(Math.PI * t);
    const crown = K.spanHeightM + K.spanRise, eave = t < 0.5 ? K.height + 4 : K.spanHeightM;
    const ctr = K.slab + eave + (crown - eave) * Math.sin(Math.PI * t);
    const w = 1 - smooth(hs - 6, hs + 6, Math.abs(u - uc));
    return wing + (ctr - wing) * w;
  };
  const out = buildHall(footprint, K, top, null);
  // ribs across the roof every ribStep metres (the ribbed aluminium of the photo)
  out.ribs = [];
  const us = P.map(uOf), u0 = Math.min(...us) - K.overhang, u1 = Math.max(...us) + K.overhang, pos = [];
  const inside = (x, y) => {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const at = (u, v) => [F.p[0] + F.U[0] * u - F.V[0] * v, F.p[1] + F.U[1] * u - F.V[1] * v];
  for (let u = u0 + K.ribStep / 2; u < u1; u += K.ribStep) {
    for (let v = v0; v < depth - 2; v += 2) {
      const a = at(u, v), b = at(u, v + 2);
      if (!inside(...at(u, Math.max(0.5, v + 1))) && v > 1) continue;
      const ya = top(a) + 0.12, yb = top(b) + 0.12, w = 0.25;
      const c = [
        [a, ya, -w],
        [a, ya, w],
        [b, yb, w],
        [b, yb, -w]
      ].map(([p, y, s]) => [p[0] + F.U[0] * s, y, p[1] + F.U[1] * s]);
      for (const k of [0, 2, 1, 0, 3, 2]) pos.push(...c[k]);
    }
  }
  if (pos.length) out.ribs.push(geo(pos));
  // the sign: on the apron face of the centre vault
  const sc = at(uc, v0 - 0.6), sh = K.height + 4 + K.slab + 2.5;
  out.sign = { a: sc[0], b: sc[1], h: sh, len: Math.min(130, K.spanM * 0.6), na: -F.V[0], nb: -F.V[1] };
  return out;
}

export function buildPenCarPark(footprint, opts = {}) {
  const H = opts.heightM || 16, out = { alu: [], dark: [], roof: [], wall: [] };
  const P = ccw(footprint), floors = Math.max(2, Math.round(H / 3.2)), fh = H / floors, bands = [];
  for (let k = 0; k < floors; k++) {
    const y = k * fh;
    bands.push([y, y + fh * 0.38, 'alu'], [y + fh * 0.38, y + fh, 'dark']);
  }
  bandWalls(P, bands, out);
  flatRoof(P, H, out, 'wall');
  // low barrel canopy over the top deck, along the long side
  const F = facade(P),
    vs = P.map((p) => -((p[0] - F.p[0]) * F.V[0] + (p[1] - F.p[1]) * F.V[1])),
    D = Math.max(...vs),
    us = P.map((p) => (p[0] - F.p[0]) * F.U[0] + (p[1] - F.p[1]) * F.U[1]);
  const u0 = Math.min(...us) + 6,
    u1 = Math.max(...us) - 6,
    at = (u, v) => [F.p[0] + F.U[0] * u - F.V[0] * v, F.p[1] + F.U[1] * u - F.V[1] * v];
  const pos = [], seg = 10, y = (t) => H + 3.5 + 3 * Math.sin(Math.PI * t);
  for (let k = 0; k < seg; k++) {
    const t0 = k / seg,
      t1 = (k + 1) / seg,
      A0 = at(u0, 4 + (D - 8) * t0),
      A1 = at(u0, 4 + (D - 8) * t1),
      B0 = at(u1, 4 + (D - 8) * t0),
      B1 = at(u1, 4 + (D - 8) * t1);
    const q = [[A0, y(t0)], [B0, y(t0)], [B1, y(t1)], [A1, y(t1)]].map(([p, h]) => [p[0], h, p[1]]);
    for (const j of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) pos.push(...q[j]);
  }
  out.roof.push(geo(pos));
  for (const [u, v] of [
    [u0, 4],
    [u0, D - 4],
    [u1, 4],
    [u1, D - 4],
    [(u0 + u1) / 2, 4],
    [(u0 + u1) / 2, D - 4]
  ]) {
    const c = at(u, v);
    out.alu.push(new THREE.BoxGeometry(0.6, 3.6, 0.6).translate(c[0], H + 1.8, c[1]));
  }
  return out;
}

export function buildPenBlock(footprint, opts = {}) {
  const H = opts.heightM || 11, out = { wall: [], dark: [], metal: [] };
  const P = ccw(footprint), floors = Math.max(1, Math.round(H / 5)), fh = H / floors, bands = [];
  for (let k = 0; k < floors; k++) {
    const y = k * fh;
    bands.push(
      [y, y + fh * 0.45, 'wall'],
      [y + fh * 0.45, y + fh * 0.8, 'dark'],
      [y + fh * 0.8, y + fh, 'wall']
    );
  }
  bandWalls(P, bands, out);
  flatRoof(P, H, out, 'metal');
  return out;
}

export function buildPenCanopy(footprint, opts = {}) {
  const H = opts.heightM || 9, out = { green: [], wall: [], alu: [] };
  const P = ccw(footprint);
  flatRoof(P, H + 0.6, out, 'green');
  bandWalls(P, [[H, H + 0.6, 'wall']], out);
  let cx = 0, cy = 0;
  for (const [a, b] of P) {
    cx += a / P.length;
    cy += b / P.length;
  }
  for (const [a, b] of P) {
    const c = [a + (cx - a) * 0.2, b + (cy - b) * 0.2];
    out.alu.push(new THREE.CylinderGeometry(0.35, 0.35, H, 8).translate(c[0], H / 2, c[1]));
  }
  return out;
}
