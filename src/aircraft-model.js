import * as THREE from 'three';
import { paintFuselage, paintTail, FIN } from './livery.js';
import { DEG, lerp, clamp } from './util.js';
import { hasGlbModel, buildGlbAircraft } from './glb-aircraft.js';
import { buildTaxiSpot, fuselageFlood, flipFlop, DOT_K } from './aircraft-lights.js';

// Low-poly airliners built from parameters (metres). Origin = fuselage centreline at CG,
// forward = -Z, up = +Y, right = +X. Main wheels touch ground at y = -spec.cgHeight.
// the original 737-800 is the template; aircraftFrame(spec) maps template coordinates
// into each type (fuselage radius and length, wing span/chord/sweep, tail size, engine size,
// gear track and bogies, winglet style), so all eight types share one set of shapes.

const FUSELAGE = [
  [-18.0, 0.06, -0.26], [-17.85, 0.5, -0.22], [-17.5, 0.9, -0.15], [-16.9, 1.27, -0.08], [-16.1, 1.56, -0.04],
  [-15.1, 1.76, -0.01], [-14.0, 1.86, 0], [-12.5, 1.88, 0], [9.5, 1.88, 0], [11.5, 1.82, 0.06], [13.5, 1.64, 0.22],
  [15.5, 1.38, 0.45], [17.5, 1.05, 0.7], [19.3, 0.7, 0.95], [20.8, 0.38, 1.15], [21.5, 0.1, 1.25],
];
// Airbus noses are blunter (radome rings fill out sooner)
const NOSE_AIRBUS = { '-17.85': 0.66, '-17.5': 1.06, '-16.9': 1.42, '-16.1': 1.66, '-15.1': 1.8 };

const T_ROOT = 1.5, T_ROOTY = -1.05, T_ROOTZ = -5.6; // template wing-root leading edge

// Template wing sections for a type (adds a raked tip for raked/none styles)
function wingSections(winglet) {
  const W = [
    { p: [1.5, -1.05, -5.6], c: 7.9, t: 0.95 },
    { p: [6.3, -0.55, -3.15], c: 5.6, t: 0.62 },
    { p: [16.9, 0.57, 2.25], c: 1.35, t: 0.16 },
  ];
  if (winglet === 'raked') {
    // inboard of 15.2 m the wing is unchanged; the tip then sweeps back hard and narrows
    const a = W[1], b = W[2], t = (15.2 - a.p[0]) / (b.p[0] - a.p[0]);
    const mid = {
      p: [15.2, lerp(a.p[1], b.p[1], t), lerp(a.p[2], b.p[2], t)],
      c: lerp(a.c, b.c, t),
      t: lerp(a.t, b.t, t)
    };
    W[2] = mid;
    W.push({ p: [17.9, mid.p[1] + 0.32, mid.p[2] + 2.55], c: 0.75, t: 0.08 });
  }
  return W;
}
function secAt(W, x) {
  let i = 0;
  while (i < W.length - 2 && x > W[i + 1].p[0]) i++;
  const a = W[i], b = W[i + 1];
  const t = (x - a.p[0]) / (b.p[0] - a.p[0]);
  return {
    p: [x, lerp(a.p[1], b.p[1], t), lerp(a.p[2], b.p[2], t)],
    c: lerp(a.c, b.c, t),
    t: lerp(a.t, b.t, t)
  };
}

