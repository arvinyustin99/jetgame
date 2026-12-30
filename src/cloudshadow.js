import * as THREE from 'three';
import { smoothstep } from './util.js';
import { CU, CU_SHAPE } from './cufields.js';
import { CB, CB_MAX, cbReach } from './cumulonimbus.js';

// the shadows of the cumulonimbus and of the congestus / radiatus fields on the ground (Cloudy, by day).
// One map from above, 205 km square round the camera, holds how much of the sun each place at sea level loses: every texel looks up along
// the sun's direction and asks each cloud for its outline at its own height. R: the fields, G: the towers. Only the overall shape counts,
// and the higher the part of the cloud, the wider and vaguer its edge (SOFT). It is drawn again only when the camera has moved 3 km or
// the sun or the clouds changed. Everything lit in the world layer (ground, sea, buildings, trees, airports) reads it: a point above sea level
// slides along the sun's direction to its place on the map. It takes most of the sun's light and a part of the sky's.
const N = 512, M = 400, SIZE = N * M, STEP = 8 * M; // texels, metres a texel
const SOFT = [150, 0.16]; // half width of an edge (m): 150 + 16 % of the height, so 0.35 km for the fields, 0.5-2.5 km for a tower from base to top
export const SHADOW = { dark: 0.88, sky: 0.38 }; // share of the sun's light lost in the middle, and of the sky's light (a big cloud hides much of the sky too)

