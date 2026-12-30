import * as THREE from 'three';
import { box, put, walls, lid, tris, quad } from './nusantara-buildings.js';
import { grow, under, along, cyl } from './landmark-buildings.js';
import { Mesh, surface, hallBox, openRing, uvBox, lathe } from './far-terminals.js';

// Hong Kong's two airports (Scenario Mode), traced from the maps and drawn after photographs on Wikimedia Commons:
//   HKG  Terminal 1, its satellite and the midfield concourse: pale barrel vaults 36 m wide, all lying the same way, so the arms that
//        run askew show a row of arches; dark glass under the eaves; the cargo terminals in grey, white and slate
//   LRK  the old terminal at Kai Tak: white concrete in long bands with dark louvres between them, the car park slab behind it
//        with its blank ends, square stair towers, the stepped control tower on the roof, brown trusses over the kerb
// Heights are ESTIMATED from the photographs.
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const len = (p) => Math.hypot(p[0], p[1]);
const turn = (P) => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += P[j][0] * P[i][1] - P[i][0] * P[j][1]; return a > 0 ? -1 : 1; }; // the side that looks out (Mesh.wall)
// the same outline with a point every `step` metres
const fine = (P, step) => P.flatMap((p, i) => { const q = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(len(sub(q, p)) / step)); return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); });
// where a line b = const runs inside an outline: [a0, a1] pairs
const spans = (P, b) => { const X = []; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > b) !== (P[j][1] > b)) X.push(P[i][0] + ((P[j][0] - P[i][0]) * (b - P[i][1])) / (P[j][1] - P[i][1])); X.sort((p, q) => p - q); const o = []; for (let i = 0; i + 1 < X.length; i += 2) o.push([X[i], X[i + 1]]); return o; };

// the frame of any outline: u along its longest side, the smallest box round it
function frame(P) {
  let u = [1, 0], best = 0;
  P.forEach((p, i) => { const d = sub(P[(i + 1) % P.length], p), l = len(d); if (l > best) [best, u] = [l, [d[0] / l, d[1] / l]]; });
  const Q = P.map((p) => [p[0] * u[0] + p[1] * u[1], -p[0] * u[1] + p[1] * u[0]]), lo = [0, 1].map((k) => Math.min(...Q.map((q) => q[k]))), hi = [0, 1].map((k) => Math.max(...Q.map((q) => q[k]))), m = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  return { c: [m[0] * u[0] - m[1] * u[1], m[0] * u[1] + m[1] * u[0]], u, hu: (hi[0] - lo[0]) / 2, hv: (hi[1] - lo[1]) / 2 };
}

