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
export function fuselageFlood(mat, u, z0, z1, ring, key) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFlood = u;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFlP; varying vec3 vFlN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlP = position; vFlN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlood; varying vec3 vFlP; varying vec3 vFlN;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float zs = smoothstep(${z0.toFixed(2)} - 1.5, ${z0.toFixed(2)}, vFlP.z) * (1.0 - smoothstep(${z1.toFixed(2)}, ${z1.toFixed(2)} + 2.0, vFlP.z));
        float side = smoothstep(0.2, 0.6, abs(normalize(vFlN).x));
        float rg = abs(vFlP.x) > ${ring.toFixed(2)} ? 1.0 : 0.0;
        totalEmissiveRadiance += diffuseColor.rgb * uFlood * zs * side * rg * 0.95;
      }`);
  };
  mat.customProgramCacheKey = () => key;
}