const uni = {
  uCsMap: { value: null },
  uCsAt: { value: new THREE.Vector3() },
  uCsSun: { value: new THREE.Vector2() },
  uCsK: { value: 0 }
};
const done = new WeakSet();
// let the lit materials of an object receive the shadows
export function receiveCloudShadow(obj) {
  obj.traverse((o) => {
    for (const m of [].concat(o.material || [])) patch(m);
  });
}
export function patch(m) {
  if (!(m.isMeshLambertMaterial || m.isMeshPhongMaterial) || done.has(m)) return;
  done.add(m);
  // three.js names a program by the text of onBeforeCompile, which would now be the same for all: name the edit inside instead
  const prev = m.onBeforeCompile,
    key = Object.hasOwn(m, 'customProgramCacheKey') ? m.customProgramCacheKey.bind(m) : () => prev.toString();
  m.onBeforeCompile = function (sh, r) {
    prev.call(m, sh, r);
    Object.assign(sh.uniforms, uni);
    sh.fragmentShader = 'uniform sampler2D uCsMap; uniform vec3 uCsAt; uniform vec2 uCsSun; uniform float uCsK;\n'
      + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (uCsK > 0.0) { // uCsAt: the camera from the middle of the map (x, height, z)
        vec3 cs = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz + uCsAt; vec2 cq = abs(cs.xz - uCsSun * cs.y) / ${(SIZE / 2).toFixed(1)};
        if (max(cq.x, cq.y) < 1.0) {
          vec2 c = texture2D(uCsMap, (cs.xz - uCsSun * cs.y) / ${SIZE.toFixed(1)} + 0.5).rg * (1.0 - smoothstep(vec2(1000.0, 2600.0), vec2(1900.0, 6000.0), cs.yy)); // none on ground above the cloud
          float l = 1.0 - uCsK * (1.0 - (1.0 - c.r) * (1.0 - c.g)) * (1.0 - smoothstep(0.85, 1.0, max(cq.x, cq.y)));
          reflectedLight.directDiffuse *= l; reflectedLight.directSpecular *= l * l; reflectedLight.indirectDiffuse *= 1.0 - ${(SHADOW.sky / SHADOW.dark).toFixed(3)} * (1.0 - l);
        }
      }`);
  };
  m.customProgramCacheKey = () => key() + '|cloudshadow';
  m.needsUpdate = true;
}

const FRAG = `precision highp float; layout(location = 0) out vec4 oCol; in vec2 vUv;
  ${CU_SHAPE}
  uniform sampler2D tTow; uniform int uN; uniform vec2 uS; uniform float uField;
  vec4 V(int i, int k) { return texelFetch(tTow, ivec2(k, i), 0); }
  float soft(float h) { return ${SOFT[0].toFixed(1)} + ${SOFT[1]} * h; }
  float disc(float d, float r, float h) { float w = min(soft(h), r * 0.8); return 1.0 - smoothstep(r - w, r + w, d); }
  float field(vec2 p) { return smoothstep(0.02, 0.2, surf(p, 1.0).z); }
  void main() {
    vec2 g = (vUv - 0.5) * ${SIZE.toFixed(1)}; float f = 0.0, s = 0.0;
    if (uField > 0.0) { vec2 p = g + uS * ${(CU.base + 300).toFixed(1)}; f = 0.2 * (field(p) + field(p + vec2(330.0, 120.0)) + field(p + vec2(-120.0, 330.0)) + field(p - vec2(330.0, 120.0)) + field(p - vec2(-120.0, 330.0))); }
    float len = length(uS);
    for (int i = 0; i < uN && s < 0.995; i++) {
      vec4 A = V(i, 0), B = V(i, 1), C = V(i, 2), D = V(i, 3); // A: foot, base, top; B: radius, anvil radius, wind; C: middle and radius of its circle, lean; D: widths, anvil's middle downwind
      if (length(g + uS * (A.z + A.w) * 0.5 - C.xy) > C.z + len * (A.w - A.z) * 0.5 + 2500.0) continue;
      vec4 E = V(i, 4), F = V(i, 5); // turrets: x, z, radius, top
      for (int k = 0; k <= 10; k++) {
        float t = float(k) / 10.0, h = mix(A.z, A.w, t); vec2 q = g + uS * h - A.xy, a = q - B.zw * C.w * t * t;
        float r = B.x * (t < 0.5 ? mix(D.x, D.y, t * 2.0) : mix(D.y, D.z, t * 2.0 - 1.0)); if (k == 10) r *= 0.6;
        s = max(s, disc(length(a), r, h));
        if (h < E.w) s = max(s, disc(length(a - E.xy), E.z, h));
        if (h < F.w) s = max(s, disc(length(a - F.xy), F.z, h));
      }
      vec4 G = V(i, 6); if (G.w > 0.0) s = max(s, 0.9 * disc(length(g + uS * (G.w + 800.0) - A.xy), G.z, G.w + 3000.0)); // the congestus round its foot
      if (B.y > 0.0) { float h = G.x; vec2 q = g + uS * h - A.xy - B.zw * D.w; q = vec2(dot(q, B.zw), dot(q, vec2(-B.w, B.z)) / G.y); s = max(s, disc(length(q), B.y * 0.96, h)); }
    }
    oCol = vec4(f, s, 0.0, 1.0);
  }`;

// How much of the sun the cumulonimbus take from one point high up (the aircraft), 0..1: the same outlines as in FRAG, along the sun's
// ray above the point only. Below the anvil it is dark, above it the sun shines. s: the sun's slope (x / y, z / y).
export function stormShade(p, cells, dir) {
  const y = Math.max(dir.y, 0.12), sx = dir.x / y, sz = dir.z / y;
  let s = 0;
  const disc = (d, r, h, k = 1) => {
    const w = Math.min(SOFT[0] + SOFT[1] * (h - p.y), r * 0.8);
    s = Math.max(s, k * (1 - smoothstep(r - w, r + w, d)));
  };
  for (const q of cells) {
    const top = Math.max(q.top, q.anvTop);
    if (p.y > top || Math.hypot(p.x - q.x, p.z - q.z) > cbReach(q) + Math.hypot(sx, sz) * (top - p.y) + 6000) continue;
    for (let k = 0; k <= 10; k++) {
      const t = k / 10, h = q.base + (q.top - q.base) * t;
      if (h < p.y) continue;
      const x = p.x + sx * (h - p.y) - q.x - q.wx * q.lean * t * t, z = p.z + sz * (h - p.y) - q.z - q.wz * q.lean * t * t, w = q.prof;
      disc(Math.hypot(x, z), q.R * (t < 0.5 ? w[0] + (w[1] - w[0]) * 2 * t : w[1] + (w[2] - w[1]) * (2 * t - 1)) * (k === 10 ? 0.6 : 1), h);
      for (const u of q.turrets) if (h < u[3]) disc(Math.hypot(x - u[0], z - u[1]), u[2], h);
    }
    const mid = (q.anvBase + q.anvTop) / 2, h = Math.max(mid, p.y); // inside the anvil: less and less cloud above
    if (q.Ra && p.y < q.anvTop) {
      const x = p.x + sx * (h - p.y) - q.x - q.wx * q.anvAt, z = p.z + sz * (h - p.y) - q.z - q.wz * q.anvAt;
      disc(Math.hypot(x * q.wx + z * q.wz, (z * q.wx - x * q.wz) / q.asp), q.Ra * 0.96, h, Math.min(1, (q.anvTop - p.y) / (q.anvTop - mid)));
    }
  }
  return s;
}

export class CloudShadow {
  constructor() {
    this.tow = new Float32Array(CB_MAX * 8 * 4);
    this.tex = new THREE.DataTexture(this.tow, 8, CB_MAX, THREE.RGBAFormat, THREE.FloatType);
    const v2 = () => ({ value: new THREE.Vector2() });
    this.u = {
      tTow: { value: this.tex },
      uN: { value: 0 },
      uS: v2(),
      uField: { value: 0 },
      uMO: v2(),
      uO1: v2(),
      uO2: v2(),
      uO3: v2(),
      uRow: { value: 0 },
      uPix: { value: M }
    };
    this.key = null;
    this.draws = 0;
    this.at = new THREE.Vector2();
    this.s = new THREE.Vector2();
  }
  off() {
    uni.uCsK.value = 0;
    this.key = null;
  }
  // cells: the towers; fields: CuFields; dir: toward the sun; elev: its height (deg); cp: the camera
  render(r, cp, cells, fields, dir, elev) {
    const K = uni.uCsK.value = SHADOW.dark * smoothstep(3, 9, elev);
    if (K <= 0) return;
    const x = Math.round(cp.x / STEP) * STEP,
      z = Math.round(cp.z / STEP) * STEP,
      y = Math.max(dir.y, 0.12),
      sx = dir.x / y,
      sz = dir.z / y;
    uni.uCsAt.value.set(cp.x - this.at.x, cp.y, cp.z - this.at.y);
    if (this.key === fields.key
      && this.cells === cells
      && x === this.at.x
      && z === this.at.y
      && Math.hypot(sx - this.s.x, sz - this.s.y) < 0.004 * (1 + sx * sx + sz * sz)
      && this.cover === Math.round(fields.cover * 50)
      && this.seed === fields.seed)
      return;
    this.key = fields.key;
    this.cover = Math.round(fields.cover * 50);
    this.cells = cells;
    this.seed = fields.seed;
    this.at.set(x, z);
    this.s.set(sx, sz);
    this.draws++;
    uni.uCsAt.value.set(cp.x - x, cp.y, cp.z - z);
    uni.uCsSun.value.copy(this.s);
    const D = this.tow, u = this.u;
    cells.forEach((q, i) => {
      const t = (k) =>
        q.turrets[k] ? [q.turrets[k][0], q.turrets[k][1], q.turrets[k][2], q.turrets[k][3]] : [0, 0, 1, -1e6];
      D.set(
        [
          q.x - x,
          q.z - z,
          q.base,
          q.top,
          q.R,
          q.Ra,
          q.wx,
          q.wz,
          q.sx - x,
          q.sz - z,
          cbReach(q),
          q.lean,
          ...q.prof,
          q.anvAt,
          ...t(0),
          ...t(1),
          (q.anvBase + q.anvTop) / 2,
          q.asp,
          q.foot + 0.6 * CB.collar.out,
          q.cu
        ],
        i * 32
      );
    });
    this.tex.needsUpdate = true;
    u.uN.value = cells.length;
    u.uS.value.copy(this.s);
    u.uField.value = fields.any && fields.show ? 1 : 0;
    if (u.uField.value) fields.bake();
    fields.origin(u, x, z);
    if (!this.rt) {
      Object.assign(u, { tMap: fields.u.tMap, tCu: fields.u.tCu, tCuI: fields.u.tCuI, uCov: fields.u.uCov, tLobe: fields.u.tLobe, uW: fields.u.uW });
      this.rt = new THREE.WebGLRenderTarget(N, N, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false
      });
      uni.uCsMap.value = this.rt.texture;
      this.pass = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        depthTest: false,
        depthWrite: false,
        uniforms: u,
        vertexShader: 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: FRAG
      }));
      this.pass.frustumCulled = false;
      this.scene = new THREE.Scene();
      this.scene.add(this.pass);
      this.cam = new THREE.Camera();
    }
    const old = r.getRenderTarget();
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.setRenderTarget(old);
  }
}