// low vaults over any outline; eave and rise in metres, W the width of one, base the boarding floor
function vaults(P, eave, rise, W, o = {}) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), s = turn(P), base = 5.4, bs = P.map((p) => p[1]), b0 = o.b0 ?? (Math.min(...bs) + Math.max(...bs)) / 2;
  const H = ([, b]) => { const x = (((b - b0) / W + 0.5) % 1 + 1) % 1 * 2 - 1; return eave + rise * (1 - x * x); };
  const roof = new Mesh(), rim = new Mesh(), glass = new Mesh(), R = grow(P, o.eaves ?? 2.6), F = fine(P, 4), E = fine(R, 4);
  surface(roof, R, H, W / 5);
  add('ft_silver', roof.geo());
  rim.wall(E, (p) => H(p) - 1.1, (p) => H(p) + 0.25, s, true);
  add('nus_white', rim.geo());
  add('soffit_grey', (() => { const m = new Mesh(); surface(m, R, (p) => H(p) - 1.1, W / 3); return m.geo(); })());
  glass.wall(F, base + 0.2, (p) => H(p) - 1, s, true);
  add('ft_curtain', glass.geo());
  // roof lights along the crown of every vault
  const lights = [];
  for (let b = b0 + Math.ceil((Math.min(...bs) - b0) / W) * W; b < Math.max(...bs); b += W)
    for (const [x0, x1] of spans(P, b)) for (let x = x0 + 8; x + 14 < x1; x += 18) quad(lights, [x, H([x, b]) + 0.22, b + 1.3], [x + 13, H([x, b]) + 0.22, b + 1.3], [x + 13, H([x, b]) + 0.22, b - 1.3], [x, H([x, b]) + 0.22, b - 1.3]);
  if (lights.length) add('nus_panel', tris(lights));
  // the boarding floor over an open, dark ground level behind columns
  const D = grow(P, 1);
  add('nus_white', walls(D, base - 1, base + 0.2));
  add('nus_concrete', lid(D, base + 0.2));
  add('soffit_grey', under(D, base - 1));
  add('dark', walls(P, 0, base - 1, 4));
  along(P, 18, (p) => add('nus_concrete', put(cyl(0.55, 0.55, base - 1, 7), { c: p, u: [1, 0] })));
  return out;
}
function cargo(P, H, wave) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g);
  add('dark', walls(P, 0, 5.5, 2));
  add('nus_slate', walls(grow(P, 2), 5.4, 6.8));
  add('nus_grey', walls(P, 6.8, H * 0.58));
  add('nus_white', walls(grow(P, 0.15), H * 0.58, H * 0.78));
  add('nus_slate', walls(P, H * 0.78, H));
  if (wave) {
    const m = new Mesh(), b0 = P[0][1], h = ([, b]) => H + 1.6 * Math.abs(Math.sin(((b - b0) / 24) * Math.PI));
    surface(m, grow(P, 1), h, 6);
    add('ft_silver', m.geo());
  } else {
    add('nus_grey', lid(P, H - 0.8));
    const bs = P.map((p) => p[1]);
    for (let b = Math.min(...bs) + 14; b < Math.max(...bs) - 8; b += 22) for (const [x0, x1] of spans(P, b)) for (let x = x0 + 12; x + 24 < x1; x += 30) add('nus_louvre', put(box(22, 1.8, 7), { c: [x + 11, b], u: [1, 0] }, 0, 0, H - 0.8));
  }
  return { parts: out, walls: [P] };
}

