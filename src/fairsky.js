import * as THREE from 'three';
import { vnoise, smoothstep } from './util.js';
import { WIND, SUNLIGHT } from './cumulonimbus.js';
import { cloudStencil } from './weather.js';
import { TAILS, tailsAt } from './mares-tails.js';
import { WANG_GLSL, wangTexture } from './wangtiles.js';

// the high, thin ice clouds of Fair weather (v2.0). None of them hides the sun or throws a shadow:
//   cirrus        39,500 ft: a few groups of curved, feathery mare's tails (mares-tails.js), clear sky between them
//   cirrostratus  the same sheet: a smooth, see-through whitish veil; where it lies near the sun it shows the halo of 22 degrees
//   cirrocumulus  27,500 ft: patches of very small, rippled cloudlets (a mackerel sky), white, without shading
// Two planes that follow the camera, one set of Wang tiles (wangtiles.js), so no pattern repeats; what is on them belongs to the world. How much of each kind there is changes slowly along the
// way (amounts()), and together with the small cumulus (world.js Clouds) they cover 10-40 % of the sky. Check: tools/test-fair-sky.mjs.
const FT = 0.3048;
export const FAIR = {
  high: { y: 39500 * FT, reach: 150000 },
  ripple: { y: 27500 * FT, reach: 90000 },
  cover: [0.1, 0.27], // of the three kinds together
  halo: 21.8 * Math.PI / 180
};

// share of the sky for cirrus, cirrocumulus and cirrostratus at a place
export function amounts(x, z, seed) {
  const n = (size, k) => vnoise(x / size, z / size, seed + k);
  const ci = 0.35 + n(260000, 501), cc = Math.max(0, n(210000, 502) - 0.3) * 1.3, cs = Math.max(0, n(300000, 503) - 0.35) * 1.5;
  const all = FAIR.cover[0] + (FAIR.cover[1] - FAIR.cover[0]) * n(330000, 504), k = all / (ci + cc + cs);
  return [ci * k, cc * k, cs * k];
}

// p: metres along the wind, across it; amt: from amounts(); T() reads the tiles
const WISPS = `
  float veil(vec2 p, float amt) {
    float n = T(p / vec2(260000.0, 190000.0) + 0.61).b * 0.8 + T(p / vec2(90000.0, 47000.0)).b * 0.2, th = 0.86 - amt * 1.5;
    return amt < 0.004 ? 0.0 : smoothstep(th - 0.14, th + 0.2, n) * (0.88 + 0.12 * T(p / vec2(60000.0, 21000.0)).r);
  }
  float ripples(vec2 p, float amt) {
    vec2 q = p.yx + vec2(900.0 * sin(p.x / 9000.0) + 700.0 * sin(p.y / 7300.0 + 1.0), 1100.0 * sin(p.x / 13000.0 + 2.0) + 420.0 * sin(p.x / 3700.0)) + (vec2(T(p / 14000.0).b, T(p / 12000.0 + 0.3).b) - 0.5) * 620.0;
    float n = T(p / vec2(83000.0, 71000.0) + 0.23).b * 0.62 + T(p / vec2(19000.0, 23000.0)).b * 0.38, th = 0.86 - amt * 1.5, m = amt < 0.004 ? 0.0 : smoothstep(th - 0.05, th + 0.24, n);
    float row = 0.5 + 0.5 * sin(q.y / 900.0 * 6.2832), dot = T(q / vec2(10500.0, 7600.0)).g; // rows across the wind, broken into cloudlets
    return m * mix(0.14, 1.0, smoothstep(0.25, 1.0, dot * 0.75 + 0.4 * row));
  }`;
// the cirrus takes its share of the sky as the amount of tails that covers about as much
const TAIL_SHARE = [0.24, 0.7];
export const cirrusAt = (x, y, amt) => tailsAt(x, y, TAIL_SHARE[0] + TAIL_SHARE[1] * amt);

