// Fewer triangles for a mesh that is only seen from some way off: the corners within one small cube become one corner (at their mean, so
// nothing tears open), and triangles that shrink to a line or a point go. Where the surface folds, or the colour or the place in the
// texture changes, corners keep their own normal, colour and texture place. Returns an indexed geometry.
import * as THREE from 'three';

export function simplify(geo, cell) {
  const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, C = geo.attributes.color, ix = geo.index;
  const n = ix ? ix.count : P.count, places = new Map(), corners = new Map();
  const sum = [], at = [], nor = [], uv = [], col = [], num = [], index = [];
  const step = (v, k) => Math.round(v / k) + 4096, wrap = (v) => ((Math.round(v * 40) % 41) + 41) % 41; // keys are plain numbers: text took three times as long
  const corner = (i) => {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = (step(x, cell) * 8192 + step(y, cell)) * 8192 + step(z, cell);
    let p = places.get(k);
    if (p === undefined) { places.set(k, (p = sum.length / 4)); sum.push(0, 0, 0, 0); }
    sum[p * 4] += x; sum[p * 4 + 1] += y; sum[p * 4 + 2] += z; sum[p * 4 + 3]++;
    const a = N.getX(i), b = N.getY(i), c = N.getZ(i);
    let q = ((p * 3 + Math.round(a * 1.4) + 1) * 3 + Math.round(b * 1.4) + 1) * 3 + Math.round(c * 1.4) + 1;
    if (U) q = (q * 41 + wrap(U.getX(i))) * 41 + wrap(U.getY(i));
    if (C) q = ((q * 13 + Math.round(C.getX(i) * 12)) * 13 + Math.round(C.getY(i) * 12)) * 13 + Math.round(C.getZ(i) * 12);
    let v = corners.get(q);
    if (v === undefined) {
      corners.set(q, (v = at.length));
      at.push(p); num.push(0); nor.push(0, 0, 0); uv.push(0, 0); col.push(0, 0, 0);
    }
    num[v]++; nor[v * 3] += a; nor[v * 3 + 1] += b; nor[v * 3 + 2] += c;
    if (U) { uv[v * 2] += U.getX(i); uv[v * 2 + 1] += U.getY(i); }
    if (C) { col[v * 3] += C.getX(i); col[v * 3 + 1] += C.getY(i); col[v * 3 + 2] += C.getZ(i); }
    return v;
  };
  for (let i = 0; i < n; i += 3) {
    const t = [0, 1, 2].map((k) => corner(ix ? ix.getX(i + k) : i + k)), [a, b, c] = t.map((v) => at[v]);
    if (a !== b && b !== c && a !== c) index.push(...t);
  }
  const m = at.length, pos = new Float32Array(m * 3);
  for (let v = 0; v < m; v++) {
    const p = at[v] * 4, l = Math.hypot(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]) || 1;
    for (let k = 0; k < 3; k++) { pos[v * 3 + k] = sum[p + k] / sum[p + 3]; nor[v * 3 + k] /= l; col[v * 3 + k] /= num[v]; }
    uv[v * 2] /= num[v]; uv[v * 2 + 1] /= num[v];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (C) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
