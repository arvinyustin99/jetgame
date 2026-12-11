import * as THREE from 'three';
import { buildTerminal3, T3 } from './terminal3.js';

// Singapore Changi (v1.12 second round): the four terminals, the control tower and Jewel, simplified.
// Terminals: a glass curtain-wall box under a thin white cantilevered roof (src/terminal3.js, slim mullions),
// with each terminal's own rooftop:
//   changi-t1  a pale grey deck with green roof gardens; white fins slanting out along the top of every facade
//   changi-t2  solar fields with glazed skylight ridges between them
//   changi-t3  aluminium louvre fins (the sun-shading roof blades)
//   changi-t4  a brown-grey deck under dark solar fields, a pale glazed spine down the hall (satellite view)
// Tower: slender white shaft with a blue light strip up the front, a wide flared observation deck with a dark
// glass band, a smaller upper cab, a red light ring and a gold-white radome ball on top (the day and night
// photographs). Jewel: a white-bluish glazed dome, nearly a half sphere, with the roof dented down at its centre
// (the oculus).
//
// Geometry: x = a (along the runway frame), y = up (base 0), z = b; every builder returns lists of geometries
// per material key, already in the airport's local frame.

const box = (lx, ly, lz) => new THREE.BoxGeometry(lx, ly, lz);

// footprint helpers
function ccw(P) {
  let a2 = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
  return a2 < 0 ? [...P].reverse() : P;
}
function inPoly(a, b, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > b) !== (yj > b) && a < ((xj - xi) * (b - yi)) / (yj - yi) + xi) c = !c; }
  return c;
}
// main axis of a footprint: the direction of its longest edge
function mainAxis(P) {
  let best = null;
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!best || L > best.L) best = { L, ua: (q[0] - p[0]) / L, ub: (q[1] - p[1]) / L }; }
  return best;
}
// the inside parts of the line {origin + across·t + along·s} (s ranges, sorted), kept `inset` m inside the edges
function rowSegments(P, ua, ub, t, inset) {
  const va = -ub, vb = ua, S = [];
  for (let i = 0; i < P.length; i++) {
    const [a0, b0] = P[i], [a1, b1] = P[(i + 1) % P.length];
    const t0 = a0 * va + b0 * vb, t1 = a1 * va + b1 * vb;
    if ((t0 > t) === (t1 > t)) continue;
    const f = (t - t0) / (t1 - t0), a = a0 + (a1 - a0) * f, b = b0 + (b1 - b0) * f;
    S.push(a * ua + b * ub);
  }
  S.sort((p, q) => p - q);
  const out = [];
  for (let k = 0; k + 1 < S.length; k += 2) if (S[k + 1] - S[k] > 2 * inset + 2) out.push([S[k] + inset, S[k + 1] - inset]);
  return out;
}
// the footprint pulled in by d m (a simple per-vertex miter; fine for the convex-ish Changi outlines)
function inset(P, d) {
  const n = P.length, Q = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i + n - 1) % n], p1 = P[i], p2 = P[(i + 1) % n];
    const e1 = norm2([p1[0] - p0[0], p1[1] - p0[1]]), e2 = norm2([p2[0] - p1[0], p2[1] - p1[1]]);
    const n1 = [-e1[1], e1[0]], n2 = [-e2[1], e2[0]], m = norm2([n1[0] + n2[0], n1[1] + n2[1]]), c = m[0] * n1[0] + m[1] * n1[1];
    const k = d / Math.max(0.4, c); Q.push([p1[0] + m[0] * k, p1[1] + m[1] * k]);
  }
  return [Q];
}
function norm2([x, y]) { const L = Math.hypot(x, y) || 1; return [x / L, y / L]; }
// a flat slab on polygon Q (ccw), its top at y
function slab(Q, y, h) {
  const shape = new THREE.Shape(Q.map(([a, b]) => new THREE.Vector2(a, -b)));
  return new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y - h, 0);
}
// white fins along the roof edge (`off` m outside the facade, where the cantilevered roof ends), every `step` m,
// `hgt` m tall with their tops at y = yTop, slanting out by `lean` rad: the T1 crown seen from the apron
function crown(list, P, yTop, step, hgt, lean, off) {
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 4) continue;
    const ua = (q[0] - p[0]) / L, ub = (q[1] - p[1]) / L, oa = ub, ob = -ua; // outward normal of a ccw ring
    for (let d = step / 2; d < L; d += step) {
      const g = box(0.35, hgt, 2.2).translate(0, hgt / 2, 1.1).rotateX(lean); // fin in the plane across the facade
      g.rotateY(Math.atan2(-ob, oa) - Math.PI / 2).translate(p[0] + ua * d + oa * off, yTop - hgt, p[1] + ub * d + ob * off);
      list.push(g);
    }
  }
}
function across(P, ua, ub) { const va = -ub, vb = ua; const ts = P.map(([a, b]) => a * va + b * vb); return [Math.min(...ts), Math.max(...ts)]; }
// a box of length L along (ua, ub), centred at (a, b, y), optionally tilted about its long axis
function stripBox(list, a, b, y, L, w, h, ua, ub, tilt = 0) {
  const g = box(L, h, w);
  if (tilt) g.rotateX(tilt);
  g.rotateY(Math.atan2(-ub, ua)).translate(a, y, b);
  list.push(g);
}

