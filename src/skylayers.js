import * as THREE from 'three';
import { mulberry32, hash2, vnoise, smoothstep } from './util.js';
import { pattern, WIND, SUNLIGHT } from './cumulonimbus.js';
import { cloudStencil } from './weather.js';

// v1.17: the flat cloud layers of Cloudy weather, between and above the cumulus and the towers:
//   stratus      a grey, soft, featureless bank about 2,000 ft above the ground; small and local (wet lowland, coasts, near storms)
//   altostratus  15,500 ft: broad grey-blue fields with open areas between them; from below the sun is a dim, blurred disc
//   cirrus       34,000 and 39,500 ft: white streaks and hooked mare's tails along the wind, in patches, and plumes from the anvils
// One weather pattern drives all of them and the towers (cumulonimbus.js pattern: 0 open ... 1 stormy, 200-600 km across).
// Each layer is one sheet that follows the camera; what is on it belongs to the world. Texture repeats are hidden by laying the same
// texture twice at different sizes and angles, and by the pattern, which is different everywhere.
const FT = 0.3048;
export const LAYERS = {
  stratus: { y: 2000 * FT, reach: 42000, op: 0.82 }, // above the ground
  alto: { y: 15500 * FT, reach: 140000, op: 0.86 },
  cirrusLow: { y: 34000 * FT, reach: 150000, op: 0.75 },
  cirrus: { y: 39500 * FT, reach: 150000, op: 0.85 },
};
const PN = 64, PC = 6000, PM = PN * PC; // the cover map: 64 x 64 texels of 6 km round the camera
const TN = 512;

