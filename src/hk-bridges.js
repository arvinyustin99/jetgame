import * as THREE from 'three';
import { houseK } from './windows.js';
import { patch as patchCloudShadow } from './cloudshadow.js';

// The four long bridges between Lantau and Kowloon, on the way from today's airport into town. The roads on them are streets
// of the city (src/kowloon.js, heights from tools/kowloon.mjs DECK); here stand the towers, the girders and the cables.
// Towers: places from OpenStreetMap, but Ting Kau's, which are set out along its road (which end the shorter span is at is
// ESTIMATED). Heights and spans: Highways Department and Lantau Link pages. Widths and shapes ESTIMATED from photographs.
//   legs: [lat, lon] of each tower, one or two legs; h: tops, m; deck: road, m over the sea; w: girder; side: cables beyond the end towers, m
const BRIDGES = [
  { name: 'Tsing Ma', kind: 'hung', deck: 70, w: 38, depth: 7.5, side: [355, 300], bare: [0, 1], h: [206, 206], leg: [7, 9], col: 0xc9c8c2,
    towers: [[[22.34951, 114.06761], [22.34918, 114.06771]], [[22.35308, 114.08044], [22.35271, 114.08055]]] },
  { name: 'Kap Shui Mun', kind: 'stay', deck: 58, w: 34, depth: 7.5, side: [160, 160], h: [150, 150], leg: [5, 7], n: 11, col: 0xc9c8c2,
    towers: [[[22.34327, 114.05382], [22.34302, 114.05404]], [[22.34539, 114.0571], [22.34513, 114.0573]]] },
  { name: 'Ting Kau', kind: 'stay', deck: 62, w: 42, depth: 2.2, side: [127, 127], h: [168, 195, 162], leg: [9, 7], n: 16, col: 0xd2d1ca, line: [[22.36805, 114.0776], [22.3591, 114.0824]], at: [127, 575, 1050] },
  { name: 'Stonecutters', kind: 'stay', deck: 78, w: 53, depth: 3.9, side: [289, 289], h: [298, 298], leg: [16, 20], n: 26, now: true, col: 0xbfc0bd, steel: 175, // opened in 2009
    towers: [[[22.32868, 114.11474]], [[22.32283, 114.12236]]] }
];

function material() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHouseK = houseK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvY = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY; uniform float uHouseK;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.84, 0.62) * (uHouseK * 0.16 * exp(-max(0.0, vY - 60.0) / 90.0) * smoothstep(30.0, 66.0, vY));'); // lit from the deck
  };
  m.customProgramCacheKey = () => 'hk-bridges';
  patchCloudShadow(m);
  return m;
}