/**
 * A Changi terminal on a footprint ([a, b] points in the local frame).
 * @returns {{glass, roof, fascia, dark, solar, skylight, fins}}
 */
export function buildChangiTerminal(footprint, style, opts = {}) {
  const H = opts.height || 20;
  const T = buildTerminal3(footprint, { height: H, overhang: opts.pier ? 8 : 14, walkY: Math.min(14, H - 4) });
  const out = { glass: T.glass, roof: T.roof, fascia: T.fascia, dark: T.dark, solar: [], skylight: [], fins: [], canopy: [], deck: [], deck4: [], green: [], white: [] };
  const P = ccw(footprint.map(([a, b]) => [a, b]));
  const top = H + T3.gap + T3.slab; // upper face of the roof slab
  const ax = mainAxis(P), { ua, ub } = ax, va = -ub, vb = ua;
  const [tMin, tMax] = across(P, ua, ub);
  const pt = (s, t) => [ua * s + va * t, ub * s + vb * t];

  const [s0, s1] = [Math.min(...P.map(([a, b]) => a * ua + b * ub)), Math.max(...P.map(([a, b]) => a * ua + b * ub))];
  // solid panel fields (whole rectangles, no thin rows that shimmer at a distance): along the axis in bays of
  // `bay` m with `gap` m between, across in bands of `band` m; kept `inset` m inside the roof edge
  const fields = (list, y, bay, gap, band, bandGap, inset, skip = () => false) => {
    for (let t = tMin + inset; t + band <= tMax - inset + 0.1; t += band + bandGap) {
      const tc = t + band / 2;
      for (const [r0, r1] of rowSegments(P, ua, ub, tc, inset)) for (let s = r0; s < r1 - 4; s += bay + gap) {
        const e = Math.min(r1, s + bay); if (skip((s + e) / 2, tc)) continue;
        if (![[s, t], [e, t], [s, t + band], [e, t + band]].every(([q, r]) => inPoly(...pt(q, r), P))) continue;
        const [a, b] = pt((s + e) / 2, tc); stripBox(list, a, b, y, e - s, band, 0.3, ua, ub);
      }
    }
  };
  if (style === 'changi-t1') {
    // T1 (the photographs from 02C and from the north pier): a pale grey roof deck with green roof gardens, and the
    // signature crown: white sun-shading fins slanting out along the top of every facade
    out.deck.push(...inset(P, 3).map((Q) => slab(Q, top + 0.15, 0.3)));
    fields(out.green, top + 0.45, 26, 34, 14, 22, 12);
    crown(out.white, P, top + 2.2, 2.6, 7, 0.38, opts.pier ? 8 : 14);
  } else if (style === 'changi-t2') {
    // T2: solar fields in 36 m bays with glazed skylight ridges between them
    fields(out.solar, top + 0.5, 26, 10, 8, 3, 6, () => false);
    for (let s = s0 + 36 - 5; s < s1; s += 36) for (const [t0, t1] of rowSegments(P, va, vb, -s, 5)) {
      const L = t1 - t0, [a, b] = pt(s, (t0 + t1) / 2);
      // triangular prism along x, apex up (a 3-sided cylinder has a vertex on +z: turn it to +y)
      const g = new THREE.CylinderGeometry(3.4, 3.4, L, 3, 1, false).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
      g.rotateY(Math.atan2(-vb, va)).translate(a, top + 0.6, b); out.skylight.push(g);
    }
  } else if (style === 'changi-t3') {
    // louvre fins: aluminium blades across the roof every 6 m, 4 m wide, tilted 35°, along the axis in 60 m runs
    for (let t = tMin + 5; t <= tMax - 5; t += 6) for (const [r0, r1] of rowSegments(P, ua, ub, t, 5)) {
      for (let s = r0; s < r1; s += 62) {
        const e = Math.min(r1, s + 60); if (e - s < 4) continue;
        const [a, b] = pt((s + e) / 2, t);
        stripBox(out.fins, a, b, top + 1.8, e - s, 4, 0.15, ua, ub, 0.6);
      }
    }
  } else if (style === 'changi-t4') {
    // T4 (the satellite view): a flat brown-grey roof deck covered in dark solar fields, a pale glazed spine down
    // the middle of the hall
    out.deck4.push(...inset(P, 3).map((Q) => slab(Q, top + 0.15, 0.3)));
    const mid = (tMin + tMax) / 2, wide = tMax - tMin > 60;
    fields(out.solar, top + 0.45, 40, 6, 16, 5, 8, (s, t) => wide && Math.abs(t - mid) < 14);
    if (wide) for (const [r0, r1] of rowSegments(P, ua, ub, mid, 6)) { const [a, b] = pt((r0 + r1) / 2, mid); stripBox(out.skylight, a, b, top + 0.9, r1 - r0, 12, 1.0, ua, ub); }
  }
  return out;
}

