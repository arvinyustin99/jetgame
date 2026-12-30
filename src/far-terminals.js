import * as THREE from 'three';
import { project } from './geo.js';
import { box, frame, put, tris, quad, walls, lid } from './nusantara-buildings.js';
import { grow, under, along, cyl } from './landmark-buildings.js';
import { isHk, buildHk, hkTower } from './hk-terminals.js';

// The terminals and control towers of the three Scenario Mode airports far off the map, traced from satellite pictures
// (Esri World Imagery) and drawn after photographs from the ground (Wikimedia Commons):
//   PKX  Beijing Daxing: six bronze roof petals round a star of white lattice, a glass strip along every arm, eight oval
//        roof lights; deep eaves with a pale ceiling, a dark finned glass wall set back under them; the north wing
//   DXB  Dubai: the long aerofoil concourses A and B with saw-tooth glass edges, C with its round atrium, D and the halls
//   BKK  Suvarnabhumi: vaulted concourses of white fabric shells between dark lattice glass, the great flat roof on steel
//        towers, the long curved satellite SAT-1 with its 28 gate links
// Heights are ESTIMATED from the photographs, except the towers and the published 50 m of Daxing's roof.
// Geometry: x = a, z = b (the airport's local frame), y = height above the field. Result: { part: [geometry] }, the ft_…
// parts with the materials of farMaterials() below, the others with the airport mesh's own.
export const isFarStyle = (style) => /^f[tp]-/.test(style || '');

// a satellite picture's pixels → the airport's local frame
const picture = (ap, W, S, E, N, w, h) => ([x, y]) => {
  const p = project(N - (y / h) * (N - S), W + (x / w) * (E - W)), q = ap.toLocal(p.x, p.z);
  return [q.a, q.b];
};
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const len = (p) => Math.hypot(p[0], p[1]);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
const inside = (p, P) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if ((P[i][1] > p[1]) !== (P[j][1] > p[1])
      && p[0] < ((P[j][0] - P[i][0]) * (p[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
};
const segDist = (p, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
};
// a smooth line through the points (Catmull-Rom), about `step` metres between the new ones
function smooth(P, step = 8) {
  const out = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
    const n = Math.max(1, Math.round(len(sub(c, b)) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, f = (j) =>
        0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  out.push(P[P.length - 1]);
  return out;
}
// n + 1 points evenly along a line
function resample(P, n) {
  const L = [0];
  for (let i = 1; i < P.length; i++) L.push(L[i - 1] + len(sub(P[i], P[i - 1])));
  const T = L[L.length - 1];
  return Array.from({ length: n + 1 }, (_, k) => {
    const s = (T * k) / n;
    let i = 1;
    while (i < P.length - 1 && L[i] < s) i++;
    return mix(P[i - 1], P[i], (s - L[i - 1]) / (L[i] - L[i - 1] || 1));
  });
}
// a line moved sideways by d (to the side `sg`)
function offset(P, d, sg) {
  return P.map((p, i) => {
    const t = sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]), L = len(t) || 1;
    return [p[0] - (sg * t[1] * d) / L, p[1] + (sg * t[0] * d) / L];
  });
}

// triangles with their own normals and texture coordinates in metres
class Mesh {
  constructor() {
    this.p = [];
    this.n = [];
    this.u = [];
  }
  v(p, n, u) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.u.push(u[0], u[1]);
  }
  tri(a, b, c, N, U) {
    // wound to face its normal: the two-sided materials turn the normal round on a back face
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = N[0];
    if ((e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] < 0) {
      [b, c] = [c, b];
      N = [N[0], N[2], N[1]];
      U = [U[0], U[2], U[1]];
    }
    this.v(a, N[0], U[0]);
    this.v(b, N[1], U[1]);
    this.v(c, N[2], U[2]);
  }
  // four corners round, one normal each (or one for all), one texture point each
  quad(P, N, U) {
    const n = Array.isArray(N[0]) ? N : [N, N, N, N];
    this.tri(P[0], P[1], P[2], [n[0], n[1], n[2]], [U[0], U[1], U[2]]);
    this.tri(P[0], P[2], P[3], [n[0], n[2], n[3]], [U[0], U[2], U[3]]);
  }
  // an upright (or leaning) wall along a line: heights and texture in metres; out = +1 / -1, the side it faces
  wall(P, y0, y1, out = 1, close = false, top = P) {
    const n = P.length, m = close ? n : n - 1;
    let s = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n, a = P[i], b = P[j], c = top[i], d = top[j], L = len(sub(b, a));
      if (L < 0.01) continue;
      const N = [(-out * (b[1] - a[1])) / L, 0.08, (out * (b[0] - a[0])) / L], lo = [y0, y0], hi = [y1, y1];
      if (typeof y0 === 'function') [lo[0], lo[1]] = [y0(a), y0(b)];
      if (typeof y1 === 'function') [hi[0], hi[1]] = [y1(a), y1(b)];
      const Q = [[a[0], lo[0], a[1]], [b[0], lo[1], b[1]], [d[0], hi[1], d[1]], [c[0], hi[0], c[1]]];
      this.quad(out > 0 ? Q : [Q[1], Q[0], Q[3], Q[2]], N, out > 0
        ? [[s, lo[0]], [s + L, lo[1]], [s + L, hi[1]], [s, hi[0]]]
        : [[s + L, lo[1]], [s, lo[0]], [s, hi[0]], [s + L, hi[1]]]);
      s += L;
    }
    return this;
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    return g;
  }
}
const UP = [0, 1, 0];

// the surface y = H(x, z) over a polygon: square cells of `cell` metres inside, cut cells along the edge
function surface(M, P, H, cell) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of P) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell), cut = new Uint8Array(nx * nz), memo = new Map();
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], n = Math.ceil(len(sub(b, a)) / (cell * 0.2)) || 1;
    for (let k = 0; k <= n; k++) {
      const [x, z] = mix(a, b, k / n), u = (x - x0) / cell, v = (z - z0) / cell;
      for (const du of [-0.12, 0.12])
        for (const dv of [-0.12, 0.12]) {
          const i = Math.floor(u + du), j = Math.floor(v + dv);
          if (i >= 0 && j >= 0 && i < nx && j < nz) cut[j * nx + i] = 1;
        }
    }
  }
  const at = (x, z) => {
    const k = `${x.toFixed(2)},${z.toFixed(2)}`;
    let q = memo.get(k);
    if (!q) {
      const h = H([x, z]), e = 1.5, gx = (H([x + e, z]) - H([x - e, z])) / (2 * e), gz = (H([x, z + e]) - H([x, z - e])) / (2 * e), L = Math.hypot(gx, 1, gz);
      memo.set(k, (q = { p: [x, h, z], n: [-gx / L, 1 / L, -gz / L], u: [x, z] }));
    }
    return q;
  };
  const emit = (Q) => {
    const T = Q.length === 4 && Q.square ? [[0, 1, 2], [0, 2, 3]] : THREE.ShapeUtils.triangulateShape(Q.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const t of T) {
      let [a, b, c] = t.map((k) => Q[k]);
      if ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0) [b, c] = [c, b];
      const q = [at(...a), at(...b), at(...c)];
      M.tri(q[0].p, q[1].p, q[2].p, q.map((v) => v.n), q.map((v) => v.u));
    }
  };
  const clip = (Q, ax, lim, sg) => {
    const out = [];
    for (let i = 0; i < Q.length; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length], da = sg * (a[ax] - lim), db = sg * (b[ax] - lim);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) out.push(mix(a, b, da / (da - db)));
    }
    return out;
  };
  for (let j = 0; j < nz; j++) {
    const Z0 = z0 + j * cell, row = clip(clip(P, 1, Z0, 1), 1, Z0 + cell, -1);
    for (let i = 0; i < nx; i++) {
      const X0 = x0 + i * cell, X1 = X0 + cell, Z1 = Z0 + cell;
      if (!cut[j * nx + i]) {
        if (!inside([X0 + cell / 2, Z0 + cell / 2], P)) continue;
        emit(Object.assign([[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]], { square: true }));
      }
      else {
        const Q = clip(clip(row, 0, X0, 1), 0, X1, -1).filter((p, k, A) => len(sub(p, A[(k + 1) % A.length])) > 0.02);
        if (Q.length > 2) emit(Q);
      }
    }
  }
}

