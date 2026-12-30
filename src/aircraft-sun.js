// The sun on the aircraft: a lit and a shaded side, the shadow that wings, tail and engines throw on the aircraft itself,
// and a glint where the skin or the glass mirrors the sun. All of it fades with the sun's strength (none at night, little
// under a grey sky).
// The own shadow: the aircraft is drawn once a frame from the sun into a small map of depths; a point further from the
// sun than the map says lies in shadow. The map is read from view-space positions, whose numbers stay small: world positions
// (hundreds of km) would jitter in the shader.
import * as THREE from 'three';
import { SHADOW, patch as cloudShadowOnGround, stormShade } from './cloudshadow.js';

const N = 1024, LAYER = 5; // map size (8 cm a texel for a 787); the layer of the parts that throw a shadow
const LOOP = 'getDirectionalLightInfo( directionalLight, directLight );';
const HEAD = `
uniform float uSunS, uSunOwn, uSunCb; uniform sampler2D uSunMap; uniform mat4 uSunM; uniform vec2 uSunPx;
float sunLit = 1.0; vec3 sunC = vec3(0.0), sunD = vec3(0.0, 1.0, 0.0);
float ownSun(vec3 p, vec3 n) { // 1 in the sun, 0 in the aircraft's own shadow
  vec3 q = (uSunM * vec4(p + n * uSunPx.y, 1.0)).xyz;
  if (q.x < 0.01 || q.y < 0.01 || q.x > 0.99 || q.y > 0.99) return 1.0;
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 d = texture2D(uSunMap, q.xy + vec2(float(i), float(j)) * uSunPx.x).rg;
    s += step(q.z, d.r + d.g / 255.0);
  }
  return s / 9.0;
}
`;
const END = `#include <lights_fragment_end>
  if (uSunS > 0.0) {
    float nl = dot(normal, sunD);
    // the side turned away, and what lies in shadow, gets less of the sky's light too
    float open = smoothstep(-0.25, 0.6, nl) * (0.35 + 0.65 * sunLit);
    reflectedLight.indirectDiffuse *= 1.0 - uSunS * mix(0.42, 0.06, open);
    // the glint: a small bright spot in a soft halo, stronger on dark glass, none on tyres
    float nh = max(dot(normal, normalize(sunD + geometryViewDir)), 0.0);
    float dark = 1.0 - smoothstep(0.02, 0.2, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
    float gloss = smoothstep(9.0, 22.0, material.specularShininess) * sunLit * smoothstep(0.0, 0.12, nl);
    reflectedLight.directSpecular += sunC * uSunS * gloss * (0.45 * pow(nh, 700.0) + (0.07 + 0.1 * dark) * pow(nh, 60.0));
  }
  if (uSunCb > 0.0) { // under a cumulonimbus
    reflectedLight.directDiffuse *= 1.0 - uSunCb; reflectedLight.directSpecular *= (1.0 - uSunCb) * (1.0 - uSunCb);
    reflectedLight.indirectDiffuse *= (1.0 - ${(SHADOW.sky / SHADOW.dark).toFixed(3)} * uSunCb) * mix(vec3(1.0), vec3(0.9, 0.99, 1.14), uSunCb); // the light left is the blue sky's
  }`;

const none = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
none.needsUpdate = true;
// one strength for every aircraft, the player's and the parked ones
export const SUN_ON = { value: 0 };

function patch(m, own) {
  if (m.userData.sunny || !m.isMeshPhongMaterial) return;
  m.userData.sunny = true;
  cloudShadowOnGround(m); // low down: the map of the clouds' shadows, as on the airport; high up uSunCb
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    Object.assign(sh.uniforms, { uSunS: SUN_ON }, own);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin)
      .replace(LOOP, `${LOOP}
        sunD = directLight.direction; sunC = directLight.color;
        if (uSunS > 0.0 && uSunOwn > 0.5) { sunLit = ownSun(-vViewPosition, normal); directLight.color *= mix(1.0, sunLit, uSunS); }`)
      .replace('#include <lights_fragment_end>', END);
  };
  m.customProgramCacheKey = function () { return `${key.call(this)}-sun`; };
  m.needsUpdate = true;
}

const PARKED = { uSunOwn: { value: 0 }, uSunCb: { value: 0 }, uSunMap: { value: none }, uSunM: { value: new THREE.Matrix4() }, uSunPx: { value: new THREE.Vector2() } };
// parked aircraft: lit side, shaded side and glint, without the own shadow
export function sunOnParked(root) {
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) patch(m, PARKED); });
}

