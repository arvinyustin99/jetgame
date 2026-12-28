// Chase, nose, fin, belly, rear and menu cameras.
import * as THREE from 'three';
import { CloudShake } from '../cloud-shake.js';
import { Store } from '../store.js';
import { DEG, clamp, wrapPi } from '../util.js';

const _REAR_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const CHASE_BACK_M = 55; // behind the centre of gravity, times the aircraft's camScale
const CHASE_SPAN_FRAC = 0.6; // of the screen's width that the wingspan fills

// The chase camera stays level up to CHASE_ROLL_FREE of bank, then follows part of the bank beyond it, late and
// slowly. The HUD's horizon follows the one seen on screen. game.chaseSpanFrac, .chaseRollFree (degrees) and
// .chaseRollGain override these for tests.
const CHASE_ROLL_DELAY = 0.2;
const CHASE_ROLL_FREE = 7.5 * DEG;
const CHASE_ROLL_GAIN = 0.7;
const CHASE_ROLL_TAU = 1.6;
const CHASE_ROLL_RATE = 8 * DEG;

// half span and the tips' distance aft of the centre of gravity, from the drawn meshes
function measureWingTips(model) {
  if (!model || !model.root) return null;
  const root = model.root, inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  inv.copy(root.matrixWorld).invert();
  const pts = [];
  root.traverse((o) => {
    if (!o.isMesh
      || o.isSprite
      || !o.geometry
      || !o.geometry.attributes.position
      || o.material?.isSpriteMaterial)
      return;
    const P = o.geometry.attributes.position;
    m.multiplyMatrices(inv, o.matrixWorld);
    const step = Math.max(1, Math.floor(P.count / 4000));
    for (let i = 0; i < P.count; i += step) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      pts.push(v.x, v.z);
    }
  });
  let half = 0;
  for (let i = 0; i < pts.length; i += 2) half = Math.max(half, Math.abs(pts[i]));
  if (!half) return null;
  let z = 0, n = 0;
  for (let i = 0; i < pts.length; i += 2)
    if (Math.abs(pts[i]) > 0.95 * half) {
      z += pts[i + 1];
      n++;
    }
  return { half, z: n ? z / n : 0 };
}

export class CameraRig {
  constructor(game) {
    this.game = game;
  }

  // cameras: chase (behind), nose (mounted in the radome: horizon, terrain, sky + HUD) and
  // fin (on top of the vertical stabiliser: fuselage top, wings, horizon + HUD), belly (under
  // the fuselage, the belly and the nose gear). V or CAM cycles.
  cycleCamera() {
    const { game } = this;
    const order = ['chase', 'nose', 'fin', 'belly'];
    game.camMode = order[(order.indexOf(game.camMode || 'chase') + 1) % order.length];
    Store.set('camMode', game.camMode);
    game.camState = null;
    game.toast(`Camera: ${{ chase: 'chase', nose: 'nose camera', fin: 'fin-top camera', belly: 'belly camera' }[game.camMode]}`);
  }

  shakeInCloud(dt) {
    const { game } = this;
    game.cloudShake ||= new CloudShake();
    game.cloudShake.apply(game.camera, game.world.cloudy, game.ac, game.paused ? 0 : dt);
  }

