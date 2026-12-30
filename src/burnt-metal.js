// The back of the engines, on the models that came with it plain white, grey or in the cowl's colour. After photographs: warm grey metal
// with rows of rivets on the pipe, a tan, heat-stained cone, black only deep in the ducts, rust-brown stains on the mount above
// the pipe and bare dark grey teeth (chevrons) on the 737 MAX. The parts keep their shape; only what they are painted with changes.
import * as THREE from 'three';
import { SLEEVES } from './reverser.js';

export const BURNT = '_burnt'; // the material's key

// Light thrown back up by the pavement: without it the metal is nearly black in the wing's shadow. Only the light from the
// surroundings is raised (and made less green), so it follows the time of day and the sunny side hardly changes.
// Inside the 737s' engines hardly any light arrives: there it fades with the depth behind an opening. lip: the cowl's edge and
// the width of the duct there; mouth: the end of the pipe, its radius, and how far its middle
// is from the cowl's (metres, the game's frame).
const BOUNCE = 2.7;
const DEEP = 0.3; // the walls of the ducts
const OPENINGS = {
  b738: { lip: [-1.25, 0.4], mouth: [-0.45, 0.33, -0.135] },
  b38m: { lip: [-1.6, 0.4], mouth: [-1.05, 0.36, -0.14] }
};
export function bounceLight(mat, id) {
  const O = OPENINGS[id], S = SLEEVES[id], n = (v) => v.toFixed(3);
  mat.onBeforeCompile = (sh) => {
    if (O) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPart;');
    }
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 around = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.001));
        float grey = dot(around, vec3(0.2126, 0.7152, 0.0722));
        reflectedLight.indirectDiffuse = diffuseColor.rgb * mix(around, vec3(1.03, 1.0, 0.95) * grey, 0.7) * ${BOUNCE.toFixed(2)};
        ${O ? `float strip = floor((1.0 - vMapUv.y) * 5.0), shade = 1.0;
        if (strip > 1.5 && strip < 2.5) shade = ${n(DEEP)};
        else if (strip < 1.5) {
          float off = length(vec2(vPart.x - (vPart.x < 0.0 ? ${n(-(S.left || S.x))} : ${n(S.x)}), vPart.y - (${n(S.y + O.mouth[2])})));
          bool within = off < ${n(O.mouth[1])};
          float depth = max(0.0, within ? (${n(O.mouth[0])} - vPart.z) / ${n(O.mouth[1])} : (${n(O.lip[0])} - vPart.z) / ${n(O.lip[1])});
          shade = max(0.06, 1.0 / (1.0 + 3.0 * depth * depth));
        }
        reflectedLight.indirectDiffuse *= shade;
        reflectedLight.directDiffuse *= shade;
        reflectedLight.directSpecular *= shade;` : ''}
      }`);
  };
  mat.customProgramCacheKey = () => `burnt-metal-${O ? id : ''}`;
}
const IDS = new Set(['b738', 'b38m', 'b753', 'l101']);
// the TriStar's third engine, in the tail: measured as in reverser.js
const TAIL = { l101: { x: 0.01, y: 1.47, r: 1.06, z0: 21.3, z1: 21.3 } };
// the cone in the middle comes closer to the axis than `tip` and stays within `base` (of the cowl's radius)
const PLUG = { b738: { tip: 0.3, base: 0.32 }, b38m: { tip: 0.22, base: 0.6 } };
const TEETH = { b38m: -1.95 }; // the teeth begin here
const W = 1024, ROW = 256; // five strips: outside of the pipe, cone, inside, mount, teeth
const PIPE = 0, CONE = 1, INSIDE = 2, MOUNT = 3, TOOTH = 4;

let picture = null;
function burntTexture() {
  if (picture) return picture;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = 5 * ROW;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // soft noise, the same at both ends of the strip
  const field = (nx, ny) => {
    const v = Array.from({ length: nx * (ny + 1) }, rnd), s = (q) => q * q * (3 - 2 * q);
    return (x, y) => {
      const a = x * nx, b = y * ny, i = Math.floor(a), j = Math.min(ny - 1, Math.floor(b)), p = s(a - i), q = s(b - j);
      const at = (k, l) => v[(k % nx) + l * nx];
      return (at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q - 0.5;
    };
  };
  // from the fan to the end of the pipe; the mount: from its top to its lower edge
  const ramps = [
    [[128, 122, 115], [141, 135, 127], [139, 132, 123], [132, 123, 113], [116, 105, 94]],
    [[154, 112, 76], [168, 136, 104], [166, 146, 122], [152, 138, 121], [104, 96, 88]],
    [[17, 16, 15], [21, 19, 18], [30, 27, 24], [54, 46, 39], [112, 95, 78]],
    [[150, 149, 146], [148, 146, 142], [142, 136, 128], [140, 116, 90], [112, 84, 62]],
    [[112, 110, 107], [104, 102, 99], [96, 94, 91], [88, 86, 84], [80, 78, 76]]
  ];
  const STEP = 4;
  ramps.forEach((ramp, row) => {
    const y0 = row * ROW, dark = row === INSIDE, big = field(7, 3), small = field(26, 9), soot = field(90, 2);
    const [much, lines] = row === CONE ? [0.09, 0.015] : row === MOUNT ? [0.16, 0] : [0.16, 0.07];
    for (let y = 0; y < ROW; y += STEP)
      for (let x = 0; x < W; x += STEP) {
        const u = x / W, v = y / ROW, n = big(u, v), m = small(u, v), f = soot(u, v);
        // stains shift the colours along the flow a little; soot darkens in faint lines
        const t = Math.min(0.999, Math.max(0, v + n * (row === MOUNT ? 0.5 : row === CONE ? 0.12 : 0.3))) * (ramp.length - 1), i = Math.floor(t);
        const k = 1 + much * (n + 0.56 * m) + lines * f, warm = 5 * (n + m);
        const c = mix(ramp[i], ramp[i + 1], t - i);
        g.fillStyle = `rgb(${Math.round(k * c[0] + warm)},${Math.round(k * c[1])},${Math.round(k * c[2] - warm)})`;
        g.fillRect(x, y0 + y, STEP, STEP);
      }
    if (dark) return;
    const joints = [[0.12, 0.42, 0.72, 0.93], [0.3, 0.86], [], [0.2, 0.5, 0.8], []][row];
    const rivet = (x, y) => {
      g.fillStyle = 'rgba(48,42,38,0.6)';
      g.fillRect(x, y, 2, 2);
      g.fillStyle = 'rgba(226,216,204,0.35)';
      g.fillRect(x, y - 1, 2, 1);
    };
    for (const t of joints) {
      const y = Math.round(y0 + t * ROW);
      g.fillStyle = 'rgba(44,38,34,0.55)';
      g.fillRect(0, y, W, 1);
      g.fillStyle = 'rgba(226,216,204,0.25)';
      g.fillRect(0, y + 1, W, 1);
      for (let x = 3; x < W; x += 10) {
        rivet(x, y - 5);
        if (row === PIPE) rivet(x, y + 6);
      }
    }
    for (let x = 90; x < W; x += 256) { // seams along the pipe
      g.fillStyle = 'rgba(44,38,34,0.4)';
      g.fillRect(x, y0, 1, ROW);
      if (row === PIPE || row === MOUNT) for (let y = 6; y < ROW - 4; y += 9) rivet(x + 5, y0 + y);
    }
  });
  picture = new THREE.CanvasTexture(c);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.wrapS = THREE.RepeatWrapping;
  picture.anisotropy = 4;
  return picture;
}

// The mount under the wing passes over the pipes: a joined surface that reaches beyond the cowl is not part of the engine
function mounts(V, at, S, limit) {
  const n = V.length / 3, up = Array.from({ length: n }, (_, i) => i), seen = new Map(), far = new Set();
  const top = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const reach = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const P = [at(V[3 * i]), at(V[3 * i + 1]), at(V[3 * i + 2])];
    if (P.every((p) => p[2] < S.z0 - 0.4) || P.every((p) => Math.hypot(p[0], p[1]) > 2 * S.r)) continue;
    for (const p of P) {
      reach[i] = Math.max(reach[i], Math.hypot(p[0], p[1]));
      const k = p.map((v) => v.toFixed(3)).join();
      if (seen.has(k)) up[top(i)] = top(seen.get(k)); else seen.set(k, i);
    }
  }
  for (let i = 0; i < n; i++) if (reach[i] > limit * S.r) far.add(top(i));
  return up.map((_, i) => far.has(top(i)));
}

// S: the sleeve's measures (reverser.js); statics: material -> vertices; sleeves: the cut-out sleeves with their pieces
export function burnEngines(id, wingS, statics, sleeves, toGame, mats, region) {
  if (!IDS.has(id) || !wingS) return;
  const o = toGame([0, 0, 0]), s = Math.abs(toGame([1, 0, 0])[0] - o[0]);
  const back = (g) => [(o[0] - g[0]) / s, (g[1] - o[1]) / s, (o[2] - g[2]) / s]; // game frame -> model
  const burnt = [];
  mats[BURNT] = { map: burntTexture(), color: 0xffffff, shininess: 26, metal: 0.4 };
  for (const side of TAIL[id] ? [-1, 1, 0] : [-1, 1]) {
    const S = side ? wingS : TAIL[id], cx = side < 0 ? -(S.left || S.x) : S.x, at = (p) => {
      const g = toGame(p);
      return [g[0] - cx, g[1] - S.y, g[2]];
    };
    const rad = (p) => Math.hypot(p[0], p[1]);
    const facing = (t, P) => { // + away from the engine's axis, - towards it
      let f = 0;
      for (let k = 0; k < 3; k++) f += (-t[k][3] * P[k][0] + t[k][4] * P[k][1]) / Math.max(0.01, rad(P[k])) / 3;
      return id === 'b738' && side < 0 ? -f : f; // its left engine is a mirrored copy with all normals pointing the wrong way
    };
    const near = (P) => P.every((p) => rad(p) < 1.03 * S.r && p[2] > S.z0 - 0.4 && p[2] < S.z1 + 4 * S.r);
    let end = S.z1;
    for (const [key, V] of statics)
      if (!/wing/i.test(key))
        for (let i = 0; i < V.length; i += 3) {
          const P = [at(V[i]), at(V[i + 1]), at(V[i + 2])];
          if (near(P)) for (const p of P) end = Math.max(end, p[2]);
        }
    // a triangle in the used metal; zone: which strip. shrink: pulled towards the axis, as the inner face of a thin sheet
    const paint = (t, P, zone, out, shrink = 0) => {
      const U = P.map((p) => Math.atan2(p[0], p[1]) / (2 * Math.PI));
      const far = P.map((p) => rad(p) > 0.02), most = Math.max(...U.filter((_, k) => far[k]));
      const X = U.map((u, k) => (far[k] && u - most < -0.5 ? u + 1 : u)); // across the seam
      const middle = X.reduce((s, u, k) => s + (far[k] ? u : 0), 0) / Math.max(1, far.filter(Boolean).length);
      const Q = t.map((v, k) => {
        let u = 2 * (far[k] ? X[k] : middle), d = (P[k][2] - S.z0) / (end - S.z0);
        if (zone === MOUNT) {
          u = P[k][2] / 2;
          d = (1.1 - P[k][1] / S.r) / 0.9;
        }
        d = Math.min(0.96, Math.max(0.04, d));
        const n = shrink ? [-v[3], -v[4], -v[5]] : [v[3], v[4], v[5]];
        const p = shrink ? back([cx + P[k][0] * (1 - shrink), S.y + P[k][1] * (1 - shrink), P[k][2]]) : v;
        return [p[0], p[1], p[2], ...n, u, 1 - (d + zone) / 5];
      });
      if (shrink) out.push(Q[0], Q[2], Q[1]); else out.push(...Q);
    };
    const sheet = (t, P, out) => { // both faces of a pipe
      const f = facing(t, P);
      const plug = PLUG[id], cone = !!plug && P.some((p) => rad(p) < plug.tip * S.r) && P.every((p) => rad(p) < plug.base * S.r);
      const end0 = Math.abs(f) <= 0.25 && P.every((p) => p[2] < end - 0.3 && rad(p) < 0.8 * S.r); // a wall across the pipe
      paint(t, P, cone ? CONE : f < -0.25 || end0 ? INSIDE : PIPE, out);
      if (f > 0.25 && !cone) paint(t, P, INSIDE, out, 0.025);
    };

    const cowl = new Set();
    for (const e of sleeves) {
      if (Math.sign(e.ring.x) !== side) continue;
      const lining = [];
      let has = 0, n = 0;
      for (const V of e.pieces.values())
        for (let i = 0; i < V.length; i += 3) {
          const t = [V[i], V[i + 1], V[i + 2]], P = t.map(at), f = facing(t, P);
          const u = P[1].map((v, k) => v - P[0][k]), w = P[2].map((v, k) => v - P[0][k]);
          const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
          n += area;
          if (f < -0.3) has += area;
        }
      for (const [key, V] of e.pieces) {
        cowl.add(key);
        const rest = [];
        if (TEETH[id]) { // cut where the teeth begin, so they can be bare metal
          const [a, b] = region(V, [(p) => TEETH[id] - at(p)[2]]);
          V.length = 0;
          for (const v of a) V.push(v);
          for (const v of b) V.push(v);
        }
        for (let i = 0; i < V.length; i += 3) {
          const t = [V[i], V[i + 1], V[i + 2]], P = t.map(at), f = facing(t, P);
          if (TEETH[id] && P[0][2] + P[1][2] + P[2][2] > 3 * TEETH[id] && f >= -0.3) paint(t, P, TOOTH, lining);
          else if (f < -0.3) paint(t, P, INSIDE, lining);
          else {
            rest.push(...t);
          }
          if (f > 0.3 && (OPENINGS[id] || has < 0.2 * n)) paint(t, P, INSIDE, lining, 0.015); // its back
        }
        V.length = 0;
        for (const v of rest) V.push(v);
        if (!V.length) e.pieces.delete(key);
      }
      if (lining.length) e.pieces.set(BURNT, lining);
    }

    for (const [key, V] of statics) {
      if (/wing/i.test(key)) continue;
      const rest = [], mount = side ? mounts(V, at, S, id === 'b38m' ? 1.06 : 1.25) : []; // the MAX's mount ends just above the cowl
      for (let i = 0; i < V.length; i += 3) {
        const t = [V[i], V[i + 1], V[i + 2]], P = t.map(at), r = (rad(P[0]) + rad(P[1]) + rad(P[2])) / 3 / S.r;
        const pylon = P.every((p) => Math.abs(p[0]) < 0.3 * S.r && p[1] > 0.45 * S.r);
        if (id === 'b38m' && mount[i / 3] && P.every((p) => p[2] > S.z1 - 0.1 && rad(p) < 1.9 * S.r)) paint(t, P, MOUNT, burnt);
        else if (!near(P)) rest.push(...t);
        else if (id === 'b738' && P.every((p) => rad(p) < 0.7 && p[2] > S.z0 - 0.05 && p[2] < -0.9) && facing(t, P) < 0) paint(t, P, INSIDE, burnt); // the pipe's upper wall
        else if (P[0][2] < S.z1 && r > (id === 'b738' ? 0.66 : 0.72) && cowl.has(key)) { // the strip of the cowl under the pylon
          const f = facing(t, P);
          if (f < -0.3) paint(t, P, INSIDE, burnt);
          else if (TEETH[id] && P[0][2] + P[1][2] + P[2][2] > 3 * TEETH[id]) paint(t, P, TOOTH, burnt);
          else {
            rest.push(...t);
            if (f > 0.3 && P.every((p) => p[2] > S.z0 - 0.05)) paint(t, P, INSIDE, burnt, 0.015);
          }
        } else if (pylon || mount[i / 3] || (r > 0.8 && P[0][2] < S.z1) || (!side && r > 0.94 && facing(t, P) > -0.3)) rest.push(...t);
        else sheet(t, P, burnt);
      }
      V.length = 0;
      for (const v of rest) V.push(v);
    }

    // the last row of turbine blades closes the pipe, the fan's guide vanes the duct round it: both were open to the front
    const n = 72, rim = sleeves.find((e) => Math.sign(e.ring.x) === side)?.ring.rim;
    const edge = (k) => (rim && k > 5 && k < n - 5 ? 0.975 * Math.min(rim[k % n], rim[(k + n - 1) % n]) / S.r : side ? 0.72 : 0.85); // flat at the top
    for (const [r0, r1, z] of [[0, 0.6, S.z0 + 0.25], [0.55, 0, S.z0 + 0.03]])
      for (let i = 0; i < n; i++) {
        const [a, b, c, d] = [[i, r0], [i, r1 || edge(i)], [i + 1, r1 || edge(i + 1)], [i + 1, r0]].map(([k, q]) => [Math.sin(2 * Math.PI * k / n) * q * S.r, Math.cos(2 * Math.PI * k / n) * q * S.r, z]);
        for (const p of r0 ? [[a, b, c], [a, c, d]] : [[a, b, c]])
          paint(p.map((q) => [...back([cx + q[0], S.y + q[1], q[2]]), 0, 0, -1]), p, INSIDE, burnt);
      }
  }
  if (burnt.length) statics.set(BURNT, burnt);
}
