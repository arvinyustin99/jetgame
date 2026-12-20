import * as THREE from 'three';

// v1.12 exterior lights by phase, after dark (night, dusk and evening: World.night):
//  - taxiing (to the runway and from it, line-up and parking included): only the wingtip lights, red and green
//    flashing in turn (flip-flop), the light on the rudder tip, and the yellow taxi light (a bright dot at the
//    nose gear; no pool of light on the ground since v1.12 second round);
//  - take-off and landing (TAKEOFF, APPROACH, LANDING): the same, plus floodlights on the front fuselage livery
//    and on the logo on the vertical stabiliser;
//  - otherwise (and by day) the earlier behaviour: steady nav lights, beacon, strobes, wing landing lights.
// The game sets ac.lightMode ('taxi' | 'tolg' | 'auto') before each model update (main.js lightMode()).

export const TAXI_PHASES = new Set(['TAXI_OUT', 'LINEUP', 'TAXI_IN', 'PARKING']);
export const TOLG_PHASES = new Set(['TAKEOFF', 'APPROACH', 'LANDING']);
export function lightModeFor(night, phase) {
  if (!night || !phase) return 'auto';
  if (TAXI_PHASES.has(phase)) return 'taxi';
  if (TOLG_PHASES.has(phase)) return 'tolg';
  return 'auto';
}
// red left / green right flashing in turn, 1 s cycle
export const flipFlop = (t) => (t % 1) < 0.5;

// v1.12 (second round): the yellow pool of light on the ground ahead of the nose gear is gone (no circles of
// light on the ground after dark); the taxi light is the bright dot at the nose gear. Kept as an empty object so
// the models' light switching stays the same.
export function buildTaxiSpot(body) {
  const o = new THREE.Object3D();
  o.visible = false;
  body.add(o);
  return o;
}

