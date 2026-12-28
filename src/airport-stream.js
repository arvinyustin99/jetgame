import * as THREE from 'three';
import { airportBuilder } from './airport-mesh.js';
import { receiveCloudShadow } from './cloudshadow.js';
import { openTrench } from './trench.js';

// airports are built when they are needed, not all 38 at start-up. An airport within START metres of the camera is
// built in slices of a few milliseconds a frame, then its meshes appear a few at a time (their buffers go to the GPU as
// they appear), so everything stands well before 5 NM (9.3 km). What only shows close up (SMALL: signs, cars, trees,
// markings, fences, roads) is hidden beyond DETAIL. Far behind (DROP) the airport is freed again.
export const START = 30000, DETAIL = 11000, DROP = 48000, NEAR = 9260;
const SLICE = 2.5, BYTES = 1.2e6; // ms a frame for building, bytes a frame shown

const bytes = (g) => {
  let n = g.index ? g.index.array.byteLength : 0;
  for (const a of Object.values(g.attributes)) n += a.array.byteLength;
  return n;
};

export class AirportMesh {
  // compile: starts the shaders of an object, a promise (World.compile, set by the game)
  constructor(ap, compile) {
    this.ap = ap;
    this.compile = compile;
    this.group = new THREE.Group();
    this.group.name = 'airport-' + ap.id;
    this.group.visible = false;
    this.group.position.set(ap.x, 0, ap.z);
    this.rec = null;
    this.gen = null;
    this.show = null;
    this.small = [];
    this.night = 0;
    this.buildMs = 0;
    this.maxSlice = 0;
    this.part = '';
  }

  get ready() { return !!this.rec && !this.show; }
  get padLightsNear() { return this.rec && this.rec.padLightsNear; }
  updatePapi(eye) {
    if (this.rec) this.rec.updatePapi(eye);
  }
  setNight(k) {
    this.night = k;
    if (this.rec) this.rec.setNight(k);
  }
  updateLights(...a) {
    if (this.rec) this.rec.updateLights(...a);
  }

  build(ms) {
    // one slice; true when the geometry is complete
    if (this.rec) return true;
    this.gen ||= airportBuilder(this.ap);
    const t0 = performance.now();
    for (; ;) {
      const t1 = performance.now(), r = this.gen.next(), dt = performance.now() - t1;
      if (dt > this.maxSlice) {
        this.maxSlice = dt;
        this.slowest = this.part;
      }
      this.part = r.value;
      if (r.done) {
        this.finish(r.value);
        break;
      }
      if (performance.now() - t0 > ms) break;
    }
    this.buildMs += performance.now() - t0;
    return !!this.rec;
  }

  finish(rec) {
    this.rec = rec;
    this.gen = null;
    this.part = 'done';
    receiveCloudShadow(rec.group);
    rec.setNight(this.night);
    this.show = [];
    this.small = [];
    rec.group.traverse((o) => {
      if (o.isMesh) {
        this.show.push(o);
        o.userData.shown = o.visible;
        o.userData.wait = true;
        o.visible = false;
      }
      if (o.userData.small) this.small.push(o);
    });
    // the ground first, then the buildings, small things last
    const rank = (o) => (o.userData.runway ? 0 : this.isSmall(o) ? 2 : 1);
    this.show.sort((p, q) => rank(p) - rank(q));
    rec.group.position.set(0, 0, 0);
    this.group.add(rec.group);
    this.group.updateMatrixWorld(true);
    const p = this.compile(this.group);
    if (p) {
      this.hold = true;
      const off = () => {
        this.hold = false;
      };
      p.then(off, off);
    }
  }

  isSmall(o) {
    for (let p = o; p && p !== this.group; p = p.parent)
      if (p.userData.small) return true;
    return false;
  }

  reveal(max) {
    if (this._fresh) {
      for (const [o, f] of this._fresh) o.frustumCulled = f;
      this._fresh = null;
    }
    if (!this.show || (this.hold && max < Infinity)) return; // its shaders are still being made
    this._fresh = [];
    for (let n = 0; this.show.length && n < max;) {
      const o = this.show.shift();
      o.visible = o.userData.shown !== false;
      o.userData.wait = false;
      n += bytes(o.geometry);
      this._fresh.push([o, o.frustumCulled]);
      o.frustumCulled = false; // drawn once wherever it is: its buffers are uploaded now, not on the turn that brings it into view
    }
    if (!this.show.length) {
      this.show = null;
      openTrench(this.ap, true);
    }
  }

  now() {
    this.build(Infinity);
    this.reveal(Infinity);
  }

  drop() {
    if (this.gen) this.gen = null;
    if (!this.rec) return;
    openTrench(this.ap, false);
    const seen = new Set();
    this.rec.group.traverse((o) => {
      if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [].concat(o.material || []))
        if (!seen.has(m)) {
          seen.add(m);
          if (m.map && !m.map.userData.shared) m.map.dispose();
          m.dispose();
        }
    });
    this.group.remove(this.rec.group);
    this.rec = null;
    this.show = null;
    this.small = [];
    this._fresh = null;
  }

  // d: metres from the camera; seen: the haze lets it be seen
  update(d, seen) {
    this.group.visible = seen && !!this.rec;
    for (const o of this.small) o.visible = d < DETAIL && !o.userData.wait;
    if (d > DROP) this.drop();
  }
}

// one frame's work for all airports: the nearest unfinished one gets the slice
export function streamAirports(list, cp, F, force) {
  let best = null, bd = START;
  for (const am of list) {
    const d = Math.hypot(am.ap.x - cp.x, am.ap.z - cp.z);
    am.update(d, d < F + 4000);
    if (am._fresh || !am.ready) {
      if (force && d < START) {
        am.now();
        am.update(d, d < F + 4000);
      } else if (d < bd) {
        bd = d;
        best = am;
      }
    }
  }
  if (!best) return;
  const k = bd < NEAR ? 4 : 1; // late (a jump close to an airport): hurry
  if (!best.rec) best.build(SLICE * k); else best.reveal(BYTES * k);
}
