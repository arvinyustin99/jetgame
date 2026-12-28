import * as THREE from 'three';
import { hash2, smoothstep, vnoise } from './util.js';
import { project } from './geo.js';
import { PEAKS } from './region.js';
import { VOLCANOES } from './steam.js';
import { WIND } from './cumulonimbus.js';
import { cloudStencil } from './weather.js';

// cloud over high ground by night, in Fair and Cloudy. The air cools and sinks: the cloud lies round the slopes of a mountain from
// its middle height up (a collar) and the summit stands clear above it; the Bandung basin gets a thin veil. weather.js
// Relief.band() puts both into a map, cufields.js draws it. Now and then a thin lens (lenticular) stands over a summit (Lenses, here).
export const COLLAR = {
  from: 0.45, to: 0.76, // underside and top, as a share of the height from the land around (mean of 45 km) to the summit
  clear: 280, relief: [450, 900], // m: the least that stays clear below the summit; how high a mountain must rise (none ... full)
  gaps: 0.27, // more: fewer breaks in the collar
  fair: 0.8, // in Fair: narrower
};
// a basin that cools off after a hot day. rx, rz: half axes (m), gap: underside above the floor, density: 1 = like the other clouds
export const BASINS = [{
  name: 'Bandung',
  ...project(-6.965, 107.63),
  rx: 24000,
  rz: 14000,
  floor: 745,
  gap: 430,
  th: 210,
  density: 0.13
}];
// 0 ... 1: the veil of a basin at a place on ground g (m), or null
export function basinAt(x, z, g, seed) {
  for (const B of BASINS) {
    const d = Math.hypot((x - B.x) / B.rx, (z - B.z) / B.rz);
    if (d > 1.15) continue;
    const n = 0.6 * vnoise(x / 7000, z / 7000, seed + 95) + 0.4 * vnoise(x / 3000, z / 3000, seed + 96);
    const w = (1 - smoothstep(0.7, 1.1, d)) * (1 - smoothstep(B.floor + 150, B.floor + 330, g)) * smoothstep(0.28, 0.6, n);
    if (w > 0.02) return { w, base: B.floor + B.gap, th: B.th, den: B.density };
  }
  return null;
}

// Bandung in Cloudy by day: heaped, thick cloud on the ridge just south of Lembang (not over the town), slightly thick cloud on the southern
// mountains (Malabar, Patuha), and the basin between them open. h: the day's hat there (weather.js Relief.hat), g: ground, P: the highest near by
const BDO = {
  ridge: { ...project(-6.846, 107.645), rx: 11500, rz: 2300, base: 1430, th: 1150 },
  town: { ...project(-6.806, 107.615), r: [2600, 4200] },
  south: { ...project(-7.165, 107.6), rx: 30000, rz: 11000, th: 560 }
};
export function bandungDay(h, x, z, g, P) {
  const e = (q) => Math.hypot((x - q.x) / q.rx, (z - q.z) / q.rz),
    a = e(BASINS[0]),
    s = e(BDO.south),
    n = e(BDO.ridge);
  if (a > 1.6 && s > 1.2 && n > 1.6) return h;
  const v = { w: h.w, base: h.base, th: h.th };
  if (s < 1.1) {
    // moderate: a broken layer on the higher slopes
    const k = (1 - smoothstep(0.75, 1.1, s)) * smoothstep(1050, 1450, g);
    v.w += (k * (0.5 + 0.45 * vnoise(x / 6500, z / 6500, 97)) - v.w) * (1 - smoothstep(0.9, 1.1, s));
    v.th = BDO.south.th;
    v.base = Math.min(Math.max(g + 330, 1700), P - 150);
  }
  v.w *= 1 - (1 - smoothstep(0.8, 1.15, a)) * (1 - smoothstep(900, 1150, g)); // the basin floor
  v.w *= smoothstep(...BDO.town.r, Math.hypot(x - BDO.town.x, z - BDO.town.z));
  const k = 1 - smoothstep(0.75, 1.25, n);
  if (k > 0.02) {
    const o = v.w;
    v.w = Math.max(o, k);
    v.base = o > 0.02 ? v.base + (BDO.ridge.base - v.base) * k : BDO.ridge.base;
    v.th = o > 0.02 ? v.th + (BDO.ridge.th - v.th) * k : BDO.ridge.th * (0.6 + 0.4 * k);
  }
  return v.w > 0.02 ? v : { w: 0, base: 0, th: 0 };
}

// the floor of a basin: hardly any low cumulus there either, so the view over it and down its approach stays open
export const inBasin = (x, z) => BASINS.some((B) => Math.hypot((x - B.x) / B.rx, (z - B.z) / B.rz) < 0.95);

export const LENS = { chance: 0.2, minH: 1500, range: 70000, opacity: 0.6, max: 24 };
// the summits that can carry one: not the steaming ones, whose column stands there
const SUMMITS = PEAKS.map(([lat, lon, h, r, name]) => ({ name, h, ...project(lat, lon) }))
  .filter((p, i, A) =>
    p.h >= LENS.minH
    && A.findIndex((q) => q.name === p.name && Math.hypot(q.x - p.x, q.z - p.z) < 500) === i
    && !VOLCANOES.some((v) => Math.hypot(v.x - p.x, v.z - p.z) < 3500));
export const lensSummits = (seed) => SUMMITS.filter((p, i) => hash2(i, 11, seed + 811) < LENS.chance);

