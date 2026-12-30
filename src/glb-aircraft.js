import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { aircraftFrame, buildGear } from './aircraft-model.js';
import { paintFuselage, paintTail } from './livery.js';
import { DEG } from './util.js';
import { DOT_K } from './aircraft-lights.js';
import { PARKED_LIGHTS } from './auto-lights.js';
import { SLEEVES, cutSleeves, addCascade, moveSleeve } from './reverser.js';
import { BURNT, bounceLight, burnEngines } from './burnt-metal.js';
import B38M_GLB from '../data/models/B38M_LionAir.glb';
import B788_GLB from '../data/models/B788.glb';
import B738_GLB from '../data/models/B738.glb';
import B772_GLB from '../data/models/B772.glb';
import A359_GLB from '../data/models/A359.glb';
import A20N_GLB from '../data/models/A20N.glb';
import B753_GLB from '../data/models/B753.glb';
import B739_GLB from '../data/models/B739.glb';
import L101_GLB from '../data/models/L101.glb';
import A35K_GLB from '../data/models/A35K.glb';
import B77W_GLB from '../data/models/B77W.glb';
import AT76_GLB from '../data/models/AT76.glb';
import AT46_GLB from '../data/models/AT46.glb';
import C180_GLB from '../data/models/C180.glb';

// aircraft from a supplied GLB model instead of the parametric builder.
// "737 MAX Lion Air" by Oyan3D (sketchfab.com/oyan3D), CC-BY-4.0 — keeps its own Lion Air livery.
//
// The model is one solid piece per surface (no separate flaps, spoilers or rudder), so the moving parts
// are cut out of it here with planes (triangles are clipped, attributes interpolated):
//   flaps    wing area behind the flap hinge line, inboard and outboard of the engine, both sides
//   spoilers copies of the upper skin just ahead of the flaps, raised about their front edge
//   rudder   fin area behind the rudder hinge line
//   gear     the nose and main gear objects (split left/right), retracting about the strut tops
// Everything else is merged into one static mesh per material (no per-frame matrix work); the moving
// parts sit on pivots whose matrices are recomputed only when their driving value changes.
//
// Model coordinates (after the file's own node matrices): y up, nose towards +z, wheels on y = 0.
// Game body frame: origin at the CG on the fuselage centreline, forward -Z, up +Y, right +X.
// All cut lines below are measured in model coordinates (units ≈ 5.14 m).

// light spots for models without hand-measured ones: wingtips, tail cone, beacons on
// the spine and belly, landing lights in the wing roots, taxi light on the nose gear
function autoLights({ cx, bb, zNoseW, allV, U, yc, land }) {
  let tip = null, tail = null;
  for (const v of allV) {
    if (v[0] > cx && (!tip || v[0] > tip[0])) tip = v;
    if (Math.abs(v[0] - cx) < 0.3 * U && v[1] < yc + 1.5 * U && (!tail || v[2] < tail[2])) tail = v;
  }
  let top = -Infinity, bot = Infinity;
  const zb = bb.max.z - 0.42 * (bb.max.z - bb.min.z);
  for (const v of allV)
    if (Math.abs(v[0] - cx) < 0.4 * U && Math.abs(v[2] - zb) < 1.5 * U) {
      if (v[1] < yc + 4 * U) top = Math.max(top, v[1]);
      bot = Math.min(bot, v[1]);
    }
  // coarse models may have no vertex there: the skin straight above and below that point instead
  if (top === -Infinity)
    for (let i = 0; i + 2 < allV.length; i += 3) {
      const a = allV[i],
        b = allV[i + 1],
        c = allV[i + 2],
        det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((b[2] - c[2]) * (cx - c[0]) + (c[0] - b[0]) * (zb - c[2])) / det,
        l2 = ((c[2] - a[2]) * (cx - c[0]) + (a[0] - c[0]) * (zb - c[2])) / det,
        l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
      top = Math.max(top, y);
      bot = Math.min(bot, y);
    }
  const zl = land ? bb.max.z - land[2] * U : bb.max.z - 0.36 * (bb.max.z - bb.min.z);
  const xl = land ? land[0] * U : 2.6 * U, yl = land ? bb.min.y + land[1] * U : yc - 1.1 * U; // land: wing-root lamp [m from the centreline, height, m aft of the nose]
  return {
    tip: [tip[0] - 0.05 * U, tip[1] + 0.05 * U, tip[2]], tail: [cx, tail[1], tail[2] - 0.05 * U],
    beaconT: [cx, top + 0.1 * U, zb], beaconB: [cx, bot - 0.1 * U, zb],
    landL: [cx + xl, yl, zl], landR: [cx - xl, yl, zl],
    taxi: zNoseW == null ? null : [cx, bb.min.y + 1.4 * U, zNoseW + 0.2 * U],
  };
}

