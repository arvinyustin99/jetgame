import * as THREE from 'three';

// buildings of the airports traced from the map (SUB, KJT, DPS, LOP; data/airports/v2/<ICAO>.structures.json,
// written by tools/osm-airports.mjs). A terminal is put together from simple parts, each with its own footprint, so the
// shape follows the real roofs: a glazed body (nus-body), then hip roofs (nus-hip: Javanese / Balinese tiles), flat
// slabs, barrels, waves, the shell ribs of Kertajati, canopies and gable sheds on it. Footprints are [a, b] in the
// airport's local frame; geometry comes back in that frame (x = a, z = b, y = height above the field).
// A four-point footprint has its own frame: u along its first edge, v along its second.
// Result: { part: [geometry] }; parts wall, glass, metal, hdoor, dark and the coloured roofs nus_<colour> (NUS_COLORS).

export const NUS_COLORS = {
  tile: '#a4573a',
  tan: '#bd8a5c',
  cream: '#d8d0b8',
  white: '#d9dad6',
  grey: '#a7adb1',
  thatch: '#6a5945',
  red: '#a83f30',
  concrete: '#bdbab1',
  rose: '#c9aba0',
  panel: '#2c3446',
  leaf: '#3d6b34',
  blue: '#4f8fc4',
  black: '#24262a',
  slate: '#41464e', // PDG's old and new gonjong roofs, the timber under them
  brown: '#4d342b',
  timber: '#7a5a42',
  asphalt: '#55585b',
  louvre: '#a9b6bd', // SIN
  bronze: '#8a7358',
  yellow: '#d9cf8f',
  teal: '#4a8a88',
  moss: '#7b8565',
  alu: '#7f878d',
  glass: '#a9c9d3'
}; // rose, panel, leaf (KUL)

export const box = (lx, hy, lz) => new THREE.BoxGeometry(lx, hy, lz).translate(0, hy / 2, 0);
export function frame(pts) {
  const [p, q, r, s] = pts, c = [(p[0] + q[0] + r[0] + s[0]) / 4, (p[1] + q[1] + r[1] + s[1]) / 4];
  const lu = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, lv = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
  const u = [(q[0] - p[0]) / lu, (q[1] - p[1]) / lu], n = [-u[1], u[0]];
  const flip = (r[0] - q[0]) * n[0] + (r[1] - q[1]) * n[1] < 0; // v lies to the left of u: mirrored, so u runs the other way
  return { c, u: flip ? [-u[0], -u[1]] : u, hu: lu / 2, hv: lv / 2, flip };
}
// a geometry in x (u), z (v), y up → the footprint's frame
export const put = (g, F, du = 0, dv = 0, h = 0) => {
  const { c, u } = F;
  return g.applyMatrix4(new THREE.Matrix4().makeTranslation(
    c[0] + u[0] * du - u[1] * dv,
    h,
    c[1] + u[1] * du + u[0] * dv
  )
    .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(-u[1], u[0]))));
};
export const tris = (pos) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
};
export const quad = (o, a, b, c, d) => o.push(...a, ...b, ...c, ...a, ...c, ...d);

