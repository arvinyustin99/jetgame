import * as THREE from 'three';

// CGK Terminal 3 (v1.8b): a glass box on the graph footprint under a flat white cantilevered roof.
// Walls carry a curtain-wall texture (light blue-grey square panes in a darker mullion grid) mapped in
// world metres so every pane stays PANE m square; the roof is a thin slab offset OVERHANG m outside the
// footprint on every side, with a fascia band and a soffit.
// slim curtain wall (mullions ≈ 0.12 m, floor transoms ≈ 0.25 m, was 0.49 / 0.68 m), a departures-level
// walkway ledge round the facade, and slim metal guard rails (top rail, mid rail, balusters) along the walkway
// edge and the roof edge. Rails and the walkway go into the fascia list: no extra material or draw call.
//
// Geometry: x = a, y = up (base y = 0), z = b. Returns { glass, roof, fascia, dark } geometry lists.

export const T3 = {
  height: 18, pane: 3.5, panesPerTile: 4, overhang: 16, slab: 1.2, gap: 0.4,
  walkY: 14, walkDepth: 2.4, walkSlab: 0.4, // walkway ledge (0 depth = none); 14 m = 4 panes, clear of jet bridges
  railH: 1.1, railW: 0.06, postW: 0.07, postSp: 1.5, // guard rails
};

let TEX = null;
export function t3GlassTexture() {
  if (TEX) return TEX;
  // 1024 px per 4 panes (≈ 73 px/m): a 2 px half-mullion keeps a crisp ≈ 0.12 m mullion line
  const S = 1024, N = T3.panesPerTile, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), p = S / N, m = Math.max(2, Math.round(p * 0.0175));
  x.fillStyle = '#56626d';
  x.fillRect(0, 0, S, S); // mullions
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const px = i * p + m, py = j * p + m, w = p - 2 * m;
      const k = ((i * 7 + j * 13) % 5) / 5; // slight pane-to-pane tint variation
      const g = x.createLinearGradient(px, py, px + w, py + w);
      g.addColorStop(0, `rgb(${200 + k * 18 | 0},${216 + k * 14 | 0},${228 + k * 10 | 0})`);
      g.addColorStop(1, `rgb(${150 + k * 16 | 0},${172 + k * 14 | 0},${192 + k * 12 | 0})`);
      x.fillStyle = g;
      x.fillRect(px, py, w, w);
      x.fillStyle = 'rgba(255,255,255,0.10)';
      x.fillRect(px, py, w, w * 0.12); // top reflection strip
    }
  // a heavier transom every second row (floor slabs)
  x.fillStyle = '#2f3943';
  for (let j = 0; j <= N; j += 2) x.fillRect(0, j * p - m * 2, S, m * 4);
  TEX = new THREE.CanvasTexture(c);
  TEX.colorSpace = THREE.SRGBColorSpace;
  TEX.wrapS = TEX.wrapT = THREE.RepeatWrapping;
  TEX.anisotropy = 8;
  return TEX;
}

export function buildTerminal3(footprint, opts = {}) {
  const K = { ...T3, ...opts };
  const out = { glass: [], roof: [], fascia: [], dark: [] };
  let P = footprint.map(([a, b]) => [a, b]);
  if (P.length > 2) {
    const f = P[0], l = P[P.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) P.pop();
  }
  if (P.length < 3) return out;
  let area2 = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    area2 += p[0] * q[1] - q[0] * p[1];
  }
  if (area2 < 0) P.reverse();
  const n = P.length, H = K.height, tile = K.pane * K.panesPerTile;
  const edgeN = (i) => {
    const p = P[i], q = P[(i + 1) % n];
    const da = q[0] - p[0], db = q[1] - p[1], l = Math.hypot(da, db);
    return [db / l, -da / l];
  };
  // mitred outward offset of the footprint by d m (line intersections of the offset edges)
  const offset = (d) => P.map((p, i) => {
    const n0 = edgeN((i - 1 + n) % n), n1 = edgeN(i);
    const k = Math.max(1 + n0[0] * n1[0] + n0[1] * n1[1], 0.35);
    return [p[0] + ((n0[0] + n1[0]) / k) * d, p[1] + ((n0[1] + n1[1]) / k) * d];
  });

  const geo = (pos, uv) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  };
  // wall quad p→q from y0 to y1 facing outward normal nn; u in metres / tile from s0
  const wall = (p, q, y0, y1, nn, s0, uvOn) => {
    const pos = [], uv = [];
    const v = [[p, y0], [q, y0], [q, y1], [p, y1]], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const us = [s0, s0 + L, s0 + L, s0].map((s) => s / tile), vs = [y0, y0, y1, y1].map((h) => h / tile);
    // winding: (q - p) × up should point along nn
    const cx = -(q[1] - p[1]), cz = q[0] - p[0]; // triangle 0-1-2 normal
    const flip = cx * nn[0] + cz * nn[1] < 0;
    const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const k of order) {
      pos.push(v[k][0][0], v[k][1], v[k][0][1]);
      uv.push(us[k], vs[k]);
    }
    return geo(pos, uvOn ? uv : null);
  };

  // curtain walls
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n];
    out.glass.push(wall(p, q, 0, H, edgeN(i), s, true));
    s += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  // roof: the footprint offset by the overhang
  const R = offset(K.overhang);
  const y0 = H + K.gap, y1 = y0 + K.slab;
  const tris = THREE.ShapeUtils.triangulateShape(R.map(([a, b]) => new THREE.Vector2(a, b)), []);
  const top = [], bot = [];
  for (const [i, j, k] of tris) {
    // CCW in (a, b) with b = z: the upward face winds i, k, j
    top.push(R[i][0], y1, R[i][1], R[k][0], y1, R[k][1], R[j][0], y1, R[j][1]);
    bot.push(R[i][0], y0, R[i][1], R[j][0], y0, R[j][1], R[k][0], y0, R[k][1]);
  }
  // soffit: faces down, but lit with an upward normal (stands in for the light bounced off the apron),
  // in the fascia grey; a downward normal leaves the cantilever underside near-black
  const soffit = geo(bot), nrm = soffit.attributes.normal;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  out.roof.push(geo(top));
  out.fascia.push(soffit);
  // fascia band around the slab edge, and a recessed shadow band between the wall top and the slab
  for (let i = 0; i < n; i++) {
    const nn = edgeN(i);
    out.fascia.push(wall(R[i], R[(i + 1) % n], y0 - 0.2, y1 + 0.15, nn, 0, false));
    out.dark.push(wall(P[i], P[(i + 1) % n], H - 0.01, y0 + 0.01, nn, 0, false));
  }

  // walkway ledge at walkY: a thin slab offset walkDepth outside the facade (top, underside, edge band)
  const rails = [];
  if (K.walkDepth > 0) {
    const Wd = offset(K.walkDepth), wy1 = K.walkY, wy0 = wy1 - K.walkSlab;
    const wt = [];
    for (let i = 0; i < n; i++) {
      // ring quads between the facade line and the ledge edge
      const a = P[i], b = P[(i + 1) % n], c = Wd[(i + 1) % n], d = Wd[i];
      for (const [h, up] of [[wy1, true], [wy0, false]]) {
        const q = [a, b, c, d], o = up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; // a, b, c, d run clockwise in (a, b): upward
        for (const j of o) wt.push(q[j][0], h, q[j][1]);
      }
      out.fascia.push(wall(d, c, wy0, wy1, edgeN(i), 0, false));
    }
    out.fascia.push(geo(wt));
    rails.push([Wd, wy1, 0.15]);
  }
  rails.push([R, y1, 0.3]);
  out.fascia.push(railGeo(rails, K));
  return out;
}

