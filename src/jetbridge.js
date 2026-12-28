import * as THREE from 'three';

// Passenger boarding bridges (v1.8b) for the graph aerodromes' passenger stands.
// Each bridge: a rotunda on a post at the terminal facade, a rectangular tunnel sloping down to a cab
// beside the parked aircraft's left front door (L1), a single support column with a wheel bogie near
// the outer end, a door and a window on the cab face toward the fuselage, and an open service stair
// down to the apron on the cab's aft side, running away from the aircraft.
//
// Stand frame (airport.js buildGraphNetwork): (a, b) gate node = where the aircraft's cockpit stops (v1.12;
// mission.js stepParking / main.js parked traffic), n = (na, nb) the nose direction (lane → gate,
// toward the terminal), u = (ua, ub) = (-nb, na) the aircraft's right. The nose is 2.5 m ahead of the gate
// node, so L1 sits ~3 m behind it on the left (-u) side: the cab ends next to the gate point.
// Everything stays on the left of the stand centreline (lateral <= -CAB_GAP), so the bridge never
// crosses the lead-in line or the fuselage.
//
// Geometry: x = a, y = up (apron at 0), z = b; returned per material for the caller to merge.

export const JETBRIDGE = {
  doorAlong: -3,    // L1 door centre: metres ahead of the gate node (cockpit at 0, nose at +2.5; v1.12)
  cabGap: 3.4,      // lateral distance of the cab face from the aircraft centreline (737 r 1.9, 777 r 3.1)
  cabFloor: 4.0,    // door-sill height at the cab (spec 4-5 m; a 737 sill is ~2.7, a 777 ~5)
  rootFloor: 5.2,   // floor height at the terminal (slopes gently down to the cab)
  rootLat: 10,      // the tunnel leaves the facade this far left of the centreline
  maxReach: 140,    // skip a stand whose terminal facade is farther than this from the door
  directOnly: false, // only stands whose nose points at the facade (no nearest-facade fallback)
  fixedLinkM: 0,    // a permanent bridge this long, fixedWidthM wide, out of the facade to the rotunda (WIMM 14 m × 5 m)
  fixedWidthM: 5,
  fixedTurnM: 0,    // then this far along the facade to the rotunda (WAAA: 5 m out, then 25 m to the right)
  fixedTurnSide: 'right', // 'right' or 'left' as one walks out of the terminal
};

export const JETBRIDGE_COLORS = { white: 0xd6d9dc, dark: 0x2a2c30, glass: 0x5d7486 };