// Flat ellipsoids: a box each, and in it the way of the ray through the ellipsoid, so the lens is smooth from every side. One draw call.
export class Lenses {
  constructor(scene, field) {
    this.field = field;
    this.list = [];
    this.key = null;
    const box = new THREE.BoxGeometry(2, 2, 2), g = new THREE.InstancedBufferGeometry();
    g.index = box.index;
    g.setAttribute('position', box.attributes.position);
    const attr = (n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(LENS.max * 4), 4);
      g.setAttribute(n, a);
      return a;
    };
    this.at = attr('aAt');
    this.size = attr('aSize');
    g.instanceCount = 0;
    this.geo = g;
    this.mat = cloudStencil(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide,
      uniforms: {
        uCol: { value: new THREE.Color() },
        uK: { value: 0 },
        fogColor: { value: new THREE.Color() },
        uFog: { value: new THREE.Vector2() },
        uTurn: { value: new THREE.Vector2(Math.cos(WIND), Math.sin(WIND)) }
      },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 aAt; attribute vec4 aSize; uniform vec2 uTurn; varying vec3 vO; varying vec3 vP; varying float vD; varying float vA;
        void main(){ // in the lens's own space: x along the wind, a unit sphere
          vec3 q = position * aSize.xyz, c = cameraPosition - (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
          vP = position; vO = vec3(c.x * uTurn.x + c.z * uTurn.y, c.y, c.z * uTurn.x - c.x * uTurn.y) / aSize.xyz;
          vec4 mv = modelViewMatrix * vec4(aAt.xyz + vec3(q.x * uTurn.x - q.z * uTurn.y, q.y, q.z * uTurn.x + q.x * uTurn.y), 1.0);
          vD = length(mv.xyz); vA = aAt.w; gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `uniform vec3 uCol; uniform float uK; uniform vec3 fogColor; uniform vec2 uFog; varying vec3 vO; varying vec3 vP; varying float vD; varying float vA;
        #include <logdepthbuf_pars_fragment>
        void main(){
          #include <logdepthbuf_fragment>
          vec3 d = normalize(vP - vO); float b = dot(vO, d), q = b * b - dot(vO, vO) + 1.0; if (q <= 0.0) discard;
          float t1 = -b + sqrt(q), t0 = max(0.0, -b - sqrt(q)), way = max(0.0, t1 - t0) * 0.5; // 0 at the rim ... 1 through the middle
          float a = uK * vA * way * way * (3.0 - 2.0 * way), h = clamp(vO.y + d.y * (t0 + t1) * 0.5, -1.0, 1.0); if (a < 0.004) discard;
          float f = smoothstep(uFog.x, uFog.y, vD);
          gl_FragColor = vec4(mix(uCol * (0.95 + 0.25 * h + 0.2 * (1.0 - way)), fogColor, f), a * (1.0 - 0.6 * f));
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1.75;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  reset(seed) {
    this.list = lensSummits(seed);
    this.key = null;
  }
  // the terrain changed (the east sheet of the map arrived)
  resetHeights() {
    for (const p of SUMMITS) p.y = undefined;
    this.key = null;
  }
  // night: 0 ... 1; col: the clouds' colour now
  update(cp, night, fog, col) {
    this.mesh.visible = !this.warm;
    this.warm = true;
    if (night < 0.02 || !this.list.length) return;
    const near = this.list.filter((p) => Math.hypot(p.x - cp.x, p.z - cp.z) < LENS.range);
    if (!near.length) return;
    this.mesh.visible = false;
    const p0 = near.find((p) => p.y === undefined);
    if (p0) {
      let y = 0;
      for (let b = -4; b <= 4; b++)
        for (let a = -4; a <= 4; a++) {
          const x = p0.x + a * 350, z = p0.z + b * 350, h = this.field.height(x, z);
          if (h > y) {
            y = h;
            p0.px = x;
            p0.pz = z;
          }
        }
      p0.y = y;
    } // one a frame
    const L = near.filter((p) => p.y >= LENS.minH * 0.8), key = L.map((p) => p.name).join();
    if (key !== this.key) {
      this.key = key;
      let n = 0;
      const o = L[0];
      if (o) {
        this.mesh.position.set(Math.round(o.x), 0, Math.round(o.z));
        this.mesh.updateMatrixWorld();
      }
      for (const p of L) {
        const r = (k) => hash2(Math.round(p.x / 100), k, 812),
          a = 2300 + 1200 * r(1),
          b = a * (1.25 + 0.4 * r(2)),
          c = 130 + 70 * r(3),
          y = p.y + 40 + c * 0.75;
        for (const [k, up, sh] of [[1, 0, 1], [0.62, c * 1.55, 0.7]]) {
          if (n >= LENS.max || (sh < 1 && r(4) < 0.4)) break;
          this.at.array.set([p.px - this.mesh.position.x, y + up, p.pz - this.mesh.position.z, sh], n * 4);
          this.size.array.set([a * k, c * (sh < 1 ? 0.7 : 1), b * k, 0], n * 4);
          n++;
        }
      }
      this.geo.instanceCount = n;
      this.at.needsUpdate = this.size.needsUpdate = true;
    }
    if (!this.geo.instanceCount) return;
    const u = this.mat.uniforms;
    u.uK.value = LENS.opacity * night;
    u.uCol.value.copy(col);
    u.fogColor.value.copy(fog.color);
    u.uFog.value.set(fog.near, fog.far * 1.15);
    this.mesh.visible = true;
  }
}