// slats: leading-edge panels, [from, to, panels] in metres from the centreline, clear of the fuselage, the engine
// pylon and the wingtip; le = leading edge (m aft of the nose) where the model has no surf.le
const MODELS = {
  b38m: {
    slats: {
      span: [[2.4, 3.7, 1], [5.9, 16.3, 4]],
      le: (s) => (s <= 5.5 ? 14.5 + 0.74 * (s - 2) : 17.1 + 0.53 * (s - 5.5))
    },
    data: B38M_GLB, lengthM: 39.52,
    hide: /^Cube037_White_0$/, // a blade antenna under the belly: right in front of the belly camera, a bar across the nose gear
    // symmetric about x = cx; half-span stations d = |x - cx|
    // Panel lines scanned from the wing texture (upper surface, model units):
    //   flapLine  front edge of the flaps = aft edge of the spoilers
    //   spoilerFront  front edge of the spoilers
    // Flaps: inboard (fuselage to the line at 0.965) and outboard (to the aileron at 2.15).
    // Spoilers: 6 per wing, one inboard of the engine and five outboard; each is [aft-edge d, front-edge d]
    // at its inner and outer side (the dividers lean slightly).
    flapLine: (d) => (d <= 0.97 ? -0.433 + 0.004 * (d - 0.5) : -0.439 - 0.3164 * (d - 1.0)),
    spoilerFront: (d) => (d <= 0.9 ? -0.287 : -0.283 - 0.3645 * (d - 1.0)),
    flaps: [[0.40, 0.965], [0.965, 2.15]],
    spoilers: [
      [[0.462, 0.4545], [0.842, 0.842]],
      [[0.961, 0.961], [1.2085, 1.2435]],
      [[1.2085, 1.2435], [1.468, 1.506]],
      [[1.468, 1.506], [1.680, 1.715]],
      [[1.680, 1.715], [1.874, 1.912]],
      [[1.874, 1.912], [2.143, 2.128]],
    ],
    // wing trailing edge z at station d (model): straight inboard, swept outboard of the kink at 1.05
    te: (d) => (d <= 1.05 ? -0.597 - 0.045 * Math.max(0, d - 0.3) : -0.631 - 0.297 * (d - 1.05)),
    wingZmin: -2.0, // wing pieces only (the tailplane lies further aft)
    rudder: { y0: 1.12, a: [1.3, -3.587], b: [2.45, -4.07] }, // hinge line (y, z) and lowest rudder height
    gear: {
      nose: [
        'Cylinder029_Roda_0',
        'Cylinder029_Landing_Gear_0',
        'Cylinder030_Landing_Gear_0',
        'Circle040_White_0'
      ],
      main: [
        'Cylinder031_Roda_0',
        'Cylinder031_Plane_Egnine_0',
        'Cylinder032_Landing_Gear_0',
        'Cube033_White_0'
      ],
    },
    // flap track fairings: three canoes per wing (|x| ≈ 0.81 under the inboard flap, 1.24 and 1.76 under the
    // outboard one); their part aft of the flap line rides on the flap
    fairings: 'Cube034_White_0',
    fuselage: 'Circle036_Body_737_0', fin: 'Circle037_Body_737_0', wing: 'Circle033_Wings_737_0',
    flapTravel: [0.15, 0.7], // m down / aft at full flap (plus 30° down)
    logoZ0: 4.5, logoZ1: 0.36, // logo lights: m behind the nose; model z of the wing root's leading edge
    // light spots in model coordinates
    lightSpots: ({ cx, bb, zNoseW, wingV }) => {
      let tip = null;
      for (const v of wingV) if (v[1] < 0.86 && v[0] > cx && (!tip || v[0] > tip[0])) tip = v;
      return {
        tip: [tip[0], tip[1] + 0.01, tip[2] - 0.05], tail: [
          cx,
          (bb.min.y + bb.max.y) / 2 + 0.05,
          bb.min.z - 0.01
        ],
        beaconT: [cx, bb.max.y + 0.012, 0.15], beaconB: [cx, bb.min.y - 0.01, 0.6],
        landL: [cx + 0.75, 0.47, 0.25], landR: [cx - 0.75, 0.47, 0.25], taxi: [cx, 0.2, zNoseW + 0.02],
      };
    },
  },
  // "Boeing 787 Dreamliner" by iSteven (sketchfab.com/OneSteven), CC-BY-NC-4.0. Plain model: no landing gear
  // (the parametric 787 gear is used), Boeing house colours replaced by the game's livery (fuselage and fin
  // get new cylindrical / side UVs for the livery painter). Units cm; the file's root is tilted, so the
  // root matrix is replaced to give y up, nose +z.
  b788: {
    slats: {
      span: [[3.7, 9.2, 1], [10.8, 27.5, 4]],
      le: (s) => (s <= 9 ? 18.7 + 0.783 * (s - 3) : 23.4 + 0.7 * (s - 9))
    },
    data: B788_GLB, lengthM: 56.7, cgHeight: 4.6, noseToCg: 25.6, livery: true,
    rootMatrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1],
    fuselage: 'object001_Material003_0', fin: 'object008_Material011_0', wing: 'object016_Material006_0',
    fairings: 'object013_Material008_0', engineMats: ['Material.004'],
    // panel lines measured on the wing texture (upper surface): inboard flap from the fuselage to the
    // flaperon at d ≈ 907 cm, outboard flap from 1064 to the aileron at 1841
    flapLine: (d) => (d < 960 ? -147 + 0.03746 * (868 - d) : -169.9 - 0.4733 * (d - 1064)),
    spoilerFront: (d) => (d < 960 ? -147 + 0.03746 * (868 - d) : -169.9 - 0.4733 * (d - 1064)) + 70,
    flaps: [[287, 907], [1064, 1841]],
    // six spoilers per wing (no panel lines on the texture: drawn as thin seams), two over the inboard flap
    spoilers: [
      [300, 600],
      [600, 895],
      [1075, 1266],
      [1266, 1457],
      [1457, 1648],
      [1648, 1830]
    ].map(([a, b]) => [[a, a], [b, b]]),
    spoilerLines: true,
    te: (d) => (d < 930
      ? -210 - 0.0628 * (d - 294)
      : d < 1050 ? -250 - 0.3 * (d - 930) : -286 - 0.433 * (d - 1050)),
    wingZmin: -1200,
    rudder: { y0: 250, a: [295, -1840], b: [1060, -2285] }, // hinge line from the fin texture
    flapTravel: [0.2, 0.9],
    logoZ0: 6.5, logoZ1: 780,
    // 4-piece windshield (right side; mirrored), metres: front panels in the front view (lateral, height above
    // the fuselage centreline), side windows in the side view (distance aft of the nose tip, height). Projected
    // onto the nose surface and painted into the livery texture.
    cockpit: {
      // v2.0, after photographs from the side and the front: one band 0.45 to 1.17 m above the centreline with thin posts, its
      // lower edge level; the side window ends in a point
      front: [[[0.05, 0.47], [0.09, 0.44], [1.06, 0.43], [1.11, 0.47], [1.03, 1.12], [0.97, 1.17], [0.09, 1.14], [0.05, 1.1]]],
      side: [[[3.72, 0.44], [2.37, 0.43], [2.33, 0.48], [2.86, 1.13], [2.93, 1.17], [3.55, 1.14], [3.64, 1.09], [3.9, 0.72], [3.9, 0.66]]],
    },
    lightSpots: ({ cx, bb, wingV, fusV, hitsAt }) => {
      let tip = null;
      for (const v of wingV) if (v[0] > cx && (!tip || v[0] > tip[0])) tip = v;
      let tail = null;
      for (const v of fusV) if (!tail || v[2] < tail[2]) tail = v;
      const land = (sg) => {
        const x = cx + sg * 420, z = 640;
        const H = hitsAt(x, z);
        const y = H.length ? Math.min(...H.map((h) => h.y)) : bb.min.y + 120;
        return [x, y - 8, z + 10];
      };
      return {
        tip: [tip[0] - 4, tip[1] + 2, tip[2] - 6], tail: [tail[0], tail[1], tail[2] - 3],
        beaconT: [cx, bb.max.y + 3, 300], beaconB: [cx, bb.min.y - 3, 600], landL: land(1), landR: land(-1), taxi: null,
      };
    },
  },
  // "simple" models: no fuselage / wing / fin meshes named; the whole model sets the scale.
  // gearSel picks the model's own gear meshes from their bounding boxes in metres (x lateral from the
  // centreline, y above the lowest point, d0..d1 aft of the nose); they retract on pivots like the 737 MAX's.
  // hide drops meshes by name.
  // surf: flaps, spoilers and rudder cut out of whatever meshes lie there (the wing is not a mesh of its own),
  // in metres measured on the model: le / te = wing leading / trailing edge (m aft of the nose) at span station
  // s (m from the centreline); flap hinge at flapFrac of the local chord ahead of the trailing edge, spoilers
  // from the hinge forward by spoilerFrac; pieces aft of dMax (the tailplane) are left alone; rudder hinge line
  // a..b as [height above the lowest point, m aft of the nose], from height y0 up.
  // "Boeing 737-800" by andriiharbut (Sketchfab), CC-BY-4.0. SketchUp export, 319 meshes; slimmed with
  // tools/slim-glb.mjs (normals rebuilt here). Own livery.
  b738: {
    slats: { span: [[2.5, 4.0, 1], [6.1, 16.3, 4]] },
    data: B738_GLB, lengthM: 39.5, simple: true,
    gearSel: (b) => {
      const cxm = (b.x0 + b.x1) / 2, w = Math.max(b.x1 - b.x0, b.y1 - b.y0, b.d1 - b.d0);
      if (Math.abs(cxm) < 0.9 && b.d0 > 2.3 && b.d1 < 4.6 && b.y1 < 2.45) return 'nose';
      if (Math.abs(cxm) > 1.5
        && Math.abs(cxm) < 4.2
        && b.d0 > 19.0
        && b.d1 < 20.6
        && b.y1 < 2.6
        && (b.y0 < 1.2 || w < 0.8))
        return 'main';
      return null;
    },
    // inboard flap behind the engine to the trailing-edge kink, outboard flap to the aileron; one ground
    // spoiler and four flight spoilers per wing
    surf: {
      te: (s) => (s <= 5.5 ? 21.0 + 0.057 * (s - 2) : 21.2 + 0.327 * (s - 5.5)),
      le: (s) => (s <= 5.5 ? 14.5 + 0.74 * (s - 2) : 17.1 + 0.53 * (s - 5.5)),
      flaps: [[2.0, 5.5], [5.5, 11.6]], flapFrac: 0.3,
      spoilers: [[2.4, 5.0], [5.8, 7.2], [7.2, 8.6], [8.6, 10.0], [10.0, 11.4]], spoilerFrac: 0.17,
      dMax: 27, rudder: { y0: 5.6, a: [6.0, 35.7], b: [12.2, 38.5] },
      // flap track fairings (span stations, m; [station, half width]): their part aft of the hinge rides on
      // the flap instead of staying behind in the slot
      fairings: [[3.8, 0.55], [6.42, 0.4], [8.97, 0.4]],
    },
    flapTravel: [0.15, 0.7],
  },
  // 737-900ER: "Boeing 737-900ER (Lion Air)" by prajaandromeda (Sketchfab), CC-BY-NC-4.0. SketchUp export
  // grouped by material (one mesh per colour across the whole aircraft); its own Lion Air livery (PK-LGO) is
  // modelled as geometry (titles, tail logo). Slimmed with tools/slim-glb.mjs --drop-lines --split (7.6 MB ->
  // 3.1 MB: the 83k SketchUp edge lines and the normals dropped, 16-bit indices, the gear split out into meshes
  // of its own by boxes so gearSel finds it). Units 7.4 mm. Every skin face comes twice, back to back (white
  // outside, black inside, often triangulated differently), so only front faces are drawn and no flipped copies are
  // added (frontOnly: 'strict').
  b739: {
    slats: { span: [[2.5, 4.0, 1], [6.0, 16.2, 4]] },
    data: B739_GLB, lengthM: 42.1, simple: true, frontOnly: 'strict',
    gearSel: (b) => {
      const cxm = (b.x0 + b.x1) / 2;
      if (Math.abs(cxm) < 0.8 && b.d0 > 1.8 && b.d1 < 5.0 && b.y1 < 2.0) return 'nose';
      if (Math.abs(cxm) > 1.0 && Math.abs(cxm) < 3.6 && b.d0 > 20.0 && b.d1 < 23.2 && b.y1 < 3.1)
        return 'main';
      return null;
    },
    // measured on the model's panel lines (m aft of the nose at span station s). Inboard flap from the fuselage to
    // 5.0 m with one ground spoiler ahead of it; outboard flap to the aileron at 10.35 m under five spoilers.
    surf: {
      te: (s) => (s <= 5.0 ? 23.08 : 23.11 + 0.294 * (s - 5.0)),
      le: (s) => (s <= 5.9 ? 16.4 + 0.67 * (s - 2) : 19.0 + 0.52 * (s - 5.9)),
      hinge: (s) => (s <= 5.0 ? 22.49 : 22.43 + 0.324 * (s - 5.23)),
      spoilerFront: (s) => (s <= 5.0 ? 21.9 : 21.74 + 0.354 * (s - 5.23)),
      flaps: [[1.95, 5.0], [5.0, 10.35]],
      spoilers: [[2.17, 4.5], [5.05, 6.03], [6.03, 6.94], [6.94, 8.06], [8.06, 9.07], [9.07, 10.3]],
      // no rudder panel line on the model (the red trailing-edge stripe is paint): hinge at 30 % of the fin chord
      dMax: 29.5, rudder: { y0: 5.7, a: [5.7, 38.45], b: [12.3, 41.6] },
      fairings: [[4.03, 0.4], [6.35, 0.4], [8.89, 0.4]], // flap track fairings ride on the flaps
    },
    flapTravel: [0.15, 0.7],
  },
  // 777-200: Blender export with the gear modelled retracted (hidden: the parametric 777 gear is used) and
  // three overlapping engine fan discs per side (only the still one kept). Own livery.
  b772: {
    slats: { span: [[4.0, 8.8, 1], [10.5, 29.2, 4]] },
    data: B772_GLB, lengthM: 63.7, simple: true, cgHeight: 5.1, noseToCg: 29,
    hide: /gear|_blurred|_slow/,
    // inboard flap with the flaperon behind the engine, outboard flap to the aileron; seven spoilers per wing
    surf: {
      te: (s) => (s <= 10 ? 35.0 + 0.01 * (s - 3.3) : 35.1 + 0.36 * (s - 10)),
      le: (s) => 19.3 + 0.7 * s,
      flaps: [[3.4, 11.4], [11.6, 21.5]], flapFrac: 0.27,
      spoilers: [
        [3.8, 6.2],
        [6.2, 8.6],
        [12.0, 13.9],
        [13.9, 15.8],
        [15.8, 17.7],
        [17.7, 19.6],
        [19.6, 21.4]
      ], spoilerFrac: 0.14,
      dMax: 45, rudder: { y0: 8.6, a: [9.0, 57.34], b: [17.0, 61.84] },
      fairings: [[8.4, 0.4], [13.88, 0.4], [19.36, 0.4]], // flap track fairings ride on the flaps
    },
    flapTravel: [0.25, 1.0],
  },
  // "A350" by manilov.ap (Sketchfab), CC-BY-4.0. Airbus house colours, own gear (4-wheel bogies).
  a359: {
    slats: { span: [[4.0, 9.9, 1], [11.1, 29.6, 4]] },
    data: A359_GLB, lengthM: 66.8, simple: true,
    gearSel: (b) => {
      const cxm = (b.x0 + b.x1) / 2;
      if (Math.abs(cxm) < 1.0 && b.d0 > 3.4 && b.d1 < 5.4 && b.y1 < 4.1) return 'nose';
      if (Math.abs(cxm) < 7.0 && Math.abs(cxm) > 0.5 && b.d0 > 29.5 && b.d1 < 35 && b.y1 < 4.8) return 'main';
      return null;
    },
    // inboard flap to the engine, outboard flap to the aileron; seven spoilers per wing
    surf: {
      te: (s) => (s <= 10.3 ? 35.9 + 0.017 * (s - 4) : 36.0 + 0.4 * (s - 10.3)),
      le: (s) => 20.7 + 0.7 * s,
      flaps: [[3.3, 10.8], [11.2, 22.0]], flapFrac: 0.26,
      spoilers: [
        [3.6, 6.0],
        [6.0, 8.4],
        [11.6, 13.6],
        [13.6, 15.6],
        [15.6, 17.6],
        [17.6, 19.6],
        [19.6, 21.6]
      ], spoilerFrac: 0.14,
      dMax: 46, rudder: { y0: 9.3, a: [9.5, 60.82], b: [17.0, 65.6] },
      fairings: [[7.85, 0.45], [12.69, 0.45], [17.03, 0.45]], // flap track fairings ride on the flaps
    },
    flapTravel: [0.25, 1.0],
  },
  // A320neo: FAIB AI A320, keeps its own Airbus rollout paint (Erez Werber, 2013). One mesh
  // carries the fuselage, wings and fin on a single texture atlas (stored upside down in the file, as the UVs
  // expect). bake: true would bake the game's liveries into a copy of the atlas (bakeLivery); left off, as asked.
  // Units metres.
  a20n: {
    slats: { span: [[2.7, 5.1, 1], [6.4, 15.9, 4]] },
    data: A20N_GLB, lengthM: 37.57, simple: true, cgHeight: 3.4, noseToCg: 16.8,
    // the model's rounded wingtip is cut off at 16.4 m from the centreline and a blended winglet (as on the
    // 737-800) is built on the tip chord: 0.7 m bend radius, 8° cant, 2.4 m tall, tip chord 0.4 m, wing grey
    // (with bake: the livery's winglet colour)
    winglet: { x0: 16.4, r: 0.7, cant: 8, h: 2.4, tipChord: 0.4, sweep: 1.1, color: '#d9dde2' },
    // moving surfaces measured on the model (metres aft of the nose at span station s): inboard flap from the
    // fuselage to the trailing-edge kink behind the engine, outboard flap to the aileron; five spoilers per
    // wing outboard of the engine; rudder about a third of the fin chord. Gear: the model's own gear is modelled
    // retracted inside the wells, so the parametric A320 gear extends and retracts under it.
    surf: {
      te: (s) => (s <= 6.5 ? 19.09 : 19.17 + 0.281 * (s - 6.5)),
      le: (s) => 12.9 + 0.52 * (s - 2.2),
      flaps: [[2.2, 6.4], [6.6, 12.4]], flapFrac: 0.3,
      spoilers: [[6.8, 7.9], [7.9, 9.0], [9.0, 10.1], [10.1, 11.2], [11.2, 12.3]], spoilerFrac: 0.15,
      dMax: 27, rudder: { y0: 5.6, a: [5.6, 33.7], b: [11.0, 36.25] },
      // the skin hits along a flap land on unrelated parts of the one atlas, so the gap filler stretched stripes
      // of other parts across the gap at flap 3: fill it in one plain skin texel per strip instead
      fillerFlat: true,
      // flap track fairings under the wing (span stations, m): their part aft of the hinge hangs below the flap's
      // height band; it moves with the flap, tilting down, instead of the flap swinging through it
      fairings: [4.9, 8.3, 11.9],
    },
    frontOnly: true,
    flapTravel: [0.15, 0.7],
  },
  // 757-300: supplied AI model (AIG / ALPHA-INDIA Group freeware, Boeing house colours,
  // "N757X"). Fuselage, fin and stabiliser on one mesh, wings, engines and gear on another, one texture atlas.
  // Units metres. The fan discs come in three copies (still / slow / blurred): only the still one is kept.
  b753: {
    slats: { span: [[2.7, 5.7, 1], [7.3, 18.1, 4]] },
    data: B753_GLB, lengthM: 54.4, simple: true, cgHeight: 3.95, noseToCg: 25.5,
    hide: /_blurred|_slow|node_25/,
    // moving surfaces measured on the model (metres aft of the nose at span station s; heights above its lowest
    // point): leading edge 22.47 + 0.54 (s − 3); trailing edge straight at 30.03 to the kink at 7.8 m, then swept
    // (0.245 m per m). Inboard flap from the fuselage to the kink, outboard flap to the aileron at 14.5 m, with
    // the flap track fairings at 9.2 and 12.5 m; two ground spoilers inboard of the engine and four flight
    // spoilers outboard; rudder about 30 % of the fin chord, above the stabiliser
    surf: {
      te: (s) => (s <= 7.8 ? 30.03 : 30.12 + 0.245 * (s - 8)),
      le: (s) => 22.47 + 0.54 * (s - 3),
      flaps: [[2.0, 7.6], [7.8, 14.5]], flapFrac: 0.3,
      spoilers: [
        [2.3, 3.95],
        [3.95, 5.6],
        [8.0, 9.6],
        [9.6, 11.2],
        [11.2, 12.8],
        [12.8, 14.4]
      ], spoilerFrac: 0.15,
      dMax: 34, rudder: { y0: 6.2, a: [6.2, 50.0], b: [12.6, 53.65] },
      fairings: [[3.75, 0.4], [5.85, 0.4], 9.2, 12.5], // plus the two inboard of the engine
      // the skin along the hinge carries dark panel lines on this atlas, stretched into stripes across the gap
      // at flap 3: the gap is filled in a plain light grey instead (the wing's lower-surface grey)
      fillerColor: '#c4c8cc',
    },
    flapTravel: [0.15, 0.7],
  },
  // L-1011-500: "L1011" by manilov.ap (Sketchfab), CC-BY-4.0, in its own Air Transat colours (C-GTSP). As
  // supplied it measures 50.03 m long and 50.04 m across: the short, long-winged TriStar 500, and Air Transat's C-GTSP
  // was one. The file is yawed 22° with the nose towards -z: the root matrix is replaced. No gear in the model (the
  // parametric 4-wheel-bogie gear is used). Three engines: two under the wing, the third in the tail behind its S-duct.
  // KABINA* are the see-through windshield (twice) and the flight deck behind it: one copy is kept, as dark glass.
  l101: {
    slats: { span: [[4.0, 9.7, 1], [11.3, 23.3, 4]] },
    data: L101_GLB, lengthM: 50.05, simple: true, cgHeight: 4.8, noseToCg: 26.5,
    rootMatrix: [-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1],
    hide: /KABINA01|kabina01/, tint: [[/^KABINA/, 0x1b222c]],
    // panel lines measured on the wing texture: inboard flap to the kink at 9.9 m, outboard flap to the aileron at
    // 18.55 m; six spoilers per wing, two over the inboard flap
    surf: {
      te: (s) => (s <= 9.8 ? 31.0 + 0.167 * (s - 3.5) : 32.05 + 0.4545 * (s - 9.8)),
      le: (s) => 19.9 + 0.763 * (s - 3.5),
      hinge: (s) => (s <= 9.9 ? 29.83 + 0.17 * (s - 3.5) : 31.0 + 0.486 * (s - 9.9)),
      spoilerFront: (s) => (s <= 9.8 ? 28.8 + 0.17 * (s - 3.5) : 31.55 + 0.555 * (s - 12.9)),
      flaps: [[3.5, 9.92], [9.92, 18.55]],
      spoilers: [[3.6, 6.6], [6.6, 9.65], [9.95, 12.7], [12.95, 14.4], [14.4, 16.15], [16.15, 18.4]],
      spoilerLocal: true, dMax: 39.5, rudder: { y0: 8.65, a: [8.3, 46.4], b: [16.5, 49.25] },
      fairings: [[6.69, 0.3], [9.77, 0.3], [12.73, 0.3], [16.44, 0.3]],
      fillerColor: '#c6cacf', // the plain skin texel on this texture is a darker grey than the wing around it
    },
    // the swept wingtips reach 78 % of the length: the wing and the tailplane are told apart at 79 %
    ctl: { split: 0.79, ail: [18.75, 24.2], ailFrac: 0.25, elevFrac: 0.28 },
    land: [3.8, 3.1, 19.8],
    flapTravel: [0.25, 1.0],
  },
  // A350-1000: "Airbus A350-1000" by OUTPISTON (Sketchfab), CC-BY-NC-SA-4.0. Plain light grey, no titles. No gear
  // in the model (the parametric 6-wheel-bogie gear is used). It is modelled with the rudder 18° to one side and the
  // elevators drooped 14° (an aircraft parked without hydraulics): both are turned back to neutral at load.
  a35k: {
    slats: { span: [[4.0, 9.9, 1], [11.4, 29.4, 4]] },
    data: A35K_GLB, lengthM: 73.79, simple: true, cgHeight: 5.45, noseToCg: 34.97,
    surf: {
      te: (s) => (s <= 10.6 ? 39.55 + 0.09 * (s - 3.3) : 40.25 + 0.392 * (s - 10.6)),
      le: (s) => 33.0 + 0.711 * (s - 12.3),
      hinge: (s) => (s <= 10.6 ? 38.7 : 38.75 + 0.444 * (s - 10.7)),
      spoilerFront: (s) => (s <= 5.8
        ? 38.0 - 0.1 * (s - 3.3)
        : s <= 10.7 ? 37.75 + 0.04 * (s - 5.8) : 37.95 + 0.446 * (s - 10.7)),
      flaps: [[3.4, 10.6], [10.6, 21.0]],
      spoilers: [
        [3.45, 5.85],
        [5.85, 8.2],
        [8.2, 10.6],
        [10.85, 13.0],
        [13.0, 15.0],
        [15.0, 17.0],
        [17.0, 19.0],
        [19.0, 20.85]
      ],
      spoilerLocal: true, dMax: 52, rudder: { y0: 7.3, a: [7.7, 66.65], b: [16.43, 72.3], trim: 18 },
      fairings: [[7.9, 0.45], [12.65, 0.45], [17.3, 0.45]],
    },
    ctl: { ail: [21.45, 28.35], ailFrac: 0.26, elev: [0.98, 8.75], elevFrac: 0.34, elevTrim: 14 },
    land: [3.8, 3.6, 26.5],
    flapTravel: [0.25, 1.0],
  },
  // 777-300ER: "777-300ER Qatar Airways F1 2025 Livery" by prometheus (Sketchfab), CC-BY-4.0 (A7-BEG), with its
  // own gear. Nose towards -x and, for its length, 7.7 % too wide and too tall (wing, fuselage and fin alike): the root
  // matrix turns it and narrows both axes, which gives the real 64.8 m span, 6.2 m fuselage and 18.5 m height.
  b77w: {
    slats: { span: [[4.0, 8.8, 1], [10.5, 29.0, 4]] },
    data: B77W_GLB, lengthM: 73.86, simple: true,
    rootMatrix: [0, -0.9283, 0, 0, 0, 0, 0.9283, 0, -1, 0, 0, 0, 0, 0, 0, 1],
    gearSel: (b) => {
      const cxm = (b.x0 + b.x1) / 2;
      if (Math.abs(cxm) < 1.0 && b.d0 > 4.0 && b.d1 < 7.0 && b.y1 < 4.0) return 'nose';
      if (Math.abs(cxm) > 3.0 && Math.abs(cxm) < 7.0 && b.d0 > 34 && b.d1 < 40 && b.y1 < 4.6) return 'main';
      return null;
    },
    // inboard flap with the flaperon behind the engine, outboard flap to the aileron; seven spoilers per wing
    surf: {
      te: (s) => (s <= 8.7 ? 40.17 : s <= 10.9 ? 40.17 + 0.15 * (s - 8.7) : 40.5 + 0.35 * (s - 10.9)),
      le: (s) => 31.8 + 0.732 * (s - 10.8),
      hinge: (s) => (s <= 8.7 ? 39.0 : s <= 10.95 ? 39.0 + 0.15 * (s - 8.7) : 39.35 + 0.4244 * (s - 11)),
      spoilerFront: (s) => (s <= 8.7 ? 37.9 : 39.1 + 0.428 * (s - 12.2)),
      flaps: [[3.3, 8.7], [8.7, 10.95], [10.95, 22.85]],
      spoilers: [
        [4.8, 6.7],
        [6.7, 8.65],
        [12.0, 13.8],
        [13.8, 15.65],
        [15.65, 17.5],
        [17.5, 19.3],
        [19.3, 21.1]
      ],
      spoilerLocal: true, dMax: 52, rudder: { y0: 8.7, a: [9.0, 66.75], b: [18.5, 72.2] },
      fairings: [[8.4, 0.3], [13.9, 0.4], [19.4, 0.4]],
    },
    ctl: { ail: [23.4, 29.1], ailFrac: 0.18, elevFrac: 0.28 },
    land: [3.7, 4.5, 26.3],
    flapTravel: [0.25, 1.0],
  },
  // propeller aircraft, laid out by tools/prep-props.mjs (metres, nose +z; meshes gearN_*, gearM_*, propL_*,
  // propR_* and, on the ATR 42, one mesh per control surface). hubR: spinner radius (m); what lies outside it are the
  // blades, which give way to a blurred disc as the propeller speeds up (tips: colour of the painted tip ring).
  // "ATR 72 - 600" by Oyan3D (Sketchfab), CC-BY-4.0, in its Wings Air livery (PK-WYO).
  at76: {
    data: AT76_GLB, lengthM: 27.17, simple: true, gearByName: true, hubR: 0.3, tips: '#d9b62b',
    surf: {
      te: (s) => (s <= 4.4 ? 13.96 : 13.96 - 0.048 * (s - 4.4)),
      le: (s) => (s <= 4.6 ? 11.28 : 11.28 + 0.09 * (s - 4.6)),
      flaps: [[1.5, 4.1], [4.1, 9.6]], flapFrac: 0.26, spoilers: [[7.7, 9.4]], spoilerFrac: 0.13, spoilerLocal: true,
      dMax: 17, rudder: { y0: 3.75, a: [3.75, 24.2], b: [6.95, 26.1] },
    },
    ctl: {
      ail: [9.7, 13.05],
      ailFrac: 0.27,
      elevFrac: 0.36
    }, land: [1.3, 1.1, 9.6], flapTravel: [0.05, 0.35],
  },
  // "ATR 42-600" by AF267 (Sketchfab), CC-BY-4.0, in its Japan Air Commuter livery (JA04JC). Its control surfaces are
  // meshes of their own: pre gives each one's hinge line, [m from the centreline, height, m aft of the nose] twice
  at46: {
    data: AT46_GLB, lengthM: 22.67, simple: true, gearByName: true, hubR: 0.32, tips: '#c9cdd2',
    pre: [
      { re: 'flap', kind: 'flap', both: true, a: [1.51, 3.42, 10.82], b: [8.79, 3.45, 10.82] },
      { re: 'spoil', kind: 'spoiler', both: true, a: [7.67, 3.75, 10.6], b: [8.87, 3.74, 10.6] },
      { re: 'ail', kind: 'aileron', both: true, a: [8.8, 3.62, 10.66], b: [12.3, 3.64, 10.6] },
      { re: 'elev', kind: 'elevator', both: true, a: [0.1, 6.86, 21.62], b: [3.46, 6.86, 21.62] },
      { re: 'rudder', kind: 'rudder', a: [0, 3.3, 20.02], b: [0, 7.0, 21.5] },
    ],
    land: [1.3, 1.1, 7.6], flapTravel: [0.03, 0.32],
  },
  // "Cessna 180 Skywagon (Bush version)" by helijah (Sketchfab, Standard licence). Fixed gear, tail wheel: on the ground
  // the body sits nose up on its three wheels (tailDown, degrees, about the main wheels) and levels as the tail lifts
  c180: {
    data: C180_GLB, lengthM: 7.84, simple: true, fixedGear: true, noseToCg: 1.95, mainAft: 1.755, tailDown: 13.2, hubR: 0.16, tips: '#e8c93a',
    tint: [[/^transparent$/, 0x1c2630]],
    surf: {
      te: (s) => (s <= 2.4 ? 3.53 : 3.53 - 0.16 * (s - 2.4)), le: (s) => (s <= 2.4 ? 1.9 : 1.9 + 0.043 * (s - 2.4)),
      flaps: [[0.62, 2.65]], flapFrac: 0.26, spoilers: [], spoilerFrac: 0.15, dMax: 4.6, rudder: { y0: 1.95, a: [1.95, 7.05], b: [3.62, 7.16] },
    },
    ctl: {
      ail: [2.72, 5.05],
      ailFrac: 0.27,
      elevFrac: 0.42,
      elev: [0.24, 1.5]
    }, land: [3.55, 2.45, 2.0], flapTravel: [0.02, 0.1],
  },
};

const SLAT = { fwd: 0.75, tilt: 22 }; // slats fully out: forward travel (of the slat's width), degrees nose down
const TEMPL = new Map(); // id -> prepared template
export const LOAD_MS = {}; // id -> prepare() time

export function hasGlbModel(id) { return TEMPL.has(id); }

// Parse every embedded model once (GLTFLoader is async: textures decode in the background).
export async function preloadGlbModels() {
  const loader = new GLTFLoader();
  for (const [id, M] of Object.entries(MODELS)) {
    try {
      const buf = M.data.buffer.slice(M.data.byteOffset, M.data.byteOffset + M.data.byteLength);
      const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
      if (M.rootMatrix) {
        const r = gltf.scene.children[0];
        r.matrix.set(...M.rootMatrix);
        r.matrix.decompose(r.position, r.quaternion, r.scale);
      }
      const t0 = performance.now();
      TEMPL.set(id, prepare(gltf.scene, M, SLEEVES[id], id));
      LOAD_MS[id] = Math.round(performance.now() - t0);
    } catch (e) { console.warn('GLB model', id, e); }
  }
}

