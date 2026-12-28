import * as THREE from 'three';
import { mulberry32, smoothstep } from './util.js';
import { cloudStencil } from './weather.js';
import { CB, SUNLIGHT } from './cumulonimbus.js';

// soft cloud puffs, alpha blended and sorted far to near (no stipple): the low cumulus of Cloudy (weather.js) and the
// steam over the volcanoes (steam.js). They write no depth, so whatever lies behind them is drawn first (renderOrder).

// 2x2 variants of 128 px, each a heap of round lobes with a flatter base. RG: the surface normal (view plane), B: 1 on the bulges
// ... 0 in the creases, A: how thick the cloud is, falling off gently to the rim
let _atlas = null;
function atlas() {
  if (_atlas) return _atlas;
  const S = 128,
    N = S * 2,
    out = new Uint8Array(N * N * 4),
    rnd = mulberry32(4127),
    H = new Float32Array(S * S),
    T = new Float32Array(S * S);
  for (let v = 0; v < 4; v++) {
    const L = [];
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2,
        d = Math.sqrt(rnd()),
        x = Math.cos(a) * d * 0.62,
        r = (0.2 + rnd() * 0.2) * (1.15 - 0.5 * Math.abs(x));
      L.push([x, Math.max(-0.5 + r * 0.7, Math.sin(a) * d * 0.5 * (1 - 0.5 * Math.abs(x))), r]);
    }
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const px = (x + 0.5) / S * 2 - 1, py = (y + 0.5) / S * 2 - 1;
        let h = 0, t = 0;
        for (const [lx, ly, r] of L) {
          const q = 1 - ((px - lx) ** 2 + (py - ly) ** 2) / (r * r);
          if (q <= 0) continue;
          h = Math.max(h, r * Math.sqrt(q) + 0.12 * (1 - lx * lx));
          t += q * q;
        }
        H[y * S + x] = h;
        T[y * S + x] = t;
      }
    for (let pass = 0; pass < 3; pass++) {
      const A = H.slice();
      for (let y = 1; y < S - 1; y++)
        for (let x = 1; x < S - 1; x++) {
          const k = y * S + x;
          H[k] = (A[k] * 4 + A[k - 1] + A[k + 1] + A[k - S] + A[k + S]) / 8;
        }
    } // round off the creases
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x,
          at = (a, b) => H[Math.min(S - 1, Math.max(0, b)) * S + Math.min(S - 1, Math.max(0, a))];
        const nx = (at(x - 2, y) - at(x + 2, y)) * S / 8,
          ny = (at(x, y - 2) - at(x, y + 2)) * S / 8,
          m = Math.hypot(nx, ny, 1);
        const around = (at(x - 9, y) + at(x + 9, y) + at(x, y - 9) + at(x, y + 9)) / 4,
          o = ((v >> 1) * S + y) * N * 4 + ((v & 1) * S + x) * 4;
        const px = (x + 0.5) / S * 2 - 1,
          py = (y + 0.5) / S * 2 - 1,
          rim = 1 - smoothstep(0.72, 0.98, Math.max(Math.abs(px), Math.abs(py)));
        out[o] = 127.5 + 127.5 * nx / m;
        out[o + 1] = 127.5 + 127.5 * ny / m;
        out[o + 2] = 255 * Math.min(1, Math.max(0, 0.6 + (H[k] - around) * 5));
        out[o + 3] = 255 * (1 - Math.exp(-1.5 * T[k])) * rim;
      }
  }
  const t = new THREE.DataTexture(out, N, N);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (_atlas = t);
}

