import * as THREE from 'three';
import { isWideBody } from './config.js';
import { horizonDip } from './cumulonimbus.js';
import { FT, NM, clamp, lerp } from './util.js';

// Contrails behind the jet engines, drawn only in the rear view (B held). One fixed set of puffs for the whole game, made
// at the first look back: the shader places them along the path flown, so nothing is created or uploaded per puff later.
// Each puff widens, thins and changes shape on its way back. The path is a ring of points, kept up to date all the time.
const PUFFS = 160; // per engine
const POINTS = 32, GAP = 260; // m between the points of the path: 4.3 NM
const LOW = 26000 * FT, HIGH = 36000 * FT; // none below LOW; the longest from HIGH up
// length at LOW and at HIGH, and how wide it grows
const NARROW_BODY = { short: 1.2 * NM, long: 2.4 * NM, width: 1 }, WIDE_BODY = { short: 2.5 * NM, long: 4.2 * NM, width: 1.6 };
const JUMP = 3000; // m in one frame: the aircraft was placed there, it did not fly
const SINK = 0.008; // of the distance behind: the wake pushes the trail down
const WHITE = new THREE.Color(1, 1, 1);
const CYCLE = 4096; // puffs until their numbers start again

const VERTEX = `#include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec2 aPuff; // number, engine
  uniform vec3 uPath[${POINTS}]; uniform vec3 uEngine[3]; uniform vec3 uRight;
  uniform float uFirst; uniform float uLength; uniform float uWidth; uniform float uStart; uniform float uFlow;
  varying vec2 vP; varying float vSeed; varying float vAge; varying float vAlpha;
  float rnd(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
  void main(){
    float id = mod(aPuff.x - floor(uFlow) + ${CYCLE}.0, ${CYCLE}.0) + aPuff.y * 37.0;
    float u = (aPuff.x + fract(uFlow)) / ${PUFFS}.0, s = uStart + u * u * uLength;
    float k = s < uFirst ? s / uFirst : min(1.0 + (s - uFirst) / ${GAP}.0, ${POINTS - 1}.0 - 0.001);
    int i = int(k);
    vec3 a = uPath[i], b = uPath[i + 1], back = normalize(b - a);
    vec3 side = normalize(mix(uRight, normalize(vec3(-back.z, 0.0, back.x)) * sign(dot(vec3(-back.z, 0.0, back.x), uRight)), smoothstep(0.0, 400.0, s)));
    vec3 e = uEngine[int(aPuff.y)];
    float r = (0.9 + 0.05 * pow(s, 0.84)) * uWidth;
    vec3 wander = vec3(rnd(id) - 0.5, rnd(id + 0.31) - 0.5, 0.0) * r * (0.5 + u) + vec3(sin(id * 0.196 + aPuff.y), 0.6 * sin(id * 0.147 + 2.0 * aPuff.y), 0.0) * 0.012 * s;
    vec3 c = mix(a, b, fract(k)) + side * (e.x + wander.x) + vec3(0.0, e.y + wander.y - s * ${SINK}, 0.0);
    r *= 0.75 + 0.6 * rnd(id + 0.57);
    vec4 mv = modelViewMatrix * vec4(c, 1.0);
    float t = 6.283 * rnd(id + 0.77);
    mv.xy += mat2(cos(t), sin(t), -sin(t), cos(t)) * position.xy * r;
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
    vP = mat2(cos(t), sin(t), -sin(t), cos(t)) * position.xy; vSeed = rnd(id + 0.13) * 40.0; vAge = u;
    vAlpha = smoothstep(0.0, 0.035, u) * (1.0 - smoothstep(0.15 + 0.5 * rnd(id + 0.91), 1.0, u)) * mix(0.62, 0.02, pow(u, 0.36));
  }`;

const FRAGMENT = `#include <logdepthbuf_pars_fragment>
  uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uSun; uniform float uOpacity;
  varying vec2 vP; varying float vSeed; varying float vAge; varying float vAlpha;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
  void main(){
    #include <logdepthbuf_fragment>
    vec2 q = vP * 2.0 + vSeed + vAge * 5.0;
    float n = noise(q) * 0.65 + noise(q * 2.7 + 9.0) * 0.35, d = length(vP) + (0.5 - n) * 0.9;
    float a = vAlpha * uOpacity * (1.0 - smoothstep(0.15, mix(0.8, 0.95, vAge), d)) * (1.0 - smoothstep(0.8, 1.0, length(vP)));
    if (a < 0.004) discard;
    vec3 normal = normalize(vec3(vP, 0.7));
    gl_FragColor = vec4(mix(uShade, uLit, clamp(0.55 + 0.45 * dot(normal, uSun) + 0.35 * (n - 0.5), 0.0, 1.0)), a);
    #include <colorspace_fragment>
  }`;

function puffGeometry(engines) {
  const g = new THREE.InstancedBufferGeometry(), n = PUFFS * engines, a = new Float32Array(n * 2);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  // the farthest first, so that nearer puffs are drawn over them
  for (let i = 0; i < n; i++) {
    a[2 * i] = PUFFS - 1 - Math.floor(i / engines);
    a[2 * i + 1] = i % engines;
  }
  g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(a, 2));
  g.instanceCount = n;
  return g;
}

