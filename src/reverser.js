// Thrust reversers on the models: the back part of each fan cowl (the sleeve) is cut out of the model and slides aft; the gap
// shows the ring of vanes (cascade) that turns the fan's air forwards. In the air and while taxiing nothing of it is seen.
import * as THREE from 'three';
import { DEG, smoothstep } from './util.js';

// measured on each model, in metres in the game's frame: x, y of the engine's middle, r of the cowl, z0 where the sleeve
// begins and z1 the lip of the fan nozzle (− ahead of the centre of gravity). The 757's cowl runs on to the exhaust: there the
// sleeve is its middle part. left: the left engine, where the model has it further out than the right one. keel: a flat plate below the engine ends here, level with the cowl's edge (further aft it looked torn). The TriStar's third engine, inside the tail, shows nothing.
export const SLEEVES = {
  b738: { x: 5.02, left: 5.1, y: -1.37, r: 1.17, z0: -2.95, z1: -1.2, keel: -1.455 },
  b739: { x: 4.87, y: -1.62, r: 1.07, z0: -2.9, z1: -1.2 },
  b38m: { x: 4.86, y: -1.74, r: 1.25, z0: -3.2, z1: -1.58 },
  b788: { x: 9.98, y: -2.25, r: 1.9, z0: -4, z1: -1.55 },
  b772: { x: 9.67, y: -2.87, r: 2.13, z0: -5.2, z1: -3.1 },
  a359: { x: 10.35, y: -2.76, r: 2.02, z0: -5.7, z1: -3.3 },
  b753: { x: 6.53, y: -2.33, r: 1.25, z0: -2.37, z1: -0.7 },
  a20n: { x: 5.77, y: -2.2, r: 1.03, z0: -3.5, z1: -2.05 },
  l101: { x: 10.5, y: -2.94, r: 1.4, z0: -3.3, z1: -1.6 },
  a35k: { x: 10.43, y: -2.88, r: 1.97, z0: -5.3, z1: -3 },
  b77w: { x: 9.67, y: -2.83, r: 2.15, z0: -7.6, z1: -5.6 }
};
const PYLON = 20 * DEG; // each side of the top stays where it is
const TRAVEL = 0.4; // of the cowl's radius
const N = 72; // corners round the ring

// Which triangles belong to the sleeve. Joined triangles are one surface, and a surface goes or stays as a whole: judged one by one,
// the pipe inside was torn into teeth. The sleeve's own surfaces lie on average beyond 0.75 of the cowl's radius, what is inside it
// closer in, the wing and the pylon reach further out. 'mixed': cowl and core are one surface (A320). 'drop': a disc
// right at the cut, which would flicker through the ring (757)
function surfaces(P, { r, z0 }) {
  const n = P.length / 3, up = Array.from({ length: n }, (_, i) => i), seen = new Map(), all = new Map();
  const top = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  P.forEach((p, i) => {
    const k = p.map((v) => v.toFixed(3)).join(), t = Math.floor(i / 3);
    if (seen.has(k)) up[top(t)] = top(seen.get(k)); else seen.set(k, t);
  });
  for (let i = 0; i < n; i++) {
    const [a, b, c] = P.slice(3 * i, 3 * i + 3), R = [a, b, c].map((p) => Math.hypot(p[0], p[1]) / r);
    const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) + 1e-9;
    const s = all.get(top(i)) || { area: 0, sum: 0, lo: 9, hi: 0, end: z0 };
    s.area += area;
    s.sum += area * (R[0] + R[1] + R[2]) / 3;
    s.lo = Math.min(s.lo, ...R);
    s.hi = Math.max(s.hi, ...R);
    s.end = Math.max(s.end, a[2], b[2], c[2]);
    all.set(top(i), s);
  }
  return up.map((_, i) => {
    const s = all.get(top(i));
    if (s.end < z0 + 0.13 && s.sum / s.area < 0.75) return 'drop';
    return s.sum / s.area < 0.75 || s.hi > 1.11 ? 'stay' : s.lo < 0.6 ? 'mixed' : 'go';
  });
}

