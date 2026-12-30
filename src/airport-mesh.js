import * as THREE from 'three';
import { buildNus, NUS_COLORS } from './nusantara-buildings.js';
import { buildLandmark, isLandmark, SOFFITS } from './landmark-buildings.js';
import { buildFar, buildFarTower, fixedLink, farMaterials, isFarStyle } from './far-terminals.js';
import { buildWoods, buildCars } from './woods.js';
import { buildTrench } from './trench.js';
import { DEG } from './util.js';
import { APPROACH_LIGHTS } from './approach-lights.js';
import { STAND } from './layouts.js';
import { buildJoglo, JOGLO_COLORS } from './joglo.js';
import { PROPS_ONLY } from './config.js';
import { dropHiddenFaces } from './hidden-faces.js';
import { buildJetBridges, JETBRIDGE_COLORS } from './jetbridge.js';
import { TAXI_WIDEN } from './airport.js';
import { layEdgeLights, layCentreLights } from './taxi-lights.js';
import { bridgeGaps, pavedOutline, rounded, taxiLines } from './taxi-lines.js';
import { farAt } from './geo.js';
import { buildChangiTerminal, buildChangiTower, buildJewel, jewelTexture } from './changi.js';
import { buildPlacards } from './taxi-placards.js';
import { buildTerminal3, t3GlassTexture } from './terminal3.js';
import { buildWingTerminal } from './terminal-wing.js';
import { buildBdoTerminal, buildHangar, buildShed } from './bdo-buildings.js';
import { buildKnoTerminal } from './kno-terminal.js';
import { buildFoldedTerminal, buildWaveTerminal, buildOpenHangar } from './upg-buildings.js';
import { buildPenTerminal, buildPenCarPark, buildPenBlock, buildPenCanopy } from './pen-buildings.js';