// upright walls round a polygon from h0 to h1 (outward faces) and its flat lid at h
export function walls(P, h0, h1, inset = 0) {
  let A = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    A += p[0] * q[1] - q[0] * p[1];
  }
  const R = A > 0 ? P : [...P].reverse(), pos = [], n = R.length, S = [];
  for (let i = 0; i < n; i++) {
    // inset corners (mitred)
    if (!inset) {
      S.push(R[i]);
      continue;
    }
    const p = R[(i + n - 1) % n], q = R[i], r = R[(i + 1) % n], nl = (a, b) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    };
    const m = nl(p, q), k = nl(q, r), d = Math.max(0.4, 1 + m[0] * k[0] + m[1] * k[1]);
    S.push([q[0] + ((m[0] + k[0]) / d) * inset, q[1] + ((m[1] + k[1]) / d) * inset]);
  }
  for (let i = 0; i < n; i++) {
    const p = S[i], q = S[(i + 1) % n];
    quad(pos, [p[0], h0, p[1]], [p[0], h1, p[1]], [q[0], h1, q[1]], [q[0], h0, q[1]]);
  }
  return tris(pos);
}
export function lid(P, h) {
  const tri = THREE.ShapeUtils.triangulateShape(P.map(([a, b]) => new THREE.Vector2(a, b)), []), pos = [];
  for (const t of tri) {
    const [p, q, r] = t.map((k) => P[k]);
    const up = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0;
    for (const k of up ? [p, q, r] : [p, r, q]) pos.push(k[0], h, k[1]);
  }
  return tris(pos);
}
// hip roof over lu × lv (ridge along the longer side)
function hip(lu, lv, rise) {
  const x = lu / 2,
    z = lv / 2,
    long = lu >= lv,
    rg = Math.max(0, Math.abs(lu - lv) / 2 + 0.1 * Math.min(lu, lv)),
    pos = [];
  const a = [-x, 0, -z],
    b = [x, 0, -z],
    c = [x, 0, z],
    d = [-x, 0, z],
    e = long ? [-rg, rise, 0] : [0, rise, -rg],
    f = long ? [rg, rise, 0] : [0, rise, rg];
  if (long) {
    quad(pos, d, c, f, e);
    quad(pos, b, a, e, f);
    pos.push(...c, ...b, ...f, ...a, ...d, ...e);
  }
  else {
    quad(pos, a, d, f, e);
    quad(pos, c, b, e, f);
    pos.push(...b, ...a, ...e, ...d, ...c, ...f);
  }
  quad(pos, a, b, c, d); // the soffit
  return tris(pos);
}
function gable(lu, lv, rise) {
  const long = lu >= lv, x = (long ? lu : lv) / 2, z = (long ? lv : lu) / 2, pos = [];
  quad(pos, [-x, 0, z], [x, 0, z], [x, rise, 0], [-x, rise, 0]);
  quad(pos, [x, 0, -z], [-x, 0, -z], [-x, rise, 0], [x, rise, 0]);
  pos.push(x, 0, z, x, 0, -z, x, rise, 0, -x, 0, -z, -x, 0, z, -x, rise, 0);
  const g = tris(pos);
  return long ? g : g.rotateY(Math.PI / 2);
}
// a roof extruded along `axis` ('s' = u, 'c' = v) with the profile y(t), t 0 … 1 across
function extrude(lu, lv, axis, y, seg = 14) {
  const len = axis === 's' ? lu : lv,
    w = axis === 's' ? lv : lu,
    pos = [],
    N = (k) => [(k / seg - 0.5) * w, y(k / seg)];
  for (let k = 0; k < seg; k++) {
    const [z0, y0] = N(k), [z1, y1] = N(k + 1);
    quad(pos, [-len / 2, y0, z0], [-len / 2, y1, z1], [len / 2, y1, z1], [len / 2, y0, z0]);
    quad(pos, [len / 2, 0, z0], [len / 2, y0, z0], [len / 2, y1, z1], [len / 2, 0, z1]);
    quad(pos, [-len / 2, 0, z1], [-len / 2, y1, z1], [-len / 2, y0, z0], [-len / 2, 0, z0]);
  }
  const g = tris(pos);
  return axis === 's' ? g : g.rotateY(Math.PI / 2);
}
// Kertajati's roof ribs: a long half-round shell, tall and blunt at the apron end (u = -1), low and thin at the far end
function shell(lu, lv, rise) {
  const pos = [], NT = 14, NA = 8, P = (i, j) => {
    const t = i / NT,
      a = (j / NA) * Math.PI,
      front = Math.min(1, Math.sqrt(Math.max(0, t) / 0.14)),
      tail = t < 0.3 ? 1 : 1 - 0.72 * ((t - 0.3) / 0.7) ** 0.8;
    const w = (lv / 2) * front * tail,
      h = rise * (0.35 + 0.65 * front) * (front < 1 ? front : 1) * (t < 0.3 ? 1 : 1 - 0.78 * ((t - 0.3) / 0.7) ** 0.75);
    return [(t - 0.5) * lu, Math.sin(a) * h, -Math.cos(a) * w];
  };
  for (let i = 0; i < NT; i++)
    for (let j = 0; j < NA; j++) quad(pos, P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j));
  return tris(pos);
}