// ---------------- Kai Tak ----------------
// storeys of white concrete bands with dark glass set back between them
function bands(P, H, o = {}) {
  const out = {}, add = (k, g) => (out[k] ||= []).push(g), s = turn(P), fl = o.floor || 4.3, g = o.open ?? 4.4, n = Math.max(1, Math.round((H - g) / fl)), f = (H - g) / n;
  add('dark', walls(P, 0, g, 2.4));
  if (o.open !== 0) { along(P, 9, (p) => add('nus_concrete', put(box(0.9, g, 0.9), { c: p, u: [1, 0] }))); add('soffit_grey', under(P, g)); }
  for (let k = 0; k < n; k++) {
    add(o.wall || 'nus_white', walls(grow(P, 0.55), g + k * f, g + k * f + f * (o.band || 0.45)));
    add('nus_concrete', lid(grow(P, 0.55), g + k * f + f * (o.band || 0.45)));
    if (o.louvre) add('dark', walls(P, g + (k + (o.band || 0.45)) * f, g + (k + 1) * f, 0.7));
    else add('ft_band', new Mesh().wall(P, g + (k + (o.band || 0.45)) * f, g + (k + 1) * f, s, true).geo());
  }
  add(o.wall || 'nus_white', walls(grow(P, 0.55), H - 0.1, H + 1));
  add(o.roof || 'nus_concrete', lid(P, H));
  return { out, add, F: frame(P), H };
}
const plant = (B, rows, seed = 7) => { // tanks, coolers and ducts on a flat roof
  let n = seed; const { F, add, H } = B;
  for (let j = 0; j < rows; j++) for (let x = -F.hu + 9; x < F.hu - 9; x += 13 + (n % 9)) { n = (n * 73 + 41) % 997; if (n % 4 === 0) continue; add(n % 3 ? 'nus_grey' : 'nus_cream', put(box(4 + (n % 7), 1.2 + (n % 4) * 0.6, 2.4 + (n % 3)), F, x, ((j + 0.5) / rows - 0.5) * F.hv * 1.5, H)); }
};
const tower = (B, u, v, h, w = 9) => { B.add('nus_white', put(box(w, h, w), B.F, u * B.F.hu, v * B.F.hv)); B.add('nus_grey', put(box(w - 1, 0.6, w - 1), B.F, u * B.F.hu, v * B.F.hv, h)); B.add('dark', put(box(0.8, h - 8, w + 0.1), B.F, u * B.F.hu, v * B.F.hv, 4)); };
function kaiTak(ap, bd, P, H) {
  const k = bd.style.slice(5);
  if (k === 'pier') { // the gate rooms along the apron, over the open ground floor
    const B = bands(P, H, { floor: 3.8 });
    plant(B, 1, 13);
    return { parts: B.out, walls: [P] };
  }
  if (k === 'main') {
    const B = bands(P, H, { floor: 4.4 });
    plant(B, 3);
    for (const [u, v] of [[-0.72, -0.8], [-0.1, -0.8], [0.45, -0.8], [0.86, 0.6]]) tower(B, u, v, H + 9);
    // the raised attic along the apron side
    B.add('nus_white', put(box(B.F.hu * 1.1, 4.4, 9), B.F, B.F.hu * 0.1, B.F.hv * 0.45, H));
    B.add('dark', put(box(B.F.hu * 1.1 - 2, 1.6, 9.2), B.F, B.F.hu * 0.1, B.F.hv * 0.45, H + 1.6));
    const F = B.F, face = [F.c[0] - 21.8, F.c[1]]; // the kerb side looks toward the city (-a)
    return { parts: B.out, walls: [P], signs: [{ text: 'LION ROCK INTERNATIONAL AIRPORT', a: face[0], b: face[1], h: H - 0.6, len: 120, na: -1, nb: 0 }] };
  }
  if (k === 'park') { // the car park: five long decks with louvres, blank white ends, a white roof with rows of small lights
    const B = bands(P, H, { floor: 3.4, louvre: true, open: 5, band: 0.55, roof: 'nus_white' }), F = B.F;
    for (const e of [-1, 1]) B.add('nus_white', put(box(1.4, H - 6, F.hv * 2 - 3), F, e * F.hu, 0, 6));
    for (let x = -F.hu + 12; x < F.hu - 8; x += 11) for (const y of [-0.55, -0.1, 0.35]) B.add('nus_grey', put(box(2.2, 1, 2.2), F, x, y * F.hv, H));
    for (const x of [-0.5, 0.3]) B.add('dark', put(box(16, 0.3, 4), F, x * F.hu, F.hv * 0.6, H));
    for (const [u, v] of [[-0.94, 1.1], [0.2, 1.12]]) tower(B, u, v, H + 9, 10);
    // brown and yellow trusses over the kerb on the city side
    const x0 = Math.min(...P.map((p) => p[0])) - 7, b0 = Math.min(...P.map((p) => p[1])), b1 = Math.max(...P.map((p) => p[1]));
    const T = { c: [x0, (b0 + b1) / 2], u: [0, 1] }, L = b1 - b0;
    B.add('nus_brown', put(box(L, 0.5, 13), T, 0, 0, 7.6));
    for (const z of [-5.6, 5.6]) { B.add('nus_bronze', put(box(L, 0.35, 0.35), T, 0, z, 9)); B.add('nus_yellow', put(box(L, 1.5, 0.25), T, 0, z * 1.05, 5.6)); }
    for (let x = -L / 2 + 2; x < L / 2; x += 4) for (const z of [-5.6, 5.6]) B.add('nus_bronze', put(new THREE.BoxGeometry(0.22, 2.3, 0.22).rotateZ((Math.round(x / 4) & 1 ? 1 : -1) * 0.9).translate(0, 8.5, 0), T, x, z));
    for (let x = -L / 2 + 4; x < L / 2; x += 12) for (const z of [-4.8, 4.8]) B.add('nus_brown', put(cyl(0.3, 0.3, 7.6, 6), T, x, z));
    return { parts: B.out, walls: [] };
  }
  if (k === 'deck') { const B = bands(P, H, { open: 0, floor: 7, band: 0.8 }); plant(B, 1, 31); return { parts: B.out, walls: [] }; }
  if (k === 'freight') { const B = bands(P, H, { floor: 5.6, open: 5.6, band: 0.62 }); plant(B, 3, 5); for (const u of [-0.9, 0, 0.9]) tower(B, u, 0.9, H + 5, 8); return { parts: B.out, walls: [P] }; }
  if (k === 'hotel') { const B = bands(P, H, { floor: 3.3, wall: 'nus_brown', open: 6, band: 0.5 }); plant(B, 1, 3); return { parts: B.out, walls: [] }; }
  if (k === 'hangar') { // a hall of steel and concrete, its long doors to the apron, a low arched roof
    const F = frame(P), out = {}, add = (q, g) => (out[q] ||= []).push(g), big = F.hu >= F.hv ? 0 : 1, L = (big ? F.hv : F.hu) * 2, W = (big ? F.hu : F.hv) * 2, u = big ? [-F.u[1], F.u[0]] : F.u, T = { c: F.c, u };
    add('nus_concrete', walls(P, 0, H - 5));
    add('nus_white', walls(grow(P, 0.4), H - 9, H - 5));
    const m = [], n = 10, y = (t) => H - 5 + 5 * Math.sin(Math.PI * t);
    for (let i = 0; i < n; i++) quad(m, [-L / 2, y(i / n), (i / n - 0.5) * W], [-L / 2, y((i + 1) / n), ((i + 1) / n - 0.5) * W], [L / 2, y((i + 1) / n), ((i + 1) / n - 0.5) * W], [L / 2, y(i / n), (i / n - 0.5) * W]);
    add('nus_louvre', put(tris(m), T));
    for (const e of [-1, 1]) { const g = []; for (let i = 0; i < n; i++) quad(g, [e * L / 2, H - 5.1, (i / n - 0.5) * W], [e * L / 2, H - 5.1, ((i + 1) / n - 0.5) * W], [e * L / 2, y((i + 1) / n), ((i + 1) / n - 0.5) * W], [e * L / 2, y(i / n), (i / n - 0.5) * W]); add('nus_white', put(tris(g), T)); }
    // sliding doors on both long sides, each leaf with a strip of windows
    for (const e of [-1, 1]) for (let x = -L / 2 + 9; x < L / 2 - 6; x += 13) { add('nus_grey', put(box(12.4, H - 11, 0.5), T, x + 3, e * (W / 2 + 0.3))); add('dark', put(box(11.4, 1.8, 0.7), T, x + 3, e * (W / 2 + 0.3), H * 0.45)); }
    return { parts: out, walls: [P] };
  }
  return { parts: hallBox(P, H, { wall: 'nus_concrete' }), walls: [P] };
}