// ---------------- Daxing ----------------
// Pixels of a picture 860 × 860 (doubled) out of the zoom 16 view 116.396-116.426 E, 39.4975-39.5195 N. Petals clockwise from
// the north-west: a = along the glass strip from the star outward, o = the outer edge from tip to tip, b = back along the next
// strip. Every strip lies between one petal's b and the next one's a.
const PETALS = [
  { a: [[806, 800], [790, 795], [700, 752], [600, 707], [500, 660], [420, 632], [350, 603], [285, 567], [247, 547]], o: [[247, 547], [245, 533], [258, 519], [285, 517], [310, 538], [345, 573], [400, 602], [460, 618], [530, 622], [600, 612], [660, 593], [720, 575], [765, 572], [790, 582], [803, 603], [809, 630]], b: [[809, 630], [817, 680], [826, 740], [831, 778]] },
  { a: [[841, 775], [838, 750], [833, 700], [829, 635]], o: [[829, 635], [832, 592], [850, 570], [880, 558], [930, 554], [1000, 560], [1070, 562], [1120, 553], [1165, 530], [1200, 495], [1235, 450], [1265, 410], [1290, 392], [1325, 392], [1348, 409]], b: [[1348, 409], [1310, 443], [1240, 500], [1150, 575], [1060, 652], [970, 722], [900, 780], [884, 791]] },
  { a: [[897, 806], [912, 792], [960, 752], [1050, 680], [1150, 600], [1250, 525], [1330, 480], [1385, 458]], o: [[1385, 458], [1397, 475], [1395, 500], [1375, 516], [1320, 528], [1260, 555], [1200, 592], [1140, 640], [1090, 690], [1060, 730], [1043, 775], [1042, 815], [1055, 855], [1080, 885], [1125, 915], [1190, 950], [1260, 985], [1330, 1000], [1400, 1008], [1445, 1008], [1462, 1022], [1460, 1058], [1448, 1066]], b: [[1448, 1066], [1400, 1047], [1300, 1015], [1200, 975], [1100, 930], [1000, 882], [910, 850], [895, 841]] },
  { a: [[880, 862], [894, 864], [960, 895], [1060, 945], [1160, 995], [1260, 1040], [1350, 1075], [1400, 1095], [1435, 1115]], o: [[1435, 1115], [1425, 1140], [1400, 1151], [1375, 1140], [1330, 1105], [1270, 1060], [1200, 1025], [1130, 993], [1060, 978], [1005, 982], [960, 1003], [930, 1035], [917, 1080], [915, 1140], [922, 1200], [937, 1280], [960, 1360], [983, 1420], [988, 1450], [972, 1478], [945, 1484]], b: [[945, 1484], [936, 1440], [920, 1360], [900, 1260], [885, 1160], [875, 1060], [866, 960], [861, 890]] },
  { a: [[850, 882], [856, 960], [863, 1060], [873, 1160], [883, 1260], [892, 1360], [895, 1430], [896, 1492]], o: [[896, 1492], [865, 1492], [843, 1480], [845, 1440], [855, 1370], [860, 1290], [856, 1200], [843, 1120], [820, 1060], [790, 1028], [750, 1013], [700, 1015], [640, 1035], [580, 1075], [520, 1125], [465, 1180], [425, 1230], [390, 1272], [370, 1278], [340, 1262], [331, 1250]], b: [[331, 1250], [360, 1215], [420, 1160], [520, 1090], [620, 1015], [720, 940], [800, 885], [820, 874]] },
  { a: [[803, 852], [740, 905], [640, 980], [540, 1048], [440, 1122], [380, 1160], [330, 1185], [300, 1207]], o: [[300, 1207], [285, 1190], [285, 1170], [310, 1150], [370, 1125], [440, 1095], [510, 1050], [570, 995], [615, 940], [638, 890], [640, 850], [622, 805], [585, 765], [530, 728], [470, 697], [400, 672], [330, 660], [270, 656], [228, 652], [215, 635], [217, 603]], b: [[217, 603], [260, 610], [330, 630], [420, 672], [520, 715], [620, 758], [720, 795], [796, 823]] },
];
const OVALS = [[706, 702, 27, 17, 48], [779, 745, 20, 15, 50], [886, 734, 19, 14, -55], [950, 671, 27, 16, -52], [735, 845, 19, 14, 5], [951, 820, 20, 14, 0], [801, 932, 20, 15, -70], [908, 919, 20, 16, 55]];
const HOLES = [[518, 640, 13], [1107, 568, 11]];
const WING = [
  [[688, 205], [697, 186], [715, 181], [744, 180], [749, 200], [757, 300], [770, 380], [782, 450], [783, 520], [772, 538], [722, 530], [735, 510], [750, 470], [752, 420], [740, 350], [715, 270]],
  [[784, 180], [800, 171], [825, 171], [842, 188], [838, 260], [828, 340], [826, 400], [838, 455], [860, 480], [882, 496], [880, 512], [828, 538], [815, 500], [800, 440], [792, 350], [785, 250]],
];
const INSETS = [[[706, 204], [736, 200], [762, 333], [740, 340]], [[796, 194], [826, 194], [818, 330], [797, 336]]];

