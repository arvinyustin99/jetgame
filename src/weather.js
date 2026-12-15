import * as THREE from 'three';
import { mulberry32, hash2, smoothstep } from './util.js';

// v1.14 weather: "fair" (today's scattered fair-weather cumulus, nothing else changes), "cloudy" (a broken to
// overcast stratocumulus layer, 2,600–5,500 ft) and "cb" (towering cumulonimbus cells, bases ~2,500 ft, tops
// FL350–FL390 with anvils, rain shafts under them).
//
// Cost model (see CHANGELOG v1.14 / tools/perf/weather-ab.mjs): every cloud puff of a weather is one instance of
// ONE instanced quad (one draw call per weather, whatever the count). The puffs are billboarded in the vertex
// shader and drawn opaque with an ordered-dither cut-out (no alpha blending): no sorting, depth is written, so
// puffs hide what is behind them and the overdraw of the transparent-sprite path is avoided. The stipple at
// the puff edges matches the game's low-resolution, hard-edged look.

const FT = 0.3048;
export const WX = {
  // grey: how far the sky / haze colours go toward grey; sun, hemi: light multipliers; fog: haze distance
  // multiplier; fogGrey: haze colour toward grey; disk: sun disk. [above / clear of the weather, below it]
  fair: null,
  cloudy: { grey: [0.12, 0.62], sun: [0.95, 0.3], hemi: [1, 0.72], fog: [0.85, 0.6], fogGrey: [0.2, 0.5], disk: [1, 0], glow: [1, 0.35], cloudGrey: 0.25 },
  cb: { grey: [0.12, 0.6], sun: [0.88, 0.22], hemi: [0.95, 0.55], fog: [0.8, 0.62], fogGrey: [0.15, 0.45], disk: [1, 0], glow: [1, 0.4], cloudGrey: 0.15 },
};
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
export const CB_BASE = 2500 * FT;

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
// dither seed, shade 0 = cloud base … 1 = top, unused).
function puffMaterial() {
  return cloudStencil(new THREE.ShaderMaterial({
    uniforms: {
      map: { value: puffAtlas() }, uLit: { value: new THREE.Color(1, 1, 1) }, uDark: { value: new THREE.Color(0.4, 0.42, 0.46) },
      uLight: { value: new THREE.Vector3(0, 1, 0) }, uSunK: { value: 1 }, fogColor: { value: new THREE.Color() },
      uFog: { value: new THREE.Vector2(4000, 20000) }, uFade: { value: new THREE.Vector2(20000, 24000) }, uNear: { value: 0.25 },
      uOpacity: { value: CLOUD_ALPHA },
    },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aPuff; attribute vec4 aMisc;
      uniform vec3 uLight; uniform vec2 uFog; uniform vec2 uFade; uniform float uNear;
      varying vec2 vUv; varying float vFog; varying float vFade; varying float vShade; varying vec3 vL; varying float vVar;
      void main(){
        float s = aPuff.w;
        vec4 mv = viewMatrix * vec4(aPuff.xyz, 1.0);
        mv.xy += position.xy * vec2(s * aMisc.x, s);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
        vUv = position.xy * 0.5 + 0.5;
        float d = length(mv.xyz);
        vFog = smoothstep(uFog.x, uFog.y, d);
        // dissolve toward the end of the instance range (no pop), and thin a puff the camera is inside
        vFade = (1.0 - smoothstep(uFade.x, uFade.y, d)) * mix(1.0, smoothstep(0.05 * s, 0.45 * s, d), uNear);
        vShade = aMisc.z;
        vL = normalize(mat3(viewMatrix) * uLight);
        vVar = aMisc.y;
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uLit; uniform vec3 uDark; uniform vec3 fogColor; uniform float uSunK; uniform float uOpacity;
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv; varying float vFog; varying float vFade; varying float vShade; varying vec3 vL; varying float vVar;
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
        float a = smoothstep(0.2, 0.55, texture2D(map, uv).a) * vFade * uOpacity; // hard edge: the stipple is a narrow rim
        float seed = fract(vVar) * 16.0;
        if (a < bayer(gl_FragCoord.xy + floor(vec2(seed, seed * 2.7)))) discard;
        vec2 p = vUv * 2.0 - 1.0;
        vec3 n = normalize(vec3(p.x, p.y, 0.6 + sqrt(max(0.0, 1.0 - dot(p, p)))));
        float lam = max(dot(n, vL), 0.0);
        float k = clamp(vShade * 0.4 + vUv.y * 0.4 + lam * 0.55 * uSunK - 0.18, 0.0, 1.0);
        vec3 c = mix(uDark, uLit, k);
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
  // list: flat array of 8 numbers per puff (x, y, z, size, aspect, variant+seed, shade, 0), drawn front to back
  set(list, cp) {
    let n = Math.min(this.cap, list.length / 8);
    const idx = new Array(list.length / 8);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    const d = (i) => { const o = i * 8, dx = list[o] - cp.x, dy = list[o + 1] - cp.y, dz = list[o + 2] - cp.z; return dx * dx + dy * dy + dz * dz; };
    const dist = idx.map(d);
    idx.sort((a, b) => dist[a] - dist[b]);
    const P = this.puff.array, M = this.misc.array;
    for (let j = 0; j < n; j++) {
      const o = idx[j] * 8, q = j * 4;
      P[q] = list[o]; P[q + 1] = list[o + 1]; P[q + 2] = list[o + 2]; P[q + 3] = list[o + 3];
      M[q] = list[o + 4]; M[q + 1] = list[o + 5]; M[q + 2] = list[o + 6]; M[q + 3] = list[o + 7];
    }
    this.puff.needsUpdate = true; this.misc.needsUpdate = true;
    this.geo.instanceCount = n;
  }
}

// broken-cloud sheet texture (periodic value noise, hard alpha cut like the v1.7 night deck)
function sheetTexture(seed, lo, hi) {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  const rnd = mulberry32(seed);
  const lat = [6, 12, 24, 48].map((g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = rnd(); return { g, a }; });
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

// ===================================================================== cloudy: stratocumulus layer
// A world-anchored grid of puffs (3 km cells out to 24 km: ≤ 1,445 instances, one draw) between 2,600 and
// 5,500 ft, plus two hard-edged sheets: the grey underside at the base (seen from below) and the lit top
// (seen from above). Each sheet faces one way, so only one of them is ever drawn over the screen.
export class CloudyLayer {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.cell = 3000; this.range = 24000; this.per = 5;
    const r = Math.ceil(this.range / this.cell), cells = (2 * r + 1) ** 2;
    this.batch = new PuffBatch(cells * this.per);
    this.batch.mat.uniforms.uNear.value = 0.6;
    this.group.add(this.batch.mesh);
    this.sheets = [[CLOUDY_BASE + 40, Math.PI / 2, 21, 0.3, 0.5, 15000], [CLOUDY_TOP - 250, -Math.PI / 2, 33, 0.47, 0.6, 18000]].map(([y, rx, seed, lo, hi, tile]) => {
      const tex = sheetTexture(seed, lo, hi);
      const mat = cloudStencil(new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.25, fog: true, transparent: true, opacity: CLOUD_ALPHA })); // low cut: the mipmaps average the gaps away at a distance, so the far layer closes up instead of vanishing
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(rx), mat);
      m.frustumCulled = false; m.renderOrder = 2; // after the puffs: a sheet blends over the puffs behind it
      this.group.add(m);
      return { m, tex, y, tile };
    });
    this.key = null;
    scene.add(this.group);
  }
  setTint(lit, dark) {
    const u = this.batch.mat.uniforms;
    u.uLit.value.copy(lit); u.uDark.value.copy(dark);
    this.sheets[0].m.material.color.copy(dark).lerp(lit, 0.18);
    this.sheets[1].m.material.color.copy(lit).lerp(dark, 0.22); // a shade under the puff tops, so the puffs stand out
  }
  update(cp, F, fog, lightDir, sunK) {
    if (!this.group.visible) return;
    const u = this.batch.mat.uniforms;
    u.uFog.value.set(fog.near, fog.far); u.fogColor.value.copy(fog.color); u.uLight.value.copy(lightDir); u.uSunK.value = sunK;
    const R = Math.min(this.range, F);
    u.uFade.value.set(R * 0.8, R);
    const c = this.cell, ix0 = Math.floor(cp.x / c), iz0 = Math.floor(cp.z / c);
    const key = ix0 + ',' + iz0;
    if (key !== this.key) {
      this.key = key;
      const r = Math.ceil(this.range / c), list = [];
      const base = CLOUDY_BASE, thick = CLOUDY_TOP - CLOUDY_BASE;
      for (let iz = iz0 - r; iz <= iz0 + r; iz++) for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
        // broad gaps: a coarse noise over ~5 cells leaves about a quarter of the sky open
        const g = (hash2(Math.floor(ix / 5), Math.floor(iz / 5), 61) + hash2(ix, iz, 62) * 0.6) / 1.6;
        if (g < 0.3) continue;
        const rnd = mulberry32(Math.floor(hash2(ix, iz, 63) * 1e9));
        for (let i = 0; i < this.per; i++) {
          const s = 380 + rnd() * 380; // half-height, m
          const y = base + s * 0.55 + rnd() * (thick - s * 1.2);
          list.push((ix + rnd()) * c, y, (iz + rnd()) * c, s, 1.7 + rnd() * 0.8, Math.floor(rnd() * 4) + rnd() * 0.99, Math.min(1, (y - base) / thick), 0);
        }
      }
      this.batch.set(list, cp);
    }
    const S = Math.max(30000, F * 2.2);
    for (const L of this.sheets) {
      L.m.position.set(cp.x, L.y, cp.z); L.m.scale.set(S, 1, S);
      const k = S / L.tile; L.tex.repeat.set(k, k);
      L.tex.offset.set((cp.x / L.tile - k / 2) % 1, (-cp.z / L.tile - k / 2) % 1);
    }
  }
}

