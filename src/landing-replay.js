import { DEG, KT, NM, clamp, lerp, smoothstep, wrapPi } from './util.js';
import { packLights, unpackLights } from './auto-lights.js';
import { engineSound } from './audio.js';
import { reverseForce } from './flight.js';
import { flybySound } from './flyby-sound.js';
import { replaySpots } from './replay-spots.js';
import { makeVideo } from './video-file.js';

// landing replay: the player's own landing, from 5 NM before the threshold until 10 s after the
// aircraft has slowed below 30 kt, kept in memory only and shown again on the results screen with the real scenery, from three cameras:
//   chase, belly, and three in the hand on the ground, always aimed at the aircraft: papi (about 500 m past the PAPI lights, looking
//   back over them), field (as far along, 200 m from the runway) and terminal (at the closest terminal building; replay-spots.js).
// The views from the ground can be saved as a video (the PAPI one from the results screen), with the zoom as planned (ZOOM) and the aircraft's sound as heard there (flyby-sound.js). After that, or when the player leaves the results, everything is dropped.
export const START_NM = 5, START_M = START_NM * NM, END_V = 30 * KT, AFTER_S = 10, PAPI_BACK_M = 500;
export const ZOOM_MIN = 0.1, ZOOM_MAX = 1; // aircraft width ÷ screen width
// the PAPI view's own zoom: near at first, wide while the aircraft touches down and until it has passed the camera, then near again to the end
export const ZOOM = { first: 0.48, landing: 0.24, last: 0.5, outS: 25, readyS: 1.5 }; // s before touchdown: starts to widen, is wide
export const VIEWS = ['chase', 'belly', 'papi', 'field', 'terminal'];
const GROUND = { papi: 'PAPI', field: '200 m', terminal: 'terminal' }; // the cameras on the ground; the names on the save button
export const VIEW_NAMES = { chase: 'Chase camera', belly: 'Belly camera', papi: 'Behind PAPI lights', field: '200 m from the runway', terminal: 'Closest terminal' };
const RATE = 1 / 31; // s between samples (30 a second)
const FIELDS = [
  't',
  'x',
  'y',
  'z',
  'psi',
  'theta',
  'phi',
  'gamma',
  'V',
  'n1',
  'throttle',
  'agl',
  'flapPos',
  'airbrake',
  'gearPos',
  'rudderPos',
  'elevPos',
  'ailPos',
  'onGround',
  'light',
  'reverse'
];
const N = FIELDS.length, ANGLES = new Set(['psi', 'theta', 'phi']), STEP = new Set(['onGround', 'light']);

export class LandingRecorder {
  constructor(ap, dir) {
    this.ap = ap;
    this.dir = dir; // the runway's own view of the airport (Airport.runwayOps) and the landing direction
    const { sg, thrA } = ap.rwyEnd(dir);
    this.thr = ap.toWorld(thrA, 0);
    this.course = Math.atan2(ap.fx * sg, -ap.fz * sg);
    this.reset();
  }
  reset() {
    this.buf = new Float32Array(N * 1024);
    this.n = 0;
    this.t0 = 0;
    this.done = false;
    this.clock = 0;
    this.slowT = null;
  }
  get ready() { return this.done && this.n > 30; }
  get duration() { return this.n ? this.buf[(this.n - 1) * N] : 0; }