const frames = new Map();
export function aircraftFrame(spec) {
  if (frames.has(spec.id)) return frames.get(spec.id);
  const g = spec.geo || {};
  const R = (g.fusR || 1.88) / 1.88; // radial scale
  const Kt = Math.pow(R, 0.7); // tail-cone length scale
  const L = spec.length, zN = -(spec.noseToCg ?? 18), zT = zN + L;
  const b0 = zN + 5.5 * R, b1 = zT - 12 * Kt; // barrel start / end
  const fz = (z) => (z <= -12.5
    ? zN + (z + 18) * R
    : z <= 9.5 ? b0 + ((z + 12.5) * (b1 - b0)) / 22 : b1 + (z - 9.5) * Kt);
  const C = spec.wingArea / 124.6 / (spec.span / 35.8); // chord scale
  const W = wingSections(spec.winglet);
  const tipX = W[W.length - 1].p[0];
  const ext = spec.winglet === 'raked' || spec.winglet === 'none' ? 0 : 0.55;
  const Sx = (spec.span / 2 - ext - T_ROOT * R) / (tipX - T_ROOT); // span scale
  const sweep = g.sweep || 1, flex = g.flex || 0;
  const zW = T_ROOTZ * C;
  // template wing point -> type (handles both sides by sign of x)
  const wing = (x, y, z) => {
    const sg = x < 0 ? -1 : 1, ax = Math.abs(x);
    if (ax < T_ROOT) return [x * R, T_ROOTY * R + (y - T_ROOTY) * C, zW + (z - T_ROOTZ) * C];
    const s = secAt(W, Math.min(ax, tipX));
    const tt = clamp((ax - T_ROOT) / (tipX - T_ROOT), 0, 1.2);
    return [
      sg * (T_ROOT * R + (ax - T_ROOT) * Sx),
      T_ROOTY * R + (s.p[1] - T_ROOTY) * Sx + (y - s.p[1]) * C + flex * tt * tt,
      zW + (s.p[2] - T_ROOTZ) * Sx * sweep + (z - s.p[2]) * C,
    ];
  };
  const kf = Math.max(0.6, (spec.height - spec.cgHeight) / 9.5); // fin scale
  const fin = (x, y, z) => [x * kf, 1.3 * R + (y - 1.3) * kf, zT - (21.5 - z) * kf];
  const ks = (g.stab || 14.35) / 14.35;
  const stab = (x, y, z) => {
    const sg = x < 0 ? -1 : 1;
    return [sg * (0.4 * R + (Math.abs(x) - 0.4) * ks), 0.55 * R + (y - 0.55) * ks, zT - (21.5 - z) * ks];
  };
  const E = (g.fan || 1.55) / 1.55;
  // engine station: wing leading edge above the engine, then the template offset scaled by fan size
  const engX = g.engX || 4.95;
  const tx = T_ROOT + (engX - T_ROOT * R) / Sx;
  const le = wing(tx, secAt(W, tx).p[1], secAt(W, tx).p[2]);
  const nacR = 1.04 * E * (g.nacelle === 'flat' ? 0.9 : 1);
  let engY = le[1] - 1.26 * E;
  const minClear = g.nacelle === 'flat' ? 0.1 : 0.45; // nacelle bottom above the ground
  if (engY - nacR < -spec.cgHeight + minClear) engY = -spec.cgHeight + minClear + nacR;
  const eng = [engX, engY, le[2] - 4.56 * E];
  const mainZ = 1.0 * C, noseZ = mainZ - spec.wheelbase;
  const f = {
    R, Kt, L, zN, zT, b0, b1, fz, C, Sx, W, tipX, wing, fin, stab, kf, ks, E, eng, nacR, mainZ, noseZ, zW,
    fusR: 1.88 * R, halfSpan: spec.span / 2,
    finTop: fin(0, 7.5, 17.1 + 2.2), // fin tip trailing edge
    finTipLE: fin(0, 7.5, 17.1),
    noseTip: [0, -0.26 * R, zN],
    engLE: le,
  };
  frames.set(spec.id, f);
  return f;
}

