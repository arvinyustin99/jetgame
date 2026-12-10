import * as THREE from 'three';

// v1.12 exterior lights by phase, after dark (night, dusk and evening: World.night):
//  - taxiing (to the runway and from it, line-up and parking included): only the wingtip lights, red and green
//    flashing in turn (flip-flop), the light on the rudder tip, and the yellow taxi light shining on the ground
//    about 20 m ahead of the nose gear;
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

let SPOT = null;
function spotTexture() {
  if (SPOT) return SPOT;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 64, 0, 32, 64, 32);
  g.addColorStop(0, 'rgba(255,214,120,0.9)'); g.addColorStop(0.55, 'rgba(255,196,90,0.45)'); g.addColorStop(1, 'rgba(255,180,70,0)');
  x.setTransform(1, 0, 0, 2, 0, -64); // ellipse twice as long as wide
  x.fillStyle = g; x.fillRect(0, 0, 64, 128);
  SPOT = new THREE.CanvasTexture(c); SPOT.colorSpace = THREE.SRGBColorSpace;
  return SPOT;
}

// the pool of yellow light on the ground: an ellipse 9 m wide, 15 m long, centred 20 m ahead of the nose gear
// (body frame: nose toward -z, ground at groundY)
export function buildTaxiSpot(body, groundY, noseGearZ) {
  const m = new THREE.MeshBasicMaterial({ map: spotTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, fog: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 15).rotateX(-Math.PI / 2), m);
  mesh.position.set(0, groundY + 0.45, noseGearZ - 20); // just above the paving (airport surfaces sit a little above the field elevation)
  mesh.visible = false; mesh.renderOrder = 3;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  body.add(mesh);
  return mesh;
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