// R altostratus, G cirrus, B stratus, tileable. R and B are spread evenly over 0 ... 1, so a cut at 1 - c leaves about the share c
function layerTexture() {
  const N = TN, out = new Uint8Array(N * N * 4), rnd = mulberry32(5150);
  const lat = (gx, gy) => { const a = new Float32Array(gx * gy); for (let i = 0; i < a.length; i++) a[i] = rnd(); return { gx, gy, a }; };
  const s = (t) => t * t * (3 - 2 * t);
  const val = ({ gx, gy, a }, u, v) => {
    const fx = u * gx, fy = v * gy, i = fx | 0, j = fy | 0, tx = s(fx - i), i1 = (i + 1) % gx, j0 = (j % gy) * gx, j1 = ((j + 1) % gy) * gx;
    const p = a[j0 + i % gx] * (1 - tx) + a[j0 + i1] * tx, q = a[j1 + i % gx] * (1 - tx) + a[j1 + i1] * tx; return p + (q - p) * s(fy - j);
  };
  const even = (F, ch) => { const h = new Uint32Array(4096), n = F.length; let lo = 9, hi = -9; for (const v of F) { lo = Math.min(lo, v); hi = Math.max(hi, v); } const k = 4095 / (hi - lo); for (const v of F) h[(v - lo) * k | 0]++; let c = 0; const m = h.map((v) => { c += v; return 255 * c / n; }); for (let i = 0; i < n; i++) out[i * 4 + ch] = m[(F[i] - lo) * k | 0]; };
  const A = [lat(3, 4), lat(7, 9), lat(15, 19), lat(31, 37), lat(6, 70)], B = [lat(5, 5), lat(11, 11), lat(23, 23)], R = new Float32Array(N * N), T = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, k = y * N + x;
    R[k] = val(A[0], u, v) * 0.42 + val(A[1], u, v) * 0.27 + val(A[2], u, v) * 0.14 + val(A[3], u, v) * 0.06 + val(A[4], u, v) * 0.09; // the last one: faint fibres along the wind
    T[k] = val(B[0], u, v) * 0.6 + val(B[1], u, v) * 0.28 + val(B[2], u, v) * 0.12;
  }
  even(R, 0); even(T, 2);
  // cirrus: bundles of fibres; each starts at a bright head, and its tail bends away from the wind like a hook
  const C = new Float32Array(N * N);
  for (let b = 0; b < 30; b++) {
    const bx = rnd() * N, by = rnd() * N, len = 90 + rnd() * 190, hook = (rnd() < 0.12 ? -1 : 1) * (8 + rnd() * 26), n = 9 + Math.floor(rnd() * 12), wide = 8 + rnd() * 16;
    for (let f = 0; f < n; f++) {
      const ox = bx + (rnd() - 0.5) * 60, oy = by + (rnd() - 0.5) * wide * 2, L = len * (0.5 + rnd() * 0.6), k = 0.16 + rnd() * 0.3, w0 = 0.8 + rnd() * 1.8;
      for (let i = 0; i < L; i++) {
        const t = i / L, y = oy + hook * (1 - t) ** 3 + Math.sin(t * 5 + f) * 1.2, w = w0 * (0.7 + 2.2 * t), g = k * smoothstep(0, 0.06, t) * (1 - t) ** 1.2 / (0.75 + t);
        for (let d = -Math.ceil(w * 2); d <= w * 2; d++) { const Y = ((Math.round(y) + d) % N + N) % N, X = Math.floor(ox + i) % N; C[Y * N + X] += g * Math.exp(-((Math.round(y) + d - y) ** 2) / (w * w)); }
      }
    }
  }
  for (let i = 0; i < N * N; i++) { out[i * 4 + 1] = 255 * (1 - Math.exp(-1.5 * C[i])); out[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(out, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
// how each layer lays its texture twice: [km along the wind, km across, turned by (rad)]
const LAY = { alto: [[118, 92, 0], [47, 41, 0.5]], cirrus: [[150, 88, 0], [97, 61, 0.03]], stratus: [[34, 27, 0.2], [13, 11, 1.1]] };
const CH = { alto: 0, cirrus: 1, stratus: 2 };
const matrix = ([a, c, r]) => { const co = Math.cos(WIND + r), si = Math.sin(WIND + r); return [co / a / 1000, si / a / 1000, -si / c / 1000, co / c / 1000]; };
const fract = (v) => v - Math.floor(v);

function sheet(kind, op, tex, map, towers) {
  const M = LAY[kind].map(matrix), v4 = () => ({ value: new THREE.Vector4() });
  const u = {
    tLay: { value: tex }, tMap: { value: map }, uM1: { value: new THREE.Vector4(...M[0]) }, uM2: { value: new THREE.Vector4(...M[1]) }, uO: v4(), uMO: { value: new THREE.Vector2() },
    uSize: { value: 1 }, uOp: { value: op }, uDy: { value: 0 }, uY: { value: 0 }, uHaze: { value: new THREE.Vector2() }, uAmb: { value: new THREE.Color() }, uKey: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uSunE: { value: 0 }, uL: { value: new THREE.Vector3() }, fogColor: { value: new THREE.Color() }, ...towers,
  };
  const mat = cloudStencil(new THREE.ShaderMaterial({
    uniforms: u, transparent: true, side: THREE.DoubleSide, depthWrite: kind !== 'cirrus',
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uSize; varying vec2 vP; varying float vZ;
      void main(){ vP = position.xz * uSize; vec4 mv = modelViewMatrix * vec4(vP.x, 0.0, vP.y, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform sampler2D tLay; uniform sampler2D tMap; uniform vec4 uM1; uniform vec4 uM2; uniform vec4 uO; uniform vec2 uMO; uniform float uOp; uniform float uDy; uniform float uY; uniform vec2 uHaze;
      uniform vec3 uAmb; uniform vec3 uKey; uniform vec3 uSun; uniform float uSunE; uniform vec3 uL; uniform vec3 fogColor; uniform sampler2D tCol; uniform sampler2D tDep; uniform vec4 uTow; varying vec2 vP; varying float vZ;
      #include <logdepthbuf_pars_fragment>
      ${SUNLIGHT}
      vec2 lay(vec4 m){ return vec2(dot(m.xy, vP), dot(m.zw, vP)); }
      void main(){
        #include <logdepthbuf_fragment>
        float r = length(vP), cov = texture2D(tMap, vP / ${PM.toFixed(1)} + uMO)[${CH[kind]}];
        if (cov < 0.01 || r > uHaze.y) discard;
        float n1 = texture2D(tLay, lay(uM1) + uO.xy)[${CH[kind]}], n2 = texture2D(tLay, lay(uM2) + uO.zw)[${CH[kind]}];
        vec3 dir = normalize(vec3(vP.x, uDy, vP.y)), sun = sunAt(uY); sun = mix(sun, vec3(dot(sun, vec3(0.3, 0.59, 0.11))), 0.8 * smoothstep(0.1, 0.45, overHorizon(uY))); float mu = max(dot(dir, uL), 0.0), a, k; vec3 c;
        ${kind === 'cirrus' ? `a = min(1.0, max(n1, n2 * 0.8) * 1.5) * smoothstep(0.0, 0.75, cov + 0.35 * (n1 - 0.4));
        c = uAmb * 0.9 + uKey + sun * (0.72 + 0.6 * pow(mu, 12.0));`
    : `vec3 amb = mix(uAmb, vec3(dot(uAmb, vec3(0.3, 0.59, 0.11))), 0.6); float n = n1 * 0.72 + n2 * 0.28, th = 1.0 - cov; k = smoothstep(th, 1.0, n); a = smoothstep(th - 0.03, th + ${kind === 'alto' ? '0.17' : '0.3'}, n) * min(1.0, cov * 12.0);
        ${kind === 'alto' ? `float up = step(uDy, 0.0), body = 0.9 + 0.2 * (n2 - k); // up: the camera is above it
        c = mix(((amb * 1.3 + uKey) + sun * 0.22) * (1.12 - 0.45 * k) * body, (amb + uKey) + sun * 0.56 * body, up) * vec3(0.95, 1.0, 1.05);
        c += (1.0 - up) * sun * (1.0 - 0.6 * k) * (0.75 * smoothstep(0.9988, 0.99965, mu) + 0.3 * pow(mu, 180.0) + 0.1 * pow(mu, 14.0)); // the sun through it: a dim, blurred disc`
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
    this.relief = relief; this.airports = airports; this.seed = 1; this.show = { stratus: true, alto: true, cirrus: true };
    this.tex = layerTexture();
    this.data = new Uint8Array(PN * PN * 4); this.map = new THREE.DataTexture(this.data, PN, PN); this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.at = { x: 0, z: 0 }; this.key = null;
    this.tow = { tCol: { value: null }, tDep: { value: null }, uTow: { value: new THREE.Vector4() } }; // the towers' picture and depth (cumulonimbus.js), shared
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.list = Object.entries(LAYERS).map(([id, L]) => {
      const kind = id.startsWith('cirrus') ? 'cirrus' : id, s = sheet(kind, L.op, this.tex, this.map, this.tow), m = new THREE.Mesh(geo, s.mat);
      m.frustumCulled = false; s.u.uSize.value = L.reach; s.u.uHaze.value.set(L.reach * 0.35, L.reach); group.add(m);
      return { ...L, ...s, id, m, shift: id === 'cirrusLow' ? [0.37, 0.61, 0.13, 0.29] : [0, 0, 0, 0] };
    });
  }
  reset(seed = this.seed) { this.seed = seed; this.key = null; }
  // the cover of every layer round the camera (0 ... 1), from the weather pattern, the towers and the ground
  place(cp, cells) {
    const ci = Math.floor(cp.x / PC / 2) * 2, cj = Math.floor(cp.z / PC / 2) * 2, key = ci + ',' + cj;
    if (key === this.key) return;
    this.key = key;
    const D = this.data, h = PN / 2, rl = this.relief;
    for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) {
      const gi = ci + i - h, gj = cj + j - h, x = (gi + 0.5) * PC, z = (gj + 0.5) * PC, k = (j * PN + i) * 4, W = pattern(x, z, this.seed);
      let alto = 0.55 * smoothstep(0.42, 0.72, W), cir = 0.16 + 0.5 * smoothstep(0.3, 0.75, W) * vnoise(x / 70000, z / 70000, this.seed + 31), storm = 0;
      for (const q of cells) {
        const dx = x - q.x, dz = z - q.z; if (dx * dx + dz * dz > 1.6e10) continue;
        const a = Math.max(q.Ra, q.R * 1.6), u = dx * q.wx + dz * q.wz - q.anvAt, v = Math.abs(dz * q.wx - dx * q.wz);
        storm = Math.max(storm, 1 - smoothstep(q.R + 6000, q.R + 32000, Math.hypot(dx, dz)));
        if (q.Ra) cir = Math.max(cir, 0.95 * smoothstep(-a * 0.8, a * 0.5, u) * (1 - smoothstep(a * 1.4, a * 4.5, u)) * (1 - smoothstep(a * 0.4, a * (0.9 + 0.12 * Math.max(0, u / a)), v))); // the plume: from the anvil downwind, 3-4 times its length
      }
      alto = Math.min(0.58, alto + 0.16 * storm);
      let st = 0;
      if (Math.hypot(x - cp.x, z - cp.z) < 66000) {
        const g = rl.node(gi * 2, gj * 2), sea = [[-3, 0], [3, 0], [0, -3], [0, 3]].filter(([a, b]) => rl.node(gi * 2 + a, gj * 2 + b) <= 1).length;
        const wet = (g <= 1 ? 0.25 : 1 - smoothstep(60, 260, g)) * (sea > 0 && sea < 4 ? 1.5 : 1) * (0.35 + 0.9 * smoothstep(0.35, 0.7, W)) + 0.5 * storm;
        st = Math.min(0.65, 0.75 * wet * smoothstep(0.52, 0.76, vnoise(x / 26000, z / 26000, this.seed + 17))) * (1 - smoothstep(200, 380, g));
        for (const a of this.airports) if (Math.abs(a.x - x) < 24000 && Math.abs(a.z - z) < 24000) st *= smoothstep(18000, 23000, Math.hypot(a.x - x, a.z - z)); // none within 15 km of an airport (3 km: half a texel)
        alto *= 1 - smoothstep(LAYERS.alto.y - 2100, LAYERS.alto.y - 1300, g); // open where high ground or its hat comes up through it
      }
      D[k] = 255 * alto; D[k + 1] = 255 * Math.min(1, cir); D[k + 2] = 255 * st; D[k + 3] = 255 * W;
    }
    this.at.x = ci * PC; this.at.z = cj * PC; this.map.needsUpdate = true;
  }
  // cover of channel ch at a place, 0 ... 1
  cover(x, z, ch) {
    const u = (x - this.at.x) / PC + PN / 2 - 0.5, v = (z - this.at.z) / PC + PN / 2 - 0.5, i = Math.floor(u), j = Math.floor(v), D = this.data;
    if (i < 0 || j < 0 || i > PN - 2 || j > PN - 2) return 0;
    const a = u - i, b = v - j, g = (p, q) => D[(q * PN + p) * 4 + ch];
    return ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b) / 255;
  }
  // how thick a layer is drawn at a place, 0 ... 1: the same sums as the shader
  alpha(kind, x, z) {
    const ch = CH[kind], c = this.cover(x, z, ch); if (c < 0.01) return 0;
    const n = LAY[kind].map((l) => { const m = matrix(l), i = Math.floor(fract(m[0] * x + m[1] * z) * TN), j = Math.floor(fract(m[2] * x + m[3] * z) * TN); return this.tex.image.data[(j * TN + i) * 4 + ch] / 255; });
    if (kind === 'cirrus') return Math.min(1, Math.max(n[0], n[1] * 0.8) * 1.5) * smoothstep(0, 0.75, c + 0.35 * (n[0] - 0.4));
    return smoothstep(1 - c - 0.03, 1 - c + (kind === 'alto' ? 0.17 : 0.3), n[0] * 0.72 + n[1] * 0.28) * Math.min(1, c * 12);
  }
  // 0 ... 1: how much of the sun's disk cloud hides from p, following the line to the sun through the layers
  sunVeil(p, dir) {
    if (dir.y < 0.03) return 0;
    let t = 1;
    for (const L of this.list) { const y = L.wy ?? L.y, s = (y - p.y) / dir.y; if (s > 0 && s < L.reach && L.m.visible) t *= 1 - L.op * (L.kind === 'cirrus' ? 0.4 : 1) * this.alpha(L.kind, p.x + dir.x * s, p.z + dir.z * s); }
    return 1 - t;
  }
  // how dull the light is below the layers here (from the cover, so it changes slowly)
  dull(p) {
    const f = (y, w) => 1 - smoothstep(y - w, y + w, p.y);
    return Math.max(0.08 * f(LAYERS.cirrus.y, 300), 0.45 * Math.min(1, this.cover(p.x, p.z, 0) * 1.5) * f(LAYERS.alto.y, 250));
  }
  update(cp, lift, fogColor, light, keyCol) {
    for (const L of this.list) {
      const u = L.u, y = L.wy = L.kind === 'stratus' ? L.y + lift + (cp.y > L.y + lift ? 180 : 0) : L.y, below = cp.y < y; // seen from above, stratus shows its top
      L.m.visible = this.show[L.kind]; L.m.position.set(cp.x, y, cp.z);
      // far to near. Below: cirrus, altostratus, stratus; above: the other way round (stratus lies under the cumulus, the rest over it)
      L.m.renderOrder = below ? { cirrus: 1.2, cirrusLow: 1.3, alto: 1.6, stratus: 2.2 }[L.id] : { stratus: 1.9, alto: 4, cirrusLow: 4.3, cirrus: 4.4 }[L.id];
      const o = L.M.map((m, i) => [fract(m[0] * cp.x + m[1] * cp.z + L.shift[i * 2]), fract(m[2] * cp.x + m[3] * cp.z + L.shift[i * 2 + 1])]);
      u.uO.value.set(o[0][0], o[0][1], o[1][0], o[1][1]); u.uMO.value.set((cp.x - this.at.x) / PM + 0.5, (cp.z - this.at.z) / PM + 0.5);
      u.uDy.value = y - cp.y; u.uY.value = y; u.fogColor.value.copy(fogColor);
      u.uAmb.value.copy(light.ambTop); u.uKey.value.copy(light.moon).multiplyScalar(0.4); u.uSun.value.copy(light.sun); u.uSunE.value = light.elev * Math.PI / 180; u.uL.value.copy(light.sunDir);
      if (keyCol) u.uKey.value.add(keyCol);
    }
  }
  // the towers' picture for the soft meeting line. size: of the world pass; march: CbMarch
  towers(march, w, h, far) {
    const on = march.quad.visible; this.tow.uTow.value.set(1 / w, 1 / h, Math.log2(far + 1), on ? 1 : 0);
    if (on) { this.tow.tCol.value = march.rt.textures[0]; this.tow.tDep.value = march.rt.textures[1]; }
  }
}
