// roads, railways and big buildings at their real places. From Bekasi over Karawang, Purwakarta and Cimahi to Bandung: the toll roads
// with their ramps, the railways (the old line and the high-speed one on its viaducts) and some 4,000 factories, warehouses and malls.
// On Bali: the toll road over the bay, the trunk roads, hotels and malls (data/corridor-<region>.json, tools/corridor.mjs, © OpenStreetMap contributors, ODbL). Built tile by tile near the camera, a slice a frame.
// Further off the roads are part of the ground's texture (src/landcover.js REGION-…).
import * as THREE from 'three';
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { b64bytes } from './landcover.js';
import { litWindows } from './windows.js';
import { srgbToLinear, hash2 } from './util.js';
import PRIANGAN from '../data/corridor-priangan.json';
import BALI from '../data/corridor-bali.json';

const T = 4000, NEAR = 12000, KEEP = 14500, TOP = 4500, CELL = 40; // m: tile, built to, kept to, highest above ground, grid of what is taken
const unpack = (s, A) => {
  const u = inflateSync(b64bytes(s));
  return new A(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength));
};
const key = (i, j) => i * 100003 + j;

// the data, for the ground (nothing else is built on a road or a factory) and for the lamps by night
export class CorridorMap {
  constructor() {
    this.tiles = new Map();
    this.taken = new Set();
    this.lines = [];
    for (const data of [PRIANGAN, BALI]) this.add(data);
  }
  add(DATA) {
    const tile = (x, z) => {
      const i = Math.floor(x / T), j = Math.floor(z / T), k = key(i, j);
      let t = this.tiles.get(k);
      if (!t) this.tiles.set(k, (t = { i, j, runs: [], blds: [] }));
      return t;
    };
    const take = (x, z) => this.taken.add(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    for (const L of DATA.lines) {
      const a = unpack(L.d, Int16Array), n = a.length / 4, P = [];
      let x = L.o[0] * 10, z = L.o[1] * 10;
      for (let i = 0; i < n; i++) {
        x += a[i * 4];
        z += a[i * 4 + 1];
        const w = a[i * 4 + 3];
        P.push({ x: x / 10, z: z / 10, y: a[i * 4 + 2] / 10, w: Math.abs(w) / 10, br: w < 0, s: i * 40 });
      }
      P.forEach((p, i) => {
        const q = P[Math.max(0, i - 1)],
          r = P[Math.min(n - 1, i + 1)],
          l = Math.hypot(r.x - q.x, r.z - q.z) || 1;
        p.nx = -(r.z - q.z) / l;
        p.nz = (r.x - q.x) / l;
        for (const o of [-p.w / 2 - 6, 0, p.w / 2 + 6]) take(p.x + p.nx * o, p.z + p.nz * o);
      });
      for (let i = 0, run = null, at = null; i + 1 < n; i++) {
        const t = tile((P[i].x + P[i + 1].x) / 2, (P[i].z + P[i + 1].z) / 2);
        if (t !== at) {
          at = t;
          run = { kind: L.k, p: [P[i]] };
          t.runs.push(run);
        }
        run.p.push(P[i + 1]);
      }
      this.lines.push({ kind: L.k, p: P });
    }
    const b = unpack(DATA.buildings, Float32Array);
    for (let i = 0; i < b.length; i += 8) {
      const q = { x: b[i], z: b[i + 1], l: b[i + 2], w: b[i + 3], a: b[i + 4], h: b[i + 5], works: b[i + 6], c: b[i + 7] },
        ux = Math.cos(q.a),
        uz = Math.sin(q.a);
      tile(q.x, q.z).blds.push(q);
      for (let u = -q.l / 2 - 10; u <= q.l / 2 + 10; u += 30)
        for (let v = -q.w / 2 - 10; v <= q.w / 2 + 10; v += 30)
          take(q.x + ux * u - uz * v, q.z + uz * u + ux * v);
    }
  }
  covers(x, z) { return this.taken.has(key(Math.floor(x / CELL), Math.floor(z / CELL))); }
}

// the surfaces side by side in one picture, 24 m long: toll road, ramp, ballast with two tracks, slab of the high-speed line, concrete
const U = [[0.01, 0.24], [0.26, 0.49], [0.51, 0.69], [0.71, 0.89], [0.93, 0.97]];
function surfaces() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const x = c.getContext('2d');
  const band = (k, col) => {
    x.fillStyle = col;
    x.fillRect((U[k][0] - 0.01) * 512, 0, (U[k][1] - U[k][0] + 0.02) * 512, 256);
    return (t, w, col2, y0 = 0, y1 = 256) => {
      x.fillStyle = col2;
      x.fillRect((U[k][0] + (U[k][1] - U[k][0]) * t) * 512 - w / 2, y0, w, y1 - y0);
    };
  };
  let l = band(0, '#4b4c4f');
  l(0.02, 5, '#8d8b84');
  l(0.98, 5, '#8d8b84');
  l(0.09, 2.5, '#e9e9e4');
  l(0.91, 2.5, '#e9e9e4');
  for (const t of [0.36, 0.64]) {
    l(t, 2, '#dcdcd6', 0, 70);
    l(t, 2, '#dcdcd6', 128, 198);
  }
  l = band(1, '#525356');
  l(0.08, 3, '#e4e4de');
  l(0.92, 3, '#e4e4de');
  l = band(2, '#7d7266');
  for (let y = 0; y < 256; y += 8) {
    x.fillStyle = '#5f5850';
    for (const t of [0.12, 0.62]) x.fillRect((U[2][0] + 0.18 * t) * 512, y, 0.26 * 0.18 * 512, 4);
  }
  for (const t of [0.17, 0.33, 0.67, 0.83]) l(t, 2, '#3f3a36');
  l = band(3, '#b9b7b0');
  l(0.03, 4, '#8f8e89');
  l(0.97, 4, '#8f8e89');
  for (const t of [0.2, 0.34, 0.66, 0.8]) l(t, 2, '#55524d');
  band(4, '#aeaaa1');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export class Corridor {
  constructor(scene, field) {
    this.field = field;
    this.map = field.corridor;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.live = new Map();
    this.job = null;
    this.roadMat = new THREE.MeshLambertMaterial({
      map: surfaces(),
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -6
    });
    this.pierMat = new THREE.MeshLambertMaterial({ color: 0xa9a59c });
    this.box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    // a hall: walls to 0.86, a low ridge along the long side
    const P = [], K = [], q = (r, ...v) => {
      for (const t of v.length > 3 ? [v[0], v[1], v[2], v[0], v[2], v[3]] : v) {
        P.push(...t);
        K.push(r);
      }
    }, h = 0.5, y = 0.86;
    q(0, [-h, 0, h], [h, 0, h], [h, y, h], [-h, y, h]);
    q(0, [h, 0, -h], [-h, 0, -h], [-h, y, -h], [h, y, -h]);
    q(0, [h, 0, h], [h, 0, -h], [h, y, -h], [h, y, h]);
    q(0, [h, y, h], [h, y, -h], [h, 1, 0]);
    q(0, [-h, 0, -h], [-h, 0, h], [-h, y, h], [-h, y, -h]);
    q(0, [-h, y, -h], [-h, y, h], [-h, 1, 0]);
    q(1, [-h, y, h], [h, y, h], [h, 1, 0], [-h, 1, 0]);
    q(1, [h, y, -h], [-h, y, -h], [-h, 1, 0], [h, 1, 0]);
    this.hall = new THREE.BufferGeometry();
    this.hall.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    this.hall.setAttribute('aRoof', new THREE.Float32BufferAttribute(K, 1));
    this.hall.computeVertexNormals();
    this.hallMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.hallMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRoof;').replace(
        '#include <color_vertex>',
        `#include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb = mix(vec3(0.62, 0.61, 0.57) * (0.8 + 0.35 * fract(instanceColor.g * 53.0)), vColor.rgb, aRoof);
      #endif`
      );
    };
    litWindows(this.hallMat, 1.5, 'hall');
    this.roofs = [
      '#dfe3e6',
      '#c9d1d6',
      '#b4bec6',
      '#9fb3c4',
      '#e9e8e2',
      '#8ea2b4',
      '#c7ccc4',
      '#a8b8ac',
      '#b98a72'
    ].map((s) => {
      const n = parseInt(s.slice(1), 16);
      return [n >> 16, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255));
    });
  }
  get materials() { return [this.roadMat, this.pierMat, this.hallMat]; }
  update(cp, agl, F, force = false) {
    const far = agl > TOP ? 0 : Math.min(NEAR, F),
      d = (t) =>
        Math.hypot(
          Math.max(t.i * T - cp.x, 0, cp.x - (t.i + 1) * T),
          Math.max(t.j * T - cp.z, 0, cp.z - (t.j + 1) * T)
        );
    for (const [t, g] of this.live)
      if (agl > TOP + 300 || d(t) > KEEP) {
        this.group.remove(g);
        g.traverse((o) => {
          if (o.isInstancedMesh) o.dispose();
          else if (o.geometry) o.geometry.dispose();
        });
        this.live.delete(t);
      }
    if (this.job && d(this.job.t) > KEEP) this.job = null;
    const t0 = performance.now();
    do {
      if (!this.job) {
        let best = null, bd = far;
        const I = Math.floor(cp.x / T), J = Math.floor(cp.z / T), n = Math.ceil(NEAR / T);
        if (far)
          for (let j = J - n; j <= J + n; j++)
            for (let i = I - n; i <= I + n; i++) {
              const t = this.map.tiles.get(key(i, j));
              if (t && !this.live.has(t)) {
                const e = d(t);
                if (e < bd) {
                  bd = e;
                  best = t;
                }
              }
            }
        if (!best) return;
        this.job = { t: best, g: this.build(best) };
      }
      const r = this.job.g.next();
      if (r.done) {
        this.live.set(this.job.t, r.value);
        this.group.add(r.value);
        this.job = null;
      }
    } while (force || performance.now() - t0 < 1.5);
  }
  *build(t) {
    const f = this.field,
      X = t.i * T,
      Z = t.j * T,
      g = new THREE.Group(),
      pos = [],
      nor = [],
      uv = [],
      idx = [],
      piers = [];
    let n = 0;
    const V = (x, y, z, u, v, nx, ny, nz) => {
      pos.push(x - X, y, z - Z);
      nor.push(nx, ny, nz);
      uv.push(u, v);
      return pos.length / 3 - 1;
    };
    for (const run of t.runs) {
      let prev = null;
      const [u0, u1] = U[run.kind], uc = 0.95;
      for (const p of run.p) {
        if (++n % 12 === 0) yield;
        if (f.nearAirport(p.x, p.z, 60)) {
          prev = null;
          continue;
        }
        const h = f.height(p.x, p.z),
          y = Math.max(p.y, h + 1.1),
          hw = p.w / 2,
          gap = y - h,
          open = p.br && gap > 5,
          low = open ? y - 1.9 : Math.min(h - 3, y - 2),
          v = p.s / 24;
        const lx = p.x - p.nx * hw,
          lz = p.z - p.nz * hw,
          rx = p.x + p.nx * hw,
          rz = p.z + p.nz * hw,
          slope = open ? 0 : Math.min(12, gap * 1.4); // a bank under a road above the ground
        const c = [
          V(lx, y, lz, u0, v, 0, 1, 0),
          V(rx, y, rz, u1, v, 0, 1, 0),
          V(lx, y, lz, uc, v, -p.nx, 0.3, -p.nz),
          V(lx - p.nx * slope, low, lz - p.nz * slope, uc, v, -p.nx, 0.3, -p.nz),
          V(rx, y, rz, uc, v, p.nx, 0.3, p.nz),
          V(rx + p.nx * slope, low, rz + p.nz * slope, uc, v, p.nx, 0.3, p.nz)
        ];
        if (prev) {
          const o = prev;
          idx.push(
            o[0],
            o[1],
            c[0],
            o[1],
            c[1],
            c[0],
            o[2],
            c[2],
            o[3],
            c[2],
            c[3],
            o[3],
            o[4],
            o[5],
            c[4],
            o[5],
            c[5],
            c[4]
          );
        }
        if (open) piers.push([p, h, y - 1.6]);
        prev = c;
      }
    }
    if (idx.length) {
      const G = new THREE.BufferGeometry();
      G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      G.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      G.setIndex(idx);
      G.computeBoundingSphere();
      g.add(new THREE.Mesh(G, this.roadMat));
    }
    yield;
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      a = new THREE.Vector3(),
      s = new THREE.Vector3(),
      Y = new THREE.Vector3(0, 1, 0),
      col = new THREE.Color();
    if (piers.length) {
      const im = new THREE.InstancedMesh(this.box, this.pierMat, piers.length);
      piers.forEach(([p, h, y], i) => {
        a.set(p.x - X, h - 3, p.z - Z);
        s.set(Math.min(7, p.w * 0.45), y - h + 3, 2.4);
        im.setMatrixAt(i, m.compose(a, q.setFromAxisAngle(Y, -Math.atan2(p.nz, p.nx)), s));
      });
      im.computeBoundingSphere();
      g.add(im);
    }
    const B = [];
    for (const b of t.blds) {
      if (f.nearAirport(b.x, b.z, 260)) continue;
      const ux = Math.cos(b.a), uz = Math.sin(b.a);
      let lo = 1e9, hi = -1e9;
      for (const [k, o] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const h = f.height(
          b.x + ux * k * b.l * 0.45 - uz * o * b.w * 0.45,
          b.z + uz * k * b.l * 0.45 + ux * o * b.w * 0.45
        );
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      B.push([b, lo - 1.5, hi - lo + b.h + 1.5]);
      yield;
    }
    if (B.length) {
      const im = new THREE.InstancedMesh(this.hall, this.hallMat, B.length);
      B.forEach(([b, y, h], i) => {
        a.set(b.x - X, y, b.z - Z);
        s.set(b.l, h, b.w);
        im.setMatrixAt(i, m.compose(a, q.setFromAxisAngle(Y, -b.a), s));
        const c = this.roofs[Math.floor(hash2(b.c, i, 3) * (b.works ? 8.2 : 9)) % 9],
          k = 0.86 + hash2(i, b.c, 5) * 0.2;
        im.setColorAt(i, col.setRGB(c[0] * k, c[1] * k, c[2] * k));
      });
      im.computeBoundingSphere();
      g.add(im);
    }
    g.position.set(X, 0, Z);
    g.traverse((o) => {
      o.layers.set(1);
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    return g;
  }
}