function daxing(ap) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g);
  const px = picture(ap, 116.396, 39.4975, 116.426, 39.5195, 1398, 1328), L = ([x, y]) => px([270 + x / 2, 150 + y / 2]);
  const C = L([847, 828]);
  const petals = PETALS.map((q) => ({ a: smooth(q.a.map(L), 14), o: smooth(q.o.map(L), 9), b: smooth(q.b.map(L), 14) }));
  const ovals = OVALS.map(([x, y, a, b, r]) => ({ c: L([x, y]), a: a * 0.92, b: b * 0.92, r, px: [x, y] }));
  const edges = petals.flatMap((q) => q.o.slice(1).map((p, i) => [q.o[i], p]));
  // the roof: 19 m at the tips of the arms, 50 m over the middle, round shoulders, drawn down where the columns stand
  const H = (p) => {
    const r = len(sub(p, C)), c = Math.exp(-((r / 215) ** 2));
    let d = 90;
    for (const [a, b] of edges)
      if (Math.abs(a[0] - p[0]) < 110 && Math.abs(a[1] - p[1]) < 110) d = Math.min(d, segDist(p, a, b));
    const t = Math.min(1, d / (24 + 52 * c)), k = Math.sqrt(1 - (1 - t) * (1 - t));
    let h = 19 + 10 * Math.exp(-((r / 290) ** 2)) + (6.5 + 14.5 * c) * k;
    for (const o of ovals) h -= 4.2 * Math.exp(-((len(sub(p, o.c)) / 24) ** 2));
    return h;
  };
  const roof = new Mesh(), rim = new Mesh(), soffit = new Mesh(), glass = new Mesh(), strips = new Mesh(), tips = new Mesh(), loop = [];
  for (const q of petals) {
    const P = [...q.a.slice(0, -1), ...q.o.slice(0, -1), ...q.b];
    surface(roof, P, H, 8);
    const mid = q.o[q.o.length >> 1], t = sub(q.o[(q.o.length >> 1) + 1], mid), n = [-t[1] / len(t), t[0] / len(t)];
    const sg = inside([mid[0] + n[0] * 5, mid[1] + n[1] * 5], P) ? 1 : -1;
    rim.wall(q.o, (p) => H(p) - 1.5, (p) => H(p) + 0.3, -sg);
    for (const e of [q.a, q.b]) rim.wall(e, (p) => H(p) - 1.6, (p) => H(p) + 0.25, -sg);
    // the pale ceiling under the eave, and the wall line behind it
    const I = offset(q.o, 9.5, sg);
    for (let i = 0; i + 1 < q.o.length; i++) {
      const a = q.o[i], b = q.o[i + 1], c = I[i + 1], d = I[i], ha = H(a) - 1.5, hb = H(b) - 1.5;
      soffit.quad([[a[0], ha, a[1]], [d[0], ha - 1.6, d[1]], [c[0], hb - 1.6, c[1]], [b[0], hb, b[1]]], UP, [[0, 0], [0, 9], [9, 9], [9, 0]]);
    }
    q.sg = sg;
    I.forEach((p, i) => loop.push({ p, h: H(q.o[i]) - 3.1 }));
  }
  add('ft_bronze', roof.geo());
  add('nus_white', rim.geo());
  add('soffit_pale', soffit.geo());
  // the glass wall all round, leaning out a little toward the top; it closes the fork at the end of every arm
  const W = loop.map((q) => q.p), hOf = new Map(loop.map((q) => [q.p, q.h])), sgn = -petals[0].sg;
  glass.wall(W, 0.2, (p) => hOf.get(p), sgn, true);
  add('ft_curtain', glass.geo());
  // boarding level: a pale floor edge, the dark open ground floor behind round columns
  const base = offset([...W, W[0]], 2.6, -petals[0].sg).slice(0, -1);
  add('nus_white', new Mesh().wall(base, 5.2, 6.4, sgn, true).geo());
  const deck = new Mesh();
  for (let i = 0; i < W.length; i++) {
    const j = (i + 1) % W.length, q = [base[i], W[i], W[j], base[j]];
    for (const y of [5.2, 6.4]) deck.quad(q.map((p) => [p[0], y, p[1]]), UP, [[0, 0], [0, 1], [1, 1], [1, 0]]);
  }
  add('nus_concrete', deck.geo());
  add('dark', new Mesh().wall(W, 0, 5.2, sgn, true, W.map((p, i) => mix(p, base[i], 0.12))).geo());
  along(base, 18, (p) => add('nus_white', put(cyl(0.45, 0.45, 5.2, 7), { c: p, u: [1, 0] })));
  // glass along the arms, from the star to the glazed end between the two prongs
  for (let i = 0; i < 6; i++) {
    const A = resample([...petals[i].b].reverse(), 18), B = resample(petals[(i + 1) % 6].a, 18), y = (p, t) => H(p) - (t > 0.76 && i ? 4.5 : 0.7);
    let s = 0;
    for (let k = 0; k < 18; k++) {
      const t0 = k / 18, t1 = (k + 1) / 18, w = len(sub(B[k], A[k])), l = len(sub(A[k + 1], A[k])), M = t0 > 0.76 ? tips : strips;
      M.quad([[A[k][0], y(A[k], t0 + 0.001), A[k][1]], [A[k + 1][0], y(A[k + 1], t1), A[k + 1][1]], [B[k + 1][0], y(B[k + 1], t1), B[k + 1][1]], [B[k][0], y(B[k], t0 + 0.001), B[k][1]]],
        UP, [[s, 0], [s + l, 0], [s + l, w], [s, w]]);
      s += l;
    }
    // the end wall of the fork, right under its glass roof
    const e = 18, E = [A[e], B[e]];
    tips.wall(E, 8, (p) => H(p) - 1, sgn);
  }
  add('ft_roofglass', strips.geo());
  add('ft_roofglass', tips.geo());
  // the star: a shallow glass dome under white lattice, its picture in ft_star
  const star = new Mesh(), R = 60, y0 = H([C[0] + R * 0.8, C[1]]) - 1.2, N = 48, K = 6, S = (i, k) => {
    const t = (i / N) * Math.PI * 2, r = (R * k) / K;
    return { p: [C[0] + Math.cos(t) * r, y0 + 2.6 * (1 - (k / K) ** 2), C[1] + Math.sin(t) * r], u: [0.5 + (Math.cos(t) * k) / K / 2, 0.5 + (Math.sin(t) * k) / K / 2] };
  };
  for (let i = 0; i < N; i++)
    for (let k = 0; k < K; k++) {
      const q = [S(i, k), S(i, k + 1), S(i + 1, k + 1), S(i + 1, k)];
      star.quad(q.map((v) => v.p), UP, q.map((v) => v.u));
    }
  add('ft_star', star.geo());
  // the oval roof lights: a white rim, dark glass a little domed; the two round openings
  const north = sub(L([847, 728]), C), nu = [north[0] / len(north), north[1] / len(north)], east = [-nu[1], nu[0]];
  const oval = (c, a, b, deg, bulge, part) => {
    const r = (deg * Math.PI) / 180, M = new Mesh(), rm = new Mesh(), n = 28, E = (i, f) => {
      const t = (i / n) * Math.PI * 2, x = Math.cos(t) * a * f, y = Math.sin(t) * b * f, X = x * Math.cos(r) - y * Math.sin(r), Y = x * Math.sin(r) + y * Math.cos(r);
      const p = [c[0] + east[0] * X - nu[0] * Y, c[1] + east[1] * X - nu[1] * Y];
      return p;
    }, y = (p, f) => H(p) + 0.5 + bulge * (1 - f * f);
    for (let i = 0; i < n; i++) {
      for (const [f0, f1] of [[0, 0.5], [0.5, 1]]) {
        const q = [[E(i, f0), f0], [E(i, f1), f1], [E(i + 1, f1), f1], [E(i + 1, f0), f0]];
        M.quad(q.map(([p, f]) => [p[0], y(p, f), p[1]]), UP, q.map(([p]) => p));
      }
      const q = [[E(i, 1), 0.7], [E(i, 1.1), 0.1], [E(i + 1, 1.1), 0.1], [E(i + 1, 1), 0.7]];
      rm.quad(q.map(([p, h]) => [p[0], H(p) + h, p[1]]), UP, [[0, 0], [0, 1], [1, 1], [1, 0]]);
    }
    add(part, M.geo());
    add(part === 'dark' ? 'ft_bronze' : 'nus_white', rm.geo());
  };
  for (const o of ovals) oval(o.c, o.a, o.b, o.r, 2.2, 'ft_roofglass');
  for (const [x, y, r] of HOLES) oval(L([x, y]), r * 0.92, r * 0.92, 0, 0, 'dark');
  // the north wing: two bronze prongs with a glass strip between them
  const WP = WING.map((P) => smooth([...P, P[0]].map(L), 9).slice(0, -1)), inWing = (P) => (p) => {
    let d = 30;
    for (let i = 0; i < P.length; i++) d = Math.min(d, segDist(p, P[i], P[(i + 1) % P.length]));
    const t = Math.min(1, d / 14);
    return 23 + 4 * Math.sqrt(1 - (1 - t) * (1 - t));
  };
  WP.forEach((P, k) => {
    const h = inWing(P), M = new Mesh();
    surface(M, P, h, 7);
    add('ft_bronze', M.geo());
    const Q = grow(P, -4);
    let A = 0;
    for (let i = 0; i < P.length; i++) A += P[i][0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * P[i][1];
    const o = A > 0 ? -1 : 1;
    add('nus_white', new Mesh().wall(P, 21.6, 23.2, o, true).geo());
    add('soffit_pale', under(P, 21.6));
    add('ft_curtain', new Mesh().wall(Q, 0.2, 21.6, o, true).geo());
    const I = INSETS[k].map(L);
    add('dark', tris([0, 1, 2, 0, 2, 3].flatMap((i) => [I[i][0], 27.3, I[i][1]])));
  });
  const G = [[744, 190], [788, 190], [800, 440], [815, 500], [826, 538], [775, 538], [783, 500], [782, 450], [768, 370], [757, 300]].map(L);
  add('ft_roofglass', lidUv(G, 22.4));
  add('ft_curtain', new Mesh().wall(G, 0.2, 22.4, -1, true).geo());
  return { parts: out, walls: [base] };
}
// a flat polygon with texture coordinates in metres
function lidUv(P, h) {
  const g = lid(P, h), p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i);
    uv[i * 2 + 1] = p.getZ(i);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------------- long halls: a section drawn along a straight line ----------------
// S(s, f): point at s metres along and f (-1 … 1) across; skin() lays quads between stations and across values
function hall(c0, c1, half, height) {
  const L = len(sub(c1, c0)), u = [(c1[0] - c0[0]) / L, (c1[1] - c0[1]) / L], v = [-u[1], u[0]];
  const at = (s, f, up = 0) => {
    const w = half(s / L), y = height(s / L, f), x = f * w;
    return [c0[0] + u[0] * s + v[0] * x, y + up, c0[1] + u[1] * s + v[1] * x];
  };
  const nrm = (s, f) => {
    const e = 0.02, a = at(s, Math.max(-1, f - e)), b = at(s, Math.min(1, f + e)), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    // along × across: the section's normal
    const n = [-d[1] * u[1] * 0 - d[1] * v[0], d[0] * v[0] + d[2] * v[1], -d[1] * v[1]], l = Math.hypot(...n) || 1;
    return n.map((q) => q / l);
  };
  return { L, u, v, at, nrm, half, c0, c1 };
}
// strip of skin between across values f0(s) … f1(s), stations every `step`
function skin(M, S, s0, s1, step, F, up = 0, uv = (s, f, d) => [s, d]) {
  const n = Math.max(1, Math.round((s1 - s0) / step));
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
    let d = 0;
    for (let k = 0; k + 1 < F.length; k++) {
      const f0 = F[k], f1 = F[k + 1], P = [S.at(a, f0, up), S.at(b, f0, up), S.at(b, f1, up), S.at(a, f1, up)], w = Math.hypot(P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]);
      M.quad(P, [S.nrm(a, f0), S.nrm(b, f0), S.nrm(b, f1), S.nrm(a, f1)], [uv(a, f0, d), uv(b, f0, d), uv(b, f1, d + w), uv(a, f1, d + w)]);
      d += w;
    }
  }
}
// the end of a hall: its section filled from the floor y0 up to the skin
function endWall(M, S, s, y0, F, out) {
  for (let k = 0; k + 1 < F.length; k++) {
    const p = S.at(s, F[k]), q = S.at(s, F[k + 1]), w = S.half(s / S.L);
    M.quad([[p[0], y0, p[2]], [q[0], y0, q[2]], q, p], [S.u[0] * out, 0.05, S.u[1] * out], [[F[k] * w, y0], [F[k + 1] * w, y0], [F[k + 1] * w, q[1]], [F[k] * w, p[1]]]);
  }
}
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const rect = (S, s0, s1, x0, x1) => [[s0, x0], [s1, x0], [s1, x1], [s0, x1]].map(([s, x]) => [S.c0[0] + S.u[0] * s + S.v[0] * x, S.c0[1] + S.u[1] * s + S.v[1] * x]);

