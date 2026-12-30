import * as THREE from 'three';
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { HOUSES } from './gen/houses.js';
import { farAt } from './geo.js';
import { srgbToLinear } from './util.js';
import { litWindows } from './windows.js';

// the real houses round SUB, KJT, DPS and LOP (data/airports/houses/<ICAO>.houses.json, written by
// tools/osm-airports.mjs from the map's building outlines): position, size, bearing and height of each one, so the
// streets, the gaps and the usual height follow the place. Within `R` metres of the runway they replace the random
// houses of src/chunks.js buildDecor. One instanced mesh a tile: a pale box under a hip roof in the instance's colour.
const R = 2600, SIZE = 2000;
const PAL = { // roofs: clay tiles, weathered tiles, zinc, concrete decks
  java: ['#a2563a', '#8d4a35', '#b36a48', '#7b4636', '#96908a', '#b9b4aa'],
  bali: ['#b0573a', '#9b4a33', '#c06c4a', '#84503f', '#a9a49c', '#c9c4b8'],
  lombok: ['#a5583b', '#8f4d37', '#a8aeb2', '#8b9196', '#b7805c', '#c2bdb2'],
  modern: ['#c9bfa8', '#d8d2c4', '#b8b4ac', '#a9a8a4', '#cbb898', '#e0dcd2'], // flat concrete decks (DXB, BKK, PKX)
};
const WALL = '#e9e4d8';
const lin = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255));
};
const bytes = (s) => {
  if (typeof atob !== 'function') return new Uint8Array(Buffer.from(s, 'base64'));
  const b = atob(s), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};

export class HouseMap {
  constructor(airports) {
    this.tiles = new Map();
    this.zones = [];
    for (const ap of airports) {
      const H = HOUSES[ap.id];
      if (!H) continue;
      this.zones.push(ap);
      // metres from the runway's middle; from the reference point at the three far airports
      const O = farAt(ap.x, ap.z) && ap.arp ? ap.arp : ap;
      const u = inflateSync(bytes(H.data)),
        v = new DataView(u.buffer, u.byteOffset, u.byteLength),
        pal = (PAL[H.palette] || PAL.java).map(lin),
        n = u.length / 10;
      for (let i = 0; i < n; i++) {
        const o = i * 10,
          x = O.x + v.getInt16(o, true) / 2,
          z = O.z - v.getInt16(o + 2, true) / 2,
          c = u[o + 8];
        const k = `${Math.floor(x / SIZE)},${Math.floor(z / SIZE)}`;
        if (!this.tiles.has(k)) this.tiles.set(k, []);
        // long side: hu = half length along the bearing (from north, clockwise)
        this.tiles.get(k).push({
          x,
          z,
          hu: u[o + 4] / 4,
          hv: u[o + 5] / 4,
          br: (u[o + 6] * Math.PI) / 255,
          h: u[o + 7] / 6,
          c: pal[c % pal.length],
          s: 0.88 + ((c >> 3) / 32) * 0.24
        });
      }
    }
  }
  // the point lies where the real houses are known: no random ones there
  covers(x, z) {
    for (const ap of this.zones) {
      if (Math.abs(x - ap.x) > 6000 || Math.abs(z - ap.z) > 6000) continue;
      const { a, b } = ap.toLocal(x, z);
      if (Math.hypot(Math.max(0, Math.abs(a) - ap.L2), b) < R - 60) return true;
    }
    return false;
  }
  mesh(ix, iz, height) {
    const L = this.tiles.get(`${ix},${iz}`);
    if (!L) return null;
    if (!this.geo) {
      this.build();
      litWindows(this.mat, 0.6, 'house');
    }
    const im = new THREE.InstancedMesh(this.geo, this.mat, L.length),
      m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      p = new THREE.Vector3(),
      sc = new THREE.Vector3(),
      Y = new THREE.Vector3(0, 1, 0),
      col = new THREE.Color();
    L.forEach((h, i) => {
      p.set(h.x - ix * SIZE, Math.max(0.5, height(h.x, h.z)) - 0.6, h.z - iz * SIZE);
      sc.set(h.hv * 2, h.h + 0.6, h.hu * 2); // z of the box = along the bearing
      m.compose(p, q.setFromAxisAngle(Y, Math.PI - h.br), sc);
      im.setMatrixAt(i, m);
      im.setColorAt(i, col.setRGB(h.c[0] * h.s, h.c[1] * h.s, h.c[2] * h.s));
    });
    im.computeBoundingSphere();
    return im;
  }
  build() {
    // unit house: walls to 0.68, a hip roof with a small overhang to 1
    const P = [], K = [], q = (r, ...v) => {
      const [a, b, c, d] = v;
      for (const t of d ? [a, b, c, a, c, d] : [a, b, c]) {
        P.push(...t);
        K.push(r);
      }
    };
    const x = 0.5, y = 0.68, e = 0.55, g = 0.22;
    q(0, [-x, 0, x], [x, 0, x], [x, y, x], [-x, y, x]);
    q(0, [x, 0, -x], [-x, 0, -x], [-x, y, -x], [x, y, -x]);
    q(0, [x, 0, x], [x, 0, -x], [x, y, -x], [x, y, x]);
    q(0, [-x, 0, -x], [-x, 0, x], [-x, y, x], [-x, y, -x]);
    q(1, [e, y, e], [e, y, -e], [0, 1, -g], [0, 1, g]);
    q(1, [-e, y, -e], [-e, y, e], [0, 1, g], [0, 1, -g]);
    q(1, [-e, y, e], [e, y, e], [0, 1, g]);
    q(1, [e, y, -e], [-e, y, -e], [0, 1, -g]);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    this.geo.setAttribute('aRoof', new THREE.Float32BufferAttribute(K, 1));
    this.geo.computeVertexNormals();
    const w = lin(WALL).map((v) => v.toFixed(4)).join(', ');
    this.mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRoof;').replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix(vec3(${w}) * (0.82 + 0.3 * fract(instanceColor.r * 37.0)), vColor.rgb, aRoof);
        #endif`
      );
    };
  }
}
