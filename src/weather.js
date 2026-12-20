import * as THREE from 'three';
import { mulberry32, hash2, smoothstep } from './util.js';

// v1.14 weather: "fair" (scattered fair-weather cumulus, nothing else changes) and "cloudy". Cloudy (eighth round:
// one option where there were two, "cloudy" and "cb") is, from the ground up:
//   - a scattered to broken cumulus layer, 2,600–5,500 ft, thicker and higher-topped over mountains;
//   - now and then a cumulonimbus, base ~2,500 ft, anvil FL355–FL410, with a rain shaft;
//   - a broken stratus layer at 15,000 ft;
//   - a thin, stretched cirrostratus veil at about 36,000 ft.
//
// Cost model (see CHANGELOG v1.14 / tools/perf/weather-ab.mjs): every cloud puff (cumulus, cumulonimbus and the
// stratus wisps) is one instance of ONE instanced quad, so one draw call whatever the count. The puffs are
// billboarded in the vertex shader and drawn opaque with an ordered-dither cut-out (no alpha blending): no sorting,
// depth is written, so puffs hide what is behind them and the overdraw of the transparent-sprite path is avoided.
// The stipple at the puff edges matches the game's low-resolution, hard-edged look. The flat layers are one sheet each.

const FT = 0.3048;
export const WX = {
  // grey: how far the sky / haze colours go toward grey; sun, hemi: light multipliers; fog: haze distance
  // multiplier; fogGrey: haze colour toward grey; disk: sun disk. [above every layer, below the cumulus layer]; in
  // between, see CloudyLayer.dullAt
  fair: null,
  cloudy: { grey: [0.12, 0.42], sun: [0.95, 0.55], hemi: [1, 0.86], fog: [0.9, 0.78], fogGrey: [0.2, 0.38], disk: [1, 0.35], glow: [1, 0.6], cloudGrey: 0.2 },
};
// v1.14 (ninth round): the low cumulus layer of Cloudy, lighter than the rest: opacity of its puffs and sheets
// (× CLOUD_ALPHA), and the share of cells left open over flat ground / how much of that mountains take back; LOW_WHITE: brightness of its tops × the other clouds'
const LOW_ALPHA = 0.72, LOW_GAP = 0.5, LOW_GAP_MT = 0.34, LOW_WHITE = 1.5;
// v1.14 (second round): every cloud 25 % more transparent (dither coverage / opacity × 0.75)
export const CLOUD_ALPHA = 0.75;
// Clouds are not drawn where a waypoint box's stencil proxy marked the stencil (main.js buildBoxMeshes), so the boxes
// show through cloud; they still hide what is behind them otherwise (depth is written as before).
export function cloudStencil(mat) {
  return Object.assign(mat, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
}
export function boxProxyMaterial() {
  return new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: true, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
}
export const CLOUDY_BASE = 2600 * FT, CLOUDY_TOP = 5500 * FT;
export const STRATUS = 15000 * FT, CIRRUS = 37000 * FT; // the veil a little above FL360, so it is overhead in cruise, not edge-on

// --------------------------------------------------------------------- puff atlas (2×2 variants, 64 px each)
let _atlas = null;
function puffAtlas() {
  if (_atlas) return _atlas;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const rnd = mulberry32(9071);
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * 64, oy = Math.floor(v / 2) * 64;
    x.save(); x.beginPath(); x.rect(ox, oy, 64, 64); x.clip();
    for (let i = 0; i < 11; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * 15;
      const px = ox + 32 + Math.cos(a) * d * 1.2, py = oy + 34 + Math.sin(a) * d * 0.8, r = 12 + rnd() * 13;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.6, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(ox, oy, 64, 64);
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; // chunky up close; mipmapped far away (no sparkle in distant cells)
  _atlas = t;
  return t;
}

// One instanced billboard material. Per instance: aPuff = (x, y, z, half-height), aMisc = (aspect, variant +
// dither seed, shade 0 = cloud base … 1 = top, kind: 0 low cumulus, -1 stratus wisp, 1 cumulonimbus). Haze
// (uFog) and range (uFade): xy for layer cloud, zw for cumulonimbus, which stands out over the horizon. The low cumulus
// has its own, whiter colours (uLowLit, uLowDark).
function puffMaterial() {
  return cloudStencil(new THREE.ShaderMaterial({
    uniforms: {
      map: { value: puffAtlas() }, uLit: { value: new THREE.Color(1, 1, 1) }, uDark: { value: new THREE.Color(0.4, 0.42, 0.46) },
      uLowLit: { value: new THREE.Color(1, 1, 1) }, uLowDark: { value: new THREE.Color(0.7, 0.7, 0.72) },
      uLight: { value: new THREE.Vector3(0, 1, 0) }, uSunK: { value: 1 }, fogColor: { value: new THREE.Color() },
      uFog: { value: new THREE.Vector4(4000, 20000, 15000, 176000) }, uFade: { value: new THREE.Vector4(20000, 24000, 144000, 160000) }, uNear: { value: new THREE.Vector2(0.6, 0.3) },
      uOpacity: { value: CLOUD_ALPHA },
    },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aPuff; attribute vec4 aMisc;
      uniform vec3 uLight; uniform vec4 uFog; uniform vec4 uFade; uniform vec2 uNear;
      varying vec2 vUv; varying float vFog; varying float vFade; varying float vShade; varying vec3 vL; varying float vVar; varying float vKind; varying float vLow;
      void main(){
        float s = aPuff.w;
        vec4 mv = modelViewMatrix * vec4(aPuff.xyz, 1.0); // v1.14: positions relative to the mesh (float32 far from the map's origin)
        mv.xy += position.xy * vec2(s * aMisc.x, s);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
        vUv = position.xy * 0.5 + 0.5;
        float d = length(mv.xyz);
        vKind = max(aMisc.w, 0.0); vLow = 1.0 - abs(aMisc.w);
        vec2 fog = mix(uFog.xy, uFog.zw, vKind), fade = mix(uFade.xy, uFade.zw, vKind);
        vFog = smoothstep(fog.x, fog.y, d);
        // dissolve toward the end of the instance range (no pop), and thin a puff the camera is inside
        vFade = (1.0 - smoothstep(fade.x, fade.y, d)) * mix(1.0, smoothstep(0.05 * s, 0.45 * s, d), mix(uNear.x, uNear.y, vKind));
        vShade = aMisc.z;
        vL = normalize(mat3(viewMatrix) * uLight);
        vVar = aMisc.y;
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uLit; uniform vec3 uDark; uniform vec3 uLowLit; uniform vec3 uLowDark; uniform vec3 fogColor; uniform float uSunK; uniform float uOpacity;
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv; varying float vFog; varying float vFade; varying float vShade; varying vec3 vL; varying float vVar; varying float vKind; varying float vLow;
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
        float a = smoothstep(0.2, 0.55, texture2D(map, uv).a) * vFade * uOpacity * mix(1.0, ${LOW_ALPHA.toFixed(2)}, vLow); // hard edge: the stipple is a narrow rim
        float seed = fract(vVar) * 16.0;
        if (a < bayer(gl_FragCoord.xy + floor(vec2(seed, seed * 2.7)))) discard;
        vec2 p = vUv * 2.0 - 1.0;
        vec3 n = normalize(vec3(p.x, p.y, 0.6 + sqrt(max(0.0, 1.0 - dot(p, p)))));
        float lam = max(dot(n, vL), 0.0);
        float k = clamp(vShade * 0.4 + vUv.y * 0.4 + lam * 0.55 * uSunK - 0.18, 0.0, 1.0);
        vec3 c = mix(mix(uDark * (1.0 - 0.4 * vKind), uLowDark, vLow), mix(min(uLit * (1.0 + 0.25 * vKind), 1.0), uLowLit, vLow), k); // cumulonimbus: darker base, brighter top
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
    this.puff.setUsage(THREE.DynamicDrawUsage); this.misc.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPuff', this.puff); g.setAttribute('aMisc', this.misc);
    g.instanceCount = 0;
    this.cap = cap; this.geo = g;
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
    const d = (i) => { const o = i * 8, dx = list[o] - cp.x, dy = list[o + 1] - cp.y, dz = list[o + 2] - cp.z; return dx * dx + dy * dy + dz * dz; };
    const dist = idx.map(d);
    idx.sort((a, b) => dist[a] - dist[b]);
    const P = this.puff.array, M = this.misc.array, ox = Math.round(cp.x), oz = Math.round(cp.z);
    this.mesh.position.set(ox, 0, oz); this.mesh.updateMatrixWorld();
    for (let j = 0; j < n; j++) {
      const o = idx[j] * 8, q = j * 4;
      P[q] = list[o] - ox; P[q + 1] = list[o + 1]; P[q + 2] = list[o + 2] - oz; P[q + 3] = list[o + 3];
      M[q] = list[o + 4]; M[q + 1] = list[o + 5]; M[q + 2] = list[o + 6]; M[q + 3] = list[o + 7];
    }
    this.puff.needsUpdate = true; this.misc.needsUpdate = true;
    this.geo.instanceCount = n;
  }
}

// broken-cloud sheet texture (periodic value noise, hard alpha cut like the v1.7 night deck). grid: noise cells
// across the tile
function sheetTexture(seed, lo, hi, grid = [6, 12, 24, 48]) {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  const rnd = mulberry32(seed);
  const lat = grid.map((g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = rnd(); return { g, a }; });
  const val = ({ g, a }, u, v) => {
    const fx = u * g, fy = v * g, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const s = (t) => t * t * (3 - 2 * t), A = (ii, jj) => a[((jj % g) + g) % g * g + ((ii % g) + g) % g];
    const p = A(i, j) + (A(i + 1, j) - A(i, j)) * s(tx), q = A(i, j + 1) + (A(i + 1, j + 1) - A(i, j + 1)) * s(tx);
    return p + (q - p) * s(ty);
  };
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const n = val(lat[0], u, v) * 0.5 + val(lat[1], u, v) * 0.27 + val(lat[2], u, v) * 0.15 + val(lat[3], u, v) * 0.08;
    const k = (py * N + px) * 4, sh = Math.round(200 + 55 * smoothstep(lo, hi + 0.15, n));
    img.data[k] = sh; img.data[k + 1] = sh; img.data[k + 2] = sh; img.data[k + 3] = smoothstep(lo, hi, n) * 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  return t;
}

// ===================================================================== terrain under the cloud
// The ground on a 3 km grid, from the coarse heights (cached: a cell is sampled once). lift: how far the cloud base
// rises with the ground (the mean over 15 km, so the base stays ~2,600 ft above a highland basin instead of lying on
// it); mt: 0 … 1, mountainous (the highest ground within ~4 km, 350 → 1,200 m).
const CELL = 3000;
class Relief {
  constructor(field) { this.field = field; this.h = new Map(); this.c = new Map(); }
  node(i, j) {
    const k = i * 65536 + j;
    let v = this.h.get(k);
    if (v === undefined) {
      if (this.h.size > 20000) { this.h.clear(); this.c.clear(); }
      this.h.set(k, v = Math.max(0, this.field.coarseHeight((i + 0.5) * CELL, (j + 0.5) * CELL)));
    }
    return v;
  }
  cell(i, j) {
    const k = i * 65536 + j;
    let v = this.c.get(k);
    if (!v) {
      let sum = 0, top = 0;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
        const h = this.node(i + a, j + b);
        sum += h;
        if (Math.abs(a) < 2 && Math.abs(b) < 2) top = Math.max(top, h);
      }
      this.c.set(k, v = { lift: Math.max(0, sum / 25 - 150), mt: smoothstep(350, 1200, top) });
    }
    return v;
  }
  // smooth between cells: the flat sheets and the light follow it as the camera moves
  liftAt(x, z) {
    const fx = x / CELL - 0.5, fz = z / CELL - 0.5, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const L = (a, b) => this.cell(a, b).lift;
    return (L(i, j) * (1 - u) + L(i + 1, j) * u) * (1 - v) + (L(i, j + 1) * (1 - u) + L(i + 1, j + 1) * u) * v;
  }
}

// ===================================================================== cumulonimbus
// ~200 big puffs: a flat dark base shelf, a column to ~FL330, an anvil spread downwind at FL350–FL390 and an
// overshooting top.
const CB_ANVIL = 35500 * FT;
function cbPuffs(cx, cz, base, seed, out) {
  const rnd = mulberry32(seed);
  const top = 33000 * FT;
  const R0 = 3200 + rnd() * 1600, wind = rnd() * Math.PI * 2, wx = Math.cos(wind), wz = Math.sin(wind);
  const push = (x, y, z, s, asp, shade) => out.push(x, y, z, s, asp, Math.floor(rnd() * 4) + rnd() * 0.99, shade, 1);
  // base shelf: flat, wide, dark
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2 + rnd() * 0.4, r = R0 * (0.3 + rnd() * 0.8); push(cx + Math.cos(a) * r, base + 600, cz + Math.sin(a) * r, 800 + rnd() * 400, 2.4, 0); }
  // column of cauliflower towers, slightly bulging in the middle and leaning downwind with height
  const levels = 16;
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), y = base + 1300 + t * (top - base - 1300);
    const R = R0 * (0.8 + 0.35 * Math.sin(t * Math.PI)) * (1 - 0.3 * t), lean = t * 2500;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + l * 0.7 + rnd() * 0.5, r = R * (0.55 + rnd() * 0.45);
      push(cx + Math.cos(a) * r + wx * lean, y + (rnd() - 0.5) * 600, cz + Math.sin(a) * r + wz * lean, 1000 + rnd() * 700, 1.1, 0.1 + t * 0.75);
    }
    push(cx + wx * lean, y, cz + wz * lean, 1700, 1.1, 0.1 + t * 0.75);
  }
  // anvil: flat, wide, spread downwind
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 11000, dw = 4500 + rnd() * 3000;
    push(cx + Math.cos(a) * r + wx * dw, CB_ANVIL + rnd() * 1800, cz + Math.sin(a) * r * 0.75 + wz * dw, 1100 + rnd() * 600, 3.2, 0.75 + rnd() * 0.25);
  }
  for (let i = 0; i < 4; i++) push(cx + wx * 3000 + (rnd() - 0.5) * 2500, 38500 * FT + rnd() * 600, cz + wz * 3000 + (rnd() - 0.5) * 2500, 1200, 1.2, 1);
  return { x: cx, z: cz, R: R0, base, sx: cx + wx * 3500, sz: cz + wz * 3500 };
}

