// The camera shakes slightly inside thick cloud: cumulonimbus with its collar, and the fields of congestus and radiatus.
// And faintly in reverse thrust, like thick cloud, with the push of the reversers (flight.js reverseForce).
import * as THREE from 'three';
import { clamp, smoothstep, DEG } from './util.js';
import { CB, WIND } from './cumulonimbus.js';
import { CU, CU_TILES } from './cufields.js';
import { cuTileAt } from './cutiles.js';
import { reverseForce } from './flight.js';

const SHAKE = { towers: 1, fields: 0.55 }; // how strong in each kind of cloud
const SHIFT = 0.16, TURN = 0.11 * DEG, ROLL = 0.22 * DEG; // the most the camera moves (m) and turns
const FADE_IN = 700; // m into a tower until the shake is at its full
const SETTLE = 0.6; // s
// reverse thrust (turned down twice, as asked: 10, then 2): how hard it turns the picture, thick cloud being 1; m the camera shears sideways; and how far the
// instruments drawn on the screen shear (part of its height)
const REVERSE = { turn: 0.6, shear: 0.0102, lift: 0.0054, hud: 0.00054 };

const softMin = (a, b, k) => {
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};
const turret = (u, v, y, [tx, tz, r, top]) =>
  Math.hypot(Math.hypot(u - tx, v - tz), Math.max(y - top + r, 0)) - r;

// m into the tower q (negative outside): the smooth shape that cumulonimbus.js draws, without its billows
export function depthInTower(q, x, y, z) {
  const dx = x - q.x, dz = z - q.z;
  if (y > q.top + 500
    || y < CB.collar.base - CB.collar.fade
    || Math.hypot(x - q.sx, z - q.sz) > q.rb + CB.collar.out)
    return -1e4;
  let d = 1e4;
  if (y > q.base - CB.pouch / 2) {
    const h = clamp((y - q.base) / (q.top - q.base), 0, 1),
      lean = q.lean * h * h,
      u = dx - q.wx * lean,
      v = dz - q.wz * lean,
      [foot, middle, head] = q.prof;
    const radius = q.R * (h < 0.5
      ? foot + (middle - foot) * smoothstep(0, 0.5, h)
      : middle + (head - middle) * smoothstep(0.5, 1, h));
    d = Math.hypot(u, v) - radius;
    for (const t of q.turrets) d = softMin(d, turret(u, v, y, t), 900);
    if (q.Ra) {
      const a = dx * q.wx + dz * q.wz - q.anvAt, b = (dz * q.wx - dx * q.wz) / q.asp;
      d = softMin(
        d,
        Math.max((Math.hypot(a, b) / q.Ra - 1) * q.Ra * q.asp, q.anvBase - y, y - q.anvTop),
        2200
      );
    }
    d = Math.max(d, y - q.top);
  }
  if (q.cu && y > q.cu) {
    // the collar: a closed, low base with heads on it
    const s = Math.min(
      Math.hypot(dx, dz) - q.R * q.prof[0],
      ...q.turrets.map(([a, b, r]) => Math.hypot(dx - a, dz - b) - r)
    );
    d = Math.min(d, Math.max(s - 3800, y - q.cu - 750));
  }
  return -d;
}

