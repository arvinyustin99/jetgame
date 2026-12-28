// Pilot Mode route preview: when a flight is picked on the departure board, a small panel shows a top-down
// map (coastline, the route through its real fixes, both airports) and the altitude profile along the route
// (terrain underneath, every fix marked). nothing moves; the waypoints turn orange one after another, once,
// on the map and the profile together, and stay orange.
// Driven from the game's own frame loop (tick), only while the menu is showing; no timers of its own.
import { ROUTEMAP } from './gen/routemap-data.js';
import { project, decodeRing } from './geo.js';
import { FT, NM, clamp } from './util.js';
import { SEAM_X } from './field.js';

const C = {
  sea: '#0a2233',
  land: '#1f3d2b',
  coast: '#4f7f61',
  route: 'rgba(255,255,255,0.38)',
  lit: '#ff9a3c',
  fix: '#cfe3f2',
  ap: '#ffffff',
  terr: '#2e5038',
  grid: 'rgba(255,255,255,0.09)',
  text: 'rgba(255,255,255,0.85)',
  dim: 'rgba(255,255,255,0.55)'
};

const esc_ = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export class RoutePreview {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.map = root.querySelector('#pv-map');
    this.prof = root.querySelector('#pv-prof');
    this.foot = root.querySelector('#pv-foot');
    this.idEl = root.querySelector('#pv-id');
    this.land = null;
    this.path = null;
    this.visible = false;
    this.last = 0;
  }

  ensureLand() {
    if (this.land) return;
    const c = ROUTEMAP.coast;
    this.land = c.land.map((a) => {
      const pts = decodeRing(a, c.q).map(([lon, lat]) => project(lat, lon));
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of pts) {
        if (p.x < x0) x0 = p.x;
        if (p.x > x1) x1 = p.x;
        if (p.z < z0) z0 = p.z;
        if (p.z > z1) z1 = p.z;
      }
      return { pts, bb: [x0, z0, x1, z1] };
    });
  }

  // route: a built route (routes.js) · f: the departure-board entry (flight number, aircraft)
  show(route, f) {
    const g = this.game, A = g.airport(route.from), B = g.airport(route.to);
    if (!A || !B) return this.hide();
    this.ensureLand();
    const RA = A.runwayFor(route.depRwy), RB = B.runwayFor(route.arrRwy); // any runway
    const sgA = RA.dir ? -1 : 1;
    const start = RA.ops.toWorld(-sgA * RA.ops.L2, 0), thr = RB.ops.toWorld(RB.ops.rwyEnd(RB.dir).thrA, 0);
    const pts = [{ x: start.x, z: start.z, alt: A.elev / FT, name: A.id, kind: 'ap' }];
    for (const b of route.boxes)
      pts.push({ x: b.x, z: b.z, alt: b.alt, name: b.name, kind: b.kind, real: b.verified });
    for (const q of route.finals.slice().sort((p, r) => r.nm - p.nm))
      pts.push({ x: q.x, z: q.z, alt: q.alt, name: q.name, kind: 'final', real: q.real });
    pts.push({ x: thr.x, z: thr.z, alt: B.elev / FT, name: B.id, kind: 'ap' });
    let d = 0;
    pts.forEach((p, i) => {
      if (i) d += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      p.d = d;
    });
    // terrain under the route (1 km grid; the coarse height is enough at this scale)
    const terr = [];
    const N = 160;
    for (let k = 0; k <= N; k++) {
      const p = this.at(pts, (k / N) * d);
      if (g.field && p.x > SEAM_X) g.field.ensureEast();
      terr.push(g.field ? Math.max(0, g.field.coarseHeight(p.x, p.z)) / FT : 0);
    }
    this.path = { pts, total: d, terr, A, B, route, f };
    let n = 0;
    for (const p of pts) if (p.kind !== 'ap') p.no = ++n; // the order the waypoints light in
    this.n = n;
    this.every = Math.min(0.3, 6 / Math.max(1, n)); // seconds from one waypoint to the next: 6 s at most for all
    this.t = 0;
    this.lit = 0;
    this.last = 0;
    this.visible = true;
    this.root.classList.remove('hidden');
    if (this.idEl) this.idEl.textContent = `${f ? f.flightNo + ' · ' : ''}${A.id} → ${B.id}`;
    const fixes = route.boxes.filter((b) => b.kind !== 'join').length;
    if (this.foot)
      this.foot.innerHTML = `<span>RWY ${route.depRwy} → ${route.arrRwy}</span><span>${route.distNm} NM</span><span>FL${Math.round(route.cruise / 100)}</span><span>${fixes} fixes · ${route.sourceType === 'procedures' ? esc_(`${route.enroute && route.variants ? `route ${route.enroute} · ` : ''}${[route.sid, route.star].filter(Boolean).map((p) => p.replace(/^(DEPT|APCH|ARR)\s+/, '').replace(/_/g, ' ')).join(' / ')}`) : route.airway || ''}</span><span>~${route.blockMin} min</span>`;
    this.size();
    this.draw();
  }

  hide() {
    this.visible = false;
    this.path = null;
    this.root.classList.add('hidden');
  }

  // position at distance d along the path
  at(pts, d) {
    let i = 1;
    while (i < pts.length - 1 && pts[i].d < d) i++;
    const a = pts[i - 1], b = pts[i], L = Math.max(1, b.d - a.d), u = clamp((d - a.d) / L, 0, 1);
    return {
      x: a.x + (b.x - a.x) * u,
      z: a.z + (b.z - a.z) * u,
      alt: a.alt + (b.alt - a.alt) * u,
      hdg: Math.atan2(b.x - a.x, -(b.z - a.z)),
      i
    };
  }

  size() {
    let changed = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.map, this.prof]) {
      const w = c.clientWidth || 400, h = c.clientHeight || 120;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        changed = true;
      }
    }
    this.dpr = dpr;
    return changed;
  }

  // called from the game loop while the menu shows (≤ 30 Hz)
  tick(now) {
    if (!this.visible || !this.path) return;
    if (this.root.offsetParent === null) return; // pilot pane hidden
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.t += dt;
    const lit = Math.min(this.n, Math.floor(this.t / this.every));
    if (!this.size() && lit === this.lit) return; // nothing new to draw
    this.lit = lit;
    this.draw();
  }

  draw() {
    if (!this.path) return;
    this.drawMap(this.path);
    this.drawProfile(this.path);
  }

  drawMap(P) {
    const c = this.map, x = c.getContext('2d'), d = this.dpr, W = c.width / d, H = c.height / d;
    x.setTransform(d, 0, 0, d, 0, 0);
    // bounds: the route plus a margin, fitted to the canvas aspect (north up)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of P.pts) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    const pad = Math.max(x1 - x0, z1 - z0) * 0.14 + 15000;
    x0 -= pad;
    x1 += pad;
    z0 -= pad;
    z1 += pad;
    const s = Math.min(W / (x1 - x0), H / (z1 - z0));
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const X = (wx) => W / 2 + (wx - cx) * s, Y = (wz) => H / 2 + (wz - cz) * s;
    const vx0 = cx - W / 2 / s, vx1 = cx + W / 2 / s, vz0 = cz - H / 2 / s, vz1 = cz + H / 2 / s;
    x.fillStyle = C.sea;
    x.fillRect(0, 0, W, H);
    x.fillStyle = C.land;
    x.strokeStyle = C.coast;
    x.lineWidth = 1;
    for (const r of this.land) {
      const [a0, b0, a1, b1] = r.bb;
      if (a1 < vx0 || a0 > vx1 || b1 < vz0 || b0 > vz1) continue;
      x.beginPath();
      const step = Math.max(1, Math.floor(r.pts.length / 1500));
      for (let i = 0; i < r.pts.length; i += step) {
        const p = r.pts[i];
        if (i) x.lineTo(X(p.x), Y(p.z));
        else x.moveTo(X(p.x), Y(p.z));
      }
      x.closePath();
      x.fill();
      x.stroke();
    }
    // other airports in view (context)
    x.font = '600 9px system-ui, sans-serif';
    x.textAlign = 'left';
    x.textBaseline = 'middle';
    for (const ap of this.game.airports || []) {
      if (ap === P.A || ap === P.B) continue;
      if (ap.x < vx0 || ap.x > vx1 || ap.z < vz0 || ap.z > vz1) continue;
      x.fillStyle = C.dim;
      x.fillRect(X(ap.x) - 1.5, Y(ap.z) - 1.5, 3, 3);
      x.fillText(ap.id, X(ap.x) + 4, Y(ap.z));
    }
    // the route (dashed)
    const pts = P.pts;
    x.lineJoin = 'round';
    x.lineCap = 'round';
    x.setLineDash([5, 4]);
    x.strokeStyle = C.route;
    x.lineWidth = 1.6;
    x.beginPath();
    pts.forEach((p, i) => (i ? x.lineTo(X(p.x), Y(p.z)) : x.moveTo(X(p.x), Y(p.z))));
    x.stroke();
    x.setLineDash([]);
    // fixes with labels (skipping any that would overlap one already drawn)
    const boxes = [];
    const free = (bx, by, bw, bh) =>
      !boxes.some((q) => bx < q[0] + q[2] && bx + bw > q[0] && by < q[1] + q[3] && by + bh > q[1]);
    x.font = '600 9.5px ui-monospace, Menlo, monospace';
    for (const p of pts) {
      if (p.kind === 'ap') continue;
      const px = X(p.x), py = Y(p.z), on = p.no <= this.lit;
      x.fillStyle = on ? C.lit : C.fix;
      diamond(x, px, py, 3.2);
      if (p.kind === 'final' && !p.real) continue; // the plain "8 NM" boxes stay unlabelled
      const tw = x.measureText(p.name).width + 4;
      for (const [ox, oy] of [[5, -7], [5, 7], [-tw - 5, -7], [-tw - 5, 7]]) {
        if (free(px + ox, py + oy - 6, tw, 12)) {
          boxes.push([px + ox, py + oy - 6, tw, 12]);
          x.fillStyle = on ? 'rgba(255,190,130,0.95)' : C.text;
          x.fillText(p.name, px + ox + 2, py + oy);
          break;
        }
      }
    }
    // the two airports
    x.font = '800 11px system-ui, sans-serif';
    for (const ap of [P.A, P.B]) {
      const px = X(ap.x), py = Y(ap.z);
      x.fillStyle = C.ap;
      x.beginPath();
      x.arc(px, py, 4, 0, Math.PI * 2);
      x.fill();
      x.strokeStyle = '#0a2233';
      x.lineWidth = 1.5;
      x.stroke();
      x.fillStyle = C.ap;
      x.fillText(ap.id, px + 7, py - 8);
      boxes.push([px + 6, py - 15, 30, 14]);
    }
    // scale bar (50 or 100 NM)
    const nmPx = NM * s, L = nmPx * 100 < W * 0.4 ? 100 : 50;
    x.strokeStyle = C.dim;
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(10, H - 10);
    x.lineTo(10 + L * nmPx, H - 10);
    x.moveTo(10, H - 13);
    x.lineTo(10, H - 7);
    x.moveTo(10 + L * nmPx, H - 13);
    x.lineTo(10 + L * nmPx, H - 7);
    x.stroke();
    x.fillStyle = C.dim;
    x.font = '9px system-ui, sans-serif';
    x.textBaseline = 'bottom';
    x.fillText(`${L} NM`, 12, H - 12);
    x.textAlign = 'right';
    x.fillText('N ↑', W - 8, H - 6);
  }

  drawProfile(P) {
    const c = this.prof, x = c.getContext('2d'), d = this.dpr, W = c.width / d, H = c.height / d;
    x.setTransform(d, 0, 0, d, 0, 0);
    x.fillStyle = '#0b1620';
    x.fillRect(0, 0, W, H);
    const L = 40, R = 8, T = 16, Bm = 16;
    const maxAlt = Math.max(...P.pts.map((p) => p.alt), ...P.terr) * 1.12 + 500;
    const X = (dd) => L + (dd / P.total) * (W - L - R), Y = (a) => H - Bm - (a / maxAlt) * (H - T - Bm);
    // grid: flight levels
    const step = maxAlt > 26000 ? 10000 : maxAlt > 12000 ? 5000 : 2000;
    x.font = '9px ui-monospace, Menlo, monospace';
    x.textAlign = 'right';
    x.textBaseline = 'middle';
    for (let a = step; a < maxAlt; a += step) {
      x.strokeStyle = C.grid;
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(L, Y(a));
      x.lineTo(W - R, Y(a));
      x.stroke();
      x.fillStyle = C.dim;
      x.fillText(a >= 10000 ? `FL${a / 100}` : `${a}`, L - 4, Y(a));
    }
    // terrain under the route
    x.fillStyle = C.terr;
    x.beginPath();
    x.moveTo(X(0), Y(0));
    P.terr.forEach((h, k) => x.lineTo(X((k / (P.terr.length - 1)) * P.total), Y(h)));
    x.lineTo(X(P.total), Y(0));
    x.closePath();
    x.fill();
    // fixes: ticks and names along the top (skipping overlaps)
    let lastX = -1e9;
    x.textAlign = 'center';
    x.textBaseline = 'top';
    x.font = '600 8.5px ui-monospace, Menlo, monospace';
    for (const p of P.pts) {
      const px = X(p.d);
      x.strokeStyle = 'rgba(255,255,255,0.12)';
      x.beginPath();
      x.moveTo(px, T);
      x.lineTo(px, H - Bm);
      x.stroke();
      if ((p.kind === 'final' && !p.real) || px - lastX < 34) continue;
      x.fillStyle = p.no <= this.lit ? 'rgba(255,190,130,0.95)' : C.dim;
      x.fillText(p.name, px, 3);
      lastX = px;
    }
    // planned altitude with a mark at every fix
    const pts = P.pts;
    x.lineJoin = 'round';
    x.strokeStyle = C.route;
    x.lineWidth = 1.5;
    x.beginPath();
    pts.forEach((p, i) => (i ? x.lineTo(X(p.d), Y(p.alt)) : x.moveTo(X(p.d), Y(p.alt))));
    x.stroke();
    for (const p of pts)
      if (p.no) {
        x.fillStyle = p.no <= this.lit ? C.lit : C.fix;
        diamond(x, X(p.d), Y(p.alt), 2.8);
      }
    x.textAlign = 'left';
    x.textBaseline = 'bottom';
    x.fillStyle = C.dim;
    x.font = '9px system-ui, sans-serif';
    x.fillText(P.A.id, L, H - 2);
    x.textAlign = 'right';
    x.fillText(P.B.id, W - R, H - 2);
  }
}

function diamond(x, px, py, r) {
  x.beginPath();
  x.moveTo(px, py - r);
  x.lineTo(px + r, py);
  x.lineTo(px, py + r);
  x.lineTo(px - r, py);
  x.closePath();
  x.fill();
}
