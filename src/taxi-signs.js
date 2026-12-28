import * as THREE from 'three';

// Taxi direction placards: ICAO-style yellow direction signs with a black arrow, standing at the edge of
// the taxi route. Only the next placard is shown; it disappears once the aircraft's reference point has
// gone half a body length beyond it and the following placard appears at once.
//
//   ↑ straight : on the left edge, ~120 m into a long straight stretch (> 250 m to the next turn sign),
//                repeated every 400 m while > 250 m remain before the next turn sign.
//   ← / → turn : on the side of the turn, ~16 m before the arc begins.
//
// World frame: x east, z south (three.js default, y up). Heading t = (tx, tz) → right = (-tz, tx),
// left = (tz, -tx). The turn side is taken from the geometry of the line (cross product of the tangents
// before and after the arc); `corners[].dir` is cross-checked against it.

const BOARD_W = 6.5, BOARD_H = 3.2, BOARD_Y = 0.08; // board size; it stands directly on the ground (no posts)
const FRAME = 0.12, DEPTH = 0.7;                    // black frame border and block thickness (freestanding block)
const TURN_LEAD = 16;                               // turn sign: metres before the arc starts
const STRAIGHT_FIRST = 120, STRAIGHT_REPEAT = 400, STRAIGHT_MIN = 250;
const YELLOW = '#f2c21b', BLACK = '#111111';

// ---- arrow textures: one per type, created lazily and shared ----
const TEX = {};
function arrowTexture(type) {
  if (TEX[type]) return TEX[type];
  const W = 512, H = 250; // same aspect as the board (6.5 × 3.2)
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = YELLOW;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = BLACK;
  x.lineWidth = 8;
  x.strokeRect(10, 10, W - 20, H - 20); // inner border line
  x.fillStyle = BLACK;
  x.save();
  x.translate(W / 2, H / 2);
  // arrow drawn pointing up, rotated for left/right
  if (type === 'left') x.rotate(-Math.PI / 2);
  else if (type === 'right') x.rotate(Math.PI / 2);
  const L = type === 'straight' ? 190 : 300;            // total arrow length
  const sw = 26, hw = 70, hl = type === 'straight' ? 82 : 96; // shaft half width, head half width, head length
  const top = -L / 2, bot = L / 2;
  x.beginPath();
  x.moveTo(0, top);
  x.lineTo(hw, top + hl);
  x.lineTo(sw, top + hl);
  x.lineTo(sw, bot);
  x.lineTo(-sw, bot);
  x.lineTo(-sw, top + hl);
  x.lineTo(-hw, top + hl);
  x.closePath();
  x.fill();
  x.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  TEX[type] = t;
  return t;
}

function disposeTextures() {
  for (const k of Object.keys(TEX)) {
    TEX[k].dispose();
    delete TEX[k];
  }
}

export class TaxiSigns {
  constructor(scene) {
    this.scene = scene;
    this.group = null;
    this.signs = [];
    this.idx = 0;       // segment index of the last projection
    this.station = 0;   // aircraft station along the line
    this.cur = -1;      // index of the visible sign
    this.night = 0;
    this._seeded = false;
    this._shownAt = 0;
  }