// ===================================================================== cumulonimbus cells
// Cells on a 40 km world grid (about one in three cells has one) plus two placed 20–35 km from each airport of
// the stage, off the runway axis. Each is ~200 big puffs: a flat dark base shelf, a column to ~FL330, an anvil
// spread downwind at FL350–FL390 and an overshooting top. Seen out to 160 km (their own, longer haze); the
// camera's far plane is pushed out while this weather is on. A rain shaft (one instanced cylinder for all cells)
// hangs under each.
function cbPuffs(cx, cz, seed, out) {
  const rnd = mulberry32(seed);
  const base = CB_BASE, top = 33000 * FT, anvil = 35500 * FT;
  const R0 = 3200 + rnd() * 1600, wind = rnd() * Math.PI * 2, wx = Math.cos(wind), wz = Math.sin(wind);
  const push = (x, y, z, s, asp, shade) => out.push(x, y, z, s, asp, Math.floor(rnd() * 4) + rnd() * 0.99, shade, 0);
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
    push(cx + Math.cos(a) * r + wx * dw, anvil + rnd() * 1800, cz + Math.sin(a) * r * 0.75 + wz * dw, 1100 + rnd() * 600, 3.2, 0.75 + rnd() * 0.25);
  }
  for (let i = 0; i < 4; i++) push(cx + wx * 3000 + (rnd() - 0.5) * 2500, 38500 * FT + rnd() * 600, cz + wz * 3000 + (rnd() - 0.5) * 2500, 1200, 1.2, 1);
  return { x: cx, z: cz, R: R0, sx: cx + wx * 3500, sz: cz + wz * 3500 };
}