// → [{ m, x, z, r, far, now }] for the city's list of parts; xz: lat, lon → metres; ground: x, z → height
export function buildBridges(group, xz, ground) {
  const mat = material(), wire = new THREE.LineBasicMaterial({ color: 0xb9bcbd, transparent: true, opacity: 0.6 }), out = [], red = { true: [], false: [] };
  for (const B of BRIDGES) {
    let T = B.towers && B.towers.map((l) => l.map((p) => xz(...p)));
    if (!T) {
      const [a, b] = B.line.map((p) => xz(...p)), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      T = B.at.map((d) => [[a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l]]);
    }
    const mid = T.map((l) => [l.reduce((s, p) => s + p[0], 0) / l.length, l.reduce((s, p) => s + p[1], 0) / l.length]);
    const A = mid[0], Z = mid[mid.length - 1], L = Math.hypot(Z[0] - A[0], Z[1] - A[1]), u = [(Z[0] - A[0]) / L, (Z[1] - A[1]) / L], v = [-u[1], u[0]];
    const O = [(A[0] + Z[0]) / 2, (A[1] + Z[1]) / 2], P = [], N = [], C = [], wires = [], base = new THREE.Color(B.col);
    const s = mid.map((p) => (p[0] - A[0]) * u[0] + (p[1] - A[1]) * u[1]), hw = B.w / 2, D = B.deck;
    const pt = (a, c, y) => [A[0] + u[0] * a + v[0] * c - O[0], y, A[1] + u[1] * a + v[1] * c - O[1]]; // along, across, up
    const face = (a, b, c, d, k) => {
      const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
      for (const q of [a, b, c, a, c, d]) { P.push(...q); N.push(n.x, n.y, n.z); C.push(base.r * k, base.g * k, base.b * k); }
    };
    // a bar between two sections, each [along, across, up, half along, half across, half up]
    const bar = (p, q, k = 1) => {
      const flat = Math.abs(p[2] - q[2]) < Math.hypot(p[0] - q[0], p[1] - q[1]);
      const ring = (e) => (flat ? (Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? [[0, -1, -1], [0, 1, -1], [0, 1, 1], [0, -1, 1]] : [[1, 0, -1], [-1, 0, -1], [-1, 0, 1], [1, 0, 1]]) : [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]])
        .map((o) => pt(e[0] + o[0] * e[3], e[1] + o[1] * e[4], e[2] + o[2] * e[5]));
      let a = ring(p), b = ring(q);
      const w = new THREE.Vector3(...a[1]).sub(new THREE.Vector3(...a[0])).cross(new THREE.Vector3(...a[3]).sub(new THREE.Vector3(...a[0]))), t = new THREE.Vector3(...b[0]).sub(new THREE.Vector3(...a[0]));
      if (w.dot(t) < 0) { a.reverse(); b.reverse(); }
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; face(a[i], a[j], b[j], b[i], k); }
      face(b[0], b[1], b[2], b[3], k); face(a[3], a[2], a[1], a[0], k);
    };
    const cable = (p, q) => bar([...p, 0.6, 0.6, 0.6], [...q, 0.6, 0.6, 0.6], 0.8);
    // the girder, from end to end; a cable without hangers beyond a tower has none under it
    const from = B.bare && B.bare[0] ? 0 : -B.side[0], to = s[s.length - 1] + (B.bare && B.bare[1] ? 0 : B.side[1]), slot = B.name === 'Stonecutters' || B.name === 'Ting Kau' ? 0.2 : 0;
    for (const [c, w] of slot ? [[-hw * (0.5 + slot / 2), hw * (0.5 - slot / 2)], [hw * (0.5 + slot / 2), hw * (0.5 - slot / 2)]] : [[0, hw]]) bar([from, c, D - 1.6 - B.depth / 2, 0, w, B.depth / 2], [to, c, D - 1.6 - B.depth / 2, 0, w, B.depth / 2], 0.82);
    if (slot) for (let a = from + 20; a < to; a += 36) if (!s.some((q) => Math.abs(q - a) < 14)) bar([a, -hw * 0.3, D - 1.6 - B.depth / 2, 1.2, 0, B.depth / 2 - 0.3], [a, hw * 0.3, D - 1.6 - B.depth / 2, 1.2, 0, B.depth / 2 - 0.3], 0.75);
    T.forEach((legs, i) => {
      const H = B.h[i], foot = Math.min(...legs.map((p) => ground(p[0], p[1]))) - 6, [la, lc] = B.leg.map((q) => q / 2);
      if (legs.length === 2) {
        const c = Math.hypot(legs[0][0] - legs[1][0], legs[0][1] - legs[1][1]) / 2;
        for (const k of [-1, 1]) bar([s[i], k * (c + 1.5), foot, lc * 1.25, la * 1.1, 0], [s[i], k * c, H, lc, la * 0.9, 0]);
        for (const y of B.kind === 'hung' ? [D - 14, D + 34, D + 84, H - 7] : [D - 13, H - 34, H - 6]) bar([s[i], -c, y, lc * 0.8, 0, 3.6], [s[i], c, y, lc * 0.8, 0, 3.6], 0.92);
      } else if (B.steel) { // a round cone, its top clad in steel
        bar([s[i], 0, foot, la * 1.25, lc * 1.2, 0], [s[i], 0, B.steel, la * 0.62, lc * 0.5, 0]);
        bar([s[i], 0, B.steel, la * 0.62, lc * 0.5, 0], [s[i], 0, H, la * 0.4, lc * 0.33, 0], 1.18);
      } else {
        bar([s[i], 0, foot, la * 1.2, lc * 1.2, 0], [s[i], 0, H, la * 0.6, lc * 0.6, 0]);
        bar([s[i], -hw, D - 6, 2, 0, 2], [s[i], hw, D - 6, 2, 0, 2], 0.9);
      }
      const q = pt(s[i], 0, H + 2);
      for (const c of legs.length === 2 ? [-18, 18] : [0]) { const e = pt(s[i], c, H + 2); red[!!B.now].push(e[0] + O[0], q[1], e[2] + O[1]); }
    });
    for (const k of [-1, 1]) {
      if (B.kind === 'hung') {
        const c = k * 18, top = B.h[0] - 1, low = D + 9, n = 40, y = (t) => low + (top - low) * (2 * t - 1) ** 2;
        for (let i = 0; i < n; i++) cable([(L * i) / n, c, y(i / n)], [(L * (i + 1)) / n, c, y((i + 1) / n)]);
        for (let a = 18; a < L - 9; a += 18) wires.push(...pt(a, c, y(a / L)), ...pt(a, c, D));
        [[0, -1, B.side[0], B.bare[0]], [L, 1, B.side[1], B.bare[1]]].forEach(([a0, d, len, bare]) => {
          const e = pt(a0 + d * len, c, 0), foot = bare ? Math.max(8, ground(e[0] + O[0], e[2] + O[1])) : Math.max(D - 6, ground(e[0] + O[0], e[2] + O[1])), sag = bare ? 0 : 14, f = (t) => top + (foot - top) * t - sag * 4 * t * (1 - t);
          for (let i = 0; i < 10; i++) cable([a0 + (d * len * i) / 10, c, f(i / 10)], [a0 + (d * len * (i + 1)) / 10, c, f((i + 1) / 10)]);
          if (!bare) for (let a = 18; a < len - 30; a += 18) wires.push(...pt(a0 + d * a, c, f(a / len)), ...pt(a0 + d * a, c, D));
        });
      } else {
        const two = T[0].length === 2, edge = k * (hw - 1.5);
        s.forEach((a, i) => {
          const H = B.h[i], fan = Math.min(0.45 * (H - D), B.steel ? 112 : 60);
          for (const d of [-1, 1]) {
            const end = (d < 0 ? (i ? (s[i] - s[i - 1]) / 2 : B.side[0]) : i < s.length - 1 ? (s[i + 1] - s[i]) / 2 : B.side[1]) - 5;
            for (let j = 1; j <= B.n; j++) wires.push(...pt(a, two ? k * 17 : k * 1.5, H - 5 - fan * (1 - j / B.n)), ...pt(a + d * end * (j / B.n), edge, D));
          }
        });
      }
    }
    const add = (o, far) => { o.position.set(O[0], 0, O[1]); group.add(o); out.push({ m: o, x: O[0], z: O[1], r: L / 2 + 300, far, now: B.now }); };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    add(new THREE.Mesh(g, mat), 24000);
    const w = new THREE.BufferGeometry();
    w.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    add(new THREE.LineSegments(w, wire), 8000);
  }
  // red lamps on the towers, after dark
  const lamp = new THREE.PointsMaterial({ color: 0xff2a18, size: 2.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const now of [true, false]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(red[now], 3));
    const p = new THREE.Points(g, lamp);
    group.add(p);
    out.push({ m: p, x: 3000, z: -3000, r: 6000, far: 20000, now, night: true });
  }
  const day = wire.color.clone();
  return { parts: out, night: (n) => { lamp.opacity = Math.min(1, n) * 0.8; wire.color.copy(day).multiplyScalar(1 - 0.86 * Math.min(1, n)); } }; // (lines take no light: dimmed by hand)
}