// ---------------- Dubai ----------------
// A long aerofoil: metal over the middle, glass flanks curving down and outward to the apron floor. teeth: the saw-tooth edge
// between metal and glass (concourses A and B); plain: metal nearly to the edge, dark roof lights and a round atrium (C)
function aerofoil(ap, c0, c1, W, H, o = {}) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), base = o.base ?? 4.4;
  const S = hall(c0, c1, (t) => (W / 2) * (1 - 0.05 * (2 * t - 1) ** 4), (t, f) => base + (H * (1 - 0.13 * (2 * t - 1) ** 2) - base) * Math.max(0, 1 - Math.abs(f) ** 2.3) ** 0.62);
  const metal = new Mesh(), glass = new Mesh(), light = new Mesh(), frames = new Mesh(), top = o.plain ? 0.88 : 0.62, low = 0.93;
  for (const s of [-1, 1]) {
    skin(glass, S, 0, S.L, 20, [top - 0.02, 0.72, 0.82, 0.9, 0.95, 0.985, 1].map((f) => f * s));
    skin(metal, S, 0, S.L, 20, [o.plain ? 0 : 0.055, 0.2, 0.36, 0.5, top].map((f) => f * s), 0.25);
    if (!o.plain) {
      // the teeth: metal points reaching down between triangles of glass, 20 m apart
      const n = Math.round(S.L / 20), w = S.L / n, F = [0.62, 0.7, 0.78, 0.86, low];
      for (let i = 0; i < n; i++)
        for (const side of [-1, 1])
          for (let k = 0; k + 1 < F.length; k++) {
            const m = (i + (side < 0 ? 0 : 1)) * w, r = (f) => m - (side * (low - f) / (low - 0.62)) * (w / 2) * 0.97, P = [[m, F[k]], [r(F[k]), F[k]], [r(F[k + 1]), F[k + 1]], [m, F[k + 1]]];
            metal.quad(P.map(([a, f]) => S.at(a, f * s, 0.25)), P.map(([a, f]) => S.nrm(a, f * s)), P.map(([a, f]) => [a, f * (W / 2)]));
          }
    }
    // white steel ribs outside the glass, every 20 m
    for (let q = 0; q <= S.L + 0.1; q += S.L / Math.round(S.L / 20)) {
      const F = [0.8, 0.88, 0.94, 0.975, 1];
      for (let k = 0; k + 1 < F.length; k++) {
        const a = Math.min(S.L - 0.4, Math.max(0.4, q));
        frames.quad([S.at(a - 0.35, F[k] * s, 0.5), S.at(a + 0.35, F[k] * s, 0.5), S.at(a + 0.35, F[k + 1] * s, 0.5), S.at(a - 0.35, F[k + 1] * s, 0.5)], S.nrm(a, F[k] * s), [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
    }
    if (o.plain)
      for (let q = 45; q < S.L - 30; q += 58)
        for (const f of [0.3, 0.55])
          for (const d of [0, 8]) skin(light, S, q + d, q + d + 4.5, 5, [f * s, (f + 0.16) * s], 0.4);
  }
  if (!o.plain) skin(light, S, S.L * 0.05, S.L * 0.95, 20, [-0.055, 0, 0.055], 0.1);
  const cap = [-0.055, 0, 0.055];
  if (!o.plain) {
    skin(metal, S, 0, S.L * 0.05, 20, cap, 0.25);
    skin(metal, S, S.L * 0.95, S.L, 20, cap, 0.25);
  }
  if (o.atrium != null) {
    const s = S.L * o.atrium;
    skin(light, S, s - 7, s + 7, 7, span(-0.8, 0.8, 12), 0.5);
  }
  add('ft_silver', metal.geo());
  add('ft_aerofoil', glass.geo());
  add(o.plain ? 'dark' : 'ft_roofglass', light.geo());
  add('nus_white', frames.geo());
  const ends = new Mesh();
  endWall(ends, S, 0.2, base, span(-1, 1, 24), -1);
  endWall(ends, S, S.L - 0.2, base, span(-1, 1, 24), 1);
  add('ft_aerofoil', ends.geo());
  // the floor edge over the open apron level, with its columns
  const P = rect(S, -0.6, S.L + 0.6, -W / 2, W / 2);
  add('nus_white', walls(P, base - 0.9, base + 0.2));
  add('nus_concrete', lid(P, base + 0.2));
  add('soffit_grey', under(P, base - 0.9));
  add('dark', walls(rect(S, 5, S.L - 5, -W / 2 + 7, W / 2 - 7), 0, base - 0.9));
  along(grow(P, -1.5), 20, (p) => add('nus_concrete', put(cyl(0.6, 0.6, base - 0.9, 8), { c: p, u: [1, 0] })));
  return out;
}
// a plain hall of the older kind: dark ground floor, window band, pale walls, plant on the roof
function hallBox(P0, H, o = {}) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), P = P0, wall = o.wall || 'ft_sand', g = 4.6;
  let A = 0, c = [0, 0];
  for (let i = 0; i < P.length; i++) {
    A += P[i][0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * P[i][1];
    c = [c[0] + P[i][0] / P.length, c[1] + P[i][1] / P.length];
  }
  const s = A > 0 ? -1 : 1;
  add('dark', walls(P, 0, g, 1.2));
  add('soffit_grey', under(P, g));
  add('nus_white', walls(P, g, g + 1));
  add('ft_band', new Mesh().wall(P, g + 1, H - 2.6, s, true).geo());
  add('nus_cream', walls(grow(P, 0.4), H - 2.6, H));
  add(wall, lidUv(grow(P, 0.4), H - 0.6));
  // plant rooms, ducts and roof lights in rows along the longest side
  let u = [1, 0], best = 0;
  P.forEach((p, i) => {
    const d = sub(P[(i + 1) % P.length], p), l = len(d);
    if (l > best) [best, u] = [l, [d[0] / l, d[1] / l]];
  });
  const v = [-u[1], u[0]], Q = P.map((p) => [(p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1], (p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1]]);
  const lo = [0, 1].map((k) => Math.min(...Q.map((q) => q[k]))), hi = [0, 1].map((k) => Math.max(...Q.map((q) => q[k])));
  let n = 7;
  for (let y = lo[1] + 9; y < hi[1] - 7; y += 17)
    for (let x = lo[0] + 12; x < hi[0] - 10; x += 21) {
      n = (n * 73 + 41) % 997;
      const lx = 7 + (n % 9), lz = 4 + (n % 6), q = [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y];
      if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => inside([q[0] + (u[0] * i * lx + v[0] * j * lz) * 0.8, q[1] + (u[1] * i * lx + v[1] * j * lz) * 0.8], P))) continue;
      const kind = n % 5;
      if (kind === 0) add('nus_panel', put(box(lx * 1.6, 0.5, lz * 1.3), { c: q, u }, 0, 0, H - 0.4));
      else if (kind < 4) add(kind === 1 ? 'nus_grey' : 'nus_cream', put(box(lx, 1.4 + (n % 3) * 0.6, lz), { c: q, u }, 0, 0, H - 0.6));
    }
  return out;
}
const merge = (a, b) => {
  for (const [k, g] of Object.entries(b)) (a[k] ||= []).push(...g);
  return a;
};
const DXB = {
  // corners read off the zoom 18 and 16 pictures: [north-west end], [south-east end], width, height
  'ft-dxb': {
    'CONCOURSE A': { pic: [55.3680, 25.2405, 55.3765, 25.2465, 974, 760], c: [[172, 228], [807, 617]], W: 95, H: 27 },
    'CONCOURSE B': { pic: [55.345, 25.232, 55.392, 25.262, 2190, 1545], c: [[600, 597], [972, 813]], W: 95, H: 27 },
  },
  'ft-dxbc': { 'CONCOURSE C': { pic: [55.3500, 25.2495, 55.3580, 25.2550, 1000, 760], c: [[84, 70], [917, 573]], W: 57, H: 20, o: { plain: true, atrium: 0.48 } } },
};
function dubai(ap, bd) {
  const D = (DXB[bd.style] || {})[bd.name], H = (bd.roof && bd.roof.heightM) || 18;
  if (D) {
    const L = picture(ap, ...D.pic);
    const a = L(D.c[0]), b = L(D.c[1]);
    return { parts: aerofoil(ap, a, b, D.W, D.H, D.o), walls: [rect(hall(a, b, () => 1, () => 0), 0, len(sub(b, a)), -D.W / 2, D.W / 2)] };
  }
  const parts = hallBox(open(bd.pts), H);
  if (bd.name === 'TERMINAL 3') {
    // the silver tube over the kerb hall of Terminal 3
    const L = picture(ap, 55.3460, 25.2430, 55.3625, 25.2540, 1500, 1105);
    merge(parts, aerofoil(ap, L([1172, 787]), L([1358, 905]), 30, 21, { base: 9 }));
  }
  if (bd.name === 'CONCOURSE D') {
    // the two fields of dark roof lights over the middle hall, and the wing-shaped roof edge toward the gates
    const L = picture(ap, 55.3380, 25.2540, 55.3500, 25.2625, 1500, 1175);
    for (const Q of [[[690, 568], [842, 660], [832, 698], [674, 603]], [[668, 640], [800, 722], [782, 765], [645, 682]]]) {
      const F = frame(Q.map(L)), n = 7;
      for (let i = 0; i < n; i++) (parts.nus_panel ||= []).push(put(box(F.hu * 2, 1.6, (F.hv * 2) / n - 1.6), F, 0, ((i + 0.5) / n - 0.5) * F.hv * 2, H - 0.5));
    }
  }
  return { parts, walls: [open(bd.pts)] };
}
const open = (P) => (len(sub(P[0], P[P.length - 1])) < 1e-3 ? P.slice(0, -1) : P);

