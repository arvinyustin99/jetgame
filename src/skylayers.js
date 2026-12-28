import * as THREE from 'three';
import { vnoise, smoothstep } from './util.js';
import { pattern, WIND, SUNLIGHT } from './cumulonimbus.js';
import { cloudStencil } from './weather.js';
import { WANG_GLSL, wangTexture, wangAt } from './wangtiles.js';
import { TAILS, tailsAt } from './mares-tails.js';

// the flat cloud layers of Cloudy weather, between and above the cumulus and the towers:
//   stratus      a grey, soft, featureless bank about 2,000 ft above the ground; small and local (wet lowland, coasts, near storms)
//   altostratus  15,500 ft: grey-blue patches where the thick low cloud (cufields.js) is broken; from below the sun is a dim, blurred disc
//   cirrus       34,000 and 39,500 ft: a few groups of curved, feathery mare's tails with clear sky between them, and plumes from the anvils
// One weather pattern drives all of them and the towers (cumulonimbus.js pattern: 0 open ... 1 stormy, 200-600 km across).
// Each layer is one sheet that follows the camera; what is on it belongs to the world. Its texture is laid by the rules of Wang tiles (wangtiles.js),
// so it never repeats.
const FT = 0.3048;
export const LAYERS = {
  stratus: { y: 2000 * FT, reach: 42000, op: 0.82 }, // above the ground
  alto: { y: 15500 * FT, reach: 140000, op: 0.8 },
  cirrusLow: { y: 34000 * FT, reach: 150000, op: 0.75, share: 0.65 }, // share: of the cover map; two full layers would cross like a net
  cirrus: { y: 39500 * FT, reach: 150000, op: 0.85, share: 1 },
};

const PN = 64, PC = 6000, PM = PN * PC; // the cover map: 64 x 64 texels of 6 km round the camera

// how the altostratus and the stratus lay the broad patches of the Wang tiles twice: [km along the wind, km across, turned by (rad)]
const LAY = {
  alto: [[118, 92, 0], [47, 41, 0.5]],
  cirrus: [[1, 1, 0], [1, 1, 0]],
  stratus: [[34, 27, 0.2], [13, 11, 1.1]]
};
const CH = { alto: 0, cirrus: 1, stratus: 2 };
const matrix = ([a, c, r]) => {
  const co = Math.cos(WIND + r), si = Math.sin(WIND + r);
  return [co / a / 1000, si / a / 1000, -si / c / 1000, co / c / 1000];
};