// shader patch: floodlit band of the fuselage sides between z0 and z1 (body frame), emissive = colour × u.value
export function fuselageFlood(mat, u, z0, z1, ring, key, yTop = 1.88) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFlood = u;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFlP; varying vec3 vFlN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlP = position; vFlN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlood; varying vec3 vFlP; varying vec3 vFlN;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float zs = smoothstep(${z0.toFixed(2)} - 1.5, ${z0.toFixed(2)}, vFlP.z) * (1.0 - smoothstep(${z1.toFixed(2)}, ${z1.toFixed(2)} + 2.0, vFlP.z));
        // v1.12 (second round): the upper fuselage side only (from just above the centreline), not the whole side
        float side = smoothstep(0.15, 0.5, abs(normalize(vFlN).x)) * smoothstep(${(0.05 * yTop).toFixed(2)}, ${(0.35 * yTop).toFixed(2)}, vFlP.y);
        float rg = abs(vFlP.x) > ${ring.toFixed(2)} ? 1.0 : 0.0;
        totalEmissiveRadiance += diffuseColor.rgb * uFlood * zs * side * rg * 0.7;
      }`);
  };
  mat.customProgramCacheKey = () => key;
}

// v1.12 (second round): the logo floodlights (front upper fuselage and the fin) are on from dusk to sunrise
// (the Daybreak and Night presets, Dawn and Sunrise), whatever the phase; at sunrise a little dimmer.
export const LOGO_LIGHT = { daybreak: 1, night: 1, dawn: 1, sunrise: 0.6 };

// v1.14: beam brightness (× the v1.12 values) and the reach of the beams on the ground
export const BEAM_K = 0.03125, TAXI_BEAM_RANGE = 63, TAXI_BEAM_AIM = 60; // earlier rounds: 0.5, 0.25, 0.0625; 105 / 100 m

// v1.12 (second round): landing and taxi beams that light the ground and anything ahead, after dark only:
//  - airborne on take-off, approach and landing: nose-gear light narrow and intense (30° cone) and one light at
//    each wing root focused forward (30°);
//  - on the runway and taxiways (taxi, line-up, take-off roll, rollout): the same lights, nose and wing beams
//    widened to 60°.
// One set of three spotlights for the player's aircraft only (parked traffic has none); always in the scene
// with the intensity switched, so the scene's light count, and so its shaders, never change.
export class LandingBeams {
  constructor(scene) {
    this.beams = [0, 1, 2].map((i) => {
      const L = new THREE.SpotLight(i === 0 ? 0xfff1d6 : 0xfff6e8, 0, 900, 15 * Math.PI / 180, 0.35, 1.5);
      L.castShadow = false;
      scene.add(L); scene.add(L.target);
      return L;
    });
    this._p = new THREE.Vector3();
  }
  // model.beamSpots: { nose, wingL, wingR } in the body frame (forward -Z, up +Y); groundY = ground height under
  // the aircraft (world metres)
  update(model, ac, groundY) {
    const mode = ac.lightMode || 'auto', on = (mode === 'taxi' || mode === 'tolg') && (ac.gearPos ?? 1) > 0.5 && model && model.beamSpots;
    if (!on) { for (const L of this.beams) L.intensity = 0; return; }
    const wide = !!ac.onGround, S = model.beamSpots, body = model.body;
    body.updateWorldMatrix(true, false);
    [S.nose, S.wingL, S.wingR].forEach((p, i) => {
      const L = this.beams[i];
      L.position.copy(body.localToWorld(this._p.set(p[0], p[1], p[2])));
      L.target.position.copy(body.localToWorld(this._p.set(p[0], p[1] - 4, p[2] - (wide ? TAXI_BEAM_AIM : 100)))); // ~2.3° below the body axis
      // v1.14: on the ground the beams are aimed down at the pavement 60 m ahead and end there (light radius 60 m)
      if (wide && groundY !== undefined) L.target.position.y = groundY;
      L.target.updateMatrixWorld();
      L.angle = (wide ? 30 : 15) * Math.PI / 180; // half angles: 60° / 30° cones
      L.distance = wide ? TAXI_BEAM_RANGE : 900;
      // v1.14: 1/32 of the v1.12 brightness (it was 1.5e5 / 3e5 nose, 1e5 / 1.8e5 wing)
      L.intensity = BEAM_K * (i === 0 ? (wide ? 1.5e5 : 3e5) : (wide ? 1e5 : 1.8e5)); // narrow beams brighter (they reach further)
    });
  }
}

// The player's aircraft is not lit by its own beams (they sit inside or beside the fuselage and lit the nose and
// forward fuselage white): the spot-light block of its materials' lighting is compiled out.
const NO_SPOT = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');
export function unlitByOwnBeams(m) {
  if (m.userData.noBeams) return;
  m.userData.noBeams = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', NO_SPOT);
  };
  m.customProgramCacheKey = function () { return key.call(this) + '-nobeams'; };
  m.needsUpdate = true;
}

// v1.14: the tail (logo) light: both sides of the vertical stabiliser, brightest at the root, dimmer at the tip
// (65 %), edges and tip included, the rudder too. On in every phase whenever it is dark (FIN_LIGHT by time-of-day
// preset). There is no light source: the fin's own colour is added to its emissive term, × U.k.
// v1.14 (eighth round): where a vertex sits on the aircraft is baked into the geometry once, when the model is built
// (aFin = rest position in the body frame, |sideways part of the normal|). Nothing in it depends on where the
// aircraft is or how far it moves per frame, so it cannot flicker. (It was rebuilt every frame from the world
// matrices, and the body's was one frame old: the lit zone lagged by a frame of travel, ~8 m at 1×, ~31 m at 4×.)
export const FIN_LIGHT = { dawn: 1, sunrise: 1, daybreak: 1, night: 1 };
// night factor of the fin light, following a running time-of-day blend (world.js todFrom → todTo)
export function finLightK(world) {
  const a = world && world.todFrom, b = world && world.todTo;
  if (!b) return 0;
  const on = (t) => (t && FIN_LIGHT[t.id]) || 0, u = world.todBlend ?? 1;
  return on(a) + (on(b) - on(a)) * u * u * (3 - 2 * u);
}
// Call once on a freshly built model (moving parts at rest). Only meshes with a vertex in the fin zone get the
// attribute, and only their materials the shader term; the other meshes of such a material read aFin = 0 (unlit).
export function finFlood(model, uK) {
  const { root, body, frame } = model, fr = frame.fusR;
  const y0 = fr + 0.25, y1 = Math.max(y0 + 2, frame.finTipLE ? frame.finTipLE[1] : y0 + 6);
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), M = new THREE.Matrix4(), N = new THREE.Matrix3();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), mats = new Set();
  root.traverse((o) => {
    const g = o.isMesh && o.geometry, P = g && g.attributes.position, Q = g && g.attributes.normal;
    if (!P || !Q || g.attributes.aFin) return;
    M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
    const A = new Float32Array(P.count * 4);
    let hit = false;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(M); n.fromBufferAttribute(Q, i).applyMatrix3(N).normalize();
      A[i * 4] = p.x; A[i * 4 + 1] = p.y; A[i * 4 + 2] = p.z; A[i * 4 + 3] = Math.abs(n.x);
      if (p.y > fr && p.z > -1 && Math.abs(p.x) < 1.3) hit = true;
    }
    if (!hit) return;
    g.setAttribute('aFin', new THREE.BufferAttribute(A, 4));
    for (const m of [].concat(o.material)) if (m.emissive) mats.add(m); // lit materials only
  });
  for (const m of mats) {
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      sh.uniforms.uFinL = uK;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFin; varying vec4 vFin;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = aFin;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFinL; varying vec4 vFin;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uFinL > 0.0) {
          // soft borders: fades in over 0.5 m above the fuselage top (the fin root and its fillet are lit, no hard line)
          float fin = smoothstep(${fr.toFixed(2)}, ${(fr + 0.5).toFixed(2)}, vFin.y) * smoothstep(-1.0, 1.0, vFin.z) * (1.0 - smoothstep(0.9, 1.3, abs(vFin.x)));
          // the leading and trailing edges and the tip, which face partly forward / back / up, are lit too
          float side = smoothstep(0.05, 0.45, vFin.w);
          float up = 1.0 - 0.35 * smoothstep(${y0.toFixed(2)}, ${y1.toFixed(2)}, vFin.y); // gently dimmer toward the tip
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.95, 0.85) * uFinL * fin * side * up;
        }`);
    };
    // the constants above are per type, so they are part of the key
    m.customProgramCacheKey = function () { return `${key.call(this)}-fin${fr.toFixed(2)},${y1.toFixed(2)}`; };
    m.needsUpdate = true;
  }
}