// the shadow on the ground: a plane's material whose opacity is the aircraft as the sun sees it
const GROUND = { uSunMap: { value: none }, uGroundM: { value: new THREE.Matrix4() }, uGroundOn: { value: 0 } };
export function sunShadow(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, GROUND);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uGroundM; varying vec2 vSun;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSun = (uGroundM * vec4(position, 1.0)).xy;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uSunMap; uniform float uGroundOn; varying vec2 vSun;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vSun.x < 0.01 || vSun.y < 0.01 || vSun.x > 0.99 || vSun.y > 0.99) discard;
        float dark = 0.0;
        for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) dark += 1.0 - step(0.999, texture2D(uSunMap, vSun + vec2(float(i), float(j)) * ${(0.9 / N).toFixed(7)}).r);
        diffuseColor.a *= uGroundOn * dark / 25.0;`);
  };
}

export class AircraftSun {
  constructor() {
    this.u = { uSunOwn: { value: 0 }, uSunCb: { value: 0 }, uSunMap: { value: none }, uSunM: { value: new THREE.Matrix4() }, uSunPx: { value: new THREE.Vector2() } };
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.cam.layers.set(LAYER);
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.overrideMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: 'varying float vD; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); vD = -(modelViewMatrix * vec4(position, 1.0)).z; }',
      fragmentShader: 'uniform float uDeep; varying float vD; void main(){ float d = clamp(vD / uDeep, 0.0, 0.9999) * 255.0; gl_FragColor = vec4(floor(d) / 255.0, fract(d), 0.0, 1.0); }',
      uniforms: { uDeep: { value: 1 } }
    });
  }

  // call once on a freshly built model
  attach(model) {
    const box = new THREE.Box3(), b = new THREE.Box3(), inv = new THREE.Matrix4();
    model.root.updateMatrixWorld(true);
    inv.copy(model.root.matrixWorld).invert();
    model.root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = [].concat(o.material);
      for (const m of mats) patch(m, this.u);
      if (mats.some((m) => m.transparent || !m.isMeshPhongMaterial)) return;
      o.layers.enable(LAYER);
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(inv));
    });
    this.mid = box.getCenter(new THREE.Vector3());
    this.R = box.getSize(new THREE.Vector3()).length() / 2 + 0.5;
    this.root = model.root;
  }

  // before the scene is drawn; the camera and the aircraft stand where this frame shows them
  render(r, camera, world, ground) {
    const up = THREE.MathUtils.smoothstep(world.sunElev, 0, 5);
    SUN_ON.value = up * Math.min(1, world.sun.intensity / 2) * (1 - 0.8 * (world.sunVeil || 0));
    // the storm clouds between the aircraft and the sun; low down the map has them already
    const cloudy = world.cloudy, cb = up > 0 && this.root && cloudy && cloudy.group.visible ? SHADOW.dark * up * stormShade(this.root.position, cloudy.cells, world.lightDir) : 0;
    this.u.uSunCb.value = cb * THREE.MathUtils.smoothstep(this.root ? this.root.position.y : 0, 2600, 6000);
    const on = SUN_ON.value > 0.02 && this.root && this.root.visible;
    this.u.uSunOwn.value = on ? 1 : 0;
    GROUND.uGroundOn.value = on ? up * (1 - cb) : 0;
    if (!on) return;
    this.rt = this.rt || new THREE.WebGLRenderTarget(N, N, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const { cam, R, u, scene } = this, c = (this._c = this._c || new THREE.Vector3()).copy(this.mid).applyMatrix4(this.root.matrixWorld);
    Object.assign(cam, { left: -R, right: R, top: R, bottom: -R, near: 0, far: 2 * R });
    cam.updateProjectionMatrix();
    cam.position.copy(c).addScaledVector(world.lightDir, R);
    cam.up.set(0, Math.abs(world.lightDir.y) > 0.9 ? 0 : 1, Math.abs(world.lightDir.y) > 0.9 ? 1 : 0);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    scene.overrideMaterial.uniforms.uDeep.value = 2 * R;
    scene.children = [this.root]; // drawn from here too, without leaving the game's scene
    const old = r.getRenderTarget(), col = r.getClearColor(this._k || (this._k = new THREE.Color())), a = r.getClearAlpha();
    r.setClearColor(0xffffff, 1);
    r.setRenderTarget(this.rt);
    r.render(scene, cam);
    r.setRenderTarget(old);
    r.setClearColor(col, a);
    scene.children = [];
    // view space -> map (x, y in 0..1, z = distance from the sun's side in 0..1, a little nearer than it is: no speckles)
    const s = 0.5 / R;
    camera.updateMatrixWorld();
    u.uSunM.value.set(s, 0, 0, 0.5, 0, s, 0, 0.5, 0, 0, -s, -0.06 * s, 0, 0, 0, 1).multiply(cam.matrixWorldInverse).multiply(camera.matrixWorld);
    if (ground && ground.visible) {
      ground.updateMatrixWorld();
      GROUND.uGroundM.value.set(s, 0, 0, 0.5, 0, s, 0, 0.5, 0, 0, 0, 0, 0, 0, 0, 1).multiply(cam.matrixWorldInverse).multiply(ground.matrixWorld);
    }
    u.uSunMap.value = GROUND.uSunMap.value = this.rt.texture;
    u.uSunPx.value.set(1 / N, 0.06 + 2 * R / N);
  }
}