export function buildNus(pts, style, R = {}) {
  const out = {}, add = (k, g) => {
    (out[k] ||= []).push(g);
  }, H = R.heightM || 8, base = R.baseM || 0, col = (d) => `nus_${NUS_COLORS[R.color] ? R.color : d}`;
  if (style === 'nus-body') {
    if (R.glass) {
      // plinth, glass, deep fascia; thin white piers every ~9 m
      const top = Math.max(H - 1.6, 3);
      add('wall', walls(pts, 0, 1.3));
      add('glass', walls(pts, 1.3, top, 0.35));
      add('wall', walls(pts, top, H + 0.5));
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i],
          q = pts[(i + 1) % pts.length],
          L = Math.hypot(q[0] - p[0], q[1] - p[1]),
          n = Math.round(L / 9);
        const F = { c: [0, 0], u: [(q[0] - p[0]) / L, (q[1] - p[1]) / L] };
        for (let k = 0; k <= n; k++)
          add(
            'wall',
            put(box(0.55, top, 0.55), {
              c: [p[0] + ((q[0] - p[0]) * k) / Math.max(1, n), p[1] + ((q[1] - p[1]) * k) / Math.max(1, n)],
              u: F.u
            })
          );
      }
    } else {
      // plain walls with window bands
      add('wall', walls(pts, 0, H));
      const fl = Math.max(1, Math.round(H / 3.6));
      for (let f = 0; f < fl; f++) {
        const h0 = (f + 0.4) * (H / fl);
        add('glass', walls(pts, h0, h0 + (H / fl) * 0.36, -0.08));
      }
      if (R.doors) add('hdoor', walls(pts, 0.2, Math.min(5, H * 0.5), -0.12));
    }
    add(col('concrete'), lid(pts, H + (R.glass ? 0.3 : 0)));
    return out;
  }
  const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2;
  if (style === 'nus-tank') {
    const r = Math.min(F.hu, F.hv);
    add('nus_white', put(new THREE.CylinderGeometry(r, r, H, 20).translate(0, H / 2, 0), F));
    return out;
  }
  if (style === 'nus-skybridge') {
    // KLIA2: a glazed bridge high over two taxiways, a white roof and floor, pylons at the ends and beside the taxiways' middle
    add('nus_white', put(box(lu, 1.4, lv), F, 0, 0, base));
    add('glass', put(box(lu, H - 2.6, lv - 1), F, 0, 0, base + 1.4));
    add('nus_white', put(box(lu, 1.2, lv + 1.5), F, 0, 0, base + H - 1.2));
    for (const du of [-0.5, 0, 0.5])
      for (const dv of [-0.3, 0.3])
        add('nus_concrete', put(box(du ? 3 : 2.2, base, 2.2), F, du * (lu - 4), dv * lv));
    return out;
  }
  if (style === 'nus-tower') {
    // a control tower: tapered shaft, a wide drum, the cab and a mast
    const r = Math.min(F.hu, F.hv),
      k = Math.min(1, H / 90),
      cy = (r0, r1, h, y) =>
        put(new THREE.CylinderGeometry(r0, r1, h, 20).translate(0, h / 2, 0), F, 0, 0, y);
    add('wall', cy(r * 0.42, r * 0.62, H * 0.86, 0));
    add('nus_white', cy(r * 1.15, r * 0.5, H * 0.05, H * 0.8));
    add('nus_white', cy(r * 1.15, r * 1.15, 3.2 * k + 1, H * 0.85));
    add('glass', cy(r * 1.05, r * 0.85, 4.2, H * 0.85 + 3.2 * k + 1));
    add('nus_white', cy(r * 0.7, r * 1.12, 2.4, H * 0.85 + 3.2 * k + 5.2));
    add('metal', cy(0.25, 0.4, Math.max(4, H - (H * 0.85 + 3.2 * k + 7.6)), H * 0.85 + 3.2 * k + 7.6));
    return out;
  }
  if (style === 'nus-cars') {
    // a car park: rows of parked cars, two rows back to back, about three bays in four taken
    const paint = [0xe4e6e6, 0xe4e6e6, 0x9aa0a4, 0x1c1e20, 0x6d7276, 0x8c2420, 0x2f4d74], h2 = (i, j) => {
      const x = Math.sin(i * 127.1 + j * 311.7 + F.c[0]) * 43758.5;
      return x - Math.floor(x);
    };
    for (let j = 0, v = -F.hv + 3; v < F.hv - 2; j++, v += j % 2 ? 5.4 : 11.6)
      for (let i = 0, x = -F.hu + 2; x < F.hu - 1; i++, x += 2.7) {
        const r = h2(i, j);
        if (r > 0.74 || i % 14 === 13) continue;
        (out.cars ||= []).push([
          F.c[0] + F.u[0] * x - F.u[1] * v,
          F.c[1] + F.u[1] * x + F.u[0] * v,
          Math.atan2(-F.u[1], F.u[0]),
          paint[Math.floor((r / 0.74) * paint.length)]
        ]); // drawn by src/woods.js buildCars
      }
    return out;
  }
  if (style === 'nus-flat') {
    add(col('white'), put(box(lu, H, lv), F, 0, 0, base));
    return out;
  }
  if (style === 'nus-canopy') {
    add(col('white'), put(box(lu, 0.9, lv), F, 0, 0, H - 0.9));
    const n = Math.max(1, Math.round(lu / 15));
    for (let i = 0; i <= n; i++)
      for (const sv of [-1, 1])
        add('metal', put(box(0.6, H - 0.9, 0.6), F, (i / n - 0.5) * (lu - 2), sv * (F.hv - 1)));
    return out;
  }
  if (style === 'nus-dome') {
    // a mosque-like dome on a drum with a finial (Banda Aceh)
    const r = Math.min(F.hu, F.hv),
      g = new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(
        1,
        (H * 0.72) / r,
        1
      ).translate(
        0,
        H * 0.32,
        0
      );
    add(
      'nus_white',
      put(
        new THREE.CylinderGeometry(r * 0.96, r * 0.96, H * 0.3, 20).translate(0, H * 0.15, 0),
        F,
        0,
        0,
        base
      )
    );
    add(col('black'), put(g, F, 0, 0, base));
    add(
      'metal',
      put(new THREE.CylinderGeometry(0.08, 0.3, H * 0.3, 6).translate(0, H * 1.17, 0), F, 0, 0, base)
    );
    return out;
  }
  if (style === 'nus-hip') {
    const o = (R.over || 0.8) * 2;
    add(col('tile'), put(hip(lu + o, lv + o, H), F, 0, 0, base));
    if (R.body) add('wall', put(box(lu - 1, base, lv - 1), F));
    if (R.posts)
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          add('metal', put(box(0.7, base, 0.7), F, i * (F.hu - 1), j * (F.hv - 1)));
    return out;
  }
  if (style === 'nus-wave') {
    const n = R.waves || 4;
    add(
      col('white'),
      put(
        extrude(
          lu,
          lv,
          R.axis === 'c' ? 's' : 'c',
          (t) => 1.2 + (H - 1.2) * Math.abs(Math.sin(t * n * Math.PI)) ** 0.7,
          Math.round(n * 9)
        ),
        F,
        0,
        0,
        base
      )
    );
    return out;
  }
  if (style === 'nus-shell') {
    const g = shell(lu, lv, H);
    if (F.flip) g.rotateY(Math.PI);
    add(col('white'), put(g, F, 0, 0, base));
    const eye = new THREE.SphereGeometry(1, 12, 6).scale(8, 1.2, 3.2);
    add('glass', put(eye, F, (F.flip ? 1 : -1) * lu * 0.24, 0, base + H * 0.96));
    return out;
  }
  if (style === 'nus-barrel') {
    const ax = R.axis === 'c' ? 'c' : 's';
    add(
      col('white'),
      put(
        extrude(lu, lv, ax, (t) => 0.4 + (H - 0.4) * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) ** 1.1),
        F,
        0,
        0,
        base
      )
    );
    if (R.body) {
      add('wall', put(box(lu - 0.6, base, lv - 0.6), F));
      if (R.doors)
        for (const s of [-1, 1])
          add(
            'hdoor',
            put(
              ax === 'c' ? box(lu * 0.88, base * 0.9, 0.5) : box(0.5, base * 0.9, lv * 0.88),
              F,
              ax === 'c' ? 0 : s * F.hu,
              ax === 'c' ? s * F.hv : 0
            )
          );
    }
    return out;
  }
  // nus-gable (sheds, warehouses, offices) and nus-hiphouse (offices and houses under tiles)
  const m = Math.min(lu, lv), long = lu >= lv, L = long ? lu : lv;
  add('wall', put(box(lu, H, lv), F));
  if (style === 'nus-hiphouse')
    add(col('tile'), put(hip(lu + 2, lv + 2, Math.min(7, m * 0.24)), F, 0, 0, H));
  else add(col('grey'), put(gable(lu + 1.2, lv + 1.2, Math.min(5, m * 0.11 + 0.6)), F, 0, 0, H));
  if (R.doors) {
    // roller doors along both long sides
    const n = Math.max(1, Math.round(L / 13));
    for (let i = 0; i < n; i++)
      for (const s of [-1, 1]) {
        const o = ((i + 0.5) / n - 0.5) * L;
        add(
          'hdoor',
          long
            ? put(box(6.5, Math.min(5.5, H * 0.65), 0.3), F, o, s * F.hv)
            : put(box(0.3, Math.min(5.5, H * 0.65), 6.5), F, s * F.hu, o)
        );
      }
  } else {
    const fl = Math.max(1, Math.round(H / 3.6));
    for (let f = 0; f < fl; f++)
      add('glass', put(box(lu + 0.16, (H / fl) * 0.34, lv + 0.16), F, 0, 0, (f + 0.42) * (H / fl)));
  }
  return out;
}