  // t: flight time (s); final: the game's own "on final" flag; clock: game clock (minutes), for the same light later
  step(ac, t, final, clock) {
    if (this.done) return;
    const dx = ac.x - this.thr.x, dz = ac.z - this.thr.z, d = Math.hypot(dx, dz);
    const along = dx * Math.sin(this.course) - dz * Math.cos(this.course); // m past the threshold
    if (!this.n) {
      if (ac.onGround
        || !final
        || d > START_M
        || along > 0
        || Math.abs(wrapPi(ac.psi - this.course)) > Math.PI / 2)
        return;
      this.t0 = t;
    } else if (!ac.onGround && ((along < 0 && d > START_M * 1.06) || along > this.ap.length + 800)) {
      this.reset();
      return;
    } // went around: only the last approach counts (a long float past the threshold is no go-around)
    else if (t - this.t0 - this.buf[(this.n - 1) * N] < RATE) return;
    if ((this.n + 1) * N > this.buf.length) {
      const b = new Float32Array(this.buf.length * 2);
      b.set(this.buf);
      this.buf = b;
    }
    const o = this.n++ * N;
    // positions from the threshold: 32-bit numbers would be 6 cm coarse in world metres
    FIELDS.forEach((f, i) => {
      this.buf[o + i] = f === 't'
        ? t - this.t0
        : f === 'x'
          ? dx
          : f === 'z'
            ? dz
            : f === 'onGround'
              ? (ac.onGround ? 1 : 0)
              : f === 'light' ? packLights(ac.lights) : ac[f] || 0;
    });
    this.clock = clock;
    if (this.slowT === null && ac.onGround && ac.V < END_V)
      this.slowT = t; // slow: the camera runs on for 10 s
    if (this.slowT !== null && t - this.slowT >= AFTER_S) {
      this.done = true;
      this.buf = this.buf.slice(0, this.n * N);
    }
  }

  // the state at replay time t, written into ac
  sample(t, ac) {
    const B = this.buf;
    let lo = 0, hi = this.n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (B[m * N] <= t) lo = m; else hi = m;
    }
    const a = lo * N, b = hi * N, k = clamp((t - B[a]) / Math.max(1e-6, B[b] - B[a]), 0, 1);
    for (let i = 1; i < N; i++) {
      const f = FIELDS[i], p = B[a + i], q = B[b + i];
      let v = STEP.has(f) ? (k < 1 ? p : q) : ANGLES.has(f) ? p + wrapPi(q - p) * k : lerp(p, q, k);
      if (f === 'x') v += this.thr.x; else if (f === 'z') v += this.thr.z;
      ac[f] = f === 'onGround' ? v > 0.5 : v;
    }
    ac.lights = unpackLights(ac.light);
  }

  // when the wheels first touch, and when the aircraft passes the camera's line across the runway (none: it stopped or turned off before)
  moments(spot) {
    const B = this.buf, X = FIELDS.indexOf('x'), Z = FIELDS.indexOf('z'), G = FIELDS.indexOf('onGround'), s = Math.sin(this.course), c = Math.cos(this.course);
    const line = (spot.x - this.thr.x) * s - (spot.z - this.thr.z) * c;
    let touch = null, pass = null;
    for (let o = 0; o < this.n * N; o += N) {
      if (touch === null && B[o + G] > 0.5) touch = B[o];
      if (pass === null && B[o + X] * s - B[o + Z] * c > line) pass = B[o];
    }
    const end = this.duration;
    touch = touch ?? end;
    return { touch, pass: Math.min(end, Math.max(touch, pass ?? Math.max(touch, end - 2 * AFTER_S))), end };
  }

  // where the PAPI camera stands: about 500 m past the lights, in line with them, 4 m above the ground. When the aircraft
  // turned off the runway right there, the nearest place along the line that it did not roll over.
  papiAt() {
    const ap = this.ap, P = ap.aero && ap.aero.papi && ap.aero.papi[ap.idents[this.dir]]; // as src/airport-mesh.js places them
    return { along: P ? P.alongM : ap.aimDist, left: P ? P.leftM : ap.W2 + 28.5 };
  }
  // the two cameras further off (replay-spots.js), with a view of the landing from the last kilometre to the rollout
  farSpots(world) {
    const { touch } = this.moments({ x: this.thr.x, z: this.thr.z }), at = {};
    const path = Array.from({ length: 24 }, (_, i) => {
      this.sample(clamp(touch - 14 + i * 1.6, 0, this.duration), at);
      return { x: at.x, y: at.y, z: at.z };
    });
    return replaySpots(this.ap, this.dir, path, (x, z) => world.ground(x, z).h, this.papiAt());
  }
  papiSpot(world, span) {
    const ap = this.ap, { sg, thrA } = ap.rwyEnd(this.dir);
    const { along, left } = this.papiAt();
    const lamp = ap.toWorld(thrA + sg * along, -left * sg);
    let best = null;
    for (const back of [0, -40, 40, -80, 80, -120, 120, -160, 160, -200, 200]) {
      const c = ap.toWorld(thrA + sg * Math.min(ap.length - 60, along + PAPI_BACK_M + back), -left * sg);
      const clear = this.nearest(c) - span / 2;
      if (!best || clear > best.clear + 1) best = { c, clear };
      if (clear > 12) {
        best = { c, clear };
        break;
      }
    }
    const c = best.c;
    return {
      x: c.x,
      z: c.z,
      y: Math.max(world.ground(c.x, c.z).h, ap.elev) + 4,
      lampX: lamp.x,
      lampZ: lamp.z,
      lampY: ap.elev + 1.2,
      lampD: Math.max(1, Math.hypot(lamp.x - c.x, lamp.z - c.z))
    };
  }
  // m between a place on the ground and the aircraft's path, at the closest
  nearest(c) {
    const B = this.buf,
      X = FIELDS.indexOf('x'),
      Z = FIELDS.indexOf('z'),
      x = c.x - this.thr.x,
      z = c.z - this.thr.z;
    let m = Infinity;
    for (let o = 0; o < this.n * N; o += N) m = Math.min(m, Math.hypot(B[o + X] - x, B[o + Z] - z));
    return m;
  }
}

