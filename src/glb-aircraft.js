import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { aircraftFrame, buildGear } from './aircraft-model.js';
import { paintFuselage, paintTail } from './livery.js';
import { DEG } from './util.js';
import { buildTaxiSpot, flipFlop } from './aircraft-lights.js';
import B38M_GLB from '../data/models/B38M_LionAir.glb';
import B788_GLB from '../data/models/B788.glb';

// v1.8: aircraft from a supplied GLB model instead of the parametric builder.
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

const MODELS = {
  b38m: {
    data: B38M_GLB, lengthM: 39.52,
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
      nose: ['Cylinder029_Roda_0', 'Cylinder029_Landing_Gear_0', 'Cylinder030_Landing_Gear_0', 'Circle040_White_0'],
      main: ['Cylinder031_Roda_0', 'Cylinder031_Plane_Egnine_0', 'Cylinder032_Landing_Gear_0', 'Cube033_White_0'],
    },
    // flap track fairings: three canoes per wing (|x| ≈ 0.81 under the inboard flap, 1.24 and 1.76 under the
    // outboard one); their part aft of the flap line rides on the flap
    fairings: 'Cube034_White_0',
    fuselage: 'Circle036_Body_737_0', fin: 'Circle037_Body_737_0', wing: 'Circle033_Wings_737_0',
    flapTravel: [0.15, 0.7], // m down / aft at full flap (plus 30° down)
    logoZ0: 4.5, logoZ1: 0.36, // logo lights: m behind the nose; model z of the wing root's leading edge
    // light spots in model coordinates
    lightSpots: ({ cx, bb, zNoseW, wingV }) => {
      let tip = null; for (const v of wingV) if (v[1] < 0.86 && v[0] > cx && (!tip || v[0] > tip[0])) tip = v;
      return {
        tip: [tip[0], tip[1] + 0.01, tip[2] - 0.05], tail: [cx, (bb.min.y + bb.max.y) / 2 + 0.05, bb.min.z - 0.01],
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
    spoilers: [[300, 600], [600, 895], [1075, 1266], [1266, 1457], [1457, 1648], [1648, 1830]].map(([a, b]) => [[a, a], [b, b]]),
    spoilerLines: true,
    te: (d) => (d < 930 ? -210 - 0.0628 * (d - 294) : d < 1050 ? -250 - 0.3 * (d - 930) : -286 - 0.433 * (d - 1050)),
    wingZmin: -1200,
    rudder: { y0: 250, a: [295, -1840], b: [1060, -2285] }, // hinge line from the fin texture
    flapTravel: [0.2, 0.9],
    logoZ0: 6.5, logoZ1: 780,
    // 4-piece windshield (right side; mirrored), metres: front panels in the front view (lateral, height above
    // the fuselage centreline), side windows in the side view (distance aft of the nose tip, height). Projected
    // onto the nose surface and painted into the livery texture.
    cockpit: {
      front: [[[0.09, 0.35], [0.98, 0.3], [1.05, 0.78], [0.09, 0.95]]],
      side: [[[3.9, 0.2], [2.6, 0.2], [3.0, 0.86], [3.78, 0.86], [3.92, 0.77], [3.95, 0.3]]],
    },
    lightSpots: ({ cx, bb, wingV, fusV, hitsAt }) => {
      let tip = null; for (const v of wingV) if (v[0] > cx && (!tip || v[0] > tip[0])) tip = v;
      let tail = null; for (const v of fusV) if (!tail || v[2] < tail[2]) tail = v;
      const land = (sg) => { const x = cx + sg * 420, z = 640; const H = hitsAt(x, z); const y = H.length ? Math.min(...H.map((h) => h.y)) : bb.min.y + 120; return [x, y - 8, z + 10]; };
      return {
        tip: [tip[0] - 4, tip[1] + 2, tip[2] - 6], tail: [tail[0], tail[1], tail[2] - 3],
        beaconT: [cx, bb.max.y + 3, 300], beaconB: [cx, bb.min.y - 3, 600], landL: land(1), landR: land(-1), taxi: null,
      };
    },
  },
};

const TEMPL = new Map(); // id -> prepared template

export function hasGlbModel(id) { return TEMPL.has(id); }

// Parse every embedded model once (GLTFLoader is async: textures decode in the background).
export async function preloadGlbModels() {
  const loader = new GLTFLoader();
  for (const [id, M] of Object.entries(MODELS)) {
    try {
      const buf = M.data.buffer.slice(M.data.byteOffset, M.data.byteOffset + M.data.byteLength);
      const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
      if (M.rootMatrix) { const r = gltf.scene.children[0]; r.matrix.set(...M.rootMatrix); r.matrix.decompose(r.position, r.quaternion, r.scale); }
      TEMPL.set(id, prepare(gltf.scene, M));
    } catch (e) { console.warn('GLB model', id, e); }
  }
}

// ---------------------------------------------------------------- triangle soup helpers
// A vertex is [x, y, z, nx, ny, nz, u, v]; every 3 vertices make a triangle.
function meshVerts(m) {
  const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
  const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  const v = new THREE.Vector3(), n = new THREE.Vector3(), out = [];
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld);
    if (N) n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else n.set(0, 1, 0);
    out.push([v.x, v.y, v.z, n.x, n.y, n.z, U ? U.getX(i) : 0, U ? U.getY(i) : 0]);
  }
  return out;
}
const lerpV = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// Split triangles by a plane f(p) = n·p + d: [positive side, negative side]
function split(V, f) {
  const A = [], B = [];
  for (let i = 0; i < V.length; i += 3) {
    const tri = [V[i], V[i + 1], V[i + 2]];
    const d = tri.map((p) => f(p));
    if (d[0] >= 0 && d[1] >= 0 && d[2] >= 0) { A.push(...tri); continue; }
    if (d[0] <= 0 && d[1] <= 0 && d[2] <= 0) { B.push(...tri); continue; }
    const pa = [], pb = [];
    for (let k = 0; k < 3; k++) {
      const p = tri[k], q = tri[(k + 1) % 3], dp = d[k], dq = d[(k + 1) % 3];
      if (dp >= 0) pa.push(p); else pb.push(p);
      if ((dp >= 0) !== (dq >= 0)) { const x = lerpV(p, q, dp / (dp - dq)); pa.push(x); pb.push(x); }
    }
    for (const [poly, out] of [[pa, A], [pb, B]]) for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
  }
  return [A, B];
}
// keep the part inside every half-space; the rest is returned as well
function region(V, fs) {
  let inside = V; const rest = [];
  for (const f of fs) { const [a, b] = split(inside, f); inside = a; rest.push(...b); }
  return [inside, rest];
}
// vertical plane through two (x, z) points, positive on the side of (tx, tz)
function vplane([x0, z0], [x1, z1], [tx, tz]) {
  let nx = -(z1 - z0), nz = x1 - x0;
  const L = Math.hypot(nx, nz); nx /= L; nz /= L;
  let d = -(nx * x0 + nz * z0);
  if (nx * tx + nz * tz + d < 0) { nx = -nx; nz = -nz; d = -d; }
  return (p) => nx * p[0] + nz * p[2] + d;
}