// 0 ... 1: how thick the field of congestus or radiatus is at a place
export function fieldThickness(fields, x, y, z) {
  if (!fields.any || !fields.show || y < CU.base || y > CU.tower || !fields.u.tCu.value) return 0;
  const { w, rad, tow, ns, mid } = fields.sample(x, z);
  if (w < 0.02) return 0;
  const [heads, , broad] = cuTileAt(x, z, CU_TILES.near),
    [domes, , wide] = cuTileAt(x, z, CU_TILES.far);
  const e = smoothstep(0, 0.85, w), g = 1 - e, low = (0.3 + 0.7 * e) * smoothstep(0, 0.1, e); // as in CU_SHAPE
  const congestus = (0.3 * smoothstep(0.35, 0.8, e)
    + 1.05 * smoothstep(0.12 + 0.6 * g, 0.95 + 0.1 * g, heads + 0.5 * g * (broad - 0.5)) * (0.4 + 0.6 * smoothstep(0.3, 0.7, wide))) * low;
  const across = (z * Math.cos(WIND) - x * Math.sin(WIND)) / CU.row + (wide - 0.5) * 0.9,
    r = 1 - Math.abs(2 * (across - Math.floor(across)) - 1);
  const breaks = 1 - g + g * smoothstep(0.25, 0.6, heads + 0.6 * (broad - 0.5));
  const radiatus = smoothstep(
    0.36 + 0.42 * g,
    0.85 + 0.25 * g,
    r + 0.4 * (heads - 0.45) + 0.3 * (broad - 0.5)
  ) * (0.25 + 0.75 * heads) * breaks * low;
  const top = CU.base + (CU.top - CU.base) * Math.min(1, congestus + (radiatus - congestus) * rad) * (0.22 + 0.78 * mid) + (CU.rain - CU.top) * ns * (0.45 + wide);
  const u = (y - CU.base) / (CU.tower - CU.base), tower = domes - (1 - tow * e) * 0.7 - 0.3 * (1 - mid) - (0.4 + 0.52 * u ** 1.5); // > 0: inside a towering head
  return smoothstep(0, 80, y - CU.base) * Math.max(smoothstep(0, 120, top - y), smoothstep(0, 0.08, tower));
}

// 0 ... 1: how much the cloud at a place shakes the aircraft. clouds: weather.js CloudyLayer
export function cloudRoughness(clouds, { x, y, z }) {
  if (!clouds || !clouds.group.visible) return 0;
  let k = SHAKE.fields * fieldThickness(clouds.fields, x, y, z);
  for (const q of clouds.cells)
    k = Math.max(k, SHAKE.towers * smoothstep(0, FADE_IN, depthInTower(q, x, y, z)));
  return k;
}

export class CloudShake {
  constructor() {
    this.strength = 0;
    this.push = 0; // of the reversers, 0..1
    this.hud = { x: 0, y: 0 }; // how far the HUD is moved, in parts of the screen's height
    this.t = 0;
    this.turn = new THREE.Quaternion();
    this.angles = new THREE.Euler();
  }
  // moves the camera, which is already in its place; dt 0 (paused) holds it still
  apply(cam, clouds, ac, dt) {
    const goal = ac.onGround ? 0 : cloudRoughness(clouds, ac);
    this.strength += (goal - this.strength) * (1 - Math.exp(-dt / SETTLE));
    this.t += dt;
    this.push = ac.onGround && !ac.crashed && ac.spec ? reverseForce(ac.spec, ac) : 0;
    const wave = (f, p) => Math.sin(2 * Math.PI * f * this.t + p);
    this.shear(cam, wave);
    const k = this.strength;
    if (k < 0.01) return;
    const gust = 0.65 + 0.35 * wave(0.31, 1.2) * wave(0.13, 0.5);
    const bump = (p) => k * gust * (0.5 * wave(2.3, p) + 0.3 * wave(4.1, p * 2.3) + 0.2 * wave(6.7, p * 3.1));
    cam.position.x += SHIFT * 0.5 * bump(1.7);
    cam.position.y += SHIFT * bump(0.4);
    cam.quaternion.multiply(this.turn.setFromEuler(this.angles.set(TURN * bump(2.9), TURN * 0.6 * bump(5.3), ROLL * bump(4.2))));
  }
  // reverse thrust: the waves of the cloud, 3 swings a second, mostly from side to side
  shear(cam, wave) {
    const k = this.push;
    this.hud.x = this.hud.y = 0;
    if (k < 0.01) return;
    const burst = 0.7 + 0.3 * wave(1.7, 0.6) * wave(0.9, 2.1);
    const jolt = (p) => k * burst * (0.5 * wave(2.3, p) + 0.3 * wave(4, p * 2.3) + 0.2 * wave(6.5, p * 3.1));
    cam.position.x += REVERSE.shear * jolt(0.7);
    cam.position.y += REVERSE.lift * jolt(2.4);
    cam.quaternion.multiply(this.turn.setFromEuler(this.angles.set(TURN * 0.6 * REVERSE.turn * jolt(1.9), TURN * REVERSE.turn * jolt(4.3), ROLL * REVERSE.turn * jolt(3.2))));
    this.hud.x = REVERSE.hud * jolt(5.1);
    this.hud.y = 0.5 * REVERSE.hud * jolt(3.7);
  }
}
