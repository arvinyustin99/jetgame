import * as THREE from 'three';
import { mulberry32, hash2, vnoise, smoothstep } from './util.js';
import { CB, CB_TILE, CB_COMMON, CB_MAX, CbMarch, SUNLIGHT, BAYER, cbTile, cbShape } from './cumulonimbus.js';
import { SkyLayers } from './skylayers.js';
import { SoftPuffs, BODY } from './softpuffs.js';
import { CU, CuFields } from './cufields.js';
import { CloudRegions } from './cloud-regions.js';
import { CloudShadow } from './cloudshadow.js';
import { capOpen } from './steam.js';
import { COLLAR, Lenses, bandungDay, basinAt, inBasin } from './nightclouds.js';

// weather: "fair" (high, thin cloud and small flat cumulus: fairsky.js, world.js) and "cloudy" (dark, 75-100 % cover, v2.0). Cloudy is, from
// the ground up:
//   - scattered low cumulus over flat ground, 2,600-5,500 ft (half as frequent as in v1.16; soft, blended puffs, softpuffs.js);
//   - the dark ceiling over about 88 % of the map, base 3,000 ft: stratocumulus, congestus, radiatus, nimbostratus (cufields.js);
//   - a thick "hat" over high ground, its base (pouches, v1.21) 500-800 m above the local ground (Relief.hat);
//   - isolated cumulonimbus, base 10,500-12,500 ft, tops 46,000-52,000 ft, no rain (cumulonimbus.js: ray-marched; with
//     ?cb=puffs as billboards);
//   - small banks of stratus near the ground, patches of altostratus at 15,500 ft and cirrus at 34,000 and 39,500 ft (skylayers.js).
//
// Cost model (CHANGELOG v1.17 / tools/perf/sky-ab.mjs): every puff of the hats is one instance of ONE
// instanced quad, so one draw call whatever the count. The puffs are billboarded in the vertex shader and drawn opaque
// with an ordered-dither cut-out (no alpha blending): no sorting needed, depth is written, so puffs hide what is behind
// them. The stipple at the edges matches the game's low-resolution, hard-edged look. The flat layers are one sheet each.

const FT = 0.3048;
export const WX = {
  // grey: how far the sky / haze colours go toward grey; sun, hemi: light multipliers; fog: haze distance
  // multiplier; fogGrey: haze colour toward grey; disk: sun disk. [above every layer, below the cumulus layer]; in
  // between, see CloudyLayer.dullAt
  fair: null,
  cloudy: {
    grey: [0.12, 0.42],
    sun: [0.95, 0.55],
    hemi: [1, 0.86],
    fog: [0.9, 0.78],
    fogGrey: [0.2, 0.38],
    disk: [1, 0.35],
    glow: [1, 0.6],
    cloudGrey: 0.2
  },
};
// the low cumulus layer of Cloudy, lighter than the rest: opacity of its puffs and sheets
// (× CLOUD_ALPHA), and the share of cells left open over flat ground / how much of that mountains take back; LOW_WHITE: brightness of its tops × the other clouds'
// LOW_GAP 0.5 -> 0.657 halves the share of cells with cumulus (49.9 % -> 25 %; the noise is not uniform, so the
// number is measured, not halved); over high ground the hat takes its place, so mountains no longer add cumulus
// LOW_CORE: opacity in the thick middle of a cumulus puff; its rim fades out, so on average it is about as see-through as before
const LOW_CORE = 0.62, LOW_ALPHA = 0.72, LOW_GAP = 0.657, LOW_WHITE = 1.15, HAT_ALPHA = 0.97;
const LOW_DULL = 0.7; // how much of the below-the-layer dullness the thinner cumulus still gives
// every cloud 25 % more transparent (dither coverage / opacity × 0.75)
export const CLOUD_ALPHA = 0.75;
const HIGH_SCALE = 0.34; // share of the canvas for the clouds' picture above 1,500 ft
// Clouds are not drawn where a waypoint box's stencil proxy marked the stencil (main.js buildBoxMeshes), so the boxes
// show through cloud; they still hide what is behind them otherwise (depth is written as before).
export function cloudStencil(mat) {
  return Object.assign(mat, {
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp
  });
}
export function boxProxyMaterial() {
  return new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp
  });
}
export const CLOUDY_BASE = 2600 * FT, CLOUDY_TOP = 5500 * FT;