// the light of the cumulonimbus (cumulonimbus.js) for small cumulus. The towers walk toward the sun through their shape; here a cloud
// counts as an ellipsoid (RATIO: height / width), so the way the sunlight has come through it is one formula. The same laws from there on:
// Beer-Lambert with two octaves of multiple scattering, darker creases (powder), a silver lining toward the sun, sunlight that reddens and
// goes out at the cloud's own horizon, and light from the sky above and, new, sunlight thrown back by the ground below.
// BODY: thickness per metre (a tower: 0.1, so a small cloud keeps a soft grey base), silver lining, brightness: single clouds; the low layer of
// Cloudy, whose puffs overlap, so a strong lining would draw a ring round every one
export const RATIO = 0.52, BODY = { single: [0.016, 1, 1.08], layer: [0.0085, 0.1, 1.25] };
const LIT_VERT = `attribute vec4 aCloud; varying vec3 vO; varying vec3 vS; varying vec3 vQ; varying vec3 vRd; varying vec3 vKey; varying float vR; uniform vec3 uSun; uniform vec3 uMoon; uniform float uSunE; ${SUNLIGHT}`;
const LIT_FRAG = `varying vec3 vO; varying vec3 vS; varying vec3 vQ; varying vec3 vRd; varying vec3 vKey; varying float vR; uniform vec3 uLight; uniform vec3 uAmbT; uniform vec3 uAmbB; uniform float uDim; uniform vec3 uBody; uniform vec3 uFloor;
  float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
  vec3 cumulus(vec4 t, vec2 n){
    float nz = sqrt(max(0.0, 1.0 - dot(n, n)));
    vec3 N = (vec4(n, nz, 0.0) * viewMatrix).xyz, e = vec3(vR, vR * ${RATIO}, vR); // e: half axes of the cloud
    vec3 q = (vO + vQ + N * vS.y * 0.35) / e; q /= max(1.0, length(q) / 0.98); vec3 l = uLight / e; // the lit point, kept inside; way out toward the sun (m)
    float a = dot(l, l), b = dot(q, l), way = (sqrt(max(b * b - a * (dot(q, q) - 1.0), 0.0)) - b) / a, tau = uBody.x * way;
    float mu = dot(normalize(vRd), uLight), ph = min(mix(hg(mu, -0.15), hg(mu, 0.45), 0.35), 1.5), side = dot(N, uLight) * 0.5 + 0.5;
    float lit = exp(-tau) + ${CB.scatter.a} * exp(-${CB.scatter.b} * tau) + ${(CB.scatter.a ** 2).toFixed(4)} * exp(-${(CB.scatter.b ** 2).toFixed(5)} * tau);
    lit *= (0.45 + 0.75 * side) * mix(1.0, smoothstep(0.1, 0.75, t.b), ${(CB.powder * 0.7).toFixed(2)});
    float rim = uBody.y * ${CB.silver.toFixed(1)} * (1.0 - smoothstep(0.15, 0.8, t.a)) * pow(max(mu, 0.0), 5.0) * 1.6 * exp(-0.02 * tau);
    float h = clamp(q.y * 0.5 + 0.5, 0.0, 1.0); // 0 base ... 1 top of the cloud
    vec3 amb = mix(mix(uAmbB, uAmbT, 0.35), uAmbT, 0.15 + 0.85 * h) * (0.75 + 0.5 * smoothstep(0.2, 0.8, t.b)) * 1.15, back = vKey * max(uLight.y, 0.0) * vec3(0.10, 0.11, 0.08) * (1.0 - h) * (0.6 - 0.4 * N.y);
    return min(max((vKey * (lit * ph * 0.72 + rim) + amb + back) * uDim * uBody.z, uFloor * (0.7 + 0.45 * h) * (0.8 + 0.3 * t.b)), vec3(1.0));
  }`;