// The hand that holds the camera, in parts of half the picture's height (roll in radians): the aim wanders slowly, the
// hands tremble a little, and more while the camera swings round quickly. From the replay's time alone, so a pause holds
// still and the saved video moves exactly like the replay.
const SHAKE = 0.125; // overall strength: 1 was the first version; halved, then cut by 75 %, as asked
export function handShake(t, swing) {
  const w = (f, p) => SHAKE * Math.sin(2 * Math.PI * f * t + p);
  const T = 1 + 1.5 * clamp(swing, 0, 1);
  return {
    x: 0.045 * w(0.23, 0.4) + 0.03 * w(0.61, 2.1)
      + T * (0.011 * w(1.7, 1.3) + 0.007 * w(3.1, 4.0) + 0.003 * w(6.7, 0.7)),
    y: 0.04 * w(0.19, 3.3) + 0.028 * w(0.53, 5.2)
      + T * (0.013 * w(1.9, 2.6) + 0.008 * w(3.7, 0.2) + 0.004 * w(7.3, 1.9)),
    roll: (0.5 * w(0.17, 1.1) + 0.3 * w(0.47, 3.9) + 0.1 * T * w(1.5, 5.0)) * DEG,
  };
}

// the zoom at replay time t (M: moments()). In equal steps of size, so it looks even
export function plannedZoom(M, t) {
  const mix = (a, b, k) => a * Math.pow(b / a, k), out = Math.max(1, M.touch - ZOOM.readyS);
  if (t <= M.pass) return mix(ZOOM.first, ZOOM.landing, smoothstep(Math.max(0, out - ZOOM.outS), out, t));
  return mix(ZOOM.landing, ZOOM.last, smoothstep(M.pass, Math.max(M.pass + 1, M.end - 1), t));
}