// --------------------------------------------------------------------- puff atlas (2×2 variants, 64 px each)
let _atlas = null;
function puffAtlas() {
  if (_atlas) return _atlas;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const rnd = mulberry32(9071);
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * 64, oy = Math.floor(v / 2) * 64;
    x.save();
    x.beginPath();
    x.rect(ox, oy, 64, 64);
    x.clip();
    for (let i = 0; i < 11; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * 15;
      const px = ox + 32 + Math.cos(a) * d * 1.2, py = oy + 34 + Math.sin(a) * d * 0.8, r = 12 + rnd() * 13;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(255,255,255,0.75)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(ox, oy, 64, 64);
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; // chunky up close; mipmapped far away (no sparkle in distant cells)
  _atlas = t;
  return t;
}

// One instanced billboard material. Per instance: aPuff = (x, y, z, half-height), aMisc = (aspect, variant +
// dither seed, shade 0 = cloud base … 1 = top, kind: 0 low cumulus, 1 cumulonimbus, 2 hat, 3 the hat's small puffs near the camera). Haze
// (uFog) and range (uFade): xy for layer cloud, zw for cumulonimbus, which stands out over the horizon. The low cumulus
// has its own, whiter colours (uLowLit, uLowDark).
function puffMaterial() {
  return cloudStencil(new THREE.ShaderMaterial({
    uniforms: {
      map: { value: puffAtlas() }, uLit: { value: new THREE.Color(1, 1, 1) }, uDark: { value: new THREE.Color(0.4, 0.42, 0.46) },
      uLowLit: { value: new THREE.Color(1, 1, 1) }, uLowDark: { value: new THREE.Color(0.7, 0.7, 0.72) },
      uLight: { value: new THREE.Vector3(0, 1, 0) }, uSunK: { value: 1 }, fogColor: { value: new THREE.Color() },
      uFog: { value: new THREE.Vector4(4000, 20000, 15000, 176000) }, uFade: { value: new THREE.Vector4(20000, 24000, 144000, 160000) }, uNear: { value: new THREE.Vector2(0.6, 0.3) },
      uOpacity: { value: CLOUD_ALPHA }, uHat: { value: new THREE.Vector2(44000, 52000) },
      uSun: { value: new THREE.Color() }, uMoon: { value: new THREE.Color() }, uAmbT: { value: new THREE.Color() }, uAmbB: { value: new THREE.Color() }, uSunE: { value: 0 },
    },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aPuff; attribute vec4 aMisc;
      uniform vec3 uLight; uniform vec4 uFog; uniform vec4 uFade; uniform vec2 uNear; uniform vec2 uHat;
      uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uAmbT; uniform vec3 uAmbB; uniform float uSunE; varying vec3 vKey; varying vec3 vAmb; varying float vHat;
      ${SUNLIGHT}
      varying vec2 vUv; varying float vFog; varying float vFade; varying float vShade; varying vec3 vL; varying float vVar; varying float vKind; varying float vLow; varying vec2 vSize;
      void main(){
        float s = aPuff.w; vSize = vec2(s * aMisc.x, s);
        vec4 mv = modelViewMatrix * vec4(aPuff.xyz, 1.0); // positions relative to the mesh (float32 far from the map's origin)
        mv.xy += position.xy * vec2(s * aMisc.x, s);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
        vUv = position.xy * 0.5 + 0.5;
        float d = length(mv.xyz);
        vHat = step(1.5, aMisc.w); vKind = step(0.5, aMisc.w) * (1.0 - vHat); vLow = aMisc.w < -0.5 ? 0.0 : 1.0 - vKind;
        vec2 fog = mix(uFog.xy, uFog.zw, vKind), fade = mix(uFade.xy, uFade.zw, vKind); if (aMisc.w > 1.5 && aMisc.w < 2.5) fade = uHat;
        vFog = smoothstep(fog.x, fog.y, d);
        // dissolve toward the end of the instance range (no pop), and thin a puff the camera is inside
        vFade = (1.0 - smoothstep(fade.x, fade.y, d)) * mix(1.0, smoothstep(0.05 * s, 0.45 * s, d), mix(uNear.x, uNear.y, vKind));
        vShade = aMisc.z;
        vKey = sunAt(aPuff.y) + uMoon; vAmb = mix(uAmbB, uAmbT, 0.12 + 0.88 * vShade); // cumulonimbus: each puff keeps the sun until its own horizon dip
        vL = normalize(mat3(viewMatrix) * uLight);
        vVar = aMisc.y;
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uLit; uniform vec3 uDark; uniform vec3 uLowLit; uniform vec3 uLowDark; uniform vec3 fogColor; uniform float uSunK; uniform float uOpacity;
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv; varying float vFog; varying float vFade; varying float vShade; varying vec3 vL; varying float vVar; varying float vKind; varying float vLow; varying vec3 vKey; varying vec3 vAmb; varying float vHat; varying vec2 vSize;
      float bayer(vec2 p){ // 4×4 ordered dither, 0..1
        p = mod(floor(p), 4.0);
        float x = p.x, y = p.y;
        float b = mod(x, 2.0) * 2.0 + mod(y, 2.0) * 3.0 - mod(x, 2.0) * mod(y, 2.0) * 4.0; // 0,2,3,1 pattern
        float b2 = mod(floor(x / 2.0), 2.0) * 2.0 + mod(floor(y / 2.0), 2.0) * 3.0 - mod(floor(x / 2.0), 2.0) * mod(floor(y / 2.0), 2.0) * 4.0;
        return (b * 4.0 + b2 + 0.5) / 16.0;
      }
      void main(){
        #include <logdepthbuf_fragment>
        float v = floor(vVar);
        vec2 uv = (vUv + vec2(mod(v, 2.0), floor(v / 2.0))) * 0.5;
        float a = smoothstep(0.2, 0.55, texture2D(map, uv).a) * vFade * mix(mix(uOpacity * mix(1.0, ${LOW_ALPHA.toFixed(2)}, vLow), ${HAT_ALPHA.toFixed(2)}, vHat), 1.0, vKind); // hard edge: the stipple is a narrow rim
        float seed = fract(vVar) * 16.0;
        float cut = bayer(gl_FragCoord.xy + floor(vec2(seed, seed * 2.7)));
        if (vHat > 0.5 && vFade > 0.98) cut = 0.5; // the hat has a clean rim; it only dissolves in dots at the end of its range
        if (a < cut) discard;
        vec2 p = vUv * 2.0 - 1.0;
        if (vHat > 0.5 && vShade < 0.2 && p.y < -0.3) { // the hat's lowest puffs end in pouches below the base line (v1.21; they were cut flat)
          float w = p.x * vSize.x / 420.0 + seed; w = abs(sin(w * 3.1416)) * (0.6 + 0.4 * sin(floor(w) * 2.4));
          if (p.y < -0.3 - ${POUCH.toFixed(1)} * w / vSize.y) discard;
        }
        vec3 n = normalize(vec3(p.x, p.y, 0.6 + sqrt(max(0.0, 1.0 - dot(p, p)))));
        float lam = max(dot(n, vL), 0.0);
        float k = clamp(vShade * 0.4 + vUv.y * 0.4 + lam * 0.55 * uSunK - 0.18, 0.0, 1.0);
        if (vHat > 0.5) k = clamp(vShade * 0.35 + (vUv.y - 0.3) * 0.75 + (lam - 0.5) * 0.7 * uSunK + 0.24, 0.0, 1.0); // the hat: rounder, more modelled puffs
        vec3 c = mix(mix(uDark * (1.0 - 0.4 * vKind), uLowDark * (1.0 - 0.34 * vHat), vLow), mix(min(uLit * (1.0 + 0.25 * vKind), 1.0), uLowLit, vLow), k); // cumulonimbus: darker base, brighter top
        if (vKind > 0.5) { // bright on the side toward the sun and round the rim there, dark core
          float side = dot(n, vL) * 0.5 + 0.5;
          c = min(vKey * (side * side * (0.2 + 0.7 * vShade) + 0.4 * side * vShade * smoothstep(0.5, 1.0, length(p))) + vAmb * (0.75 + 0.25 * p.y), 1.0);
        }
        gl_FragColor = vec4(mix(c, fogColor, vFog), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}

class PuffBatch {
  constructor(cap) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.puff = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.misc = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.puff.setUsage(THREE.DynamicDrawUsage);
    this.misc.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPuff', this.puff);
    g.setAttribute('aMisc', this.misc);
    g.instanceCount = 0;
    this.cap = cap;
    this.geo = g;
    this.mat = puffMaterial();
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }
  // list: flat array of 8 numbers per puff (x, y, z, size, aspect, variant+seed, shade, kind), drawn front to back
  set(list, cp) {
    let n = Math.min(this.cap, list.length / 8);
    const idx = new Array(list.length / 8);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    const d = (i) => {
      const o = i * 8, dx = list[o] - cp.x, dy = list[o + 1] - cp.y, dz = list[o + 2] - cp.z;
      return dx * dx + dy * dy + dz * dz;
    };
    const dist = idx.map(d);
    idx.sort((a, b) => dist[a] - dist[b]);
    const P = this.puff.array, M = this.misc.array, ox = Math.round(cp.x), oz = Math.round(cp.z);
    this.mesh.position.set(ox, 0, oz);
    this.mesh.updateMatrixWorld();
    for (let j = 0; j < n; j++) {
      const o = idx[j] * 8, q = j * 4;
      P[q] = list[o] - ox;
      P[q + 1] = list[o + 1];
      P[q + 2] = list[o + 2] - oz;
      P[q + 3] = list[o + 3];
      M[q] = list[o + 4];
      M[q + 1] = list[o + 5];
      M[q + 2] = list[o + 6];
      M[q + 3] = list[o + 7];
    }
    this.puff.needsUpdate = true;
    this.misc.needsUpdate = true;
    this.geo.instanceCount = n;
  }
}

// the pouches that hang below a cloud's base line, like mammatus
const POUCH = 145, LOBE_M = 4200; // depth (m, 480 ft); width of the texture (pouches 260-520 m across)
let _lobes = null;
function lobeTexture() {
  // tileable: 1 at the middle of a pouch ... 0 in the folds
  if (_lobes) return _lobes;
  const N = 256,
    out = new Uint8Array(N * N),
    rnd = mulberry32(6121),
    grids = [8, 16].map((g) => ({
      g,
      p: Float32Array.from({ length: g * g * 2 }, () => 0.15 + 0.7 * rnd())
    }));
  const near = ({ g, p }, u, v) => {
    const x = u * g, y = v * g, i = Math.floor(x), j = Math.floor(y);
    let m = 9;
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        const k = (((j + b + g) % g) * g + ((i + a + g) % g)) * 2;
        m = Math.min(m, (i + a + p[k] - x) ** 2 + (j + b + p[k + 1] - y) ** 2);
      }
    return 1 - Math.sqrt(m);
  };
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++)
      out[j * N + i] = 255 * smoothstep(
        0.22,
        0.78,
        0.7 * near(grids[0], i / N, j / N) + 0.3 * near(grids[1], i / N, j / N)
      );
  const t = new THREE.DataTexture(out, N, N, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (_lobes = t);
}
// ===================================================================== terrain under the cloud
// The ground on a 3 km grid, from the coarse heights (cached: a cell is sampled once). lift: how far the cloud base
// rises with the ground (the mean over 15 km, so the base stays ~2,600 ft above a highland basin instead of lying on
// it); mt: 0 … 1, mountainous (the highest ground within ~4 km, 350 → 1,200 m).
const CELL = 3000, HAT = 1500; // m
const HAT_GAP = 620, HAT_THICK = [650, 1150]; // base above the ground's envelope; thickness over broad highland / over ridges and peaks (m)
const NO_HAT = { w: 0, base: 0, th: 0 };
class Relief {
  constructor(field) {
    this.field = field;
    this.reset();
  }
  // also when the east sheet of the map arrives: until then its heights read as coarse guesses
  reset() {
    this.h = new Map();
    this.c = new Map();
    this.f = new Map();
    this.t = new Map();
    this.b = new Map();
  }
  node(i, j) {
    const k = i * 65536 + j;
    let v = this.h.get(k);
    if (v === undefined) {
      if (this.h.size > 20000) {
        this.h.clear();
        this.c.clear();
      }
      this.h.set(k, v = Math.max(0, this.field.coarseHeight((i + 0.5) * CELL, (j + 0.5) * CELL)));
    }
    return v;
  }
  cell(i, j) {
    const k = i * 65536 + j;
    let v = this.c.get(k);
    if (!v) {
      let sum = 0, top = 0;
      for (let b = -2; b <= 2; b++)
        for (let a = -2; a <= 2; a++) {
          const h = this.node(i + a, j + b);
          sum += h;
          if (Math.abs(a) < 2 && Math.abs(b) < 2) top = Math.max(top, h);
        }
      this.c.set(k, v = { lift: Math.max(0, sum / 25 - 150), mt: smoothstep(350, 1200, top) });
    }
    return v;
  }
  // the hat over high ground, on a 1.5 km grid. top: the highest of four samples 750 m apart
  fine(i, j) {
    const k = i * 65536 + j;
    let v = this.f.get(k);
    if (v === undefined) {
      if (this.f.size > 40000) {
        this.f.clear();
        this.t.clear();
      }
      const f = this.field, x = (i + 0.5) * HAT, z = (j + 0.5) * HAT, q = HAT / 4;
      this.f.set(
        k,
        v = Math.max(
          0,
          f.coarseHeight(x - q, z - q),
          f.coarseHeight(x + q, z - q),
          f.coarseHeight(x - q, z + q),
          f.coarseHeight(x + q, z + q)
        )
      );
    }
    return v;
  }
  // { w: 0 none ... 1 full, base: m above sea level, th: thickness }. The base lies HAT_GAP above an envelope of the ground (the
  // highest ground round each node, averaged over 3x3 nodes but never under the node's own), so it drapes over a peak, stays level over a
  // plateau or a basin, and never touches a slope. It is wanted where the ground is high: most of all on ridges and
  // peaks (above the mean of 15 and 45 km round them), over broad highland only where a noise allows, which leaves natural breaks.
  hat(i, j) {
    const k = i * 65536 + j;
    let v = this.t.get(k);
    if (v) return v;
    let mean = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) mean += this.fine(i + a, j + b) / 9;
    const high = smoothstep(480, 900, mean);
    v = NO_HAT;
    if (high > 0) {
      let w15 = 0, w45 = 0;
      const I = Math.floor(i / 2), J = Math.floor(j / 2);
      for (let b = -2; b <= 2; b++)
        for (let a = -2; a <= 2; a++) {
          w15 += this.node(I + a, J + b) / 25;
          w45 += this.node(I + a * 3, J + b * 3) / 25;
        }
      const ridge = 0.5 * smoothstep(-20, 420, mean - w15) + 0.5 * smoothstep(100, 900, mean - w45);
      const n = 0.65 * vnoise(i / 9, j / 9, 91) + 0.35 * vnoise(i / 3.5, j / 3.5, 92);
      let w = high * smoothstep(
        0.02,
        0.4,
        0.24 + 0.62 * ridge + (n - 0.5) * 1.9 - 0.2 * smoothstep(700, 1500, w45)
      ); // more breaks where the whole range is high
      w *= capOpen((i + 0.5) * HAT, (j + 0.5) * HAT); // open over a steaming crater
      if (w > 0.02) {
        const th = (HAT_THICK[0] + (HAT_THICK[1] - HAT_THICK[0]) * ridge) * Math.sqrt(w);
        let base = Math.max(mean, this.fine(i, j)) + HAT_GAP;
        // on a mountain that rises over the land around, it no longer climbs over the summit: its top stays under it
        const P = this.peak(i, j), k = smoothstep(700, 1200, P - w45);
        if (k > 0) base += Math.min(0, P - 200 - 1.2 * th - base) * k;
        v = { w, base, th };
      }
    }
    if (high > 0) v = bandungDay(v, (i + 0.5) * HAT, (j + 0.5) * HAT, mean, this.peak(i, j));
    this.t.set(k, v);
    return v;
  }
  // the highest ground within 4.5 km of a node, on every second one of the fine grid
  peak(i, j) {
    let P = this.fine(i, j);
    for (let b = -3; b <= 3; b++)
      for (let a = -3; a <= 3; a++)
        if ((a + b) % 2 === 0) P = Math.max(P, this.fine(i + a, j + b));
    return P;
  }
  // the cloud over high ground by night (nightclouds.js), as hat(), and den: how dense (1: as the other clouds). A collar is level: its
  // underside and top come from the highest summit within 9 km, its top also from the nearest one, so a lower peak beside it stands clear too.
  band(i, j) {
    const k = i * 65536 + j;
    let v = this.b.get(k);
    if (v) return v;
    if (this.b.size > 40000) this.b.clear();
    v = NO_HAT;
    let g = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) g += this.fine(i + a, j + b) / 9;
    if (g > 350) {
      const x = (i + 0.5) * HAT, z = (j + 0.5) * HAT, seed = this.seed || 1, V = basinAt(x, z, g, seed);
      if (V) v = V;
      else {
        let far = 0, land = 0;
        const I = Math.floor(i / 2), J = Math.floor(j / 2);
        for (let b = -3; b <= 3; b++)
          for (let a = -3; a <= 3; a++)
            if (a * a + b * b < 11) far = Math.max(far, this.node(I + a, J + b));
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++) land += this.node(I + a * 3, J + b * 3) / 25;
        const P = this.peak(i, j),
          R = Math.max(far, P) - land,
          lo = land + COLLAR.from * R,
          hi = Math.min(land + COLLAR.to * R, P - COLLAR.clear);
        const n = 0.6 * vnoise(i / 7, j / 7, seed + 93) + 0.4 * vnoise(i / 3, j / 3, seed + 94);
        const w = smoothstep(...COLLAR.relief, R) * smoothstep(80, 330, hi - lo) * smoothstep(lo - 520, lo - 130, g) * smoothstep(0.02, 0.4, COLLAR.gaps + (n - 0.5) * 1.7);
        if (w > 0.02) v = { w, base: lo, th: (hi - lo) / 1.2, den: 1 };
      }
    }
    this.b.set(k, v);
    return v;
  }
  // the hat at a point, smooth between nodes (w = 0: none; base and th come from the nodes that have one)
  hatAt(x, z, out = {}) {
    const fx = x / HAT - 0.5,
      fz = z / HAT - 0.5,
      i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j;
    let w = 0, s = 0, base = 0, th = 0;
    for (let q = 0; q < 4; q++) {
      const h = this.hat(i + (q & 1), j + (q >> 1));
      if (!h.w) continue;
      const k = (q & 1 ? u : 1 - u) * (q >> 1 ? v : 1 - v);
      w += k * h.w;
      s += k;
      base += k * h.base;
      th += k * h.th;
    }
    out.w = w;
    out.base = s ? base / s : 0;
    out.th = th;
    return out;
  }
  // smooth between cells: the flat sheets and the light follow it as the camera moves
  liftAt(x, z) {
    const fx = x / CELL - 0.5,
      fz = z / CELL - 0.5,
      i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j;
    const L = (a, b) => this.cell(a, b).lift;
    return (L(i, j) * (1 - u) + L(i + 1, j) * u) * (1 - v)
      + (L(i, j + 1) * (1 - u) + L(i + 1, j + 1) * u) * v;
  }
}

// ===================================================================== cumulonimbus as billboards (?cb=puffs)
// ~230 big puffs: a flat, dark base shelf, a column, an anvil spread downwind and an overshooting top, on the same shape as
// the ray-marched tower.
function cbPuffs(q, out) {
  const rnd = mulberry32(q.seed),
    { x: cx, z: cz, wx, wz, base, R: R0, Ra, lean: LEAN } = q,
    top = Ra ? q.anvBase + 500 : q.top - 1500,
    K = Math.max(1, R0 / 5500);
  const push = (x, y, z, s, asp, shade) =>
    out.push(x, y, z, s, asp, Math.floor(rnd() * 4) + rnd() * 0.99, shade, 1);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rnd() * 0.4, r = R0 * (0.3 + rnd() * 0.8);
    push(
      cx + Math.cos(a) * r,
      base + 600,
      cz + Math.sin(a) * r,
      (800 + rnd() * 400) * (K > 1.2 ? 1.3 : 1),
      2.4 * K,
      0
    );
  }
  const levels = 17;
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), y = base + 1300 + t * (top - base - 1300);
    const R = R0 * 0.95 * (t < 0.5 ? q.prof[0] + (q.prof[1] - q.prof[0]) * t * 2 : q.prof[1] + (q.prof[2] - q.prof[1]) * (t * 2 - 1)),
      lean = t * t * LEAN;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + l * 0.7 + rnd() * 0.5, r = R * (0.55 + rnd() * 0.45);
      push(
        cx + Math.cos(a) * r + wx * lean,
        y + (rnd() - 0.5) * 600,
        cz + Math.sin(a) * r + wz * lean,
        (1100 + rnd() * 800) * K,
        1.1,
        0.1 + t * 0.8
      );
    }
    push(cx + wx * lean, y, cz + wz * lean, 1900 * K, 1.1, 0.1 + t * 0.8);
  }
  for (const [tx, tz, tr, tt] of q.turrets)
    for (let l = 0; l < 6; l++)
      for (let i = 0; i < 4; i++) {
        const a = i * 1.571 + l, t = l / 5;
        push(
          cx + tx + Math.cos(a) * tr * 0.5,
          base + 900 + t * (tt - base - 1900),
          cz + tz + Math.sin(a) * tr * 0.5,
          (1000 + rnd() * 500) * K,
          1.1,
          0.1 + t * 0.6
        );
      }
  if (Ra)
    for (let i = 0; i < 56; i++) {
      const a = rnd() * Math.PI * 2,
        r = Math.sqrt(rnd()) * (Ra - 2200),
        u = Math.cos(a) * r + q.anvAt,
        v = Math.sin(a) * r * q.asp;
      push(
        cx + u * wx - v * wz,
        q.anvBase + 700 + rnd() * 700,
        cz + u * wz + v * wx,
        (900 + rnd() * 500) * (K > 1.2 ? 1.6 : 1),
        3.2,
        0.8 + rnd() * 0.2
      );
    }
  for (let i = 0; i < 4; i++)
    push(
      cx + wx * LEAN + (rnd() - 0.5) * 2500,
      q.top - 1100,
      cz + wz * LEAN + (rnd() - 0.5) * 2500,
      1100,
      1.2,
      1
    );
}