// The plate below the engine is hollow: where it is cut, a flat face closes it. v: any vertex of it
const KEEL = [[-0.25, -0.985], [-0.16, -0.965], [0.16, -0.965], [0.25, -0.985], [0.25, -1.025], [0.14, -1.05], [-0.14, -1.05], [-0.25, -1.025]];
function capKeel(v, z, at, toGame) {
  const p = at(v), s = Math.abs(toGame([1, 0, 0])[0] - toGame([0, 0, 0])[0]);
  const V = KEEL.map(([x, y]) => [v[0] - (x - p[0]) / s, v[1] + (y - p[1]) / s, v[2] - (z - p[2]) / s, 0, 0, -1, v[6], v[7]]);
  return V.slice(2).flatMap((q, i) => [V[0], V[i + 1], q]);
}

// Takes the sleeves out of the model's fixed parts (statics: material → vertices). region: keeps what lies inside planes
export function cutSleeves(S, statics, toGame, region) {
  const out = [];
  for (const side of [-1, 1]) {
    const pieces = new Map(), edge = new Array(N).fill(0), cx = side < 0 ? -(S.left || S.x) : S.x;
    const at = (p) => {
      const g = toGame(p);
      return [g[0] - cx, g[1] - S.y, g[2]];
    };
    for (const [key, V] of statics) {
      const rest = [], near = [];
      for (let i = 0; i < V.length; i += 3) {
        const t = [V[i], V[i + 1], V[i + 2]], P = t.map(at);
        const hit = P.every((p) => Math.hypot(p[0], p[1]) < 1.3 * S.r) && P.some((p) => p[2] > S.z0) && P.some((p) => p[2] < S.z1);
        (hit ? near : rest).push(...t);
      }
      if (!near.length) continue;
      const got = [];
      let left = near, keel = null;
      if (S.keel) left = region(near, [(p) => S.keel - at(p)[2]]).flat(); // cut there, sorted out below
      for (const h of [-1, 1]) {
        const [inside, others] = region(left, [
          (p) => at(p)[2] - S.z0,
          (p) => S.z1 - at(p)[2],
          (p) => h * at(p)[0],
          (p) => {
            const [x, y] = at(p);
            return h * x * Math.cos(PYLON) - y * Math.sin(PYLON);
          }
        ]);
        left = others;
        const part = surfaces(inside.map(at), S);
        for (let i = 0; i < inside.length; i += 3) {
          const t = [inside[i], inside[i + 1], inside[i + 2]], P = t.map(at);
          const rho = Math.hypot(P[0][0] + P[1][0] + P[2][0], P[0][1] + P[1][1] + P[2][1]) / 3;
          if (part[i / 3] === 'drop') continue;
          if (part[i / 3] === 'stay' || (part[i / 3] === 'mixed' && rho < 0.62 * S.r)) { // the core and the inner duct
            left.push(...t);
            continue;
          }
          if (S.keel && P[0][2] + P[1][2] + P[2][2] > 3 * S.keel && P[0][1] + P[1][1] + P[2][1] < -1.5 * S.r) {
            keel = t[0];
            continue;
          }
          got.push(...t);
          for (let j = 0; j < 3; j++) { // along each edge on the cut, not only at its ends: a cowl may have few corners
            const p = P[j], q = P[(j + 1) % 3];
            if (Math.abs(p[2] - S.z0) > 0.004 || Math.abs(q[2] - S.z0) > 0.004) continue;
            for (let m = 0; m <= 24; m++) {
              const x = p[0] + (q[0] - p[0]) * m / 24, y = p[1] + (q[1] - p[1]) * m / 24;
              const k = Math.floor((Math.atan2(x, y) / (2 * Math.PI) + 1) * N) % N;
              edge[k] = Math.max(edge[k], Math.hypot(x, y));
            }
          }
        }
      }
      if (keel) got.push(...capKeel(keel, S.keel + 0.001, at, toGame));
      if (got.length) pieces.set(key, got);
      for (const v of left) rest.push(v);
      V.length = 0;
      for (const v of rest) V.push(v);
    }
    if (!pieces.size) continue;
    // the outline where it was cut, gaps (between two corners, at the pylon) filled from their neighbours
    const known = edge.map((r, k) => [k, r]).filter(([, r]) => r > 0.8 * S.r);
    if (known.length < 6) continue;
    const rim = edge.map((_, k) => {
      let a = null, b = null;
      for (const [q, r] of known) {
        const up = (q - k + N) % N, down = (k - q + N) % N;
        if (!b || up < b[0]) b = [up, r];
        if (!a || down < a[0]) a = [down, r];
      }
      return a[0] + b[0] ? (a[1] * b[0] + b[1] * a[0]) / (a[0] + b[0]) : a[1];
    });
    const v = pieces.values().next().value[0];
    out.push({
      kind: 'sleeve',
      pieces,
      axisA: v.slice(0, 3),
      axisB: [v[0], v[1], v[2] + 1],
      test: [v[0], v[1] + 1, v[2]],
      ring: { x: cx, y: S.y, z: S.z0, travel: TRAVEL * S.r, rim }
    });
  }
  return out;
}

