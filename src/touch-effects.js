import * as THREE from 'three';
import { DEG, KT, clamp } from './util.js';

// tyre smoke when the wheels touch the runway, and sparks while the tail scrapes it. Both come from the
// aircraft's own state alone (on the ground or not, pitch, speed), so the landing replay and its video show them too.
//   smoke: a burst at each main wheel as it spins up, more with the sink rate; a small puff as the nose wheel comes down
//   sparks: for as long as the pitch on the ground is beyond the type's tail-strike pitch (half a second at least)
const SMOKE = 96, SPARKS = 600, G = 9.81;
const _d = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const rnd = (a, b) => a + Math.random() * (b - a);

function blob(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [k, col] of stops) g.addColorStop(k, col);
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class TouchEffects {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const tex = blob([
      [0, 'rgba(255,255,255,1)'],
      [0.5, 'rgba(255,255,255,0.62)'],
      [1, 'rgba(255,255,255,0)']
    ]);
    this.smoke = Array.from({ length: SMOKE }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        rotation: rnd(0, 6.28)
      }));
      s.visible = false;
      this.group.add(s);
      return { s, life: 0, max: 1, v: new THREE.Vector3(), size: 1, a: 1 };
    });
    // sparks: thin glowing strips along their own flight, turned to the camera
    this.pos = new Float32Array(SPARKS * 18);
    this.col = new Float32Array(SPARKS * 18);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.strips = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false
    }));
    this.strips.frustumCulled = false;
    this.group.add(this.strips);
    this.sparks = Array.from({ length: SPARKS }, () => ({
      life: 0,
      max: 0,
      p: new THREE.Vector3(),
      v: new THREE.Vector3()
    }));
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: blob([[0, 'rgba(255,240,200,1)'], [0.25, 'rgba(255,170,60,0.7)'], [1, 'rgba(255,90,10,0)']]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false
    }));
    this.group.add(this.glow);
    this.clear();
  }

  clear() {
    this.prev = null;
    this.burst = 0;
    this.strength = 0;
    this.noseDown = true;
    this.scrape = 0;
    this.live = false;
    for (const q of this.smoke) {
      q.life = 0;
      q.s.visible = false;
    }
    for (const q of this.sparks) q.max = 0;
    this.glow.visible = false;
    this.group.visible = false;
  }

  puff(x, y, z, vx, vz, k, r) {
    const q = this.smoke.reduce((a, b) => (b.life < a.life ? b : a)); // a free one, or the one nearest its end
    q.max = q.life = rnd(1.8, 3.4);
    q.size = r * rnd(0.9, 1.5);
    q.a = Math.min(1, 0.75 * k);
    q.s.position.set(x, y + 0.4 * r, z);
    q.v.set(vx * rnd(0.05, 0.22) + rnd(-1, 1), rnd(0.6, 2) * r, vz * rnd(0.05, 0.22) + rnd(-1, 1));
    q.s.visible = true;
  }
  spark(x, y, z, vx, vz) {
    const q = this.sparks.find((s) => s.max <= 0);
    if (!q) return;
    q.max = q.life = rnd(0.4, 1.2);
    const k = rnd(0.4, 0.95);
    q.p.set(x, y, z);
    q.v.set(vx * k + rnd(-3.5, 3.5), rnd(0.5, 6.5), vz * k + rnd(-3.5, 3.5));
  }

  // t: flight or replay time (s), which may stand still or jump; light: daylight 0..1
  step(ac, spec, t, camera, light) {
    const P = this.prev, dt = P ? t - P.t : 0;
    if (P && (dt < 0 || dt > 0.5) || ac.crashed) {
      this.clear();
      if (ac.crashed) return;
    }
    const now = { t, x: ac.x, y: ac.y, z: ac.z, ground: ac.onGround };
    if (!P || !this.prev) {
      this.prev = now;
      this.noseDown = ac.onGround;
      return;
    }
    if (dt <= 0) {
      if (this.live) this.drawSparks(camera);
      return;
    }
    this.prev = now;
    const fx = Math.sin(ac.psi), fz = -Math.cos(ac.psi), rx = -fz, rz = fx, vx = ac.V * fx, vz = ac.V * fz;
    const gy = ac.y - spec.cgHeight,
      wb = spec.wheelbase || 15,
      aft = 0.06 * wb,
      half = (spec.geo && spec.geo.track) || 0.085 * spec.span; // wheels as in Game.wheelLights
    const r = clamp(((spec.geo && spec.geo.wheelR) || 0.57) / 0.57, 0.6, 1.3),
      fast = clamp((ac.V - 15) / 45, 0, 1);
    if (!P.ground && ac.onGround) {
      this.strength = fast * clamp(0.7 + Math.max(0, (P.y - ac.y) / dt) / 5, 0.7, 1.1);
      this.burst = 0.3 + 0.25 * this.strength;
      this.noseDown = ac.theta < 0.8 * DEG;
    }
    const at = (ahead, right, k) =>
      [P.x + (ac.x - P.x) * k + fx * ahead + rx * right, P.z + (ac.z - P.z) * k + fz * ahead + rz * right];
    if (this.burst > 0 && ac.onGround) {
      for (const side of [-half, half])
        for (let i = 0, n = Math.max(1, Math.round(dt * 90)); i < n; i++) {
          const [x, z] = at(-aft, side + rnd(-0.4, 0.4) * r, Math.random());
          this.puff(x, gy, z, vx, vz, this.strength, r);
        }
      this.burst -= dt;
    }
    if (!this.noseDown && ac.onGround && ac.theta < 0.5 * DEG) {
      this.noseDown = true;
      for (let i = 0; i < 4; i++) {
        const [x, z] = at(wb - aft, rnd(-0.3, 0.3), Math.random());
        this.puff(x, gy, z, vx, vz, 0.5 * fast, 0.7 * r);
      }
    }
    if (ac.onGround && ac.theta > spec.tailstrikePitch * DEG && ac.V > 20 * KT)
      this.scrape = Math.max(this.scrape, 0.5);
    this.glow.visible = this.scrape > 0 && ac.onGround;
    if (this.glow.visible) {
      const back = -0.36 * spec.length;
      for (let i = 0, n = Math.round(dt * 620); i < n; i++) {
        const [x, z] = at(back, rnd(-0.35, 0.35), Math.random());
        this.spark(x, gy + 0.08, z, vx, vz);
      }
      const [x, z] = at(back, 0, 1);
      this.glow.position.set(x - fx * 1.5, gy + 0.5, z - fz * 1.5);
      this.glow.scale.setScalar(rnd(2.5, 5));
      this.scrape -= dt;
    }
    let n = 0;
    _c.setScalar(clamp(light, 0.16, 0.95));
    for (const q of this.smoke) {
      if (q.life <= 0) continue;
      q.life -= dt;
      if (q.life <= 0) {
        q.s.visible = false;
        continue;
      }
      n++;
      const u = 1 - q.life / q.max, drag = Math.exp(-dt * 1.6);
      q.v.x *= drag;
      q.v.z *= drag;
      q.v.y *= Math.exp(-dt * 0.8);
      q.s.position.addScaledVector(q.v, dt);
      q.s.scale.setScalar(q.size * (1.6 + 6 * Math.sqrt(u)));
      q.s.material.opacity = q.a * Math.min(1, u * 20) * Math.pow(1 - u, 1.4);
      q.s.material.color.copy(_c);
    }
    for (const q of this.sparks) {
      if (q.max <= 0) continue;
      q.life -= dt;
      if (q.life <= 0) {
        q.max = 0;
        continue;
      }
      n++;
      q.v.y -= G * dt;
      q.p.addScaledVector(q.v, dt);
      if (q.p.y < gy + 0.03 && q.v.y < 0) {
        q.p.y = gy + 0.03;
        q.v.y *= -0.4;
        q.v.x *= 0.7;
        q.v.z *= 0.7;
      }
    }
    this.live = n > 0;
    this.group.visible = this.live || this.glow.visible;
    if (this.group.visible) this.drawSparks(camera);
  }

  drawSparks(camera) {
    const P = this.pos, C = this.col, cam = camera.position;
    let o = 0;
    for (const q of this.sparks) {
      if (q.max <= 0) continue;
      const k = q.life / q.max;
      _d.copy(q.v).multiplyScalar(0.05); // the strip: 0.05 s of flight
      _s.copy(cam).sub(q.p);
      const w = Math.max(0.07, _s.length() * 0.002);
      _s.cross(_d).normalize().multiplyScalar(w);
      const a = [q.p.x + _s.x, q.p.y + _s.y, q.p.z + _s.z],
        b = [q.p.x - _s.x, q.p.y - _s.y, q.p.z - _s.z],
        e = [q.p.x - _d.x, q.p.y - _d.y, q.p.z - _d.z];
      const ox = this.strips.position; // drawn from the first spark's place: world metres are too coarse for 32-bit numbers
      if (!o) ox.copy(q.p);
      for (const v of [a, b, e]) {
        P[o] = v[0] - ox.x;
        P[o + 1] = v[1] - ox.y;
        P[o + 2] = v[2] - ox.z;
        const f = v === e ? 0 : Math.min(1, 1.6 * k);
        C[o] = f;
        C[o + 1] = f * (0.35 + 0.55 * k);
        C[o + 2] = f * 0.6 * k * k;
        o += 3;
      }
    }
    const g = this.strips.geometry;
    this.strips.visible = o > 0;
    g.setDrawRange(0, o / 3);
    if (o) {
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
    }
  }
}
