import * as THREE from 'three';
import { box, frame, put, tris, quad, walls, lid } from './nusantara-buildings.js';

// v2.0: the parts of two airports drawn after photographs from the ground and the satellite view:
// Minangkabau (PDG): the horned gonjong roofs, the kerb wings on tall round columns, the gate corridor on stilts.
// Changi (SIN): the banded concrete piers of T1 and T2, the glass halls, T3's great lattice canopy on steel columns,
// the curved glass kerb roofs of T2, solar roofs, skylights, the oval glass dome of Jewel.
// Same rules as src/nusantara-buildings.js: footprints are [a, b] in the airport's local frame, a four-point
// footprint has its own frame (u along its first edge, v along its second); y = height above the field.
// Result: { part: [geometry] }.
export const isLandmark = (style) => /^lm-/.test(style || '');

export const cyl = (r0, r1, h, n = 12) => new THREE.CylinderGeometry(r0, r1, h, n, 1, true).translate(0, h / 2, 0);
const open = (P) => {
  const f = P[0], l = P[P.length - 1];
  return Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-3 ? P.slice(0, -1) : P;
};
// a polygon pushed out by d metres (in for d < 0), mitred
export function grow(P, d) {
  let A = 0;
  const n = P.length;
  for (let i = 0; i < n; i++) A += P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1];
  const s = A > 0 ? 1 : -1, nrm = (p, q) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(s * (q[1] - p[1])) / L, (-s * (q[0] - p[0])) / L];
  };
  return P.map((q, i) => {
    const a = nrm(P[(i + n - 1) % n], q), b = nrm(q, P[(i + 1) % n]), k = Math.max(0.4, 1 + a[0] * b[0] + a[1] * b[1]);
    return [q[0] + ((a[0] + b[0]) / k) * d, q[1] + ((a[1] + b[1]) / k) * d];
  });
}
// underside of a slab, seen only from below; lit as if from above (light bounced off the ground), or it would be black.
// It goes into the soffit parts, whose materials use these normals (SOFFITS).
export const SOFFITS = { soffit_timber: '#6f5340', soffit_pale: '#c9c6ba', soffit_grey: '#8f9294' };
export function under(P, h) {
  const g = lid(P, h), p = g.attributes.position.array, n = g.attributes.normal;
  for (let i = 0; i < p.length; i += 9)
    for (let k = 0; k < 3; k++) [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}
// evenly spaced points along an outline, with the direction of the edge they stand on
export function along(P, step, each) {
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 2) continue;
    const n = Math.max(1, Math.round(L / step)), u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    for (let k = 0; k < n; k++) each([p[0] + (u[0] * L * k) / n, p[1] + (u[1] * L * k) / n], u);
  }
}

// One horned saddle roof, ridge along x: the ridge sweeps up to a point at both ends, the eaves lift a little, the
// slopes are hollow. Returns the roof skin, the gable fields and the spires.
function saddle(L, W, rise, lift, one = 0) {
  const NX = 12, NZ = 3, skin = [], ends = [];
  const end = (x) => (one ? Math.max(0, one * x) : Math.abs(x)); // one: only that end carries a horn
  const ridge = (x) => rise * (0.62 + 0.38 * end(x) ** 2.4), half = (x) => (W / 2) * (1 - 0.1 * end(x) ** 3);
  const P = (i, k) => {
    // k from -NZ to NZ across
    const x = (i / NX) * 2 - 1, t = Math.abs(k) / NZ, r = ridge(x), e = lift * end(x) ** 2;
    return [(x * L) / 2 * (1 + 0.05 * (1 - t) * end(x) ** 4), e + (r - e) * (1 - t) ** 1.45, (Math.sign(k) * t) * half(x)];
  };
  for (let i = 0; i < NX; i++)
    for (let k = -NZ; k < NZ; k++) quad(skin, P(i, k), P(i, k + 1), P(i + 1, k + 1), P(i + 1, k));
  for (const i of [0, NX])
    for (let k = -NZ; k < NZ; k++) {
      const p = P(i, k), q = P(i, k + 1), dx = i ? -0.6 : 0.6, b = lift - 0.2;
      quad(ends, [p[0] + dx, b, p[2]], [p[0] + dx, p[1], p[2]], [q[0] + dx, q[1], q[2]], [q[0] + dx, b, q[2]]);
    }
  const spires = (one ? [one] : [-1, 1]).map((s) => {
    const x = (s * L * 1.05) / 2, h = Math.min(7, rise * 0.42 + 1);
    return new THREE.ConeGeometry(Math.min(0.55, h * 0.1), h, 5).translate(0, h / 2, 0).rotateZ(-s * 0.32).translate(
      x - s * 0.2,
      rise - 0.3,
      0
    );
  });
  return { skin: tris(skin), ends: tris(ends), spires };
}