// ---------------- Suvarnabhumi ----------------
// Pixels of the zoom 17 picture (1403 wide, 100.7430-100.7560 E, 13.6885-13.6975 N) and of the zoom 16 one for the far ends
const ARMS = [ // centre lines from the cross outward: which picture, start, end, first shell, shells left out
  ['m', [427, 528], [530, 112]], ['m', [385, 550], [122, 488]], ['m', [408, 582], null, ['t', [387, 640]]],
  ['m', [1212, 738], null, ['t', [823, 318]]], ['m', [1228, 772], null, ['t', [901, 554]]], ['m', [1192, 785], null, ['t', [726, 726]]],
];
// one vaulted concourse: half an ellipse of dark lattice glass, white shells of fabric stretched over it, pointed at the foot
function vault(c0, c1, skip = [], ends = [true, true]) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), W = 47, H = 25.5, base = 5.4;
  const f = (t) => -Math.cos(t * Math.PI); // even steps round the arch
  const S = hall(c0, c1, () => W / 2, (t, x) => base + (H - base) * Math.sqrt(Math.max(0, 1 - x * x)) ** 0.86);
  const N = Math.max(1, Math.round(S.L / 27)), w = S.L / N, dark = new Mesh(), white = new Mesh(), steel = new Mesh(), K = 14, F = span(0, 1, K).map(f);
  skin(dark, S, 0, S.L, 27, F);
  const lens = (t) => 0.5 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.62; // half width of a shell in bays
  const inner = [0, 0.05, 0.11, 0.19, 0.28, 0.39, 0.5, 0.61, 0.72, 0.81, 0.89, 0.95, 1];
  for (let i = 0; i < N; i++) {
    const m = (i + 0.5) * w;
    if (skip.includes(i)) continue;
    for (let k = 0; k + 1 < inner.length; k++) {
      const t0 = inner[k], t1 = inner[k + 1];
      for (const [e0, e1] of [[-1, 0], [0, 1]]) {
        // the fabric sags between its arched edges: the middle lies lower than the rims
        const q = [[e0, t0], [e1, t0], [e1, t1], [e0, t1]], P = q.map(([e, t]) => S.at(m + e * lens(t) * w, f(t), e ? 1.5 : 0.35));
        white.quad(P, q.map(([e, t]) => {
          const n = S.nrm(m, f(t));
          return [n[0] - S.u[0] * e * 0.22, n[1], n[2] - S.u[1] * e * 0.22];
        }), q.map(([e, t]) => [m + e * lens(t) * w, t * 60]));
      }
      for (const e of [-1, 1]) {
        const a = S.at(m + e * lens(t0) * w, f(t0), 1.6), b = S.at(m + e * lens(t1) * w, f(t1), 1.6), c = S.at(m + e * (lens(t1) * w - 0.7), f(t1), 1.75), d = S.at(m + e * (lens(t0) * w - 0.7), f(t0), 1.75);
        steel.quad([a, b, c, d], S.nrm(m, f((t0 + t1) / 2)), [[0, 0], [0, 1], [1, 1], [1, 0]]);
      }
    }
  }
  add('ft_lattice', dark.geo());
  add('ft_fabric', white.geo());
  add('alu', steel.geo());
  const end = new Mesh();
  ends.forEach((on, k) => {
    if (!on) return;
    const s = k ? S.L - 1.2 : 1.2, ring = new Mesh();
    endWall(end, S, s, base, F, k ? 1 : -1);
    const r0 = k ? S.L - 0.8 : 0;
    skin(ring, S, r0, r0 + 0.8, 1, F, 0.9);
    add('nus_white', ring.geo());
  });
  if (end.p.length) add('ft_lattice', end.geo());
  // boarding floor over an open apron level, concrete columns under the arches
  const P = rect(S, 0, S.L, -W / 2 - 0.5, W / 2 + 0.5);
  add('nus_concrete', walls(P, base - 1.2, base + 0.1));
  add('nus_concrete', lid(P, base + 0.1));
  add('soffit_grey', under(P, base - 1.2));
  add('dark', walls(rect(S, 3, S.L - 3, -W / 2 + 7, W / 2 - 7), 0, base - 1.2));
  for (let i = 0; i <= N; i++)
    for (const x of [-W / 2 + 1, W / 2 - 1]) add('nus_concrete', put(cyl(0.9, 0.7, base - 1.2, 8), { c: rect(S, Math.min(S.L - 1, i * w + 1), 1, x, x)[0], u: [1, 0] }));
  return out;
}
function bangkok(ap) {
  const m = picture(ap, 100.7430, 13.6885, 100.7560, 13.6975, 1403, 1000), t = picture(ap, 100.7375, 13.676, 100.7625, 13.7015, 1165, 1223), pic = { m, t };
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), bars = [];
  for (const [p, a, b, far] of ARMS) {
    const c = [pic[p](a), b ? pic[p](b) : pic[far[0]](far[1])];
    merge(out, vault(...c, [], [false, true]));
    bars.push(c);
  }
  bars.push([m([447, 562]), m([1176, 752])]);
  // the bar between the two crosses: four groups of shells with dark glass between them
  merge(out, vault(m([447, 562]), m([1176, 752]), [7, 8, 13, 14, 19, 20], [false, false]));
  // the crosses: dark flat roofs on glass
  for (const [c, r] of [[[416, 555], 31], [[1202, 756], 31]]) {
    const o = m(c), e = sub(m([c[0] + 100, c[1] + 26]), o), u = [e[0] / len(e), e[1] / len(e)], P = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [o[0] + u[0] * x - u[1] * y, o[1] + u[1] * x + u[0] * y]);
    add('ft_lattice', new Mesh().wall(P, 0.2, 19, -1, true).geo());
    add('nus_slate', lid(P, 19.4));
    add('nus_white', walls(grow(P, 0.4), 18.4, 20));
  }
  // the main terminal: a flat roof 561 × 200 m on sixteen steel towers, the glass hall far back under it
  const T = [[585, 388], [1130, 522], [1083, 718], [537, 582]].map(m), F = frame(T), lu = F.hu * 2, lv = F.hv * 2, sx = F.flip ? -1 : 1;
  // u from the west end, v from the kerb side to the airside; the long edges curl down
  const y = (v) => 41.5 + 2.2 * Math.sin(Math.PI * v) - 5 * Math.max(0, (Math.abs(v - 0.5) - 0.43) / 0.07) ** 2;
  const at = (u, v, up = 0) => [sx * (u - 0.5) * lu, y(v) + up, sx * (v - 0.5) * lv];
  const roof = new Mesh(), glass = new Mesh(), louvre = new Mesh(), belly = new Mesh(), V = [0, 0.03, 0.07, 0.25, 0.5, 0.72, 0.93, 0.97, 1];
  const cuts = [0.116, 0.266, 0.413, 0.556, 0.703, 0.844], lay = (M, u0, u1, v0, v1, up, n = UP) => M.quad([at(u0, v0, up), at(u1, v0, up), at(u1, v1, up), at(u0, v1, up)], n, [[u0 * lu, v0 * lv], [u1 * lu, v0 * lv], [u1 * lu, v1 * lv], [u0 * lu, v1 * lv]]);
  const bays = [0, ...cuts.flatMap((c) => [c - 0.011, c + 0.011]), 1];
  for (let i = 0; i + 1 < bays.length; i++)
    for (let k = 0; k + 1 < V.length; k++) {
      const strip = i % 2 === 1, dark = !strip && i > 0 && i < bays.length - 2 && V[k] >= 0.25 && V[k + 1] <= 0.72;
      lay(strip ? glass : dark ? louvre : roof, bays[i], bays[i + 1], V[k], V[k + 1], strip ? -0.5 : 0);
      lay(belly, bays[i], bays[i + 1], V[k], V[k + 1], -3.2);
    }
  const G = (M) => put(M.geo(), F);
  add('ft_tiles', G(roof));
  add('ft_roofglass', G(glass));
  add('ft_louvre', G(louvre));
  add('ft_truss', G(belly));
  const rim = new Mesh(), corner = (u, v) => [at(u, v)[0], at(u, v)[2]];
  rim.wall([corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], 33.4, 36.8, -1, true);
  add('alu', G(rim));
  for (const [u0, v0, u1, v1] of [[0, 0, 0, 1], [1, 0, 1, 1]])
    for (let k = 0; k + 1 < V.length; k++) {
      const p = at(lerp(u0, u1, V[k]), lerp(v0, v1, V[k])), q = at(lerp(u0, u1, V[k + 1]), lerp(v0, v1, V[k + 1])), g = [];
      quad(g, [p[0], p[1] - 3.2, p[2]], [q[0], q[1] - 3.2, q[2]], [q[0], q[1] + 0.2, q[2]], [p[0], p[1] + 0.2, p[2]]);
      add('nus_white', put(tris(g), F));
    }
  // eight pairs of steel towers: two legs leaning together, spreading again under the roof
  for (const u of [0.045, ...cuts, 0.93])
    for (const v of [0.13, 0.85]) {
      const top = y(v) - 3, leg = (dx, tilt, h, y0) => put(new THREE.BoxGeometry(1.5, h, 2.2).rotateZ(tilt).translate(dx, y0 + h / 2, 0), F, sx * (u - 0.5) * lu, sx * (v - 0.5) * lv);
      for (const s of [-1, 1]) {
        add('nus_slate', leg(s * 3.2, s * 0.07, top * 0.68, 0));
        add('nus_slate', leg(s * 3.6, -s * 0.36, top * 0.34, top * 0.67));
      }
    }
  const hallP = [[0.05, 0.2], [0.95, 0.2], [0.95, 0.8], [0.05, 0.8]].map(([u, v]) => [at(u, v)[0], at(u, v)[2]]), inner = new Mesh();
  inner.wall(hallP, 0.2, (p) => y(p[1] / lv * sx + 0.5) - 3.2, -1, true);
  add('ft_hall', G(inner));
  // departure and arrival kerb on the north side
  for (const [h, d0, d1] of [[8, 0.08, 0.2], [15.5, 0.03, 0.2]]) {
    const g = box(lu * 0.92, 1.1, (d1 - d0) * lv);
    add('nus_concrete', put(g, F, 0, sx * ((d0 + d1) / 2 - 0.5) * lv, h));
  }
  const s0 = put(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, sx * -0.5 * lv, 0, 0, 0], 3)), F).attributes.position.array;
  const nn = [s0[3] - s0[0], s0[5] - s0[2]], nl = len(nn);
  return { parts: out, walls: bars.map(([a, b]) => rect(hall(a, b, () => 1, () => 0), 0, len(sub(b, a)), -23, 23)), signs: [{ text: 'SUVARNABHUMI AIRPORT', a: s0[0] - (nn[0] / nl) * 0.6, b: s0[2] - (nn[1] / nl) * 0.6, h: 33, len: 95, na: nn[0] / nl, nb: nn[1] / nl }] };
}
// the satellite: a long cream roof in three lengths, widest in the middle; small arches of glass along the flanks; the links
// that carry the bridges out to the stands
const SAT_LINKS = [[[190, 110], [210, 45]], [[275, 125], [293, 70]], [[360, 145], [375, 90]], [[447, 165], [462, 115]], [[540, 185], [560, 135]], [[635, 205], [655, 155]], [[740, 230], [757, 180]], [[847, 260], [862, 210]], [[940, 285], [955, 240]], [[1035, 315], [1047, 265]], [[1120, 340], [1130, 290]], [[1205, 365], [1215, 310]], [[1285, 388], [1300, 335]], [[1360, 410], [1375, 355]],
  [[95, 155], [80, 215]], [[170, 175], [155, 235]], [[252, 200], [238, 255]], [[335, 225], [322, 290]], [[425, 250], [410, 305]], [[517, 275], [500, 330]], [[610, 300], [595, 350]], [[718, 325], [703, 375]], [[822, 355], [808, 410]], [[912, 380], [900, 430]], [[1007, 400], [995, 450]], [[1097, 420], [1083, 475]], [[1180, 440], [1167, 495]], [[1265, 465], [1250, 520]]];