  setRoute({ origin, elev = 0, line, corners = [], edgeOffset = 30, bodyLength = 40 }) {
    this.clear();
    if (!line || line.length < 2) return;
    const ox = origin ? origin.x : line[0].x, oz = origin ? origin.z : line[0].z;
    this.origin = { x: ox, z: oz };
    this.line = line;
    this.edgeOffset = edgeOffset;
    this.half = bodyLength / 2;
    const n = line.length;
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++)
      cum[i] = cum[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
    this.cum = cum;
    const total = cum[n - 1];

    // ---- sign stations ----
    const signs = [];
    const turns = corners
      .filter((c) => c && c.lineStart != null && c.lineEnd != null)
      .slice()
      .sort((p, q) => p.lineStart - q.lineStart);
    let boundary = 0;     // station where the current straight stretch begins (end of the last arc)
    let lastSign = -1e9;  // keep stations strictly increasing
    const addStraights = (from, to) => {
      if (to - from <= STRAIGHT_MIN) return;
      let s = from + Math.min(STRAIGHT_FIRST, (to - from) * 0.4);
      for (let k = 0; k < 50; k++) {
        if (s > lastSign + 1) {
          signs.push({ type: 'straight', station: s });
          lastSign = s;
        }
        s += STRAIGHT_REPEAT;
        if (to - s <= STRAIGHT_MIN) break;
      }
    };
    for (const c of turns) {
      const s0 = cum[Math.max(0, Math.min(n - 1, c.lineStart))];
      const s1 = cum[Math.max(0, Math.min(n - 1, c.lineEnd))];
      let st = Math.max(s0 - TURN_LEAD, boundary + 2, 0, lastSign + 2);
      if (st > s1) st = s1; // degenerate: arc right after the previous one
      addStraights(boundary, st);
      const dir = this._turnSide(c) || c.dir;
      signs.push({
        type: dir === 'left' ? 'left' : 'right',
        station: st,
        turnDeg: c.turnDeg,
        arcStart: s0,
        arcEnd: s1
      });
      lastSign = st;
      boundary = Math.max(boundary, s1);
    }
    addStraights(boundary, total);

    // ---- positions: lateral offset at the sign station, facing the approaching aircraft ----
    for (const s of signs) {
      const p = this._pointAt(s.station);
      const side = s.type === 'right' ? 1 : -1; // +1 right, -1 left
      s.x = p.x + side * -p.tz * edgeOffset;
      s.z = p.z + side * p.tx * edgeOffset;
      s.side = side > 0 ? 'right' : 'left';
      s.rotY = Math.atan2(-p.tx, -p.tz); // local +Z (board face) → -tangent
    }
    this.signs = signs;

    // ---- one placard mesh, moved and re-skinned per sign ----
    const grp = new THREE.Group();
    grp.name = 'taxi-signs';
    grp.position.set(ox, elev, oz);
    const placard = new THREE.Group();
    const dark = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
    const frameGeo = new THREE.BoxGeometry(BOARD_W + 2 * FRAME, BOARD_H + 2 * FRAME, DEPTH).translate(
      0,
      BOARD_Y + BOARD_H / 2,
      0
    );
    const faceGeo = new THREE.PlaneGeometry(BOARD_W, BOARD_H).translate(
      0,
      BOARD_Y + BOARD_H / 2,
      DEPTH / 2 + 0.02
    );
    const frame = new THREE.Mesh(frameGeo, dark);
    const face = new THREE.Mesh(faceGeo, dark); // arrow material set per sign
    face.renderOrder = 1;
    // a ground-level block, sloped slightly back so it reads from the cockpit
    placard.add(frame, face);
    placard.visible = false;
    grp.add(placard);
    this.faceMats = {};
    this._geos = [frameGeo, faceGeo];
    this._mats = [dark];
    this.group = grp;
    this.placard = placard;
    this.face = face;
    this.scene.add(grp);

    this.idx = 0;
    this.station = 0;
    this.cur = -1;
    this._seeded = false;
    this.setNight(this.night);
  }

  // 'left' | 'right' from the line geometry around a corner, or null if it can't tell
  _turnSide(c) {
    const L = this.line, n = L.length;
    const i0 = Math.max(0, Math.min(n - 2, c.lineStart)), i1 = Math.max(1, Math.min(n - 1, c.lineEnd));
    const a = i0 > 0 ? i0 - 1 : i0, b = i0 > 0 ? i0 : i0 + 1;
    const d = i1 < n - 1 ? i1 + 1 : i1, e = i1 < n - 1 ? i1 : i1 - 1;
    const t0x = L[b].x - L[a].x, t0z = L[b].z - L[a].z, t1x = L[d].x - L[e].x, t1z = L[d].z - L[e].z;
    const cr = t0x * t1z - t0z * t1x;
    const m = Math.hypot(t0x, t0z) * Math.hypot(t1x, t1z);
    if (!m || Math.abs(cr) / m < 0.05) return null;
    const side = cr > 0 ? 'right' : 'left';
    if (c.dir && c.dir !== side && !TaxiSigns._warned) {
      TaxiSigns._warned = true;
      console.warn(`TaxiSigns: corner dir '${c.dir}' disagrees with the line geometry ('${side}'); using the geometry`);
    }
    return side;
  }