function mapGeo(geo, fn) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = fn(p.getX(i), p.getY(i), p.getZ(i));
    p.setXYZ(i, v[0], v[1], v[2]);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function fuselageGeometry(F, airbus, seg = 32) {
  const pos = [], uv = [], idx = [];
  const n = FUSELAGE.length;
  for (let i = 0; i < n; i++) {
    const [z0, r0, yo] = FUSELAGE[i];
    const r = (airbus && NOSE_AIRBUS[String(z0)]) || r0;
    const z = F.fz(z0);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      pos.push(Math.sin(a) * r * F.R, (-Math.cos(a) * r * 1.05 + yo) * F.R, z);
      uv.push((z - F.zN) / F.L, j / seg);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j, b = a + seg + 1, c = a + 1, d = b + 1;
      idx.push(a, c, b, c, d, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Lifting surface from sections. Each section: {p:[x,y,z] leading edge, c: chord (along +z), t: thickness}
// axis: 'y' -> thickness along y (wing), 'x' -> thickness along x (fin). f0..f1 chord fraction range.
function surface(sections, { axis = 'y', f0 = 0, f1 = 1, sym = false, uvFn = null, mirror = false } = {}) {
  const prof = sym
    ? [[0, 0], [0.3, 0.5], [0.97, 0.05], [1, 0], [0.97, -0.05], [0.3, -0.5]]
    : [[0, 0], [0.3, 0.58], [0.97, 0.06], [1, 0], [0.97, -0.04], [0.3, -0.38]];
  const pts = (s) => prof.map(([f, k]) => {
    const fr = lerp(f0, f1, f);
    // thickness profile relative to full chord position
    let tk;
    if (f1 < 1 || f0 > 0) tk = k * (fr < 0.3 ? 1 : lerp(1, 0.08, (fr - 0.3) / 0.7));
    else tk = k;
    const x = s.p[0] + (axis === 'x' ? tk * s.t : 0);
    const y = s.p[1] + (axis === 'y' ? tk * s.t : 0);
    const z = s.p[2] + fr * s.c;
    return [mirror ? -x : x, y, z];
  });
  const P = sections.map(pts);
  const pos = [], uv = [];
  const push = (v, side) => {
    pos.push(v[0], v[1], v[2]);
    const u = uvFn ? uvFn(v, side) : [0, 0];
    uv.push(u[0], u[1]);
  };
  const tri = (a, b, c) => {
    const side = (a[0] + b[0] + c[0]) / 3 >= 0 ? 1 : 0; // which face of a vertical surface
    if (mirror) {
      push(a, side);
      push(c, side);
      push(b, side);
    } else {
      push(a, side);
      push(b, side);
      push(c, side);
    }
  };
  const m = prof.length;
  for (let i = 0; i < P.length - 1; i++) {
    for (let k = 0; k < m; k++) {
      const a = P[i][k], b = P[i][(k + 1) % m], c = P[i + 1][k], d = P[i + 1][(k + 1) % m];
      if (axis === 'y') {
        tri(a, c, b);
        tri(b, c, d);
      } else {
        tri(a, b, c);
        tri(b, d, c);
      }
    }
  }
  // tip cap
  const T = P[P.length - 1];
  for (let k = 1; k < m - 1; k++) {
    if (axis === 'y') tri(T[0], T[k + 1], T[k]);
    else tri(T[0], T[k], T[k + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

const FLAP_F = 0.8;

function slab(corners, thick) {
  // corners: 4 points (top surface) in order; makes a thin box downward by thick
  const [a, b, c, d] = corners;
  const dn = (p) => [p[0], p[1] - thick, p[2]];
  const v = [a, b, c, d, dn(a), dn(b), dn(c), dn(d)];
  const faces = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  const pos = [];
  for (const f of faces) {
    const q = f.map((i) => v[i]);
    for (const t of [[0, 1, 2], [0, 2, 3]]) for (const i of t) pos.push(...q[i]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function makeHinged(parent, hingeA, hingeB, geo, mat) {
  // pivot at hingeA, axis along (hingeB - hingeA) sorted so it points +x
  const A = new THREE.Vector3(...hingeA), B = new THREE.Vector3(...hingeB);
  if (B.x < A.x) {
    const t = A.clone();
    A.copy(B);
    B.copy(t);
  }
  const pivot = new THREE.Group();
  pivot.position.copy(A);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(A).multiplyScalar(-1);
  pivot.add(mesh);
  parent.add(pivot);
  return { pivot, axis: B.sub(A).normalize(), base: A.clone() };
}

// winglet sections relative to the template tip section (x out, y up, z aft)
const WINGLETS = {
  blended: [[[0, 0, 0.05], 1.3, 0.12], [[0.35, 1.1, 1.0], 0.95, 0.1], [[0.55, 2.45, 2.3], 0.55, 0.07]],
  sharklet: [
    [[0, 0, 0.05], 1.25, 0.12],
    [[0.32, 0.42, 0.42], 1.12, 0.11],
    [[0.6, 1.3, 1.45], 0.85, 0.09],
    [[0.74, 2.35, 2.65], 0.48, 0.06]
  ],
  split: [[[0, 0, 0.05], 1.3, 0.12], [[0.28, 0.65, 0.62], 1.05, 0.1], [[0.5, 2.45, 2.75], 0.42, 0.06]],
  splitLower: [[[0, -0.02, 0.25], 1.0, 0.1], [[0.32, -1.25, 1.45], 0.38, 0.05]],
};

export function buildAircraftModel(spec, livery) {
  // types with a supplied GLB model use it once it has loaded (737 MAX 8 keeps its own Lion Air livery;
  // the 787-8 is painted with the player's livery)
  if (spec.glb && hasGlbModel(spec.glb)) return buildGlbAircraft(spec, livery);
  const F = aircraftFrame(spec);
  const G = spec.geo || {};
  const R = F.R, C = F.C, E = F.E;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const fusTex = paintFuselage(livery, F, spec);
  const finTex = paintTail(livery);
  const fusMat = new THREE.MeshPhongMaterial({ map: fusTex, shininess: 55, specular: 0x333333 });
  const finMat = new THREE.MeshPhongMaterial({
    map: finTex,
    shininess: 40,
    specular: 0x222222,
    side: THREE.DoubleSide
  });
  const wingMat = new THREE.MeshPhongMaterial({
    color: 0xc8ccd2,
    shininess: 40,
    specular: 0x333333,
    side: THREE.DoubleSide
  });
  const panelMat = new THREE.MeshPhongMaterial({ color: 0xb2b8c0, shininess: 30, side: THREE.DoubleSide });
  const engMat = new THREE.MeshPhongMaterial({
    color: new THREE.Color(livery.engine),
    shininess: 60,
    specular: 0x444444,
    side: THREE.DoubleSide
  });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x15171a });
  const metalMat = new THREE.MeshPhongMaterial({ color: 0x9aa0a8, shininess: 80 });
  const tyreMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  const bellyMat = new THREE.MeshPhongMaterial({ color: new THREE.Color(livery.belly), shininess: 40 });
  const wingletMat = new THREE.MeshPhongMaterial({
    color: new THREE.Color(livery.winglet),
    shininess: 40,
    side: THREE.DoubleSide
  });

  body.add(new THREE.Mesh(fuselageGeometry(F, spec.maker === 'Airbus'), fusMat));

  // wing-body fairing
  const fair = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), bellyMat);
  fair.scale.set(2.05 * R, 0.85 * R, 7.2 * C);
  fair.position.set(0, -1.25 * R, -1.2 * C);
  body.add(fair);

  const W = F.W, wing = F.wing;
  const wAt = (x) => secAt(W, x);
  const parts = { flaps: [], spoilers: [], gear: [] };
  for (const mirror of [false, true]) {
    body.add(new THREE.Mesh(mapGeo(surface(W, { f1: FLAP_F, mirror }), wing), wingMat));
    const sg = mirror ? -1 : 1;
    // trailing edge panels: inboard flap, outboard flap, aileron (static)
    const segsTE = [[1.7, 6.3, 'flap'], [6.3, 12.6, 'flap'], [12.6, Math.min(16.6, F.tipX - 0.3), 'ail']];
    for (const [x0, x1, kind] of segsTE) {
      const s0 = wAt(x0), s1 = wAt(x1);
      const geo = mapGeo(surface([s0, s1], { f0: FLAP_F, f1: 1, mirror }), wing);
      if (kind === 'ail') {
        body.add(new THREE.Mesh(geo, panelMat));
        continue;
      }
      const hA = wing(sg * x0, s0.p[1], s0.p[2] + FLAP_F * s0.c),
        hB = wing(sg * x1, s1.p[1], s1.p[2] + FLAP_F * s1.c);
      const h = makeHinged(body, hA, hB, geo, panelMat);
      parts.flaps.push(h);
    }
    // spoilers on upper surface
    for (const [x0, x1] of [[2.2, 6.0], [7.0, 12.2]]) {
      const s0 = wAt(x0), s1 = wAt(x1);
      const up = (s, f) => s.p[1] + s.t * lerp(0.58, 0.06, (f - 0.3) / 0.67) + 0.03;
      const fa = 0.56, fb = 0.79;
      const c = [
        wing(sg * x0, up(s0, fa), s0.p[2] + fa * s0.c), wing(sg * x1, up(s1, fa), s1.p[2] + fa * s1.c),
        wing(sg * x1, up(s1, fb), s1.p[2] + fb * s1.c), wing(sg * x0, up(s0, fb), s0.p[2] + fb * s0.c),
      ];
      const corners = mirror ? [c[1], c[0], c[3], c[2]] : c;
      const geo = slab(corners, 0.04 * C);
      parts.spoilers.push(makeHinged(body, c[0], c[1], geo, panelMat));
    }
    // winglets
    const tip = W[W.length - 1];
    const wl = WINGLETS[spec.winglet];
    if (wl) {
      const mk = (secs) =>
        mapGeo(
          surface(secs.map(([d, c, t]) => ({
            p: [tip.p[0] + d[0], tip.p[1] + d[1], tip.p[2] + d[2]],
            c,
            t
          })), { axis: 'x', sym: true, mirror }),
          wing
        );
      body.add(new THREE.Mesh(mk(wl), wingletMat));
      if (spec.winglet === 'split') body.add(new THREE.Mesh(mk(WINGLETS.splitLower), wingletMat));
    }
    // engine
    const eng = buildEngine(engMat, darkMat, metalMat, G);
    eng.scale.setScalar(E);
    eng.position.set(sg * F.eng[0], F.eng[1], F.eng[2]);
    body.add(eng);
    // pylon (reaches up into the wing)
    const pyH = Math.max(0.9 * E, F.engLE[1] - F.eng[1] - 0.25 * E);
    const py = new THREE.Mesh(new THREE.BoxGeometry(0.35 * E, pyH, 4.6 * E), wingMat);
    py.position.set(sg * F.eng[0], F.eng[1] + 0.5 * E + pyH / 2 - 0.05, F.eng[2] + 3.1 * E);
    py.rotation.x = -0.05;
    body.add(py);
  }
  // horizontal stabiliser
  const stab = [{ p: [0.4, 0.55, 15.6], c: 4.1, t: 0.4 }, { p: [7.15, 1.35, 19.6], c: 1.5, t: 0.12 }];
  body.add(new THREE.Mesh(mapGeo(surface(stab, {}), F.stab), wingMat));
  body.add(new THREE.Mesh(mapGeo(surface(stab, { mirror: true }), F.stab), wingMat));
  // vertical fin with livery (UVs in template space, then mapped)
  const finUv = (v, side) => {
    const uz = (v[2] - FIN.z0) / (FIN.z1 - FIN.z0);
    return [side ? 0.5 + 0.5 * (1 - uz) : 0.5 * uz, (v[1] - FIN.y0) / (FIN.y1 - FIN.y0)];
  };
  const finGeo = surface([
    { p: [0, 1.3, 12.6], c: 7.6, t: 0.65 },
    { p: [0, 4.4, 14.9], c: 4.7, t: 0.35 },
    { p: [0, 7.5, 17.1], c: 2.2, t: 0.18 },
  ], { axis: 'x', sym: true, uvFn: finUv });
  body.add(new THREE.Mesh(mapGeo(finGeo, F.fin), finMat));
  // dorsal fillet
  const dorsal = surface([
    { p: [0, 1.55, 9.6], c: 4.0, t: 0.3 },
    { p: [0, 2.35, 12.9], c: 1.0, t: 0.25 }
  ], { axis: 'x', sym: true, uvFn: finUv });
  body.add(new THREE.Mesh(mapGeo(dorsal, F.fin), finMat));

  // landing gear
  const gear = buildGear(metalMat, tyreMat, darkMat, spec, F);
  for (const g of gear) body.add(g.pivot);
  parts.gear = gear;

  // nav lights
  const lights = buildLights(body, F);
  // landing lights (wing roots) + nose taxi light, shown at night
  const mkL = (pos, size) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex(),
      color: new THREE.Color(0xfff6e0).multiplyScalar(DOT_K),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }));
    sp.position.set(...pos);
    sp.scale.set(size, size, 1);
    sp.visible = false;
    body.add(sp);
    return sp;
  };
  // wing-root glows 2.4 m (were 5 m, which spilled over the fuselage side)
  const landing = [
    mkL(wing(2.4, -1.0, -6.0), 2.4 * R),
    mkL(wing(-2.4, -1.0, -6.0), 2.4 * R),
    mkL([0, -spec.cgHeight + 1.0, F.noseZ - 0.3], 3)
  ];
  // taxi / take-off / landing lights (src/aircraft-lights.js): rudder-tip light, taxi light at the nose gear
  // and its pool on the ground 20 m ahead, floodlights on the front fuselage livery and the fin logo
  // no light on top of the fin (asked); the fin's floodlight only lights its logo
  const taxiSrc = mkL([0, -spec.cgHeight + 1.2, F.noseZ - 0.4], 2.2);
  taxiSrc.material.color.set(0xffd27a).multiplyScalar(DOT_K);
  taxiSrc.scale.set(2.8, 2.8, 1);
  const spot = buildTaxiSpot(body, -spec.cgHeight, F.noseZ);
  const flood = { value: 0 };
  fuselageFlood(fusMat, flood, F.zN + 4.5 * R, F.zW - 2, 0.55 * R * 1.88, `proc-flood-${spec.id}`, F.fusR);
  let nightK = 0, finK = 0.5;
  finMat.emissiveMap = finTex;
  fusMat.emissiveMap = fusTex;
  const setNight = (k) => {
    nightK = k;
    fusMat.emissive.setRGB(0.1 * k, 0.1 * k, 0.1 * k);
    finK = -1;
  };
  const setFin = (v) => {
    if (v !== finK) {
      finK = v;
      finMat.emissive.setRGB(v, v, v);
    }
  };

  root.traverse((o) => {
    if (o.isMesh) o.castShadow = false;
  });

  const q = new THREE.Quaternion();
  const tmp = new THREE.Vector3();
  function update(ac, t) {
    // flaps: down 32 deg + aft travel
    const fp = ac.flapPos;
    for (const f of parts.flaps) {
      q.setFromAxisAngle(f.axis, fp * 32 * DEG);
      f.pivot.quaternion.copy(q);
      f.pivot.position.copy(f.base).add(tmp.set(0, -0.12 * fp * C, 0.55 * fp * C));
    }
    for (const s of parts.spoilers) {
      q.setFromAxisAngle(s.axis, -ac.airbrake * 48 * DEG);
      s.pivot.quaternion.copy(q);
    }
    const gp = ac.gearPos;
    for (const g of parts.gear) {
      q.setFromAxisAngle(g.axis, (1 - gp) * g.angle);
      g.pivot.quaternion.copy(q);
      g.pivot.visible = gp > 0.03;
    }
    const mode = ac.lightMode || 'auto';
    if (mode === 'taxi' || mode === 'tolg') {
      // only the wingtip flip-flop, the rudder tip and the taxi light; floodlights on take-off and landing
      // plus the wing-root lights (their beams are main.js LandingBeams)
      lights.update(t, flipFlop(t));
      for (const l of landing.slice(0, 2)) l.visible = gp > 0.5;
      landing[2].visible = false;
      taxiSrc.visible = gp > 0.5;
      spot.visible = false;
    } else {
      lights.update(t);
      const on = nightK > 0 && ac.gearPos > 0.5;
      for (const l of landing) l.visible = on;
      taxiSrc.visible = spot.visible = false;
    }
    // logo floodlights (front upper fuselage, fin) on from dusk to sunrise in every phase
    const logo = ac.logoLight || 0;
    flood.value = logo;
    setFin(0.5 * nightK); // the fin's floodlight is the tail light (aircraft-lights.js finFlood)
  }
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
    frame: F,
    beamSpots,
    materials: [fusMat, finMat, engMat, bellyMat, wingletMat],
    textures: [fusTex, finTex]
  };
}

// Engine at fan scale 1 (CFM56-7); the caller scales the group by fan diameter.
function buildEngine(engMat, darkMat, metalMat, G) {
  const g = new THREE.Group();
  const flat = G.nacelle === 'flat' ? 0.9 : 1;
  const prof = [[0.88, 0], [1.0, 0.12], [1.04, 0.45], [1.02, 1.6], [0.93, 2.9], [0.72, 3.9], [0.66, 4.05]];
  const nac = new THREE.LatheGeometry(prof.map(([r, t]) => new THREE.Vector2(r, t)), 24).rotateX(Math.PI / 2);
  const m = new THREE.Mesh(nac, engMat);
  m.scale.set(1, flat, 1);
  g.add(m);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.08, 8, 24), metalMat);
  lip.scale.set(1, flat, 1);
  g.add(lip);
  const fan = new THREE.Mesh(new THREE.CircleGeometry(0.86, 24), darkMat);
  fan.position.z = 0.25;
  fan.scale.set(1, flat, 1);
  g.add(fan);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 12).rotateX(-Math.PI / 2), metalMat);
  spinner.position.z = 0.05;
  g.add(spinner);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.8, 16).rotateX(Math.PI / 2), darkMat);
  core.position.z = 4.3;
  g.add(core);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.0, 14).rotateX(Math.PI / 2), metalMat);
  cone.position.z = 5.1;
  g.add(cone);
  if (G.chevron) {
    // saw-tooth chevrons on the fan-nozzle trailing edge (LEAP-1B, Trent 1000)
    const n = 14, pos = [];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const P = (a, r, z) => [Math.sin(a) * r, Math.cos(a) * r * flat, z];
      pos.push(...P(a0, 0.665, 4.0), ...P(a1, 0.665, 4.0), ...P(am, 0.6, 4.38));
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cg.computeVertexNormals();
    g.add(new THREE.Mesh(cg, engMat));
  }
  return g;
}