function satellite(ap) {
  const L = picture(ap, 100.7425, 13.6805, 100.7540, 13.6845, 1500, 536), out = {}, add = (k, g) => (out[k] ||= []).push(g), base = 6;
  const c0 = L([92, 121]), c1 = L([1362, 445]);
  const S = hall(c0, c1, (t) => 25 + 11 * Math.sin(Math.PI * t) ** 0.8, (t, f) => {
    const mid = Math.exp(-(((t - 0.5) / 0.3) ** 2)); // higher where it is wider
    return 13 + 5 * mid + (8 + 6 * mid) * Math.max(0, 1 - f * f) ** 0.55;
  });
  const roof = new Mesh(), glass = new Mesh(), F = span(-1, 1, 14);
  for (const [a, b, up] of [[0, 0.335, 0], [0.335, 0.67, 1.3], [0.67, 1, 0]]) skin(roof, S, a * S.L, b * S.L, 24, F, up);
  add('ft_cream', roof.geo());
  for (const s of [0.335, 0.67]) {
    const M = new Mesh();
    skin(M, S, s * S.L - 0.5, s * S.L + 0.5, 1, F, 1.5);
    add('nus_white', M.geo());
  }
  const arcs = new Mesh();
  for (const s of [-1, 1]) {
    const line = span(0, 1, 60).map((t) => {
      const p = S.at(t * S.L, s);
      return [p[0], p[2]];
    }), I = offset(line, 5, s < 0 ? 1 : -1);
    glass.wall(I, base, (p) => {
      const t = ((p[0] - c0[0]) * S.u[0] + (p[1] - c0[1]) * S.u[1]) / S.L;
      return S.at(t * S.L, s)[1] + 1.4;
    }, s < 0 ? -1 : 1);
    // the wavy eave of the photographs: a row of low arches along the roof's edge
    const n = 32, w = S.L / n;
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 6; k++) {
        const q = (j) => {
          const x = i * w + (j / 6) * w, h = 3.4 * (1 - Math.sin((j / 6) * Math.PI));
          return [S.at(x, s), h];
        }, [a, ha] = q(k), [b, hb] = q(k + 1);
        arcs.quad([[a[0], a[1] - ha - 0.4, a[2]], [b[0], b[1] - hb - 0.4, b[2]], [b[0], b[1] + 0.4, b[2]], [a[0], a[1] + 0.4, a[2]]], [S.v[0] * s, 0.3, S.v[1] * s], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
  }
  endWall(glass, S, 2, base, F, -1);
  endWall(glass, S, S.L - 2, base, F, 1);
  add('ft_hall', glass.geo());
  add('nus_white', arcs.geo());
  const P = rect(S, 0, S.L, -26, 26);
  add('nus_concrete', walls(P, base - 1.2, base));
  add('nus_concrete', lid(P, base));
  add('dark', walls(rect(S, 3, S.L - 3, -20, 20), 0, base));
  for (const [a, b] of SAT_LINKS) {
    const p = L(a), q = L(b), d = sub(q, p), l = len(d), u = [d[0] / l, d[1] / l], Fr = { c: mix(p, q, 0.5), u };
    add('nus_concrete', put(box(l, 0.8, 11), Fr, 0, 0, 5.2));
    add('ft_hall', put(uvBox(l - 0.4, 3.4, 10.4, 6), Fr));
    add('ft_cream', put(box(l + 1, 0.7, 12), Fr, 0, 0, 9.4));
    for (const x of [-0.4, 0, 0.4]) for (const z of [-3.5, 3.5]) add('nus_concrete', put(cyl(0.55, 0.55, 5.2, 7), Fr, x * l, z));
  }
  return { parts: out, walls: [P, ...SAT_LINKS.map(([a, b]) => rect(hall(L(a), L(b), () => 1, () => 0), 0, len(sub(L(b), L(a))), -5, 5))] };
}

// ---------------- control towers ----------------
// profile [radius, height] turned round; bands of glass and metal
const lathe = (prof, n = 24) => new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), n);
export function buildFarTower(style, a, b, H) {
  if (style === 'ft-hkg' || style === 'ft-lrk') return hkTower(style, a, b, H);
  const out = {}, F = { c: [a, b], u: [1, 0] }, add = (k, g) => (out[k] ||= []).push(put(g, F));
  if (style === 'ft-bkk') {
    // 132 m: a smooth silver shaft on a low office block, widening a little at the top, dark rings of glass
    add('ft_band', uvBox(46, 14, 22, 5));
    add('nus_white', box(47, 1, 23).translate(0, 19, 0));
    for (const s of [-15, 15]) for (const t of [-1, 1]) add('nus_grey', box(1.4, 6, 1.4).rotateZ(t * 0.5).translate(s, 0, 0));
    add('alu', lathe([[6.2, 0], [6.2, H - 46], [6.6, H - 30], [8.2, H - 9], [8.6, H - 8]], 20));
    for (let k = 0; k < 9; k++) add('dark', cyl(6.5 + k * 0.2, 6.55 + k * 0.2, 1.5, 20).translate(0, H - 46 + k * 4.2, 0));
    add('tcabx', cyl(8.6, 9.4, 4.2, 20).translate(0, H - 8, 0));
    add('nus_white', lathe([[9.6, H - 3.8], [9.8, H - 3], [8, H - 2.4], [0, H - 2]], 20));
    add('nus_grey', cyl(0.25, 0.25, 4, 6).translate(0, H - 2, 0));
  } else if (style === 'ft-dxb') {
    // 87 m: a grey shaft, a flared head of stacked rings, blue glass cab
    add('nus_concrete', box(20, 9, 20));
    add('nus_grey', lathe([[4.6, 0], [4.2, H - 26], [6.4, H - 21], [9.2, H - 17]], 20));
    for (const [h, r] of [[H - 17, 9.6], [H - 12.6, 9]]) {
      add('nus_white', lathe([[r - 1, h], [r, h + 0.2], [r, h + 1.3], [r - 1, h + 1.5]], 20));
      add('dark', cyl(r - 0.7, r - 0.7, 3, 20).translate(0, h + 1.5, 0));
    }
    add('tcabx', cyl(7, 8.4, 4.4, 20).translate(0, H - 7.6, 0));
    add('nus_white', lathe([[8.8, H - 3.2], [9, H - 2.2], [0, H - 1.4]], 20));
    add('nus_grey', cyl(0.3, 0.2, 7, 6).translate(0, H - 1.5, 0));
  } else {
    // Daxing, 81 m: a slim pale shaft opening like a flower to the glazed cab
    add('nus_white', lathe([[4.4, 0], [3.6, H * 0.35], [3.5, H * 0.62], [4.4, H - 21], [7, H - 13], [9.2, H - 9]], 24));
    for (let k = 0; k < 8; k++) {
      const t = (k / 8) * Math.PI * 2;
      add('nus_grey', box(0.35, H - 20, 0.5).translate(Math.cos(t) * 4.1, 0, Math.sin(t) * 4.1));
    }
    add('dark', cyl(8.7, 9.1, 1.6, 24).translate(0, H - 11, 0));
    add('tcabx', cyl(8.2, 9.4, 5, 24).translate(0, H - 9, 0));
    add('nus_white', lathe([[9.8, H - 4], [10, H - 3], [0, H - 1.8]], 24));
    add('nus_grey', cyl(0.25, 0.25, 6, 6).translate(0, H - 2, 0));
    add('nus_white', box(26, 7, 18).translate(0, 0, 0));
  }
  return out;
}
const uvBox = (x, y, z, h) => {
  const M = new Mesh();
  M.wall([[-x / 2, -z / 2], [x / 2, -z / 2], [x / 2, z / 2], [-x / 2, z / 2]], h, h + y, -1, true);
  return M.geo();
};