export function buildLandmark(pts0, style, R, col) {
  const out = {}, add = (k, g) => {
    (out[k] ||= []).push(g);
  };
  const pts = open(pts0), H = R.heightM || 8, base = R.baseM || 0;

  if (style === 'lm-gonjong') {
    // nested saddle roofs: the outer one the longest and lowest, each inner one shorter and higher, so that the horns
    // stand one behind the other at both ends (three at the terminal's main roofs)
    const F0 = frame(pts), turn = R.axis === 'c';
    const L = (turn ? F0.hv : F0.hu) * 2, W = (turn ? F0.hu : F0.hv) * 2, n = R.tiers || 1;
    const F = turn ? { ...F0, u: [-F0.u[1], F0.u[0]] } : F0;
    const one = R.horn ? (!turn && F0.flip ? -R.horn : R.horn) : 0; // horn: -1 / 1 = only at the start / end of the ridge's edge
    for (let i = 0; i < n; i++) {
      const S = saddle(L * (1 - i * 0.17), W * (1 - i * 0.05), H * (1 - 0.13 * (n - 1 - i)), H * 0.08, one),
        dy = base + i * H * 0.035;
      add(col('slate'), put(S.skin, F, 0, 0, dy));
      add(R.gable === 'white' ? 'nus_white' : 'nus_timber', put(S.ends, F, 0, 0, dy));
      for (const g of S.spires) add('nus_white', put(g, F, 0, 0, dy));
    }
    if (R.posts) {
      // open below: a timber ceiling, a white edge beam, two rows of tall round columns
      const P = pts, c = grow(P, -0.3);
      add('soffit_timber', under(c, base - 0.05));
      add('nus_white', walls(c, base - 1, base + 0.25));
      for (const du of [-1, 1])
        for (let k = 0, m = Math.max(1, Math.round(L / (R.stepM || 22))); k <= m; k++)
          add('nus_white', put(cyl(0.55, 0.55, base, 8), F, (k / m - 0.5) * (L - 3), du * (W / 2 - 1.6)));
    }
    return out;
  }
  if (style === 'lm-slab') {
    // a plain solid: roof decks, solar fields, bands, paving
    const h0 = base, h1 = base + H;
    if (H > 0.25) add(col('white'), walls(pts, h0, h1));
    add(col('white'), lid(pts, h1));
    if (base > 2.5) add('soffit_grey', under(pts, h0));
    return out;
  }
  if (style === 'lm-canopy') {
    // a roof on round columns: deep fascia, pale ceiling, the columns a little inside the edge
    const top = base + H;
    add(col('white'), walls(pts, base, top));
    add(col('white'), lid(pts, top));
    add(R.ceiling ? `soffit_${R.ceiling}` : 'soffit_pale', under(pts, base));
    const r = R.columnM || 0.55;
    along(grow(pts, -(R.inM || 1.6)), R.stepM || 10, (p) => add('nus_white', put(cyl(r, r, base, 10), { c: p, u: [1, 0] })));
    return out;
  }
  if (style === 'lm-corridor') {
    // a glazed walkway on stilts: floor and roof slabs, a glass band with white posts between them
    const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2, c = col('white');
    add(c, put(box(lu, 0.7, lv), F, 0, 0, base));
    add(R.solid ? c : 'glass', put(box(lu - 0.3, H - 1.5, lv - 0.4), F, 0, 0, base + 0.7));
    add(c, put(box(lu + 0.4, 0.8, lv + 0.8), F, 0, 0, base + H - 0.8));
    const n = Math.max(1, Math.round(lu / 12));
    for (let i = 0; i <= n; i++) {
      const du = (i / n - 0.5) * (lu - 1.4);
      if (!R.solid) add(c, put(box(0.4, H - 1.5, lv - 0.2), F, du, 0, base + 0.7));
      for (const s of lv > 5 ? [-1, 1] : [0]) add('nus_concrete', put(cyl(0.45, 0.45, base, 8), F, du, s * (F.hv - 1)));
    }
    return out;
  }
  if (style === 'lm-pier') {
    // Changi T1 and T2 from the apron: a dark open ground floor behind square columns, then pale concrete bands with
    // recessed strips of dark windows between them, a deeper crown band on top and a service duct over the windows
    const g = R.groundM ?? 4.6, fl = Math.max(1, Math.round((H - g) / 4.3)), fh = (H - g) / fl;
    add('dark', walls(pts, 0, g, 1.6));
    add('soffit_grey', under(pts, g));
    for (let f = 0; f < fl; f++) {
      const y = g + f * fh;
      add(f === fl - 1 && R.crown ? `nus_${R.crown}` : col('concrete'), walls(pts, y, y + fh * 0.52));
      add('glass', walls(pts, y + fh * 0.52, y + fh, 0.9));
      add('nus_grey', lid(grow(pts, 0), y + fh * 0.52));
    }
    add('nus_white', walls(grow(pts, 0.5), H, H + 1.7));
    add('soffit_pale', under(grow(pts, 0.5), H));
    add(`nus_${R.deck || 'grey'}`, lid(grow(pts, 0.5), H + 1.2));
    along(pts, 12, (p, u) => add('nus_white', put(box(1.1, H, 0.9), { c: p, u })));
    return out;
  }
  if (style === 'lm-curtain') {
    // a tall glass hall: curtain wall with fine posts and two transoms, thin white roof edge over it
    const o = R.overM || 0;
    add('nus_concrete', walls(pts, 0, 1));
    add('glass', walls(pts, 1, H, 0.25));
    along(pts, R.stepM || 7, (p, u) => add('nus_white', put(box(0.3, H, 0.5), { c: p, u })));
    for (let y = 5; y < H - 2; y += 5) add('nus_white', walls(pts, y, y + 0.35, 0.05));
    const E = o ? grow(pts, o) : grow(pts, 0.6);
    add('nus_white', walls(E, H, H + 1.3));
    add('soffit_pale', under(E, H));
    add(`nus_${R.deck || 'white'}`, lid(E, H + 1.3));
    return out;
  }
  if (style === 'lm-lattice') {
    // T3's kerb canopy: a flat blade of louvred glass on steel trusses rising toward the road, carried by big round
    // steel columns along the glass wall; u runs along the hall, v outward (flipM: the other way)
    const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2, s = R.outward === -1 ? -1 : 1, h0 = base, h1 = base + H;
    const y = (t) => h0 + (h1 - h0) * t; // t 0 at the wall, 1 at the outer edge
    const at = (du, t) => [du, y(t), s * (t - 0.5) * lv];
    const P = [];
    const m = Math.round(lv / 2.6);
    for (let k = 0; k < m; k++) {
      // the louvres: long blades with gaps, drawn from both sides
      const a = k / m, b = (k + 0.62) / m;
      quad(P, at(-lu / 2, a), at(-lu / 2, b), at(lu / 2, b), at(lu / 2, a));
    }
    add('nus_louvre', put(tris(P), F));
    const n = Math.max(2, Math.round(lu / 14)), T = [], tilt = Math.atan2(h1 - h0, lv), len = Math.hypot(lv, h1 - h0);
    for (let i = 0; i <= n; i++) {
      const du = (i / n - 0.5) * (lu - 1.5);
      add('alu', put(
        box(0.6, 1.3, len).translate(0, -1.5, 0).rotateX(-s * tilt).translate(0, (h0 + h1) / 2, 0),
        F,
        du
      ));
      for (const t of [0.1, 0.58]) add('alu', put(cyl(0.95, 0.95, y(t) - 1, 12), F, du, s * (t - 0.5) * lv));
    }
    for (const t of [0.02, 0.34, 0.66, 0.985])
      quad(T, at(-lu / 2, t), at(-lu / 2, t + 0.015), at(lu / 2, t + 0.015), at(lu / 2, t));
    add('alu', put(tris(T), F, 0, 0, -0.15));
    return out;
  }
  if (style === 'lm-vault') {
    // T2's kerb: a row of curved glass roofs, each on its own pair of steel arms
    const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2, n = R.bays || Math.max(1, Math.round(lu / 18)), w = lu / n;
    for (let i = 0; i < n; i++) {
      const P = [], N = 6, q = (k, x) => {
        const t = k / N;
        return [x, base + H * Math.sin((0.12 + 0.76 * t) * Math.PI), (t - 0.5) * lv];
      };
      for (let k = 0; k < N; k++) quad(P, q(k, -w * 0.45), q(k + 1, -w * 0.45), q(k + 1, w * 0.45), q(k, w * 0.45));
      const du = (i + 0.5) * w - lu / 2;
      add('cskylight', put(tris(P), F, du));
      for (const s of [-1, 1])
        add('nus_white', put(cyl(0.3, 0.4, base + H * 0.4, 6), F, du, s * (F.hv - 1)));
      add('nus_white', put(box(0.5, 0.5, lv), F, du, 0, base + H * 0.36));
    }
    return out;
  }
  if (style === 'lm-solar') {
    // rows of dark panels over a deck, with walkways between the rows
    const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2, P = [], w = R.rowM || 9, n = Math.max(1, Math.floor(lv / (w + 1.6)));
    const seg = Math.max(1, Math.round(lu / 46)), sl = lu / seg;
    for (let k = 0; k < n; k++)
      for (let j = 0; j < seg; j++) {
        const z = -F.hv + (k + 0.5) * (lv / n), x0 = -F.hu + j * sl + 1, x1 = -F.hu + (j + 1) * sl - 1;
        quad(P, [x0, 0, z - w / 2], [x0, 0.35, z + w / 2], [x1, 0.35, z + w / 2], [x1, 0, z - w / 2]);
      }
    add('nus_panel', put(tris(P), F, 0, 0, base + 0.3));
    return out;
  }
  if (style === 'lm-skylights') {
    // rows of small raised roof lights (T3: the butterfly lights)
    const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2, st = R.stepM || 15, w = R.lightM || 6;
    const nu = Math.max(1, Math.floor(lu / st)), nv = Math.max(1, Math.floor(lv / st)), P = [];
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const x = (i + 0.5) * (lu / nu) - F.hu, z = (j + 0.5) * (lv / nv) - F.hv, a = w / 2;
        quad(P, [x - a, 1.5, z - a], [x - a, 0.3, z], [x + a, 0.3, z], [x + a, 1.5, z - a]);
        quad(P, [x - a, 0.3, z], [x - a, 1.5, z + a], [x + a, 1.5, z + a], [x + a, 0.3, z]);
      }
    add('cskylight', put(tris(P), F, 0, 0, base));
    return out;
  }
  if (style === 'lm-ridges') {
    // T1's new roofs: solar panels with bronze strips between them, and a clerestory along the middle
    const F = frame(pts), lu = F.hu * 2, lv = F.hv * 2, st = R.stepM || 24, n = Math.max(1, Math.round(lu / st)), P = [], Q = [];
    for (let i = 0; i < n; i++) {
      const x0 = -F.hu + (i * lu) / n, x1 = x0 + lu / n;
      quad(P, [x0 + 2.4, 0.4, -F.hv], [x0 + 2.4, 0.4, F.hv], [x1 - 2.4, 0.4, F.hv], [x1 - 2.4, 0.4, -F.hv]);
      quad(Q, [x1 - 2.4, 0.9, -F.hv], [x1 - 2.4, 0.9, F.hv], [x1 + 2.4, 0.9, F.hv], [x1 + 2.4, 0.9, -F.hv]);
    }
    add('nus_panel', put(tris(P), F, 0, 0, base));
    add('nus_bronze', put(tris(Q), F, 0, 0, base));
    return out;
  }
  if (style === 'lm-carpark') {
    // open decks: slabs with white parapets, dark between them
    const n = Math.max(2, R.levels || Math.round(H / 3));
    add('dark', walls(pts, 0, H - 0.5, 1.4));
    for (let k = 1; k <= n; k++) {
      const y = (H * k) / n;
      add('nus_cream', walls(pts, y - 0.6, y + 0.6));
      if (k < n) add('soffit_pale', under(pts, y - 0.6));
    }
    add('nus_concrete', lid(pts, H + 0.1));
    along(pts, 16, (p, u) => add('nus_cream', put(box(0.7, H, 0.7), { c: p, u })));
    return out;
  }
  if (style === 'lm-jewel') {
    // Jewel: the real oval outline (its own polygon) under a complete ring-shaped glass dome: the sides rise steeply,
    // the crown is round, and the middle is drawn down into the opening where the rain vortex falls. The steel ribs
    // run the whole way from the ground over the crown to the opening.
    const n = pts.length, C = pts.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]), E = R.eye || [0, 0];
    const N1 = 12, N2 = 7, NR = N1 + N2, f1 = 0.4, f2 = 0.07; // rings up to the crown and down inside; outline shares left there
    const ring = (k, up = 0) => {
      const t = k <= N1 ? (k / N1) * Math.PI / 2 : ((k - N1) / N2) * Math.PI / 2;
      const f = k <= N1 ? f1 + (1 - f1) * Math.cos(t) : f1 - (f1 - f2) * Math.sin(t);
      const h = k <= N1 ? H * Math.sin(t) : H * (1 - 0.42 * (1 - Math.cos(t)));
      const m = (1 - f) / (1 - f2); // the rings slide evenly from the outline's centre to the opening, so they never cross
      return pts.map((p) => [C[0] + E[0] * m + (p[0] - C[0]) * f, h + up, C[1] + E[1] * m + (p[1] - C[1]) * f]);
    };
    const G = Array.from({ length: NR + 1 }, (_, k) => ring(k)), pos = [], uv = [], idx = [], W1 = n + 1;
    for (let k = 0; k <= NR; k++)
      for (let i = 0; i <= n; i++) {
        pos.push(...G[k][i % n]);
        uv.push(i / 8, k / 8); // panes of about 7 x 4.5 m
        if (k < NR && i < n) {
          const q = k * W1 + i;
          idx.push(q, q + W1, q + W1 + 1, q, q + W1 + 1, q + 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals(); // one smooth skin
    const nr = g.attributes.normal;
    if (nr.getY(N1 * W1) < 0) {
      // the outline may run either way round: the skin faces outward
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    for (let k = 0; k <= NR; k++) {
      // the first and the last column are one place
      const p = k * W1, q = p + n, v = [0, 1, 2].map((c) => g.attributes.normal.getComponent(p, c) + g.attributes.normal.getComponent(q, c)), L = Math.hypot(...v) || 1;
      for (const w of [p, q]) g.attributes.normal.setXYZ(w, v[0] / L, v[1] / L, v[2] / L);
    }
    add('jewel', g.toNonIndexed());
    // ribs lie a little outside the glass; rings of steel at the crown and round the opening
    const out3 = (k, i, d) => {
      const w = k * W1 + (i % n), N = g.attributes.normal;
      return [G[k][i % n][0] + N.getX(w) * d, G[k][i % n][1] + N.getY(w) * d, G[k][i % n][2] + N.getZ(w) * d];
    };
    const rib = [];
    const strip = (a, b, e) => quad(rib, a.map((v, c) => v - e[c]), b.map((v, c) => v - e[c]), b.map((v, c) => v + e[c]), a.map((v, c) => v + e[c]));
    for (let i = 0; i < n; i += 4)
      for (let k = 0; k < NR; k++) {
        const a = out3(k, i, 0.35), b = out3(k + 1, i, 0.35), j = G[k][(i + 1) % n], d = [j[0] - G[k][i][0], j[2] - G[k][i][2]];
        const L = Math.hypot(...d) || 1, w = k < N1 ? 0.4 : 0.22;
        strip(a, b, [d[0] / L * w, 0, d[1] / L * w]);
      }
    for (const k of [NR])
      for (let i = 0; i < n; i++) strip(out3(k, i, 0.3), out3(k, i + 1, 0.3), [0, 0.6, 0]);
    add('nus_white', tris(rib));
    // the water in the opening, and the plinth all round
    add('nus_white', lid(G[NR].map((p) => [p[0], p[2]]), G[NR][0][1] - 0.4));
    add('nus_white', walls(grow(pts, 1.5), 0, 2.2));
    add('nus_white', lid(grow(pts, 1.5), 2.2));
    return out;
  }
  return out;
}