/** Changi control tower at (a, b): shaft to the deck at h, then the cab, light ring and radome. */
export function buildChangiTower(a, b, h = 78) {
  const out = { white: [], strip: [], cab: [], dome: [], red: [] };
  const at = (g, y) => g.translate(a, y, b);
  // shaft: white, slightly tapering, square-ish (8 sides) with a blue light strip on the face toward +a
  out.white.push(at(new THREE.CylinderGeometry(4.2, 5.2, h, 16).translate(0, h / 2, 0), 0));
  out.strip.push(at(box(0.5, h - 6, 1.6).translate(4.9, (h - 6) / 2 + 2, 0), 0));
  out.strip.push(at(box(1.6, h - 6, 0.5).translate(0, (h - 6) / 2 + 2, 4.9), 0));
  out.strip.push(at(box(0.5, h - 6, 1.6).translate(-4.9, (h - 6) / 2 + 2, 0), 0));
  out.strip.push(at(box(1.6, h - 6, 0.5).translate(0, (h - 6) / 2 + 2, -4.9), 0));
  // flared deck below the cab (white underside cone)
  out.white.push(at(new THREE.LatheGeometry([[4.2, 0], [6, 1.5], [11, 4.5], [15.5, 7], [16, 7.6]].map(([r, y]) => new THREE.Vector2(r, y)), 24), h));
  // main cab: dark glass band, white rim above and below
  out.white.push(at(new THREE.CylinderGeometry(16.6, 16, 1.4, 24).translate(0, 0.7, 0), h + 7.4));
  out.cab.push(at(new THREE.CylinderGeometry(16.2, 15.4, 5.2, 24, 1, true).translate(0, 2.6, 0), h + 8.8));
  out.white.push(at(new THREE.CylinderGeometry(17.2, 16.6, 2.2, 24).translate(0, 1.1, 0), h + 14));
  // upper cab with a red light ring (seen lit at night)
  out.white.push(at(new THREE.CylinderGeometry(11, 12, 1, 20).translate(0, 0.5, 0), h + 16.2));
  out.cab.push(at(new THREE.CylinderGeometry(10.2, 10.6, 4, 20, 1, true).translate(0, 2, 0), h + 17.2));
  out.red.push(at(new THREE.TorusGeometry(10.9, 0.45, 6, 32).rotateX(Math.PI / 2), h + 17.4));
  out.white.push(at(new THREE.CylinderGeometry(8.5, 10.8, 1.2, 20).translate(0, 0.6, 0), h + 21.2));
  // balcony rail and the radome ball on a short neck
  out.white.push(at(new THREE.CylinderGeometry(3, 4, 3, 12).translate(0, 1.5, 0), h + 22.4));
  out.dome.push(at(new THREE.SphereGeometry(6.4, 20, 14), h + 31));
  out.red.push(at(new THREE.SphereGeometry(0.7, 8, 6), h + 37.8));
  return out;
}