  // point + unit tangent at a station (world coordinates)
  _pointAt(s) {
    const L = this.line, cum = this.cum, n = L.length;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const a = L[lo], b = L[hi];
    const len = cum[hi] - cum[lo] || 1;
    const f = Math.max(0, Math.min(1, (s - cum[lo]) / len));
    let tx = b.x - a.x, tz = b.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx, tz };
  }

  _faceMat(type) {
    if (!this.faceMats[type]) {
      const map = arrowTexture(type);
      // unlit: full brightness day and night (illuminated taxi sign)
      const m = new THREE.MeshBasicMaterial({
        map,
        color: 0xffffff,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      });
      this.faceMats[type] = m;
    }
    return this.faceMats[type];
  }

  // project (x, z) onto segments [i0, i1); returns { i, s, d2 }
  _project(x, z, i0, i1) {
    const L = this.line, cum = this.cum;
    let best = { i: i0, s: cum[i0], d2: Infinity };
    for (let i = i0; i < i1; i++) {
      const a = L[i], b = L[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
      let f = l2 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
      f = f < 0 ? 0 : f > 1 ? 1 : f;
      const px = a.x + dx * f - x, pz = a.z + dz * f - z, d2 = px * px + pz * pz;
      if (d2 < best.d2) best = { i, s: cum[i] + Math.sqrt(l2) * f, d2 };
    }
    return best;
  }

  update(x, z) {
    if (!this.group || !this.signs) return;
    const n = this.line.length, cum = this.cum;
    let p;
    if (!this._seeded) {
      p = this._project(x, z, 0, n - 1);
      this._seeded = true;
    }
    else {
      // window: a few segments back, up to ~250 m ahead
      const i0 = Math.max(0, this.idx - 3);
      let i1 = this.idx + 1;
      while (i1 < n - 1 && cum[i1] - cum[this.idx] < 250) i1++;
      p = this._project(x, z, i0, i1);
      if (p.d2 > 80 * 80) {
        // lost (teleport, big detour): search forward from here
        const q = this._project(x, z, i0, n - 1);
        if (q.d2 < p.d2) p = q;
      }
    }
    this.idx = p.i;
    this.station = p.s;
    // next sign not yet passed by half a body length (monotonic)
    let k = Math.max(0, this.cur);
    while (k < this.signs.length && this.station > this.signs[k].station + this.half) k++;
    if (k !== this.cur) {
      this.cur = k;
      const s = this.signs[k];
      if (s) {
        this.placard.position.set(s.x - this.origin.x, 0, s.z - this.origin.z);
        this.placard.rotation.set(0, s.rotY, 0);
        this.face.material = this._faceMat(s.type);
        this._shownAt = performance.now();
      }
      this.placard.visible = !!s;
    }
    if (this.placard.visible) {
      // pop in over 0.3 s, then a gentle pulse
      const t = (performance.now() - this._shownAt) / 1000;
      const pop = t < 0.3 ? 0.4 + 0.6 * Math.sin((t / 0.3) * Math.PI / 2) : 1;
      this.placard.scale.setScalar(pop * (1 + 0.025 * Math.sin(t * 4)));
    }
  }

  setNight(k) {
    this.night = Math.max(0, Math.min(1, k || 0));
    // faces are unlit (MeshBasicMaterial), always at full brightness
  }

  get current() {
    const s = this.signs && this.cur >= 0 ? this.signs[this.cur] : null;
    if (!s) return null;
    return {
      type: s.type,
      station: s.station,
      index: this.cur,
      count: this.signs.length,
      x: s.x,
      z: s.z,
      side: s.side,
      distance: s.station - this.station,
      turnDeg: s.turnDeg
    };
  }

  // all planned signs (debug)
  get plan() { return this.signs.map((s) => ({ type: s.type, station: s.station, side: s.side })); }

  clear() {
    if (this.group) {
      this.scene.remove(this.group);
      for (const g of this._geos) g.dispose();
      for (const m of this._mats) m.dispose();
      for (const m of Object.values(this.faceMats)) m.dispose();
      disposeTextures();
    }
    this.group = null;
    this.placard = null;
    this.face = null;
    this.signs = [];
    this.faceMats = {};
    this._geos = [];
    this._mats = [];
    this.cur = -1;
    this.idx = 0;
    this.station = 0;
    this._seeded = false;
  }
}