// ---------------------------------------------------------------- triangle soup helpers
// A vertex is [x, y, z, nx, ny, nz, u, v]; every 3 vertices make a triangle.
function meshVerts(m) {
  let g = m.geometry;
  if (!g.attributes.normal) {
    // slimmed models: normals rebuilt with hard edges past 40°
    if (!m.userData.creased) m.userData.creased = toCreasedNormals(g, 40 * DEG);
    g = m.userData.creased;
  }
  g = g.index ? g.toNonIndexed() : g;
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
  const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  const v = new THREE.Vector3(), n = new THREE.Vector3(), out = [];
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld);
    if (N) n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else n.set(0, 1, 0);
    out.push([v.x, v.y, v.z, n.x, n.y, n.z, U ? U.getX(i) : 0, U ? U.getY(i) : 0]);
  }
  // mirrored instances (negative scale) reverse the winding against the normals; the
  // double-sided material would then light the outside as a back face (dark, lit from below)
  if (m.matrixWorld.determinant() < 0)
    for (let i = 0; i + 2 < out.length; i += 3) {
      const t = out[i + 1];
      out[i + 1] = out[i + 2];
      out[i + 2] = t;
    }
  return out;
}
const lerpV = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// Split triangles by a plane f(p) = n·p + d: [positive side, negative side]
// cracks in a hull: where one side of a joint has a point more than the other, a sliver up to `max` wide stays open (787: 2 cm wide, 2 m
// long, on both sides of the windshield). A triangle closes it. V: vertices [x, y, z, nx, ny, nz ...], three a triangle
function closeCracks(V, max) {
  const E = new Map(), key = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)},${p[2].toFixed(2)}`, next = new Map();
  for (let i = 0; i < V.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const p = V[i + k], q = V[i + (k + 1) % 3], a = key(p), b = key(q);
      if (a === b) continue;
      const e = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (E.has(e)) E.get(e).n++; else E.set(e, { n: 1, p, q, a, b });
    }
  const open = [...E.values()].filter((e) => e.n === 1), link = (a, b, v) => next.set(a, (next.get(a) || new Map()).set(b, v));
  for (const e of open) {
    link(e.a, e.b, e.q);
    link(e.b, e.a, e.p);
  }
  for (const { p, q, a, b } of open)
    for (const [c, m] of next.get(a)) {
      if (c === b || !next.get(c).has(b)) continue;
      const u = [0, 1, 2].map((i) => q[i] - p[i]), L2 = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, t = [0, 1, 2].reduce((s, i) => s + (m[i] - p[i]) * u[i], 0) / L2;
      // the point lies along the joint and close to it; each crack once, from its long side
      if (t > 0 && t < 1 && Math.hypot(...[0, 1, 2].map((i) => m[i] - p[i] - u[i] * t)) < max) V.push(p, m, q);
    }
}

function split(V, f) {
  const A = [], B = [];
  for (let i = 0; i < V.length; i += 3) {
    const tri = [V[i], V[i + 1], V[i + 2]];
    const d = tri.map((p) => f(p));
    if (d[0] >= 0 && d[1] >= 0 && d[2] >= 0) {
      A.push(...tri);
      continue;
    }
    if (d[0] <= 0 && d[1] <= 0 && d[2] <= 0) {
      B.push(...tri);
      continue;
    }
    const pa = [], pb = [];
    for (let k = 0; k < 3; k++) {
      const p = tri[k], q = tri[(k + 1) % 3], dp = d[k], dq = d[(k + 1) % 3];
      if (dp >= 0) pa.push(p); else pb.push(p);
      if ((dp >= 0) !== (dq >= 0)) {
        const x = lerpV(p, q, dp / (dp - dq));
        pa.push(x);
        pb.push(x);
      }
    }
    for (const [poly, out] of [[pa, A], [pb, B]])
      for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
  }
  return [A, B];
}
// keep the part inside every half-space; the rest is returned as well
function region(V, fs) {
  let inside = V;
  const rest = [];
  for (const f of fs) {
    const [a, b] = split(inside, f);
    inside = a;
    for (const v of b) rest.push(v);
  } // no spread (the 737-900ER's pieces overflow the stack)
  return [inside, rest];
}
// turn vertices (and their normals) about the line A-B by deg, towards the side `up` points to at `test`
// (a surface the source model shows deflected is turned back to neutral)
function swing(V, A, B, deg, test, up) {
  const a = new THREE.Vector3(...A),
    ax = new THREE.Vector3(...B).sub(a).normalize(),
    u = new THREE.Vector3(...up);
  const t = new THREE.Vector3(...test).sub(a), moved = t.clone().applyAxisAngle(ax, 0.1).sub(t);
  const ang = deg * DEG * (moved.dot(u) >= 0 ? 1 : -1), p = new THREE.Vector3(), n = new THREE.Vector3();
  return V.map((v) => {
    p.set(v[0], v[1], v[2]).sub(a).applyAxisAngle(ax, ang).add(a);
    n.set(v[3], v[4], v[5]).applyAxisAngle(ax, ang);
    return [p.x, p.y, p.z, n.x, n.y, n.z, v[6], v[7]];
  });
}
// vertical plane through two (x, z) points, positive on the side of (tx, tz)
function vplane([x0, z0], [x1, z1], [tx, tz]) {
  let nx = -(z1 - z0), nz = x1 - x0;
  const L = Math.hypot(nx, nz);
  nx /= L;
  nz /= L;
  let d = -(nx * x0 + nz * z0);
  if (nx * tx + nz * tz + d < 0) {
    nx = -nx;
    nz = -nz;
    d = -d;
  }
  return (p) => nx * p[0] + nz * p[2] + d;
}

// ---------------------------------------------------------------- template
function prepare(scene, M, sleeves, id) {
  scene.updateMatrixWorld(true);
  const meshes = new Map(), all = [];
  scene.traverse((o) => {
    if (o.isMesh && !(M.hide && M.hide.test(o.name))) {
      meshes.set(o.name, o);
      all.push(o);
    }
  });
  // frame: symmetry axis, scale, CG
  let bb;
  if (M.fuselage) bb = new THREE.Box3().setFromObject(meshes.get(M.fuselage));
  else {
    bb = new THREE.Box3();
    for (const m of all) bb.expandByObject(m);
  }
  const s = M.lengthM / (bb.max.z - bb.min.z);
  const U = 1 / s; // model units per metre
  let yc = (bb.min.y + bb.max.y) / 2; // fuselage centreline
  const vertsOf = new Map(); // mesh -> verts (simple models)
  const allV = [];
  const sGear = { nose: [], main: [] }; // simple models: the model's own gear meshes
  if (M.simple) {
    for (const m of all) {
      const V = meshVerts(m);
      vertsOf.set(m, V);
      for (const v of V) allV.push(v);
    }
    // centreline: top and bottom of the fuselage skin straight up from the belly at 30 % of the length
    const cx0 = (bb.min.x + bb.max.x) / 2, z30 = bb.max.z - 0.3 * (bb.max.z - bb.min.z);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < allV.length; i += 3) {
      const a = allV[i], b = allV[i + 1], c = allV[i + 2];
      const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((b[2] - c[2]) * (cx0 - c[0]) + (c[0] - b[0]) * (z30 - c[2])) / det;
      const l2 = ((c[2] - a[2]) * (cx0 - c[0]) + (a[0] - c[0]) * (z30 - c[2])) / det, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    if (lo < hi) yc = (lo + hi) / 2;
    // wingtip cut off where a built winglet takes over
    if (M.winglet) {
      const xc = (cx0 + 0), lim = (M.winglet.x0 + 0.05) / s;
      for (const m of all) {
        const V = vertsOf.get(m), keep = [];
        for (let i = 0; i + 2 < V.length; i += 3)
          if (!(Math.abs(V[i][0] - xc) > lim
            && Math.abs(V[i + 1][0] - xc) > lim
            && Math.abs(V[i + 2][0] - xc) > lim))
            keep.push(V[i], V[i + 1], V[i + 2]);
        vertsOf.set(m, keep);
      }
    }
    // the A320 file carries its own back faces (each skin triangle twice, back to back, the
    // inner copy on other parts of the atlas) and also asks for double-sided drawing, so both copies were drawn
    // in the same place and fought (speckle on the flaps at flap 3). frontOnly: draw front faces only, and give a
    // flipped copy to the triangles that have no back twin, so one-sided parts still show from behind.
    // frontOnly 'strict' (SketchUp exports: every face already has its back face, often triangulated
    // differently, so the twin test fails and the flipped copies of the dark back faces covered the skin): no copies
    if (M.frontOnly && M.frontOnly !== 'strict') {
      const r = (v) => `${Math.round(v[0] * 2e3)},${Math.round(v[1] * 2e3)},${Math.round(v[2] * 2e3)}`;
      for (const m of all) {
        const V = vertsOf.get(m), seen = new Map(), add = [];
        const key = (a, b, c) => [r(a), r(b), r(c)].sort().join('|');
        for (let i = 0; i + 2 < V.length; i += 3) {
          const k = key(V[i], V[i + 1], V[i + 2]);
          seen.set(k, (seen.get(k) || 0) + 1);
        }
        for (let i = 0; i + 2 < V.length; i += 3) {
          if (seen.get(key(V[i], V[i + 1], V[i + 2])) > 1) continue;
          const fl = (v) => v.map((x, j) => (j >= 3 && j <= 5 ? -x : x));
          add.push(fl(V[i]), fl(V[i + 2]), fl(V[i + 1]));
        }
        if (add.length) vertsOf.set(m, V.concat(add));
      }
    }
    if (M.gearByName)
      for (const m of all) {
        if (/^gearN/.test(m.name)) sGear.nose.push(m);
        else if (/^gearM/.test(m.name)) sGear.main.push(m);
      }
    if (M.gearSel)
      for (const m of all) {
        const b = new THREE.Box3().setFromObject(m);
        const k = M.gearSel({
          x0: (b.min.x - cx0) * s,
          x1: (b.max.x - cx0) * s,
          y0: (b.min.y - bb.min.y) * s,
          y1: (b.max.y - bb.min.y) * s,
          d0: (bb.max.z - b.max.z) * s,
          d1: (bb.max.z - b.min.z) * s
        });
        if (k) sGear[k].push(m);
      }
  }
  const simpleGear = sGear.nose.length > 0 && sGear.main.length > 0;
  let cx, zc, cgHeight, groundY, zMain = null, zNoseW = null;
  if (simpleGear) {
    const wheelZ = (ms) => {
      let y0 = Infinity;
      for (const m of ms)
        for (const v of vertsOf.get(m)) y0 = Math.min(y0, v[1]);
      let z0 = Infinity, z1 = -Infinity;
      for (const m of ms)
        for (const v of vertsOf.get(m))
          if (v[1] < y0 + 0.5 * U) {
            z0 = Math.min(z0, v[2]);
            z1 = Math.max(z1, v[2]);
          }
      return { y0, z: (z0 + z1) / 2 };
    };
    const wm = wheelZ(sGear.main), wn = wheelZ(sGear.nose);
    cx = (bb.min.x + bb.max.x) / 2;
    zMain = wm.z;
    zNoseW = wn.z;
    zc = zMain + 1.0 / s;
    groundY = wm.y0;
    cgHeight = (yc - groundY) * s;
  } else if (M.gear) {
    const wb = new THREE.Box3().setFromObject(meshes.get(M.gear.main[0]));
    const nb = new THREE.Box3().setFromObject(meshes.get(M.gear.nose[0]));
    cx = (wb.min.x + wb.max.x) / 2;
    zMain = (wb.min.z + wb.max.z) / 2;
    zNoseW = (nb.min.z + nb.max.z) / 2;
    zc = zMain + 1.0 / s; // CG 1 m ahead of the main gear (as the parametric models)
    groundY = wb.min.y;
    cgHeight = (yc - groundY) * s;
  } else {
    // no gear in the model: CG and ground from the type's data (the parametric gear stands under it)
    cx = (bb.min.x + bb.max.x) / 2;
    cgHeight = M.fixedGear ? (yc - bb.min.y) * s : M.cgHeight; // fixed gear: the model's own wheels are its lowest point
    zc = bb.max.z - M.noseToCg / s;
    groundY = yc - cgHeight / s;
  }
  const toGame = (p) => [-(p[0] - cx) * s, (p[1] - groundY) * s - cgHeight, -(p[2] - zc) * s];
  const geomOf = (V) => {
    const n = V.length,
      pos = new Float32Array(n * 3),
      nor = new Float32Array(n * 3),
      uv = new Float32Array(n * 2);
    V.forEach((v, i) => {
      const g = toGame(v);
      pos.set(g, i * 3);
      nor.set([-v[3], v[4], -v[5]], i * 3);
      uv.set([v[6], v[7]], i * 2);
    });
    return { pos, nor, uv };
  };

  // materials (converted to Phong like the rest of the game)
  const matKey = new Map(); // gltf material -> key
  const mats = {};
  for (const m of all) {
    const g = m.material;
    if (matKey.has(g)) continue;
    const key = g.name || `m${matKey.size}`;
    matKey.set(g, key);
    mats[key] = {
      map: g.map || null,
      color: g.color.getHex(),
      lin: [g.color.r, g.color.g, g.color.b],
      shininess: Math.round(10 + (1 - (g.roughness ?? 0.8)) * 70),
      metal: g.metalness || 0
    };
    const tint = (M.tint || []).find(([re]) => re.test(key)); // e.g. see-through glass drawn as dark glass
    if (tint) {
      const c = new THREE.Color(tint[1]);
      Object.assign(mats[key], { color: tint[1], lin: [c.r, c.g, c.b], shininess: 70 });
    }
  }

  const statics = new Map(); // key -> verts
  const addStatic = (key, V) => {
    if (!V.length) return;
    let l = statics.get(key);
    if (!l) statics.set(key, (l = []));
    for (const v of V) l.push(v);
  }; // no spread: big lists overflow the stack
  const moving = []; // {kind, key, V, axisA, axisB, test, want, side, dz}
  const used = new Set();

  // wing: flaps cut out, spoiler copies made
  const wing = M.wing ? meshes.get(M.wing) : null, wingKey = wing ? matKey.get(wing.material) : null;
  let wingV = wing ? meshVerts(wing) : [];
  if (wing) used.add(M.wing);
  const yOf = (V, sel) => {
    let lo = Infinity;
    for (const v of V)
      if (sel(v)) lo = Math.min(lo, v[1]);
    return lo === Infinity ? 0.5 : lo;
  };
  // wing surface hits under a point (x, z): [{y, u, v}], from the uncut wing
  const wing0 = wingV.slice();
  const hitsAt = (px, pz) => {
    const out = [];
    for (let i = 0; i < wing0.length; i += 3) {
      const a = wing0[i], b = wing0[i + 1], c = wing0[i + 2];
      const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / det;
      const l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / det, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      out.push({
        y: l1 * a[1] + l2 * b[1] + l3 * c[1],
        u: l1 * a[6] + l2 * b[6] + l3 * c[6],
        v: l1 * a[7] + l2 * b[7] + l3 * c[7]
      });
    }
    return out;
  };
  // flap track fairings: each canoe is cut across at the flap line; the forward part stays on the wing, the
  // aft part goes onto the flap's pivot (same hinge and offset, so it stays fixed to the flap) and a skirt
  // joins the two cut rings (zero area while the flaps are up, so the stowed fairing is unchanged)
  const fair = M.fairings && meshes.get(M.fairings);
  let fairV = [], fairKey = null;
  if (fair) {
    fairV = meshVerts(fair);
    fairKey = matKey.get(fair.material);
    used.add(M.fairings);
  }
  const cutFairings = (sg, d0, d1) => {
    const dOf = (V, i) => sg * ((V[i][0] + V[i + 1][0] + V[i + 2][0]) / 3 - cx);
    const mine = [], other = [];
    for (let i = 0; i < fairV.length; i += 3)
      (dOf(fairV, i) >= d0 && dOf(fairV, i) < d1 ? mine : other).push(fairV[i], fairV[i + 1], fairV[i + 2]);
    fairV = other;
    // one group per canoe (they are well apart in span)
    const tris = [];
    for (let i = 0; i < mine.length; i += 3) tris.push([dOf(mine, i), mine[i], mine[i + 1], mine[i + 2]]);
    tris.sort((a, b) => a[0] - b[0]);
    const groups = [];
    for (const t of tris) {
      const g = groups[groups.length - 1];
      if (g && t[0] - g.dMax < 0.26 * U) {
        g.V.push(t[1], t[2], t[3]);
        g.dMax = t[0];
      } else
        groups.push({ V: [t[1], t[2], t[3]], dMax: t[0] });
    }
    const aft = [], seg = [], cs = [];
    for (const g of groups) {
      let lo = Infinity, hi = -Infinity;
      for (const v of g.V) {
        const d = sg * (v[0] - cx);
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      const zc = M.flapLine((lo + hi) / 2), f = (p) => zc - p[2]; // positive aft of the cut
      const [a, fwd] = split(g.V, f);
      // each canoe's aft part is its own piece (shortens about the cut, where the skirt meets it)
      if (a.length) aft.push({ V: a, origin: [cx + sg * (lo + hi) / 2, 0, zc] });
      addStatic(fairKey, fwd);
      // the cut ring as segments (one per triangle crossing the plane), around its centre
      const ci = cs.length, C = [0, 0, 0];
      let nC = 0;
      for (let i = 0; i < g.V.length; i += 3) {
        const T = [g.V[i], g.V[i + 1], g.V[i + 2]], dd = T.map(f), X = [];
        for (let k = 0; k < 3; k++) {
          const dp = dd[k], dq = dd[(k + 1) % 3];
          if ((dp >= 0) !== (dq >= 0)) X.push(lerpV(T[k], T[(k + 1) % 3], dp / (dp - dq)));
        }
        if (X.length !== 2) continue;
        seg.push([X[0], X[1], ci]);
        for (const x of X) {
          C[0] += x[0];
          C[1] += x[1];
          C[2] += x[2];
          nC++;
        }
      }
      cs.push(C.map((c) => c / Math.max(1, nC)));
    }
    return aft.length ? { fairs: aft, skirt: { key: fairKey, seg, cs } } : {};
  };
  for (const sg of [1, -1]) {
    const X = (d) => cx + sg * d;
    for (const [d0, d1] of M.flaps || []) {
      const h0 = [X(d0), M.flapLine(d0)], h1 = [X(d1), M.flapLine(d1)];
      const fs = [
        (p) => sg * (p[0] - cx) - d0, (p) => d1 - sg * (p[0] - cx), (p) => p[2] - M.wingZmin,
        vplane(h0, h1, [X((d0 + d1) / 2), M.te((d0 + d1) / 2) - 1]),
      ];
      const [flap, rest] = region(wingV, fs);
      wingV = rest;
      const y = yOf(flap, (v) => Math.abs(v[2] - (h0[1] + h1[1]) / 2) < 0.62 * U);
      const midD = (d0 + d1) / 2;
      // gap filler: the wing's upper and lower skin along the flap line at stations across the flap; a strip
      // joins each wing point (fixed) to the same point on the flap's front edge (moving with the flap), so it
      // has no area when the flaps are up and closes the slot as they run out
      const top = [], bot = [];
      const N = 12;
      for (let i = 0; i <= N; i++) {
        const d = d0 + 0.02 * U + ((d1 - d0 - 0.04 * U) * i) / N, z = M.flapLine(d) - 0.01 * U;
        const H = hitsAt(X(d), z);
        if (H.length < 2) continue;
        H.sort((p, q) => p.y - q.y);
        // texture from plain skin a little ahead of the panel line (the line itself is dark)
        const T = hitsAt(X(d), z + 0.18 * U).sort((p, q) => p.y - q.y);
        const tt = T.length >= 2 ? T[T.length - 1] : H[H.length - 1], tb = T.length >= 2 ? T[0] : H[0];
        top.push([X(d), H[H.length - 1].y, z, tt.u, tt.v]);
        bot.push([X(d), H[0].y, z, tb.u, tb.v]);
      }
      const axisA = [h0[0], y, h0[1]], axisB = [h1[0], y, h1[1]], test = [X(midD), y, M.te(midD)];
      const { fairs = [], skirt } = cutFairings(sg, d0, d1);
      moving.push({ kind: 'flap', key: wingKey, V: flap, axisA, axisB, test, filler: { top, bot }, skirt });
      for (const fr of fairs)
        moving.push({
          kind: 'fairing',
          key: fairKey,
          V: fr.V,
          axisA,
          axisB,
          test,
          origin: [fr.origin[0], y, fr.origin[2]]
        });
    }
  }
  addStatic(fairKey, fairV); // any fairing outside the flap spans
  const seams = []; // spoiler outlines (model points) to draw into the wing texture when it has none
  for (const sg of [1, -1]) {
    const X = (d) => cx + sg * d;
    for (const [[a0, f0d], [a1, f1d]] of M.spoilers || []) {
      // corners: aft edge on the flap line, front edge on the spoiler front line; a hair inside the panel
      // lines so the gaps between the six panels stay visible
      const e = 0.015 * U;
      if (M.spoilerLines)
        seams.push([
          [X(a0), M.flapLine(a0)],
          [X(a1), M.flapLine(a1)],
          [X(f1d), M.spoilerFront(f1d)],
          [X(f0d), M.spoilerFront(f0d)]
        ]);
      const A0 = [X(a0 + e), M.flapLine(a0 + e) + e], A1 = [X(a1 - e), M.flapLine(a1 - e) + e];
      const F0 = [X(f0d + e), M.spoilerFront(f0d + e) - e], F1 = [X(f1d - e), M.spoilerFront(f1d - e) - e];
      const mid = [(A0[0] + A1[0] + F0[0] + F1[0]) / 4, (A0[1] + A1[1] + F0[1] + F1[1]) / 4];
      const fs = [
        vplane(A0, A1, mid),
        vplane(F0, F1, mid),
        vplane(A0, F0, mid),
        vplane(A1, F1, mid),
        (p) => p[2] - M.wingZmin
      ];
      const [panel] = region(wingV, fs);
      const top = [];
      for (let i = 0; i < panel.length; i += 3) {
        const a = panel[i], b = panel[i + 1], c = panel[i + 2];
        const ux = b[0] - a[0],
          uy = b[1] - a[1],
          uz = b[2] - a[2],
          vx = c[0] - a[0],
          vy = c[1] - a[1],
          vz = c[2] - a[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (ny / (Math.hypot(nx, ny, nz) || 1) > 0.3)
          top.push(...[a, b, c].map((v) => [v[0], v[1] + 0.015 * U, v[2], ...v.slice(3)]));
      }
      if (!top.length) continue;
      // hinge along the front edge, at the panel's height there
      const yF = (P) => {
        const H = hitsAt(P[0], P[1]);
        return H.length ? Math.max(...H.map((h) => h.y)) + 0.015 * U : yOf(top, () => true);
      };
      const midA = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2];
      moving.push({
        kind: 'spoiler',
        key: wingKey,
        V: top,
        axisA: [F0[0], yF(F0), F0[1]],
        axisB: [F1[0], yF(F1), F1[1]],
        test: [midA[0], yF(midA), midA[1]]
      });
    }
  }
  addStatic(wingKey, wingV);
  // very thin seam lines round each spoiler, drawn into a copy of the wing texture (shared by every instance)
  if (seams.length && wingKey && mats[wingKey].map && mats[wingKey].map.image) {
    const img = mats[wingKey].map.image, W = img.width, H = img.height;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    g.strokeStyle = 'rgba(78, 84, 92, 0.95)';
    g.lineWidth = Math.max(1.2, W / 700);
    g.lineJoin = 'round';
    for (const P of seams) {
      g.beginPath();
      let pen = false;
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = P[k], [x1, z1] = P[(k + 1) % 4];
        for (let i = 0; i <= 16; i++) {
          const t = i / 16, Hs = hitsAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
          if (!Hs.length) {
            pen = false;
            continue;
          }
          const h = Hs.reduce((a, b) => (b.y > a.y ? b : a));
          if (pen) g.lineTo(h.u * W, h.v * H);
          else {
            g.moveTo(h.u * W, h.v * H);
            pen = true;
          }
        }
      }
      g.stroke();
    }
    const old = mats[wingKey].map, t = new THREE.CanvasTexture(cv);
    t.flipY = old.flipY;
    t.colorSpace = old.colorSpace;
    t.wrapS = old.wrapS;
    t.wrapT = old.wrapT;
    t.anisotropy = 4;
    mats[wingKey].map = t;
  }

  // fin: livery UVs (if repainted), rudder cut out
  const fin = M.fin ? meshes.get(M.fin) : null, finKey = fin ? matKey.get(fin.material) : null;
  if (fin) used.add(M.fin);
  let finV = fin ? meshVerts(fin) : [];
  let fb;
  if (fin) fb = new THREE.Box3().setFromObject(fin);
  else {
    // simple models: the fin is whatever stands on the centreline above the aft fuselage
    fb = new THREE.Box3();
    const zt = bb.max.z - 0.6 * (bb.max.z - bb.min.z);
    for (const v of allV)
      if (Math.abs(v[0] - (bb.min.x + bb.max.x) / 2) < 0.4 * U && v[1] > yc + 2.2 * U && v[2] < zt)
        fb.expandByPoint(new THREE.Vector3(v[0], v[1], v[2]));
    if (fb.isEmpty())
      fb.set(new THREE.Vector3(cx, yc, bb.min.z), new THREE.Vector3(cx, bb.max.y, bb.min.z + 5 * U));
  }
  if (M.livery && fin) {
    // the livery painter's fin layout (livery.js FIN): left face u 0..0.5, right face 0.5..1 mirrored;
    // v up the fin, u scaled like v so the logo keeps its shape, centred mid-chord at 53 % height
    const Hf = fb.max.y - fb.min.y, span = (Hf * 10) / 6.6, yL = fb.min.y + 0.53 * Hf;
    // mid-chord at that height, interpolated between the root and tip sections (the fin may have no vertex there)
    const sec = (sel) => {
      let lo = Infinity, hi = -Infinity, ys = 0, n = 0;
      for (const v of finV)
        if (sel(v)) {
          lo = Math.min(lo, v[2]);
          hi = Math.max(hi, v[2]);
          ys += v[1];
          n++;
        }
      return { zm: (lo + hi) / 2, y: ys / Math.max(1, n) };
    };
    const rs = sec((v) => v[1] < fb.min.y + 0.25 * Hf), ts = sec((v) => v[1] > fb.max.y - 0.25 * Hf);
    const zL = rs.zm + ((ts.zm - rs.zm) * (yL - rs.y)) / ((ts.y - rs.y) || 1);
    for (let i = 0; i < finV.length; i += 3) {
      const a = finV[i], b = finV[i + 1], c = finV[i + 2];
      const nx = a[3] + b[3] + c[3];
      const right = Math.abs(nx) > 0.6 ? nx < 0 : (a[0] + b[0] + c[0]) / 3 < cx; // model -x = game right
      for (const v of [a, b, c]) {
        const uz = 0.59 + (zL - v[2]) / span;
        v[6] = right ? 0.5 + 0.5 * (1 - uz) : 0.5 * uz;
        v[7] = (v[1] - fb.min.y) / Hf;
      }
    }
  }
  if (M.rudder) {
    const R = M.rudder;
    const [ya, za] = R.a, [yb, zb] = R.b;
    let ny = -(zb - za), nz = yb - ya;
    const L = Math.hypot(ny, nz);
    ny /= L;
    nz /= L;
    let d = -(ny * ya + nz * za);
    if (ny * ya + nz * (za - 1) + d < 0) {
      ny = -ny;
      nz = -nz;
      d = -d;
    }
    const [rud, rest] = region(finV, [(p) => ny * p[1] + nz * p[2] + d, (p) => p[1] - R.y0]);
    addStatic(finKey, rest);
    const zAt = (y) => za + ((y - ya) * (zb - za)) / (yb - ya);
    const yt = (R.y0 + yb) / 2;
    moving.push({
      kind: 'rudder',
      key: finKey,
      V: rud,
      axisA: [cx, R.y0, zAt(R.y0)],
      axisB: [cx, yb, zAt(yb)],
      test: [cx, yt, zAt(yt) - 1.0 * U]
    });
  }

  // propellers, and control surfaces that are meshes of their own in the file
  {
    const P = (x, h, d) => [cx + x * U, bb.min.y + h * U, bb.max.z - d * U];
    const take = (re) => {
      const out = new Map();
      for (const m of all)
        if (re.test(m.name)) {
          used.add(m.name);
          const k = matKey.get(m.material);
          let l = out.get(k);
          if (!l) out.set(k, (l = []));
          for (const v of vertsOf.get(m)) l.push(v);
        }
      return out;
    };
    for (const q of M.pre || [])
      for (const sg of q.both ? [1, -1] : [1]) {
        const pieces = take(new RegExp(`^${q.re}${q.both ? (sg > 0 ? 'L' : 'R') : ''}_`));
        if (!pieces.size) continue;
        const a = P(sg * q.a[0], q.a[1], q.a[2]),
          b2 = P(sg * q.b[0], q.b[1], q.b[2]),
          mid = lerpV(a, b2, 0.5);
        moving.push({
          kind: q.kind,
          side: sg > 0 ? 'L' : 'R',
          pieces,
          axisA: a,
          axisB: b2,
          test: [mid[0], mid[1], mid[2] - 0.5 * U]
        });
      }
    for (const side of M.hubR ? ['L', 'R'] : []) {
      const got = take(new RegExp(`^prop${side}_`));
      if (!got.size) continue;
      const B = new THREE.Box3(), p3 = new THREE.Vector3();
      for (const V of got.values()) for (const v of V) B.expandByPoint(p3.set(v[0], v[1], v[2]));
      const x = (B.min.x + B.max.x) / 2, y = (B.min.y + B.max.y) / 2, hub = new Map(), blades = new Map();
      let R = 0, zb = 0, nb = 0;
      for (const [k, V] of got)
        for (let i = 0; i < V.length; i += 3) {
          const c = [V[i], V[i + 1], V[i + 2]],
            r = Math.hypot((c[0][0] + c[1][0] + c[2][0]) / 3 - x, (c[0][1] + c[1][1] + c[2][1]) / 3 - y) * s,
            to = r > M.hubR ? blades : hub;
          let l = to.get(k);
          if (!l) to.set(k, (l = []));
          l.push(...c);
          if (to === blades)
            for (const v of c) {
              R = Math.max(R, Math.hypot(v[0] - x, v[1] - y) * s);
              zb += v[2];
              nb++;
            }
        }
      const z = zb / nb, ax = { axisA: [x, y, z], axisB: [x, y, z - U], test: [x, y + U, z] };
      if (hub.size) moving.push({ kind: 'prop', pieces: hub, ...ax });
      moving.push({ kind: 'prop', pieces: blades, disc: R, side, ...ax });
    }
  }

  // simple models: flaps, spoilers and rudder cut out of every mesh lying there
  if (M.simple && M.surf) {
    const S = M.surf, gearSet = new Set([...sGear.nose, ...sGear.main]);
    const pool = []; // [{key, V}] every non-gear mesh; what is left after the cuts is static
    for (const m of all)
      if (!gearSet.has(m) && !used.has(m.name)) {
        used.add(m.name);
        pool.push({ key: matKey.get(m.material), V: vertsOf.get(m) });
      }
    const mz = (d) => bb.max.z - d * U, my = (h) => bb.min.y + h * U;
    const zMax = mz(S.dMax);
    // triangles (with their material) whose x / z box overlaps a model-space rectangle
    const near = (x0, x1, z0, z1) => {
      const out = [];
      for (const { key, V } of pool)
        for (let i = 0; i < V.length; i += 3) {
          const a = V[i], b = V[i + 1], c = V[i + 2];
          if (Math.max(a[0], b[0], c[0]) < x0
            || Math.min(a[0], b[0], c[0]) > x1
            || Math.max(a[2], b[2], c[2]) < z0
            || Math.min(a[2], b[2], c[2]) > z1)
            continue;
          out.push([a, b, c, key]);
        }
      return out;
    };
    const hits = (Tn, px, pz) => {
      // [{y, u, v, key}] highest first
      const out = [];
      for (const [a, b, c, key] of Tn) {
        const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(det) < 1e-12) continue;
        const l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / det;
        const l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / det, l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        out.push({
          y: l1 * a[1] + l2 * b[1] + l3 * c[1],
          u: l1 * a[6] + l2 * b[6] + l3 * c[6],
          v: l1 * a[7] + l2 * b[7] + l3 * c[7],
          key
        });
      }
      return out.sort((p, q) => q.y - p.y);
    };
    // the wing's upper / lower skin at a point: the highest hit and the next one down (not the fairings below)
    const skin = (Tn, px, pz) => {
      const H = hits(Tn, px, pz);
      if (!H.length) return null;
      const lo = H.find((h, i) => i > 0 && H[0].y - h.y < 1.6 * U) || { ...H[0], y: H[0].y - 0.3 * U };
      return { top: H[0], bot: lo };
    };
    // cut the pool by half-spaces; pieces passing keep(tri) are returned per material, the rest stays
    const cut = (fs, keep) => {
      const got = new Map();
      for (const p of pool) {
        const [inside, rest] = region(p.V, fs);
        if (!inside.length) continue;
        const stay = rest;
        for (let i = 0; i < inside.length; i += 3) {
          const t = [inside[i], inside[i + 1], inside[i + 2]];
          if (keep(t)) {
            let l = got.get(p.key);
            if (!l) got.set(p.key, (l = []));
            l.push(...t);
          } else
            stay.push(...t);
        }
        p.V = stay;
      }
      return got;
    };
    // m aft of the nose; a model may give the hinge line itself (hinge(s), spoilerFront(s): its panel lines)
    const hinge = S.hinge || ((s) => S.te(s) - S.flapFrac * (S.te(s) - S.le(s)));
    for (const sg of [1, -1]) {
      const X = (s) => cx + sg * s * U, sOf = (p) => sg * (p[0] - cx) * s;
      for (const [s0, s1] of S.flaps) {
        const h0 = [X(s0), mz(hinge(s0))], h1 = [X(s1), mz(hinge(s1))], sm = (s0 + s1) / 2;
        const Tn = near(
          Math.min(h0[0], h1[0]) - U,
          Math.max(h0[0], h1[0]) + U,
          mz(S.te(s1)) - U,
          Math.max(h0[1], h1[1]) + 2 * U
        );
        // height band of the wing over the flap, from its skin at the hinge and just ahead of the trailing edge
        const band = [s0 + 0.15, sm, s1 - 0.15].map((st) => {
          let top = -Infinity, bot = Infinity;
          for (const d of [hinge(st) - 0.1, hinge(st) + 0.5 * (S.te(st) - hinge(st)), S.te(st) - 0.15]) {
            const k = skin(Tn, X(st), mz(d));
            if (k) {
              top = Math.max(top, k.top.y);
              bot = Math.min(bot, k.bot.y);
            }
          }
          return [st, top, bot];
        }).filter((b) => b[1] > -Infinity);
        if (band.length < 2) continue;
        const bandAt = (st) => {
          let i = 0;
          while (i < band.length - 2 && st > band[i + 1][0])
            i++;
          const [a, b] = [band[i], band[i + 1]], t = Math.max(0, Math.min(1, (st - a[0]) / (b[0] - a[0])));
          return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        };
        const inBand = (t) => t.every((p) => {
          const [hi, lo] = bandAt(sOf(p));
          return p[1] <= hi + 0.15 * U && p[1] >= lo - 0.15 * U;
        });
        const fs = [
          (p) => sOf(p) - s0,
          (p) => s1 - sOf(p),
          (p) => p[2] - zMax,
          vplane(h0, h1, [X(sm), mz(hinge(sm) + 1)])
        ];
        const got = cut(fs, inBand);
        if (!got.size) continue;
        let yAx = Infinity;
        for (const V of got.values())
          for (const v of V)
            if (Math.abs(v[2] - (h0[1] + h1[1]) / 2) < 0.62 * U) yAx = Math.min(yAx, v[1]);
        if (yAx === Infinity) yAx = bandAt(sm)[1];
        // gap filler along the hinge line (as the 737 MAX), in the flap's main material (the topmost skin can
        // be a thin overlay of another colour)
        const top = [], bot = [];
        for (let i = 0; i <= 12; i++) {
          const st = s0 + 0.05 + ((s1 - s0 - 0.1) * i) / 12, z = mz(hinge(st) + 0.01), k = skin(Tn, X(st), z);
          if (!k) continue;
          top.push([X(st), k.top.y, z, k.top.u, k.top.v]);
          bot.push([X(st), k.bot.y, z, k.bot.u, k.bot.v]);
        }
        const fKey = [...got].sort((a, b) => b[1].length - a[1].length)[0][0];
        const axisA = [h0[0], yAx, h0[1]],
          axisB = [h1[0], yAx, h1[1]],
          test = [X(sm), yAx, mz(hinge(sm) + 1)];
        moving.push({
          kind: 'flap',
          pieces: got,
          axisA,
          axisB,
          test,
          filler: fKey != null ? { top, bot, key: fKey, flat: S.fillerFlat !== false } : null
        });
        // flap track fairings (span stations, m, or [station, half width]): each canoe's part aft of the hinge hangs
        // below the flap's height band; it is its own piece on the flap's hinge (so it bends down with the flap and
        // stays under it) and shortens towards its front as the flap extends
        for (const e of S.fairings || []) {
          const [f, hw] = Array.isArray(e) ? e : [e, 0.35];
          if (!(f > s0 && f < s1)) continue;
          const fg = cut(fs, (t) => t.every((p) => {
            const [hi, lo] = bandAt(sOf(p));
            return Math.abs(sOf(p) - f) < hw && p[1] <= hi && p[1] >= lo - 0.8 * U;
          }));
          // only what hangs below the wing's underside: the canoe's walls run up inside the wing to its top skin,
          // and once tilted with the flap they stuck out above it
          for (const [k, V] of fg) {
            const [below] = split(V, (p) => bandAt(sOf(p))[1] + 0.01 * U - p[1]);
            if (below.length) fg.set(k, below);
            else fg.delete(k);
          }
          if (fg.size)
            moving.push({
              kind: 'fairing',
              pieces: fg,
              axisA,
              axisB,
              test,
              origin: [X(f), yAx, mz(hinge(f))]
            });
        }
      }
      for (const [s0, s1] of S.spoilers) {
        const e = 0.02; // m inside the panel, so neighbouring panels show a gap
        const fr = S.spoilerFront || ((st) => hinge(st) - S.spoilerFrac * (S.te(st) - S.le(st)));
        const A0 = [X(s0 + e), mz(hinge(s0 + e) - e)], A1 = [X(s1 - e), mz(hinge(s1 - e) - e)];
        const F0 = [X(s0 + e), mz(fr(s0 + e) + e)], F1 = [X(s1 - e), mz(fr(s1 - e) + e)];
        const mid = [(A0[0] + A1[0] + F0[0] + F1[0]) / 4, (A0[1] + A1[1] + F0[1] + F1[1]) / 4];
        const Tn = near(
          Math.min(A0[0], A1[0]) - U,
          Math.max(A0[0], A1[0]) + U,
          Math.min(A0[1], A1[1]) - U,
          Math.max(F0[1], F1[1]) + U
        );
        const kMid = skin(Tn, mid[0], mid[1]);
        if (!kMid) continue;
        const yMid = (kMid.top.y + kMid.bot.y) / 2,
          fs = [vplane(A0, A1, mid), vplane(F0, F1, mid), vplane(A0, F0, mid), vplane(A1, F1, mid)];
        // the upper skin inside the panel, copied (the wing below it is left whole) and raised a hair
        const got = new Map();
        for (const p of pool) {
          const [panel] = region(p.V, fs);
          for (let i = 0; i < panel.length; i += 3) {
            const a = panel[i], b = panel[i + 1], c = panel[i + 2];
            const ux = b[0] - a[0],
              uy = b[1] - a[1],
              uz = b[2] - a[2],
              vx = c[0] - a[0],
              vy = c[1] - a[1],
              vz = c[2] - a[2];
            const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            if (Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1) < 0.3) continue;
            // newer models (spoilerLocal): upper or lower skin decided where the triangle is, not at the panel's
            // middle (on a thin wing with dihedral the upper skin's inner end lies below the middle of the panel)
            if (S.spoilerLocal) {
              const k = skin(Tn, (a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3);
              if (!k || (a[1] + b[1] + c[1]) / 3 < (k.top.y + k.bot.y) / 2) continue;
            } else if (Math.min(a[1], b[1], c[1]) < yMid)
              continue;
            let l = got.get(p.key);
            if (!l) got.set(p.key, (l = []));
            l.push(...[a, b, c].map((v) => [v[0], v[1] + 0.015 * U, v[2], ...v.slice(3)]));
          }
        }
        if (!got.size) continue;
        const yF = (P) => {
          const k = skin(Tn, P[0], P[1]);
          return (k ? k.top.y : kMid.top.y) + 0.015 * U;
        };
        const mA = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2];
        moving.push({
          kind: 'spoiler',
          pieces: got,
          axisA: [F0[0], yF(F0), F0[1]],
          axisB: [F1[0], yF(F1), F1[1]],
          test: [mA[0], yF(mA), mA[1]]
        });
      }
    }
    if (S.rudder) {
      const R = S.rudder, A = [my(R.a[0]), mz(R.a[1])], B = [my(R.b[0]), mz(R.b[1])];
      let ny = -(B[1] - A[1]), nz = B[0] - A[0];
      const L = Math.hypot(ny, nz);
      ny /= L;
      nz /= L;
      let d = -(ny * A[0] + nz * A[1]);
      if (ny * A[0] + nz * (A[1] - U) + d < 0) {
        ny = -ny;
        nz = -nz;
        d = -d;
      } // positive aft of the hinge
      const y0 = my(R.y0);
      const got = cut([
        (p) => ny * p[1] + nz * p[2] + d,
        (p) => p[1] - y0
      ], (t) => t.every((p) => Math.abs(p[0] - cx) < 0.9 * U));
      const zAt = (y) => A[1] + ((y - A[0]) * (B[1] - A[1])) / (B[0] - A[0]);
      const yt = (y0 + B[0]) / 2;
      if (R.trim) {
        // modelled deflected: which way is read off the pieces
        let mx = 0, n = 0;
        for (const V of got.values()) for (const v of V) {
          mx += v[0] - cx;
          n++;
        }
        for (const [k, V] of got)
          got.set(
            k,
            swing(
              V,
              [cx, A[0], A[1]],
              [cx, B[0], B[1]],
              R.trim,
              [cx, yt, zAt(yt) - U],
              [mx > 0 ? -1 : 1, 0, 0]
            )
          );
      }
      if (got.size)
        moving.push({
          kind: 'rudder',
          pieces: got,
          axisA: [cx, y0, zAt(y0)],
          axisB: [cx, B[0], zAt(B[0])],
          test: [cx, yt, zAt(yt) - U]
        });
    }
    for (const p of pool) addStatic(p.key, p.V);
  }

  // gear
  const gearV = (names, sel) => {
    const out = {};
    for (const n of names) {
      const m = meshes.get(n);
      if (!m) continue;
      used.add(n);
      const k = matKey.get(m.material);
      const V = meshVerts(m);
      for (let i = 0; i < V.length; i += 3) {
        const c = (V[i][0] + V[i + 1][0] + V[i + 2][0]) / 3;
        if (!sel(c)) continue;
        (out[k] || (out[k] = [])).push(V[i], V[i + 1], V[i + 2]);
      }
    }
    return out;
  };
  const strutTop = (V) => {
    let top = -Infinity;
    for (const v of V) top = Math.max(top, v[1]);
    const t = V.filter((v) => v[1] > top - 0.03);
    const a = [0, 0, 0];
    for (const v of t) {
      a[0] += v[0] / t.length;
      a[1] += v[1] / t.length;
      a[2] += v[2] / t.length;
    }
    return a;
  };
  const centroid = (V) => {
    const a = [0, 0, 0];
    for (const v of V) {
      a[0] += v[0] / V.length;
      a[1] += v[1] / V.length;
      a[2] += v[2] / V.length;
    }
    return a;
  };
  if (M.gear) {
    const parts = gearV(M.gear.nose, () => true);
    const strut = meshVerts(meshes.get(M.gear.nose[2]));
    const top = strutTop(strut);
    const wheel = centroid(meshVerts(meshes.get(M.gear.nose[0])));
    for (const [k, V] of Object.entries(parts))
      moving.push({
        kind: 'gear',
        gear: 'nose',
        key: k,
        V,
        axisA: top,
        axisB: [top[0] + 1, top[1], top[2]],
        test: wheel
      });
  }
  if (M.gear)
    for (const sg of [1, -1]) {
      const sel = (x) => sg * (x - cx) > 0;
      const parts = gearV(M.gear.main, sel);
      const strut = meshVerts(meshes.get(M.gear.main[2])).filter((v) => sel(v[0]));
      const top = strutTop(strut);
      const wheel = centroid(meshVerts(meshes.get(M.gear.main[0])).filter((v) => sel(v[0])));
      for (const [k, V] of Object.entries(parts))
        moving.push({
          kind: 'gear',
          gear: 'main',
          key: k,
          V,
          axisA: top,
          axisB: [top[0], top[1], top[2] + 1],
          test: wheel
        });
    }

  // simple models: the model's own gear, nose about a lateral axis through its strut top, mains (split left /
  // right) about a fore-aft axis through theirs
  if (simpleGear) {
    const topOf = (V) => {
      let top = -Infinity;
      for (const v of V) top = Math.max(top, v[1]);
      const t = V.filter((v) => v[1] > top - 0.3 * U);
      return centroid(t);
    };
    const byMat = (ms, sel) => {
      const out = {};
      for (const m of ms) {
        used.add(m.name);
        const k = matKey.get(m.material);
        const V = vertsOf.get(m);
        for (let i = 0; i < V.length; i += 3) {
          if (!sel((V[i][0] + V[i + 1][0] + V[i + 2][0]) / 3)) continue;
          (out[k] || (out[k] = [])).push(V[i], V[i + 1], V[i + 2]);
        }
      }
      return out;
    };
    const groupV = (o) => {
      const L = [];
      for (const V of Object.values(o))
        for (const v of V) L.push(v);
      return L;
    };
    {
      const parts = byMat(sGear.nose, () => true),
        V = groupV(parts),
        top = topOf(V),
        low = centroid(V.filter((v) => v[1] < groundY + 0.6 * U));
      for (const [k, P] of Object.entries(parts))
        moving.push({
          kind: 'gear',
          gear: 'nose',
          key: k,
          V: P,
          axisA: top,
          axisB: [top[0] + 1, top[1], top[2]],
          test: low
        });
    }
    for (const sg of [1, -1]) {
      const sel = (x) => sg * (x - cx) > 0;
      const parts = byMat(sGear.main, sel), V = groupV(parts);
      if (!V.length) continue;
      const top = topOf(V), low = centroid(V.filter((v) => v[1] < groundY + 0.6 * U));
      for (const [k, P] of Object.entries(parts))
        moving.push({
          kind: 'gear',
          gear: 'main',
          key: k,
          V: P,
          axisA: top,
          axisB: [top[0], top[1], top[2] + 1],
          test: low
        });
    }
  }

  // fuselage with livery: cylindrical UVs in the livery painter's layout (u nose → tail, v round from the belly
  // through game right, top and left), about each cross-section's own centre; triangles across the belly seam
  // get v past 1 (the texture repeats in v)
  const fusV = M.fuselage ? meshVerts(meshes.get(M.fuselage)) : [];
  if (M.fuselage) closeCracks(fusV, 0.05 * U);
  let cockpitUV = null;
  if (M.livery) {
    used.add(M.fuselage);
    const nbin = 96,
      lo = new Array(nbin).fill(Infinity),
      hi = new Array(nbin).fill(-Infinity),
      Lz = bb.max.z - bb.min.z;
    const bin = (z) => Math.max(0, Math.min(nbin - 1, Math.floor(((bb.max.z - z) / Lz) * nbin)));
    for (const v of fusV) {
      const b = bin(v[2]);
      lo[b] = Math.min(lo[b], v[1]);
      hi[b] = Math.max(hi[b], v[1]);
    }
    // section centres, gaps filled and smoothed, then interpolated along z (no jumps between slices)
    let C = lo.map((l, i) => (l === Infinity ? null : (l + hi[i]) / 2));
    for (let i = 0; i < nbin; i++) if (C[i] === null) C[i] = i ? C[i - 1] ?? yc : yc;
    for (let pass = 0; pass < 3; pass++)
      C = C.map((c, i) =>
        (C[Math.max(0, i - 2)] + C[Math.max(0, i - 1)] + c + C[Math.min(nbin - 1, i + 1)]
          + C[Math.min(nbin - 1, i + 2)]) / 5);
    const centre = (z) => {
      const f = Math.max(0, Math.min(nbin - 1.001, ((bb.max.z - z) / Lz) * nbin - 0.5)), i = Math.floor(f);
      return C[i] + (C[i + 1] - C[i]) * (f - i);
    };
    // the barrel is made of very long triangles (nose to tail): slice it every 0.75 m along the length so the
    // UVs follow the curvature (a window row would otherwise run diagonally across each long triangle)
    let FV = fusV;
    for (let z = bb.min.z + 0.75 * U; z < bb.max.z; z += 0.75 * U) {
      const [a, b] = split(FV, (p) => p[2] - z);
      FV = a.concat(b);
    }
    const V = FV.map((v) => {
      const yC = centre(v[2]);
      let a = Math.atan2(-(v[0] - cx), -(v[1] - yC)) / (2 * Math.PI);
      if (a < 0) a += 1;
      return [v[0], v[1], v[2], v[3], v[4], v[5], (bb.max.z - v[2]) / Lz, a];
    });
    for (let i = 0; i < V.length; i += 3) {
      const t = [V[i], V[i + 1], V[i + 2]], vs = t.map((q) => q[7]);
      if (Math.max(...vs) - Math.min(...vs) > 0.5) for (const q of t) if (q[7] < 0.5) q[7] += 1;
    }
    addStatic(matKey.get(meshes.get(M.fuselage).material), V);
    // windshield outlines: rays from the front / side onto the nose surface, hit points in livery UVs
    if (M.cockpit) {
      const uvOf = (p) => {
        let a = Math.atan2(-(p[0] - cx), -(p[1] - centre(p[2]))) / (2 * Math.PI);
        if (a < 0) a += 1;
        return [(bb.max.z - p[2]) / Lz, a];
      };
      const ray = (o, d) => {
        // nearest hit (Möller–Trumbore) on the fuselage
        let best = Infinity;
        for (let i = 0; i < fusV.length; i += 3) {
          const a = fusV[i], b = fusV[i + 1], c = fusV[i + 2];
          const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const pv = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
          const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2];
          if (Math.abs(det) < 1e-12) continue;
          const tv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]],
            uu = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det;
          if (uu < 0 || uu > 1) continue;
          const qv = [
            tv[1] * e1[2] - tv[2] * e1[1],
            tv[2] * e1[0] - tv[0] * e1[2],
            tv[0] * e1[1] - tv[1] * e1[0]
          ];
          const vv = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det;
          if (vv < 0 || uu + vv > 1) continue;
          const t = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det;
          if (t > 0 && t < best) best = t;
        }
        return best === Infinity ? null : [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
      };
      const outline = (P, hitOf) => {
        const out = [];
        for (let k = 0; k < P.length; k++) {
          const [a, b] = [P[k], P[(k + 1) % P.length]];
          for (let i = 0; i < 8; i++) {
            const h = hitOf(a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8);
            if (h) out.push(uvOf(h));
          }
        }
        return out;
      };
      cockpitUV = [
        ...M.cockpit.front.map((P) => outline(P, (x, h) => ray([cx - x * U, yc + h * U, bb.max.z + 20 * U], [0, 0, -1]))),
        ...M.cockpit.side.map((P) => outline(P, (dz, h) => ray([cx - 20 * U, yc + h * U, bb.max.z - dz * U], [1, 0, 0]))),
      ];
    }
  }

  // everything else is static
  for (const m of all)
    if (!used.has(m.name)) addStatic(matKey.get(m.material), vertsOf.get(m) || meshVerts(m));

  // ailerons (outboard of the flaps) and elevators (on the tailplane), cut out of the static pieces of every
  // model. Their outline is measured here: the wing or tailplane is sliced across at a span station and its leading
  // and trailing edges are read off; the hinge runs at a fraction of the local chord ahead of the trailing edge, at
  // mid-thickness, straight from the inner to the outer end (it follows the dihedral). A model may give the span
  // stations itself (M.ctl.ail / M.ctl.elev, metres from the centreline).
  if (!M.pre) {
    const C = M.ctl || {}, Lm = M.lengthM;
    const wTo = C.split || 0.78, tFrom = C.split || 0.72; // the wing ends / the tailplane starts at these fractions of the length
    const dOf = (p) => (bb.max.z - p[2]) * s, mzD = (d) => bb.max.z - d * U;
    const sOf = (p, sg) => sg * (p[0] - cx) * s, X = (sg, st) => cx + sg * st * U;
    const tris = [];
    for (const [key, V] of statics)
      for (let i = 0; i < V.length; i += 3) tris.push([V[i], V[i + 1], V[i + 2], key]);
    const pick = (sg, s0, s1, d0, d1) => tris.filter(([a, b, c]) => {
      const sa = sOf(a, sg), sb = sOf(b, sg), sc = sOf(c, sg), da = dOf(a), db = dOf(b), dc = dOf(c);
      return Math.max(sa, sb, sc) >= s0
        && Math.min(sa, sb, sc) <= s1
        && Math.max(da, db, dc) >= d0
        && Math.min(da, db, dc) <= d1;
    });
    // leading / trailing edge (m aft of the nose) where the plane x = station cuts the pieces between d0 and d1
    const slice = (Tn, sg, st, d0, d1) => {
      let le = Infinity, te = -Infinity;
      const x = X(sg, st);
      for (const t of Tn)
        for (let k = 0; k < 3; k++) {
          const a = t[k], b = t[(k + 1) % 3], fa = a[0] - x, fb = b[0] - x;
          if ((fa < 0) === (fb < 0)) continue;
          const d = dOf(lerpV(a, b, fa / (fa - fb)));
          if (d < d0 || d > d1) continue;
          le = Math.min(le, d);
          te = Math.max(te, d);
        }
      return le < te ? { le, te } : null;
    };
    const vhits = (Tn, px, pz) => {
      // skin heights straight down through (px, pz), highest first
      const out = [];
      for (const [a, b, c] of Tn) {
        const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(det) < 1e-12) continue;
        const l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / det;
        const l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / det, l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        out.push(l1 * a[1] + l2 * b[1] + l3 * c[1]);
      }
      return out.sort((p, q) => q - p);
    };
    const surface = (kind, sg, s0, s1, d0, d1, frac, hingeAt) => {
      if (!(s1 > s0 + 0.5)) return;
      const Tn = pick(sg, s0 - 0.5, s1 + 0.5, d0, d1);
      const sec = (st) => {
        const c = slice(Tn, sg, st, d0, d1);
        if (!c) return null;
        const hd = hingeAt ? hingeAt(st) : c.te - frac * (c.te - c.le), H = vhits(Tn, X(sg, st), mzD(hd));
        if (!H.length) return null;
        return { hd, te: c.te, top: H[0], bot: H.length > 1 ? H[H.length - 1] : H[0] - 0.1 * U };
      };
      const A = sec(s0), B = sec(s1);
      if (!A || !B) return;
      const lin = (a, b) => (p) => a + ((b - a) * (sOf(p, sg) - s0)) / (s1 - s0);
      const yT = lin(A.top, B.top),
        yB = lin(A.bot, B.bot),
        m = 0.12 * U,
        trim = (kind === 'elevator' && C.elevTrim) || 0,
        mb = trim ? 0.6 * U : m;
      const fs = [
        (p) => sOf(p, sg) - s0,
        (p) => s1 - sOf(p, sg),
        vplane(
          [X(sg, s0), mzD(A.hd)],
          [X(sg, s1), mzD(B.hd)],
          [X(sg, (s0 + s1) / 2), mzD((A.te + B.te) / 2)]
        ),
        (p) => yT(p) + m - p[1],
        (p) => p[1] - yB(p) + mb,
        (p) => d1 - dOf(p)
      ];
      const got = new Map();
      for (const [key, V] of statics) {
        const [inside, rest] = region(V, fs);
        if (!inside.length) continue;
        got.set(key, inside);
        statics.set(key, rest);
      }
      if (!got.size) return;
      const axisA = [X(sg, s0), (A.top + A.bot) / 2, mzD(A.hd)],
        axisB = [X(sg, s1), (B.top + B.bot) / 2, mzD(B.hd)];
      const mid = lerpV(axisA, axisB, 0.5);
      if (trim)
        for (const [k, V] of got)
          got.set(k, swing(V, axisA, axisB, trim, [mid[0], mid[1], mid[2] - 0.5 * U], [0, 1, 0]));
      moving.push({
        kind,
        side: sg > 0 ? 'L' : 'R',
        pieces: got,
        axisA,
        axisB,
        test: [mid[0], mid[1], mid[2] - 0.5 * U]
      }); // model +x = game left
    };
    // wing: from just outboard of the last flap to 93 % of the semi-span (short of the winglet)
    const flapEnd = M.simple
      ? Math.max(...M.surf.flaps.map((f) => f[1]))
      : Math.max(...M.flaps.map((f) => f[1])) * s;
    let semi = 0, tip = 0;
    for (const [a] of tris) {
      const d = dOf(a), st = Math.abs(a[0] - cx) * s;
      if (d < wTo * Lm) semi = Math.max(semi, st);
      else if (d > tFrom * Lm) tip = Math.max(tip, st);
    }
    const ail = C.ail || [flapEnd + 0.15, 0.93 * semi];
    // tailplane: edge to edge, from the fuselage side to the tip. Near the root a slice across the tailplane
    // also cuts the tail cone and the fin, so the hinge line is laid through two outboard stations and carried in
    // to the root; the root is where the skin straight through that line stops being the fuselage (no thicker than
    // 1.5 times the tailplane's own thickness, carried in the same way), the tip the last station it still meets
    const fr = C.elevFrac || 0.3, Tt = pick(1, 0, tip + 0.5, tFrom * Lm, Lm + 1);
    const hAt = (st) => {
      const c = slice(Tt, 1, st, tFrom * Lm, Lm + 1);
      return c && c.te - fr * (c.te - c.le);
    };
    const sa = 0.5 * tip, sb = 0.85 * tip, ha = hAt(sa), hb = hAt(sb);
    const hLine = ha != null && hb != null ? (st) => ha + ((hb - ha) * (st - sa)) / (sb - sa) : null;
    const thick = (st) => {
      const H = vhits(Tt, X(1, st), mzD(hLine(st)));
      return H.length > 1 ? (H[0] - H[H.length - 1]) * s : null;
    };
    let root = C.elev && C.elev[0], end = C.elev && C.elev[1];
    if (hLine) {
      const ta = thick(sa), tb = thick(sb);
      if (root == null && ta && tb)
        for (let st = 0.2; st < sa; st += 0.05) {
          const t = thick(st);
          if (t != null && t <= 1.5 * (ta + ((tb - ta) * (st - sa)) / (sb - sa))) {
            root = st + 0.05;
            break;
          }
        }
      if (end == null)
        for (let st = tip; st > sb; st -= 0.02)
          if (thick(st) != null) {
            end = st - 0.02;
            break;
          }
    }
    const elev = [root ?? 0.3 * tip, end ?? tip - 0.2];
    for (const sg of [1, -1]) {
      surface('aileron', sg, ail[0], ail[1], 0, wTo * Lm, C.ailFrac || 0.27);
      surface('elevator', sg, elev[0], elev[1], tFrom * Lm, Lm + 1, fr, hLine);
    }
  }

  // slats. Each panel is a copy of the wing's nose, from the leading edge back to a slanted plane (from the
  // slat's trailing edge on the upper skin down to its lip under the nose), closed behind by a plain plate; the wing
  // itself stays whole behind it, so nothing changes with the slats in. The panel's path is worked out here in the game
  // frame on the wing's own skin: its trailing edge slides forward along the upper surface while it tilts nose down,
  // lifted wherever the skin under it would come through. Travel goes with the local slat width at both ends, so a
  // panel keeps its proportions along the taper.
  if (M.slats) {
    const dOf = (p) => (bb.max.z - p[2]) * s, Z = (d) => bb.max.z - d * U;
    const leOf = M.slats.le || M.surf.le, teOf = M.surf ? M.surf.te : (st) => (bb.max.z - M.te(st * U)) * s;
    const widthOf = (st) => {
      const c = teOf(st) - leOf(st);
      return Math.min(0.15 * c, 0.4 + 0.06 * c);
    };
    // the triangles round the leading edges, picked out once: [a, b, c, key, x from, to, z from, to]
    const edge = [];
    {
      const E = M.slats.span,
        s0 = E[0][0] - 0.3,
        s1 = E[E.length - 1][1] + 0.3,
        d0 = leOf(s0) - 1,
        d1 = leOf(s1) + 2 * widthOf(s0) + 1;
      const x1 = s1 * U, x0 = s0 * U, zHi = bb.max.z - d0 * U, zLo = bb.max.z - d1 * U;
      for (const [key, V] of statics)
        for (let k = 0; k < V.length; k += 3) {
          const a = V[k],
            b = V[k + 1],
            c = V[k + 2],
            z0 = Math.min(a[2], b[2], c[2]),
            z1 = Math.max(a[2], b[2], c[2]);
          if (z0 > zHi || z1 < zLo) continue;
          const lo = Math.min(a[0], b[0], c[0]), hi = Math.max(a[0], b[0], c[0]);
          if ((hi - cx < x0 || lo - cx > x1) && (cx - lo < x0 || cx - hi > x1)) continue;
          edge.push([a, b, c, key, lo, hi, z0, z1]);
        }
    }
    for (const sg of [1, -1])
      for (const [from, to, n] of M.slats.span)
        for (let i = 0; i < n; i++) {
          const s0 = from + ((to - from) * i) / n,
            s1 = from + ((to - from) * (i + 1)) / n,
            X = (st) => cx + sg * st * U,
            sOf = (p) => sg * (p[0] - cx) * s;
          const near = new Map(), Tn = [];
          const dA = Math.min(leOf(s0), leOf(s1)) - 1,
            dB = Math.max(leOf(s0), leOf(s1)) + 2 * widthOf(s0) + 1;
          const xa = X(s0 - 0.3),
            xb = X(s1 + 0.3),
            x0 = Math.min(xa, xb),
            x1 = Math.max(xa, xb),
            zHi = Z(dA),
            zLo = Z(dB);
          for (const t of edge) {
            if (t[5] < x0 || t[4] > x1 || t[6] > zHi || t[7] < zLo) continue;
            if (!near.has(t[3])) near.set(t[3], []);
            near.get(t[3]).push(t[0], t[1], t[2]);
            Tn.push(t);
          }
          const hits = (x, z) => {
            // skin heights under (x, z), highest first
            const out = [];
            for (const [a, b, c, , xLo, xHi, z0, z1] of Tn) {
              if (x < xLo || x > xHi || z < z0 || z > z1) continue;
              const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
              if (Math.abs(det) < 1e-12) continue;
              const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det,
                l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det,
                l3 = 1 - l1 - l2;
              if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) out.push(l1 * a[1] + l2 * b[1] + l3 * c[1]);
            }
            return out.sort((p, q) => q - p);
          };
          // wing skins at a station: the top hit and the lowest one within a wing's thickness of it (not the nacelle)
          const skin = (st, d) => {
            const H = hits(X(st), Z(d));
            if (!H.length) return null;
            const lim = H[0] - 0.18 * (teOf(st) - leOf(st)) * U;
            return { top: H[0], bot: H.filter((y) => y >= lim).pop() };
          };
          // leading edge at a station: the foremost point of the section within the wing's own height
          const sec = (st) => {
            const w = widthOf(st), k = skin(st, leOf(st) + w + 0.2);
            if (!k) return null;
            let le = Infinity;
            const x = X(st), m = 0.1 * w * U;
            for (const t of Tn)
              for (let j = 0; j < 3; j++) {
                const a = t[j], b = t[(j + 1) % 3], fa = a[0] - x, fb = b[0] - x;
                if ((fa < 0) === (fb < 0)) continue;
                const p = lerpV(a, b, fa / (fa - fb)), d = dOf(p);
                if (p[1] < k.top + m && p[1] > k.bot - m && d > leOf(st) - 0.9) le = Math.min(le, d);
              }
            const T0 = le < Infinity && skin(st, le + w), B0 = le < Infinity && skin(st, le + 0.3 * w);
            return T0 && B0 ? { st, w, le, top: T0.top, bot: B0.bot } : null;
          };
          const A = sec(s0 + 0.02), B = sec(s1 - 0.02);
          if (!A || !B) continue;
          const mix = (k) => (p) => A[k] + ((B[k] - A[k]) * (sOf(p) - A.st)) / (B.st - A.st);
          const W = mix('w'), L = mix('le'), yT = mix('top'), yB = mix('bot');
          const back = (p) => {
            // ahead of the slanted plane
            const w = W(p), f = Math.max(0, Math.min(1.5, (yT(p) - p[1]) / (yT(p) - yB(p))));
            return L(p) + w * (1 - 0.7 * f) - dOf(p);
          };
          const fs = [
            (p) => sOf(p) - s0,
            (p) => s1 - sOf(p),
            (p) => yT(p) + 0.12 * W(p) * U - p[1],
            (p) => p[1] - yB(p) + 0.12 * W(p) * U,
            (p) => dOf(p) - L(p) + 0.15 * W(p),
            back
          ];
          const pieces = new Map();
          for (const [key, V] of near) {
            const [inside] = region(V, fs);
            if (inside.length) pieces.set(key, inside);
          }
          if (!pieces.size) continue;
          // the plate behind: skin heights along the trailing edge and the lip
          const NC = Math.max(2, Math.ceil((s1 - s0) / 0.8)), cap = [];
          const rows = [];
          for (let j = 0; j <= NC; j++) {
            const st = s0 + 0.02 + ((s1 - s0 - 0.04) * j) / NC,
              q = [X(st), 0, 0],
              a = skin(st, L(q) + W(q)),
              b = skin(st, L(q) + 0.3 * W(q));
            if (a && b)
              rows.push([
                toGame([X(st), a.top, Z(L(q) + W(q))]),
                toGame([X(st), b.bot, Z(L(q) + 0.3 * W(q))])
              ]);
          }
          for (let j = 0; j + 1 < rows.length; j++) {
            const [a, b] = rows[j], [c, d] = rows[j + 1];
            cap.push(...a, ...b, ...d, ...a, ...d, ...c);
          }
          // the path, game frame (y up, z aft)
          const mA = [X(A.st), A.top, Z(A.le + A.w)], mB = [X(B.st), B.top, Z(B.le + B.w)];
          const gA = new THREE.Vector3(...toGame(mA)),
            gB = new THREE.Vector3(...toGame(mB)),
            dir0 = gB.clone().sub(gA).normalize();
          const probes = [];
          for (const t of [0.04, 0.5, 0.96]) {
            const st = A.st + (B.st - A.st) * t, q = [X(st), 0, 0];
            for (let j = 0; j < 10; j++) {
              const d = L(q) + W(q) * (0.04 + 0.1 * j), h = skin(st, d);
              if (h) probes.push(new THREE.Vector3(...toGame([X(st), h.top, Z(d)])));
            }
          }
          const gY = (y) => (y - groundY) * s - cgHeight;
          const topAt = (x, z) => {
            const H = hits(cx - x / s, zc - z / s);
            return H.length ? gY(H[0]) : null;
          };
          const path = [], wm = (A.w + B.w) / 2;
          for (let j = 0; j <= 8; j++) {
            const p = j / 8, g = 0.025 * Math.min(1, p * 4);
            const at = (E, G) => {
              const z = G.z - SLAT.fwd * p * E.w, y = topAt(G.x, z);
              return new THREE.Vector3(G.x, (y ?? G.y) + g * E.w, z);
            };
            const P = at(A, gA), Q = at(B, gB), dir = Q.clone().sub(P).normalize();
            const q = new THREE.Quaternion().setFromAxisAngle(dir, (dir.x > 0 ? -1 : 1) * SLAT.tilt * DEG * p).multiply(new THREE.Quaternion().setFromUnitVectors(dir0, dir));
            let up = 0;
            for (const v of probes) {
              const u = v.clone().sub(gA).applyQuaternion(q).add(P), y = topAt(u.x, u.z);
              if (y != null) up = Math.max(up, y + 0.4 * g * wm - u.y);
            }
            P.y += up;
            path.push({ p: P.toArray(), q: q.toArray(), up: up / wm });
          }
          moving.push({
            kind: 'slat',
            side: sg > 0 ? 'L' : 'R',
            pieces,
            axisA: mA,
            axisB: mB,
            test: mA,
            cap,
            path
          });
        }
  }

  // simple models come with dozens of plain-colour materials (60 on the 737-800, 77 on
  // the A350): every untextured static piece goes into one vertex-coloured mesh, so the model costs a handful of
  // draw calls instead of one per material
  if (sleeves) {
    const cut = cutSleeves(sleeves, statics, toGame, region);
    burnEngines(id, sleeves, statics, cut, toGame, mats, region);
    moving.push(...cut);
  }
  let vcGeo = null;
  if (M.simple) {
    const plain = [...statics].filter(([key]) => !mats[key].map);
    if (plain.length > 1) {
      let n = 0;
      for (const [, V] of plain) n += V.length;
      const col = new Float32Array(n * 3), VV = [];
      let i = 0, sh = 0;
      for (const [key, V] of plain) {
        const c = mats[key].lin;
        for (const v of V) {
          VV.push(v);
          col.set(c, i * 3);
          i++;
        }
        sh += mats[key].shininess * V.length;
        statics.delete(key);
      }
      mats._vc = { map: null, color: 0xffffff, shininess: Math.round(sh / n), metal: 0, vc: true };
      vcGeo = { key: '_vc', ...geomOf(VV), col };
    }
  }
  // moving surfaces cut from several meshes: plain-colour pieces as one vertex-coloured mesh, textured ones
  // each on their own, all on the surface's pivot (the first as the part, the rest as extras)
  for (const p of moving)
    if (p.pieces) {
      const list = [], VV = [], cols = [];
      for (const [key, V] of p.pieces) {
        if (mats[key].map) {
          list.push({ key, V });
          continue;
        }
        for (const v of V) {
          VV.push(v);
          cols.push(...mats[key].lin);
        }
      }
      if (VV.length) {
        if (!mats._vc) mats._vc = { map: null, color: 0xffffff, shininess: 30, metal: 0, vc: true };
        list.unshift({ key: '_vc', V: VV, col: new Float32Array(cols) });
      }
      Object.assign(p, {
        key: list[0].key,
        V: list[0].V,
        col: list[0].col,
        extra: list.slice(1),
        pieces: null
      });
    }
  // to game frame
  const staticGeo = [...statics].map(([key, V]) => ({ key, ...geomOf(V) }));
  if (vcGeo) staticGeo.push(vcGeo);
  const fillTo = (L) => L.map((q) => [...toGame(q), q[3], q[4]]);
  const movingGeo = moving.map((p) => ({
    ...p, ...geomOf(p.V), V: null, axisA: toGame(p.axisA), axisB: toGame(p.axisB), test: toGame(p.test), origin: p.origin && toGame(p.origin), filler: p.filler
      && { top: fillTo(p.filler.top), bot: fillTo(p.filler.bot), key: p.filler.key, flat: p.filler.flat },
    extra: p.extra && p.extra.map((e) => ({ key: e.key, ...geomOf(e.V), col: e.col })),
    skirt: p.skirt
      && {
      key: p.skirt.key,
      seg: p.skirt.seg.map(([a, b, ci]) => [[...toGame(a), a[6], a[7]], [...toGame(b), b[6], b[7]], ci]),
      cs: p.skirt.cs.map(toGame)
    }
  }));

  // light positions (game frame)
  const sp = M.lightSpots
    ? M.lightSpots({ cx, bb, zNoseW, wingV: meshVerts(wing), fusV, hitsAt })
    : autoLights({ cx, bb, zNoseW, allV, U, yc, land: M.land });
  const tipR = toGame(sp.tip); // model +x side -> game -x (left)
  const lights = {
    navL: tipR, navR: [-tipR[0], tipR[1], tipR[2]],
    tail: toGame(sp.tail), beaconT: toGame(sp.beaconT), beaconB: toGame(sp.beaconB),
    landL: toGame(sp.landL), landR: toGame(sp.landR), taxi: sp.taxi && toGame(sp.taxi),
  };
  const noseZ = toGame([cx, yc, bb.max.z])[2];
  // the tip's leading edge measured on the fin itself (finLE): the foremost vertex on the centreline in the
  // top 12 % of the fin. finTipLE (85 % of the way back along the fin's bounding box, kept for the rear view and the
  // tail light) lies behind the real tip on the A350, 787 and A320neo, so the fin-top camera, 0.6 m behind it, sat
  // over the fin and its 1 m near plane cut the tip open at the bottom of the view.
  const Hfb = fb.max.y - fb.min.y;
  let le = null;
  for (const v of fin ? meshVerts(fin) : allV)
    if (Math.abs(v[0] - cx) < 0.4 * U
      && v[1] > fb.max.y - 0.12 * Hfb
      && v[1] <= fb.max.y + 1e-6
      && v[2] >= fb.min.z - 1e-6
      && v[2] <= fb.max.z + 1e-6
      && (!le || v[2] > le[2]))
      le = v;
  const finTipLE = toGame([cx, fb.max.y, fb.max.z - (fb.max.z - fb.min.z) * 0.85]);
  const finLE = le ? toGame([cx, fb.max.y, le[2]]) : finTipLE; // the fin-top camera's mount
  // the rudder-tip light sits on the fin's own trailing edge at the top (it was a fixed 2.6 m
  // behind the tip's leading edge, which left it hanging in the air behind short fins such as the 737 MAX's)
  let te = null;
  for (const v of fin ? meshVerts(fin) : allV)
    if (Math.abs(v[0] - cx) < 0.4 * U
      && v[1] > fb.max.y - 0.12 * Hfb
      && v[1] <= fb.max.y + 1e-6
      && v[2] >= fb.min.z - 1e-6
      && v[2] <= fb.max.z + 1e-6
      && (!te || v[2] < te[2]))
      te = v;
  const finTipTE = te && toGame([cx, te[1], te[2]]);
  // area lit by the logo lights: the fuselage side between the cockpit and the wing root
  const logo = {
    z0: noseZ + (M.logoZ0 ?? 4.5),
    z1: M.logoZ1 == null ? noseZ + 12 : toGame([cx, yc, M.logoZ1])[2] - 1.0,
    ring: 0.6 * (bb.max.x - bb.min.x) / 2 * s
  };
  const bake = M.bake ? bakeData({ all, vertsOf, matKey, mats, cx, yc, s, U, bb, fb }) : null;
  return {
    M, mats, bake, fusKey: M.fuselage ? matKey.get(meshes.get(M.fuselage).material) : null, finKey, staticGeo, movingGeo, lights, cgHeight, noseZ, finTipLE, finLE, finTipTE, logo,
    winglet: M.winglet ? wingletRoot(M.winglet, vertsOf, all, cx, s, toGame) : null,
    hasGear: !!M.gear || simpleGear, wheelbase: zNoseW != null ? (zNoseW - zMain) * s : null, cockpitUV, yc: (yc - groundY) * s, len: M.lengthM
  };
}

// ---------------------------------------------------------------- built winglet (v1.12 second round)
// root section of the cut wing (game frame, the side with game x > 0): leading and trailing edge at x0
function wingletRoot(W, vertsOf, all, cx, s, toGame) {
  let le = null, te = null;
  for (const m of all)
    for (const v of vertsOf.get(m)) {
      const X = Math.abs(v[0] - cx) * s;
      if (X < W.x0 - 0.25 || X > W.x0 + 0.06) continue;
      const g = toGame(v);
      g[0] = Math.abs(g[0]);
      if (!le || g[2] < le[2]) le = g;
      if (!te || g[2] > te[2]) te = g;
    }
  if (!le || !te) return null;
  const y = (le[1] + te[1]) / 2;
  return { x: W.x0, y, zLE: le[2], zTE: te[2], ...W };
}
// both winglets as one mesh: a thin lofted surface that bends up from the tip chord and runs straight on
function buildWinglets(R, color) {
  const pos = [], N = 14, th = 0.07;
  const bendA = (90 - R.cant) * DEG, Lb = R.r * bendA, Ls = Math.max(0.1, R.h - R.r * (1 - Math.cos(bendA)));
  const total = Lb + Ls, c0 = R.zTE - R.zLE;
  // the straight part leans out by the cant: direction (sin cant, cos cant)
  const pt = (t) => {
    const a = t * total;
    if (a <= Lb) {
      const q = a / R.r;
      return { l: R.r * Math.sin(q), u: R.r * (1 - Math.cos(q)), n: [Math.cos(q), -Math.sin(q)] };
    }
    const e = a - Lb, ca = Math.cos(bendA), sa = Math.sin(bendA);
    return {
      l: R.r * sa + e * Math.sin(R.cant * DEG),
      u: R.r * (1 - ca) + e * Math.cos(R.cant * DEG),
      n: [Math.cos(R.cant * DEG), -Math.sin(R.cant * DEG)]
    };
  };
  const rows = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = pt(t), k = Math.pow(t, 1.3);
    const chord = c0 + (R.tipChord - c0) * k;
    const zle = R.zLE + (c0 - chord) * 0.7 * k + R.sweep * k, zte = zle + chord;
    const tk = th * (1 - 0.6 * t);
    rows.push({ l: R.x + p.l, u: R.y + p.u, n: p.n, zle, zte, tk });
  }
  for (const sg of [1, -1]) {
    const P = (r, z, side) => [sg * (r.l + r.n[0] * r.tk * side), r.u + r.n[1] * r.tk * side, z];
    for (let i = 0; i < N; i++) {
      const a = rows[i], b = rows[i + 1];
      for (const side of [1, -1]) {
        const A0 = P(a, a.zle, side), A1 = P(a, a.zte, side), B0 = P(b, b.zle, side), B1 = P(b, b.zte, side);
        pos.push(...A0, ...A1, ...B1, ...A0, ...B1, ...B0);
      }
      // leading and trailing edges closed
      for (const [za, zb] of [[a.zle, b.zle], [a.zte, b.zte]]) {
        const zA = za === a.zle ? a.zle : a.zte, zB = zb;
        const p0 = P(a, zA, 1), p1 = P(a, zA, -1), q0 = P(b, zB, 1), q1 = P(b, zB, -1);
        pos.push(...p0, ...p1, ...q1, ...p0, ...q1, ...q0);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhongMaterial({
    color,
    shininess: 40,
    specular: 0x333333,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ---------------------------------------------------------------- livery baked into a texture atlas
// models with bake: true. Every atlas triangle is kept with its 3-D position in metres
// (X game right, Y above the fuselage centreline, D aft of the nose) and sorted into fuselage, fin, engine,
// wingtip or other (left as drawn). bakeLivery then fills each fuselage / fin texel with the colour the livery
// painter (livery.js) gives that point of the body, in the same layouts the repainted 787 uses, and multiplies
// in the texel's own shading: panel lines, doors and windows stay, the model's own coloured paint goes.
function bakeData({ all, vertsOf, matKey, mats, cx, yc, s, U, bb, fb }) {
  const L = (bb.max.z - bb.min.z) * s, half = ((bb.max.x - bb.min.x) / 2) * s;
  const M3 = (v) => [-(v[0] - cx) * s, (v[1] - yc) * s, (bb.max.z - v[2]) * s];
  const keys = new Set(), tris = [];
  let atlas = null;
  for (const m of all) {
    const key = matKey.get(m.material), mt = mats[key];
    if (!mt || !mt.map) continue;
    atlas = atlas || mt.map;
    keys.add(key);
    const V = vertsOf.get(m) || meshVerts(m);
    for (let i = 0; i + 2 < V.length; i += 3)
      tris.push([V[i], V[i + 1], V[i + 2]].map((v) => [...M3(v), v[6], v[7]]));
  }
  // fuselage section centres every 0.5 m along the length (the nose and the tail cone sit off the axis): the
  // crown line less the section's half-width above the wing (the belly fairing would pull a top/bottom middle
  // down and make the livery's stripes wave)
  const nb = Math.ceil(L / 0.5) + 1, bin = (D) => Math.max(0, Math.min(nb - 1, Math.round(D / 0.5)));
  // points over the surface, not only the vertices: the barrel is a few long triangles from nose to tail
  const pts = [];
  for (const t of tris) {
    if (t.every((v) => Math.abs(v[0]) > 2.2 || Math.abs(v[1]) > 2.6)) continue;
    const e = Math.max(...[0, 1, 2].map((i) =>
      Math.hypot(t[i][0] - t[(i + 1) % 3][0], t[i][1] - t[(i + 1) % 3][1], t[i][2] - t[(i + 1) % 3][2])));
    const n = Math.min(160, Math.ceil(e / 0.3));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const a = i / n, b = j / n, c = 1 - a - b;
        pts.push([
          a * t[0][0] + b * t[1][0] + c * t[2][0],
          a * t[0][1] + b * t[1][1] + c * t[2][1],
          a * t[0][2] + b * t[1][2] + c * t[2][2]
        ]);
      }
  }
  const crown = new Array(nb).fill(-Infinity), wid = new Array(nb).fill(0);
  for (const [X, Y, D] of pts)
    if (Math.abs(X) < 0.35 && Math.abs(Y) < 2.4) crown[bin(D)] = Math.max(crown[bin(D)], Y);
  for (const [X, Y, D] of pts) {
    const b = bin(D);
    if (Math.abs(X) < 2.15 && Y < 2.4 && Y > crown[b] - 1.6) wid[b] = Math.max(wid[b], Math.abs(X));
  }
  let C = crown.map((c, i) => (c === -Infinity || !wid[i] ? null : c - wid[i]));
  for (let i = 0; i < nb; i++) if (C[i] === null) C[i] = i ? C[i - 1] ?? 0 : 0;
  for (let pass = 0; pass < 4; pass++)
    C = C.map((c, i) =>
      (C[Math.max(0, i - 2)] + C[Math.max(0, i - 1)] + c + C[Math.min(nb - 1, i + 1)]
        + C[Math.min(nb - 1, i + 2)]) / 5);
  // fin box (metres) and the livery painter's fin layout, as for the 787
  const fMinY = (fb.min.y - yc) * s,
    Hf = (fb.max.y - fb.min.y) * s,
    span = (Hf * 10) / 6.6,
    yL = fMinY + 0.53 * Hf;
  const finTris = tris.filter((t) => t.every(([X, Y, D]) => Math.abs(X) < 0.8 && Y > fMinY - 0.05 && D > 0.6 * L));
  const sec = (sel) => {
    let a = Infinity, b = -Infinity, ys = 0, n = 0;
    for (const t of finTris)
      for (const v of t)
        if (sel(v)) {
          a = Math.min(a, v[2]);
          b = Math.max(b, v[2]);
          ys += v[1];
          n++;
        }
    return { dm: (a + b) / 2, y: ys / Math.max(1, n) };
  };
  const rs = sec((v) => v[1] < fMinY + 0.25 * Hf), ts = sec((v) => v[1] > fMinY + 0.75 * Hf);
  const dL = rs.dm + ((ts.dm - rs.dm) * (yL - rs.y)) / ((ts.y - rs.y) || 1);
  // classes: 1 fuselage, 2 fin, 3 engine nacelle, 4 wingtip
  const cls = tris.map((t) => {
    const X = (t[0][0] + t[1][0] + t[2][0]) / 3,
      Y = (t[0][1] + t[1][1] + t[2][1]) / 3,
      D = (t[0][2] + t[1][2] + t[2][2]) / 3,
      ax = Math.abs(X);
    if (ax < 0.8 && Y > fMinY + 0.1 && D > 0.6 * L) return 2;
    if (ax < 2.15 && Y > -2.4 && Y < 2.4 && D > 0.05) return 1;
    if (ax > 3.8 && ax < 7.6 && Y < -0.6 && D < 0.55 * L) return 3;
    return 0; // (the wingtip: a built winglet carries the winglet colour)
  });
  return { atlas, keys: [...keys], tris, cls, C, L, fin: { fMinY, Hf, span, dL } };
}

const bakeCache = new Map();
function bakeLivery(T, liv, spec, F0) {
  const B = T.bake, img = B.atlas && B.atlas.image;
  if (!img || !img.width) return null;
  const key = `${spec.glb || spec.id}|${JSON.stringify(liv)}`;
  if (bakeCache.has(key)) return bakeCache.get(key);
  const t0 = performance.now();
  const W = img.width, H = img.height;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, W, H), px = id.data, orig = new Uint8ClampedArray(px);
  const grab = (tex) => {
    const c = tex.image, d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    tex.dispose();
    return { w: c.width, h: c.height, d: d.data };
  };
  const fus = grab(paintFuselage(liv, F0, spec, { cockpit: false, windows: false })),
    tail = grab(paintTail(liv));
  const hex = (h) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const engC = hex(liv.engine), tipC = hex(liv.winglet || liv.primary);
  const sample = (S, u, v, out) => {
    const x = Math.max(0, Math.min(S.w - 1, Math.floor(u * S.w))),
      y = Math.max(0, Math.min(S.h - 1, Math.floor((1 - v) * S.h))),
      i = (y * S.w + x) * 4;
    out[0] = S.d[i];
    out[1] = S.d[i + 1];
    out[2] = S.d[i + 2];
  };
  const { C, L, fin } = B, nb = C.length;
  const centre = (D) => {
    const f = Math.max(0, Math.min(nb - 1.001, D / 0.5)), i = Math.floor(f);
    return C[i] + (C[i + 1] - C[i]) * (f - i);
  };
  // the skin's own brightness: 70th percentile of the unpainted grey fuselage texels at triangle centres, so
  // plain skin comes out at the livery colour and the old titles leave no lighter ghost
  const ls = [];
  for (let k = 0; k < B.tris.length; k++)
    if (B.cls[k] === 1) {
      const t = B.tris[k],
        x = Math.floor(((t[0][3] + t[1][3] + t[2][3]) / 3) * W),
        y = Math.floor(((t[0][4] + t[1][4] + t[2][4]) / 3) * H),
        i = (Math.min(H - 1, y) * W + Math.min(W - 1, x)) * 4;
      const r = orig[i], gg = orig[i + 1], b = orig[i + 2];
      if (Math.max(r, gg, b) - Math.min(r, gg, b) <= 16) ls.push(0.3 * r + 0.59 * gg + 0.11 * b);
    }
  ls.sort((a, b) => a - b);
  const ref = Math.max(150, ls.length ? ls[Math.floor(ls.length * 0.7)] : 232);
  const col = [0, 0, 0];
  for (let k = 0; k < B.tris.length; k++) {
    const c = B.cls[k];
    if (!c) continue;
    const t = B.tris[k];
    const P = t.map((v) => [v[3] * W, v[4] * H]);
    const det = (P[1][1] - P[2][1]) * (P[0][0] - P[2][0]) + (P[2][0] - P[1][0]) * (P[0][1] - P[2][1]);
    if (Math.abs(det) < 1e-6) continue;
    const right = (t[0][0] + t[1][0] + t[2][0]) > 0;
    // 1.5 px of overdraw past each edge, so no seam of the old paint shows where the texture is filtered
    const el = [0, 1, 2].map((i) =>
      Math.hypot(P[(i + 2) % 3][0] - P[(i + 1) % 3][0], P[(i + 2) % 3][1] - P[(i + 1) % 3][1]) || 1);
    const eps = el.map((e) => (-1.5 * e) / Math.abs(det));
    const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]) - 2)),
      x1 = Math.min(W - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0]) + 2));
    const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]) - 2)),
      y1 = Math.min(H - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1]) + 2));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const l1 = ((P[1][1] - P[2][1]) * (x + 0.5 - P[2][0]) + (P[2][0] - P[1][0]) * (y + 0.5 - P[2][1])) / det;
        const l2 = ((P[2][1] - P[0][1]) * (x + 0.5 - P[2][0]) + (P[0][0] - P[2][0]) * (y + 0.5 - P[2][1])) / det,
          l3 = 1 - l1 - l2;
        if (l1 < eps[0] || l2 < eps[1] || l3 < eps[2]) continue;
        const X = l1 * t[0][0] + l2 * t[1][0] + l3 * t[2][0],
          Y = l1 * t[0][1] + l2 * t[1][1] + l3 * t[2][1],
          D = l1 * t[0][2] + l2 * t[1][2] + l3 * t[2][2];
        const i = (y * W + x) * 4, r = orig[i], gg = orig[i + 1], b = orig[i + 2];
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), lum = 0.3 * r + 0.59 * gg + 0.11 * b;
        // the model's own paint (saturated stripes, titles) counts as plain skin; grey shading and dark windows stay
        const kd = mx - mn > 16 ? 1 : Math.min(1.04, lum / ref);
        if (c === 1) {
          let a = Math.atan2(X, -(Y - centre(D))) / (2 * Math.PI);
          if (a < 0) a += 1;
          sample(fus, D / L, a, col);
        } else if (c === 2) {
          const uz = 0.59 + (D - fin.dL) / fin.span;
          sample(tail, right ? 0.5 + 0.5 * (1 - uz) : 0.5 * uz, (Y - fin.fMinY) / fin.Hf, col);
        } else if (c === 3) {
          if (lum < 150) continue;
          col[0] = engC[0];
          col[1] = engC[1];
          col[2] = engC[2];
        }
        else {
          if (lum < 150) continue;
          col[0] = tipC[0];
          col[1] = tipC[1];
          col[2] = tipC[2];
        }
        px[i] = col[0] * kd;
        px[i + 1] = col[1] * kd;
        px[i + 2] = col[2] * kd;
      }
  }
  g.putImageData(id, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  const o = B.atlas;
  tex.flipY = o.flipY;
  tex.colorSpace = o.colorSpace;
  tex.wrapS = o.wrapS;
  tex.wrapT = o.wrapT;
  tex.anisotropy = 4;
  LOAD_MS[`bake ${liv.id || liv.name}`] = Math.round(performance.now() - t0);
  bakeCache.set(key, tex);
  return tex;
}

// ---------------------------------------------------------------- per-instance model
const glowCache = { t: null };
function glowTex() {
  if (glowCache.t) return glowCache.t;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return (glowCache.t = new THREE.CanvasTexture(c));
}

// edge trim for a control surface: its outline (the cut lines and the trailing edge) as thin dark lines and a
// shaded band 8 cm wide just inside them, so each moving panel reads as a separate, raised metal part. The outline is
// the set of triangle edges used only once that lie on the panel's own outline (within 5 cm of the convex hull of the
// panel seen along its thinnest axis): open edges inside the skin (T-junctions of the source model) are left alone.
const TRIM_LINE = new THREE.LineBasicMaterial({ color: 0x23262b, transparent: true, opacity: 0.85 });
const TRIM_BAND = new THREE.MeshBasicMaterial({
  color: 0x000000,
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -4
});
function edgeTrim(list) {
  const out = [];
  for (const pos of list) {
    if (!pos || pos.length < 9) continue;
    const n = pos.length / 3, P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    // thinnest axis of the panel: drop it to see the panel's outline
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], pos[i * 3 + k]);
        hi[k] = Math.max(hi[k], pos[i * 3 + k]);
      }
    const ext = hi.map((h, k) => h - lo[k]),
      drop = ext.indexOf(Math.min(...ext)),
      ax = [0, 1, 2].filter((k) => k !== drop);
    const q2 = (p) => [p[ax[0]], p[ax[1]]];
    // convex hull (monotone chain) of the projected vertices
    const pts = [];
    for (let i = 0; i < n; i++) pts.push(q2(P(i)));
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (L) => {
      const h = [];
      for (const p of L) {
        while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], p) <= 0)
          h.pop();
        h.push(p);
      }
      h.pop();
      return h;
    };
    const hull = half(pts).concat(half(pts.slice().reverse()));
    if (hull.length < 3) continue;
    const dHull = (p) => {
      let d = Infinity;
      for (let i = 0; i < hull.length; i++) {
        const a = hull[i],
          b = hull[(i + 1) % hull.length],
          ex = b[0] - a[0],
          ey = b[1] - a[1],
          L2 = ex * ex + ey * ey || 1e-9;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2));
        d = Math.min(d, Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey));
      }
      return d;
    };
    // open edges (vertices matched to the millimetre), each with the third corner of its triangle
    const key = (p) => `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)},${Math.round(p[2] * 1e3)}`;
    const edges = new Map();
    for (let t = 0; t < n; t += 3)
      for (let k = 0; k < 3; k++) {
        const a = P(t + k), b = P(t + ((k + 1) % 3)), c = P(t + ((k + 2) % 3)), ka = key(a), kb = key(b);
        if (ka === kb) continue;
        const e = ka < kb ? ka + '|' + kb : kb + '|' + ka, o = edges.get(e);
        if (o) o.n++; else edges.set(e, { n: 1, a, b, c });
      }
    const line = [], band = [], col = [];
    for (const { n: cnt, a, b, c } of edges.values()) {
      if (cnt !== 1) continue;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      if (dHull(q2(m)) > 0.05) continue;
      // the triangle's normal and the inward direction (towards its third corner, across the edge)
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nn = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]],
        nl = Math.hypot(...nn) || 1;
      const el = Math.hypot(...e) || 1, tf = (f[0] * e[0] + f[1] * e[1] + f[2] * e[2]) / (el * el);
      const iv = [f[0] - tf * e[0], f[1] - tf * e[1], f[2] - tf * e[2]], il = Math.hypot(...iv) || 1;
      const w = Math.min(0.08, il), I = iv.map((x) => (x / il) * w), up = nn.map((x) => (x / nl) * 0.006);
      const A = a.map((x, k) => x + up[k]), B = b.map((x, k) => x + up[k]);
      line.push(...A, ...B);
      const A2 = A.map((x, k) => x + I[k]), B2 = B.map((x, k) => x + I[k]);
      band.push(...A, ...B, ...B2, ...A, ...B2, ...A2);
      col.push(0, 0, 0, 0.6, 0, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0, 0);
    }
    if (!line.length) continue;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    const ln = new THREE.LineSegments(lg, TRIM_LINE);
    ln.userData.trim = true;
    out.push(ln);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(band, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    const bm = new THREE.Mesh(bg, TRIM_BAND);
    bm.renderOrder = 1;
    bm.userData.trim = true;
    out.push(bm);
  }
  return out;
}

function bufGeo({ pos, nor, uv, col }) {
  const g = new THREE.BufferGeometry();
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3)); // shared (never written)
  g.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor.slice(), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  g.computeBoundingSphere();
  return g;
}

// Flap gap filler: strips from the wing's cut edge (fixed) to the flap's front edge (moving), upper and lower
// skin. Only rewritten when the flap moves; zero area (hidden inside the wing) when the flaps are up.
function makeFiller(F, mat, body) {
  // flat: one texel per skin, the sample whose UV is nearest the median (a plain bit of skin, not a panel line)
  const flatUV = (L) => {
    const mu = [3, 4].map((j) => L.map((q) => q[j]).sort((a, b) => a - b)[L.length >> 1]);
    let b = L[0];
    for (const q of L)
      if (Math.hypot(q[3] - mu[0], q[4] - mu[1]) < Math.hypot(b[3] - mu[0], b[4] - mu[1])) b = q;
    return [b[3], b[4]];
  };
  const skins = [[F.top, 1], [F.bot, -1]];
  let nTri = 0;
  for (const [L] of skins) nTri += (L.length - 1) * 2;
  const pos = new Float32Array(nTri * 9), nor = new Float32Array(nTri * 9), uv = new Float32Array(nTri * 6);
  const A = [], idx = [], side = []; // fixed points; per vertex: [point index, moving?], skin side
  for (const [L, up] of skins) {
    // every filler is plain skin (one texel per skin) unless a model asks otherwise: stretched across the
    // slot, the hinge-line texels drew the source's panel lines and paint as streaks over the gap
    const base = A.length, fu = F.flat !== false && L.length ? flatUV(L) : null;
    for (const q of L) A.push(new THREE.Vector3(q[0], q[1], q[2]));
    for (let i = 0; i + 1 < L.length; i++) {
      const quad = up > 0
        ? [[i, 0], [i + 1, 0], [i + 1, 1], [i, 0], [i + 1, 1], [i, 1]]
        : [[i, 0], [i + 1, 1], [i + 1, 0], [i, 0], [i, 1], [i + 1, 1]];
      for (const [k, mv] of quad) {
        const n = idx.length;
        idx.push([base + k, mv]);
        side.push(up);
        nor.set([0, up, 0], n * 3);
        uv.set(fu || [L[k][3], L[k][4]], n * 2);
      }
    }
  }
  const uv0 = uv.slice();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  body.add(mesh);
  const B = A.map((p) => p.clone()), v = new THREE.Vector3();
  return {
    mesh,
    update(h) {
      for (let i = 0; i < A.length; i++) B[i].copy(v.copy(A[i]).sub(h.base).applyMatrix4(h.pivot.matrix));
      idx.forEach(([k, mv], n) => {
        const p = mv ? B[k] : A[k];
        pos[n * 3] = p.x;
        pos[n * 3 + 1] = p.y;
        pos[n * 3 + 2] = p.z;
        uv[n * 2] = uv0[n * 2];
        uv[n * 2 + 1] = uv0[n * 2 + 1];
      });
      // keep every triangle front-facing towards its skin's side (a double-sided material would otherwise
      // shade the back face dark) and light it like the wing skin it continues (normal straight up / down)
      for (let t = 0; t < idx.length; t += 3) {
        const o = t * 3;
        const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
        const wx = pos[o + 6] - pos[o], wy = pos[o + 7] - pos[o + 1], wz = pos[o + 8] - pos[o + 2];
        const ny = uz * wx - ux * wz, up = side[t];
        if (ny * up < 0) {
          for (let j = 0; j < 3; j++) {
            const tmp = pos[o + 3 + j];
            pos[o + 3 + j] = pos[o + 6 + j];
            pos[o + 6 + j] = tmp;
          }
          const q = t * 2;
          for (let j = 0; j < 2; j++) {
            const tmp = uv[q + 2 + j];
            uv[q + 2 + j] = uv[q + 4 + j];
            uv[q + 4 + j] = tmp;
          }
        }
        for (let j = 0; j < 3; j++) {
          nor[o + j * 3] = 0;
          nor[o + j * 3 + 1] = up;
          nor[o + j * 3 + 2] = 0;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
    },
  };
}

// Flap track fairing skirt: one quad per segment of each fairing's cut ring, from the fixed ring (forward part,
// on the wing) to the same ring carried by the flap pivot (aft part). Only rewritten when the flap moves; zero
// area while the flaps are up. Triangles are wound and lit facing away from the ring's centre line.
function makeSkirt(S, mat, body) {
  const n = S.seg.length * 6;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  body.add(mesh);
  const seg = S.seg.map(([a, b, ci]) => ({
    a: new THREE.Vector3(a[0], a[1], a[2]),
    b: new THREE.Vector3(b[0], b[1], b[2]),
    ua: [a[3], a[4]],
    ub: [b[3], b[4]],
    ci
  }));
  const C = S.cs.map((c) => new THREE.Vector3(...c)), C2 = C.map((c) => c.clone());
  const a2 = new THREE.Vector3(),
    b2 = new THREE.Vector3(),
    ref = new THREE.Vector3(),
    e1 = new THREE.Vector3(),
    e2 = new THREE.Vector3(),
    nn = new THREE.Vector3(),
    m = new THREE.Vector3();
  let w = 0;
  const tri = (p0, u0, p1, u1, p2, u2, r) => {
    e1.subVectors(p1, p0);
    e2.subVectors(p2, p0);
    nn.crossVectors(e1, e2);
    m.copy(p0).add(p1).add(p2).multiplyScalar(1 / 3).sub(r);
    if (nn.dot(m) < 0) {
      [p1, p2] = [p2, p1];
      [u1, u2] = [u2, u1];
      nn.negate();
    }
    if (nn.lengthSq() < 1e-12) nn.copy(m);
    nn.normalize();
    for (const [p, u] of [[p0, u0], [p1, u1], [p2, u2]]) {
      pos.set([p.x, p.y, p.z], w * 3);
      nor.set([nn.x, nn.y, nn.z], w * 3);
      uv.set(u, w * 2);
      w++;
    }
  };
  return {
    mesh,
    update(h) {
      const tf = (p, out) => out.copy(p).sub(h.base).applyMatrix4(h.pivot.matrix);
      C.forEach((c, i) => tf(c, C2[i]));
      w = 0;
      for (const s of seg) {
        tf(s.a, a2);
        tf(s.b, b2);
        ref.addVectors(C[s.ci], C2[s.ci]).multiplyScalar(0.5);
        tri(s.a, s.ua, s.b, s.ub, b2, s.ub, ref);
        tri(s.a, s.ua, b2, s.ub, a2, s.ua, ref);
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
    },
  };
}

// the blurred propeller disc: faint streaks round the hub, denser towards the middle, with the painted tip ring
const discTex = new Map();
function propDiscTex(tips) {
  if (discTex.has(tips)) return discTex.get(tips);
  const N = 256, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d'), im = g.createImageData(N, N);
  const tc = new THREE.Color(tips || '#999999'),
    tr = [tc.r, tc.g, tc.b].map((c) => Math.round(255 * Math.pow(c, 1 / 2.2)));
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N * 2 - 1, y = (j + 0.5) / N * 2 - 1, r = Math.hypot(x, y), o = (j * N + i) * 4;
      if (r > 0.995) continue;
      const a = Math.atan2(y, x),
        streak = 0.75 + 0.25 * Math.sin(a * 6) + 0.12 * Math.sin(a * 13 + 1),
        ring = r > 0.93 && r < 0.985;
      const al = (ring ? 0.22 : 0.34 - 0.18 * r) * (ring ? 1 : streak) * Math.min(1, (0.995 - r) / 0.02);
      im.data[o] = ring ? tr[0] : 52;
      im.data[o + 1] = ring ? tr[1] : 54;
      im.data[o + 2] = ring ? tr[2] : 58;
      im.data[o + 3] = Math.round(255 * al);
    }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  discTex.set(tips, t);
  return t;
}

export function buildGlbAircraft(spec, livery) {
  const T = TEMPL.get(spec.glb || spec.id);
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.matrixAutoUpdate = false;
  root.add(body);
  const F0 = aircraftFrame(spec);

  // materials: shared textures, own material objects (the game disposes materials on a type change)
  const logoU = { value: 0 }, finU = { value: 0 };
  const materials = {}, textures = [];
  // models without their own livery are painted with the player's livery (fuselage and fin textures per instance)
  const own = {};
  if (T.M.livery && livery) {
    const ft = paintFuselage(livery, F0, spec, { cockpit: !T.cockpitUV });
    // the model's own windshield (both sides: the left side mirrors v)
    if (T.cockpitUV) {
      const cv = ft.image, g = cv.getContext('2d'), W = cv.width, H = cv.height;
      g.fillStyle = g.strokeStyle = '#121a24';
      g.lineWidth = 2;
      g.lineJoin = 'round';
      for (const P of T.cockpitUV)
        for (const side of [0, 1]) {
          if (P.length < 3) continue;
          g.beginPath();
          P.forEach(([u, v], i) => {
            const vv = side ? 1 - v : v;
            const px = u * W, py = (1 - vv) * H;
            i ? g.lineTo(px, py) : g.moveTo(px, py);
          });
          g.closePath();
          g.fill();
          g.stroke(); // stroked too, so no slivers of paint show between the panes
        }
    }
    ft.wrapT = THREE.RepeatWrapping;
    ft.needsUpdate = true;
    own[T.fusKey] = ft;
    own[T.finKey] = paintTail(livery);
    textures.push(own[T.fusKey], own[T.finKey]);
  }
  if (T.bake && livery) {
    const bt = bakeLivery(T, livery, spec, F0);
    if (bt)
      for (const k of T.bake.keys) own[k] = bt;
  }
  const engineCol = T.M.livery && livery
    ? new THREE.Color(livery.engine).lerp(new THREE.Color(0xffffff), 0.12)
    : null;
  for (const [key, m] of Object.entries(T.mats)) {
    const map = own[key] || m.map;
    const tint = engineCol && (T.M.engineMats || []).includes(key) ? engineCol.getHex() : 0xffffff;
    const mat = new THREE.MeshPhongMaterial({
      map,
      color: map ? tint : m.color,
      shininess: m.shininess,
      specular: m.metal > 0.2 ? 0x555555 : 0x2a2a2a,
      side: T.M.frontOnly ? THREE.FrontSide : THREE.DoubleSide,
      vertexColors: !!m.vc
    });
    if (map) {
      mat.emissiveMap = map;
      mat.emissive.setRGB(0, 0, 0);
    }
    if (key === BURNT) bounceLight(mat, spec.id);
    materials[key] = mat;
  }
  // logo lights: at night the fuselage sides from behind the cockpit to the wing root are floodlit
  const fus = materials[T.fusKey];
  if (fus) {
    fus.onBeforeCompile = (sh) => {
      sh.uniforms.uLogo = logoU;
      sh.uniforms.uFin = finU;
      sh.vertexShader = sh.vertexShader.replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vBodyP; varying vec3 vBodyN;'
      )
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBodyP = position; vBodyN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <common>',
        `#include <common>\nuniform float uLogo; uniform float uFin; varying vec3 vBodyP; varying vec3 vBodyN;`
      )
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float zs = smoothstep(${T.logo.z0.toFixed(2)} - 1.5, ${T.logo.z0.toFixed(2)}, vBodyP.z) * (1.0 - smoothstep(${T.logo.z1.toFixed(2)}, ${T.logo.z1.toFixed(2)} + 2.0, vBodyP.z));
          // the upper fuselage side only (from just above the centreline), not the whole side
          float side = smoothstep(0.15, 0.5, abs(normalize(vBodyN).x)) * smoothstep(${(0.05 * F0.fusR).toFixed(2)}, ${(0.35 * F0.fusR).toFixed(2)}, vBodyP.y);
          float ring = abs(vBodyP.x) > ${T.logo.ring.toFixed(2)} ? 1.0 : 0.0;
          totalEmissiveRadiance += diffuseColor.rgb * uLogo * zs * side * ring * 0.7;
          // fin floodlight when the fin shares the fuselage's material (737 MAX): only above
          // the fuselage top and aft of the CG, not the whole body
          totalEmissiveRadiance += diffuseColor.rgb * uFin * smoothstep(${(F0.fusR + 0.2).toFixed(2)}, ${(F0.fusR + 0.6).toFixed(2)}, vBodyP.y) * step(0.0, vBodyP.z);
        }`);
    };
    fus.customProgramCacheKey = () => `${spec.glb}-logo`;
  }

  for (const g of T.staticGeo) {
    const mesh = new THREE.Mesh(bufGeo(g), materials[g.key]);
    mesh.matrixAutoUpdate = false;
    body.add(mesh);
  }

  // moving parts on pivots
  const parts = {
    props: [],
    flaps: [],
    slats: [],
    spoilers: [],
    gear: [],
    rudder: [],
    ailerons: [],
    elevators: [],
    fairings: [],
    sleeves: []
  };
  // control surfaces in a shinier copy of their material (metal), shared by every surface of that material
  const metalOf = (key) => {
    const k = key + '#metal';
    // toned down
    if (!materials[k]) {
      const m = materials[key].clone();
      m.specular = new THREE.Color(0x3e4349);
      m.shininess = Math.max(55, m.shininess || 0);
      materials[k] = m;
    }
    return materials[k];
  };
  const v = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const p of T.movingGeo) {
    const A = new THREE.Vector3(...p.axisA), axis = new THREE.Vector3(...p.axisB).sub(A).normalize();
    const pivot = new THREE.Group();
    pivot.position.copy(A);
    pivot.matrixAutoUpdate = false;
    pivot.updateMatrix();
    const surf = p.kind !== 'gear' && p.kind !== 'fairing' && p.kind !== 'prop' && p.kind !== 'sleeve'; // control surfaces get a metal finish and an edge trim
    // a fairing hangs in an inner group at its front (on the hinge line), which scales it along the chord
    let host = pivot, O = A, inner = null;
    if (p.origin) {
      O = new THREE.Vector3(...p.origin);
      inner = new THREE.Group();
      inner.position.copy(O).sub(A);
      inner.matrixAutoUpdate = false;
      inner.updateMatrix();
      pivot.add(inner);
      host = inner;
    }
    const mesh = new THREE.Mesh(bufGeo(p), surf ? metalOf(p.key) : materials[p.key]);
    mesh.position.copy(O).multiplyScalar(-1);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    host.add(mesh);
    body.add(pivot);
    // which way is "positive": flaps down, spoilers up, rudder trailing edge right, gear inboard / forward
    const test = new THREE.Vector3(...p.test).sub(A);
    v.copy(test).applyQuaternion(q.setFromAxisAngle(axis, 10 * DEG));
    let sign = 1;
    if ((p.kind === 'flap' || p.kind === 'fairing') && v.y > test.y) sign = -1;
    if (p.kind === 'spoiler' && v.y < test.y) sign = -1;
    if (p.kind === 'rudder' && v.x < test.x) sign = -1;
    if ((p.kind === 'aileron' || p.kind === 'elevator') && v.y < test.y)
      sign = -1; // positive = trailing edge up
    if (p.kind === 'gear' && p.gear === 'main' && Math.abs(v.x + A.x) > Math.abs(test.x + A.x)) sign = -1;
    if (p.kind === 'gear' && p.gear === 'nose' && v.z > test.z) sign = -1;
    const h = { pivot, axis, base: A.clone(), sign, gear: p.gear, inner };
    // a model may fill the gap in one plain colour (surf.fillerColor) instead of skin
    // texels stretched from its atlas
    const fc = T.M.surf && T.M.surf.fillerColor;
    if (fc && !materials.__filler)
      materials.__filler = new THREE.MeshPhongMaterial({
        color: fc,
        shininess: 20,
        specular: 0x2a2a2a,
        side: THREE.DoubleSide
      });
    if (p.filler && p.filler.top.length > 1)
      h.filler = makeFiller(p.filler, fc ? materials.__filler : materials[p.filler.key ?? p.key], body);
    // more pieces riding on the same pivot (the aft parts of the flap track fairings), and their skirt
    for (const e of p.extra || []) {
      const m = new THREE.Mesh(bufGeo(e), materials[e.key]);
      m.position.copy(O).multiplyScalar(-1);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      host.add(m);
    }
    if (p.skirt && p.skirt.seg.length) h.skirt = makeSkirt(p.skirt, materials[p.skirt.key], body);
    if (surf)
      for (const o of edgeTrim([p.pos, ...(p.extra || []).map((e) => e.pos)])) {
        o.position.copy(A).multiplyScalar(-1);
        o.matrixAutoUpdate = false;
        o.updateMatrix();
        pivot.add(o);
      }
    if (p.kind === 'slat') {
      if (!materials.__slat)
        materials.__slat = new THREE.MeshPhongMaterial({
          color: 0x8d939b,
          shininess: 25,
          specular: 0x2a2a2a,
          side: THREE.DoubleSide
        });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.cap, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, materials.__slat);
      m.position.copy(A).multiplyScalar(-1);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      pivot.add(m);
      h.path = p.path.map((k) => ({
        p: new THREE.Vector3(...k.p),
        q: new THREE.Quaternion(...k.q),
        up: k.up
      }));
      pivot.visible = false;
      parts.slats.push(h);
    } else if (p.kind === 'prop') {
      if (p.disc) {
        h.blades = [...pivot.children];
        const dm = new THREE.MeshBasicMaterial({
          map: propDiscTex(T.M.tips),
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          opacity: 0
        });
        materials.__disc ||= dm;
        h.disc = new THREE.Mesh(new THREE.CircleGeometry(p.disc, 48), materials.__disc);
        h.disc.position.copy(A);
        h.disc.matrixAutoUpdate = false;
        h.disc.updateMatrix();
        h.disc.visible = false;
        h.disc.userData.trim = true;
        h.disc.renderOrder = 4;
        body.add(h.disc);
      }
      h.dir = 1;
      parts.props.push(h);
    } else if (p.kind === 'sleeve')
      parts.sleeves.push(Object.assign(h, { ring: p.ring, shown: addCascade(p.ring, pivot, body, materials) }));
    else if (p.kind === 'flap')
      parts.flaps.push(h);
    else if (p.kind === 'fairing') parts.fairings.push(h);
    else if (p.kind === 'spoiler') parts.spoilers.push(h);
    else if (p.kind === 'rudder') parts.rudder.push(h);
    else if (p.kind === 'aileron') parts.ailerons.push(Object.assign(h, { side: p.side }));
    else if (p.kind === 'elevator') parts.elevators.push(Object.assign(h, { side: p.side }));
    else parts.gear.push(h);
  }
  if (T.winglet)
    body.add(buildWinglets(
      T.winglet,
      T.bake && livery ? livery.winglet || livery.primary : T.winglet.color || '#d9dde2'
    ));
  // no gear in the model (or a fixed one, part of the airframe): the parametric gear (struts, bogies, wheels) for this type
  if (!T.hasGear && !T.M.fixedGear) {
    const metal = new THREE.MeshPhongMaterial({ color: 0xb4b9c0, shininess: 60, specular: 0x555555 });
    const tyre = new THREE.MeshPhongMaterial({ color: 0x1e1f22, shininess: 8 });
    const dark = new THREE.MeshPhongMaterial({ color: 0x3a3d42, shininess: 20 });
    materials._gearMetal = metal;
    materials._gearTyre = tyre;
    materials._gearDark = dark;
    for (const g of buildGear(metal, tyre, dark, spec, F0)) {
      g.pivot.matrixAutoUpdate = false;
      g.pivot.updateMatrix();
      body.add(g.pivot);
      parts.gear.push({ pivot: g.pivot, axis: g.axis, angle: g.angle, param: true });
    }
  }

  // lights
  const sprites = [];
  const mk = (color, pos, size, vis = true) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex(),
      color: new THREE.Color(color).multiplyScalar(DOT_K),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }));
    if (spec.prop)
      size *= Math.max(0.4, Math.min(0.85, spec.span / 32)); // smaller glows on the small aircraft
    sp.position.set(...pos);
    sp.scale.set(size, size, 1);
    sp.visible = vis;
    sp.matrixAutoUpdate = false;
    sp.updateMatrix();
    body.add(sp);
    sprites.push(sp);
    return sp;
  };
  const L = T.lights;
  const navL = mk(0xff2020, L.navL, 1.6), navR = mk(0x20ff40, L.navR, 1.6), tail = mk(0xffffff, L.tail, 1.2);
  const strobes = [
    mk(0xffffff, [L.navL[0] - 0.1, L.navL[1], L.navL[2] + 0.5], 3.4, false),
    mk(0xffffff, [L.navR[0] + 0.1, L.navR[1], L.navR[2] + 0.5], 3.4, false),
    mk(0xffffff, [L.tail[0], L.tail[1], L.tail[2] + 0.15], 2.6, false)
  ];
  const beacons = [mk(0xff1a1a, L.beaconT, 1.9, false), mk(0xff1a1a, L.beaconB, 1.9, false)];
  // wing-root glows 2.4 m (were 5 m, which spilled over the fuselage side)
  const landing = [
    mk(0xfff6e0, L.landL, 2.4, false),
    mk(0xfff6e0, L.landR, 2.4, false),
    mk(0xfff6e0, L.taxi || [0, -spec.cgHeight + 1.0, F0.noseZ - 0.3], 3, false)
  ];
  // taxi / take-off / landing lights (src/aircraft-lights.js)
  const noseGearZ = L.taxi ? L.taxi[2] : F0.noseZ; // the model's taxi-light spot sits at the nose wheel
  // no light on top of the fin (asked); the fin's floodlight only lights its logo
  const taxiSrc = mk(0xffd27a, L.taxi || [0, -spec.cgHeight + 1.2, noseGearZ - 0.4], 2.8, false);
  const turnoff = [mk(0xfff6e0, L.landL, 1.4, false), mk(0xfff6e0, L.landR, 1.4, false)]; // runway turnoff lights, beside the landing lights
  body.updateMatrix();

  let nightK = 0;
  const setNight = (k) => {
    nightK = k;
    logoU.value = 0.5 * k;
    for (const m of Object.values(materials))
      if (m.emissiveMap) m.emissive.setRGB(0.07 * k, 0.07 * k, 0.07 * k);
  };

  // only recompute what changed
  const last = { fp: NaN, sl: NaN, ab: NaN, gp: NaN, rv: NaN, rd: NaN, el: NaN, ai: NaN };
  const ch = (k, x) => {
    if (Math.abs(x - last[k]) < 1e-4) return false;
    last[k] = x;
    return true;
  };
  const turn = (h, ang, offset) => {
    h.pivot.quaternion.setFromAxisAngle(h.axis, h.sign * ang);
    h.pivot.position.copy(h.base);
    if (offset) h.pivot.position.add(offset);
    h.pivot.updateMatrix();
    if (h.filler) h.filler.update(h);
    if (h.skirt) h.skirt.update(h);
  };
  const off = new THREE.Vector3();
  // propellers: rev/s follow the engines (turboprops hold about 70 % at idle). Above 5 rev/s the blades turn too
  // fast to be seen one by one at 60 frames a second: the blurred disc takes over
  let spinT = null, spinA = 0, spinR = 0, sit = null;
  const X1 = new THREE.Vector3(1, 0, 0),
    wheelP = new THREE.Vector3(0, -T.cgHeight, (T.M.mainAft || 0) - (T.M.noseToCg || 0));
  const spinProps = (ac, t) => {
    const dt = spinT == null ? 0 : Math.max(0, Math.min(0.1, t - spinT));
    spinT = t;
    const run = typeof ac.onGround === 'boolean' && !ac.crashed,
      want = run ? (spec.propRps || 20) * (0.55 + 0.45 * Math.min(1, ac.n1 ?? 0)) : 0;
    spinR = dt === 0 && run && spinR === 0 ? want : spinR + (want - spinR) * (1 - Math.exp(-dt / 1.2));
    spinA = (spinA + spinR * dt * 2 * Math.PI) % (2 * Math.PI);
    const k = Math.max(0, Math.min(1, (spinR - 3) / 4));
    for (const h of parts.props) {
      h.pivot.quaternion.setFromAxisAngle(h.axis, spinA);
      h.pivot.updateMatrix();
      if (!h.disc) continue;
      for (const b of h.blades) b.visible = k < 0.95;
      h.disc.visible = k > 0.02;
      h.disc.material.opacity = 0.75 * k;
      h.disc.material.color.setScalar(1 - 0.8 * nightK);
      h.disc.rotation.z = -spinA * 0.07;
      h.disc.updateMatrix();
    }
  };
  // tail-wheel aircraft: nose up on the ground, levelling as the tail comes up between 45 % and 75 % of VR (only drawn:
  // the flight model's own pitch counts on top)
  const sitTail = (ac) => {
    const v = (ac.ias || 0) / 0.514444,
      f = ac.onGround === false ? 0 : 1 - Math.max(0, Math.min(1, (v / spec.vr - 0.45) / 0.3));
    const want = Math.max(0, T.M.tailDown * f - (ac.theta || 0) / DEG) * (f > 0 ? 1 : 0);
    const nx = sit == null ? want : sit + (want - sit) * 0.06;
    if (sit != null && Math.abs(nx - sit) < 1e-4) return;
    sit = nx;
    body.quaternion.setFromAxisAngle(X1, sit * DEG);
    body.position.copy(wheelP).applyQuaternion(body.quaternion).negate().add(wheelP);
    body.updateMatrix();
  };
  function update(ac, t) {
    if (parts.props.length) spinProps(ac, t);
    if (T.M.tailDown) sitTail(ac);
    const fp = ac.flapPos || 0, ab = ac.airbrake || 0, gp = ac.gearPos ?? 1, rd = ac.rudderPos || 0;
    const [fd, fa] = T.M.flapTravel || [0, 0];
    if (ch('fp', fp)) {
      for (const f of parts.flaps) turn(f, fp * 30 * DEG, off.set(0, -fd * fp, fa * fp));
      // the fairings' aft parts ride on the same hinge and shorten to 70 % of their length at full flap
      for (const f of parts.fairings) {
        turn(f, fp * 30 * DEG, off.set(0, -fd * fp, fa * fp));
        f.inner.scale.z = 1 - 0.3 * fp;
        f.inner.updateMatrix();
      }
    }
    // slats: in with the flaps up, half-way at flap 1, fully out at flap 2 and no further at flap 3
    if (ch('sl', Math.min(1, 1.5 * fp)))
      for (const s of parts.slats) {
        const k = last.sl * (s.path.length - 1),
          i = Math.min(s.path.length - 2, Math.floor(k)),
          a = s.path[i],
          b = s.path[i + 1];
        s.pivot.visible = last.sl > 0.01;
        s.pivot.position.lerpVectors(a.p, b.p, k - i);
        s.pivot.quaternion.slerpQuaternions(a.q, b.q, k - i);
        s.pivot.updateMatrix();
      }
    if (ch('ab', ab)) for (const s of parts.spoilers) turn(s, ab * 48 * DEG);
    if (ch('rv', ac.reverse || 0)) for (const e of parts.sleeves) moveSleeve(e, last.rv);
    if (ch('rd', rd)) for (const r of parts.rudder) turn(r, rd * 25 * DEG);
    // ailerons: rolling left raises the left aileron and lowers the right one (20° at full stick); elevators:
    // trailing edges up with nose-up stick (20°), both sides together: pitch only, they never assist a roll
    const el = ac.elevPos || 0, ai = ac.ailPos || 0;
    if (ch('ai', ai))
      for (const a of parts.ailerons)
        turn(a, (a.side === 'L' ? -ai : ai) * 20 * DEG); // + = this side's trailing edge up
    if (ch('el', el)) for (const e of parts.elevators) turn(e, el * 20 * DEG);
    if (ch('gp', gp))
      for (const g of parts.gear) {
        if (g.param) {
          g.pivot.quaternion.setFromAxisAngle(g.axis, (1 - gp) * g.angle);
          g.pivot.updateMatrix();
          g.pivot.visible = gp > 0.03;
          continue;
        }
        turn(g, (1 - gp) * (g.gear === 'nose' ? 92 : 86) * DEG);
        g.pivot.visible = gp > 0.04;
      }
    // lights: which are on, auto-lights.js
    const on = ac.lights || PARKED_LIGHTS, ts = t % 1.2, tb = t % 1.1;
    navL.visible = navR.visible = tail.visible = !!on.nav;
    const st = !!on.strobe && (ts < 0.06 || (ts > 0.15 && ts < 0.21));
    for (const s of strobes) s.visible = st;
    beacons[0].visible = !!on.beacon && tb < 0.13;
    beacons[1].visible = !!on.beacon && tb > 0.55 && tb < 0.68;
    landing[0].visible = landing[1].visible = !!on.landing;
    landing[2].visible = !!on.landing && !on.taxi && gp > 0.5; // on the nose gear
    taxiSrc.visible = !!on.taxi && gp > 0.5;
    turnoff[0].visible = turnoff[1].visible = !!on.turnoff && !on.landing;
    // logo floodlights (front upper fuselage, fin) on from dusk to sunrise in every phase
    // the fin's floodlight is now the tail light patched in by main.js (aircraft-lights.js finFlood)
    logoU.value = ac.logoLight || 0;
    finU.value = 0;
  }

  const frame = { ...F0, zN: T.noseZ, noseTip: [0, -0.4, T.noseZ], finTipLE: T.finTipLE, finLE: T.finLE };
  const beamSpots = {
    nose: taxiSrc.position.toArray(),
    wingL: landing[0].position.toArray(),
    wingR: landing[1].position.toArray()
  };
  return {
    root,
    body,
    update,
    setNight,
    parts,
    frame,
    beamSpots,
    materials: Object.values(materials),
    textures,
    glb: true
  };
}

export function glbInfo(id) {
  const T = TEMPL.get(id);
  return T
    && { cgHeight: T.cgHeight, noseZ: T.noseZ, wheelbase: T.wheelbase, hasGear: T.hasGear, bake: T.bake };
}