// ---------------------------------------------------------------- template
function prepare(scene, M) {
  scene.updateMatrixWorld(true);
  const meshes = new Map();
  scene.traverse((o) => { if (o.isMesh) meshes.set(o.name, o); });
  const all = [...meshes.values()];
  // frame: symmetry axis, scale, CG
  const bb = new THREE.Box3().setFromObject(meshes.get(M.fuselage));
  const s = M.lengthM / (bb.max.z - bb.min.z);
  const U = 1 / s; // model units per metre
  const yc = (bb.min.y + bb.max.y) / 2; // fuselage centreline
  let cx, zc, cgHeight, groundY, zMain = null, zNoseW = null;
  if (M.gear) {
    const wb = new THREE.Box3().setFromObject(meshes.get(M.gear.main[0]));
    const nb = new THREE.Box3().setFromObject(meshes.get(M.gear.nose[0]));
    cx = (wb.min.x + wb.max.x) / 2;
    zMain = (wb.min.z + wb.max.z) / 2; zNoseW = (nb.min.z + nb.max.z) / 2;
    zc = zMain + 1.0 / s; // CG 1 m ahead of the main gear (as the parametric models)
    groundY = wb.min.y;
    cgHeight = (yc - groundY) * s;
  } else {
    // no gear in the model: CG and ground from the type's data (the parametric gear stands under it)
    cx = (bb.min.x + bb.max.x) / 2;
    cgHeight = M.cgHeight;
    zc = bb.max.z - M.noseToCg / s;
    groundY = yc - cgHeight / s;
  }
  const toGame = (p) => [-(p[0] - cx) * s, (p[1] - groundY) * s - cgHeight, -(p[2] - zc) * s];
  const geomOf = (V) => {
    const n = V.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    V.forEach((v, i) => {
      const g = toGame(v);
      pos.set(g, i * 3); nor.set([-v[3], v[4], -v[5]], i * 3); uv.set([v[6], v[7]], i * 2);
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
    mats[key] = { map: g.map || null, color: g.color.getHex(), shininess: Math.round(10 + (1 - (g.roughness ?? 0.8)) * 70), metal: g.metalness || 0 };
  }

  const statics = new Map(); // key -> verts
  const addStatic = (key, V) => { if (!V.length) return; let l = statics.get(key); if (!l) statics.set(key, (l = [])); for (const v of V) l.push(v); }; // no spread: big lists overflow the stack
  const moving = []; // {kind, key, V, axisA, axisB, test, want, side, dz}
  const used = new Set();

  // wing: flaps cut out, spoiler copies made
  const wing = meshes.get(M.wing), wingKey = matKey.get(wing.material);
  let wingV = meshVerts(wing); used.add(M.wing);
  const yOf = (V, sel) => { let lo = Infinity; for (const v of V) if (sel(v)) lo = Math.min(lo, v[1]); return lo === Infinity ? 0.5 : lo; };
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
      out.push({ y: l1 * a[1] + l2 * b[1] + l3 * c[1], u: l1 * a[6] + l2 * b[6] + l3 * c[6], v: l1 * a[7] + l2 * b[7] + l3 * c[7] });
    }
    return out;
  };
  // flap track fairings: each canoe is cut across at the flap line; the forward part stays on the wing, the
  // aft part goes onto the flap's pivot (same hinge and offset, so it stays fixed to the flap) and a skirt
  // joins the two cut rings (zero area while the flaps are up, so the stowed fairing is unchanged)
  const fair = M.fairings && meshes.get(M.fairings);
  let fairV = [], fairKey = null;
  if (fair) { fairV = meshVerts(fair); fairKey = matKey.get(fair.material); used.add(M.fairings); }
  const cutFairings = (sg, d0, d1) => {
    const dOf = (V, i) => sg * ((V[i][0] + V[i + 1][0] + V[i + 2][0]) / 3 - cx);
    const mine = [], other = [];
    for (let i = 0; i < fairV.length; i += 3) (dOf(fairV, i) >= d0 && dOf(fairV, i) < d1 ? mine : other).push(fairV[i], fairV[i + 1], fairV[i + 2]);
    fairV = other;
    // one group per canoe (they are well apart in span)
    const tris = [];
    for (let i = 0; i < mine.length; i += 3) tris.push([dOf(mine, i), mine[i], mine[i + 1], mine[i + 2]]);
    tris.sort((a, b) => a[0] - b[0]);
    const groups = [];
    for (const t of tris) { const g = groups[groups.length - 1]; if (g && t[0] - g.dMax < 0.26 * U) { g.V.push(t[1], t[2], t[3]); g.dMax = t[0]; } else groups.push({ V: [t[1], t[2], t[3]], dMax: t[0] }); }
    const aft = [], seg = [], cs = [];
    for (const g of groups) {
      let lo = Infinity, hi = -Infinity; for (const v of g.V) { const d = sg * (v[0] - cx); lo = Math.min(lo, d); hi = Math.max(hi, d); }
      const zc = M.flapLine((lo + hi) / 2), f = (p) => zc - p[2]; // positive aft of the cut
      const [a, fwd] = split(g.V, f);
      aft.push(...a); addStatic(fairKey, fwd);
      // the cut ring as segments (one per triangle crossing the plane), around its centre
      const ci = cs.length, C = [0, 0, 0]; let nC = 0;
      for (let i = 0; i < g.V.length; i += 3) {
        const T = [g.V[i], g.V[i + 1], g.V[i + 2]], dd = T.map(f), X = [];
        for (let k = 0; k < 3; k++) { const dp = dd[k], dq = dd[(k + 1) % 3]; if ((dp >= 0) !== (dq >= 0)) X.push(lerpV(T[k], T[(k + 1) % 3], dp / (dp - dq))); }
        if (X.length !== 2) continue;
        seg.push([X[0], X[1], ci]);
        for (const x of X) { C[0] += x[0]; C[1] += x[1]; C[2] += x[2]; nC++; }
      }
      cs.push(C.map((c) => c / Math.max(1, nC)));
    }
    return aft.length ? { extra: [{ key: fairKey, V: aft }], skirt: { key: fairKey, seg, cs } } : {};
  };
  for (const sg of [1, -1]) {
    const X = (d) => cx + sg * d;
    for (const [d0, d1] of M.flaps) {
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
      moving.push({ kind: 'flap', key: wingKey, V: flap, axisA: [h0[0], y, h0[1]], axisB: [h1[0], y, h1[1]], test: [X(midD), y, M.te(midD)], filler: { top, bot }, ...cutFairings(sg, d0, d1) });
    }
  }
  addStatic(fairKey, fairV); // any fairing outside the flap spans
  const seams = []; // spoiler outlines (model points) to draw into the wing texture when it has none
  for (const sg of [1, -1]) {
    const X = (d) => cx + sg * d;
    for (const [[a0, f0d], [a1, f1d]] of M.spoilers) {
      // corners: aft edge on the flap line, front edge on the spoiler front line; a hair inside the panel
      // lines so the gaps between the six panels stay visible
      const e = 0.015 * U;
      if (M.spoilerLines) seams.push([[X(a0), M.flapLine(a0)], [X(a1), M.flapLine(a1)], [X(f1d), M.spoilerFront(f1d)], [X(f0d), M.spoilerFront(f0d)]]);
      const A0 = [X(a0 + e), M.flapLine(a0 + e) + e], A1 = [X(a1 - e), M.flapLine(a1 - e) + e];
      const F0 = [X(f0d + e), M.spoilerFront(f0d + e) - e], F1 = [X(f1d - e), M.spoilerFront(f1d - e) - e];
      const mid = [(A0[0] + A1[0] + F0[0] + F1[0]) / 4, (A0[1] + A1[1] + F0[1] + F1[1]) / 4];
      const fs = [vplane(A0, A1, mid), vplane(F0, F1, mid), vplane(A0, F0, mid), vplane(A1, F1, mid), (p) => p[2] - M.wingZmin];
      const [panel] = region(wingV, fs);
      const top = [];
      for (let i = 0; i < panel.length; i += 3) {
        const a = panel[i], b = panel[i + 1], c = panel[i + 2];
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (ny / (Math.hypot(nx, ny, nz) || 1) > 0.3) top.push(...[a, b, c].map((v) => [v[0], v[1] + 0.015 * U, v[2], ...v.slice(3)]));
      }
      if (!top.length) continue;
      // hinge along the front edge, at the panel's height there
      const yF = (P) => { const H = hitsAt(P[0], P[1]); return H.length ? Math.max(...H.map((h) => h.y)) + 0.015 * U : yOf(top, () => true); };
      const midA = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2];
      moving.push({ kind: 'spoiler', key: wingKey, V: top, axisA: [F0[0], yF(F0), F0[1]], axisB: [F1[0], yF(F1), F1[1]], test: [midA[0], yF(midA), midA[1]] });
    }
  }
  addStatic(wingKey, wingV);
  // very thin seam lines round each spoiler, drawn into a copy of the wing texture (shared by every instance)
  if (seams.length && mats[wingKey].map && mats[wingKey].map.image) {
    const img = mats[wingKey].map.image, W = img.width, H = img.height;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    g.strokeStyle = 'rgba(78, 84, 92, 0.95)'; g.lineWidth = Math.max(1.2, W / 700); g.lineJoin = 'round';
    for (const P of seams) {
      g.beginPath();
      let pen = false;
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = P[k], [x1, z1] = P[(k + 1) % 4];
        for (let i = 0; i <= 16; i++) {
          const t = i / 16, Hs = hitsAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
          if (!Hs.length) { pen = false; continue; }
          const h = Hs.reduce((a, b) => (b.y > a.y ? b : a));
          if (pen) g.lineTo(h.u * W, h.v * H); else { g.moveTo(h.u * W, h.v * H); pen = true; }
        }
      }
      g.stroke();
    }
    const old = mats[wingKey].map, t = new THREE.CanvasTexture(cv);
    t.flipY = old.flipY; t.colorSpace = old.colorSpace; t.wrapS = old.wrapS; t.wrapT = old.wrapT; t.anisotropy = 4;
    mats[wingKey].map = t;
  }

  // fin: livery UVs (if repainted), rudder cut out
  const fin = meshes.get(M.fin), finKey = matKey.get(fin.material);
  used.add(M.fin);
  let finV = meshVerts(fin);
  const fb = new THREE.Box3().setFromObject(fin);
  if (M.livery) {
    // the livery painter's fin layout (livery.js FIN): left face u 0..0.5, right face 0.5..1 mirrored;
    // v up the fin, u scaled like v so the logo keeps its shape, centred mid-chord at 53 % height
    const Hf = fb.max.y - fb.min.y, span = (Hf * 10) / 6.6, yL = fb.min.y + 0.53 * Hf;
    // mid-chord at that height, interpolated between the root and tip sections (the fin may have no vertex there)
    const sec = (sel) => { let lo = Infinity, hi = -Infinity, ys = 0, n = 0; for (const v of finV) if (sel(v)) { lo = Math.min(lo, v[2]); hi = Math.max(hi, v[2]); ys += v[1]; n++; } return { zm: (lo + hi) / 2, y: ys / Math.max(1, n) }; };
    const rs = sec((v) => v[1] < fb.min.y + 0.25 * Hf), ts = sec((v) => v[1] > fb.max.y - 0.25 * Hf);
    const zL = rs.zm + ((ts.zm - rs.zm) * (yL - rs.y)) / ((ts.y - rs.y) || 1);
    for (let i = 0; i < finV.length; i += 3) {
      const a = finV[i], b = finV[i + 1], c = finV[i + 2];
      const nx = a[3] + b[3] + c[3];
      const right = Math.abs(nx) > 0.6 ? nx < 0 : (a[0] + b[0] + c[0]) / 3 < cx; // model -x = game right
      for (const v of [a, b, c]) {
        const uz = 0.59 + (zL - v[2]) / span;
        v[6] = right ? 0.5 + 0.5 * (1 - uz) : 0.5 * uz; v[7] = (v[1] - fb.min.y) / Hf;
      }
    }
  }
  {
    const R = M.rudder;
    const [ya, za] = R.a, [yb, zb] = R.b;
    let ny = -(zb - za), nz = yb - ya; const L = Math.hypot(ny, nz); ny /= L; nz /= L;
    let d = -(ny * ya + nz * za);
    if (ny * ya + nz * (za - 1) + d < 0) { ny = -ny; nz = -nz; d = -d; }
    const [rud, rest] = region(finV, [(p) => ny * p[1] + nz * p[2] + d, (p) => p[1] - R.y0]);
    addStatic(finKey, rest);
    const zAt = (y) => za + ((y - ya) * (zb - za)) / (yb - ya);
    const yt = (R.y0 + yb) / 2;
    moving.push({ kind: 'rudder', key: finKey, V: rud, axisA: [cx, R.y0, zAt(R.y0)], axisB: [cx, yb, zAt(yb)], test: [cx, yt, zAt(yt) - 1.0 * U] });
  }

  // gear
  const gearV = (names, sel) => {
    const out = {};
    for (const n of names) {
      const m = meshes.get(n); if (!m) continue; used.add(n);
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
  const strutTop = (V) => { let top = -Infinity; for (const v of V) top = Math.max(top, v[1]); const t = V.filter((v) => v[1] > top - 0.03); const a = [0, 0, 0]; for (const v of t) { a[0] += v[0] / t.length; a[1] += v[1] / t.length; a[2] += v[2] / t.length; } return a; };
  const centroid = (V) => { const a = [0, 0, 0]; for (const v of V) { a[0] += v[0] / V.length; a[1] += v[1] / V.length; a[2] += v[2] / V.length; } return a; };
  if (M.gear) {
    const parts = gearV(M.gear.nose, () => true);
    const strut = meshVerts(meshes.get(M.gear.nose[2]));
    const top = strutTop(strut);
    const wheel = centroid(meshVerts(meshes.get(M.gear.nose[0])));
    for (const [k, V] of Object.entries(parts)) moving.push({ kind: 'gear', gear: 'nose', key: k, V, axisA: top, axisB: [top[0] + 1, top[1], top[2]], test: wheel });
  }
  if (M.gear) for (const sg of [1, -1]) {
    const sel = (x) => sg * (x - cx) > 0;
    const parts = gearV(M.gear.main, sel);
    const strut = meshVerts(meshes.get(M.gear.main[2])).filter((v) => sel(v[0]));
    const top = strutTop(strut);
    const wheel = centroid(meshVerts(meshes.get(M.gear.main[0])).filter((v) => sel(v[0])));
    for (const [k, V] of Object.entries(parts)) moving.push({ kind: 'gear', gear: 'main', key: k, V, axisA: top, axisB: [top[0], top[1], top[2] + 1], test: wheel });
  }

  // fuselage with livery: cylindrical UVs in the livery painter's layout (u nose → tail, v round from the belly
  // through game right, top and left), about each cross-section's own centre; triangles across the belly seam
  // get v past 1 (the texture repeats in v)
  const fusV = meshVerts(meshes.get(M.fuselage));
  let cockpitUV = null;
  if (M.livery) {
    used.add(M.fuselage);
    const nbin = 96, lo = new Array(nbin).fill(Infinity), hi = new Array(nbin).fill(-Infinity), Lz = bb.max.z - bb.min.z;
    const bin = (z) => Math.max(0, Math.min(nbin - 1, Math.floor(((bb.max.z - z) / Lz) * nbin)));
    for (const v of fusV) { const b = bin(v[2]); lo[b] = Math.min(lo[b], v[1]); hi[b] = Math.max(hi[b], v[1]); }
    // section centres, gaps filled and smoothed, then interpolated along z (no jumps between slices)
    let C = lo.map((l, i) => (l === Infinity ? null : (l + hi[i]) / 2));
    for (let i = 0; i < nbin; i++) if (C[i] === null) C[i] = i ? C[i - 1] ?? yc : yc;
    for (let pass = 0; pass < 3; pass++) C = C.map((c, i) => (C[Math.max(0, i - 2)] + C[Math.max(0, i - 1)] + c + C[Math.min(nbin - 1, i + 1)] + C[Math.min(nbin - 1, i + 2)]) / 5);
    const centre = (z) => { const f = Math.max(0, Math.min(nbin - 1.001, ((bb.max.z - z) / Lz) * nbin - 0.5)), i = Math.floor(f); return C[i] + (C[i + 1] - C[i]) * (f - i); };
    // the barrel is made of very long triangles (nose to tail): slice it every 0.75 m along the length so the
    // UVs follow the curvature (a window row would otherwise run diagonally across each long triangle)
    let FV = fusV;
    for (let z = bb.min.z + 0.75 * U; z < bb.max.z; z += 0.75 * U) { const [a, b] = split(FV, (p) => p[2] - z); FV = a.concat(b); }
    const V = FV.map((v) => {
      const yC = centre(v[2]);
      let a = Math.atan2(-(v[0] - cx), -(v[1] - yC)) / (2 * Math.PI); if (a < 0) a += 1;
      return [v[0], v[1], v[2], v[3], v[4], v[5], (bb.max.z - v[2]) / Lz, a];
    });
    for (let i = 0; i < V.length; i += 3) {
      const t = [V[i], V[i + 1], V[i + 2]], vs = t.map((q) => q[7]);
      if (Math.max(...vs) - Math.min(...vs) > 0.5) for (const q of t) if (q[7] < 0.5) q[7] += 1;
    }
    addStatic(matKey.get(meshes.get(M.fuselage).material), V);
    // windshield outlines: rays from the front / side onto the nose surface, hit points in livery UVs
    if (M.cockpit) {
      const uvOf = (p) => { let a = Math.atan2(-(p[0] - cx), -(p[1] - centre(p[2]))) / (2 * Math.PI); if (a < 0) a += 1; return [(bb.max.z - p[2]) / Lz, a]; };
      const ray = (o, d) => { // nearest hit (Möller–Trumbore) on the fuselage
        let best = Infinity;
        for (let i = 0; i < fusV.length; i += 3) {
          const a = fusV[i], b = fusV[i + 1], c = fusV[i + 2];
          const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const pv = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
          const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2]; if (Math.abs(det) < 1e-12) continue;
          const tv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], uu = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det; if (uu < 0 || uu > 1) continue;
          const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
          const vv = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det; if (vv < 0 || uu + vv > 1) continue;
          const t = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det; if (t > 0 && t < best) best = t;
        }
        return best === Infinity ? null : [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
      };
      const outline = (P, hitOf) => { const out = []; for (let k = 0; k < P.length; k++) { const [a, b] = [P[k], P[(k + 1) % P.length]]; for (let i = 0; i < 8; i++) { const h = hitOf(a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8); if (h) out.push(uvOf(h)); } } return out; };
      cockpitUV = [
        ...M.cockpit.front.map((P) => outline(P, (x, h) => ray([cx - x * U, yc + h * U, bb.max.z + 20 * U], [0, 0, -1]))),
        ...M.cockpit.side.map((P) => outline(P, (dz, h) => ray([cx - 20 * U, yc + h * U, bb.max.z - dz * U], [1, 0, 0]))),
      ];
    }
  }

  // everything else is static
  for (const m of all) if (!used.has(m.name)) addStatic(matKey.get(m.material), meshVerts(m));

  // to game frame
  const staticGeo = [...statics].map(([key, V]) => ({ key, ...geomOf(V) }));
  const fillTo = (L) => L.map((q) => [...toGame(q), q[3], q[4]]);
  const movingGeo = moving.map((p) => ({ ...p, ...geomOf(p.V), V: null, axisA: toGame(p.axisA), axisB: toGame(p.axisB), test: toGame(p.test), filler: p.filler && { top: fillTo(p.filler.top), bot: fillTo(p.filler.bot) },
    extra: p.extra && p.extra.map((e) => ({ key: e.key, ...geomOf(e.V) })),
    skirt: p.skirt && { key: p.skirt.key, seg: p.skirt.seg.map(([a, b, ci]) => [[...toGame(a), a[6], a[7]], [...toGame(b), b[6], b[7]], ci]), cs: p.skirt.cs.map(toGame) } }));

  // light positions (game frame)
  const sp = M.lightSpots({ cx, bb, zNoseW, wingV: meshVerts(wing), fusV, hitsAt });
  const tipR = toGame(sp.tip); // model +x side -> game -x (left)
  const lights = {
    navL: tipR, navR: [-tipR[0], tipR[1], tipR[2]],
    tail: toGame(sp.tail), beaconT: toGame(sp.beaconT), beaconB: toGame(sp.beaconB),
    landL: toGame(sp.landL), landR: toGame(sp.landR), taxi: sp.taxi && toGame(sp.taxi),
  };
  const noseZ = toGame([cx, yc, bb.max.z])[2];
  const finTipLE = toGame([cx, fb.max.y, fb.max.z - (fb.max.z - fb.min.z) * 0.85]);
  // area lit by the logo lights: the fuselage side between the cockpit and the wing root
  const logo = { z0: noseZ + M.logoZ0, z1: toGame([cx, yc, M.logoZ1])[2] - 1.0, ring: 0.6 * (bb.max.x - bb.min.x) / 2 * s };
  return { M, mats, fusKey: matKey.get(meshes.get(M.fuselage).material), finKey, staticGeo, movingGeo, lights, cgHeight, noseZ, finTipLE, logo,
    hasGear: !!M.gear, wheelbase: M.gear ? (zNoseW - zMain) * s : null, cockpitUV };
}