export function buildGear(metalMat, tyreMat, darkMat, spec, F) {
  const out = [];
  const G = spec.geo || {};
  const wheel = (r, w) => new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2);
  const wr = G.wheelR || 0.57, axles = G.axles || 1, track = G.track || 2.86;
  const pivY = -1.1 * F.R;
  const len = spec.cgHeight + pivY - wr; // pivot to axle
  const dx = 0.42 * (wr / 0.57) * (axles > 1 ? 1.35 : 1);
  const span = axles === 3 ? 1.45 : 1.3; // axle spacing on a bogie
  // main gear
  for (const sg of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sg * track, pivY, F.mainZ);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * (wr / 0.57), 0.16 * (wr / 0.57), len + 0.07, 8), metalMat);
    strut.position.set(0, -len / 2, 0);
    pivot.add(strut);
    const zs = axles === 1 ? [0] : axles === 2 ? [-span / 2, span / 2] : [-span, 0, span];
    if (axles > 1) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, (zs.length - 1) * span + 0.5), metalMat);
      beam.position.set(0, -len, 0);
      pivot.add(beam);
    }
    for (const z of zs) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2 * dx + 0.2, 6).rotateZ(Math.PI / 2), metalMat);
      axle.position.set(0, -len, z);
      pivot.add(axle);
      for (const ox of [-dx, dx]) {
        const w = new THREE.Mesh(wheel(wr, 0.36 * (wr / 0.57)), tyreMat);
        w.position.set(ox, -len, z);
        pivot.add(w);
        const hub = new THREE.Mesh(wheel(wr * 0.53, 0.38 * (wr / 0.57)), metalMat);
        hub.position.set(ox, -len, z);
        pivot.add(hub);
      }
    }
    out.push({ pivot, axis: new THREE.Vector3(0, 0, 1), angle: (sg > 0 ? -1 : 1) * 88 * DEG });
  }
  // nose gear
  const nr = 0.37 * (wr / 0.57);
  const npY = -1.4 * F.R;
  const nlen = spec.cgHeight + npY - nr;
  const pivot = new THREE.Group();
  pivot.position.set(0, npY, F.noseZ);
  const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, nlen + 0.08, 8), metalMat);
  strut.position.set(0, -nlen / 2, 0);
  pivot.add(strut);
  for (const ox of [-0.24, 0.24]) {
    const w = new THREE.Mesh(wheel(nr, 0.24 * (wr / 0.57)), tyreMat);
    w.position.set(ox * (wr / 0.57), -nlen, 0);
    pivot.add(w);
  }
  out.push({ pivot, axis: new THREE.Vector3(1, 0, 0), angle: 95 * DEG });
  return out;
}