export class CbField {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.cell = 40000; this.range = 160000; // seen out to 160 km (beyond the FL350 haze of ~135 km)
    this.batch = new PuffBatch(40 * 210);
    this.batch.mat.uniforms.uNear.value = 0.3;
    this.group.add(this.batch.mesh);
    // rain shafts
    const c = document.createElement('canvas'); c.width = 32; c.height = 64;
    const x = c.getContext('2d'); const rnd = mulberry32(77);
    for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.5})`; x.fillRect(Math.floor(rnd() * 32), 0, 1 + Math.floor(rnd() * 2), 64); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.NearestFilter; tex.repeat.set(10, 1);
    this.rainMat = cloudStencil(new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.rainCol = new THREE.Color(0x6a7078); this._c = new THREE.Color();
    this.rain = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 0.8, 1, 14, 1, true).translate(0, 0.5, 0), this.rainMat, 40);
    this.rain.frustumCulled = false; this.rain.count = 0; this.rain.renderOrder = 3;
    this.group.add(this.rain);
    this.anchors = [];
    this.cells = [];
    this.key = null;
    scene.add(this.group);
  }
  // anchors: airports of the stage ({ x, z, heading })
  setAnchors(anchors) {
    this.anchors = [];
    anchors.forEach((ap, k) => {
      const rnd = mulberry32(Math.floor(hash2(Math.round(ap.x / 1000), Math.round(ap.z / 1000), 71) * 1e9));
      let a = rnd() * 360;
      for (let i = 0; i < 2; i++) {
        // off the runway axis by at least 40°, both ends
        for (let t = 0; t < 12; t++) { const off = Math.abs(((a - ap.heading) % 180 + 180) % 180 - 90); if (off < 50) break; a = (a + 37) % 360; }
        const d = 20000 + rnd() * 15000, r = a * Math.PI / 180;
        this.anchors.push({ x: ap.x + Math.sin(r) * d, z: ap.z - Math.cos(r) * d, seed: 1000 + k * 10 + i });
        a = (a + 120 + rnd() * 60) % 360;
      }
    });
    this.key = null;
  }
  setTint(lit, dark) {
    const u = this.batch.mat.uniforms;
    u.uLit.value.copy(lit); u.uDark.value.copy(dark);
    this.rainCol.copy(dark).lerp(lit, 0.15);
  }
  update(cp, fog, lightDir, sunK) {
    if (!this.group.visible) return;
    const u = this.batch.mat.uniforms;
    // their own haze, much longer than the terrain's, so the towers stand out over the horizon
    u.uFog.value.set(Math.max(fog.far * 0.8, 15000), Math.max(fog.far * 2, this.range * 1.1)); u.fogColor.value.copy(fog.color);
    u.uLight.value.copy(lightDir); u.uSunK.value = sunK;
    u.uFade.value.set(this.range * 0.9, this.range);
    // rain shafts: their own haze (the scene fog would hide them beyond ~25 km), per cell
    for (let i = 0; i < this.rain.count; i++) {
      const q = this.cells[i], d = Math.hypot(q.x - cp.x, q.z - cp.z);
      this.rain.setColorAt(i, this._c.copy(this.rainCol).lerp(fog.color, smoothstep(u.uFog.value.x * 0.5, u.uFog.value.y, d)));
    }
    if (this.rain.instanceColor) this.rain.instanceColor.needsUpdate = true;
    const c = this.cell, ix0 = Math.floor(cp.x / c), iz0 = Math.floor(cp.z / c);
    const key = ix0 + ',' + iz0;
    if (key === this.key) return;
    this.key = key;
    const r = Math.ceil(this.range / c), list = [], cells = [];
    const near = (x, z) => Math.hypot(x - cp.x, z - cp.z) < this.range + 15000;
    for (let iz = iz0 - r; iz <= iz0 + r; iz++) for (let ix = ix0 - r; ix <= ix0 + r; ix++) {
      const h = hash2(ix, iz, 81);
      if (h > 0.33) continue;
      const rnd = mulberry32(Math.floor(h * 1e9));
      const x = (ix + 0.2 + rnd() * 0.6) * c, z = (iz + 0.2 + rnd() * 0.6) * c;
      if (!near(x, z) || this.anchors.some((a) => Math.hypot(a.x - x, a.z - z) < 25000)) continue;
      cells.push(cbPuffs(x, z, Math.floor(h * 1e9), list));
    }
    for (const a of this.anchors) if (near(a.x, a.z)) cells.push(cbPuffs(a.x, a.z, a.seed, list));
    this.cells = cells;
    this.batch.set(list, cp);
    const m = new THREE.Matrix4();
    cells.forEach((q, i) => { if (i < 40) this.rain.setMatrixAt(i, m.makeScale(q.R * 1.1, CB_BASE + 600, q.R * 1.1).setPosition(q.x, 0, q.z)); });
    this.rain.count = Math.min(40, cells.length);
    this.rain.instanceMatrix.needsUpdate = true;
  }
  // 0 … 1: how far the camera is in the shade of a cell (under its base or anvil)
  shadeAt(p) {
    let k = 0;
    for (const q of this.cells) {
      const d = Math.min(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(p.x - q.sx, p.z - q.sz));
      k = Math.max(k, 1 - smoothstep(q.R + 2000, q.R + 9000, d));
    }
    return k * (1 - smoothstep(9000, 11000, p.y));
  }
}