function sheet(kind, { op, share = 1 }, map, towers) {
  const M = LAY[kind].map(matrix);
  const u = {
    tWang: { value: wangTexture() }, uAt: { value: new THREE.Vector2() }, tMap: { value: map }, uM1: { value: new THREE.Vector4(...M[0]) }, uM2: { value: new THREE.Vector4(...M[1]) }, uMO: { value: new THREE.Vector2() },
    uSize: { value: 1 }, uOp: { value: op }, uShare: { value: share }, uDy: { value: 0 }, uY: { value: 0 }, uHaze: { value: new THREE.Vector2() }, uAmb: { value: new THREE.Color() }, uKey: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uSunE: { value: 0 }, uL: { value: new THREE.Vector3() }, fogColor: { value: new THREE.Color() }, ...towers,
  };
  const mat = cloudStencil(new THREE.ShaderMaterial({
    uniforms: u, transparent: true, side: THREE.DoubleSide, depthWrite: kind !== 'cirrus',
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uSize; varying vec2 vP; varying float vZ;
      void main(){ vP = position.xz * uSize; vec4 mv = modelViewMatrix * vec4(vP.x, 0.0, vP.y, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform vec2 uAt; uniform sampler2D tMap; uniform vec4 uM1; uniform vec4 uM2; uniform vec2 uMO; uniform float uOp; uniform float uShare; uniform float uDy; uniform float uY; uniform vec2 uHaze;
      uniform vec3 uAmb; uniform vec3 uKey; uniform vec3 uSun; uniform float uSunE; uniform vec3 uL; uniform vec3 fogColor; uniform sampler2D tCol; uniform sampler2D tDep; uniform vec4 uTow; varying vec2 vP; varying float vZ;
      #include <logdepthbuf_pars_fragment>
      ${SUNLIGHT}
      ${WANG_GLSL}
      ${TAILS}
      vec2 lay(vec4 m){ vec2 w = vP + uAt; return vec2(dot(m.xy, w), dot(m.zw, w)); }
      void main(){
        #include <logdepthbuf_fragment>
        float r = length(vP), cov = texture2D(tMap, vP / ${PM.toFixed(1)} + uMO)[${CH[kind]}];
        if (cov < 0.01 || r > uHaze.y) discard;
        ${kind === 'cirrus' ? '' : `vec4 t1 = T(lay(uM1)); float n1 = ${kind === 'alto' ? 't1.b * 0.9 + t1.r * 0.1' : 't1.b'}, n2 = T(lay(uM2)).b;`}
        vec3 dir = normalize(vec3(vP.x, uDy, vP.y)), sun = sunAt(uY); sun = mix(sun, vec3(dot(sun, vec3(0.3, 0.59, 0.11))), 0.8 * smoothstep(0.1, 0.45, overHorizon(uY))); float mu = max(dot(dir, uL), 0.0), a, k; vec3 c;
        ${kind === 'cirrus' ? `a = tails(lay(uM1) * 1000.0, cov * uShare);
        c = uAmb * 0.9 + uKey + sun * (0.72 + 0.35 * pow(mu, 40.0));`
        : `vec3 amb = mix(uAmb, vec3(dot(uAmb, vec3(0.3, 0.59, 0.11))), 0.6); float n = n1 * 0.72 + n2 * 0.28, th = 1.0 - cov; k = smoothstep(th, 1.0, n); a = smoothstep(th - 0.03, th + ${kind === 'alto' ? '0.17' : '0.3'}, n) * min(1.0, cov * 12.0);
        ${kind === 'alto' ? `float up = step(uDy, 0.0), body = 0.9 + 0.2 * (n2 - k), lump = 0.72 + 0.5 * smoothstep(0.2, 0.9, T(lay(uM2) * 5.0).b * 0.45 + n2 * 0.55); // up: the camera is above it
        c = mix(((amb * 0.8 + uKey) + sun * 0.09) * (1.12 - 0.45 * k) * body * vec3(0.9, 0.95, 1.1), ((amb + uKey) + sun * 0.5 * body) * lump * vec3(0.95, 0.98, 1.05), up);
        c += (1.0 - up) * sun * pow(1.0 - k, 3.0) * (0.75 * smoothstep(0.9988, 0.99965, mu) + 0.3 * pow(mu, 180.0) + 0.1 * pow(mu, 14.0)); // the sun through it: a dim, blurred disc`
          : `c = ((amb * 1.05 + uKey) + sun * mix(0.1, 0.36, step(uDy, 0.0))) * (0.84 + 0.3 * n2 - 0.12 * k);`}`}
        float h = smoothstep(uHaze.x, uHaze.y, r);
        a *= uOp * (1.0 - h) * ${kind === 'cirrus' ? 'smoothstep(0.012, 0.06, abs(dir.y)) * smoothstep(60.0, 350.0, abs(uDy))' : 'smoothstep(20.0, 160.0, abs(uDy))'}; // seen edge-on a sheet is only a line
        if (uTow.w > 0.0) { // a tower behind this point: the sheet thins out on its way to it, from about half the distance, so there is no line where they meet
          vec2 q = gl_FragCoord.xy * uTow.xy; vec3 d = texture2D(tDep, q).rgb; float z = exp2((d.r + d.g / 255.0) * uTow.z) - 1.0;
          float t = texture2D(tCol, q).a * (1.0 - d.b * step(0.0, uDy)); a *= 1.0 - t * smoothstep(0.45, 1.0, vZ / z);${kind === 'cirrus' ? ' a *= 1.0 - t * (1.0 - smoothstep(0.06, 0.16, abs(dir.y))); // and streaks seen nearly edge-on would draw level lines across it' : ''}
        }
        if (a < ${kind === 'cirrus' ? '0.01' : '0.05'}) discard;
        gl_FragColor = vec4(mix(min(c, vec3(1.0)), fogColor, h * 0.8), a);
        #include <colorspace_fragment>
      }`,
  }));
  return { kind, M, mat, u };
}

export class SkyLayers {
  constructor(group, relief, airports) {
    this.relief = relief;
    this.airports = airports;
    this.seed = 1;
    this.show = { stratus: true, alto: true, cirrus: true };
    this.data = new Uint8Array(PN * PN * 4);
    this.map = new THREE.DataTexture(this.data, PN, PN);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.at = { x: 0, z: 0 };
    this.key = null;
    this.tow = { tCol: { value: null }, tDep: { value: null }, uTow: { value: new THREE.Vector4() } }; // the towers' picture and depth (cumulonimbus.js), shared
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.list = Object.entries(LAYERS).map(([id, L]) => {
      const kind = id.startsWith('cirrus') ? 'cirrus' : id,
        s = sheet(kind, L, this.map, this.tow),
        m = new THREE.Mesh(geo, s.mat);
      m.frustumCulled = false;
      s.u.uSize.value = L.reach;
      s.u.uHaze.value.set(L.reach * 0.35, L.reach);
      group.add(m);
      return { ...L, ...s, id, m, shift: id === 'cirrusLow' ? 437000 : 0 };
    });
  }
  reset(seed = this.seed) {
    this.seed = seed;
    this.key = null;
  }
  // the cover of every layer round the camera (0 ... 1), from the weather pattern, the towers, the thick low cloud (CuFields.data, on the same grid) and the ground
  place(cp, cells, thick, regions) {
    const ci = Math.floor(cp.x / PC / 2) * 2, cj = Math.floor(cp.z / PC / 2) * 2, key = ci + ',' + cj;
    if (key === this.key) return;
    this.key = key;
    const D = this.data, h = PN / 2, rl = this.relief;
    for (let j = 0; j < PN; j++)
      for (let i = 0; i < PN; i++) {
        const gi = ci + i - h,
          gj = cj + j - h,
          x = (gi + 0.5) * PC,
          z = (gj + 0.5) * PC,
          k = (j * PN + i) * 4,
          W = pattern(x, z, this.seed);
        // the altostratus only fills in where the thick cloud below is broken, and thins out toward the congestus and the nimbostratus (cufields.js), so
        // no flat sheet cuts through their heads
        let alto = 0.6 * smoothstep(0.3, 0.6, W) * (1 - thick[k + 2] / 255) * (1 - thick[k + 3] / 255) * (1 - 0.5 * thick[k] / 255) * (0.15 + 0.85 * regions.at(x, z, 0.1)),
          cir = 0.1 + 0.4 * smoothstep(0.3, 0.75, W) * vnoise(x / 70000, z / 70000, this.seed + 31),
          storm = 0,
          near = 0,
          plume = 0;
        for (const q of cells) {
          const dx = x - q.x, dz = z - q.z;
          if (dx * dx + dz * dz > 1.6e10) continue;
          const a = Math.max(q.Ra, q.R * 1.6),
            u = dx * q.wx + dz * q.wz - q.anvAt,
            v = Math.abs(dz * q.wx - dx * q.wz);
          storm = Math.max(storm, 1 - smoothstep(q.R + 6000, q.R + 32000, Math.hypot(dx, dz)));
          near = Math.max(near, 1 - smoothstep(a, a + 40000, Math.hypot(dx - q.wx * q.anvAt, dz - q.wz * q.anvAt)));
          if (q.Ra)
            plume = Math.max(
              plume,
              0.7 * smoothstep(-a * 0.8, a * 0.5, u) * (1 - smoothstep(a * 1.4, a * 4.5, u)) * (1 - smoothstep(a * 0.4, a * (0.9 + 0.12 * Math.max(0, u / a)), v))
            ); // the plume: from the anvil downwind, 3-4 times its length
        }
        cir = Math.max(cir * (1 - 0.9 * near), plume); // the thin cloud opens gradually round a tower, which must not stand in it like in a sea
        alto = Math.min(0.6, alto * (1 - storm));
        let st = 0;
        if (Math.hypot(x - cp.x, z - cp.z) < 66000) {
          const g = rl.node(gi * 2, gj * 2),
            sea = [[-3, 0], [3, 0], [0, -3], [0, 3]].filter(([a, b]) => rl.node(gi * 2 + a, gj * 2 + b) <= 1).length;
          const wet = (g <= 1 ? 0.25 : 1 - smoothstep(60, 260, g)) * (sea > 0 && sea < 4 ? 1.5 : 1) * (0.35 + 0.9 * smoothstep(0.35, 0.7, W))
            + 0.5 * storm;
          st = Math.min(
            0.65,
            0.75 * wet * smoothstep(0.52, 0.76, vnoise(x / 26000, z / 26000, this.seed + 17))
          ) * (1 - smoothstep(200, 380, g)) * (1 - thick[k] / 255); // no flat patches in the gaps of the thick cloud
          for (const a of this.airports)
            if (Math.abs(a.x - x) < 24000 && Math.abs(a.z - z) < 24000)
              st *= smoothstep(18000, 23000, Math.hypot(a.x - x, a.z - z)); // none within 15 km of an airport (3 km: half a texel)
          alto *= 1 - smoothstep(LAYERS.alto.y - 2100, LAYERS.alto.y - 1300, g); // open where high ground or its hat comes up through it
        }
        D[k] = 255 * alto;
        D[k + 1] = 255 * Math.min(1, cir);
        D[k + 2] = 255 * st;
        D[k + 3] = 255 * W;
      }
    this.at.x = ci * PC;
    this.at.z = cj * PC;
    this.map.needsUpdate = true;
  }
  // cover of channel ch at a place, 0 ... 1
  cover(x, z, ch) {
    const u = (x - this.at.x) / PC + PN / 2 - 0.5,
      v = (z - this.at.z) / PC + PN / 2 - 0.5,
      i = Math.floor(u),
      j = Math.floor(v),
      D = this.data;
    if (i < 0 || j < 0 || i > PN - 2 || j > PN - 2) return 0;
    const a = u - i, b = v - j, g = (p, q) => D[(q * PN + p) * 4 + ch];
    return ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b)
      + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b) / 255;
  }
  // how thick a layer is drawn at a place, 0 ... 1: the same sums as the shader
  alpha({ kind, shift = 0, share = 1 }, x, z) {
    const ch = CH[kind], c = this.cover(x, z, ch);
    if (c < 0.01) return 0;
    x += shift;
    z -= shift;
    const [m, k] = LAY[kind].map(matrix), at = (q) => wangAt(q[0] * x + q[1] * z, q[2] * x + q[3] * z, 2);
    if (kind === 'cirrus') return tailsAt(1000 * (m[0] * x + m[1] * z), 1000 * (m[2] * x + m[3] * z), c * share);
    const n = [at(m), at(k)];
    return smoothstep(
      1 - c - 0.03,
      1 - c + (kind === 'alto' ? 0.17 : 0.3),
      n[0] * 0.72 + n[1] * 0.28
    ) * Math.min(1, c * 12);
  }
  // 0 ... 1: how much of the sun's disk cloud hides from p, following the line to the sun through the layers
  sunVeil(p, dir) {
    if (dir.y < 0.03) return 0;
    let t = 1;
    for (const L of this.list) {
      const y = L.wy ?? L.y, s = (y - p.y) / dir.y;
      if (s > 0 && s < L.reach && L.m.visible)
        t *= 1 - L.op * (L.kind === 'cirrus' ? 0.4 : 1) * this.alpha(L, p.x + dir.x * s, p.z + dir.z * s);
    }
    return 1 - t;
  }
  // how dull the light is below the layers here (from the cover, so it changes slowly)
  dull(p) {
    const f = (y, w) => 1 - smoothstep(y - w, y + w, p.y);
    return Math.max(
      0.08 * f(LAYERS.cirrus.y, 300),
      0.6 * Math.min(1, this.cover(p.x, p.z, 0) * 1.5) * f(LAYERS.alto.y, 250)
    );
  }
  update(cp, lift, fogColor, light, keyCol) {
    for (const L of this.list) {
      const u = L.u,
        y = L.wy = L.kind === 'stratus' ? L.y + lift + (cp.y > L.y + lift ? 180 : 0) : L.y,
        below = cp.y < y; // seen from above, stratus shows its top
      L.m.visible = this.show[L.kind];
      L.m.position.set(cp.x, y, cp.z);
      // far to near. Below: cirrus, altostratus, stratus; above: the other way round (stratus lies under the cumulus, the rest over it)
      L.m.renderOrder = below
        ? { cirrus: 1.2, cirrusLow: 1.3, alto: 1.6, stratus: 2.2 }[L.id]
        : { stratus: 1.9, alto: 4, cirrusLow: 4.3, cirrus: 4.4 }[L.id];
      u.uAt.value.set(cp.x + L.shift, cp.z - L.shift);
      u.uMO.value.set((cp.x - this.at.x) / PM + 0.5, (cp.z - this.at.z) / PM + 0.5);
      u.uDy.value = y - cp.y;
      u.uY.value = y;
      u.fogColor.value.copy(fogColor);
      u.uAmb.value.copy(light.ambTop);
      u.uKey.value.copy(light.moon).multiplyScalar(0.4);
      u.uSun.value.copy(light.sun);
      u.uSunE.value = light.elev * Math.PI / 180;
      u.uL.value.copy(light.sunDir);
      if (keyCol) u.uKey.value.add(keyCol);
    }
  }
  // the towers' picture for the soft meeting line. size: of the world pass; march: CbMarch
  towers(march, w, h, far) {
    const on = march.quad.visible;
    this.tow.uTow.value.set(1 / w, 1 / h, Math.log2(far + 1), on ? 1 : 0);
    if (on) {
      this.tow.tCol.value = march.rt.textures[0];
      this.tow.tDep.value = march.rt.textures[1];
    }
  }
}
