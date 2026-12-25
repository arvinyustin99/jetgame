import { tasks } from './lifecycle.js';
import { clamp, approach } from './util.js';

// Default key map (event.code). Edit here to rebind.
export const KEYMAP = {
  rollLeft: ['KeyA'],
  rollRight: ['KeyD'],
  noseDown: ['KeyW'],
  noseUp: ['KeyS'],
  yawLeft: ['ArrowLeft', 'KeyQ'], // v2.0: the left / right arrows (were J / L),
  yawRight: ['ArrowRight', 'KeyE'],
  thrustUp: ['ArrowUp'],
  thrustDown: ['ArrowDown'],
  airbrakeMore: ['KeyR'],
  airbrakeLess: ['KeyF'],
  brakes: ['KeyC'],
  rearView: ['KeyB'], // v1.8: hold for the rear-view chase camera (not a one-shot event; V never cycles into it)
};
// one-shot actions
export const KEY_EVENTS = {
  Space: 'speedBrake',
  KeyG: 'flapsDown', // v1.12 (second round): flaps one notch down (UP → 1 → 2 → 3)
  KeyT: 'flapsUp', // … and one notch up
  KeyV: 'camera', // v1.6: chase → nose → fin-top camera (→ belly camera, v1.12 second round)
  KeyH: 'gear',
  KeyP: 'pause',
  Escape: 'pause',
  KeyM: 'map',
  KeyK: 'speedCard', // v1.12 (second round): show / hide the speed card
  KeyZ: 'time',
  KeyN: 'mute',
  F1: 'help',
  Slash: 'help',
};

// Keyboard + on-screen levers/buttons + touch stick + gamepad.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pitch = 0; this.roll = 0; this.yaw = 0;
    this.throttle = 0; this.airbrake = 0; this.brake = 0;
    this.touchBrake = false;
    this.invertPitch = true; // default: W = nose up, S = nose down
    this.events = [];
    this.stick = null; // {x,y} from touch stick
    this.gpPrev = {};
    this.gpBrake = 0;
    const gameKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1', 'Slash']);
    tasks.listen(window, 'keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
      if (gameKeys.has(e.code)) e.preventDefault();
      if (this.keys.has(e.code)) return;
      this.keys.add(e.code);
      if (KEY_EVENTS[e.code]) this.events.push(KEY_EVENTS[e.code]);
      if (/^Digit[0-9]$/.test(e.code)) { const n = +e.code.slice(5); this.throttle = n === 0 ? 1 : n / 10; }
      if (e.code === 'KeyX') this.throttle = 0;
    });
    tasks.listen(window, 'keyup', (e) => this.keys.delete(e.code));
    tasks.listen(window, 'blur', () => this.keys.clear());
  }

  held(action) { return KEYMAP[action].some((k) => this.keys.has(k)); }
  consume() { const e = this.events; this.events = []; return e; }

  update(dt) {
    let tp = 0, tr = 0, ty = 0;
    if (this.held('noseUp')) tp += 1;
    if (this.held('noseDown')) tp -= 1;
    if (this.invertPitch) tp = -tp;
    if (this.held('rollLeft')) tr -= 1;
    if (this.held('rollRight')) tr += 1;
    if (this.held('yawLeft')) ty -= 1;
    if (this.held('yawRight')) ty += 1;
    if (this.stick) { tp = -this.stick.y * (this.invertPitch ? -1 : 1); tr = this.stick.x; }
    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    this.gpBrake = 0;
    if (gp) {
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v);
      const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0);
      if (lx || ly) { tr = lx; tp = (this.invertPitch ? 1 : -1) * ly; }
      if (rx) ty = rx;
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      this.throttle = clamp(this.throttle + (rt - lt) * 0.5 * dt, 0, 1);
      if (gp.buttons[5] && gp.buttons[5].pressed) this.airbrake = clamp(this.airbrake + dt, 0, 1);
      if (gp.buttons[4] && gp.buttons[4].pressed) this.airbrake = clamp(this.airbrake - dt, 0, 1);
      if (gp.buttons[1] && gp.buttons[1].pressed) this.gpBrake = 1;
      const edge = (i, ev) => { const p = gp.buttons[i] && gp.buttons[i].pressed; if (p && !this.gpPrev[i]) this.events.push(ev); this.gpPrev[i] = p; };
      edge(0, 'gear'); edge(2, 'flapsDown'); edge(10, 'flapsUp'); edge(3, 'map'); edge(9, 'pause'); edge(8, 'speedBrake');
    }
    const kbd = !this.stick;
    this.pitch = kbd ? approach(this.pitch, tp, (tp === 0 ? 5 : 2.2) * dt) : tp;
    this.roll = kbd ? approach(this.roll, tr, (tr === 0 ? 6 : 3) * dt) : tr;
    this.yaw = approach(this.yaw, ty, (ty === 0 ? 5 : 3) * dt);
    if (this.held('thrustUp')) this.throttle = clamp(this.throttle + 0.4 * dt, 0, 1);
    if (this.held('thrustDown')) this.throttle = clamp(this.throttle - 0.4 * dt, 0, 1);
    if (this.held('airbrakeMore')) this.airbrake = clamp(this.airbrake + 0.8 * dt, 0, 1);
    if (this.held('airbrakeLess')) this.airbrake = clamp(this.airbrake - 0.8 * dt, 0, 1);
    this.brake = this.held('brakes') || this.touchBrake || this.gpBrake ? 1 : 0;
  }

  reset() { this.pitch = 0; this.roll = 0; this.yaw = 0; this.brake = 0; this.keys.clear(); this.events = []; }
}

// Vertical lever widget bound to a getter/setter
export function bindLever(el, get, set) {
  const track = el.querySelector('.lv-track');
  let drag = false;
  const fromEvent = (e) => {
    const r = track.getBoundingClientRect();
    const v = 1 - (e.clientY - r.top) / r.height;
    set(clamp(v, 0, 1));
  };
  track.addEventListener('pointerdown', (e) => { drag = true; track.setPointerCapture(e.pointerId); fromEvent(e); e.preventDefault(); });
  track.addEventListener('pointermove', (e) => { if (drag) fromEvent(e); });
  track.addEventListener('pointerup', () => { drag = false; });
  track.addEventListener('pointercancel', () => { drag = false; });
  el.addEventListener('wheel', (e) => { set(clamp(get() - Math.sign(e.deltaY) * 0.05, 0, 1)); e.preventDefault(); }, { passive: false });
}

// Touch joystick
export function bindStick(el, input) {
  const knob = el.querySelector('.knob');
  let id = null;
  const move = (e) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
    const L = Math.hypot(dx, dy);
    if (L > 1) { dx /= L; dy /= L; }
    input.stick = { x: dx, y: dy };
    knob.style.transform = `translate(${dx * r.width * 0.32}px, ${dy * r.height * 0.32}px)`;
  };
  el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); e.preventDefault(); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const end = () => { id = null; input.stick = null; knob.style.transform = ''; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