// Per instance: aPuff = (x, y, z, half-height), aMisc = (width / height, variant, shade 0 base ... 1 top, opacity); lit puffs also aCloud = (the puff's
// middle from the middle of its cloud, m; half width of the cloud)
export class SoftPuffs {
  constructor(cap, lit = false) {
    this.lit = lit;
    this.n = lit ? 12 : 8;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(n, a);
      return a;
    };
    this.puff = attr('aPuff');
    this.misc = attr('aMisc');
    if (lit) this.cloud = attr('aCloud');
    g.instanceCount = 0;
    this.cap = cap;
    this.geo = g;
    this.list = [];
    this.at = new THREE.Vector3(Infinity, 0, 0);
    this.mat = cloudStencil(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        map: { value: atlas() }, uLit: { value: new THREE.Color(1, 1, 1) }, uDark: { value: new THREE.Color(0.7, 0.7, 0.72) }, uLight: { value: new THREE.Vector3(0, 1, 0) }, uSunK: { value: 1 }, fogColor: { value: new THREE.Color() }, uFog: { value: new THREE.Vector2(4000, 20000) }, uFade: { value: new THREE.Vector2(20000, 24000) },
        uSun: { value: new THREE.Color() }, uMoon: { value: new THREE.Color() }, uAmbT: { value: new THREE.Color() }, uAmbB: { value: new THREE.Color() }, uSunE: { value: 0 }, uDim: { value: 1 }, uBody: { value: new THREE.Vector3(...BODY.single) }, uFloor: { value: new THREE.Color(0, 0, 0) }
      },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 aPuff; attribute vec4 aMisc; uniform vec3 uLight; uniform vec2 uFog; uniform vec2 uFade;
        varying vec2 vUv; varying vec3 vL; varying vec4 vK; // vK: haze, opacity, shade, height in the puff
        ${lit ? LIT_VERT : ''}
        void main(){
          vec4 mv = modelViewMatrix * vec4(aPuff.xyz, 1.0); float d = length(mv.xyz);
          mv.xy += position.xy * vec2(aPuff.w * aMisc.x, aPuff.w); gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
          vec2 p = position.xy * 0.496 + 0.5; vUv = (p + vec2(mod(aMisc.y, 2.0), floor(aMisc.y / 2.0))) * 0.5;
          // it dissolves toward the end of its range, and before the camera flies through its plane
          vK = vec4(smoothstep(uFog.x, uFog.y, d), aMisc.w * (1.0 - smoothstep(uFade.x, uFade.y, d)) * smoothstep(0.05 * aPuff.w, 1.3 * aPuff.w, -mv.z), aMisc.z, p.y);
          vL = normalize(mat3(viewMatrix) * uLight);
          ${lit ? `vS = vec3(aPuff.w * aMisc.x, aPuff.w, 0.0); vO = aCloud.xyz; vR = aCloud.w; vKey = sunAt(aPuff.y) + uMoon;
          vQ = (vec4(position.xy * vS.xy * 0.8, 0.0, 0.0) * viewMatrix).xyz; vRd = (vec4(mv.xyz, 0.0) * viewMatrix).xyz;` : ''}
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uLit; uniform vec3 uDark; uniform vec3 fogColor; uniform float uSunK;
        #include <logdepthbuf_pars_fragment>
        varying vec2 vUv; varying vec3 vL; varying vec4 vK;
        ${lit ? LIT_FRAG : ''}
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(map, vUv); float a = t.a * vK.y; if (a < 0.004) discard;
          vec2 n = t.rg * 2.0 - 1.0; float lam = dot(vec3(n, sqrt(max(0.0, 1.0 - dot(n, n)))), vL) * 0.5 + 0.5;
          float k = clamp(vK.z * 0.35 + vK.w * 0.4 + (lam - 0.5) * 0.7 * uSunK + (t.b - 0.6) * 0.5 + 0.2, 0.0, 1.0);
          vec3 c = ${lit ? 'cumulus(t, n)' : 'mix(uDark, uLit, k)'};
          gl_FragColor = vec4(mix(c, fogColor, vK.x), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1.8;
  }
  // list: 8 numbers a puff (x, y, z, half-height, width / height, variant, shade, opacity), lit puffs 12 (+ aCloud)
  set(list) {
    this.list = list;
    this.at.x = Infinity;
  }
  // far to near again once the camera has moved a little (step, m)
  sort(cp, step = 60) {
    if (this.at.distanceToSquared(cp) < step * step) return;
    this.at.copy(cp);
    const L = this.list,
      W = this.n,
      n = Math.min(this.cap, L.length / W),
      ox = Math.round(cp.x),
      oz = Math.round(cp.z),
      P = this.puff.array,
      M = this.misc.array,
      D = new Float64Array(n),
      I = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < n; i++)
      D[i] = (L[i * W] - cp.x) ** 2 + (L[i * W + 1] - cp.y) ** 2 + (L[i * W + 2] - cp.z) ** 2;
    I.sort((a, b) => D[b] - D[a]);
    for (let j = 0; j < n; j++) {
      const o = I[j] * W, q = j * 4;
      P[q] = L[o] - ox;
      P[q + 1] = L[o + 1];
      P[q + 2] = L[o + 2] - oz;
      P[q + 3] = L[o + 3];
      M[q] = L[o + 4];
      M[q + 1] = L[o + 5];
      M[q + 2] = L[o + 6];
      M[q + 3] = L[o + 7];
      if (this.lit) for (let k = 0; k < 4; k++) this.cloud.array[q + k] = L[o + 8 + k];
    }
    this.mesh.position.set(ox, 0, oz);
    this.mesh.updateMatrixWorld();
    if (this.lit) this.cloud.needsUpdate = true;
    this.puff.needsUpdate = this.misc.needsUpdate = true;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
  }
  light(fog, dir, sunK) {
    const u = this.mat.uniforms;
    u.fogColor.value.copy(fog.color);
    u.uFog.value.set(fog.near, fog.far);
    u.uLight.value.copy(dir);
    u.uSunK.value = sunK;
  }
  // a: the towers' light (world.js cbLight); night: the colour of clouds by night, the least they show (the towers' light alone leaves them black)
  sunlight(a, night, dim = 1) {
    const f = 1 - smoothstep(-9, -3, a.elev);
    this.mat.uniforms.uFloor.value.copy(night).multiplyScalar(0.8 * f);
    const u = this.mat.uniforms;
    u.uLight.value.copy(a.dir);
    u.uSun.value.copy(a.sun);
    u.uMoon.value.copy(a.moon);
    u.uAmbT.value.copy(a.ambTop);
    u.uAmbB.value.copy(a.ambBase);
    u.uSunE.value = a.elev * Math.PI / 180;
    u.uDim.value = dim;
  }
}