// Guard rails along closed rings: [ring points (a, b), base height, inset toward the ring centroid].
// Top rail and mid rail as square tubes, balusters as upright strips every postSp m. One geometry.
function railGeo(rings, K) {
  const pos = [];
  const quad = (A, B, C, D) => pos.push(...A, ...B, ...C, ...A, ...C, ...D);
  // square tube from p to q (3D), half width h: four side faces
  const tube = (p, q, h) => {
    const dx = q[0] - p[0],
      dz = q[2] - p[2],
      L = Math.hypot(dx, dz) || 1,
      sx = (-dz / L) * h,
      sz = (dx / L) * h;
    const c = (o, s, u) => [o[0] + sx * s, o[1] + h * u, o[2] + sz * s];
    quad(c(p, 1, 1), c(q, 1, 1), c(q, -1, 1), c(p, -1, 1)); // top
    quad(c(p, -1, -1), c(q, -1, -1), c(q, 1, -1), c(p, 1, -1)); // bottom
    quad(c(p, 1, -1), c(q, 1, -1), c(q, 1, 1), c(p, 1, 1));
    quad(c(p, -1, 1), c(q, -1, 1), c(q, -1, -1), c(p, -1, -1));
  };
  const post = (a, b, y0, y1, r, ux, uz) => {
    // an upright strip along the rail (both sides drawn by the DoubleSide fascia material)
    quad([a - ux * r, y0, b - uz * r], [a + ux * r, y0, b + uz * r], [a + ux * r, y1, b + uz * r], [a - ux * r, y1, b - uz * r]);
  };
  for (const [ring, yb, inset] of rings) {
    // pull each corner toward the inside along its bisector (the ring is CCW: inward = left of each edge)
    const m = ring.length;
    const pts = ring.map((p, i) => {
      const o = ring[(i - 1 + m) % m], q = ring[(i + 1) % m];
      const e0 = [p[0] - o[0], p[1] - o[1]], e1 = [q[0] - p[0], q[1] - p[1]];
      const l0 = Math.hypot(...e0) || 1, l1 = Math.hypot(...e1) || 1;
      const n0 = [-e0[1] / l0, e0[0] / l0], n1 = [-e1[1] / l1, e1[0] / l1];
      const k = Math.max(1 + n0[0] * n1[0] + n0[1] * n1[1], 0.35);
      return [p[0] - ((n0[0] + n1[0]) / k) * inset, p[1] - ((n0[1] + n1[1]) / k) * inset];
    });
    const yt = yb + K.railH, ym = yb + K.railH * 0.5, h = K.railW / 2;
    for (let i = 0; i < m; i++) {
      const p = pts[i], q = pts[(i + 1) % m], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      tube([p[0], yt, p[1]], [q[0], yt, q[1]], h);
      tube([p[0], ym, p[1]], [q[0], ym, q[1]], h * 0.6);
      const k = Math.max(1, Math.round(L / K.postSp));
      for (let j = 0; j < k; j++) {
        const t = j / k;
        post(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, yb, yt, K.postW * 0.6, (q[0] - p[0]) / (L || 1), (q[1] - p[1]) / (L || 1));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