export function* buildJetBridges(stands, buildings, opts = {}) {
  const K = { ...JETBRIDGE, ...opts };
  const out = { white: [], dark: [], glass: [], info: [] };

  // oriented box centred at (cx, cy, cz): lx along dir (da, db), lz to its right, pitch about the right axis
  const obox = (arr, cx, cy, cz, lx, ly, lz, da, db, pitch = 0) => {
    const g = new THREE.BoxGeometry(lx, ly, lz);
    if (pitch) g.rotateZ(pitch);
    g.rotateY(Math.atan2(-db, da)).translate(cx, cy, cz);
    arr.push(g);
  };
  const wheel = (arr, cx, cy, cz, r, w, da, db) => {
    // axle along (da, db)
    const g = new THREE.CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2);
    g.rotateY(Math.atan2(-db, da)).translate(cx, cy, cz);
    arr.push(g);
  };

  // nearest hit of the ray p + t·d (t > 0) on any building edge
  const ray = (pa, pb, da, db, polys) => {
    let best = null;
    for (const P of polys)
      for (let i = 0; i < P.length; i++) {
        const [a0, b0] = P[i], [a1, b1] = P[(i + 1) % P.length];
        const ea = a1 - a0, eb = b1 - b0, den = da * eb - db * ea;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((a0 - pa) * eb - (b0 - pb) * ea) / den, s = ((a0 - pa) * db - (b0 - pb) * da) / den;
        if (t > 0.5 && s >= 0 && s <= 1 && (!best || t < best.t))
          best = { t, a: pa + da * t, b: pb + db * t, ...outN(P, i) };
      }
    return best;
  };
  // outward unit normal of polygon edge i
  const outN = (P, i) => {
    const [a0, b0] = P[i], [a1, b1] = P[(i + 1) % P.length], l = Math.hypot(a1 - a0, b1 - b0) || 1;
    let ea = (b1 - b0) / l, eb = -(a1 - a0) / l, ca = 0, cb = 0;
    for (const [a, b] of P) {
      ca += a / P.length;
      cb += b / P.length;
    }
    if ((a0 - ca) * ea + (b0 - cb) * eb < 0) {
      ea = -ea;
      eb = -eb;
    }
    return { ea, eb };
  };
  // nearest facade point (a stand beside the end of a building, where the straight ray misses)
  const nearest = (pa, pb, polys) => {
    let best = null;
    for (const P of polys)
      for (let i = 0; i < P.length; i++) {
        const [a0, b0] = P[i],
          [a1, b1] = P[(i + 1) % P.length],
          da = a1 - a0,
          db = b1 - b0,
          l2 = da * da + db * db;
        const f = Math.max(0.02, Math.min(0.98, l2 ? ((pa - a0) * da + (pb - b0) * db) / l2 : 0));
        const a = a0 + da * f, b = b0 + db * f, t = Math.hypot(a - pa, b - pb);
        if (!best || t < best.t) best = { t, a, b, ...outN(P, i) };
      }
    return best;
  };

  let nSt = 0;
  for (const st of stands) {
    if (++nSt % 8 === 0) yield 'jet bridges';
    if (st.cargo) continue;
    const na = st.na, nb = st.nb, ua = -nb, ub = na; // nose direction, aircraft right
    const own = buildings.filter((bd) => bd.name && st.termName && bd.name.toUpperCase() === st.termName.toUpperCase());
    const polys = (own.length ? own : buildings).map((bd) => bd.pts);
    // door (on the fuselage side line) and the cab centre just outboard of it
    const dA = st.a + na * K.doorAlong, dB = st.b + nb * K.doorAlong;
    const cabW = 3.4, cabL = 3.4, cabH = 3.4;
    const latC = -(K.cabGap + cabW / 2);
    const cA = dA + ua * latC, cB = dB + ub * latC;
    // facade point: ray from the door station, rootLat to the left, along the nose direction
    // a link that turns along the facade (fixedTurnM) leaves the facade that far to one side of the rotunda:
    // 'right' (as one walks out) runs toward the aircraft's left, so its root lies toward the aircraft's right
    const tSide = K.fixedLinkM > 0 && K.fixedTurnM > 0 ? (K.fixedTurnSide === 'right' ? 1 : -1) : 0;
    const rootLat = K.rootLat - tSide * (K.fixedTurnM || 0);
    const r0A = dA - ua * rootLat, r0B = dB - ub * rootLat;
    let hit = ray(r0A, r0B, na, nb, polys);
    if ((!hit || hit.t > K.maxReach) && !K.directOnly) {
      hit = nearest(r0A, r0B, polys);
      // only while the facade point stays left of the aircraft (the bridge must not cross the lead-in line)
      if (hit && (hit.a - st.a) * ua + (hit.b - st.b) * ub > -(K.cabGap + 4)) hit = null;
    }
    if (!hit || hit.t > K.maxReach || hit.t < 8) continue;
    // rotunda just outside the facade, or at the end of the permanent link
    const rotS = 4.2, fix = K.fixedLinkM > 0 && hit.t > K.fixedLinkM + 14 ? K.fixedLinkM : 0;
    let rA = hit.a + hit.ea * (fix + rotS / 2 - 0.3), rB = hit.b + hit.eb * (fix + rotS / 2 - 0.3);
    const f0 = K.cabFloor, f1 = K.rootFloor;
    // the permanent link turns along the facade (WAAA): out of the facade, then fixedTurnM to one side
    const turn = fix && K.fixedTurnM > 0 ? K.fixedTurnM : 0;
    if (turn) {
      const ta0 = -hit.eb, tb0 = hit.ea; // right of the way out
      const sd = Math.sign((tSide > 0 ? -ua : ua) * ta0 + (tSide > 0 ? -ub : ub) * tb0) || 1; // toward the rotunda
      const W = K.fixedWidthM, oA = hit.a + hit.ea * (fix + W / 2), oB = hit.b + hit.eb * (fix + W / 2); // the corner
      const ta = ta0 * sd, tb = tb0 * sd, mA = oA + ta * (turn / 2), mB = oB + tb * (turn / 2);
      obox(out.white, mA, f1 + 1.6, mB, turn + W, 3.6, W, ta, tb);
      obox(out.glass, mA + ta * 0.5, f1 + 1.9, mB + tb * 0.5, turn + W - 2, 1.1, W + 0.08, ta, tb);
      for (const t of [turn * 0.35, turn * 0.85])
        obox(out.white, oA + ta * t, (f1 - 0.2) / 2, oB + tb * t, 0.6, f1 - 0.2, 0.6, ta, tb);
      rA = oA + ta * (turn + W / 2 + rotS / 2 - 0.3);
      rB = oB + tb * (turn + W / 2 + rotS / 2 - 0.3);
    }
    if (fix) {
      // the permanent link: a glazed corridor straight out of the facade on two pairs of posts
      const ext = turn ? K.fixedWidthM : 0; // to the far side of the corner
      const lA = hit.a + hit.ea * ((fix + ext) / 2),
        lB = hit.b + hit.eb * ((fix + ext) / 2),
        W = K.fixedWidthM;
      obox(out.white, lA, f1 + 1.6, lB, fix + ext + 0.2, 3.6, W, hit.ea, hit.eb);
      obox(out.glass, lA, f1 + 1.9, lB, fix - 0.6, 1.1, W + 0.08, hit.ea, hit.eb);
      for (const t of [fix * 0.3, fix * 0.8])
        for (const s of [-1, 1])
          obox(
            out.white,
            hit.a + hit.ea * t - hit.eb * s * (W / 2 - 0.5),
            (f1 - 0.2) / 2,
            hit.b + hit.eb * t + hit.ea * s * (W / 2 - 0.5),
            0.6,
            f1 - 0.2,
            0.6,
            hit.ea,
            hit.eb
          );
    }
    obox(out.white, rA, f1 - 0.2 + 1.9, rB, rotS, 3.8, rotS, na, nb);           // rotunda
    obox(out.white, rA, (f1 - 0.2) / 2, rB, 1.3, f1 - 0.2, 1.3, na, nb);         // rotunda post
    // tunnel: cab centre → rotunda centre
    let ta = rA - cA, tb = rB - cB;
    const tl = Math.hypot(ta, tb);
    ta /= tl;
    tb /= tl;
    const rise = f1 - f0, len3 = Math.hypot(tl, rise), pitch = Math.atan2(rise, tl);
    const mA = (cA + rA) / 2, mB = (cB + rB) / 2, mY = (f0 + f1) / 2 + 1.5;
    obox(out.white, mA, mY, mB, len3, 3.0, 3.0, ta, tb, pitch);                // tunnel shell
    obox(out.glass, mA, mY + 0.25, mB, len3 - 1.0, 0.9, 3.08, ta, tb, pitch);   // window band both sides
    obox(out.dark, mA, f0 / 2 + f1 / 2 - 0.12, mB, len3, 0.25, 3.1, ta, tb, pitch); // floor skirt
    // cab, aligned with the aircraft, its face toward the fuselage at lateral -cabGap
    obox(out.white, cA, f0 - 0.15 + cabH / 2, cB, cabL, cabH, cabW, na, nb);
    obox(out.dark, cA, f0 - 0.25, cB, cabL + 0.1, 0.2, cabW + 0.1, na, nb);     // cab floor edge
    const fA = dA + ua * (-K.cabGap + 0.04), fB = dB + ub * (-K.cabGap + 0.04); // on the cab face
    obox(out.dark, fA + na * 0.55, f0 + 1.05, fB + nb * 0.55, 1.1, 2.1, 0.12, na, nb);  // door
    obox(out.glass, fA - na * 0.95, f0 + 1.5, fB - nb * 0.95, 1.0, 0.9, 0.12, na, nb);  // window
    // canopy frame around the door (closure)
    obox(out.dark, fA + na * 0.55 + ua * 0.25, f0 + 2.25, fB + nb * 0.55 + ub * 0.25, 1.5, 0.18, 0.5, na, nb);
    // column + wheel bogie, 4.5 m along the tunnel from the cab
    const sA = cA + ta * 4.5, sB = cB + tb * 4.5, sF = f0 + (rise * 4.5) / tl;
    obox(out.white, sA, 1.0 + (sF - 1.0) / 2, sB, 0.6, sF - 1.0, 0.6, ta, tb);
    obox(out.white, sA, sF - 0.5, sB, 1.0, 0.6, 2.6, ta, tb);                    // head beam
    obox(out.dark, sA, 0.55, sB, 0.5, 0.4, 2.4, ta, tb);                        // axle beam
    obox(out.white, sA, 1.0, sB, 1.4, 0.7, 1.0, ta, tb);                        // drive unit
    for (const sl of [-1.05, 1.05])
      for (const sf of [-0.55, 0.55]) {
        const wa = sA + ta * sf - tb * sl, wb = sB + tb * sf + ta * sl;
        wheel(out.dark, wa, 0.5, wb, 0.5, 0.36, -tb, ta);
      }
    // service stair on the cab's aft side, descending away from the aircraft (-u)
    const sw = 1.1, aftAlong = -cabL / 2 - sw / 2 - 0.05;
    const lA = cA + na * aftAlong, lB = cB + nb * aftAlong; // landing centre (lateral = cab centre)
    obox(out.white, lA, f0 - 0.08, lB, sw + 0.1, 0.16, cabW, na, nb);           // landing
    obox(out.white, lA - na * sw / 2, f0 + 0.55, lB - nb * sw / 2, 0.05, 0.05, cabW, na, nb); // landing rail
    obox(
      out.dark,
      cA + na * (-cabL / 2 - 0.04),
      f0 + 1.0,
      cB + nb * (-cabL / 2 - 0.04),
      0.1,
      2.0,
      0.9,
      na,
      nb
    ); // aft door
    const N = 12, run = f0 / N, x0 = latC - cabW / 2; // stair starts at the landing's outer edge
    for (let i = 1; i <= N; i++) {
      const lat = x0 - (i - 0.5) * run, yT = f0 - i * (f0 / N);
      obox(
        out.white,
        lA + ua * (lat - latC),
        yT - 0.04,
        lB + ub * (lat - latC),
        sw - 0.1,
        0.08,
        run + 0.05,
        na,
        nb
      );
    }
    // stringers and handrails (45°, along -u from the landing edge to the apron)
    const slen = Math.hypot(f0, f0), sp = -Math.atan2(f0, f0);
    for (const s of [-1, 1]) {
      const oa = na * s * (sw / 2 - 0.02), ob = nb * s * (sw / 2 - 0.02);
      const dl = x0 - f0 / 2 - latC, ma = lA + ua * dl, mb = lB + ub * dl;
      obox(out.white, ma + oa, f0 / 2 - 0.12, mb + ob, slen, 0.28, 0.07, -ua, -ub, sp);
      obox(out.white, ma + oa, f0 / 2 + 0.95, mb + ob, slen, 0.05, 0.05, -ua, -ub, sp);
    }
    out.info.push({
      name: st.name,
      door: [dA, dB],
      cab: [cA, cB],
      root: [hit.a, hit.b],
      reach: hit.t,
      tunnel: tl
    });
  }
  return out;
}