// ===================================================================== cloudy
// Puffs: a world-anchored grid of cumulus (3 km cells out to 24 km). The hats (part of the volume in cufields.js) over
// high ground out to 52 km. Sheets: the cumulus layer's grey underside (drawn from below) and lit top (from above), the
// stratus, altostratus and cirrus of skylayers.js. Cumulonimbus out to 160 km (cumulonimbus.js).
const NEAR_AP = 50000; // m
const PER = 3, MAMMA = 2;
const cbMode = () => (typeof location !== 'undefined' && /[?&]cb=puffs\b/.test(location.search)
  ? 'puffs'
  : 'march');
export class CloudyLayer {
  constructor(scene, field, airports = []) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.range = 24000;
    this.cbRange = 160000; // cumulonimbus: beyond the FL350 haze of ~135 km
    this.relief = new Relief(field);
    this.airports = airports;
    this.mode = cbMode();
    this.freq = CB.frequency;
    this.seed = 1;
    const r = Math.ceil(this.range / CELL), cells = (2 * r + 1) ** 2;
    this.batch = new PuffBatch(this.mode === 'puffs' ? CB_MAX * 280 : 1);
    this.group.add(this.batch.mesh);
    this.low = new SoftPuffs(cells * PER * (1 + MAMMA), true);
    this.low.mat.uniforms.uBody.value.set(...BODY.layer);
    this.group.add(this.low.mesh);
    this.layers = new SkyLayers(this.group, this.relief, airports);
    this.regions = new CloudRegions(); // where the massive cloud stands on this flight
    this.fields = new CuFields(scene, this.relief, cloudStencil, lobeTexture, this.regions); // not in the group: by night Fair draws the cloud round the mountains too
    this.lenses = new Lenses(scene, field);
    this.night = 0;
    this.shadow = new CloudShadow();
    this.march = new CbMarch(cloudStencil);
    this.group.add(this.march.quad, this.march.low, this.march.solid, this.march.glow);
    this.haze = new THREE.Vector4();
    this._cp = new THREE.Vector3();
    this.anchors = [];
    this.cells = [];
    this.cbList = [];
    this.cbCache = new Map();
    this.key = this.cbKey = null;
    this._h = {};
    scene.add(this.group);
  }
  // the heights changed (the east sheet of the map arrived): sample the ground again
  resetRelief() {
    this.relief.reset();
    this.lenses.resetHeights();
    this.layers.reset();
    this.fields.reset();
    this.cbCache.clear();
    this.key = this.cbKey = null;
    if (this._ap) this.setAnchors(this._ap, this.seed);
  }
  // Where a tower may stand: not within 45 km of a runway along its axis (approach and departure path), nor over the
  // airport; and with its base above the low cloud: over ground whose hat would reach past the highest base (about 1,000 m
  // up) there is none. Returns the lowest base (m) or Infinity.
  cbFloor(q) {
    for (const ap of this.airports) {
      const dx = q.x - ap.x, dz = q.z - ap.z;
      if (dx * dx + dz * dz > 110000 ** 2) continue;
      const h = ap.heading * Math.PI / 180,
        al = dx * Math.sin(h) - dz * Math.cos(h),
        ac = dx * Math.cos(h) + dz * Math.sin(h);
      if ((Math.abs(ac) < q.R + 6000 && Math.abs(al) < 45000) || Math.hypot(dx, dz) < q.R + 9000)
        return Infinity;
      // a giant stays off the approach and departure path with its whole footprint, anvil included
      if (q.giant
        && Math.abs((q.sx - ap.x) * Math.cos(h) + (q.sz - ap.z) * Math.sin(h)) < q.rb
        && Math.abs((q.sx - ap.x) * Math.sin(h) - (q.sz - ap.z) * Math.cos(h)) < 45000 + q.rb)
        return Infinity;
    }
    let g = 0;
    const i0 = Math.floor(q.x / CELL), j0 = Math.floor(q.z / CELL), n = q.giant ? 5 : 2;
    for (let b = -n; b <= n; b++)
      for (let a = -n; a <= n; a++) g = Math.max(g, this.relief.node(i0 + a, j0 + b));
    return g > 400 ? g + HAT_GAP + HAT_THICK[1] + 400 : 0;
  }
  // base (m) of the congestus round the foot of a tower: over ground above 150 m it goes up with it; 0 = no room under the tower's base
  collarBase(q) {
    let g = 0;
    const i0 = Math.floor(q.x / CELL),
      j0 = Math.floor(q.z / CELL),
      n = Math.ceil((q.foot + CB.collar.out) / CELL);
    for (let b = -n; b <= n; b++)
      for (let a = -n; a <= n; a++) g = Math.max(g, this.relief.node(i0 + a, j0 + b));
    const y = Math.max(CB.collar.base, g + 760);
    return y < q.base - 1200 ? y : 0;
  }
  // A new flight: seed (0 ... 1e6, drawn once per flight) picks its layout of towers. anchors: the stage's airports ({ x, z, heading }). Within
  // NEAR_AP of them the layout's towers are left out; instead each airport has, with the chance CB.airportChance, one tower 25-40 km
  // away (never a giant), at least 40 degrees off the runway axis (both ends), where cbFloor allows.
  setAnchors(anchors, seed = Math.floor(Math.random() * 1e6)) {
    this.relief.seed = seed;
    this.relief.b.clear();
    this.lenses.reset(seed);
    this._ap = anchors;
    this.seed = seed;
    this.cbCache.clear();
    this.layers.reset(seed);
    this.regions.set(seed, this.path);
    this.fields.reset(seed);
    const maxBase = CB.baseFt[1] * FT;
    this.anchors = anchors.map((ap) => {
      const rnd = mulberry32(Math.floor(hash2(Math.round(ap.x / 1000), Math.round(ap.z / 1000), seed + 71) * 1e9));
      if (rnd() >= CB.airportChance) return null;
      const a0 = rnd() * 360,
        d0 = 25000 + rnd() * 15000,
        sd = Math.floor(rnd() * 1e9),
        form = CB_COMMON[Math.floor(rnd() * CB_COMMON.length)];
      let best = null, bf = Infinity;
      for (let t = 0; t < 40; t++) {
        const a = a0 + t * 37, off = Math.abs(((a - ap.heading) % 180 + 180) % 180 - 90);
        if (off >= 50) continue;
        const d = t < 12 ? d0 : 25000 + ((d0 - 25000 + t * 4100) % 15000), r = a * Math.PI / 180;
        const q = cbShape(ap.x + Math.sin(r) * d, ap.z - Math.cos(r) * d, sd, form), f = this.cbFloor(q);
        if (f < bf) {
          bf = f;
          best = q;
        }
        if (f <= maxBase) break;
      }
      if (best && bf > best.base) best.base = bf; // hemmed in by mountains: the base goes above their cloud
      return best;
    }).filter((q) => q && this.regions.at(q.x, q.z) > 0.5); // the towers too stand only in the regions of massive cloud
    this.key = this.cbKey = null;
  }
  setTint(lit, dark) {
    const u = this.batch.mat.uniforms;
    u.uLit.value.copy(lit);
    u.uDark.value.copy(dark);
    // the low cumulus whiter by day: its tops brighter and less coloured, its shaded side half
    // way up to them. Scaled, never clipped, so it keeps its warm tint at sunrise; no brighter than the rest at night.
    const L = u.uLowLit.value, D = u.uLowDark.value, l = lit.r * 0.3 + lit.g * 0.59 + lit.b * 0.11;
    L.setRGB(l, l, l).lerp(lit, 0.75).multiplyScalar(1 + (LOW_WHITE - 1) * smoothstep(0.1, 0.5, l));
    L.multiplyScalar(1 / Math.max(1, L.r, L.g, L.b));
    D.copy(dark).lerp(L, 0.2 + 0.35 * smoothstep(0.1, 0.5, l));
    this.low.mat.uniforms.uLit.value.copy(L);
    this.low.mat.uniforms.uDark.value.copy(D).lerp(dark, 0.25);
    this.lit = (this.lit || new THREE.Color()).copy(lit);
    this.dark = (this.dark || new THREE.Color()).copy(dark);
  }
  // 0 above every layer … 1 below the hat: how dull the light, the sky and the haze are
  dullAt(p) {
    const b = this.relief.liftAt(p.x, p.z),
      h = this.relief.hatAt(p.x, p.z, this._h),
      hw = smoothstep(0.1, 0.5, h.w) * (1 - this.night);
    const low = LOW_DULL * (1 - hw) * (1 - smoothstep(CLOUDY_BASE + b, CLOUDY_TOP + b + 60, p.y));
    const hat = hw * (1 - smoothstep(h.base, h.base + h.th + 100, p.y));
    let col = 0; // under the congestus round a tower
    for (const q of this.cells)
      if (q.cu)
        col = Math.max(
          col,
          0.7 * (1 - smoothstep(q.foot + 2000, q.foot + 7000, Math.hypot(p.x - q.x, p.z - q.z))) * (1 - smoothstep(q.cu + 100, q.cu + 900, p.y))
        );
    return Math.max(this.layers.dull(p), low, hat, col, this.fields.gloom(p));
  }
  // 0 … 1: how far the camera is in the shade of a cumulonimbus (under its base or anvil)
  shadeAt(p) {
    let k = 0;
    for (const q of this.cells) {
      k = Math.max(k, 1 - smoothstep(q.R + 1000, q.R + 7000, Math.hypot(p.x - q.x, p.z - q.z)));
      if (q.Ra)
        k = Math.max(
          k,
          0.6 * (1 - smoothstep(
            q.Ra * 0.6,
            q.Ra * 1.1,
            Math.hypot(p.x - q.x - q.wx * q.anvAt, p.z - q.z - q.wz * q.anvAt)
          ))
        );
    }
    return k * (1 - smoothstep(9000, 11000, p.y));
  }
  // the cumulonimbus round the camera: world-anchored, so a tower is the same whenever it is met
  placeCells(cp) {
    const s = 10000, key = Math.floor(cp.x / s) + ',' + Math.floor(cp.z / s);
    if (key === this.cbKey) return;
    this.cbKey = key;
    const R = this.cbRange + s * 1.5,
      r = Math.ceil((R + 30000) / CB_TILE),
      ix0 = Math.floor(cp.x / CB_TILE),
      iz0 = Math.floor(cp.z / CB_TILE),
      cells = [];
    const dist = (q) => Math.hypot(q.x - cp.x, q.z - cp.z), maxBase = CB.baseFt[1] * FT;
    for (const a of this.anchors) if (dist(a) < R) cells.push(a);
    if (this.cbCache.size > 2000) this.cbCache.clear();
    for (let iz = iz0 - r; iz <= iz0 + r; iz++)
      for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
        const k = ix * 65536 + iz;
        let T = this.cbCache.get(k);
        if (!T) {
          T = cbTile(ix, iz, this.seed, this.freq).towers.filter((q) => {
            if (this._ap && this._ap.some((a) => Math.hypot(a.x - q.x, a.z - q.z) < NEAR_AP)
              || this.anchors.some((a) => Math.hypot(a.sx - q.sx, a.sz - q.sz) < a.rb + q.rb))
              return false;
            if (this.regions.at(q.x, q.z) < 0.5) return false;
            const f = this.cbFloor(q);
            q.base = Math.max(q.base, f);
            return f <= maxBase;
          });
          this.cbCache.set(k, T);
        }
        for (const q of T) if (dist(q) < R) cells.push(q);
      }
    if (cells.length > CB_MAX) {
      cells.sort((a, b) => dist(a) - dist(b));
      cells.length = CB_MAX;
    }
    this.cells = cells;
    for (const q of cells) q.cu = this.collarBase(q);
    if (this.mode === 'puffs') {
      this.key = null;
      this.cbList = [];
      for (const q of cells) cbPuffs(q, this.cbList);
    }
  }
  // (re)build the instances when the camera enters another 3 km cell
  place(cp) {
    this.placeCells(cp);
    this.fields.place(cp);
    this.layers.place(cp, this.cells, this.fields.data, this.regions);
    const c = CELL, ix0 = Math.floor(cp.x / c), iz0 = Math.floor(cp.z / c), key = ix0 + ',' + iz0;
    if (key === this.key) return;
    this.key = key;
    const r = Math.ceil(this.range / c), list = this.cbList.slice(), low = [], relief = this.relief;
    for (let iz = iz0 - r; iz <= iz0 + r; iz++)
      for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
        const hatHere = Math.max(
          relief.hat(ix * 2, iz * 2).w,
          relief.hat(ix * 2 + 1, iz * 2).w,
          relief.hat(ix * 2, iz * 2 + 1).w,
          relief.hat(ix * 2 + 1, iz * 2 + 1).w
        );
        // cumulus over the low ground: a coarse noise over ~5 cells leaves broad gaps
        const { lift } = relief.cell(ix, iz);
        const g = (hash2(Math.floor(ix / 5), Math.floor(iz / 5), 61) + hash2(ix, iz, 62) * 0.6) / 1.6;
        const rnd = mulberry32(Math.floor(hash2(ix, iz, 63) * 1e9));
        if (g >= LOW_GAP
          && hatHere < 0.1
          && !(hash2(ix, iz, 64) < 0.75 && inBasin((ix + 0.5) * c, (iz + 0.5) * c))
          && !(this.fields.any && this.fields.field((ix + 0.5) * c, (iz + 0.5) * c).w > 0.4)) {
          // none inside a field
          const base = CLOUDY_BASE + lift, thick = CLOUDY_TOP - CLOUDY_BASE;
          for (let i = 0; i < PER; i++) {
            const s = 380 + rnd() * 380; // half-height, m
            const y = base + s * 0.55 + rnd() * (thick - s * 1.2);
            const px = (ix + rnd()) * c, pz = (iz + rnd()) * c, asp = 1.7 + rnd() * 0.8, R = s * asp * 0.85;
            low.push(
              px,
              y,
              pz,
              s * 1.08,
              asp,
              Math.floor(rnd() * 4),
              Math.min(1, (y - base) / thick),
              LOW_CORE,
              0,
              0,
              0,
              R
            );
            for (let m = 0; m < MAMMA; m++) {
              // small pouches under it, 300-500 ft below the base line at their tips
              const h = 110 + rnd() * 90,
                mx = (rnd() - 0.5) * s * 1.7,
                my = base + 60 - rnd() * 50 - h * 0.45,
                mz = (rnd() - 0.5) * s * 1.7;
              low.push(
                px + mx,
                my,
                pz + mz,
                h,
                1.5 + rnd() * 0.9,
                Math.floor(rnd() * 4),
                0.05,
                LOW_CORE * 0.8,
                mx,
                my - y,
                mz,
                R
              );
            }
          }
        }
      }
    this.batch.set(list, cp);
    this.low.set(low);
    this.fields.placeHats(ix0, iz0); // the hats over high ground are part of the volume of the fields
  }
  // the cloud over high ground by night, in every weather, before update(). night: 0 ... 1 (world.js nightK); snap: a flight starts. In Fair there is
  // nothing else of this layer, so what the fields need is set here; col: the clouds' colour now
  updateNight(cp, night, fog, lightDir, light, col, snap) {
    const fair = !this.group.visible;
    this.night = night;
    if (night > 0.01)
      this.fields.placeBand(Math.floor(cp.x / CELL), Math.floor(cp.z / CELL), snap || !this.fields.bandKey);
    if (fair && (night > 0.01 || !this.fields.warm)) {
      const c = this._fairLit || (this._fairLit = new THREE.Color()),
        l = (col.r * 0.3 + col.g * 0.59 + col.b * 0.11) * 0.8;
      c.setRGB(l, l, l).lerp(col, 0.4);
      col = c; // as grey as in Cloudy
      this.cuLight = { lit: col, dir: lightDir, light, fog };
    }
    this.fields.dayK = fair ? 0 : 1 - night;
    this.fields.nightK = night > 0.01 ? night * (fair ? COLLAR.fair : 1) : 0;
    this.lenses.update(cp, night, fog, col);
  }
  // light: { dir, sunDir, elev (deg), sun, moon, ambTop, ambBase, rayCol, rayK } (world.js cbLight)
  update(cp, F, fog, lightDir, sunK, light) {
    if (!this.group.visible) return;
    this.place(cp);
    const u = this.batch.mat.uniforms, R = Math.min(this.range, F);
    // cumulonimbus: their own haze, much longer than the terrain's, so the towers stand out over the horizon
    const f0 = Math.max(fog.far * 0.8, 15000), f1 = Math.max(fog.far * 2, this.cbRange * 1.1);
    this.haze.set(f0, f1, this.cbRange * 0.9, this.cbRange);
    this.light = light;
    this.fogColor = fog.color;
    u.uFog.value.set(fog.near, fog.far, f0, f1);
    u.uFade.value.set(R * 0.8, R, this.cbRange * 0.9, this.cbRange);
    u.fogColor.value.copy(fog.color);
    u.uLight.value.copy(lightDir);
    u.uSunK.value = sunK;
    u.uSun.value.copy(light.sun);
    u.uMoon.value.copy(light.moon);
    u.uAmbT.value.copy(light.ambTop);
    u.uAmbB.value.copy(light.ambBase);
    u.uSunE.value = light.elev * Math.PI / 180;
    this.low.sort(cp);
    this.low.light(fog, lightDir, sunK);
    this.low.sunlight(light, this.low.mat.uniforms.uLit.value);
    this.low.mat.uniforms.uFade.value.set(R * 0.65, R * 0.87); // gone before the last cells come and go
    this.cuLight = { lit: this.low.mat.uniforms.uLit.value, dir: lightDir, light, fog };
    const lift = this.relief.liftAt(cp.x, cp.z);
    this.layers.update(cp, lift, fog.color, light);
  }
  // before the world pass (main.js render): march the towers into their own small target. k: scale of the world pass
  // world: the scale the world is drawn at. The clouds are drawn over it at full resolution from a smaller picture: half as fine low down,
  // a little coarser higher up, where they fill the view
  prerender(r, cam, world) {
    const k = world < 1 ? HIGH_SCALE : 1;
    if (!this.group.visible || !this.light) {
      this.shadow.off();
      if (this.cuLight) this.fields.render(r, cam, k, this.cuLight);
      return;
    }
    cam.updateMatrixWorld();
    this.shadow.render(
      r,
      this._cp.setFromMatrixPosition(cam.matrixWorld),
      this.cells,
      this.fields,
      this.cuLight.dir,
      this.light.elev
    );
    // whichever stands in front goes first, so the other leaves out what it hides: seen from below the ceiling, from above the towers
    const m = this.march, F = this.fields, below = this._cp.y < CU.base - 100;
    if (below) F.render(r, cam, k, this.cuLight);
    if (this.mode === 'march')
      m.render(r, cam, k, this.cells, this.light, this.fogColor, this.haze, below && F.quad.visible ? F.rt.textures[0] : null);
    if (!below) F.render(r, cam, k, this.cuLight, m.quad.visible ? m.rt : null);
    r.getDrawingBufferSize(m.sz);
    this.layers.towers(m, m.sz.x, m.sz.y, cam.far);
  }
}