// High flat layers (stratus, cirrostratus): one world-anchored sheet each, its texture stretched along a wind
// direction. They thin out with distance instead of turning into a wall of haze colour.
function highSheet(tex, opacity, cut) {
  return cloudStencil(new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex }, uCol: { value: new THREE.Color() }, uOp: { value: opacity }, uCut: { value: cut }, uSize: { value: 1 },
      uTile: { value: new THREE.Vector2() }, uOff: { value: new THREE.Vector2() }, uDir: { value: new THREE.Vector2(1, 0) },
      uHaze: { value: new THREE.Vector2() }, fogColor: { value: new THREE.Color() },
    },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uSize; varying vec2 vP;
      void main(){
        vP = position.xz * uSize; // metres from the camera
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, 0.0, vP.y, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uCol; uniform float uOp; uniform float uCut; uniform vec2 uTile; uniform vec2 uOff; uniform vec2 uDir;
      uniform vec2 uHaze; uniform vec3 fogColor; varying vec2 vP;
      #include <logdepthbuf_pars_fragment>
      void main(){
        #include <logdepthbuf_fragment>
        vec4 t = texture2D(map, vec2(dot(vP, uDir), dot(vP, vec2(-uDir.y, uDir.x))) / uTile + uOff);
        float h = smoothstep(uHaze.x, uHaze.y, length(vP));
        float a = t.a * (1.0 - h);
        if (a < uCut) discard;
        gl_FragColor = vec4(mix(uCol * t.rgb, fogColor, h * 0.8), a * uOp);
        #include <colorspace_fragment>
      }`,
    transparent: true, side: THREE.DoubleSide,
  }));
}

// ===================================================================== cloudy
// Puffs (one instanced draw): a world-anchored grid of cumulus (3 km cells out to 24 km), stratus wisps on the same
// grid, and the cumulonimbus cells out to 160 km. Sheets: the cumulus layer's grey underside (drawn from below) and
// lit top (from above), the stratus and the cirrostratus. One instanced cylinder for all the rain shafts.
const PER = 3, PER_MT = 8, CB_GRID = 40000, CB_P = 0.09, RAIN_MAX = 24;
export class CloudyLayer {
  constructor(scene, field) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.range = 24000; this.cbRange = 160000; // cumulonimbus: beyond the FL350 haze of ~135 km
    this.relief = new Relief(field);
    const r = Math.ceil(this.range / CELL), cells = (2 * r + 1) ** 2;
    this.batch = new PuffBatch(cells * PER_MT + 16 * 200);
    this.group.add(this.batch.mesh);
    this.sheets = [[CLOUDY_BASE + 40, Math.PI / 2, 21, 0.46, 0.62, 15000], [CLOUDY_TOP - 250, -Math.PI / 2, 33, 0.54, 0.67, 18000]].map(([y, rx, seed, lo, hi, tile]) => {
      const tex = sheetTexture(seed, lo, hi);
      const mat = cloudStencil(new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.25 * LOW_ALPHA, fog: true, transparent: true, opacity: CLOUD_ALPHA * LOW_ALPHA })); // low cut: the mipmaps average the gaps away at a distance, so the far layer closes up instead of vanishing
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(rx), mat);
      m.frustumCulled = false; m.renderOrder = 2; // after the puffs: a sheet blends over the puffs behind it
      this.group.add(m);
      return { m, tex, y, tile };
    });
    // y, texture (seed, cut lo / hi, noise grid), opacity, alpha cut, tile along / across the wind (m), wind (rad), reach (m)
    this.high = [
      { y: STRATUS, tex: sheetTexture(57, 0.4, 0.54), op: CLOUD_ALPHA, cut: 0.25, tile: [52000, 26000], dir: 0.5, reach: 90000 },
      { y: CIRRUS, tex: sheetTexture(83, 0.4, 0.72, [5, 14, 34, 80]), op: 0.7, cut: 0.02, tile: [96000, 15000], dir: 0.35, reach: 150000 },
    ].map((L, i) => {
      L.tex.minFilter = THREE.LinearMipmapLinearFilter; L.tex.anisotropy = 4;
      const mat = highSheet(L.tex, L.op, L.cut), m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat);
      mat.uniforms.uTile.value.set(...L.tile); mat.uniforms.uDir.value.set(Math.cos(L.dir), Math.sin(L.dir)); mat.uniforms.uSize.value = L.reach; mat.uniforms.uHaze.value.set(L.reach * 0.3, L.reach);
      if (i === 1) { mat.depthWrite = false; L.tex.magFilter = THREE.LinearFilter; } // a veil: soft, and hides nothing
      m.frustumCulled = false;
      this.group.add(m);
      return { ...L, m, mat };
    });
    // rain shafts
    const c = document.createElement('canvas'); c.width = 32; c.height = 64;
    const x = c.getContext('2d'); const rnd = mulberry32(77);
    for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.5})`; x.fillRect(Math.floor(rnd() * 32), 0, 1 + Math.floor(rnd() * 2), 64); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.NearestFilter; tex.repeat.set(10, 1);
    this.rainMat = cloudStencil(new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.rainCol = new THREE.Color(0x6a7078); this._c = new THREE.Color();
    this.rain = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 0.8, 1, 14, 1, true).translate(0, 0.5, 0), this.rainMat, RAIN_MAX);
    this.rain.frustumCulled = false; this.rain.count = 0; this.rain.renderOrder = 3;
    this.group.add(this.rain);
    this.anchors = [];
    this.cells = []; this.cbList = [];
    this.key = this.cbKey = null;
    scene.add(this.group);
  }
  // anchors: airports of the stage ({ x, z, heading }): one cumulonimbus 25–40 km from each, off the runway axis by
  // at least 40° (both ends)
  setAnchors(anchors) {
    this.anchors = anchors.map((ap, k) => {
      const rnd = mulberry32(Math.floor(hash2(Math.round(ap.x / 1000), Math.round(ap.z / 1000), 71) * 1e9));
      let a = rnd() * 360;
      for (let t = 0; t < 12; t++) { const off = Math.abs(((a - ap.heading) % 180 + 180) % 180 - 90); if (off < 50) break; a = (a + 37) % 360; }
      const d = 25000 + rnd() * 15000, r = a * Math.PI / 180;
      return { x: ap.x + Math.sin(r) * d, z: ap.z - Math.cos(r) * d, seed: 1000 + k * 10 };
    });
    this.key = this.cbKey = null;
  }
  setTint(lit, dark) {
    const u = this.batch.mat.uniforms;
    u.uLit.value.copy(lit); u.uDark.value.copy(dark);
    // v1.14 (tenth round): the low cumulus whiter by day: its tops brighter and less coloured, its shaded side half
    // way up to them. Scaled, never clipped, so it keeps its warm tint at sunrise; no brighter than the rest at night.
    const L = u.uLowLit.value, D = u.uLowDark.value, l = lit.r * 0.3 + lit.g * 0.59 + lit.b * 0.11;
    L.setRGB(l, l, l).lerp(lit, 0.75).multiplyScalar(1 + (LOW_WHITE - 1) * smoothstep(0.1, 0.5, l));
    L.multiplyScalar(1 / Math.max(1, L.r, L.g, L.b));
    D.copy(dark).lerp(L, 0.2 + 0.35 * smoothstep(0.1, 0.5, l));
    this.sheets[0].m.material.color.copy(D).lerp(L, 0.3);
    this.sheets[1].m.material.color.copy(L).lerp(D, 0.2); // a shade under the puff tops, so the puffs stand out
    this.lit = (this.lit || new THREE.Color()).copy(lit); this.dark = (this.dark || new THREE.Color()).copy(dark);
    this.rainCol.copy(dark).multiplyScalar(0.75).lerp(lit, 0.15);
  }
  // 0 above every layer … 1 below the cumulus layer: how dull the light, the sky and the haze are
  dullAt(p) {
    const b = this.relief.liftAt(p.x, p.z);
    return Math.max(0.1 * (1 - smoothstep(CIRRUS - 300, CIRRUS + 100, p.y)), 0.35 * (1 - smoothstep(STRATUS - 250, STRATUS + 250, p.y)), 1 - smoothstep(CLOUDY_BASE + b, CLOUDY_TOP + b + 60, p.y));
  }
  // 0 … 1: how far the camera is in the shade of a cumulonimbus (under its base or anvil)
  shadeAt(p) {
    let k = 0;
    for (const q of this.cells) {
      const d = Math.min(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(p.x - q.sx, p.z - q.sz));
      k = Math.max(k, 1 - smoothstep(q.R + 2000, q.R + 9000, d));
    }
    return k * (1 - smoothstep(9000, 11000, p.y));
  }
  // the cumulonimbus cells: a 40 km world grid, about one cell in eleven (one in six over mountains) has one
  placeCells(cp) {
    const c = CB_GRID, ix0 = Math.floor(cp.x / c), iz0 = Math.floor(cp.z / c), key = ix0 + ',' + iz0;
    if (key === this.cbKey) return;
    this.cbKey = key; this.key = null;
    const r = Math.ceil(this.cbRange / c), list = [], cells = [];
    const near = (x, z) => Math.hypot(x - cp.x, z - cp.z) < this.cbRange + 15000;
    const add = (x, z, seed) => { if (cells.length < 16) cells.push(cbPuffs(x, z, CLOUDY_BASE - 30 + this.relief.liftAt(x, z), seed, list)); };
    for (const a of this.anchors) if (near(a.x, a.z)) add(a.x, a.z, a.seed);
    for (let iz = iz0 - r; iz <= iz0 + r; iz++) for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
      const h = hash2(ix, iz, 81);
      if (h > CB_P * 2) continue;
      const rnd = mulberry32(Math.floor(h * 1e9));
      const x = (ix + 0.2 + rnd() * 0.6) * c, z = (iz + 0.2 + rnd() * 0.6) * c;
      if (!near(x, z) || this.anchors.some((a) => Math.hypot(a.x - x, a.z - z) < 45000)) continue;
      if (h > CB_P * (1 + this.relief.cell(Math.floor(x / CELL), Math.floor(z / CELL)).mt)) continue;
      add(x, z, Math.floor(h * 1e9));
    }
    this.cells = cells; this.cbList = list;
    const m = new THREE.Matrix4();
    cells.forEach((q, i) => this.rain.setMatrixAt(i, m.makeScale(q.R * 1.1, q.base + 600, q.R * 1.1).setPosition(q.x, 0, q.z)));
    this.rain.count = cells.length; this.rain.visible = cells.length > 0;
    this.rain.instanceMatrix.needsUpdate = true;
  }
  // (re)build the instances when the camera enters another 3 km cell
  place(cp) {
    this.placeCells(cp);
    const c = CELL, ix0 = Math.floor(cp.x / c), iz0 = Math.floor(cp.z / c), key = ix0 + ',' + iz0;
    if (key === this.key) return;
    this.key = key;
    const r = Math.ceil(this.range / c), list = this.cbList.slice();
    for (let iz = iz0 - r; iz <= iz0 + r; iz++) for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
      const { lift, mt } = this.relief.cell(ix, iz);
      // broad gaps: a coarse noise over ~5 cells leaves about half of the sky open; far less over mountains
      const g = (hash2(Math.floor(ix / 5), Math.floor(iz / 5), 61) + hash2(ix, iz, 62) * 0.6) / 1.6;
      const rnd = mulberry32(Math.floor(hash2(ix, iz, 63) * 1e9));
      if (g >= LOW_GAP - LOW_GAP_MT * mt) {
        // over mountains: up to 7 puffs a cell, not 3, half as big again, tops up to 2.7 × as high above the base
        const base = CLOUDY_BASE + lift, thick = (CLOUDY_TOP - CLOUDY_BASE) * (1 + 1.7 * mt), n = Math.round(PER + (PER_MT - 1 - PER) * mt);
        for (let i = 0; i < n; i++) {
          const s = (380 + rnd() * 380) * (1 + 0.5 * mt); // half-height, m
          const y = base + s * 0.55 + rnd() * (thick - s * 1.2);
          list.push((ix + rnd()) * c, y, (iz + rnd()) * c, s, 1.7 + rnd() * 0.8, Math.floor(rnd() * 4) + rnd() * 0.99, Math.min(1, (y - base) / thick), 0);
        }
      }
      // stratus: a flat wisp in about every second cell gives the sheet some body
      if (hash2(ix, iz, 64) < 0.5) list.push((ix + rnd()) * c, STRATUS + (rnd() - 0.5) * 160, (iz + rnd()) * c, 110 + rnd() * 90, 7 + rnd() * 5, Math.floor(rnd() * 4) + rnd() * 0.99, 0.55, -1);
    }
    this.batch.set(list, cp);
  }
  update(cp, F, fog, lightDir, sunK) {
    if (!this.group.visible) return;
    this.place(cp);
    const u = this.batch.mat.uniforms, R = Math.min(this.range, F);
    // cumulonimbus: their own haze, much longer than the terrain's, so the towers stand out over the horizon
    const f0 = Math.max(fog.far * 0.8, 15000), f1 = Math.max(fog.far * 2, this.cbRange * 1.1);
    u.uFog.value.set(fog.near, fog.far, f0, f1); u.uFade.value.set(R * 0.8, R, this.cbRange * 0.9, this.cbRange);
    u.fogColor.value.copy(fog.color); u.uLight.value.copy(lightDir); u.uSunK.value = sunK;
    // rain shafts: the same haze, per cell (the scene fog would hide them beyond ~25 km)
    for (let i = 0; i < this.rain.count; i++) {
      const q = this.cells[i];
      this.rain.setColorAt(i, this._c.copy(this.rainCol).lerp(fog.color, smoothstep(f0 * 0.5, f1, Math.hypot(q.x - cp.x, q.z - cp.z))));
    }
    if (this.rain.instanceColor) this.rain.instanceColor.needsUpdate = true;
    const S = Math.max(30000, F * 2.2), lift = this.relief.liftAt(cp.x, cp.z);
    this.sheets.forEach((L, i) => {
      const y = L.y + lift;
      L.m.visible = i === 0 ? cp.y < y : cp.y > y; // one-sided: only the one facing the camera is drawn
      L.m.position.set(cp.x, y, cp.z); L.m.scale.set(S, 1, S);
      const k = S / L.tile; L.tex.repeat.set(k, k);
      L.tex.offset.set((cp.x / L.tile - k / 2) % 1, (-cp.z / L.tile - k / 2) % 1);
    });
    this.high.forEach((L, i) => {
      const h = L.mat.uniforms, below = cp.y < L.y, d = h.uDir.value;
      L.m.position.set(cp.x, L.y, cp.z);
      L.m.renderOrder = below ? 1.6 - i * 0.2 : 4 + i; // far to near: seen from below before the cumulus sheets, from above after them
      h.uOff.value.set(((cp.x * d.x + cp.z * d.y) / L.tile[0]) % 1, ((-cp.x * d.y + cp.z * d.x) / L.tile[1]) % 1);
      if (this.lit) { if (i === 0) h.uCol.value.copy(this.lit).lerp(this.dark, below ? 0.45 : 0.1); else h.uCol.value.copy(this.lit).multiplyScalar(1.3); }
      h.fogColor.value.copy(fog.color);
    });
  }
}