export const isHk = (style) => /^ft-(hk|kt)/.test(style || '');
export function buildHk(ap, bd) {
  const P = openRing(bd.pts), H = (bd.roof && bd.roof.heightM) || 14;
  if (/^ft-kt/.test(bd.style)) return kaiTak(ap, bd, P, H);
  if (bd.style === 'ft-hkvault') return { parts: vaults(P, bd.name === 'TERMINAL 1' ? 17 : 13, bd.name === 'TERMINAL 1' ? 7.5 : 5, bd.name === 'TERMINAL 1' ? 36 : 24), walls: [P] };
  if (bd.style === 'ft-hkcargo') return cargo(P, H, false);
  if (bd.style === 'ft-hkwave') return cargo(P, H, true);
  if (bd.style === 'ft-hkglass') { const B = bands(P, H, { floor: 4, open: 5, band: 0.22, wall: 'nus_teal' }); plant(B, 1); return { parts: B.out, walls: [] }; }
  return { parts: hallBox(P, H), walls: [P] };
}

// ---------------- control towers ----------------
export function hkTower(style, a, b, H) {
  const out = {}, F = { c: [a, b], u: [1, 0] }, add = (k, g) => (out[k] ||= []).push(put(g, F));
  const head = (h, r, teal) => { // stacked rings of windows under the glass cab
    for (let k = 0; k < 3; k++) {
      const y = h - 17 + k * 4, q = r - (k === 2 ? 0 : 0.6);
      add('nus_white', lathe([[q - 0.8, y], [q, y + 0.2], [q, y + 1.3], [q - 0.8, y + 1.5]], 16));
      add(teal ? 'ft_band' : 'dark', cyl(q - 0.7, q - 0.7, 2.6, 16).translate(0, y + 1.5, 0));
    }
    add('tcabx', cyl(r - 0.6, r + 0.6, 4, 16).translate(0, h - 5, 0));
    add('nus_white', lathe([[r + 1, h - 1.1], [r + 1.1, h - 0.4], [0, h + 0.3]], 16));
    add('nus_grey', cyl(0.25, 0.2, 7, 6).translate(0, h, 0));
  };
  if (style === 'ft-hkg') {
    // the slim tower of green glass and pale shaft on its green block, the older dark one 65 m west of it
    add('nus_louvre', cyl(4.3, 4.1, H - 16, 16));
    for (let k = 0; k < 4; k++) add('nus_teal', box(1.1, H - 18, 0.8).translate(Math.cos(k * 1.571 + 0.78) * 4.4, 0, Math.sin(k * 1.571 + 0.78) * 4.4));
    head(H, 7.4, true);
    for (let k = 0; k < 8; k++) { add('nus_teal', box(42, 1.2, 28).translate(26, 5 + k * 4, 0)); add('ft_band', uvBox(41, 2.8, 27, 6.2 + k * 4).translate(26, 0, 0)); }
    add('dark', box(39, 5, 25).translate(26, 0, 0));
    add('nus_white', box(12, 41, 14).translate(42, 0, 0));
    add('nus_grey', box(43, 1.2, 29).translate(26, 37, 0));
    const h2 = H * 0.78, d = -65;
    for (const x of [-3.4, 3.4]) add('nus_brown', box(4, h2 - 14, 9).translate(d + x, 0, 0));
    add('nus_slate', box(34, 5, 14).translate(d, 0, 0));
    for (let k = 0; k < 3; k++) { add('nus_slate', cyl(6 + k * 0.7, 6 + k * 0.7, 1.4, 12).translate(d, h2 - 16 + k * 4, 0)); add('dark', cyl(5.3 + k * 0.7, 5.3 + k * 0.7, 2.6, 12).translate(d, h2 - 14.6 + k * 4, 0)); }
    add('tcabx', cyl(6, 7, 3.6, 12).translate(d, h2 - 4, 0));
    add('nus_slate', lathe([[7.5, h2 - 0.4], [7.5, h2 + 0.2], [0, h2 + 0.6]], 12).translate(d, 0, 0));
  } else {
    // Kai Tak: four stepped storeys of glass and white balconies on the terminal's roof, the wide cab leaning out over them
    const y0 = 20, st = [[17, 15], [14.5, 12.5], [12, 10.5]], h = (H - y0 - 6) / 3;
    add('nus_white', box(19, y0, 17));
    st.forEach(([x, z], k) => { const y = y0 + k * h; add('ft_band', uvBox(x, h - 1.2, z, y)); add('nus_white', box(x + 2.2, 0.4, z + 2.2).translate(0, y + h - 1.2, 0)); for (const s of [-1, 1]) { add('nus_white', box(x + 2.2, 0.8, 0.15).translate(0, y + h - 0.8, (s * (z + 2.2)) / 2)); add('nus_white', box(0.15, 0.8, z + 2.2).translate((s * (x + 2.2)) / 2, y + h - 0.8, 0)); } });
    add('tcabx', new THREE.CylinderGeometry(8.4, 7, 4, 8, 1, true).translate(0, H - 4, 0));
    add('nus_grey', new THREE.CylinderGeometry(9.2, 9, 0.8, 8).translate(0, H - 1.6, 0));
    add('dark', new THREE.CylinderGeometry(6.8, 6.8, 0.6, 8).translate(0, H - 6, 0));
    for (const x of [-3, 0, 2.5]) add('nus_grey', cyl(0.12, 0.08, 5 + x, 5).translate(x, H - 1.2, 1));
  }
  return out;
}