// Airport visuals from the real layout (airport.js + layouts.js): every runway with painted markings,
// the taxiway network, aprons, stand markings, terminals in the airport's own architecture, tower, lights.
// Geometry is local to the airport origin (positions reach ±800 km in the world) and merged by material,
// so a whole airport is about 25 draw calls.

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function dotTexture() {
  const c = canvas(64, 64), x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
let DOT = null;

// Runway texture (128 × 4096; ≈ 0.5 m across, ≈ 1 m along): threshold stripes, designators, touchdown zone,
// aiming points, centreline, edge lines, tyre marks.
// opt.concrete: a pale concrete runway (joints every 5 m) · opt.disp: [m, m] displaced landing threshold per end (white
// arrows on the pavement before it, Dubai)
function paintRunway(rw, dark, opt = {}) {
  const W = rw.wid, L = rw.len, W2 = W / 2, L2 = L / 2;
  const cw = 128, ch = 4096;
  const c = canvas(cw, ch), x = c.getContext('2d');
  const sx = cw / W, sy = ch / L;
  // graph aerodromes: runway asphalt darker than the taxiways. both lighter (were #222427 / #3b3d40), so the
  // aircraft's shadow and the tyre marks read on it
  const con = !!opt.concrete, disp = opt.disp || [0, 0];
  x.fillStyle = con ? '#8b8a84' : dark ? '#4a4d51' : '#5c5f63';
  x.fillRect(0, 0, cw, ch);
  for (let i = 0; i < 3500; i++) {
    const v = (con ? 128 : dark ? 66 : 84) + Math.random() * 18;
    x.fillStyle = `rgba(${v},${v},${v + 3},0.35)`;
    x.fillRect(Math.random() * cw, Math.random() * ch, 1 + Math.random() * 2, 2 + Math.random() * 6);
  }
  const R = (b0, a0, b1, a1, color) => {
    x.fillStyle = color;
    const X0 = (Math.min(b0, b1) + W2) * sx, X1 = (Math.max(b0, b1) + W2) * sx;
    const Y0 = (L2 - Math.max(a0, a1)) * sy, Y1 = (L2 - Math.min(a0, a1)) * sy;
    x.fillRect(X0, Y0, Math.max(1, X1 - X0), Math.max(1, Y1 - Y0));
  };
  const white = con ? '#f7f8f8' : '#e9ecef';
  if (con) {
    for (let a = -L2; a < L2; a += 5) R(-W2, a, W2, a + 0.12, 'rgba(60,60,58,0.16)');
    for (let b = -W2 + 5; b < W2; b += 5) R(b - 0.05, -L2, b + 0.05, L2, 'rgba(60,60,58,0.28)');
    // the wheel paths are grey with rubber and oil
    for (const s of [-1, 1]) for (const w of [1.2, 2.6, 4.2]) R(s * 5.5 - w, -L2, s * 5.5 + w, L2, 'rgba(48,48,48,0.07)');
  }
  for (const sg of [1, -1]) {
    const thrA = -sg * (L2 - disp[sg === 1 ? 0 : 1]);
    for (let i = 0; i < 60; i++) {
      const a = thrA + sg * (250 + Math.random() * 600);
      const b = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 5);
      R(b - 0.4, a, b + 0.4, a + sg * (20 + Math.random() * 60), 'rgba(20,20,20,0.35)');
    }
  }
  R(-W2 + 0.6, -L2, -W2 + 1.5, L2, white);
  R(W2 - 1.5, -L2, W2 - 0.6, L2, white);
  for (const dir of [0, 1]) {
    const sg = dir ? -1 : 1, thrA = -sg * (L2 - disp[dir]);
    const A = (d) => thrA + sg * d;
    if (disp[dir]) {
      // the pavement before a displaced threshold: arrows along the centre line, arrow heads at the bar
      const tri = (b, a, w, l) => {
        x.fillStyle = white;
        x.beginPath();
        x.moveTo((b + W2) * sx, (L2 - a) * sy);
        x.lineTo((b - w + W2) * sx, (L2 - (a - sg * l)) * sy);
        x.lineTo((b + w + W2) * sx, (L2 - (a - sg * l)) * sy);
        x.fill();
      };
      for (let d = disp[dir] - 30; d > 60; d -= 60) {
        R(-0.45, A(-d), 0.45, A(-d + 26), white);
        tri(0, A(-d + 36), 2.6, 12);
      }
      for (let b = -W2 + 7; b <= W2 - 6; b += (W - 14) / 4) tri(b, A(-1), 2, 12);
    }
    const n = W >= 55 ? 8 : W >= 40 ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const b = 3.0 + i * ((W2 - 4) / n);
      R(b - 0.9, A(6), b + 0.9, A(36), white);
      R(-b - 0.9, A(6), -b + 0.9, A(36), white);
    }
    R(-W2 + 1.5, A(0.5), W2 - 1.5, A(2.5), white);
    x.save();
    x.translate(W2 * sx, (L2 - A(54)) * sy);
    x.scale(sx, sy);
    if (dir) x.rotate(Math.PI);
    x.fillStyle = white;
    x.font = `bold ${rw.idents[dir].length > 2 ? 11 : 13}px Arial, Helvetica, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.scale(1, 1.4);
    x.fillText(rw.idents[dir], 0, 0);
    x.restore();
    for (const [d, k] of [[150, 3], [300, 3], [600, 2], [750, 2], [900, 1]])
      for (const s of [1, -1])
        for (let q = 0; q < k; q++) {
          const b = s * (9 + q * 3);
          R(b - 0.9, A(d), b + 0.9, A(d + 22.5), white);
        }
    for (const s of [1, -1]) R(s * 9, A(400), s * 19, A(450), white);
  }
  for (let a = -L2 + disp[0] + 90; a < L2 - disp[1] - 90; a += 50) R(-0.45, a, 0.45, Math.min(a + 30, L2 - 90), white);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function signTexture(text, sub) {
  const c = canvas(1024, 128), x = c.getContext('2d');
  x.fillStyle = '#0d2238';
  x.fillRect(0, 0, 1024, 128);
  x.fillStyle = '#ffffff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  let fs = 74;
  x.font = `800 ${fs}px Arial, Helvetica, sans-serif`;
  while (x.measureText(text).width > 980 && fs > 30) {
    fs -= 4;
    x.font = `800 ${fs}px Arial, Helvetica, sans-serif`;
  }
  x.fillText(text, 512, sub ? 50 : 66);
  if (sub) {
    x.font = '600 30px Arial, Helvetica, sans-serif';
    x.fillStyle = '#ffd34a';
    x.fillText(sub, 512, 104);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// stand number atlas: N × N labels of S px
function standAtlas(stands, N = 8, S = 64) {
  const c = canvas(N * S, N * S), x = c.getContext('2d'), k = S / 64;
  x.fillStyle = '#111';
  x.fillRect(0, 0, N * S, N * S);
  stands.slice(0, N * N).forEach((s, i) => {
    const cx = (i % N) * S, cy = Math.floor(i / N) * S;
    x.fillStyle = '#ffd21f';
    x.fillRect(cx + 3 * k, cy + 3 * k, 58 * k, 58 * k);
    x.fillStyle = '#111';
    x.font = `bold ${(s.name.length > 2 ? 26 : 34) * k}px Arial, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(s.name, cx + 32 * k, cy + 34 * k);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Merge non-indexed copies of geometries (position, normal, uv).
function* mergeSlices(list, withUv = true) {
  // withUv false: no texture on it, a quarter less memory
  const geos = [];
  for (const g of list) {
    geos.push(g.index ? g.toNonIndexed() : g);
    if (geos.length % 300 === 0) yield 'merging';
  }
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3),
    nor = new Float32Array(n * 3),
    uv = withUv ? new Float32Array(n * 2) : null;
  let o = 0, k = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (uv && g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
    if (++k % 300 === 0) yield 'merging';
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
function merge(list, withUv = true) {
  // withUv false: no texture on it, a quarter less memory
  const it = mergeSlices(list, withUv);
  for (; ;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

// built in slices (a generator: src/airport-stream.js runs it a few milliseconds a frame), yielding between
// sections; every yield names the section that follows. Returns the airport's mesh record.
const SMALL = new Set(['jbwhite', 'jbdark', 'jbglass', 'roadline', 'fence']); // building parts hidden beyond src/airport-stream.js DETAIL
export function* airportBuilder(ap) {
  DOT = DOT || dotTexture();
  const grp = new THREE.Group();
  grp.name = 'airport-' + ap.id;
  grp.position.set(ap.x, 0, ap.z);
  const y = ap.elev;
  const look = ap.layout.look || {};
  const nightMats = [];
  // local airport frame → local world offsets (x, z relative to the airport origin)
  const W = (a, b) => ({ x: ap.fx * a + ap.rx * b, z: ap.fz * a + ap.rz * b });
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(ap.fx, 0, ap.fz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(ap.rx, 0, ap.rz)
  );
  // put a geometry built with x = along the runway, z = to the right, y = up (base at 0) at (a, b, h)
  const place = (g, a, b, h, rotY = 0) => {
    const p = W(a, b);
    const m = new THREE.Matrix4().makeTranslation(p.x, h, p.z).multiply(basis);
    if (rotY) m.multiply(new THREE.Matrix4().makeRotationY(rotY));
    return g.applyMatrix4(m);
  };
  const flat = (corners, h, uvs = [[0, 0], [0, 1], [1, 1], [1, 0]]) => {
    // ground quad from 4 [a, b] corners, facing up
    let c = corners, u = uvs;
    let p = c.map(([a, b]) => W(a, b));
    const e1x = p[1].x - p[0].x, e1z = p[1].z - p[0].z, e2x = p[2].x - p[0].x, e2z = p[2].z - p[0].z;
    if (e1z * e2x - e1x * e2z < 0) {
      c = [c[0], c[3], c[2], c[1]];
      u = [u[0], u[3], u[2], u[1]];
      p = c.map(([a, b]) => W(a, b));
    }
    const pos = new Float32Array(18), uv = new Float32Array(12);
    [0, 1, 2, 0, 2, 3].forEach((k, i) => {
      pos[i * 3] = p[k].x;
      pos[i * 3 + 1] = h;
      pos[i * 3 + 2] = p[k].z;
      uv[i * 2] = u[k][0];
      uv[i * 2 + 1] = u[k][1];
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array(18).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)
    );
    return g;
  };
  const obbCorners = (o, padL = 0, padW = 0) => {
    const hl = o.hl + padL, hw = o.hw + padW;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) =>
      [o.a + su * hl * o.ua - sv * hw * o.ub, o.b + su * hl * o.ub + sv * hw * o.ua]);
  };
  const seg = (A, B, w, h) => {
    // strip between two local points
    const da = B.a - A.a, db = B.b - A.b, L = Math.hypot(da, db) || 1, ua = da / L, ub = db / L;
    return flat(
      [
        [A.a - ub * w, A.b + ua * w],
        [B.a - ub * w, B.b + ua * w],
        [B.a + ub * w, B.b - ua * w],
        [A.a + ub * w, A.b - ua * w]
      ],
      h
    );
  };
  const lam = (color, opts = {}) => {
    const m = new THREE.MeshLambertMaterial({ color, ...opts });
    return m;
  };
  const groundMat = (color, off, glow) => {
    const m = lam(color, {
      polygonOffset: true,
      polygonOffsetFactor: -1 - off,
      polygonOffsetUnits: -2 - off * 2
    });
    if (glow) nightMats.push([m, new THREE.Color(glow)]);
    return m;
  };
  const add = (geo, mat, order) => {
    const m = new THREE.Mesh(geo, mat);
    if (order) m.renderOrder = order;
    grp.add(m);
    return m;
  };

  // ---------------- runways ----------------
  const shoulders = [], rwMats = new Set();
  for (const r of ap.runways) {
    const o = { a: r.ca, b: r.cb, ua: r.ua, ub: r.ub, hl: r.L2, hw: r.W2 };
    const mat = new THREE.MeshLambertMaterial({
      map: paintRunway(r, !!ap.aero, {
        concrete: ap.layout.runwaySurface === 'concrete',
        disp: r.idents.map((q) => ap.displaced(q))
      }),
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -6
    });
    mat.emissiveMap = mat.map;
    nightMats.push([mat, new THREE.Color(0x1c1c22), true]);
    rwMats.add(mat);
    // uv: u across, v along (texture top = idents[1] end)
    const g = flat(obbCorners(o), y + 0.12);
    const uv = g.attributes.uv.array, pos = g.attributes.position.array; // uv from position: u across, v along
    for (let i = 0; i < 6; i++) {
      const px = pos[i * 3], pz = pos[i * 3 + 2];
      const a = px * ap.fx + pz * ap.fz, b = px * ap.rx + pz * ap.rz;
      const s = (a - r.ca) * r.ua + (b - r.cb) * r.ub, t = -(a - r.ca) * r.ub + (b - r.cb) * r.ua;
      uv[i * 2] = (t + r.W2) / r.wid;
      uv[i * 2 + 1] = (s + r.L2) / r.len;
    }
    add(g, mat, 2).userData.runway = true;
    shoulders.push(flat(obbCorners({ ...o, hl: r.L2 + 60 }, 0, ap.layout.runwayShoulder ?? 7), y + 0.06));
  }
  {
    const sm = groundMat(0x6f7268, 0);
    rwMats.add(sm);
    add(merge(shoulders), sm);
  }

  // the runway lies on top of everything: taxiway, apron and shoulder pavement, their edge lines and centre
  // lines are cut out along every runway rectangle (concrete taxiways shared the runway's height and showed through it
  // at KUL). Flat ground triangles only; the uv is dropped (none of these are textured).
  const offRunways = function* (g) {
    const p = g.attributes.position.array, out = [];
    const clear = (i) => {
      // the triangle at i lies outside every runway (nearly all do)
      for (const r of ap.runways) {
        let n0 = 0, n1 = 0, n2 = 0, n3 = 0;
        for (let k = i; k < i + 9; k += 3) {
          const da = p[k] * ap.fx + p[k + 2] * ap.fz - r.ca,
            db = p[k] * ap.rx + p[k + 2] * ap.rz - r.cb,
            s = da * r.ua + db * r.ub,
            l = -da * r.ub + db * r.ua;
          if (s >= r.L2 - 1e-3) n0++;
          if (-s >= r.L2 - 1e-3) n1++;
          if (l >= r.W2 - 1e-3) n2++;
          if (-l >= r.W2 - 1e-3) n3++;
        }
        if (n0 < 3 && n1 < 3 && n2 < 3 && n3 < 3) return false;
      }
      return true;
    };
    for (let i = 0; i < p.length; i += 9) {
      if (i && i % 9000 === 0) yield 'paving: beside the runways';
      if (clear(i)) {
        for (let k = 0; k < 9; k++) out.push(p[i + k]);
        continue;
      }
      const h = p[i + 1];
      let polys = [[0, 3, 6].map((k) => {
        const x = p[i + k], z = p[i + k + 2];
        return [x * ap.fx + z * ap.fz, x * ap.rx + z * ap.rz];
      })], hit = false;
      for (const r of ap.runways) {
        const next = [];
        for (const P of polys) {
          const S = P.map(([a, b]) =>
            [(a - r.ca) * r.ua + (b - r.cb) * r.ub, -(a - r.ca) * r.ub + (b - r.cb) * r.ua]);
          const sides = [[1, 0, r.L2], [-1, 0, r.L2], [0, 1, r.W2], [0, -1, r.W2]]; // n·p > d is outside
          if (sides.some(([u, v, d]) => S.every((q) => q[0] * u + q[1] * v >= d - 1e-3))) {
            next.push(P);
            continue;
          }
          hit = true;
          let rest = S;
          for (const [u, v, d] of sides) {
            // peel off what lies outside each side; what is left is inside: dropped
            const o = [], n = [];
            for (let k = 0; k < rest.length; k++) {
              const A = rest[k],
                B = rest[(k + 1) % rest.length],
                da = A[0] * u + A[1] * v - d,
                db = B[0] * u + B[1] * v - d;
              (da >= 0 ? o : n).push(A);
              if ((da >= 0) !== (db >= 0)) {
                const f = da / (da - db), M = [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
                o.push(M);
                n.push(M);
              }
            }
            if (o.length > 2)
              next.push(o.map(([s, l]) => [r.ca + s * r.ua - l * r.ub, r.cb + s * r.ub + l * r.ua]));
            rest = n;
            if (rest.length < 3) break;
          }
        }
        polys = next;
      }
      if (!hit) {
        for (let k = 0; k < 9; k++) out.push(p[i + k]);
        continue;
      }
      for (const P of polys)
        for (let k = 1; k + 1 < P.length; k++)
          for (const q of [P[0], P[k], P[k + 1]]) {
            const w = W(q[0], q[1]);
            out.push(w.x, h, w.z);
          }
    }
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    o.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(new Float32Array(out.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)
    );
    o.computeBoundingSphere();
    return o;
  };

  yield 'paving';
  // ---------------- taxiways, aprons, pads ----------------
  const tw = [], apr = [];
  const twShoulder = [], twc = []; // twc: v2.0 concrete taxiways (N9 / N10 at SUB, WC2 at KJT)
  const polyFlat = (pts, h) => {
    // ground polygon from [a, b] points (any winding, may be concave)
    const v2 = pts.map(([a, b]) => new THREE.Vector2(a, b));
    const tri = THREE.ShapeUtils.triangulateShape(v2, []), pos = [];
    for (const t of tri) {
      const q = t.map((k) => W(pts[k][0], pts[k][1]));
      const cr = (q[1].x - q[0].x) * (q[2].z - q[0].z) - (q[1].z - q[0].z) * (q[2].x - q[0].x);
      const ord = cr < 0 ? [0, 1, 2] : [0, 2, 1]; // facing up
      for (const k of ord) pos.push(q[k].x, h, q[k].z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)
    );
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    return g;
  };
  const disc = (a, b, r, h) => {
    const pts = [];
    for (let i = 0; i < 20; i++) {
      const t = (i / 20) * Math.PI * 2;
      pts.push([a + Math.cos(t) * r, b + Math.sin(t) * r]);
    }
    return polyFlat(pts, h);
  };
  // star-shaped polygon about c (v1.8b junction polygons): fan from the centre, robust to near-degenerate corners
  const fanFlat = (pts, c, h) => {
    const pos = [], q0 = W(c[0], c[1]);
    for (let i = 0; i < pts.length; i++) {
      const q = [W(pts[i][0], pts[i][1]), W(pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1])];
      const cr = (q[0].x - q0.x) * (q[1].z - q0.z) - (q[0].z - q0.z) * (q[1].x - q0.x);
      const t = cr < 0 ? [q0, q[0], q[1]] : [q0, q[1], q[0]];
      for (const v of t) pos.push(v.x, h, v.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)
    );
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    return g;
  };
  const jFlat = (o, h) => (o.c ? fanFlat(o.pts, o.c, h) : polyFlat(o.pts, h));
  // a junction of concrete lanes only is concrete too (dark wedges at the lanes' curves)
  const concrete = new Set(), asphalt = new Set();
  for (const e of ap.gEdges || [])
    for (const N of [e.A, e.B]) (e.surface === 'concrete' ? concrete : asphalt).add(N.id);
  for (const id of asphalt) concrete.delete(id);
  let nPaved = 0;
  for (const o of ap.paved) {
    if (++nPaved % 120 === 0) yield 'paving';
    if (o.kind === 'runway') continue;
    if (o.kind === 'disc') {
      tw.push(disc(o.a, o.b, o.r, y + 0.1));
      continue;
    }
    if (o.kind === 'jpoly') {
      const cc = o.node && concrete.has(o.node.id || o.node);
      (cc ? twc : tw).push(jFlat(o, y + (cc ? 0.12 : 0.1)));
      continue;
    }
    if (o.kind === 'poly') {
      apr.push(polyFlat(o.pts, y + 0.08));
      continue;
    }
    (o.kind === 'apron' ? apr : o.edge && o.edge.surface === 'concrete' ? twc : tw).push(flat(
      obbCorners(o),
      y + (o.kind === 'apron' ? 0.08 : o.edge && o.edge.surface === 'concrete' ? 0.12 : 0.1)
    ));
    if (ap.aero && o.kind === 'taxiway')
      twShoulder.push(flat(obbCorners(o, 0, ap.aero.pavement?.taxiwayShoulderM ?? 10.5), y + 0.05));
  }
  // graph aerodromes: shoulder polygons at junctions and runway mouths; darker asphalt against a pale
  // concrete-grey shoulder so the taxiway reads against the grass (chart airports keep the old colours)
  if (ap.aero && ap.taxiOutline)
    for (const o of ap.taxiOutline.shoulders) twShoulder.push(jFlat(o, y + 0.05));
  yield 'paving: shoulders';
  if (twShoulder.length)
    add(
      yield* offRunways(merge(twShoulder)),
      groundMat(ap.aero ? 0x6c6e70 : 0x7a7b72, 0, ap.aero ? 0x15161a : 0)
    );
  yield 'paving: taxiways';
  if (tw.length)
    add(yield* offRunways(merge(tw)), groundMat(ap.aero ? 0x8a8c8c : 0x6a6d71, 1, 0x0b0d12)); // chart taxiways lighter (were 0x55585c)
  if (twc.length) add(yield* offRunways(merge(twc)), groundMat(0xa3a39d, 1, 0x0b0d12));
  yield 'paving: aprons';
  if (apr.length) add(yield* offRunways(merge(apr)), groundMat(ap.aero ? 0x9c9d99 : 0x8d9093, 0, 0x3a3022));
  // chart airports: one quad textured with the rasterised paved mask (aprons + taxiways from the chart)
  if (ap.mask) {
    const M = ap.mask, a1 = M.a0 + M.w * M.res, b1 = M.b0 + M.h * M.res;
    const tex = new THREE.DataTexture(M.data, M.w, M.h, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    const mat = groundMat(0x6a6d71, 0, 0x0b0d12);
    mat.map = tex;
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
        float cov = texture2D(map, vMapUv).r;
        if (cov < 0.5) discard;
        diffuseColor.rgb *= mix(1.08, 1.0, smoothstep(0.5, 0.75, cov));`);
    };
    add(
      flat([[M.a0, M.b0], [a1, M.b0], [a1, b1], [M.a0, b1]], y + 0.06, [[0, 0], [1, 0], [1, 1], [0, 1]]),
      mat
    );
  }

  yield 'markings';
  // ---------------- markings ----------------
  const yellow = [], white = [];
  const pairs = [];
  // graph aerodromes: the runway a graph runway node belongs to
  const rwOf = (P) =>
    (P.src && P.src.runway && ap.runways.find((q) => q.graphName === P.src.runway))
    || ap.runways.find((q) => Math.abs(-(P.a - q.ca) * q.ub + (P.b - q.cb) * q.ua) < 2)
    || ap.runways[0];
  if (ap.aero) {
    // apron taxilanes typed gate_lead between two taxilane nodes (WSSS) get a centre line too;
    // only the lead-in to a stand is left to the stand's own lead-in line below
    for (const e of ap.gEdges)
      if (e.type !== 'runway' && (e.sub !== 'gate_lead' || (e.A.kind !== 'gate' && e.B.kind !== 'gate')))
        pairs.push({ A: e.A, B: e.B, hl: e.len / 2, hw: e.w / 2, edge: e });
  } else if (ap.chart) {
    const seen = new Set();
    for (const [id, es] of ap.edges)
      for (const e of es) {
        const key = id < e.to ? id + '|' + e.to : e.to + '|' + id;
        if (seen.has(key)) continue;
        seen.add(key);
        const A = ap.nodes.get(id), B = ap.nodes.get(e.to);
        if ((A.kind === 'runway' && B.kind === 'runway')
          || A.kind === 'gate'
          || B.kind === 'gate'
          || A.kind === 'lane'
          || B.kind === 'lane')
          continue;
        pairs.push({ A, B, hl: Math.hypot(B.a - A.a, B.b - A.b) / 2, hw: (ap.chart.stripW || 23) / 2 });
      }
  } else
    for (const o of ap.paved) if (o.kind === 'taxiway' || o.kind === 'lane') pairs.push(o);
  // graph aerodromes: taxiway edge markings — two yellow lines on a black contrast band just inside the
  // pavement edge, along every taxiway strip side and around the junction / runway-mouth outlines (chains run
  // with the pavement on their left; offsets in metres inward from the edge, widened ×2 from the real 0.15 m so
  // they survive the low-res render target).
  const edgeBlack = [], far = !!farAt(ap.x, ap.z), ends = { centre: [], stands: [] };
  let ribbon = null;
  if (ap.aero && ap.taxiOutline) {
    ribbon = (pts, o1, o2, h, out) => {
      const n = pts.length, off = [];
      if (n < 2) return;
      const nl = (i) => {
        const P = pts[i], Q = pts[i + 1], L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1;
        return [-(Q[1] - P[1]) / L, (Q[0] - P[0]) / L];
      };
      for (let i = 0; i < n; i++) {
        if (i === 0) {
          off.push(nl(0));
          continue;
        }
        if (i === n - 1) {
          off.push(nl(n - 2));
          continue;
        }
        const p = nl(i - 1), q = nl(i), mx = p[0] + q[0], mz = p[1] + q[1], ml = Math.hypot(mx, mz);
        if (ml < 1e-3) {
          off.push(q);
          continue;
        }
        const k = Math.min(3, 1 / Math.max(1e-3, (mx * p[0] + mz * p[1]) / ml)); // mitre, limited
        off.push([(mx / ml) * k, (mz / ml) * k]);
      }
      for (let i = 0; i + 1 < n; i++) {
        const P = pts[i], Q = pts[i + 1], a = off[i], b = off[i + 1];
        out.push(flat(
          [
            [P[0] + a[0] * o1, P[1] + a[1] * o1],
            [Q[0] + b[0] * o1, Q[1] + b[1] * o1],
            [Q[0] + b[0] * o2, Q[1] + b[1] * o2],
            [P[0] + a[0] * o2, P[1] + a[1] * o2]
          ],
          h
        ));
      }
    };
    let nCh = 0;
    // every paved piece as a polygon; the edge lines follow the taxiways' and junctions' free sides, not the aprons'
    const shapes = () => ap.paved.map((o) => ({
      mark: o.kind === 'taxiway' || o.kind === 'jpoly' || o.kind === 'lane',
      P: o.pts || [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [o.a + o.ua * i * o.hl - o.ub * j * o.hw, o.b + o.ub * i * o.hl + o.ua * j * o.hw])
    }));
    const edge = (p, u) => ap.isPaved(p[0] - u[1] * 2, p[1] + u[0] * 2, 0) && !ap.isPaved(p[0] + u[1] * 2.5, p[1] - u[0] * 2.5, 0);
    ap.edgeLines = far ? bridgeGaps(pavedOutline(shapes()), edge).map((P) => rounded(P, 6)) : ap.taxiOutline.chains;
    for (const ch of ap.edgeLines) {
      if (++nCh % 15 === 0) yield 'edge lines';
      ribbon(ch, 0.3, 1.8, y + 0.15, edgeBlack); // black band
      ribbon(ch, 0.6, 0.9, y + 0.18, yellow); // outer yellow line
      ribbon(ch, 1.2, 1.5, y + 0.18, yellow); // inner yellow line
    }
  }
  const holdMark = (a, b, ua, ub) => {
    // at (a, b), across the direction (ua, ub) away from the runway
    for (const k of [0, 1, 2, 3]) {
      const c = { a: a + ua * k * 1.2, b: b + ub * k * 1.2 };
      const pa = -ub * 11 * TAXI_WIDEN, pb = ua * 11 * TAXI_WIDEN;
      if (k < 2)
        yellow.push(seg({ a: c.a - pa, b: c.b - pb }, { a: c.a + pa, b: c.b + pb }, 0.3, y + 0.19));
      else
        for (let i = -10; i < 10; i += 2.5) {
          const f0 = i / 11, f1 = (i + 1.4) / 11;
          yellow.push(seg(
            { a: c.a + pa * f0, b: c.b + pb * f0 },
            { a: c.a + pa * f1, b: c.b + pb * f1 },
            0.3,
            y + 0.19
          ));
        }
    }
  };
  for (const o of pairs) {
    let A = o.A, B = o.B;
    // stop the centreline at the runway edge
    const clip = (P, Q) => {
      if (P.kind !== 'runway') return P;
      const r = rwOf(P);
      const k = (r.W2 + 3) / Math.hypot(Q.a - P.a, Q.b - P.b);
      return { a: P.a + (Q.a - P.a) * k, b: P.b + (Q.b - P.b) * k };
    };
    A = clip(o.A, o.B);
    B = clip(o.B, o.A);
    if (ap.aero) {
      // outside every runway, measured square to it (a slanting link reached onto the runway)
      let t0 = 0, t1 = 1;
      for (const r of ap.runways) {
        const st = (P) => (P.a - r.ca) * r.ua + (P.b - r.cb) * r.ub,
          la = (P) => -(P.a - r.ca) * r.ub + (P.b - r.cb) * r.ua;
        if (Math.min(Math.abs(st(o.A)), Math.abs(st(o.B))) > r.L2 + 5) continue;
        const l0 = la(o.A), l1 = la(o.B), w = r.W2 + 1, f = (v) => (v - l0) / (l1 - l0);
        if (Math.abs(l0) < w && Math.abs(l1) < w) {
          t0 = 1;
          t1 = 0;
          break;
        }
        if (Math.abs(l0) < w) t0 = Math.max(t0, f(Math.sign(l1) * w));
        else if (Math.abs(l1) < w) t1 = Math.min(t1, f(Math.sign(l0) * w));
      }
      if (t1 <= t0) continue;
      const at = (t) => ({ a: o.A.a + (o.B.a - o.A.a) * t, b: o.A.b + (o.B.b - o.A.b) * t });
      A = at(t0);
      B = at(t1);
    }
    if (far) ends.centre.push([[A.a, A.b], [B.a, B.b]]);
    else yellow.push(seg(A, B, 0.45, y + 0.18));
    // holding position marking on connectors that touch a runway (graph aerodromes: ap.holds, below)
    if (!ap.aero)
      for (const [R, Q] of [[o.A, o.B], [o.B, o.A]]) {
        if (R.kind !== 'runway') continue;
        const r = rwOf(R);
        const L = Math.hypot(Q.a - R.a, Q.b - R.b), ua = (Q.a - R.a) / L, ub = (Q.b - R.b) / L;
        const d0 = r.W2 + 62;
        holdMark(R.a + ua * d0, R.b + ub * d0, ua, ub);
      }
  }
  if (ap.aero) for (const h of ap.holds) holdMark(h.a, h.b, h.ua, h.ub);
  yield 'stands';
  // stands: lead-in line, stop bar, number boxes (one atlas)
  const nums = [];
  for (const st of ap.stands) {
    // the stop bar is where the nose stops (gate point = cockpit, nose 2.5 m ahead); it sat 17 m
    // ahead (the old centre-of-gravity gate point), so an aircraft parked on it stood 15 m past the jet bridge
    const nose = { a: st.a + st.na * 2.5, b: st.b + st.nb * 2.5 };
    // where the stand's nose is not in line with its lead-in edge (CGK: noses square to the
    // concourse, lanes shared by two stands), the line curves from the taxilane into the stand and runs straight
    // along the nose for the last stretch, so it meets the gate square instead of slanting past it
    const dl = Math.hypot(st.a - st.la, st.b - st.lb),
      cosk = dl > 1 ? ((st.a - st.la) * st.na + (st.b - st.lb) * st.nb) / dl : 1;
    if (cosk > 0.996 || dl < 20) {
      if (far) ends.stands.push([[st.la, st.lb], [nose.a, nose.b]]);
      else yellow.push(seg({ a: st.la, b: st.lb }, nose, 0.4, y + 0.18));
    }
    else {
      const k = Math.min(0.55 * dl, 45),
        S0 = { a: st.a - st.na * Math.min(15, 0.25 * dl), b: st.b - st.nb * Math.min(15, 0.25 * dl) };
      const C = { a: S0.a - st.na * k, b: S0.b - st.nb * k };
      let P = { a: st.la, b: st.lb };
      st.leadPts = [[P.a, P.b]];
      for (let i = 1; i <= 12; i++) {
        const t = i / 12, u = 1 - t;
        const Q = {
          a: u * u * st.la + 2 * u * t * C.a + t * t * S0.a,
          b: u * u * st.lb + 2 * u * t * C.b + t * t * S0.b
        };
        if (!far) yellow.push(seg(P, Q, 0.4, y + 0.18));
        P = Q;
        st.leadPts.push([Q.a, Q.b]);
      }
      if (!far) yellow.push(seg(S0, nose, 0.4, y + 0.18));
      st.leadPts.push([nose.a, nose.b]);
      if (far) ends.stands.push(st.leadPts);
    }
    const pa = st.ua, pb = st.ub; // along the frontage
    white.push(seg(
      { a: nose.a - pa * 4, b: nose.b - pb * 4 },
      { a: nose.a + pa * 4, b: nose.b + pb * 4 },
      0.5,
      y + 0.2
    ));
    const c = { a: st.la + st.na * 22 + pa * 8, b: st.lb + st.nb * 22 + pb * 8 };
    const i = st.idx % 64, u0 = (i % 8) / 8, v0 = 1 - (Math.floor(i / 8) + 1) / 8, du = 1 / 8;
    const q = flat(
      [
        [c.a - pa * 3 - st.na * 3, c.b - pb * 3 - st.nb * 3],
        [c.a + pa * 3 - st.na * 3, c.b + pb * 3 - st.nb * 3],
        [c.a + pa * 3 + st.na * 3, c.b + pb * 3 + st.nb * 3],
        [c.a - pa * 3 + st.na * 3, c.b - pb * 3 + st.nb * 3]
      ],
      y + 0.2,
      [[u0, v0 + du], [u0 + du, v0 + du], [u0 + du, v0], [u0, v0]]
    );
    nums.push(q);
  }
  // Changi's other real stands (tools/sin-map.mjs): the lead-in line, the stop bar and the number, no more
  const nums2 = [], named = (ap.drawnStands || []).filter((s) => s.name);
  for (const s of ap.drawnStands || []) {
    const P = s.pts, n = P.length, [ea, eb] = P[n - 1], L = Math.hypot(ea - P[n - 2][0], eb - P[n - 2][1]) || 1;
    const u = [(ea - P[n - 2][0]) / L, (eb - P[n - 2][1]) / L], v = [-u[1], u[0]];
    for (let i = 1; i < n && !far; i++)
      yellow.push(seg({ a: P[i - 1][0], b: P[i - 1][1] }, { a: P[i][0], b: P[i][1] }, 0.3, y + 0.18));
    white.push(seg({ a: ea - v[0] * 3, b: eb - v[1] * 3 }, { a: ea + v[0] * 3, b: eb + v[1] * 3 }, 0.4, y + 0.2));
    const i = named.indexOf(s);
    if (i < 0 || i >= 256) continue;
    const d = Math.min(38, L * 0.6), c = [ea - u[0] * d + v[0] * 5, eb - u[1] * d + v[1] * 5],
      at = (x, z) => [c[0] + v[0] * x + u[0] * z, c[1] + v[1] * x + u[1] * z],
      u0 = (i % 16) / 16, v0 = 1 - (Math.floor(i / 16) + 1) / 16, e = 1 / 16;
    nums2.push(flat(
      [at(-2, -2), at(2, -2), at(2, 2), at(-2, 2)],
      y + 0.2,
      [[u0, v0 + e], [u0 + e, v0 + e], [u0 + e, v0], [u0, v0]]
    ));
  }
  if (far) {
    // one unbroken smooth line each (src/taxi-lines.js)
    yield 'taxi lines';
    const T = (ap.paintedLines = taxiLines(ends.centre, ends.stands, (ap.drawnStands || []).map((s) => s.pts)));
    for (const [list, w] of [[T.centre, 0.45], [T.stands, 0.4], [T.drawn, 0.3]])
      for (const P of list) if (P.length > 1) ribbon(P, -w, w, y + 0.18, yellow);
  }
  // helicopter stands (WMKP, in front of the tower): a yellow ring with a white H
  for (const hp of ap.helipadsG || []) {
    const [a0, b0] = hp.p, r = hp.r, n = 28;
    for (let k = 0; k < n; k++) {
      const t0 = (k / n) * Math.PI * 2, t1 = ((k + 1) / n) * Math.PI * 2;
      yellow.push(seg(
        { a: a0 + Math.cos(t0) * r, b: b0 + Math.sin(t0) * r },
        { a: a0 + Math.cos(t1) * r, b: b0 + Math.sin(t1) * r },
        0.4,
        y + 0.19
      ));
    }
    const P = (u, v) => ({ a: a0 + u, b: b0 + v }), hh = r * 0.45, hw = r * 0.3;
    white.push(
      seg(P(-hw, -hh), P(-hw, hh), 0.5, y + 0.19),
      seg(P(hw, -hh), P(hw, hh), 0.5, y + 0.19),
      seg(P(-hw, 0), P(hw, 0), 0.5, y + 0.19)
    );
  }
  yield 'edge lines';
  if (edgeBlack.length) add(yield* offRunways(merge(edgeBlack)), groundMat(0x101112, 2));
  add(yield* offRunways(merge(yellow)), groundMat(0xf2c21b, 3, 0x3a2e05));
  yield 'white lines';
  if (white.length) add(merge(white), groundMat(0xffffff, 3));
  if (nums.length)
    add(
      merge(nums),
      new THREE.MeshLambertMaterial({
        map: standAtlas(ap.stands),
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8
      })
    );

  if (nums2.length)
    add(
      merge(nums2),
      new THREE.MeshLambertMaterial({
        map: standAtlas(named, 16, 48),
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8
      })
    );

  yield 'buildings';
  // ---------------- buildings ----------------
  const B = {
    wall: [],
    glass: [],
    roof: [],
    roof2: [],
    accent: [],
    metal: [],
    dark: [],
    jwall: [],
    jroof: [],
    jroof2: [],
    jwood: [],
    jglass: [],
    t3glass: [],
    t3roof: [],
    t3fascia: [],
    jbwhite: [],
    jbdark: [],
    jbglass: [],
    alu: [],
    csolar: [],
    cskylight: [],
    cdeck: [],
    cdeck4: [],
    cgreen: [],
    cfin: [],
    twhite: [],
    tstrip: [],
    tcab: [],
    tdome: [],
    tred: [],
    jewel: [],
    tframe: [],
    hdoor: [],
    road: [],
    roadline: []
  };
  const box = (part, a, b, h0, lenA, wid, hgt, rot = 0) =>
    B[part].push(place(new THREE.BoxGeometry(lenA, hgt, wid).translate(0, hgt / 2, 0), a, b, y + h0, rot));
  const pyramid = (part, a, b, h0, lenA, wid, hgt, top = 0.08, rot = 0) => {
    const g = new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, hgt, 4, 1).rotateY(Math.PI / 4)
      .scale(lenA, 1, wid)
      .translate(0, hgt / 2, 0);
    B[part].push(place(g, a, b, y + h0, rot));
  };
  const tiered = (part, a, b, h0, lenA, wid, tiers, th, rot = 0) => {
    for (let i = 0; i < tiers; i++) {
      const k = 1 - i * 0.3;
      pyramid(
        i % 2 ? 'roof2' : part,
        a,
        b,
        h0 + i * th * 0.75,
        lenA * k,
        wid * k,
        th,
        i === tiers - 1 ? 0.06 : 0.45,
        rot
      );
    }
  };
  // saddle roof whose ridge and eaves sweep up into horns at both ends (gonjong / Batak)
  const horned = (part, a, b, h0, lenA, wid, hgt, sweep, over, rot = 0) => {
    const N = 16, L2 = lenA / 2 + over, pos = [];
    const P = (x) => {
      const e = Math.min(1, Math.abs(x) / (lenA / 2));
      const o = Math.max(0, Math.abs(x) - lenA / 2) / Math.max(over, 1);
      const rid = hgt * (1 + sweep * Math.pow(e, 3) + sweep * 1.4 * o);
      const eave = hgt * 0.22 * sweep * Math.pow(e, 3) + hgt * 1.1 * sweep * o;
      const half = (wid / 2) * (1 - 0.92 * o);
      return { rid, eave, half };
    };
    for (let i = 0; i < N; i++) {
      const x0 = -L2 + (2 * L2 * i) / N, x1 = -L2 + (2 * L2 * (i + 1)) / N, p0 = P(x0), p1 = P(x1);
      for (const s of [-1, 1])
        pos.push(
          x0,
          p0.eave,
          s * p0.half,
          x1,
          p1.eave,
          s * p1.half,
          x1,
          p1.rid,
          0,
          x0,
          p0.eave,
          s * p0.half,
          x1,
          p1.rid,
          0,
          x0,
          p0.rid,
          0
        );
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    B[part].push(place(g, a, b, y + h0, rot));
  };
  const gable = (part, a, b, h0, lenA, wid, hgt, rot = 0) => {
    // simple pitched roof (prism along a)
    const s = new THREE.Shape([
      new THREE.Vector2(-wid / 2, 0),
      new THREE.Vector2(wid / 2, 0),
      new THREE.Vector2(0, hgt)
    ]);
    const g = new THREE.ExtrudeGeometry(s, { depth: lenA, bevelEnabled: false }).translate(
      0,
      0,
      -lenA / 2
    ).rotateY(Math.PI / 2);
    B[part].push(place(g, a, b, y + h0, rot));
  };
  const crossBars = (a, b, h0, wid, hgt) => {
    // selembayung: crossed ornaments over a gable end
    for (const s of [-1, 1])
      B.accent.push(place(
        new THREE.BoxGeometry(1.2, hgt * 0.8, 1.2).translate(0, hgt * 0.4, 0).applyMatrix4(new THREE.Matrix4().makeRotationX(s * 0.55)),
        a,
        b,
        y + h0 + hgt * 0.8
      ));
  };
  const onion = (part, a, b, h0, r) => {
    const pts = [
      [0, 0],
      [r * 0.9, 0],
      [r * 1.06, r * 0.35],
      [r * 0.86, r * 0.82],
      [r * 0.38, r * 1.15],
      [r * 0.06, r * 1.5],
      [0, r * 1.62]
    ].map(([px, py]) => new THREE.Vector2(px, py));
    B[part].push(place(new THREE.LatheGeometry(pts, 14), a, b, y + h0));
    B.accent.push(place(
      new THREE.ConeGeometry(r * 0.06, r * 0.5, 6).translate(0, r * 0.25, 0),
      a,
      b,
      y + h0 + r * 1.6
    ));
  };
  const crown = (a, b, h0, wid, hgt, rot) => {
    // Lampung siger: seven points, the middle one tallest
    const pts = [new THREE.Vector2(-wid / 2, 0)];
    for (let i = 0; i < 7; i++) {
      const xm = -wid / 2 + (wid * (i + 0.5)) / 7, k = 1 - Math.abs(i - 3) * 0.16;
      pts.push(
        new THREE.Vector2(xm - wid / 14, hgt * 0.45 * k),
        new THREE.Vector2(xm, hgt * k),
        new THREE.Vector2(xm + wid / 14, hgt * 0.45 * k)
      );
    }
    pts.push(new THREE.Vector2(wid / 2, 0));
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 1.5, bevelEnabled: false }).translate(
      0,
      0,
      -0.75
    ).rotateY(Math.PI / 2);
    B.accent.push(place(g, a, b, y + h0, rot));
  };
  const wave = (part, a, b, h0, lenA, wid, amp, waves, rot = 0) => {
    // curved shell roof
    const NX = 24, NZ = 4, pos = [];
    const H = (x, z) =>
      amp * (0.55 + 0.45 * Math.sin(Math.PI * waves * (x / lenA + 0.5))) * (1 - 0.35 * Math.pow(z / (wid / 2), 2));
    for (let i = 0; i < NX; i++)
      for (let j = 0; j < NZ; j++) {
        const x0 = -lenA / 2 + (lenA * i) / NX,
          x1 = x0 + lenA / NX,
          z0 = -wid / 2 + (wid * j) / NZ,
          z1 = z0 + wid / NZ;
        pos.push(
          x0,
          H(x0, z0),
          z0,
          x1,
          H(x1, z0),
          z0,
          x1,
          H(x1, z1),
          z1,
          x0,
          H(x0, z0),
          z0,
          x1,
          H(x1, z1),
          z1,
          x0,
          H(x0, z1),
          z1
        );
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    B[part].push(place(g, a, b, y + h0, rot));
  };

  const multi = ap.terminals.length > 1;
  const signs = [], farWalls = [];
  if (ap.aero) yield* graphBuildings();
  else if (ap.chart) chartBuildings();
  else
    for (const T of ap.terminals) {
      const style = T.style || look.style || 'melayu';
      const len = Math.max(60, T.s1 - T.s0 - 90), dep = T.depth || 70;
      const face = T.faceA(T.sc), na = T.na, nb = T.nb;
      const cA = face.a + na * dep / 2, cB = face.b + nb * dep / 2; // building centre
      const H = style === 'glass' ? 16 : style === 'pavilions' ? 8 : 11;
      const rot = 0;
      // glass hall + wall band (CGK's pavilion terminals are built from rings instead)
      if (style !== 'pavilions') {
        box('glass', cA, cB, 0, len, dep, H * 0.55, rot);
        box('wall', cA, cB, H * 0.55, len, dep, H * 0.45, rot);
      }
      // jet bridges at the bigger terminals (smaller airports board by walking)
      if (T.n >= 5 || multi)
        for (const st of T.stands) {
          const fp = T.faceA(st.s), bLen = STAND.face - 12;
          box(
            'metal',
            fp.a - na * bLen / 2 - st.ua * 7,
            fp.b - nb * bLen / 2 - st.ub * 7,
            3.6,
            3.2,
            bLen,
            3.2
          );
        }
      const roofY = H;
      if (style === 'pavilions') {
        // Soekarno-Hatta: three sub-terminals per terminal, each a half ring of gate pavilions with Javanese
        // tiered (joglo) roofs around a garden, opening to the landside, plus a big joglo hall
        const n = 3, Rr = Math.min(80, len / n / 2 - 8);
        for (let k = 0; k < n; k++) {
          const s = -len / 2 + (len / n) * (k + 0.5);
          const C = { a: face.a + T.r.ua * s + na * (Rr + 10), b: face.b + T.r.ub * s + nb * (Rr + 10) };
          for (let j = 0; j <= 6; j++) {
            const th = -Math.PI / 2 + (Math.PI * j) / 6; // around the side that faces the apron
            const ca = Math.cos(th), sa = Math.sin(th);
            const pa = C.a - na * Rr * ca + T.r.ua * Rr * sa, pb = C.b - nb * Rr * ca + T.r.ub * Rr * sa;
            box('wall', pa, pb, 0, 15, 15, 5);
            tiered('roof2', pa, pb, 5, 21, 21, 2, 5);
            if (j < 6) {
              // corridor to the next pavilion
              const th2 = th + Math.PI / 6,
                qa = C.a - na * Rr * Math.cos(th2) + T.r.ua * Rr * Math.sin(th2),
                qb = C.b - nb * Rr * Math.cos(th2) + T.r.ub * Rr * Math.sin(th2);
              const ma = (pa + qa) / 2, mb = (pb + qb) / 2, L = Math.hypot(qa - pa, qb - pb);
              B.wall.push(place(
                new THREE.BoxGeometry(L, 3.5, 5).translate(0, 1.75, 0),
                ma,
                mb,
                y,
                -Math.atan2((qb - pb), (qa - pa))
              ));
            }
          }
          tiered('roof', C.a + na * Rr * 0.9, C.b + nb * Rr * 0.9, 0, 60, 46, 3, 7);
        }
        // check-in hall behind the rings
        const hA = face.a + na * (2 * Rr + 70), hB = face.b + nb * (2 * Rr + 70);
        box('wall', hA, hB, 0, len * 0.8, 60, 9);
        for (let s = -len * 0.3; s <= len * 0.3 + 1; s += len * 0.3)
          tiered('roof', hA + T.r.ua * s, hB + T.r.ub * s, 9, len * 0.26, 80, 3, 8);
      } else if (style === 'wave') {
        wave('roof', cA, cB, roofY, len + 20, dep + 16, Math.max(12, dep * 0.14), 3);
      } else if (style === 'glass') {
        box('roof', cA, cB, roofY, len + 16, dep + 14, 1.6);
        for (let k = -2; k <= 2; k++)
          box('glass', cA, cB + nb * k * dep * 0.17, roofY + 1.6, len - 30, 3, 0.8);
      } else if (style === 'gonjong') {
        // rumah gadang: three bays of roofs that sweep up into horns
        const bays = [[-len * 0.31, len * 0.3, 0.8], [0, len * 0.36, 1], [len * 0.31, len * 0.3, 0.8]];
        for (const [s, l, k] of bays) horned('roof', cA + s, cB, roofY, l, dep * 0.95, 9 * k, 1.1, 10 * k);
        box('accent', cA, cB, roofY - 1.4, len, dep + 2, 1.4);
      } else if (style === 'batak') {
        // rumah bolon: one big saddle roof, gables leaning out
        horned('roof', cA, cB, roofY, len * 0.8, dep * 1.05, 14, 0.9, 14);
        box('accent', cA, cB, roofY - 2, len, dep + 1, 2);
      } else if (style === 'limas') {
        // Palembang limas: a steep hip roof with a second, pointed tier and "simbar" spikes
        const th = Math.max(8, dep * 0.2);
        pyramid('roof', cA, cB, roofY, len, dep + 10, th, 0.55);
        pyramid('roof2', cA, cB, roofY + th * 0.85, len * 0.5, (dep + 10) * 0.55, th * 1.1, 0.12);
        for (const s of [-1, -0.5, 0.5, 1])
          B.accent.push(place(
            new THREE.ConeGeometry(1.2, 7, 6).translate(0, 3.5, 0),
            cA + s * len * 0.22,
            cB,
            y + roofY + th * 1.8
          ));
      } else if (style === 'siger') {
        pyramid('roof', cA, cB, roofY, len, dep + 8, Math.max(7, dep * 0.14), 0.55);
        // the Lampung siger (crown) standing over the entrance on both fronts
        for (const e of [0, 1])
          crown(
            face.a + na * (e ? dep + 2 : -2),
            face.b + nb * (e ? dep + 2 : -2),
            roofY,
            Math.min(90, len * 0.55),
            24,
            0
          );
      } else if (style === 'domes') {
        box('roof', cA, cB, roofY, len + 6, dep + 6, 1.2);
        onion('roof', cA, cB, roofY + 1.2, Math.min(14, dep * 0.22));
        for (const s of [-1, 1])
          for (const k of [0.22, 0.4])
            onion('roof', cA + s * len * k, cB, roofY + 1.2, Math.min(8, dep * 0.13));
      } else if (style === 'selembayung') {
        const n = len > 200 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const s = (i - (n - 1) / 2) * (len / n);
          const gh = Math.max(10, dep * 0.32);
          gable('roof', cA + s, cB, roofY, len / n - 8, dep + 8, gh);
          for (const e of [-1, 1]) crossBars(cA + s + e * (len / n - 8) / 2, cB, roofY, dep, gh);
        }
      } else if (style === 'tiered') {
        tiered('roof', cA, cB, roofY, len, dep + 10, 3, Math.max(6, dep * 0.15));
      } else if (style === 'modern') {
        box('roof', cA, cB, roofY, len + 10, dep + 24, 1.4);
      } else {
        // melayu: a row of steep pitched roofs
        const n = Math.max(2, Math.round(len / 70));
        for (let i = 0; i < n; i++) {
          const s = (i - (n - 1) / 2) * (len / n);
          gable(i % 2 ? 'roof2' : 'roof', cA + s, cB, roofY, len / n - 4, dep + 8, Math.max(9, dep * 0.3));
        }
        box('accent', cA, cB, roofY - 0.8, len, dep + 1, 0.8);
      }
      // the name sign over the apron side
      signs.push({
        text: look.sign || ap.name.toUpperCase(),
        sub: multi ? T.name.toUpperCase() : `${ap.id} · ${ap.icao}`,
        a: face.a - na * 0.6,
        b: face.b - nb * 0.6,
        h: H + (style === 'glass' ? 4 : 2),
        len: Math.min(len * 0.6, 90),
        na,
        nb
      });
    }
  yield 'tower';
  // control tower
  const tw0 = ap.layout.tower
    || {
    a: (ap.terminals[0] && ap.terminals[0].s1 != null ? ap.terminals[0].s1 + 120 : 600),
    d: (ap.terminals[0] && ap.terminals[0].d ? ap.terminals[0].d + 260 : 520),
    h: 40
  };
  let tA = tw0.a, tB = ap.side * tw0.d;
  const tH = ap.towerG ? ap.towerG.h : tw0.h || 40;
  if (ap.chart && ap.chart.tower) [tA, tB] = ap.chart.tower;
  if (ap.aero && ap.towerG) {
    [tA, tB] = ap.towerG.pts;
  } // placed in the graph (WIBB, next to the terminal)
  else if (ap.aero) {
    // the tower near the ARP, on the first spot clear of any paving and building
    const o = ap.toLocal(ap.arp.x, ap.arp.z);
    [tA, tB] = [o.a, o.b];
    search: for (let rr = 0; rr <= 600; rr += 30)
      for (let k = 0; k < Math.max(1, rr / 10); k++) {
        const t = (k / Math.max(1, rr / 10)) * Math.PI * 2,
          a = o.a + Math.cos(t) * rr,
          b = o.b + Math.sin(t) * rr;
        if (!ap.isPaved(a, b, 25) && !ap.buildingsG.some((q) => inPoly2(a, b, q.pts))) {
          tA = a;
          tB = b;
          break search;
        }
      }
  }
  if (ap.towerG && ap.towerG.style === 'changi') {
    // the Changi tower from the day / night photographs
    const T = buildChangiTower(tA, tB, tH);
    for (const [k, part] of [
      ['white', 'twhite'],
      ['strip', 'tstrip'],
      ['cab', 'tcab'],
      ['dome', 'tdome'],
      ['red', 'tred']
    ])
      for (const g of T[k]) B[part].push(place(g, 0, 0, y));
  } else if (/^ft-/.test(ap.layout.towerStyle || '')) {
    for (const [k, gs] of Object.entries(buildFarTower(ap.layout.towerStyle, tA, tB, tH)))
      for (const g of gs) (B[k] ||= []).push(place(g, 0, 0, y));
  } else if (look.style === 'changi') {
    // slender shaft and a flared top like Changi's tower
    B.wall.push(place(new THREE.CylinderGeometry(3.4, 4.6, tH, 12).translate(0, tH / 2, 0), tA, tB, y));
    const prof = [
      [3.4, 0],
      [6, 2],
      [12, 5],
      [13, 9],
      [11.5, 13],
      [4, 14]
    ].map(([px, py]) => new THREE.Vector2(px, py));
    B.wall.push(place(new THREE.LatheGeometry(prof, 16), tA, tB, y + tH));
    B.glass.push(place(
      new THREE.CylinderGeometry(11, 12.6, 3.4, 16).translate(0, 1.7, 0),
      tA,
      tB,
      y + tH + 8.5
    ));
  } else {
    B.wall.push(place(new THREE.CylinderGeometry(3, 4, tH, 10).translate(0, tH / 2, 0), tA, tB, y));
    B.glass.push(place(new THREE.CylinderGeometry(8, 6.5, 7, 10).translate(0, 3.5, 0), tA, tB, y + tH));
    if (look.style === 'cgk') tiered('roof2', tA, tB, y + tH + 7 - y, 18, 18, 2, 4);
    else
      B.roof2.push(place(new THREE.CylinderGeometry(4, 9, 2.5, 10).translate(0, 1.25, 0), tA, tB, y + tH + 7));
  }
  yield 'roads';
  // roads off the airfield (WIMM: the toll road behind the terminal): asphalt, white edge lines, dashed
  // lane lines, a median strip on a dual carriageway
  // a piece laid along a segment follows its slope: h0 at the start, h1 at the end
  const slope = (g, a0, b0, ua, ub, L, h0, h1) => {
    if (!h0 && !h1) return g;
    const p = g.attributes.position, o = W(a0, b0), e = W(a0 + ua, b0 + ub), ux = e.x - o.x, uz = e.z - o.z;
    for (let i = 0; i < p.count; i++) {
      const t = Math.max(0, Math.min(1, ((p.getX(i) - o.x) * ux + (p.getZ(i) - o.z) * uz) / L));
      p.setY(i, p.getY(i) + h0 + (h1 - h0) * t);
    }
    return g;
  };
  let nRoad = 0;
  for (const r of [...(ap.roadsG || []), ...(ap.bridgesG || [])])
    for (let k = 0; k + 1 < r.pts.length; k++) {
      if (++nRoad % 40 === 0) yield 'roads';
      const [a0, b0] = r.pts[k], [a1, b1] = r.pts[k + 1], L = Math.hypot(a1 - a0, b1 - b0);
      if (L < 1) continue;
      const ua = (a1 - a0) / L, ub = (b1 - b0) / L, va = -ub, vb = ua;
      const strip = (arr, o0, o1, t0, t1, h) => {
        // quad across offsets o0..o1, along t0..t1, facing up
        const P = [[t0, o0], [t1, o0], [t1, o1], [t0, o1]].map(([t, o]) => [a0 + ua * t + va * o, h, b0 + ub * t + vb * o]);
        const cy = (P[1][2] - P[0][2]) * (P[2][0] - P[0][0]) - (P[1][0] - P[0][0]) * (P[2][2] - P[0][2]),
          o = cy > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        const pos = [];
        for (const j of o) pos.push(...P[j]);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        arr.push(slope(place(g, 0, 0, y + (r.bridge ? 2.2 : 0)), a0, b0, ua, ub, L, h0, h1));
      };
      const h0 = r.hs ? r.hs[k] : 0, h1 = r.hs ? r.hs[k + 1] : 0;
      if (h0 > 0.05 || h1 > 0.05) {
        // a flyover: deck, parapets, round piers; its ramps are embankments between walls
        const rot = Math.atan2(-ub, ua),
          bx = (part, lx, ly, lz, t, o, h) =>
            B[part].push(slope(
              place(
                new THREE.BoxGeometry(lx, ly, lz).rotateY(rot),
                a0 + ua * t + va * o,
                b0 + ub * t + vb * o,
                y + h
              ),
              a0,
              b0,
              ua,
              ub,
              L,
              h0,
              h1
            ));
        const th = r.flyover ? 1.5 : 7.4;
        bx('wall', L + 0.4, th, r.w, L / 2, 0, -th / 2);
        for (const s of [-1, 1]) bx('wall', L + 0.4, 0.95, 0.35, L / 2, s * (r.w / 2 - 0.2), 0.45);
        if (r.flyover)
          for (let t = Math.min(12, L / 2); t < L; t += 36)
            B.wall.push(place(
              new THREE.CylinderGeometry(1.1, 1.1, h0 - 1, 10).translate(0, (h0 - 1) / 2, 0),
              a0 + ua * t,
              b0 + ub * t,
              y
            ));
      }
      if (r.bridge) {
        // deck, parapets and piers (Bali Mandara toll road)
        const rot = Math.atan2(-ub, ua),
          bx = (lx, ly, lz, t, o, h) =>
            B.wall.push(place(
              new THREE.BoxGeometry(lx, ly, lz).rotateY(rot),
              a0 + ua * t + va * o,
              b0 + ub * t + vb * o,
              y + h
            ));
        bx(L + 1, 1.6, r.w, L / 2, 0, 1.4);
        for (const s of [-1, 1]) bx(L + 1, 1.1, 0.4, L / 2, s * (r.w / 2 - 0.2), 2.7);
        for (let t = 20; t < L; t += 45) bx(1.6, 9, r.w * 0.8, t, 0, -3.6);
      }
      const hw = r.w / 2,
        dual = !r.oneway && r.lanes >= 4,
        med = dual ? 1.5 : 0,
        lane = (hw - med) / (dual ? r.lanes / 2 : r.lanes / 2);
      // at a bend the asphalt runs on far enough to close the gap on its outer side
      const over = (p, q, n) => {
        if (!p || !n) return 0;
        const t = Math.abs(Math.atan2(
          (q[0] - p[0]) * (n[1] - q[1]) - (q[1] - p[1]) * (n[0] - q[0]),
          (q[0] - p[0]) * (n[0] - q[0]) + (q[1] - p[1]) * (n[1] - q[1])
        ));
        return hw * Math.tan(Math.min(t, 1.6) / 2);
      };
      strip(
        B.road,
        -hw,
        hw,
        -over(r.pts[k - 1], r.pts[k], r.pts[k + 1]),
        L + over(r.pts[k], r.pts[k + 1], r.pts[k + 2]),
        0.12
      );
      for (const s of [-1, 1]) {
        strip(B.roadline, s * (hw - 0.6), s * (hw - 0.4), 0, L, 0.16); // edge lines
        if (dual) strip(B.roadline, s * (med + 0.15), s * (med + 0.35), 0, L, 0.16);
        for (let j = 1; j < (dual ? r.lanes / 2 : 1); j++) {
          const o = s * (med + lane * j);
          for (let t = 0; t < L - 3; t += 12)
            strip(B.roadline, o - 0.08, o + 0.08, t, Math.min(L, t + 3), 0.16);
        }
      }
      if (r.oneway) {
        for (let j = 1; j < r.lanes; j++) {
          const o = -hw + (r.w * j) / r.lanes;
          for (let t = 0; t < L - 3; t += 12)
            strip(B.roadline, o - 0.08, o + 0.08, t, Math.min(L, t + 3), 0.16);
        }
      } // one carriageway
      else if (dual)
        strip(B.metal, -0.4, 0.4, 0, L, 0.9); // the concrete barrier on the median
      else
        for (let t = 0; t < L - 3; t += 10) strip(B.roadline, -0.08, 0.08, t, t + 3, 0.16); // centre line
    }
  if (ap.trenchG) {
    // the road under a taxiway bridge (CGK EC1 / EC2)
    yield 'trench';
    const { cars, ...T } = buildTrench(ap.trenchG);
    for (const [k, gs] of Object.entries(T)) for (const g of gs) (B[k] ||= []).push(place(g, 0, 0, y));
    grp.add(buildCars(ap, cars, W, y - ap.trenchG.depth + 0.12));
  }
  yield 'rails';
  // KUL: rail tracks: ballast, sleepers' tone, two rails; a train stands on the first long straight of each line
  const trains = new Map();
  for (const r of ap.railsG || [])
    for (let k = 0; k + 1 < r.pts.length; k++) {
      const [a0, b0] = r.pts[k], [a1, b1] = r.pts[k + 1], L = Math.hypot(a1 - a0, b1 - b0);
      if (L < 0.5) continue;
      const ua = (a1 - a0) / L,
        ub = (b1 - b0) / L,
        rot = Math.atan2(-ub, ua),
        mono = r.name !== 'ERL' && r.name !== 'KA',
        h0 = r.hs ? r.hs[k] : 0,
        h1 = r.hs ? r.hs[k + 1] : 0,
        up = Math.max(h0, h1) > 0.05;
      const bx = (part, lx, ly, lz, t, o, h) =>
        (B[part] ||= []).push(slope(
          place(
            new THREE.BoxGeometry(lx, ly, lz).rotateY(rot),
            a0 + ua * t - ub * o,
            b0 + ub * t + ua * o,
            y + h
          ),
          a0,
          b0,
          ua,
          ub,
          L,
          h0,
          h1
        ));
      if (up) {
        const th = r.flyover || mono ? 1.3 : 7.4;
        bx('wall', L + 0.4, th, mono ? 3.6 : 5, L / 2, 0, 0.4 - th / 2);
        if (r.flyover || mono)
          for (let t = Math.min(10, L / 2); t < L; t += 28) bx('wall', 1.6, 7.3, 1.6, t, 0, -4.4);
      } else
        bx(mono ? 'wall' : 'nus_concrete', L + 0.4, 0.5, mono ? 3.4 : 4.2, L / 2, 0, 0.15);
      for (const s of [-1, 1]) bx('dark', L + 0.2, 0.18, 0.12, L / 2, s * (mono ? 0.9 : 0.72), 0.49);
      if (!mono && r.name !== 'KA')
        for (let t = 25; t < L; t += 50) {
          bx('metal', 0.25, 6.6, 0.25, t, 2.6, 3.6);
          bx('metal', 0.15, 0.15, 2.8, t, 1.3, 6.3);
        } // the overhead line's masts
      const cars = mono ? 3 : 4, cl = mono ? 12.5 : 17, key = r.name + (mono ? r.flyover : ''); // aerotrain: three cars; KLIA Ekspres / Transit: four
      if (!trains.has(key) && h0 === h1 && L > cars * cl + 6) {
        trains.set(key, 1);
        const y0 = 0.7;
        for (let i = 0; i < cars; i++) {
          const t = L / 2 + (i - (cars - 1) / 2) * (cl + 0.5);
          bx('nus_white', cl, 1.5, 2.8, t, 0, y0 + 0.95);
          bx('glass', cl - 0.3, 1.1, 2.82, t, 0, y0 + 2.2);
          bx('nus_white', cl, 0.7, 2.7, t, 0, y0 + 3.05);
          bx(mono ? 'nus_grey' : 'accent', cl, 0.3, 2.86, t, 0, y0 + 0.6);
        }
      }
    }
  yield 'woods';
  // (KNO): ponds, a hand's breadth over the grass, and the woods inside the fence
  for (const P of ap.pondsG || []) {
    const pos = [];
    for (const t of THREE.ShapeUtils.triangulateShape(P.map(([a, b]) => new THREE.Vector2(a, b)), [])) {
      const [p, q, r] = t.map((i) => P[i]),
        up = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0;
      for (const c of up ? [p, q, r] : [p, r, q]) pos.push(c[0], 0.14, c[1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    (B.pond ||= []).push(place(g, 0, 0, y));
  }
  if ((ap.woodsG || []).length) {
    const w = yield* buildWoods(ap, W, y);
    if (w) {
      w.userData.small = true;
      grp.add(w);
    }
  }
  yield 'fence';
  // the perimeter fence: posts every 12 m, the mesh as three thin wires
  for (const P of ap.fencesG || [])
    for (let k = 0; k + 1 < P.length; k++) {
      const [a0, b0] = P[k], [a1, b1] = P[k + 1], L = Math.hypot(a1 - a0, b1 - b0);
      if (L < 0.5) continue;
      const ua = (a1 - a0) / L, ub = (b1 - b0) / L, rot = Math.atan2(-ub, ua);
      for (const h of [0.5, 1.5, 2.5])
        (B.fence ||= []).push(place( // a wire is one upright strip, a post two crossed ones (drawn from both sides)
          new THREE.PlaneGeometry(L, 0.07).rotateY(rot),
          a0 + ua * L / 2,
          b0 + ub * L / 2,
          y + h
        ));
      for (let t = 0; t < L; t += 12)
        for (const turn of [0, Math.PI / 2])
          B.fence.push(place(
            new THREE.PlaneGeometry(0.1, 2.7).rotateY(rot + turn).translate(0, 1.35, 0),
            a0 + ua * t,
            b0 + ub * t,
            y
          ));
    }
  // published obstacles: red and white masts with a red light on top (the radar sensor under its dome)
  for (const q of ap.mastsG || []) {
    const H = Math.max(4, q.topM - ap.elev), n = Math.max(3, Math.round(H / 5)), w = H > 25 ? 1.6 : 0.6;
    if (q.mark === 'radar') {
      B.wall.push(place(
        new THREE.CylinderGeometry(3, 4, H - 9, 10).translate(0, (H - 9) / 2, 0),
        q.p[0],
        q.p[1],
        y
      ));
      (B.nus_white ||= []).push(place(new THREE.SphereGeometry(6, 16, 10).translate(0, H - 6, 0), q.p[0], q.p[1], y));
    }
    else
      for (let i = 0; i < n; i++)
        (B[i % 2 ? 'nus_white' : 'nus_red'] ||= []).push(place(
          new THREE.BoxGeometry(w, H / n, w).translate(0, (i + 0.5) * H / n, 0),
          q.p[0],
          q.p[1],
          y
        ));
    (B.obst ||= []).push(place(new THREE.SphereGeometry(0.55, 8, 6).translate(0, H + 0.4, 0), q.p[0], q.p[1], y));
  }
  // Changi: the Jewel (glass dome with a rain vortex) in front of Terminal 1
  if (ap.jewelG) {
    // Jewel from the structures file (white-bluish glazed dome, dented centre)
    const J = buildJewel(ap.jewelG.pts[0], ap.jewelG.pts[1], ap.jewelG.r, ap.jewelG.h);
    for (const g of J.jglass) B.jewel.push(place(g, 0, 0, y));
    for (const g of J.white) B.twhite.push(place(g, 0, 0, y));
  }
  // hangars and fuel farm away from the terminal (chart airports have their own buildings)
  const t0 = ap.chart || ap.aero ? null : ap.terminals[0];
  if (!ap.chart && !ap.aero) {
    const hb = ap.side * ((t0 ? t0.d : 280) + 230);
    const nh = ap.layout.hangars || 2;
    for (let i = 0; i < nh; i++) {
      const a = (t0 ? t0.s0 : -600) - 220 - i * 170;
      box('metal', a, hb, 0, 110, 120, 20);
      gable('roof2', a, hb, 20, 112, 122, 8);
    }
    for (let i = 0; i < 3; i++)
      B.metal.push(place(
        new THREE.CylinderGeometry(12, 12, 11, 14).translate(0, 5.5, 0),
        (t0 ? t0.s1 : 600) + 260 + i * 34,
        ap.side * ((t0 ? t0.d : 280) + 260),
        y
      ));
  }

  // Chart buildings: footprints from the chart extruded to their height, a roof slab, and the airport's
  // identity on the main terminals (CGK pendopo roofs and the T3 wave, KNO wave, PLM limas, BDO julang
  // ngapak gables, Changi glass); the name sign faces the stands.
  // graph aerodromes: terminal footprints from the graph's structures, built as dark brown Javanese
  // joglo pavilions (src/joglo.js); the name sign on the face toward the terminal's stands.
  function warehouse(pts, H) {
    let P = pts.map(([a, b]) => [a, b]);
    let ar = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      ar += p[0] * q[1] - q[0] * p[1];
    }
    if (ar < 0) P = P.reverse();
    const wp = [], n = P.length;
    for (let i = 0; i < n; i++) {
      const [a0, b0] = P[i], [a1, b1] = P[(i + 1) % n];
      wp.push(a0, 0, b0, a1, H, b1, a1, 0, b1, a0, 0, b0, a0, H, b0, a1, H, b1);
    }
    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    walls.computeVertexNormals();
    const tri = THREE.ShapeUtils.triangulateShape(P.map(([a, b]) => new THREE.Vector2(a, b)), []), rp = [];
    for (const [i0, i1, i2] of tri) for (const k of [i0, i2, i1]) rp.push(P[k][0], H, P[k][1]);
    const roof = new THREE.BufferGeometry();
    roof.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    roof.computeVertexNormals();
    return { walls, roof };
  }
  function* graphBuildings() {
    let lastB = '';
    for (const bd of ap.buildingsG) {
      yield 'building after ' + lastB;
      lastB = `${bd.style || ''} ${bd.name || ''}`;
      // CGK Terminal 3 is a glass box under a cantilevered white roof (src/terminal3.js); the rest stay joglo
      // Kualanamu's main terminal is built the same way (glass hall under a white cantilevered roof)
      // the v2 Kualanamu terminal (WIMM.structures.json "kno-terminal") has its own five-unit roof
      const isKno = bd.style === 'kno-terminal';
      const isT3 = !isKno
        && ((ap.id === 'CGK' && /^TERMINAL\s*3$/i.test(bd.name || ''))
          || (ap.id === 'KNO' && /TERMINAL/i.test(bd.name || '')));
      // a contemporary glass terminal with a winged aluminium roof where the graph says so (WIBB)
      const isWing = bd.style === 'contemporary-glass-wing';
      // a plain cargo warehouse (v2 airports' derived CARGO VILLAGE): pale walls under a flat metal roof
      if (bd.style === 'warehouse') {
        const W = warehouse(bd.pts, 14);
        B.wall.push(place(W.walls, 0, 0, y));
        B.metal.push(place(W.roof, 0, 0, y));
        continue;
      }
      const R = bd.roof || {};
      // Husein Sastranegara (WICC.structures.json): the glass-and-concrete terminal under square
      // tiered roofs, hangars with big sliding doors, workshop sheds (src/bdo-buildings.js)
      // Sultan Hasanuddin (WAAA.structures.json): the folded-roof terminal, the wavy main building, open hangars
      // Penang International (WMKP.structures.json): the barrel-roofed gate building with its taller centre span,
      // the car park, the cargo blocks and the green kerb canopies (src/pen-buildings.js)
      if (/^pen-/.test(bd.style || '')) {
        const st = bd.style,
          J = st === 'pen-terminal'
            ? buildPenTerminal(bd.pts, { height: R.heightM, spanM: R.spanM, spanHeightM: R.spanHeightM })
            : st === 'pen-carpark'
              ? buildPenCarPark(bd.pts, R)
              : st === 'pen-canopy' ? buildPenCanopy(bd.pts, R) : buildPenBlock(bd.pts, R);
        // darker glass and grey aluminium (the verbal description), the roof in the look's silver
        for (const [k, part] of [
          ['glass', 'glass'],
          ['roof', 'roof'],
          ['soffit', 't3fascia'],
          ['fascia', 'alu'],
          ['columns', 'alu'],
          ['ribs', 'alu'],
          ['alu', 'alu'],
          ['dark', 'dark'],
          ['wall', 'wall'],
          ['metal', 'metal'],
          ['green', 'cgreen']
        ])
          for (const g of J[k] || []) B[part].push(place(g, 0, 0, y));
        if (J.sign)
          signs.push({ text: look.sign || ap.name.toUpperCase(), sub: `${ap.id} · ${ap.icao}`, ...J.sign });
        continue;
      }
      // the terminals of Daxing, Dubai and Suvarnabhumi (src/far-terminals.js)
      if (isFarStyle(bd.style)) {
        yield 'terminal';
        const T = buildFar(ap, bd);
        for (const [k, gs] of Object.entries(T.parts))
          for (const g of gs) (B[k] ||= []).push(place(g, 0, 0, y));
        if (T.signs) signs.push(...T.signs);
        if (T.walls) farWalls.push(...T.walls);
        continue;
      }
      // the airports traced from the map: bodies and roof parts (src/nusantara-buildings.js)
      // or the drawn parts of PDG and SIN (src/landmark-buildings.js)
      const isLm = isLandmark(bd.style), isNus = isLm || /^nus-/.test(bd.style || '');
      if (isNus) {
        const parts = isLm
          ? buildLandmark(bd.pts, bd.style, R, (d) => `nus_${NUS_COLORS[R.color] ? R.color : d}`)
          : buildNus(bd.pts, bd.style, R);
        for (const [k, gs] of Object.entries(parts))
          if (k === 'cars') grp.add(buildCars(ap, gs, W, y));
          else
            for (const g of gs) (B[k] ||= []).push(place(g, 0, 0, y));
        if (!R.sign) continue;
      }
      const isUpg = /^upg-/.test(bd.style || '');
      if (bd.style === 'upg-hangar') {
        const J = buildOpenHangar(bd.pts, R);
        for (const [k, part] of [['wall', 'metal'], ['roof', 'roof2'], ['door', 'hdoor'], ['dark', 'dark']])
          for (const g of J[k] || []) B[part].push(place(g, 0, 0, y));
        continue;
      }
      const isBdo = /^bdo-/.test(bd.style || '');
      if (isBdo) {
        const J = bd.style === 'bdo-terminal'
          ? buildBdoTerminal(bd.pts, R)
          : bd.style === 'bdo-hangar' ? buildHangar(bd.pts, R) : buildShed(bd.pts, R);
        for (const [k, part] of [
          ['wall', 'wall'],
          ['frame', 'tframe'],
          ['glass', 'glass'],
          ['roof', bd.style === 'bdo-terminal' ? 'roof' : 'metal'],
          ['roof2', 'roof2'],
          ['dark', 'dark'],
          ['door', 'hdoor']
        ])
          for (const g of J[k] || []) B[part].push(place(g, 0, 0, y));
        if (bd.style !== 'bdo-terminal') continue;
      }
      if (/^changi-/.test(bd.style || '')) {
        // Changi terminals (src/changi.js)
        const J = buildChangiTerminal(bd.pts, bd.style, { height: R.heightM, pier: R.pier });
        for (const [k, part] of [
          ['glass', 't3glass'],
          ['roof', 't3roof'],
          ['fascia', 't3fascia'],
          ['dark', 'dark'],
          ['solar', 'csolar'],
          ['skylight', 'cskylight'],
          ['fins', 'cfin'],
          ['canopy', 'alu'],
          ['deck', 'cdeck'],
          ['deck4', 'cdeck4'],
          ['green', 'cgreen'],
          ['white', 'twhite']
        ])
          for (const g of J[k] || []) B[part].push(place(g, 0, 0, y));
        if (R.pier) continue;
      }
      const J = isUpg
        ? (bd.style === 'upg-wave'
          ? buildWaveTerminal(bd.pts, { height: R.heightM })
          : buildFoldedTerminal(bd.pts, { height: R.heightM, rise: R.riseM }))
        : isKno
          ? buildKnoTerminal(bd.pts, {
            height: R.heightM,
            units: R.units,
            rise: R.riseM,
            ...(R.overhangM ? { overhang: R.overhangM } : {}),
            skylights: R.skylights
          })
          : isBdo || isNus
            ? {}
            : isWing
              ? buildWingTerminal(bd.pts, {
                wallH: R.wallHeightM,
                mainW: R.mainWidthM,
                overhang: R.overhangM,
                wingsAt: R.wingsAt || 'ends'
              })
              : isT3
                ? buildTerminal3(bd.pts)
                : /^changi-/.test(bd.style || '') ? {} : buildJoglo(bd.pts, { anchor: bd.anchor });
      const parts = isUpg
        ? [
          ['glass', 't3glass'],
          ['roof', 't3roof'],
          ['soffit', 't3fascia'],
          ['fascia', 'alu'],
          ['columns', 't3fascia']
        ]
        : isKno
          ? [
            ['glass', 't3glass'],
            ['roof', 'alu'],
            ['soffit', 't3fascia'],
            ['fascia', 'alu'],
            ['skylight', 'glass'],
            ['columns', 't3fascia']
          ]
          : isWing ? [['glass', 't3glass'], ['main', 't3roof'], ['alu', 'alu'], ['dark', 'dark']]
            : isT3 ? [['glass', 't3glass'], ['roof', 't3roof'], ['fascia', 't3fascia'], ['dark', 'dark']]
              : [
                ['walls', 'jwall'],
                ['roofs', 'jroof'],
                ['roofs2', 'jroof2'],
                ['wood', 'jwood'],
                ['glass', 'jglass']
              ];
      for (const [k, part] of parts) for (const g of J[k] || []) B[part].push(place(g, 0, 0, y));
      // stands of this terminal (building "TERMINAL 1" ↔ node terminal "Terminal 1")
      const T = ap.terminals.find((t) => t.name.toUpperCase() === bd.name.toUpperCase());
      const sts = T ? T.stands : [];
      if (!sts.length) continue;
      let na = 0, nb = 0;
      for (const st of sts) {
        na += st.na;
        nb += st.nb;
      }
      const L0 = Math.hypot(na, nb);
      if (!L0) continue;
      na /= L0;
      nb /= L0;
      // polygon edge facing the stands (outward normal closest to -n), longest such edge
      const P = bd.pts, n = P.length;
      let cx = 0, cy = 0;
      for (const [a, b] of P) {
        cx += a / n;
        cy += b / n;
      }
      let best = null;
      for (let k = 0; k < n; k++) {
        const [a0, b0] = P[k], [a1, b1] = P[(k + 1) % n], len = Math.hypot(a1 - a0, b1 - b0);
        let ea = -(b1 - b0) / len, eb = (a1 - a0) / len;
        const ma = (a0 + a1) / 2, mb = (b0 + b1) / 2;
        if ((ma - cx) * ea + (mb - cy) * eb < 0) {
          ea = -ea;
          eb = -eb;
        }
        const score = -(ea * na + eb * nb) * Math.min(len, 300);
        if (!best || score > best.score) best = { score, ma, mb, ea, eb, len };
      }
      if (best)
        signs.push({
          text: look.sign || 'SOEKARNO-HATTA',
          sub: bd.name.toUpperCase(),
          a: best.ma + best.ea * (isKno ? (R.overhangM || 7) + 0.4 : 1.2),
          b: best.mb + best.eb * (isKno ? (R.overhangM || 7) + 0.4 : 1.2),
          h: isNus ? R.heightM + 1.6 : isKno ? R.heightM + 0.4 : 13,
          len: Math.min(90, best.len * 0.5),
          na: -best.ea,
          nb: -best.eb
        });
    }
    // passenger boarding bridges at every passenger stand (src/jetbridge.js)
    const jbOpt = ap.aero.jetbridges || {}, jbSkip = new Set(jbOpt.skipStands || []); // stands without a bridge (WSSS F11)
    yield 'jet bridges';
    const JB = yield* buildJetBridges(
      (PROPS_ONLY.has(ap.id) ? [] : ap.stands).map((st) => ({ ...st, termName: ap.terminals[st.term]?.name })).filter((st) => !st.remote && !jbSkip.has(st.nodeId) && !/^REMOTE\b/i.test(st.termName || '')),
      ap.buildingsG,
      jbOpt
    ); // per-airport options (aerodrome.json "jetbridges"); never at cargo or remote stands
    for (const [k, part] of [['white', 'jbwhite'], ['dark', 'jbdark'], ['glass', 'jbglass']])
      for (const g of JB[k]) B[part].push(place(g, 0, 0, y));
    ap.jetBridges = JB.info;
    if (farWalls.length) {
      const seen = [];
      for (const q of [...JB.info.map((i) => i.root), ...(ap.staticBridges || []).map((P) => P[0])]) {
        if (!q || seen.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 5)) continue;
        seen.push(q);
        const K = fixedLink(q, farWalls);
        if (K) for (const [k, part] of [['white', 'jbwhite'], ['glass', 'jbglass']]) for (const g of K[k]) B[part].push(place(g, 0, 0, y));
      }
    }
    // the bridges of Changi's other stands: rotunda, tunnel, cab and one leg each, folded away along the building
    for (const P of ap.staticBridges || []) {
      const n = P.length, bx = (part, p, q, h0, h1, w, over = 0) => {
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, rot = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
        B[part].push(place(
          new THREE.BoxGeometry(L + over, h1 - h0, w).rotateY(rot),
          (p[0] + q[0]) / 2,
          (p[1] + q[1]) / 2,
          y + (h0 + h1) / 2
        ));
      };
      const rot = (part, p, r, h0, h1) =>
        B[part].push(place(new THREE.CylinderGeometry(r, r, h1 - h0, 10).translate(0, (h1 + h0) / 2, 0), p[0], p[1], y));
      rot('jbwhite', P[0], 2.4, 3.9, 7.4);
      rot('jbwhite', P[0], 0.7, 0, 3.9);
      for (let i = 1; i < n; i++) {
        bx('jbwhite', P[i - 1], P[i], 4.1, 7, 3);
        bx('jbglass', P[i - 1], P[i], 5.2, 6.2, 3.06, -4);
      }
      const e = P[n - 1], d = P[n - 2], L = Math.hypot(e[0] - d[0], e[1] - d[1]) || 1, u = [(e[0] - d[0]) / L, (e[1] - d[1]) / L];
      bx('jbwhite', e, [e[0] + u[0] * 3.6, e[1] + u[1] * 3.6], 3.8, 7.2, 4);
      bx('jbdark', [e[0] - u[0] * 6.5, e[1] - u[1] * 6.5], [e[0] - u[0] * 5.7, e[1] - u[1] * 5.7], 0, 4.1, 2.4);
    }
  }

  function chartBuildings() {
    const C = ap.chart, st = look.style || '';
    const sorted = C.bld.map((b, i) => ({ ...b, i })).sort((p, q) => q.m2 - p.m2);
    const main = new Set(sorted.filter((b) => b.m2 > 6000).slice(0, 4).map((b) => b.i));
    C.bld.forEach((bd, i) => {
      const P = bd.p, n = P.length;
      const isMain = main.has(i);
      const glassy = st === 'changi' && bd.m2 > 3000;
      let H = bd.h;
      if (st === 'cgk' && isMain && bd.obb[4] / Math.max(1, bd.obb[5]) < 4) H = 9; // pavilion rings are low
      const wall = [], pos = [];
      for (let k = 0; k < n; k++) {
        const [a0, b0] = P[k], [a1, b1] = P[(k + 1) % n];
        pos.push(a0, 0, b0, a1, 0, b1, a1, H, b1, a0, 0, b0, a1, H, b1, a0, H, b0);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      wall.push(g);
      for (const w of wall) B[glassy ? 'glass' : 'wall'].push(place(w, 0, 0, y));
      // roof slab (triangulated footprint)
      const v2 = P.map(([a, b]) => new THREE.Vector2(a, b));
      const tri = THREE.ShapeUtils.triangulateShape(v2, []);
      const rp = [];
      for (const [i0, i1, i2] of tri) for (const k of [i0, i2, i1]) rp.push(P[k][0], H, P[k][1]);
      const rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
      rg.computeVertexNormals();
      B[isMain ? 'roof' : 'roof2'].push(place(rg, 0, 0, y + 0.05));
      if (!isMain) return;
      const [ca, cb, ua, ub, hl, hw] = bd.obb, rot = Math.atan2(-ub, ua), L = hl * 2, D = hw * 2;
      const elong = hl / Math.max(1, hw);
      if (st === 'cgk') {
        if (elong >= 4)
          wave('roof', ca, cb, H, L * 0.98, D + 10, 9, 3, rot); // Terminal 3
        else {
          // Terminal 1 / 2: Javanese tiered roofs along the ring
          let last = null;
          for (const [a, b] of P) {
            if (last && Math.hypot(a - last[0], b - last[1]) < 42) continue;
            tiered('roof', a, b, H, 26, 26, 2, 6);
            last = [a, b];
          }
        }
      } else if (st === 'wave' || ap.layout.terminals?.[0]?.style === 'wave')
        wave('roof', ca, cb, H, L, D + 12, 10, 2, rot);
      else if (st === 'limas' || ap.layout.terminals?.[0]?.style === 'limas')
        tiered('roof', ca, cb, H, L * 0.95, D + 10, 3, Math.max(7, D * 0.18), rot);
      else if (st === 'julang')
        horned('roof', ca, cb, H, L * 0.9, D + 10, Math.max(8, D * 0.22), 0.5, 10, rot);
      else if (st === 'joglo') {
        // Javanese joglo: a steep, tall centre (brunjung) over a wide low skirt
        tiered('roof', ca, cb, H, L * 0.98, D + 12, 1, Math.max(4, D * 0.1), rot);
        tiered(
          'roof2',
          ca,
          cb,
          H + Math.max(4, D * 0.1),
          L * 0.55,
          D * 0.6 + 6,
          2,
          Math.max(6, D * 0.2),
          rot
        );
      }
      else if (st === 'changi') { /* flat glass halls */ }
      else gable('roof', ca, cb, H, L, D + 8, Math.max(8, D * 0.25), rot);
    });
    // sign on the largest terminal, facing its stands
    const big = sorted[0];
    if (big) {
      const [ca, cb, ua, ub, hl, hw] = big.obb;
      let na = 0, nb = 0;
      for (const s of ap.stands) {
        const d = Math.hypot(s.a - ca, s.b - cb);
        if (d < hl + 400) {
          na += s.na;
          nb += s.nb;
        }
      }
      const L = Math.hypot(na, nb);
      if (L > 0) {
        na /= L;
        nb /= L;
        const off = Math.abs(na * -ub + nb * ua) > 0.5 ? hw : hl; // distance from the centre to the face toward the stands
        signs.push({
          text: look.sign || ap.name.toUpperCase(),
          sub: `${ap.id} · ${ap.icao}`,
          a: ca - na * (off + 0.6),
          b: cb - nb * (off + 0.6),
          h: big.h + 2,
          len: Math.min(90, hl * 1.2),
          na,
          nb
        });
      }
    }
  }

  const C = (v, d) => new THREE.Color(v || d);
  const mats = {
    wall: lam(C(look.wall, '#e6e2da')), glass: lam(C(look.glass, '#5f7f9c')), roof: lam(C(look.roof, '#9aa6b1'), { side: THREE.DoubleSide }),
    roof2: lam(C(look.roof2, '#7a8590'), { side: THREE.DoubleSide }), accent: lam(C(look.accent, '#d8a63c'), { side: THREE.DoubleSide }),
    metal: lam(C('#b9c1c8'), { side: THREE.DoubleSide }), dark: lam(C('#333333')),
    tframe: lam(C('#d8d4ca')), hdoor: lam(C('#7f8b95')), // BDO concrete frame, hangar door leaves
    jwall: lam(C(JOGLO_COLORS.wall)), jroof: lam(C(JOGLO_COLORS.roof), { side: THREE.DoubleSide, flatShading: true }),
    jroof2: lam(C(JOGLO_COLORS.roof2), { side: THREE.DoubleSide, flatShading: true }), jwood: lam(C(JOGLO_COLORS.wood)), jglass: lam(C(JOGLO_COLORS.glass)),
  };
  nightMats.push([mats.glass, new THREE.Color(0xc9a060)]);
  nightMats.push([mats.jglass, new THREE.Color(0xd8a050)]);
  // T3 curtain wall (texture in world metres, warm glow at night) and the jet bridges
  mats.t3fascia = lam(C('#c3c8cd'), { side: THREE.DoubleSide });
  mats.alu = lam(C('#c4cbd1'), { side: THREE.DoubleSide }); // v1.11 brushed aluminium (winged roof); at PEN, DPS and KUL too, which have no such glass
  if (B.t3glass.length) {
    const tex = t3GlassTexture();
    mats.t3glass = lam(0xffffff, { map: tex, emissiveMap: tex, emissive: 0x000000 });
    mats.t3roof = lam(C('#f4f4f1'));
    nightMats.push([mats.t3glass, new THREE.Color(0x8c6a40)]);
  }
  if (B.csolar.length || B.twhite.length || B.jewel.length || B.cskylight.length) {
    // Changi
    mats.csolar = lam(C('#22324c'));
    mats.cdeck = lam(C('#a7aaa8'));
    mats.cdeck4 = lam(C('#7c6e62'));
    mats.cgreen = lam(C('#5d7d44'));
    mats.cfin = lam(C('#8a939b'), { side: THREE.DoubleSide });
    mats.cskylight = lam(C('#a9c9dc'), { side: THREE.DoubleSide });
    mats.twhite = lam(C('#f2f2ee'));
    mats.tstrip = lam(C('#2f74d8'));
    mats.tcab = lam(C('#26343e'), { side: THREE.DoubleSide });
    mats.tdome = lam(C('#efe5c6'));
    mats.tred = lam(C('#8c1010'));
    const jt = jewelTexture();
    mats.jewel = lam(0xffffff, { map: jt, emissiveMap: jt, side: THREE.DoubleSide });
    nightMats.push(
      [mats.tstrip, new THREE.Color(0x36c4ff)],
      [mats.tcab, new THREE.Color(0x4f7aa0)],
      [mats.tdome, new THREE.Color(0xc89a38)],
      [mats.tred, new THREE.Color(0xff2222)],
      [mats.jewel, new THREE.Color(0x5f7f98)],
      [mats.cskylight, new THREE.Color(0x9a8050)]
    );
  }
  if (B.cgreen.length && !mats.cgreen)
    mats.cgreen = lam(C('#5d7d44')); // PEN kerb canopies (green roofs) outside Changi
  mats.road = lam(C('#3b3e42'));
  mats.roadline = lam(C('#e6e6e0')); // v1.14 roads
  mats.jbwhite = lam(C(JETBRIDGE_COLORS.white));
  mats.jbdark = lam(C(JETBRIDGE_COLORS.dark));
  mats.jbglass = lam(C(JETBRIDGE_COLORS.glass));
  nightMats.push([mats.jbglass, new THREE.Color(0xb88a50)]);
  for (const [k, c] of Object.entries(NUS_COLORS))
    if (B[`nus_${k}`]) mats[`nus_${k}`] = lam(C(c), { side: THREE.DoubleSide, flatShading: true });
  for (const [k, c] of Object.entries(SOFFITS)) if (B[k]) mats[k] = lam(C(c));
  Object.assign(mats, farMaterials(B, lam, nightMats));
  if (B.fence) mats.fence = mats.metal;
  if (B.pond) mats.pond = lam(C('#3c5a52'));
  if (B.obst) {
    mats.obst = lam(C('#c01818'));
    nightMats.push([mats.obst, new THREE.Color(0xff2020)]);
  }
  yield* dropHiddenFaces(B, y, (k) => SMALL.has(k));
  for (const [k, list] of Object.entries(B))
    if (list.length) {
      yield 'merge ' + k;
      if (!mats[k]) {
        console.warn('airport part without a material', ap.id, k);
        mats[k] = mats.wall;
      }
      const m = add(yield* mergeSlices(list, !!(mats[k].map || mats[k].emissiveMap)), mats[k]);
      if (SMALL.has(k)) m.userData.small = true;
    }
  // signs (one texture per terminal)
  for (const s of signs) {
    const h = 4.2, w = s.len;
    const g = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
    // face the apron: plane normal toward -n (toward the runway)
    const ang = Math.atan2(-s.na, -s.nb); // rotation about y in the runway frame
    const m = new THREE.MeshLambertMaterial({ map: signTexture(s.text, s.sub), emissive: 0x000000 });
    m.emissiveMap = m.map;
    nightMats.push([m, new THREE.Color(0xffffff)]);
    add(place(g, s.a, s.b, y + s.h, ang + Math.PI / 2 * 0), m);
  }

  yield 'lights';
  // ---------------- lights ----------------
  // crisp lights: a hard-edged disc sprite (PT, no mipmaps) at small pixel sizes instead of the soft
  // gaussian DOT, so each light reads as a sharp point and neighbours stay apart at distance.
  const PT = sharpDot(),
    ptMat = (o) =>
      new THREE.PointsMaterial({
        sizeAttenuation: false,
        map: PT,
        transparent: true,
        depthWrite: false,
        alphaTest: 0.3,
        ...o
      });
  const lightPts = [], lightCols = [];
  const pushL = (a, b, h, c) => {
    const p = W(a, b);
    lightPts.push(p.x, y + h, p.z);
    lightCols.push(c[0], c[1], c[2]);
  };
  // approach lights and PAPI on every runway (procedures land on any of them); positions are worked
  // out in each runway's own frame (ap.runwayOps) and brought back into the airport frame
  const views = ap.runways.map((r) => ap.runwayOps(r.idents[0]));
  const VL = (v, a, b) => {
    const w = v.toWorld(a, b);
    return ap.toLocal(w.x, w.z);
  };
  const pushV = (v, a, b, h, c) => {
    const l = VL(v, a, b);
    pushL(l.a, l.b, h, c);
  };
  const AL_CL = [0.5, 0.475, 0.425]; // approach centre line: half of the crossbars' [1, 0.95, 0.85]
  for (const v of views)
    for (const dir of [0, 1]) {
      // approach lights
      const { sg, thrA } = v.rwyEnd(dir), disp = v.displaced(v.idents[dir]);
      // per landing runway: from the aerodrome ("approachLights", WMKP), else from the real-world table
      // (APPROACH_LIGHTS, v1.14 twenty-fourth round, from each AIP's AD 2.14). Types: cat1 (centre-line barrettes every
      // 30 m to lengthM, crossbars every 150 m widening outward), cat2 (cat1 plus red side-row barrettes over the inner
      // 270 m), simple (single centre-line lights every 60 m, one 30 m crossbar at 300 m), mals (the same with bars of five lights), none. A runway end with
      // no entry keeps the generic pattern. (v1.14 twenty-ninth round: an aerodrome's "none" is kept; it used to fall through to cat1.) (barrettes every 30 m from 60 to 900 m, one crossbar at 300 m).
      const ident = v.idents[dir];
      const AA = ap.aero && ap.aero.approachLights && ap.aero.approachLights[ident];
      const AL = AA
        ? {
          type: AA.type === 'simple' || AA.type === 'mals' || AA.type === 'cat2' || AA.type === 'none'
            ? AA.type
            : 'cat1',
          lengthM: AA.lengthM
        }
        : APPROACH_LIGHTS[`${ap.icao} ${ident}`];
      if (AL) {
        if (AL.type === 'none') continue;
        if (ap.layout.pals) {
          // the full precision system as built (ICAO Annex 14, barrette centre line): five-light barrettes every 30 m,
          // crossbars 150 and 300 m out, red side rows over the inner 270 m (category II / III); in the pavement
          // before a displaced threshold
          for (let d = 30; d <= (AL.lengthM || 900); d += 30) {
            const h = d <= disp + 20 ? 0.5 : 1.2 + (d - disp) * 0.003;
            for (const bb of [-2, -1, 0, 1, 2]) pushV(v, thrA - sg * d, bb, h, AL_CL);
            if (d === 300 || d === 150)
              for (let bb = 4; bb <= 15; bb += d === 300 ? 1.5 : 2.2)
                for (const s2 of [-1, 1]) pushV(v, thrA - sg * d, s2 * bb, h, [1, 0.95, 0.85]);
            if (AL.type === 'cat2' && d <= 270)
              for (const bb of [9, 10.5, 12])
                for (const s2 of [-1, 1]) pushV(v, thrA - sg * d, s2 * bb, h, [1, 0.12, 0.1]);
          }
          continue;
        }
        const mals = AL.type === 'mals',
          simple = AL.type === 'simple' || mals,
          Lm = AL.lengthM || (simple ? 420 : 900);
        for (let d = simple ? 60 : 30; d <= Lm; d += simple ? 60 : 30) {
          const h = 1.5 + d * 0.003;
          // centre-line lights are low intensity: half the brightness of the crossbars
          for (const bb of mals ? [-2, -1, 0, 1, 2] : simple ? [0] : [-1.5, 0, 1.5])
            pushV(v, thrA - sg * d, bb, h, AL_CL);
          const half = !simple && d % 150 === 0 ? 6 + d / 30 : simple && d === 300 ? 15 : 0;
          for (let bb = 4.5; bb <= half; bb += 1.5)
            for (const s2 of [-1, 1]) pushV(v, thrA - sg * d, s2 * bb, h, [1, 0.95, 0.85]);
          // CAT II: red side-row barrettes (three lights, 3 m long, inner edge 9 m off the centre line) to 270 m
          if (AL.type === 'cat2' && d <= 270 && d % 150)
            for (const bb of [9, 10.5, 12])
              for (const s2 of [-1, 1]) pushV(v, thrA - sg * d, s2 * bb, h, [1, 0.12, 0.1]);
        }
        continue;
      }
      for (let d = 60; d <= 900; d += 30) {
        if (d !== 300)
          for (const bb of [-1.5, 0, 1.5])
            pushV(v, thrA - sg * d, bb, 1.5 + d * 0.003, AL_CL); // low intensity, as above
        if (d === 300)
          for (let bb = -15; bb <= 15; bb += 1.5) pushV(v, thrA - sg * d, bb, 2.4, [1, 0.95, 0.85]);
      }
    }
  for (const r of ap.runways) {
    // edge + threshold lights on every runway
    for (let s = -r.L2; s <= r.L2; s += 60)
      for (const t of [-r.W2 - 2, r.W2 + 2]) {
        const p = ap.rwPoint(r, s, t);
        pushL(p.a, p.b, 0.5, [1, 1, 0.9]);
      }
    for (const sg of [-1, 1]) {
      const end = r.L2 - ap.displaced(r.idents[sg < 0 ? 0 : 1]);
      for (let t = -r.W2; t <= r.W2; t += 3) {
        const p = ap.rwPoint(r, sg * (end - 1), t);
        pushL(p.a, p.b, 0.4, [0.3, 1, 0.4]);
      }
      // wing bars either side of a displaced threshold
      if (end < r.L2)
        for (let t = r.W2 + 3; t <= r.W2 + 13; t += 2.5)
          for (const s of [-1, 1]) {
            const p = ap.rwPoint(r, sg * end, s * t);
            pushL(p.a, p.b, 0.5, [0.3, 1, 0.4]);
          }
    }
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lightPts, 3));
  lg.setAttribute('color', new THREE.Float32BufferAttribute(lightCols, 3));
  const lights = new THREE.Points(lg, ptMat({ size: 3, vertexColors: true }));
  grp.add(lights);

  // PAPI on every runway, both directions (left of the landing direction)
  const pp = [], pc = [], units = [];
  for (const v of views)
    for (const dir of [0, 1]) {
      const { sg, thrA } = v.rwyEnd(dir);
      // a charted PAPI (aerodrome "papi", WMKP): metres past the threshold, its four units centred leftM off the centre line
      const PP = ap.aero && ap.aero.papi && ap.aero.papi[v.idents[dir]];
      for (let i = 0; i < 4; i++) {
        const l = PP
          ? VL(v, thrA + sg * PP.alongM, -(PP.leftM + (i - 1.5) * 9) * sg)
          : VL(v, thrA + sg * v.aimDist, -(v.W2 + 15 + i * 9) * sg);
        const p = W(l.a, l.b);
        pp.push(p.x, y + 1.2, p.z);
        pc.push(1, 0.2, 0.2);
        units.push(place(new THREE.BoxGeometry(1.6, 1.1, 2.5).translate(0, 0.55, 0), l.a, l.b, y));
      }
    }
  add(merge(units), lam(0x333333));
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
  pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
  const papiPts = new THREE.Points(pg, ptMat({ size: 5, vertexColors: true, fog: false }));
  papiPts.renderOrder = 5;
  grp.add(papiPts);

  // night: taxiway edges (blue), taxi centrelines (green), runway ends (red), active runway centreline
  const np = [], nc = [];
  // in-pavement lights (≤ 0.3 m: centre lines, lead-on, stop bars, clearance bars) are also
  // kept in a 16 m grid, so a wheel rolling over one can thud (padLightsNear)
  const pad = new Map(), PC = 16;
  const pushN = (a, b, h, c, inPave = h <= 0.3) => {
    const p = W(a, b);
    np.push(p.x, y + h, p.z);
    nc.push(c[0], c[1], c[2]);
    if (inPave) {
      const k = `${Math.floor(p.x / PC)},${Math.floor(p.z / PC)}`;
      let l = pad.get(k);
      if (!l) pad.set(k, (l = []));
      l.push(p.x, p.z);
    }
  };
  // x, z and the returned points are in the airport group's own frame (world minus group.position)
  const padLightsNear = (x, z) => {
    const out = [];
    const i0 = Math.floor(x / PC), j0 = Math.floor(z / PC);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const l = pad.get(`${i},${j}`);
        if (l) out.push(l);
      }
    return out;
  };
  const BLUE = [0.25, 0.45, 1], GRN = [0.3, 1, 0.45], RED = [1, 0.15, 0.1];
  const rgl = []; // runway guard lights (wig-wag pairs, animated)
  if (ap.aero) yield* graphLights();
  for (const o of ap.aero ? [] : pairs) {
    if (ap.chart) {
      // centre-line lights only (edges of a chart's free-form paving are not modelled)
      const L = o.hl * 2;
      if (L < 8) continue;
      const ua = (o.B.a - o.A.a) / L, ub = (o.B.b - o.A.b) / L;
      for (let t = 4; t < L; t += 30) pushN(o.A.a + ua * t, o.A.b + ub * t, 0.25, GRN);
      continue;
    }
    if (o.kind !== 'taxiway') continue;
    for (let t = -o.hl; t <= o.hl; t += 45)
      for (const v of [-o.hw - 1, o.hw + 1]) {
        const a = o.a + o.ua * t - o.ub * v, b = o.b + o.ub * t + o.ua * v;
        if (!ap.isPaved(a, b, 0)) pushN(a, b, 0.4, BLUE);
      }
    if (o.A && o.B) {
      const L = o.hl * 2 - 23;
      for (let t = -L / 2; t <= L / 2; t += 18) pushN(o.a + o.ua * t, o.b + o.ub * t, 0.25, GRN);
    }
  }
  const nTaxi = np.length / 3; // what follows belongs to the runway (red ends, centreline), not the taxiways
  for (const r of ap.runways)
    for (const sg of [-1, 1])
      for (let t = -r.W2; t <= r.W2; t += 3) {
        const p = ap.rwPoint(r, sg * (r.L2 + 1), t);
        pushN(p.a, p.b, 0.4, RED);
      }
  for (let a = -ap.L2 + 15; a < ap.L2; a += 30) pushN(a, 0, 0.2, [0.95, 0.95, 0.85]);
  if (ap.layout.pals) {
    // centre-line lights on the other runways as well, and touchdown zone lights (category II / III): pairs of
    // three-light barrettes, 60 m apart over the first 900 m, 9 m off the centre line
    for (const r of ap.runways) {
      if (r.k) for (let s = -r.L2 + 15; s < r.L2; s += 30) {
        const p = ap.rwPoint(r, s, 0);
        pushN(p.a, p.b, 0.2, [0.95, 0.95, 0.85]);
      }
      for (const dir of [0, 1]) {
        const id = r.idents[dir], sg = dir ? -1 : 1, AL = ap.aero && ap.aero.approachLights && ap.aero.approachLights[id];
        if (!AL || AL.type !== 'cat2') continue;
        for (let d = 60; d <= 900; d += 60)
          for (const t of [-12, -10.5, -9, 9, 10.5, 12]) {
            const p = ap.rwPoint(r, -sg * (r.L2 - ap.displaced(id) - d), t);
            pushN(p.a, p.b, 0.2, [0.8, 0.8, 0.72]);
          }
      }
    }
  }
  // graph aerodromes, v2.0 laid out along whole lines (src/taxi-lights.js):
  //   edge lights (blue) only along the painted double edge lines, none on the pavement between grouped taxiways
  //   and none within 50 m of an intersection; centre-line lights (green) on the yellow lines, the only ones in an
  //   intersection (the amber clearance bars across the taxiway are gone); lead-on / lead-off lights (alternating
  //   green / yellow) from the runway centre line to the holding position; runway guard lights (flashing amber
  //   pairs) and stop bars (red, across the taxiway) at every runway holding position.
  function* graphLights() {
    // light points sit ≥ 0.65 m up: the paving's polygon offset would hide in-pavement heights at grazing angles
    const lift = (a, b, h, c) => pushN(a, b, h + 0.45, c, h <= 0.3);
    const LT = ap.aero.lights || {},
      eSp = LT.edgeSpacingM ?? 50,
      cSp = LT.centrelineSpacingM ?? eSp / 2,
      lSp = LT.leadOnSpacingM ?? 15;
    const YEL = [1, 0.85, 0.15];
    // v2 airports give every edge type its own light pattern (data/airports/v2/edge-styles.json)
    const STY = ap.aero.edgeStyles || null, made = new Map();
    const hex = (h) => {
      const v = parseInt(String(h).slice(1), 16);
      return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    };
    const styleOf = (e) => {
      // one object per style, so stretches of one style can be told apart
      const key = `${STY && STY[e.style] ? e.style : ''}|${e.sub === 'gate_lead'}`;
      let q = made.get(key);
      if (!q) {
        const sl = STY && e.style && STY[e.style] ? STY[e.style].lights || {} : null,
          cl = sl && sl.centreline,
          ed = sl && sl.edge,
          ld = sl && sl.leadOn,
          lane = e.sub === 'gate_lead';
        made.set(key, (q = {
          edge: (sl ? ed : !lane) && !(lane && !cl)
            ? { spacingM: ed ? ed.spacingM : eSp, color: ed ? hex(ed.color) : BLUE }
            : null,
          centre: lane && !cl
            ? null
            : { spacingM: cl ? cl.spacingM : cSp, colors: [cl ? hex(cl.color) : GRN] },
          lead: { spacingM: ld ? ld.spacingM : lSp, colors: ld ? ld.colors.map(hex) : [YEL, GRN] },
        }));
      }
      return q;
    };
    if (ap.taxiOutline)
      for (const _ of layEdgeLights(ap, (e) => styleOf(e).edge, (a, b, c) => lift(a, b, 0.4, c)))
        yield 'light sets';
    for (const _ of layCentreLights(ap, (e) => styleOf(e).centre, (e) => styleOf(e).lead, (a, b, c) => lift(a, b, 0.25, c)))
      yield 'light sets';
    for (const { a: ha, b: hb, ua: qa, ub: qb, hw } of ap.holds) {
      const pa = -qb, pb = qa;
      // stop bar (red) across the taxiway at the holding position, plus an elevated red at each end
      for (let v = -hw + 1.5; v <= hw - 1.5 + 1e-6; v += 3) lift(ha + pa * v, hb + pb * v, 0.3, RED);
      for (const v of [-hw - 2, hw + 2])
        if (!ap.isPaved(ha + pa * v, hb + pb * v, 0))
          lift(ha + pa * v, hb + pb * v, 0.9, RED); // not on the next taxiway's pavement
      // runway guard lights: elevated amber pairs either side, just behind the stop bar (flashing)
      const ga = ha + qa * 4, gb = hb + qb * 4;
      for (const v of [-hw - 3, hw + 3]) {
        if (ap.isPaved(ga + pa * v, gb + pb * v, 0)) continue;
        const P2 = W(ga + pa * v, gb + pb * v);
        rgl.push([P2.x, y + 1.3, P2.z, v < 0 ? 0 : 1]);
      }
    }
  }
  yield 'light sets';
  // taxiway lights are a dimmer, smaller set than the runway's (real taxiway edge/centre-line lights are
  // far less intense than runway edge lights), and they fade out with distance; the runway set stays.
  const nightSet = (from, to, size, gain, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(np.slice(from * 3, to * 3), 3));
    g.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(nc.slice(from * 3, to * 3).map((c) => c * gain), 3)
    );
    const p = new THREE.Points(g, nudge(ptMat({ size, vertexColors: true, opacity })));
    p.visible = false;
    grp.add(p);
    return p;
  };
  const TAXI_SIZE = ap.aero ? 4 : 3.5, TAXI_OP = 0.75;
  const taxiPts = nightSet(0, nTaxi, TAXI_SIZE, 0.55, TAXI_OP);
  const rwyNightPts = nightSet(nTaxi, np.length / 3, 5, 1, 1);
  // sequenced flashers ("rabbit") on the active runway's approach lights
  const rabbitMat = ptMat({ size: 10, color: 0xffffff });
  const rabbits = (ap.layout.pals ? views : [ap.runwayOps(ap.runways[0].idents[0])]).flatMap((v) => [0, 1].map((dir) => [v, dir])).map(([v, dir]) => {
    const { sg, thrA } = v.rwyEnd(dir), pts = [];
    for (let d = 900; d >= 330; d -= 30) {
      const l = VL(v, thrA - sg * d, 0), p = W(l.a, l.b);
      pts.push(p.x, y + 2.5 + d * 0.003, p.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.setDrawRange(0, 1);
    const p = new THREE.Points(g, rabbitMat);
    p.visible = false;
    p.frustumCulled = false;
    grp.add(p);
    return { p, n: pts.length / 3 };
  });

  // runway guard lights: two Points sets that flash alternately (wig-wag)
  const rglSets = [0, 1].map((side) => {
    const pts = rgl.filter((q) => q[3] === side).flatMap((q) => [q[0], q[1], q[2]]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const p = new THREE.Points(g, nudge(ptMat({ color: 0xffb21a, size: 5, opacity: 0.85 })));
    p.visible = false;
    grp.add(p);
    return p;
  });

  // windsock
  const ws = ap.rwPoint(ap.runways[0], -ap.L2 + 300, -ap.side * (ap.W2 + 90));
  const pole = place(new THREE.CylinderGeometry(0.15, 0.15, 7, 6).translate(0, 3.5, 0), ws.a, ws.b, y);
  const sock = place(
    new THREE.ConeGeometry(0.8, 4, 8, 1, true).rotateZ(Math.PI / 2).translate(2, 6.6, 0),
    ws.a,
    ws.b,
    y
  );
  add(pole, mats.metal);
  add(sock, lam(0xff6a00, { side: THREE.DoubleSide }));

  grp.traverse((o) => {
    if (o.isMesh || o.isPoints) {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    }
    if (o.isMesh) o.layers.set(1);
  });
  grp.updateMatrixWorld(true);

  yield 'materials';
  // PAPI colours from the pilot eye position
  const colAttr = pg.getAttribute('color');
  const updatePapi = (eye) => {
    views.forEach((v, k) => {
      for (const dir of [0, 1]) {
        const info = v.approachInfo(dir, eye.x, eye.y, eye.z);
        for (let i = 0; i < 4; i++) {
          const w = info.papi[i];
          colAttr.setXYZ((k * 2 + dir) * 4 + i, 1, w ? 1 : 0.12, w ? 1 : 0.1);
        }
      }
    });
    colAttr.needsUpdate = true;
  };
  // distance haze: from ~4 km to ~25 km from the camera the airport sinks into the haze: building and
  // apron colours blend toward the fog colour, the night glow of terminals and aprons fades, taxiway lights fade
  // out and runway lights shrink a little. Runway paving and runway lights keep the runway readable from cruise.
  const cx = ap.x, cz = ap.z;
  const hazeMats = [];
  {
    const seen = new Set();
    grp.traverse((o) => {
      if (!o.isMesh || o.userData.runway) return;
      for (const m of [].concat(o.material))
        if (m && m.color && !rwMats.has(m) && !seen.has(m)) {
          seen.add(m);
          hazeMats.push([m, m.color.clone()]);
        }
    });
  }
  let distK = 0, nightK = 0, finalK = 0; // finalK: v1.12 (second round) taxiway lights dimmed on final
  const applyNight = () => {
    const far = 1 - 0.8 * distK;
    for (const [m, c, rwy] of nightMats) m.emissive.copy(c).multiplyScalar(nightK * (rwy ? 1 : far));
    const tv = nightK > 0 && distK < 0.97;
    taxiPts.visible = tv;
    taxiPts.material.opacity = TAXI_OP * (1 - distK) * (1 - 0.5 * finalK);
    for (const p of rglSets) p.material.opacity = 0.85 * (1 - distK);
    rwyNightPts.visible = nightK > 0;
    for (const r of rabbits) r.p.visible = nightK > 0;
    const shrink = 1 - 0.4 * distK;
    lights.material.size = (3 + 3 * nightK) * shrink;
    lights.material.opacity = 1 - 0.3 * distK;
    rwyNightPts.material.size = 5 * shrink;
    rwyNightPts.material.opacity = 1 - 0.3 * distK;
    taxiPts.material.size = TAXI_SIZE * shrink;
    rabbitMat.size = 10 * (1 - 0.6 * distK);
    rabbitMat.opacity = 1 - 0.4 * distK;
    papiPts.material.size = 5 + 2 * nightK;
  };
  const setNight = (k) => {
    nightK = k;
    applyNight();
  };
  let hazeT = -1, hazeCol = new THREE.Color();
  const setDistance = (cam, fogColor, t) => {
    if (!cam) return;
    const d = Math.hypot(cam.x - cx, cam.y - y, cam.z - cz), u = Math.min(1, Math.max(0, (d - 4000) / 21000));
    const k = Math.round(u * u * (3 - 2 * u) * 50) / 50; // smoothstep, in steps of 0.02
    const colChanged = fogColor && !fogColor.equals(hazeCol) && t - hazeT > 0.5;
    if (k === distK && !colChanged) return;
    distK = k;
    hazeT = t;
    if (fogColor) hazeCol.copy(fogColor);
    const h = 0.7 * k;
    for (const [m, c] of hazeMats) {
      m.color.copy(c).lerp(hazeCol, h); // a textured material's colour tints its texture the same way
    }
    applyNight();
  };
  const updateLights = (t, cam, fogColor, onFinal = false) => {
    const fk = onFinal ? 1 : 0;
    if (fk !== finalK) {
      finalK = fk;
      applyNight();
    }
    setDistance(cam, fogColor, t);
    if (rgl.length) {
      const ph = Math.floor(t * 2) % 2;
      rglSets[0].visible = nightK > 0 && distK < 0.97 && ph === 0;
      rglSets[1].visible = nightK > 0 && distK < 0.97 && ph === 1;
    }
    for (const r of rabbits) {
      if (!r.p.visible) continue;
      r.p.geometry.setDrawRange(Math.floor(((t * 2) % 1) * r.n), 1);
    }
  };
  yield 'placards';
  // taxiway and runway placards at the graph's intersections (src/taxi-placards.js)
  if (ap.gEdges) {
    const PL = yield* buildPlacards(ap, W, y);
    PL.group.userData.small = true;
    grp.add(PL.group);
    ap.placards = PL.info;
  }
  return { group: grp, updatePapi, setNight, updateLights, padLightsNear };
}

// light sprite: a solid disc with a narrow anti-aliased rim (radius 0.40 of the quad, rim to 0.46)
// on a 128 px canvas, sampled without mipmaps so small points stay hard-edged instead of blurring into blobs.
let SHARP = null;
function sharpDot() {
  if (SHARP) return SHARP;
  const S = 128, c = canvas(S, S), x = c.getContext('2d'), img = x.createImageData(S, S);
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const r = Math.hypot(i + 0.5 - S / 2, j + 0.5 - S / 2) / S; // 0 … 0.5 at the quad edge
      const a = r <= 0.40 ? 1 : r >= 0.46 ? 0 : 1 - (r - 0.40) / 0.06;
      const o = (j * S + i) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
      img.data[o + 3] = Math.round(a * 255);
    }
  x.putImageData(img, 0, 0);
  SHARP = new THREE.CanvasTexture(c);
  SHARP.generateMipmaps = false;
  SHARP.minFilter = THREE.LinearFilter;
  SHARP.magFilter = THREE.LinearFilter;
  return SHARP;
}

// Light points are drawn a few metres toward the camera: the paving's polygon offset grows at grazing
// angles and would otherwise swallow lights that sit just above the pavement (buildings still hide them).
function nudge(m, metres = 4) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      mvPosition.xyz *= max(0.05, 1.0 - ${metres.toFixed(1)} / max(length(mvPosition.xyz), 0.001));
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return m;
}

function inPoly2(a, b, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > b) !== (yj > b) && a < ((xj - xi) * (b - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export { canvas, DOT };