let GLOW = null;
function glowTex() {
  if (GLOW) return GLOW;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  GLOW = new THREE.CanvasTexture(c);
  return GLOW;
}

function buildLights(body, F) {
  const mk = (color, pos, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex(),
      color: new THREE.Color(color).multiplyScalar(DOT_K),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }));
    s.position.set(...pos);
    s.scale.set(size, size, 1);
    body.add(s);
    return s;
  };
  const tip = F.W[F.W.length - 1];
  const tipL = F.wing(-(tip.p[0] + 0.2), tip.p[1] + 0.05, tip.p[2] + 0.15),
    tipR = F.wing(tip.p[0] + 0.2, tip.p[1] + 0.05, tip.p[2] + 0.15);
  const red = mk(0xff2020, tipL, 1.6);
  const green = mk(0x20ff40, tipR, 1.6);
  const strobeL = mk(0xffffff, [tipL[0] - 0.05, tipL[1], tipL[2] + 0.5], 3.2);
  const strobeR = mk(0xffffff, [tipR[0] + 0.05, tipR[1], tipR[2] + 0.5], 3.2);
  const beaconT = mk(0xff1a1a, [0, 2.05 * F.R, -2 * F.C], 1.8);
  const beaconB = mk(0xff1a1a, [0, -2.05 * F.R, 3 * F.C], 1.8);
  const tail = mk(0xffffff, [0, 1.3 * F.R, F.zT + 0.1], 1.2);
  return {
    // ff undefined: nav steady, beacon and strobes; ff true/false: v1.12 taxi mode — red on, then green on, nothing else
    update(t, ff) {
      if (ff !== undefined) {
        strobeL.visible = strobeR.visible = beaconT.visible = beaconB.visible = tail.visible = false;
        red.visible = ff;
        green.visible = !ff;
        return;
      }
      const st = (t % 1.3) < 0.07 || ((t % 1.3) > 0.16 && (t % 1.3) < 0.23);
      strobeL.visible = strobeR.visible = st;
      const bc = (t % 1.0) < 0.12;
      beaconT.visible = beaconB.visible = bc;
      red.visible = green.visible = tail.visible = true;
    },
  };
}

