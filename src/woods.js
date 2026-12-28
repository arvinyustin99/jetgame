import * as THREE from 'three';
import { makeTreeGeometry } from './chunks.js';
import { patch as patchCloudShadow } from './cloudshadow.js';
import { srgbToLinear, hash2 } from './util.js';

// trees inside an airport's boundary, where the map's own trees (src/chunks.js) are kept off: woods (an outline
// filled at a spacing) and rows along a line, from the structures file ("woods", KNO). Clear of pavement, buildings,
// roads and ponds. One instanced mesh per 500 m cell, hidden beyond FAR metres from the camera.
const CELL = 400, NEAR = 1000, FAR = 5200;
const inside = (x, y, P) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if ((P[i][1] > y) !== (P[j][1] > y)
      && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
      c = !c;
  return c;
};

export function* woodTrees(ap) {
  const out = [],
    ponds = ap.pondsG || [],
    isTree = (a, b, gap) =>
      ap.pavedDist(a, b) > gap && ap.roadDist(a, b) > 5 && !ponds.some((P) => inside(a, b, P));
  for (const w of ap.woodsG || []) {
    yield 'woods';
    const d = w.d;
    if (w.row) {
      for (let k = 0; k + 1 < w.pts.length; k++) {
        const [a0, b0] = w.pts[k], [a1, b1] = w.pts[k + 1], L = Math.hypot(a1 - a0, b1 - b0);
        for (let t = 0; t < L; t += d) {
          const a = a0 + ((a1 - a0) * t) / L, b = b0 + ((b1 - b0) * t) / L;
          if (isTree(a, b, 3))
            out.push([a, b, 0.65 + 0.35 * hash2(Math.round(a), Math.round(b), 3)]);
        }
      }
      continue;
    }
    const A = w.pts.map((p) => p[0]), B = w.pts.map((p) => p[1]);
    for (let i = Math.floor(Math.min(...A) / d); i <= Math.max(...A) / d; i++) {
      if (i % 6 === 0) yield 'woods';
      for (let j = Math.floor(Math.min(...B) / d); j <= Math.max(...B) / d; j++) {
        const a = (i + 0.1 + 0.8 * hash2(i, j, 51)) * d, b = (j + 0.1 + 0.8 * hash2(i, j, 53)) * d;
        if (hash2(i, j, 57) < 0.08 || !inside(a, b, w.pts) || !isTree(a, b, 8))
          continue; // here and there a gap
        out.push([a, b, 0.75 + 0.75 * hash2(i, j, 59)]);
      }
    }
  }
  return out;
}

// W: local (a, b) to the group's x, z; y: the ground's height in the group
export function* buildWoods(ap, W, y) {
  const cells = new Map(), group = new THREE.Group();
  for (const t of yield* woodTrees(ap)) {
    const k = `${Math.floor(t[0] / CELL)},${Math.floor(t[1] / CELL)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(t);
  }
  if (!cells.size) return null;
  const geo = makeTreeGeometry(),
    farGeo = new THREE.OctahedronGeometry(5.4, 0).scale(1, 0.8, 1).translate(0, 9.6, 0),
    mat = new THREE.MeshLambertMaterial({ color: 0xffffff }),
    m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    p = new THREE.Vector3(),
    s = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    col = new THREE.Color();
  patchCloudShadow(mat);
  for (const L of cells.values()) {
    yield 'woods';
    const im = new THREE.InstancedMesh(geo, mat, L.length),
      c = W(L.reduce((n, t) => n + t[0], 0) / L.length, L.reduce((n, t) => n + t[1], 0) / L.length);
    L.forEach(([a, b, k], i) => {
      const w = W(a, b), h = hash2(Math.round(a * 3), Math.round(b * 3), 61);
      m4.compose(
        p.set(w.x - c.x, y - 0.6, w.z - c.z),
        q.setFromAxisAngle(up, h * 6.28),
        s.set(k, k * (0.9 + h * 0.5), k)
      );
      im.setMatrixAt(i, m4);
      im.setColorAt(
        i,
        col.setRGB(srgbToLinear(0.16 + h * 0.1), srgbToLinear(0.33 + h * 0.13), srgbToLinear(0.13 + h * 0.05))
      );
    });
    im.computeBoundingSphere();
    const lod = new THREE.LOD();
    lod.position.set(c.x, 0, c.z);
    const holder = new THREE.Group();
    holder.add(im);
    lod.addLevel(holder, 0);
    // beyond NEAR: the crown alone, eight triangles, the same places and colours
    const fm = new THREE.InstancedMesh(farGeo, mat, L.length);
    fm.instanceMatrix = im.instanceMatrix;
    fm.instanceColor = im.instanceColor;
    fm.boundingSphere = im.boundingSphere;
    const h2 = new THREE.Group();
    h2.add(fm);
    lod.addLevel(h2, NEAR);
    lod.addLevel(new THREE.Object3D(), FAR);
    group.add(lod);
  }
  return group;
}

// parked cars, one instanced mesh a car park: L = [a, b, turn, colour]
let CAR = null;
function carGeometry() {
  if (CAR) return CAR;
  const pos = [], nor = [], col = [];
  for (const [lx, ly, lz, y0, k] of [
    [1.8, 0.75, 4.3, 0.35, 1],
    [1.62, 0.42, 2.3, 1.1, 0.12],
    [1.64, 0.12, 1.9, 1.52, 1]
  ]) {
    const g = new THREE.BoxGeometry(lx, ly, lz).translate(0, y0 + ly / 2, 0).toNonIndexed();
    for (let f = 0; f < 6; f++)
      if (f !== 3 && !(f === 2 && k < 1))
        for (let i = f * 6; i < f * 6 + 6; i++)
          for (let c = 0; c < 3; c++) {
            pos.push(g.attributes.position.array[i * 3 + c]);
            nor.push(g.attributes.normal.array[i * 3 + c]);
            col.push(k);
          }
  }
  CAR = new THREE.BufferGeometry();
  CAR.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  CAR.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  CAR.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return CAR;
}
export function buildCars(ap, L, W, y) {
  const im = new THREE.InstancedMesh(carGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), L.length),
    o = W(0, 0),
    m4 = new THREE.Matrix4(),
    c = new THREE.Color();
  const e = W(1, 0), hd = Math.atan2(-(e.z - o.z), e.x - o.x);
  L.forEach(([a, b, rot, k], i) => {
    const p = W(a, b);
    m4.makeRotationY(hd + rot).setPosition(p.x, y, p.z);
    im.setMatrixAt(i, m4);
    im.setColorAt(i, c.set(k));
  });
  im.computeBoundingSphere();
  im.userData.small = true;
  return im;
}