export class Contrail {
  constructor(scene) {
    this.scene = scene;
    this.mesh = null;
    this.path = new Float64Array(POINTS * 3); // world metres, a ring; `head` is the newest
    this.head = 0;
    this.since = 0; // m flown since the newest point
    this.flow = 0;
    this.last = null;
    this.sun = new THREE.Color();
  }

  // m of trail at this height, 0 where the air is too warm; it breathes a little as the aircraft flies on
  length(y, { short, long }) {
    if (y < LOW) return 0;
    const k = clamp((y - LOW) / (HIGH - LOW), 0, 1);
    return clamp(lerp(short, long, k) * (1 + 0.12 * Math.sin(this.flow * Math.PI / 256)), short, long);
  }

  record(ac) {
    const p = this.last;
    if (!p) return this.straight(ac);
    const dx = ac.x - p.x, dy = ac.y - p.y, dz = ac.z - p.z, d = Math.hypot(dx, dy, dz);
    if (d > JUMP) return this.straight(ac);
    if (!d) return;
    for (let at = GAP - this.since; at <= d; at += GAP) {
      this.head = (this.head + 1) % POINTS;
      this.path.set([p.x + dx * at / d, p.y + dy * at / d, p.z + dz * at / d], this.head * 3);
    }
    this.since = (this.since + d) % GAP;
    this.flow = (this.flow + d / 56) % CYCLE; // at this rate the far puffs stand still in the air
    p.x = ac.x;
    p.y = ac.y;
    p.z = ac.z;
  }

  // no path known yet: a level line straight back
  straight(ac) {
    this.last = { x: ac.x, y: ac.y, z: ac.z };
    this.since = this.head = 0;
    for (let i = 0; i < POINTS; i++)
      this.path.set([ac.x - Math.sin(ac.psi) * GAP * i, ac.y, ac.z + Math.cos(ac.psi) * GAP * i], ((POINTS - i) % POINTS) * 3);
  }

  build() {
    const vectors = (n) => Array.from({ length: n }, () => new THREE.Vector3());
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: {
        uPath: { value: vectors(POINTS) }, uEngine: { value: vectors(3) }, uRight: { value: new THREE.Vector3() },
        uFirst: { value: GAP }, uLength: { value: 1 }, uWidth: { value: 1 }, uStart: { value: 20 }, uFlow: { value: 0 },
        uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() },
        uOpacity: { value: 1 }
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false
    }));
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  fit(spec, model) {
    if (this.fitted === model) return;
    this.fitted = model;
    const engines = spec.engines, x = spec.geo.engX, R = model.frame.fusR, E = this.mesh.material.uniforms.uEngine.value;
    E[0].set(-x, -0.5 * R, 0);
    E[1].set(x, -0.5 * R, 0);
    E[2].set(0, 1.5 * R, 0); // the third one is in the tail
    this.mesh.geometry.dispose();
    this.mesh.geometry = puffGeometry(engines);
  }

  // every frame of the flight; `rear`: the rear view is on
  step({ ac, spec, model, world, camera }, rear) {
    this.record(ac);
    const size = isWideBody(spec) ? WIDE_BODY : NARROW_BODY;
    const length = rear && spec.engineFamily !== 'prop' ? this.length(ac.y, size) : 0;
    if (this.mesh) this.mesh.visible = length > 0;
    if (!length) return;
    if (!this.mesh) this.build();
    this.fit(spec, model);
    const U = this.mesh.material.uniforms, P = U.uPath.value;
    this.mesh.position.set(ac.x, ac.y, ac.z);
    P[0].set(0, 0, 0);
    for (let i = 1; i < POINTS; i++) {
      const o = ((this.head - i + 1 + POINTS) % POINTS) * 3;
      P[i].set(this.path[o] - ac.x, this.path[o + 1] - ac.y, this.path[o + 2] - ac.z);
    }
    U.uFirst.value = Math.max(this.since, 1);
    U.uRight.value.set(Math.cos(ac.psi), 0, Math.sin(ac.psi));
    U.uLength.value = length;
    U.uWidth.value = size.width;
    U.uStart.value = 0.3 * spec.length;
    U.uFlow.value = this.flow;
    U.uOpacity.value = clamp((ac.y - LOW) / (1500 * FT), 0, 1);
    const L = world.cbLight(), day = clamp((L.elev + horizonDip(ac.y)) / 1.5 + 0.3, 0, 1); // this high the sun sets later
    const sun = this.sun.copy(L.sun).lerp(WHITE, 0.85 * clamp((L.elev - 4) / 14, 0, 1)); // ice: pure white by day, gold with the sun low
    U.uShade.value.copy(L.ambTop).lerp(sun, 0.62 * day);
    U.uLit.value.copy(L.ambTop).multiplyScalar(0.4).add(L.moon).lerp(sun, day);
    U.uSun.value.copy(L.dir).transformDirection(camera.matrixWorldInverse);
  }
}