function sheet(kind) {
  const u = {
    tWang: { value: wangTexture() }, uAt: { value: new THREE.Vector2() }, uAmt: { value: new THREE.Vector3() }, uSize: { value: FAIR[kind].reach }, uDy: { value: 0 }, uY: { value: FAIR[kind].y },
    uAmb: { value: new THREE.Color() }, uKey: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uSunE: { value: 0 }, uL: { value: new THREE.Vector3() }, fogColor: { value: new THREE.Color() }
  };
  const mat = cloudStencil(new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uSize; varying vec2 vP;
      void main(){ vP = position.xz * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, 0.0, vP.y, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform vec2 uAt; uniform vec3 uAmt; uniform float uSize; uniform float uDy; uniform float uY; uniform vec3 uAmb; uniform vec3 uKey; uniform vec3 uSun; uniform float uSunE; uniform vec3 uL; uniform vec3 fogColor; varying vec2 vP;
      #include <logdepthbuf_pars_fragment>
      ${SUNLIGHT}
      ${WANG_GLSL}
      ${TAILS}
      ${WISPS}
      void main(){
        #include <logdepthbuf_fragment>
        float r = length(vP); if (r > uSize) discard;
        vec2 w = vP + uAt, p = vec2(w.x * ${Math.cos(WIND).toFixed(6)} + w.y * ${Math.sin(WIND).toFixed(6)}, w.y * ${Math.cos(WIND).toFixed(6)} - w.x * ${Math.sin(WIND).toFixed(6)});
        vec3 dir = normalize(vec3(vP.x, uDy, vP.y)), sun = sunAt(uY); float mu = clamp(dot(dir, uL), -1.0, 1.0), a, ring = 0.0; vec3 c = uAmb * 1.1 + uKey + sun * (0.78 + 0.3 * pow(max(mu, 0.0), 40.0));
        ${kind === 'high' ? `float cs = veil(p, uAmt.z); a = tails(p, ${TAIL_SHARE[0].toFixed(3)} + ${TAIL_SHARE[1].toFixed(3)} * uAmt.x) * 0.92; a = 1.0 - (1.0 - a) * (1.0 - cs * 0.2);
        vec3 e = (acos(mu) - vec3(${(FAIR.halo - 0.008).toFixed(4)}, ${FAIR.halo.toFixed(4)}, ${(FAIR.halo + 0.008).toFixed(4)})) / vec3(0.016, 0.018, 0.026); // the halo: a sharp, faintly red inner edge, a soft outer one
        vec3 g = exp(-e * e) * step(0.0, uDy) * cs * smoothstep(0.05, 0.2, uL.y); ring = max(g.r, max(g.g, g.b)); a += ring * 0.26 * (1.0 - a); c = mix(c, sun * (0.82 + 0.3 * g), ring * 0.7);
        a *= 1.0 - 0.75 * smoothstep(0.99, 0.9995, mu) * step(0.0, uDy); // never in front of the sun's disc`
        : 'a = ripples(p, uAmt.y) * 0.72;'}
        float h = smoothstep(0.35, 1.0, r / uSize);
        a *= (1.0 - h) * smoothstep(0.012, 0.07, abs(dir.y)) * smoothstep(60.0, 350.0, abs(uDy)) * mix(0.5, 1.0, step(0.0, uDy)); // fainter from above, so the cumulus below stand out of it; seen edge-on a sheet is only a line
        if (a < 0.006) discard;
        gl_FragColor = vec4(mix(min(c, vec3(1.0)), fogColor, h * 0.6), a);
        #include <colorspace_fragment>
      }`
  }));
  return { mat, u, ...FAIR[kind], kind };
}

export class FairSky {
  constructor(scene) {
    this.group = new THREE.Group();
    this.seed = 1;
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.list = ['high', 'ripple'].map((kind) => {
      const s = sheet(kind), m = new THREE.Mesh(geo, s.mat);
      m.frustumCulled = false;
      this.group.add(m);
      return { ...s, m };
    });
    scene.add(this.group);
  }
  get reach() { return FAIR.high.reach; }
  // light: world.js cbLight
  update(cp, fogColor, light) {
    const amt = amounts(cp.x, cp.z, this.seed), ox = (this.seed % 977) * 3100, oz = (this.seed % 613) * 4700; // every flight lies elsewhere on the pattern
    for (const L of this.list) {
      const u = L.u, below = cp.y < L.y;
      L.m.position.set(cp.x, L.y, cp.z);
      L.m.renderOrder = L.kind === 'high' ? (below ? -0.6 : 0.6) : below ? -0.5 : 0.5; // far to near, round the small cumulus (0)
      u.uAt.value.set(cp.x + ox, cp.z + oz);
      u.uAmt.value.fromArray(amt);
      u.uDy.value = L.y - cp.y;
      u.uAmb.value.copy(light.ambTop);
      u.uKey.value.copy(light.moon).multiplyScalar(0.4);
      u.uSun.value.copy(light.sun);
      u.uSunE.value = light.elev * Math.PI / 180;
      u.uL.value.copy(light.sunDir);
      u.fogColor.value.copy(fogColor);
    }
  }
}