let JTEX = null;
// Jewel glazing: pale blue-white panes in a fine white triangular lattice
export function jewelTexture() {
  if (JTEX) return JTEX;
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, S, S); g.addColorStop(0, '#dfeef6'); g.addColorStop(1, '#b9d4e4');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.strokeStyle = '#ffffff'; x.lineWidth = 5;
  const n = 8, p = S / n;
  for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(0, i * p); x.lineTo(S, i * p); x.stroke(); }
  for (let i = -n; i <= 2 * n; i++) { x.beginPath(); x.moveTo(i * p, 0); x.lineTo(i * p + S, S); x.stroke(); x.beginPath(); x.moveTo(i * p, 0); x.lineTo(i * p - S, S); x.stroke(); }
  JTEX = new THREE.CanvasTexture(c);
  JTEX.colorSpace = THREE.SRGBColorSpace; JTEX.wrapS = JTEX.wrapT = THREE.RepeatWrapping; JTEX.anisotropy = 8;
  return JTEX;
}

/** Jewel at (a, b): radius R, height Hj; the glazed dome dips to an oculus at the centre. */
export function buildJewel(a, b, R = 75, Hj = 40) {
  const out = { jglass: [], white: [] };
  // profile (radius, height): a squashed half sphere whose crown is pulled down into a funnel at the centre
  const prof = [];
  for (let k = 0; k <= 14; k++) { const f = k / 14, th = f * Math.PI * 0.42; prof.push([R * Math.cos(th), Hj * Math.sin(th / 0.84)]); }
  const rTop = prof[prof.length - 1][0];
  for (let k = 1; k <= 6; k++) { const f = k / 6; prof.push([rTop * (1 - f * 0.92), Hj - Hj * 0.32 * f * f]); }
  const pts = prof.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r), y));
  const dome = new THREE.LatheGeometry(pts, 64);
  // texture repeats: around the dome and up the profile in ~10 m panes
  const uv = dome.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 44, uv.getY(i) * 9);
  out.jglass.push(dome.translate(a, 0, b));
  // white ring at the base and round the oculus
  out.white.push(new THREE.CylinderGeometry(R + 1.5, R + 2.5, 2.4, 64, 1, true).translate(a, 1.2, b));
  out.white.push(new THREE.TorusGeometry(rTop * 0.08 + 1.2, 0.8, 6, 24).rotateX(Math.PI / 2).translate(a, Hj * 0.68, b));
  return out;
}