// the aircraft's point of reference on the ground is the cockpit (the pilot's seat, ~2.5 m behind the
// nose tip), not the centre of gravity: a stand's gate point is where the cockpit stops. Metres ahead of the CG.
export const COCKPIT_BEHIND_NOSE = 2.5;
export function cockpitAhead(spec) { return (spec.noseToCg ?? 18) - COCKPIT_BEHIND_NOSE; }

// Size of the square shadow plane for a type (metres)
export function shadowSize(spec) { return Math.ceil(Math.max(spec.length, spec.span) + 6); }

// Top-view silhouette texture for the ground shadow (covers shadowSize(spec) metres)
export function shadowTexture(spec, N = 512) {
  const F = aircraftFrame(spec);
  // 512 px with a 1 px blur: a crisper outline, so the shadow shows the height on short final
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const x = c.getContext('2d');
  const S = N / shadowSize(spec); // metres -> px, centred
  const P = (xx, zz) => [N / 2 + xx * S, N / 2 + zz * S];
  x.fillStyle = 'rgba(0,0,0,1)';
  x.filter = 'blur(1px)';
  x.beginPath();
  x.ellipse(N / 2, N / 2 + ((F.zN + F.zT) / 2) * S, F.fusR * S, (F.L / 2) * S, 0, 0, Math.PI * 2);
  x.fill();
  const W = F.W;
  const le = W.map((s) => F.wing(s.p[0], s.p[1], s.p[2]));
  const te = W.map((s) => F.wing(s.p[0], s.p[1], s.p[2] + s.c)).reverse();
  const wingPts = [...le, ...te];
  const st = [
    [0.4, 0.55, 15.6],
    [7.15, 1.35, 19.6],
    [7.15, 1.35, 21.1],
    [0.4, 0.55, 19.7]
  ].map((p) => F.stab(...p));
  for (const sg of [1, -1]) {
    x.beginPath();
    wingPts.forEach((p, i) => {
      const q = P(sg * p[0], p[2]);
      i ? x.lineTo(...q) : x.moveTo(...q);
    });
    x.fill();
    x.beginPath();
    st.forEach((p, i) => {
      const q = P(sg * p[0], p[2]);
      i ? x.lineTo(...q) : x.moveTo(...q);
    });
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4; // seen at a grazing angle from the chase camera
  return t;
}