const $ = (s) => document.querySelector(s);
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// The replay screen: borrows the game's aircraft, scenery and camera while it is open and gives them back.
export class LandingReplay {
  constructor(game) {
    this.g = game;
    this.view = 'chase';
    this.zoom = { chase: 0.6, belly: 0.35, papi: ZOOM.first, field: ZOOM.first, terminal: ZOOM.first };
    this.auto = true; // the views from the ground zoom by themselves until the player does
    this.t = 0;
    this.playing = false;
    this.saving = null;
    this.open = false;
    this.rec = null;
    const on = (id, ev, f) => $(id).addEventListener(ev, f);
    on('#btn-watch', 'click', () => this.start());
    on('#btn-save-replay', 'click', () => this.save());
    on('#rp-back', 'click', () => this.close());
    on('#rp-play', 'click', () => this.toggle());
    on('#rp-save', 'click', () => this.save());
    on('#rp-cancel', 'click', () => {
      if (this.saving) this.saving.cancel = true;
    });
    on('#rp-seek', 'input', (e) => this.seek(+e.target.value * this.rec.duration));
    on('#rp-zoom', 'input', (e) => this.turnZoom(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, +e.target.value)));
    for (const v of VIEWS) on(`#rp-${v}`, 'click', () => this.setView(v));
    // the sliders give the keyboard back once they are let go
    for (const id of ['#rp-seek', '#rp-zoom']) on(id, 'change', (e) => e.target.blur && e.target.blur());
    on('#replay-ui', 'wheel', (e) => {
      if (!this.saving)
        this.turnZoom(this.zoom[this.view] * Math.exp(-clamp(e.deltaY, -100, 100) * 0.0025));
      e.preventDefault();
    });
  }

  // the results screen: is there a landing to show?
  offer(rec) {
    this.rec = rec && rec.ready ? rec : null;
    $('#res-replay-wrap').classList.toggle('hidden', !this.rec);
    for (const id of ['#btn-watch', '#btn-save-replay']) $(id).classList.toggle('hidden', !this.rec);
    if (this.rec)
      $('#res-replay-note').textContent = `${mmss(this.rec.duration)} min from ${START_NM} NM until 10 s after 30 kt. Kept in memory only: deleted once the video is saved or you leave this page.`;
  }

  start() {
    if (!this.rec || this.open) return;
    const g = this.g;
    this.open = true;
    this.keep = { ac: g.ac, camMode: g.camMode, clock: g.gameClock };
    // a stand-in for the aircraft: the recorded values over the real one, which stays untouched
    this.ac = Object.assign(Object.create(g.ac, {
      flapTarget: {
        get() {
          return this.flapPos;
        }
      }
    }), { crashed: null, stallWarn: false, stalled: false, ground: null });
    g.ac = this.ac;
    g.gameClock = this.rec.clock;
    g.state = 'replay';
    this.span = g.spec.span;
    this.len = g.spec.length;
    this.spots = { ...this.rec.farSpots(g.world), papi: this.rec.papiSpot(g.world, this.span) };
    $('#rp-terminal').classList.toggle('hidden', !this.spots.terminal);
    if (!this.spots[this.view] && GROUND[this.view]) this.view = 'papi';
    $('#results').classList.add('hidden');
    $('#replay-ui').classList.remove('hidden');
    document.body.classList.add('replaying');
    $('#rp-title').textContent = `Landing replay · ${this.rec.ap.id} runway ${this.rec.ap.idents[this.rec.dir]}`;
    this.t = 0;
    this.playing = true;
    g.touchFx.clear();
    this.setView(this.view);
  }

  // back to the results; the recording stays until it is saved or the page is left
  close() {
    if (!this.open || this.saving) return;
    const g = this.g, K = this.keep;
    this.open = this.playing = false;
    g.touchFx.clear();
    g.ac = K.ac;
    g.camMode = K.camMode;
    g.gameClock = K.clock;
    g.camState = null;
    g.lensFov = null;
    g.audio.hearFrom(0);
    this.ac = this.keep = this.spot = this.spots = null;
    g.state = 'results';
    $('#replay-ui').classList.add('hidden');
    $('#results').classList.remove('hidden');
    document.body.classList.remove('replaying');
  }

  // everything of the recording goes: samples, stand-in aircraft, camera data
  clear() {
    if (this.saving) {
      if (this.saving.video) this.saving.video.abort();
      this.saving = null;
      this.endSave();
    }
    this.close();
    if (this.rec) {
      this.rec.buf = new Float32Array(0);
      this.rec.n = 0;
      this.rec.done = true;
    }
    if (this.g.recorder) {
      this.g.recorder.buf = null;
      this.g.recorder = null;
    }
    this.rec = null;
    this.t = 0;
    $('#res-replay-wrap').classList.add('hidden');
  }

  // the ground camera of view v (the PAPI one for chase and belly), and when the aircraft passes it
  stand(v) {
    this.spot = this.spots[v] || this.spots.papi;
    this.moments = this.rec.moments(this.spot);
  }
  setView(v) {
    this.view = v;
    this.stand(v);
    $('#rp-save').textContent = `Save video (${GROUND[v] || GROUND.papi} view)`;
    this.auto = true; // choosing the view again gives its own zoom back
    this.g.camState = null;
    this.g.lensFov = null;
    this.g.camMode = GROUND[v] ? 'chase' : v; // not stored: the player's own choice stays
    for (const q of VIEWS) $(`#rp-${q}`).classList.toggle('primary', q === v);
    this.settle = true; // the scenery round the new camera, at once
    this.setZoom(this.zoom[v]);
  }
  // by the player
  turnZoom(f) {
    this.auto = false;
    this.setZoom(f);
  }
  setZoom(f) {
    const z = (this.zoom[this.view] = clamp(f, ZOOM_MIN, ZOOM_MAX));
    $('#rp-zoom').value = String(Math.log(z / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN));
    $('#rp-zoom-txt').textContent = this.view === 'belly'
      ? `lens ${(Math.tan(37.5 * DEG) / Math.tan(this.bellyFov() * DEG / 2)).toFixed(1)}×`
      : `${GROUND[this.view] && this.auto ? 'auto' : 'aircraft'} ${Math.round(z * 100)} %`;
  }
  toggle() {
    if (this.saving) return;
    if (this.t >= this.rec.duration) this.seek(0);
    this.playing = !this.playing;
  }
  seek(t) {
    if (this.saving) return;
    this.t = clamp(t, 0, this.rec.duration);
    this.g.camState = null;
  }
  event(e) {
    // the game's keys
    if (this.saving) return;
    if (e === 'pause') this.close();
    else if (e === 'speedBrake') this.toggle();
    else if (e === 'camera') this.setView(VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]);
  }

  // the belly camera rides under the aircraft and never sees all of it: its zoom is the lens, 75° to 15°
  bellyFov() {
    return 75 * Math.pow(15 / 75, Math.log(this.zoom.belly / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN));
  }

  // called by the game's camera while the replay is open. True: the camera is set
  camera(cam) {
    if (!GROUND[this.view]) return false;
    const ac = this.ac, S = this.spot;
    this.g.model.root.visible = true;
    const dx = ac.x - S.x,
      dy = ac.y - S.y,
      dz = ac.z - S.z,
      h = Math.max(1, Math.hypot(dx, dz)),
      d = Math.hypot(h, dy);
    // width of the aircraft as seen from here: its wings from ahead or behind, its length from the side
    const rel = Math.atan2(dx, -dz) - ac.psi,
      wide = Math.max(this.span * Math.abs(Math.cos(rel)), this.len * Math.abs(Math.sin(rel)));
    const tanH = wide / 2 / d / this.zoom[this.view];
    const half = clamp(Math.atan(tanH / cam.aspect), 0.1 * DEG, 38 * DEG);
    const fov = 2 * half / DEG;
    if (Math.abs(cam.fov - fov) > 1e-6 || cam.near !== 1) {
      cam.fov = fov;
      cam.near = 1;
      cam.updateProjectionMatrix();
    }
    this.g.lensFov = null;
    // the aircraft in the middle, or higher in the picture when that brings the PAPI lights in at the bottom
    const lamps = this.view === 'papi', el = Math.atan2(dy, h), lamp = lamps ? Math.atan2(S.lampY - S.y, S.lampD) : 0;
    const ahead = lamps && dx * (S.lampX - S.x) + dz * (S.lampZ - S.z) > 0;
    const k = !lamps ? 0 : clamp((1.4 * half / Math.max(1e-4, el - lamp) - 0.6) / 0.4, 0, 1); // only once the lights are (nearly) within reach
    const aim = !lamps ? el : ahead ? Math.min(el, lerp(el, Math.max(el - 0.6 * half, lamp + 0.8 * half), k)) : el;
    cam.position.set(S.x, S.y, S.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(S.x + (dx / h) * Math.cos(aim), S.y + Math.sin(aim), S.z + (dz / h) * Math.cos(aim));
    // held in the hand: how fast the aircraft crosses the view sets how much more it shakes
    const cross = Math.abs(Math.sin(ac.psi) * dz + Math.cos(ac.psi) * dx) / h * ac.V / d; // rad/s
    const sh = handShake(this.t, cross / 0.6);
    cam.rotateY(-sh.x * half);
    cam.rotateX(sh.y * half);
    cam.rotateZ(sh.roll);
    cam.updateMatrixWorld();
    return true;
  }

  // one picture dt seconds later
  frame(dt) {
    const g = this.g;
    if (this.saving) {
      this.saveStep();
      return;
    }
    if (this.playing) {
      this.t = Math.min(this.rec.duration, this.t + dt);
      if (this.t >= this.rec.duration) this.playing = false;
    }
    this.draw(dt);
    g.audio.update(this.ac, false, this.playing, dt);
    g.audio.hearFrom(GROUND[this.view] ? Math.hypot(this.ac.x - this.spot.x, this.ac.y - this.spot.y, this.ac.z - this.spot.z) : 0);
    $('#rp-seek').value = String(this.t / Math.max(0.01, this.rec.duration));
    const tx = `${mmss(this.t)} / ${mmss(this.rec.duration)}`;
    if ($('#rp-time').textContent !== tx) $('#rp-time').textContent = tx;
    const p = this.playing ? '❚❚' : '▶';
    if ($('#rp-play').textContent !== p) $('#rp-play').textContent = p;
  }

  draw(dt) {
    const g = this.g, w = g.world;
    this.rec.sample(this.t, this.ac);
    if (GROUND[this.view] && this.auto) this.setZoom(plannedZoom(this.moments, this.t));
    this.ac.ground = w.ground(this.ac.x, this.ac.z);
    g.syncModel(this.t);
    g.updateCamera(dt);
    g.stepTouchFx(this.t);
    if (this.settle) {
      this.settle = false;
      this.settleScenery();
    }
    g.tickTimeOfDay(dt);
    w.update(g.camera, this.sight(), dt);
    g.showReplayScene(this.t);
    g.render();
  }
  // the height that sets how far the scenery and the haze reach: from the ground the aircraft has to show from far away
  sight() { return GROUND[this.view] ? Math.max(2500, this.ac.y) : this.ac.y; }
  settleScenery() {
    const g = this.g;
    for (let i = 0, t0 = performance.now(); i < 60 && performance.now() - t0 < 700; i++)
      if (!g.world.update(g.camera, this.sight(), 1 / 60, i === 0, true)) break;
  }

  // ------------------------------------------------------------------ video
  // Picture by picture, 30 a second of flight, as fast as the computer draws them: no dropped pictures.
  async save() {
    if (!this.rec || this.saving) return;
    if (!this.open) this.start();
    const g = this.g,
      S = (this.saving = {
        i: 0,
        n: Math.floor(this.rec.duration * 30) + 1,
        cancel: false,
        busy: true,
        view: this.view
      });
    this.playing = false;
    g.audio.update(null, false, false);
    this.setView(GROUND[this.view] ? this.view : 'papi');
    $('#replay-ui').classList.add('saving');
    this.progress('Preparing the sound…', 0);
    try {
      const at = {}, sound = await flybySound(
        { duration: this.rec.duration, at: (t) => {
          this.rec.sample(t, at);
          at.push = reverseForce(g.spec, at);
          return at;
        } },
        this.spot,
        engineSound(g.spec),
        async (k) => {
          this.progress('Preparing the sound…', k);
          await new Promise((done) => setTimeout(done, 0));
          if (this.saving !== S) throw new Error('cancelled');
        }
      );
      if (this.saving !== S) return;
      const size = g.replayVideoSize(true);
      const name = `JETLINE-landing-${this.rec.ap.id}-${this.rec.ap.idents[this.rec.dir]}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.mp4`;
      const video = await makeVideo(g.renderer.domElement, size[0], size[1], 30, name, sound);
      if (this.saving !== S) {
        video.abort();
        return;
      }
      S.video = video;
      S.busy = false;
    } catch (e) { if (this.saving === S) this.fail(e); }
  }
  progress(text, k) {
    $('#rp-save-txt').textContent = text;
    $('#rp-save-bar').style.width = `${Math.round(k * 100)}%`;
  }
  endSave() {
    this.g.replayVideoSize(false);
    $('#replay-ui').classList.remove('saving');
  }
  fail(e) {
    const S = this.saving;
    if (!S) return;
    console.warn('replay video', e);
    if (S.video) S.video.abort();
    this.saving = null;
    this.endSave();
    this.setView(S.view);
    this.seek(0);
    this.g.toast(
      S.cancel
        ? 'Video cancelled. The replay is still here'
        : `The video could not be saved: ${e.message || e}`,
      'warn'
    );
  }
  saveStep() {
    const S = this.saving;
    if (S.cancel) {
      this.fail(new Error('cancelled'));
      return;
    }
    if (S.busy) return;
    try {
      const t0 = performance.now();
      do {
        if (S.i >= S.n) {
          S.busy = true;
          this.finishSave(S);
          return;
        }
        if (S.video.full()) return; // the encoder catches up first
        this.t = Math.min(this.rec.duration, S.i / 30);
        this.draw(1 / 30);
        S.video.add(S.i++);
      } while (!S.video.oneAFrame && performance.now() - t0 < 40);
      this.progress(`Saving the video… ${Math.round((S.i / S.n) * 100)} %`, S.i / S.n);
    } catch (e) { this.fail(e); }
  }
  async finishSave(S) {
    try {
      this.progress('Writing the file…', 1);
      const where = await S.video.finish();
      if (this.saving !== S) return; // left meanwhile
      S.silent = S.video.silent;
      S.video = null;
      this.saving = null;
      this.endSave();
      this.clear();
      $('#res-replay-wrap').classList.remove('hidden');
      $('#res-replay-note').textContent = `Video saved${where ? ` to ${where}` : ''}${S.silent ? ', without sound (this browser cannot write it)' : ''}. The replay is deleted from memory.`;
      for (const id of ['#btn-watch', '#btn-save-replay']) $(id).classList.add('hidden');
    } catch (e) { this.fail(e); }
  }
}

// One line for the results: how close the approach was to the 3° path and the centre line (Mission.replayData)
const TAN3 = Math.tan(3 * DEG);
export function summarize(d) {
  if (!d || d.samples.length < 3) return '';
  const air = d.samples.filter((p) => p.d > 0.15 && p.h > 50);
  if (!air.length) return '';
  const devs = air.map((p) => p.h - TAN3 * (p.d * 1852 + d.aim) / 0.3048);
  const avg = devs.reduce((a, b) => a + b, 0) / devs.length;
  const max = devs.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
  const lat = air.filter((p) => p.d < 8).reduce((m, p) => Math.max(m, Math.abs(p.lat)), 0);
  return `Glide path: average ${avg >= 0 ? '+' : ''}${Math.round(avg)} ft, largest ${max >= 0 ? '+' : ''}${Math.round(max)} ft · centreline (last 8 NM): within ${Math.round(lat)} m`;
}