// a car park with rows of solar roofs: decks with parapets, the rows cut to the outline (PKX north of the terminal, BKK)
function carpark(pts, H, dir) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), P = open(pts), n = Math.max(1, Math.round(H / 3.4));
  add('dark', walls(P, 0, H - 0.4, 1));
  for (let k = 1; k <= n; k++) add('nus_white', walls(P, (H * k) / n - 0.9, (H * k) / n + 0.25));
  add('nus_grey', lid(P, H));
  let u = dir;
  if (!u) {
    let b = 0;
    P.forEach((p, i) => {
      const d = sub(P[(i + 1) % P.length], p), l = len(d);
      if (l > b) [b, u] = [l, [d[0] / l, d[1] / l]];
    });
  }
  const v = [-u[1], u[0]], Q = P.map((p) => [p[0] * u[0] + p[1] * u[1], p[0] * v[0] + p[1] * v[1]]), lo = Math.min(...Q.map((q) => q[1])), hi = Math.max(...Q.map((q) => q[1])), g = [];
  for (let y = lo + 7; y < hi - 4; y += 15) {
    const X = [];
    for (let i = 0; i < Q.length; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length];
      if ((a[1] > y) !== (b[1] > y)) X.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
    }
    X.sort((p, q) => p - q);
    for (let i = 0; i + 1 < X.length; i += 2) {
      const a = X[i] + 6, b = X[i + 1] - 6, w = (s, t, h) => [u[0] * s + v[0] * t, h, u[1] * s + v[1] * t];
      if (b - a > 8) quad(g, w(a, y - 4.5, H + 3), w(b, y - 4.5, H + 3), w(b, y + 4.5, H + 4), w(a, y + 4.5, H + 4));
    }
  }
  if (g.length) add('nus_panel', tris(g));
  return out;
}