let vanes = null;
function vaneTexture() {
  if (vanes) return vanes;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#0c0e11';
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 4; i++) { // the vanes, lit along their front edge
    g.fillStyle = '#3f454c';
    g.fillRect(0, i * 16, 64, 5);
    g.fillStyle = '#7b838c';
    g.fillRect(0, i * 16, 64, 2);
  }
  g.fillStyle = '#565d65';
  g.fillRect(0, 0, 5, 64);
  vanes = new THREE.CanvasTexture(c);
  vanes.colorSpace = THREE.SRGBColorSpace;
  vanes.wrapS = vanes.wrapT = THREE.RepeatWrapping;
  return vanes;
}

// a band round the engine: from [scale of the outline, z] to [scale, z]
function band({ x, y, rim }, [k0, z0], [k1, z1], turns) {
  const pos = [], uv = [], index = [];
  for (let i = 0; i <= N; i++) {
    const a = 2 * Math.PI * (i + 0.5) / N, r = rim[i % N], s = Math.sin(a), c = Math.cos(a);
    pos.push(x + s * r * k0, y + c * r * k0, z0, x + s * r * k1, y + c * r * k1, z1);
    uv.push(i / N * turns, 0, i / N * turns, 1);
    if (i < N) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// the fixed ring of vanes with the dark cut behind it, and the sleeve's own front edge, which rides on its pivot
export function addCascade(ring, pivot, body, materials) {
  materials.__vanes ||= new THREE.MeshPhongMaterial({ map: vaneTexture(), shininess: 30, specular: 0x333333, side: THREE.DoubleSide });
  materials.__cut ||= new THREE.MeshPhongMaterial({ color: 0x23272c, shininess: 10, side: THREE.DoubleSide });
  // the ring itself is round, whatever small steps the cut has
  const even = { ...ring, rim: ring.rim.map((_, k) => [-4, -3, -2, -1, 0, 1, 2, 3, 4].reduce((s, d) => s + ring.rim[(k + d + N) % N] / 9, 0)) };
  const { z, travel } = ring, end = z + travel + 0.12;
  const put = (geo, mat, host, back) => {
    const m = new THREE.Mesh(geo, mat);
    if (back) m.position.copy(back).negate();
    m.userData.trim = true; // not on parked aircraft
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    host.add(m);
    return m;
  };
  const shown = [
    put(band(even, [0.93, z - 0.02], [0.91, end], 30), materials.__vanes, body),
    put(band(ring, [0.93, z], [0.995, z], 1), materials.__cut, body)
  ];
  const lip = put(band(ring, [0.9, z], [0.995, z], 1), materials.__cut, pivot, pivot.position);
  shown.push(lip);
  for (const m of shown) m.visible = false;
  return shown;
}

export function moveSleeve(h, reverse) {
  h.pivot.position.copy(h.base);
  h.pivot.position.z += h.ring.travel * smoothstep(0, 1, reverse);
  h.pivot.updateMatrix();
  for (const m of h.shown) m.visible = reverse > 0.005;
}