// ---------------------------------------------------------------- per-instance model
const glowCache = { t: null };
function glowTex() {
  if (glowCache.t) return glowCache.t;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (glowCache.t = new THREE.CanvasTexture(c));
}

function bufGeo({ pos, nor, uv }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor.slice(), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  g.computeBoundingSphere();
  return g;
}

// Flap gap filler: strips from the wing's cut edge (fixed) to the flap's front edge (moving), upper and lower
// skin. Only rewritten when the flap moves; zero area (hidden inside the wing) when the flaps are up.
function makeFiller(F, mat, body) {
  const skins = [[F.top, 1], [F.bot, -1]];
  let nTri = 0; for (const [L] of skins) nTri += (L.length - 1) * 2;
  const pos = new Float32Array(nTri * 9), nor = new Float32Array(nTri * 9), uv = new Float32Array(nTri * 6);
  const A = [], idx = [], side = []; // fixed points; per vertex: [point index, moving?], skin side
  for (const [L, up] of skins) {
    const base = A.length;
    for (const q of L) A.push(new THREE.Vector3(q[0], q[1], q[2]));
    for (let i = 0; i + 1 < L.length; i++) {
      const quad = up > 0 ? [[i, 0], [i + 1, 0], [i + 1, 1], [i, 0], [i + 1, 1], [i, 1]] : [[i, 0], [i + 1, 1], [i + 1, 0], [i, 0], [i, 1], [i + 1, 1]];
      for (const [k, mv] of quad) {
        const n = idx.length;
        idx.push([base + k, mv]); side.push(up);
        nor.set([0, up, 0], n * 3);
        uv.set([L[k][3], L[k][4]], n * 2);
      }
    }
  }
  const uv0 = uv.slice();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  body.add(mesh);
  const B = A.map((p) => p.clone()), v = new THREE.Vector3();
  return {
    mesh,
    update(h) {
      for (let i = 0; i < A.length; i++) B[i].copy(v.copy(A[i]).sub(h.base).applyMatrix4(h.pivot.matrix));
      idx.forEach(([k, mv], n) => { const p = mv ? B[k] : A[k]; pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z; uv[n * 2] = uv0[n * 2]; uv[n * 2 + 1] = uv0[n * 2 + 1]; });
      // keep every triangle front-facing towards its skin's side (a double-sided material would otherwise
      // shade the back face dark) and light it like the wing skin it continues (normal straight up / down)
      for (let t = 0; t < idx.length; t += 3) {
        const o = t * 3;
        const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
        const wx = pos[o + 6] - pos[o], wy = pos[o + 7] - pos[o + 1], wz = pos[o + 8] - pos[o + 2];
        const ny = uz * wx - ux * wz, up = side[t];
        if (ny * up < 0) {
          for (let j = 0; j < 3; j++) { const tmp = pos[o + 3 + j]; pos[o + 3 + j] = pos[o + 6 + j]; pos[o + 6 + j] = tmp; }
          const q = t * 2; for (let j = 0; j < 2; j++) { const tmp = uv[q + 2 + j]; uv[q + 2 + j] = uv[q + 4 + j]; uv[q + 4 + j] = tmp; }
        }
        for (let j = 0; j < 3; j++) { nor[o + j * 3] = 0; nor[o + j * 3 + 1] = up; nor[o + j * 3 + 2] = 0; }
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
  mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  body.add(mesh);
  const seg = S.seg.map(([a, b, ci]) => ({ a: new THREE.Vector3(a[0], a[1], a[2]), b: new THREE.Vector3(b[0], b[1], b[2]), ua: [a[3], a[4]], ub: [b[3], b[4]], ci }));
  const C = S.cs.map((c) => new THREE.Vector3(...c)), C2 = C.map((c) => c.clone());
  const a2 = new THREE.Vector3(), b2 = new THREE.Vector3(), ref = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3(), m = new THREE.Vector3();
  let w = 0;
  const tri = (p0, u0, p1, u1, p2, u2, r) => {
    e1.subVectors(p1, p0); e2.subVectors(p2, p0); nn.crossVectors(e1, e2);
    m.copy(p0).add(p1).add(p2).multiplyScalar(1 / 3).sub(r);
    if (nn.dot(m) < 0) { [p1, p2] = [p2, p1]; [u1, u2] = [u2, u1]; nn.negate(); }
    if (nn.lengthSq() < 1e-12) nn.copy(m); nn.normalize();
    for (const [p, u] of [[p0, u0], [p1, u1], [p2, u2]]) { pos.set([p.x, p.y, p.z], w * 3); nor.set([nn.x, nn.y, nn.z], w * 3); uv.set(u, w * 2); w++; }
  };
  return {
    mesh,
    update(h) {
      const tf = (p, out) => out.copy(p).sub(h.base).applyMatrix4(h.pivot.matrix);
      C.forEach((c, i) => tf(c, C2[i]));
      w = 0;
      for (const s of seg) {
        tf(s.a, a2); tf(s.b, b2);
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

export function buildGlbAircraft(spec, livery) {
  const T = TEMPL.get(spec.glb || spec.id);
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.matrixAutoUpdate = false;
  root.add(body);
  const F0 = aircraftFrame(spec);

  // materials: shared textures, own material objects (the game disposes materials on a type change)
  const logoU = { value: 0 };
  const materials = {}, textures = [];
  // models without their own livery are painted with the player's livery (fuselage and fin textures per instance)
  const own = {};
  if (T.M.livery && livery) {
    const ft = paintFuselage(livery, F0, spec, { cockpit: !T.cockpitUV });
    // the model's own windshield (both sides: the left side mirrors v)
    if (T.cockpitUV) {
      const cv = ft.image, g = cv.getContext('2d'), W = cv.width, H = cv.height;
      g.fillStyle = g.strokeStyle = '#121a24'; g.lineWidth = 2; g.lineJoin = 'round';
      for (const P of T.cockpitUV) for (const side of [0, 1]) {
        if (P.length < 3) continue;
        g.beginPath();
        P.forEach(([u, v], i) => { const vv = side ? 1 - v : v; const px = u * W, py = (1 - vv) * H; i ? g.lineTo(px, py) : g.moveTo(px, py); });
        g.closePath(); g.fill(); g.stroke(); // stroked too, so no slivers of paint show between the panes
      }
    }
    ft.wrapT = THREE.RepeatWrapping; ft.needsUpdate = true;
    own[T.fusKey] = ft; own[T.finKey] = paintTail(livery);
    textures.push(own[T.fusKey], own[T.finKey]);
  }
  const engineCol = T.M.livery && livery ? new THREE.Color(livery.engine).lerp(new THREE.Color(0xffffff), 0.12) : null;
  for (const [key, m] of Object.entries(T.mats)) {
    const map = own[key] || m.map;
    const tint = engineCol && (T.M.engineMats || []).includes(key) ? engineCol.getHex() : 0xffffff;
    const mat = new THREE.MeshPhongMaterial({ map, color: map ? tint : m.color, shininess: m.shininess, specular: m.metal > 0.2 ? 0x555555 : 0x2a2a2a, side: THREE.DoubleSide });
    if (map) { mat.emissiveMap = map; mat.emissive.setRGB(0, 0, 0); }
    materials[key] = mat;
  }
  // logo lights: at night the fuselage sides from behind the cockpit to the wing root are floodlit
  const fus = materials[T.fusKey];
  if (fus) {
    fus.onBeforeCompile = (sh) => {
      sh.uniforms.uLogo = logoU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBodyP; varying vec3 vBodyN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBodyP = position; vBodyN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uLogo; varying vec3 vBodyP; varying vec3 vBodyN;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float zs = smoothstep(${T.logo.z0.toFixed(2)} - 1.5, ${T.logo.z0.toFixed(2)}, vBodyP.z) * (1.0 - smoothstep(${T.logo.z1.toFixed(2)}, ${T.logo.z1.toFixed(2)} + 2.0, vBodyP.z));
          float side = smoothstep(0.2, 0.6, abs(normalize(vBodyN).x)) * smoothstep(-1.4, -0.4, vBodyP.y);
          float ring = abs(vBodyP.x) > ${T.logo.ring.toFixed(2)} ? 1.0 : 0.0;
          totalEmissiveRadiance += diffuseColor.rgb * uLogo * zs * side * ring * 0.95;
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
  const parts = { flaps: [], spoilers: [], gear: [], rudder: [] };
  const v = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const p of T.movingGeo) {
    const A = new THREE.Vector3(...p.axisA), axis = new THREE.Vector3(...p.axisB).sub(A).normalize();
    const pivot = new THREE.Group();
    pivot.position.copy(A);
    pivot.matrixAutoUpdate = false; pivot.updateMatrix();
    const mesh = new THREE.Mesh(bufGeo(p), materials[p.key]);
    mesh.position.copy(A).multiplyScalar(-1);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    pivot.add(mesh);
    body.add(pivot);
    // which way is "positive": flaps down, spoilers up, rudder trailing edge right, gear inboard / forward
    const test = new THREE.Vector3(...p.test).sub(A);
    v.copy(test).applyQuaternion(q.setFromAxisAngle(axis, 10 * DEG));
    let sign = 1;
    if (p.kind === 'flap' && v.y > test.y) sign = -1;
    if (p.kind === 'spoiler' && v.y < test.y) sign = -1;
    if (p.kind === 'rudder' && v.x < test.x) sign = -1;
    if (p.kind === 'gear' && p.gear === 'main' && Math.abs(v.x + A.x) > Math.abs(test.x + A.x)) sign = -1;
    if (p.kind === 'gear' && p.gear === 'nose' && v.z > test.z) sign = -1;
    const h = { pivot, axis, base: A.clone(), sign, gear: p.gear };
    if (p.filler && p.filler.top.length > 1) h.filler = makeFiller(p.filler, materials[p.key], body);
    // more pieces riding on the same pivot (the aft parts of the flap track fairings), and their skirt
    for (const e of p.extra || []) {
      const m = new THREE.Mesh(bufGeo(e), materials[e.key]);
      m.position.copy(A).multiplyScalar(-1);
      m.matrixAutoUpdate = false; m.updateMatrix();
      pivot.add(m);
    }
    if (p.skirt && p.skirt.seg.length) h.skirt = makeSkirt(p.skirt, materials[p.skirt.key], body);
    if (p.kind === 'flap') parts.flaps.push(h);
    else if (p.kind === 'spoiler') parts.spoilers.push(h);
    else if (p.kind === 'rudder') parts.rudder.push(h);
    else parts.gear.push(h);
  }
  // no gear in the model: the parametric gear (struts, bogies, wheels) for this type
  if (!T.hasGear) {
    const metal = new THREE.MeshPhongMaterial({ color: 0xb4b9c0, shininess: 60, specular: 0x555555 });
    const tyre = new THREE.MeshPhongMaterial({ color: 0x1e1f22, shininess: 8 });
    const dark = new THREE.MeshPhongMaterial({ color: 0x3a3d42, shininess: 20 });
    materials._gearMetal = metal; materials._gearTyre = tyre; materials._gearDark = dark;
    for (const g of buildGear(metal, tyre, dark, spec, F0)) {
      g.pivot.matrixAutoUpdate = false; g.pivot.updateMatrix();
      body.add(g.pivot);
      parts.gear.push({ pivot: g.pivot, axis: g.axis, angle: g.angle, param: true });
    }
  }

  // lights
  const sprites = [];
  const mk = (color, pos, size, vis = true) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.set(...pos); sp.scale.set(size, size, 1); sp.visible = vis;
    sp.matrixAutoUpdate = false; sp.updateMatrix();
    body.add(sp); sprites.push(sp);
    return sp;
  };
  const L = T.lights;
  const navL = mk(0xff2020, L.navL, 1.6), navR = mk(0x20ff40, L.navR, 1.6), tail = mk(0xffffff, L.tail, 1.2);
  const strobes = [mk(0xffffff, [L.navL[0] - 0.1, L.navL[1], L.navL[2] + 0.5], 3.4, false), mk(0xffffff, [L.navR[0] + 0.1, L.navR[1], L.navR[2] + 0.5], 3.4, false), mk(0xffffff, [L.tail[0], L.tail[1], L.tail[2] + 0.15], 2.6, false)];
  const beacons = [mk(0xff1a1a, L.beaconT, 1.9, false), mk(0xff1a1a, L.beaconB, 1.9, false)];
  const landing = [mk(0xfff6e0, L.landL, 5, false), mk(0xfff6e0, L.landR, 5, false), mk(0xfff6e0, L.taxi || [0, -spec.cgHeight + 1.0, F0.noseZ - 0.3], 3, false)];
  // v1.12 taxi / take-off / landing lights (src/aircraft-lights.js)
  const noseGearZ = L.taxi ? L.taxi[2] : F0.noseZ; // the model's taxi-light spot sits at the nose wheel
  const rudderTip = mk(0xffffff, [0, T.finTipLE[1] - 0.2, T.finTipLE[2] + 2.6], 1.3, false);
  const taxiSrc = mk(0xffd27a, L.taxi || [0, -spec.cgHeight + 1.2, noseGearZ - 0.4], 2.2, false);
  const spot = buildTaxiSpot(body, -T.cgHeight, noseGearZ);
  const finMat = materials[T.finKey];
  body.updateMatrix();

  let nightK = 0;
  const setNight = (k) => {
    nightK = k;
    logoU.value = k;
    for (const m of Object.values(materials)) if (m.emissiveMap) m.emissive.setRGB(0.07 * k, 0.07 * k, 0.07 * k);
  };

  // only recompute what changed
  const last = { fp: NaN, ab: NaN, gp: NaN, rd: NaN };
  const ch = (k, x) => { if (Math.abs(x - last[k]) < 1e-4) return false; last[k] = x; return true; };
  const turn = (h, ang, offset) => {
    h.pivot.quaternion.setFromAxisAngle(h.axis, h.sign * ang);
    h.pivot.position.copy(h.base); if (offset) h.pivot.position.add(offset);
    h.pivot.updateMatrix();
    if (h.filler) h.filler.update(h);
    if (h.skirt) h.skirt.update(h);
  };
  const off = new THREE.Vector3();
  function update(ac, t) {
    const fp = ac.flapPos || 0, ab = ac.airbrake || 0, gp = ac.gearPos ?? 1, rd = ac.rudderPos || 0;
    const [fd, fa] = T.M.flapTravel;
    if (ch('fp', fp)) for (const f of parts.flaps) turn(f, fp * 30 * DEG, off.set(0, -fd * fp, fa * fp));
    if (ch('ab', ab)) for (const s of parts.spoilers) turn(s, ab * 48 * DEG);
    if (ch('rd', rd)) for (const r of parts.rudder) turn(r, rd * 25 * DEG);
    if (ch('gp', gp)) for (const g of parts.gear) {
      if (g.param) { g.pivot.quaternion.setFromAxisAngle(g.axis, (1 - gp) * g.angle); g.pivot.updateMatrix(); g.pivot.visible = gp > 0.03; continue; }
      turn(g, (1 - gp) * (g.gear === 'nose' ? 92 : 86) * DEG); g.pivot.visible = gp > 0.04;
    }
    // lights: nav always; beacon while the engines run; strobes on the runway and in the air
    const live = typeof ac.onGround === 'boolean';
    const strobe = live && (!ac.onGround || (ac.throttle || 0) > 0.5);
    const ts = t % 1.2, tb = t % 1.1;
    const st = strobe && (ts < 0.06 || (ts > 0.15 && ts < 0.21));
    for (const s of strobes) s.visible = st;
    const bc = live && tb < 0.13;
    beacons[0].visible = bc; beacons[1].visible = live && tb > 0.55 && tb < 0.68;
    const on = live && nightK > 0 && gp > 0.5;
    for (const l of landing) l.visible = on;
    navL.visible = navR.visible = tail.visible = true;
    rudderTip.visible = taxiSrc.visible = spot.visible = false;
    const mode = ac.lightMode || 'auto';
    let logo = nightK, fin = 0.07;
    if (mode === 'taxi' || mode === 'tolg') {
      // v1.12: only the wingtip flip-flop, the rudder tip and the taxi light; floodlights on take-off and landing
      for (const s of strobes) s.visible = false;
      beacons[0].visible = beacons[1].visible = false;
      for (const l of landing) l.visible = false;
      const ff = flipFlop(t); navL.visible = ff; navR.visible = !ff; tail.visible = false;
      rudderTip.visible = true; taxiSrc.visible = gp > 0.5; spot.visible = !!ac.onGround && gp > 0.5;
      logo = mode === 'tolg' ? nightK : 0; fin = mode === 'tolg' ? 0.6 : 0;
    }
    logoU.value = logo;
    if (finMat && finMat.emissiveMap) finMat.emissive.setRGB(fin * nightK, fin * nightK, fin * nightK);
  }

  const frame = { ...F0, zN: T.noseZ, noseTip: [0, -0.4, T.noseZ], finTipLE: T.finTipLE };
  return { root, body, update, setNight, parts, frame, materials: Object.values(materials), textures, glb: true };
}

export function glbInfo(id) { const T = TEMPL.get(id); return T && { cgHeight: T.cgHeight, noseZ: T.noseZ, wheelbase: T.wheelbase }; }