// the fixed walkway from a bridge's round head to the terminal's own wall, where the map's outline ends short of it
export function fixedLink(root, W) {
  let m = null;
  for (const P of W)
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((root[0] - a[0]) * dx + (root[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const q = [a[0] + dx * t, a[1] + dz * t], d = len(sub(root, q));
      if (!m || d < m.d) m = { d, q };
    }
  if (!m || m.d < 1 || m.d > 85 || W.some((P) => inside(root, P))) return null;
  const u = sub(m.q, root).map((v) => v / m.d), l = m.d + 5, F = { c: [root[0] + (u[0] * l) / 2, root[1] + (u[1] * l) / 2], u }, posts = [];
  for (let s = 8; s < m.d - 2; s += 16) for (const z of [-1.4, 1.4]) posts.push(put(box(0.6, 4.2, 0.6), F, s - l / 2, z));
  return { white: [put(box(l, 0.9, 3.8), F, 0, 0, 4), put(box(l, 0.8, 3.9), F, 0, 0, 7), ...posts], glass: [put(box(l, 2.1, 3.6), F, 0, 0, 4.9)] };
}

export function buildFar(ap, bd) {
  const st = bd.style;
  if (isHk(st)) return buildHk(ap, bd);
  if (st === 'ft-starfish') return daxing(ap);
  if (st === 'ft-bkk') return bangkok(ap);
  if (st === 'ft-sat') return satellite(ap);
  if (st === 'fp-carpark') return { parts: carpark(bd.pts, (bd.roof && bd.roof.heightM) || 10) };
  return dubai(ap, bd);
}

// ---------------- materials ----------------
const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const hash = (i, j) => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
// a repeating texture `m` metres wide and high; paint(ctx, size)
function tile(m, size, paint, m2 = m) {
  const c = canvas(size, size);
  paint(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / m, 1 / m2);
  t.anisotropy = 8;
  return t;
}
const grid = (x, S, nx, ny, color, w = 2, h = w) => {
  x.fillStyle = color;
  for (let i = 0; i < nx; i++) x.fillRect((i * S) / nx, 0, w, S);
  for (let i = 0; i < ny; i++) x.fillRect(0, (i * S) / ny, S, h);
};
// panes in a grid, each its own shade; night: the same panes, some of them lit
const panes = (x, S, nx, ny, shade) => {
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      x.fillStyle = shade(hash(i, j), i, j);
      x.fillRect((i * S) / nx, (j * S) / ny, S / nx + 1, S / ny + 1);
    }
};
const rgb = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;
// the lights are low on purpose: about a third of the panes, warm, none of them white
const lit = (h, i, j, k = 0.45) => {
  const on = hash(i * 3 + 1, j * 5 + 2) < k ? 0.5 + 0.5 * h : 0.24;
  return rgb(255 * on, 214 * on, 150 * on);
};

// materials of the ft_ parts that are used; nightMats entries [material, emissive colour at night]
export function farMaterials(B, lam, nightMats) {
  const M = {}, D = { side: THREE.DoubleSide }, has = (k) => B[k] && B[k].length;
  const skinOf = (k, map, night, color) => {
    M[k] = lam(0xffffff, { map, ...D, ...(night ? { emissiveMap: night } : {}) });
    if (color) nightMats.push([M[k], new THREE.Color(color)]);
  };
  if (has('ft_bronze')) // long standing seams with cross joints, a little uneven like the real sheets
    skinOf('ft_bronze', tile(24, 256, (x, S) => {
      panes(x, S, 8, 4, (h) => rgb(150 + h * 11, 98 + h * 9, 64 + h * 7));
      grid(x, S, 8, 4, 'rgba(70,36,16,0.35)', 2, 1);
    }));
  if (has('ft_curtain')) {
    // dark glass, close pale fins, a floor line every 4.5 m
    const P = (night) => (x, S) => {
      panes(x, S, 8, 4, night ? (h, i, j) => lit(h, i, j, 0.5) : (h) => rgb(58 + h * 26, 76 + h * 28, 88 + h * 30));
      grid(x, S, 16, 4, night ? '#0c0a08' : '#a9b1b5', 5, 9);
    };
    skinOf('ft_curtain', tile(18, 512, P(false)), tile(18, 512, P(true)), 0x8a7048);
  }
  if (has('ft_roofglass')) {
    const P = (night) => (x, S) => {
      panes(x, S, 4, 4, night ? (h) => rgb(120 + h * 60, 128 + h * 50, 120 + h * 40) : (h) => rgb(62 + h * 22, 92 + h * 26, 102 + h * 28));
      grid(x, S, 4, 4, night ? '#101010' : '#8fa0a4', 5);
    };
    skinOf('ft_roofglass', tile(10, 256, P(false)), tile(10, 256, P(true)), 0x3d3a2c);
  }
  if (has('ft_star')) {
    // one picture: white lattice curving from the middle to the six points
    const P = (night) => (x, S) => {
      x.fillStyle = night ? '#6a624c' : '#54757c';
      x.fillRect(0, 0, S, S);
      x.strokeStyle = night ? '#16140f' : '#eef0ea';
      x.lineWidth = S / 130;
      const c = S / 2, R = S * 0.52;
      for (const sg of [-1, 1])
        for (let k = 0; k < 24; k++) {
          x.beginPath();
          for (let i = 0; i <= 24; i++) {
            const t = i / 24, r = R * (0.12 + 0.88 * t), a = (k / 24) * Math.PI * 2 + sg * 0.95 * (1 - t) ** 1.4;
            x.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
          }
          x.stroke();
        }
      for (const r of [0.14, 0.34, 0.58, 0.8]) {
        x.beginPath();
        x.arc(c, c, R * r, 0, Math.PI * 2);
        x.stroke();
      }
    };
    const T = [false, true].map((n) => {
      const t = tile(1, 1024, P(n));
      return t;
    });
    skinOf('ft_star', T[0], T[1], 0x5a4c30);
  }
  if (has('ft_silver'))
    skinOf('ft_silver', tile(20, 256, (x, S) => {
      panes(x, S, 5, 2, (h) => rgb(160 + h * 10, 174 + h * 9, 177 + h * 9));
      grid(x, S, 20, 2, 'rgba(90,108,112,0.30)', 1, 2);
    }));
  if (has('ft_aerofoil')) {
    // blue-grey glass in 5 m bays, white ties crossing in front of it
    const P = (night) => (x, S) => {
      panes(x, S, 8, 8, night ? (h, i, j) => lit(h, i, j, 0.55) : (h) => rgb(54 + h * 26, 92 + h * 28, 108 + h * 30));
      grid(x, S, 4, 8, night ? '#0c0a08' : '#c9d3d5', 5, 3);
      x.strokeStyle = night ? 'rgba(10,8,6,0.9)' : 'rgba(228,234,235,0.75)';
      x.lineWidth = 3;
      for (const [a, b] of [[0, 1], [1, 0]]) {
        x.beginPath();
        x.moveTo(0, a * S);
        x.lineTo(S, b * S);
        x.stroke();
      }
    };
    skinOf('ft_aerofoil', tile(20, 512, P(false)), tile(20, 512, P(true)), 0x7f6a48);
  }
  if (has('ft_band')) {
    const P = (night) => (x, S) => {
      x.fillStyle = night ? '#0a0806' : '#cfc7b3';
      x.fillRect(0, 0, S, S);
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 2; j++) {
          const h = hash(i, j);
          x.fillStyle = night ? lit(h, i, j, 0.5) : rgb(60 + h * 20, 78 + h * 22, 90 + h * 22);
          x.fillRect((i * S) / 6 + 5, (j * S) / 2 + S * 0.13, S / 6 - 10, S * 0.27);
        }
    };
    skinOf('ft_band', tile(18, 256, P(false), 8.6), tile(18, 256, P(true), 8.6), 0x7a6444);
  }
  if (has('ft_sand'))
    skinOf('ft_sand', tile(24, 256, (x, S) => {
      panes(x, S, 4, 4, (h) => rgb(205 + h * 14, 194 + h * 13, 168 + h * 13));
      grid(x, S, 4, 4, 'rgba(120,108,84,0.35)', 2);
    }));
  if (has('ft_lattice')) {
    // dark glass under a net of pale steel
    const P = (night) => (x, S) => {
      panes(x, S, 4, 4, night ? (h, i, j) => lit(h, i, j, 0.5) : (h) => rgb(40 + h * 20, 56 + h * 24, 66 + h * 26));
      grid(x, S, 2, 4, night ? '#0a0806' : '#77848a', 4);
      x.strokeStyle = night ? '#0a0806' : '#aeb8bc';
      x.lineWidth = 6;
      for (const o of [-1, 0, 1])
        for (const s of [-1, 1]) {
          x.beginPath();
          x.moveTo(o * S + (s < 0 ? S : 0), 0);
          x.lineTo(o * S + (s < 0 ? 0 : S), S);
          x.stroke();
        }
    };
    skinOf('ft_lattice', tile(13.5, 512, P(false)), tile(13.5, 512, P(true)), 0x77633f);
  }
  if (has('ft_hall')) {
    const P = (night) => (x, S) => {
      panes(x, S, 6, 6, night ? (h, i, j) => lit(h, i, j, 0.6) : (h) => rgb(66 + h * 26, 90 + h * 28, 100 + h * 30));
      grid(x, S, 6, 6, night ? '#0a0806' : '#b8c0c3', 5);
    };
    skinOf('ft_hall', tile(18, 512, P(false)), tile(18, 512, P(true)), 0x86704a);
  }
  if (has('ft_fabric')) {
    // white cloth, lit from inside at night: a faint cool glow
    M.ft_fabric = lam(0xf4f4ef, D);
    nightMats.push([M.ft_fabric, new THREE.Color(0x23292e)]);
  }
  if (has('ft_cream')) M.ft_cream = lam(0xece8da, D);
  if (has('ft_tiles'))
    skinOf('ft_tiles', tile(27, 256, (x, S) => {
      panes(x, S, 3, 3, (h) => rgb(205 + h * 10, 192 + h * 10, 172 + h * 10));
      grid(x, S, 3, 3, 'rgba(96,84,66,0.55)', 3);
      grid(x, S, 12, 12, 'rgba(110,98,80,0.22)', 1);
    }));
  if (has('ft_louvre'))
    skinOf('ft_louvre', tile(9, 128, (x, S) => {
      x.fillStyle = '#454a4e';
      x.fillRect(0, 0, S, S);
      x.fillStyle = '#878d90';
      for (let i = 0; i < 3; i++) x.fillRect((i * S) / 3, 0, S / 9, S);
    }));
  if (has('ft_truss')) {
    // the underside: pale steel trusses over a dark ceiling, some light through it at night
    const P = (night) => (x, S) => {
      x.fillStyle = night ? '#4a4030' : '#737c80';
      x.fillRect(0, 0, S, S);
      grid(x, S, 3, 3, night ? '#15120d' : '#c3cacc', 8);
      x.strokeStyle = night ? '#15120d' : '#aab3b6';
      x.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        x.beginPath();
        x.moveTo((i * S) / 3, 0);
        x.lineTo(((i + 1) * S) / 3, S / 3);
        x.lineTo((i * S) / 3, (2 * S) / 3);
        x.lineTo(((i + 1) * S) / 3, S);
        x.stroke();
      }
    };
    skinOf('ft_truss', tile(27, 256, P(false)), tile(27, 256, P(true)), 0x3a3222);
  }
  if (has('tcabx')) {
    M.tcabx = lam(0x2c4048, D);
    nightMats.push([M.tcabx, new THREE.Color(0x24383e)]);
  }
  return M;
}

// shared with src/hk-terminals.js
export { Mesh, surface, hallBox, open as openRing, uvBox, lathe };