  updateMountedCamera(dt, mode) {
    const { game } = this;
    const ac = game.ac, cam = game.camera, F = game.model.frame;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(ac.theta, -ac.psi, -ac.phi, 'YXZ'));
    let off, tilt;
    if (mode === 'nose') {
      off = new THREE.Vector3(0, -0.15 * F.R, F.zN - 0.4);
      tilt = -2 * DEG;
    }
    // belly camera: under the fuselage ahead of the wing, looking forward along the belly at
    // the nose gear
    // at least 0.5 m above the ground on low aircraft (ATR: 0.2 m left the near plane under the surface)
    else if (mode === 'belly') {
      off = new THREE.Vector3(0, Math.min(-F.fusR - 0.15, Math.max(-F.fusR - 0.45, -ac.spec.cgHeight + 0.5)), 0.42 * F.zN);
      tilt = -5 * DEG;
    }
    // fin-top camera lower, just clear of the tip (0.35 m above it, was 0.9 m; any lower and it
    // sits inside the fin) and tilted less (-5°, was -9°) so the view lies back towards the horizon; wider lens below
    // mounted 0.3 m ahead of the tip's measured leading edge (finLE), so no part of the fin comes inside the
    // near plane
    else {
      const T = F.finLE || F.finTipLE;
      off = new THREE.Vector3(0, T[1] + 0.35, T[2] - (F.finLE ? 0.3 : -0.6));
      tilt = -5 * DEG;
    }
    off.applyQuaternion(q);
    cam.position.set(ac.x + off.x, ac.y + off.y, ac.z + off.z);
    cam.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
    let shake = 0;
    if (ac.onGround && ac.V > 3) shake += Math.min(0.05, ac.V / 2500) * (mode === 'fin' ? 1.6 : 1);
    if (ac.stalled || ac.stallWarn) shake += 0.12;
    if (shake > 0) {
      cam.position.y += (Math.random() - 0.5) * shake;
      cam.position.x += (Math.random() - 0.5) * shake * 0.5;
    }
    this.shakeInCloud(dt);
    cam.updateMatrixWorld();
  }

  updateCamera(dt) {
    const { game } = this;
    const ac = game.ac, cam = game.camera;
    if (game.boardingActive) {
      this.updateCameraForMenu(dt);
      game.camState = null;
      return;
    }
    // screenshots: window.__jl.game.debugCam = { x, y, z, tx, ty, tz } (world metres)
    if (game.debugCam) {
      const d = game.debugCam;
      cam.position.set(d.x, d.y, d.z);
      cam.lookAt(d.tx, d.ty, d.tz);
      cam.updateMatrixWorld();
      return;
    }
    const replay = game.state === 'replay' ? game.replay : null;
    if (replay && replay.camera(cam)) return;
    const mode = this.cameraMode();
    const back = this.setLens(mode, replay);
    if (game.state !== 'crashed') game.model.root.visible = mode !== 'nose';
    if (mode !== 'chase' && mode !== 'rear') {
      this.updateMountedCamera(dt, mode);
      return;
    }
    if (game.state === 'crashed') {
      cam.lookAt(ac.x, ac.y, ac.z);
      return;
    }
    const st = game.camState || (game.camState = this.newChaseState());
    this.easeChase(st, dt);
    const rear = mode === 'rear', { q, off } = rear ? this.rearPose(st) : this.chasePose(st, back);
    cam.position.set(ac.x + off.x, ac.y + off.y, ac.z + off.z);
    const g = game.world.ground(cam.position.x, cam.position.z);
    const clear = rear ? 3.5 : 2.5;
    if (cam.position.y < g.h + clear) cam.position.y = g.h + clear;
    cam.quaternion.copy(q);
    if (rear)
      cam.quaternion.multiply(_REAR_Q)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -4.5 * DEG));
    this.buffet();
    this.shakeInCloud(dt);
    cam.updateMatrixWorld();
  }

  // B held in flight: the rear view, without changing the picked camera
  cameraMode() {
    const { game } = this;
    const rear = game.state === 'playing' && game.input.held('rearView');
    if (rear !== !!this.rearView) {
      this.rearView = rear;
      game.camState = null;
    }
    return rear ? 'rear' : game.state === 'crashed' ? 'chase' : game.camMode || 'chase';
  }

  // The chase lens is fitted to the aircraft, so that every type's wingspan looks the same size.
  // Returns the chase camera's distance behind the centre of gravity.
  setLens(mode, replay) {
    const { game } = this;
    const cam = game.camera, base = game.baseFov || cam.fov;
    const lens = mode === 'chase' ? 1 / 1.2 : mode === 'fin' ? 1.2 : 1;
    let back = CHASE_BACK_M * (game.camScale || 1);
    let fov = lens === 1 ? base : 2 * Math.atan(Math.tan(base * DEG / 2) * lens) / DEG;
    if (mode === 'chase' && game.state !== 'crashed') {
      const W = game.wingTips || (game.wingTips = measureWingTips(game.model));
      if (W) {
        const d = CHASE_BACK_M * (game.camScale || 1) - W.z, frac = game.chaseSpanFrac || CHASE_SPAN_FRAC;
        const tanH = W.half / Math.max(10, d) / frac;
        fov = 2 * Math.atan(tanH / Math.max(0.3, cam.aspect)) / DEG;
        if (replay)
          back = d * frac / replay.zoom.chase + W.z; // the replay zooms by the distance, with the same lens
      }
    }
    if (replay && mode === 'belly') fov = replay.bellyFov();
    const near = mode === 'belly' ? 0.1 : 1; // the ground lies half a metre under the belly camera
    if (game.lensFov !== fov || cam.near !== near) {
      game.lensFov = fov;
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
    return back;
  }

  newChaseState() {
    const ac = this.game.ac, { free, gain } = this.chaseRoll();
    return {
      yaw: ac.psi,
      pitch: ac.theta,
      roll: ac.phi,
      croll: Math.sign(ac.phi) * Math.max(0, Math.abs(ac.phi) - free) * gain,
      rollHist: [0, ac.phi],
      rt: CHASE_ROLL_DELAY,
      shake: 0
    };
  }

  chaseRoll() {
    const { game } = this;
    return {
      free: game.chaseRollFree != null ? game.chaseRollFree * DEG : CHASE_ROLL_FREE,
      gain: game.chaseRollGain != null ? game.chaseRollGain : CHASE_ROLL_GAIN
    };
  }

  easeChase(st, dt) {
    const ac = this.game.ac, { free, gain } = this.chaseRoll();
    const k = 1 - Math.exp(-dt / 0.25), kr = 1 - Math.exp(-dt / 0.35);
    st.yaw = wrapPi(st.yaw + wrapPi(ac.psi - st.yaw) * k);
    st.pitch += (ac.theta * 0.85 - st.pitch) * k;
    st.roll += (ac.phi * 0.9 - st.roll) * kr;
    // the bank of CHASE_ROLL_DELAY ago; the edge of the free band is eased over 5°
    const H = st.rollHist || (st.rollHist = []);
    st.rt = (st.rt || 0) + dt;
    H.push(st.rt, ac.phi);
    while (H.length > 4 && H[2] <= st.rt - CHASE_ROLL_DELAY) H.splice(0, 2);
    const phiD = H[0] <= st.rt - CHASE_ROLL_DELAY ? H[1] : 0;
    const a = Math.abs(phiD), e = 5 * DEG;
    const over = a <= free ? 0 : a >= free + e ? a - free - e / 2 : (a - free) * (a - free) / (2 * e);
    const step = (Math.sign(phiD) * over * gain - st.croll) * (1 - Math.exp(-dt / CHASE_ROLL_TAU));
    st.croll += clamp(step, -CHASE_ROLL_RATE * dt, CHASE_ROLL_RATE * dt);
  }

  // The mirror image of the chase camera: 60 m ahead of the nose, looking back.
  rearPose(st) {
    const { game } = this;
    const ks = game.camScale || 1, zN = (game.model.frame && game.model.frame.zN) ?? -18;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(st.pitch, -st.yaw, -st.roll, 'YXZ'));
    return { q, off: new THREE.Vector3(0, 12 * ks, zN - 60 * ks).applyQuaternion(q) };
  }

  // A level view from just above the middle of the rudder, so the rudder lies on the horizon line.
  chasePose(st, back) {
    const { game } = this;
    const ac = game.ac, F = game.model.frame, ks = game.camScale || 1;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -st.yaw, -st.croll, 'YXZ'));
    const rz = F && F.finTipLE ? F.finTipLE[2] + 1.5 : 16;
    const ry = F && F.finTipLE ? (F.fusR + F.finTipLE[1]) / 2 : 5.5;
    const attitude = new THREE.Quaternion().setFromEuler(new THREE.Euler(ac.theta, -ac.psi, -ac.phi, 'YXZ'));
    const rudder = new THREE.Vector3(0, ry, rz).applyQuaternion(attitude);
    const off = new THREE.Vector3(0, 1.2 * ks + 1.5, Math.max(12, back - rz)).applyQuaternion(q).add(rudder);
    return { q, off };
  }

  // stall, speed brake and rolling on the ground
  buffet() {
    const ac = this.game.ac, cam = this.game.camera;
    let shake = 0;
    if (ac.stalled || ac.stallWarn) shake += 0.25;
    if (!ac.onGround && ac.airbrake > 0.3) shake += ac.airbrake * 0.04 * Math.min(1, ac.V / 120);
    if (ac.onGround && ac.V > 10) shake += Math.min(0.08, ac.V / 1500);
    if (shake > 0) {
      cam.position.x += (Math.random() - 0.5) * shake;
      cam.position.y += (Math.random() - 0.5) * shake;
    }
  }

  updateCameraForMenu(dt) {
    const { game } = this;
    const ac = game.ac, cam = game.camera;
    this.orbit = (this.orbit || 0.6) + dt * 0.12;
    const R = (ac.onGround ? 62 : 75) * (game.camScale || 1);
    const a = this.orbit + ac.psi;
    cam.position.set(ac.x + Math.sin(a) * R, ac.y + (ac.onGround ? 9 : 14), ac.z - Math.cos(a) * R);
    cam.lookAt(ac.x, ac.y + 1, ac.z);
    cam.updateMatrixWorld();
  }
}
