// Faces of the airport's boxes that nobody can see, left out before the parts are merged: a face that lies whole
// inside another box (the ends of road pieces that run into each other, a window band's top inside the jet bridge it
// goes round) or on the ground (the foot of a post). What is drawn does not change: such a face is behind an opaque
// one from every side.
import { BufferGeometry, BufferAttribute } from 'three';

const CELL = 60, IN = 0.0005; // m: grid cell, tolerance of "inside"

const isBox = (g) => g.type === 'BoxGeometry' && g.index && g.index.count === 36 && g.attributes.position.count === 24;

// the box as six planes [nx, ny, nz, d] (n · p <= d inside), from its faces as they lie after placing and sloping
function planesOf(P) {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < 24; i++) {
    cx += P[i * 3] / 24;
    cy += P[i * 3 + 1] / 24;
    cz += P[i * 3 + 2] / 24;
  }
  const out = [];
  for (let f = 0; f < 6; f++) {
    const o = f * 12, ax = P[o + 3] - P[o], ay = P[o + 4] - P[o + 1], az = P[o + 5] - P[o + 2],
      bx = P[o + 6] - P[o], by = P[o + 7] - P[o + 1], bz = P[o + 8] - P[o + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-9)) return null; // a box without thickness hides nothing
    const s = nx * (P[o] - cx) + ny * (P[o + 1] - cy) + nz * (P[o + 2] - cz) < 0 ? -l : l;
    nx /= s;
    ny /= s;
    nz /= s;
    let d = Infinity; // a sloped piece can be slightly out of true: the innermost of the four corners counts
    for (let i = 0; i < 4; i++) d = Math.min(d, nx * P[o + i * 3] + ny * P[o + i * 3 + 1] + nz * P[o + i * 3 + 2]);
    out.push(nx, ny, nz, d + IN);
  }
  return out;
}
const inside = (Q, x, y, z) => {
  for (let k = 0; k < 24; k += 4) if (Q[k] * x + Q[k + 1] * y + Q[k + 2] * z > Q[k + 3]) return false;
  return true;
};

// lists: { part: [geometry] }, changed in place; ground: height of the ground; small(part): drawn only near by, so it
// hides nothing of the parts that are drawn from farther away. Yields now and then (src/airport-stream.js).
export function* dropHiddenFaces(lists, ground, small = () => false) {
  const boxes = [], grid = new Map();
  let n = 0;
  for (const [part, list] of Object.entries(lists))
    for (let i = 0; i < list.length; i++) {
      if (!isBox(list[i])) continue;
      if (++n % 400 === 0) yield 'hidden faces';
      const P = list[i].attributes.position.array, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let v = 0; v < 72; v++) {
        lo[v % 3] = Math.min(lo[v % 3], P[v]);
        hi[v % 3] = Math.max(hi[v % 3], P[v]);
      }
      const b = { list, i, P, lo, hi, small: small(part), planes: planesOf(P) };
      boxes.push(b);
      if (b.planes)
        for (let gx = Math.floor(lo[0] / CELL); gx <= Math.floor(hi[0] / CELL); gx++)
          for (let gz = Math.floor(lo[2] / CELL); gz <= Math.floor(hi[2] / CELL); gz++) {
            const k = gx * 100003 + gz, c = grid.get(k);
            if (c) c.push(b);
            else grid.set(k, [b]);
          }
    }
  let dropped = 0;
  n = 0;
  for (const b of boxes) {
    if (++n % 200 === 0) yield 'hidden faces';
    const { P } = b, keep = [];
    for (let f = 0; f < 6; f++) {
      const o = f * 12;
      let top = -Infinity;
      for (let i = 0; i < 4; i++) top = Math.max(top, P[o + i * 3 + 1]);
      let hidden = top < ground + 0.03;
      if (!hidden)
        for (const q of grid.get(Math.floor(P[o] / CELL) * 100003 + Math.floor(P[o + 2] / CELL)) || []) {
          if (q === b || (q.small && !b.small)) continue;
          let all = true;
          for (let i = 0; i < 4 && all; i++) all = inside(q.planes, P[o + i * 3], P[o + i * 3 + 1], P[o + i * 3 + 2]);
          // two faces in one place hide each other: only the one that looks into the other box may go
          if (all && looksInto(b, f, q)) {
            hidden = true;
            break;
          }
        }
      if (!hidden) keep.push(f);
    }
    if (keep.length === 6) continue;
    dropped += 6 - keep.length;
    b.keep = keep;
  }
  for (const b of boxes) if (b.keep) b.list[b.i] = facesOf(b.list[b.i], b.keep);
  for (const k of Object.keys(lists)) lists[k] = lists[k].filter(Boolean);
  return { boxes: boxes.length, dropped };
}

// a point a hand's breadth out of the middle of face f is still inside q (else the face lies in q's own surface and
// can be seen)
function looksInto(b, f, q) {
  const { P, planes } = b, o = f * 12;
  if (!planes) return false;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < 4; i++) {
    x += P[o + i * 3] / 4;
    y += P[o + i * 3 + 1] / 4;
    z += P[o + i * 3 + 2] / 4;
  }
  return inside(q.planes, x + planes[f * 4] * 0.01, y + planes[f * 4 + 1] * 0.01, z + planes[f * 4 + 2] * 0.01);
}

// the box with only these faces, without an index (as it is merged); null when none is left
function facesOf(g, faces) {
  if (!faces.length) return null;
  const out = new BufferGeometry(), I = g.index.array;
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize, arr = new Float32Array(faces.length * 6 * s);
    faces.forEach((f, k) => {
      for (let i = 0; i < 6; i++) for (let c = 0; c < s; c++) arr[(k * 6 + i) * s + c] = a.array[I[f * 6 + i] * s + c];
    });
    out.setAttribute(name, new BufferAttribute(arr, s));
  }
  g.dispose();
  return out;
}
