// boarding scene: a top-down cutaway of the cabin (real seat map of the type, see config.js
// AIRCRAFT[*].cabin) that fills before taxi. Load factor 70–100 %, 95–100 % on weekends. Business boards
// first, then economy from the back in four zones. no passenger figures — a seat simply fills with its
// occupied colour (empty seats are outlines), with a soft click per seat and a two-tone chime when the
// doors close. Skippable (button, Enter, Space, Esc or a click/tap); finishes on its own after a few seconds.
import { seatMap } from './config.js';

// occupied colours by cabin (empty seats show the same colour as an outline only)
const FILL = { J: '#a77fd6', Y: '#4f95e0', exit: '#4fc293' };
const EMPTY = '#1b2532';

export class Boarding {
  // sound: { seat(i), doors() } — the game's audio (optional)
  constructor(root, sound = null) {
    this.root = root;
    this.sound = sound;
    this.canvas = root.querySelector('canvas');
    this.active = false;
    this.onDone = null;
    root.querySelector('[data-skip]').addEventListener('click', (e) => {
      e.stopPropagation();
      this.finish();
    });
    root.addEventListener('pointerdown', () => {
      if (this.active && this.t > 0.4) this.finish();
    });
    // capture phase on window: runs before the game's key handler, which never sees the skip key
    window.addEventListener('keydown', (e) => {
      if (!this.active
        || this.root.classList.contains('paused-under')
        || !['Enter', 'Space', 'Escape', 'NumpadEnter'].includes(e.code))
        return; // paused: keys go to the pause menu
      e.preventDefault();
      e.stopPropagation();
      if (this.t > 0.3) this.finish();
    }, true);
  }

  // spec: aircraft type · info: { title, sub, load (0..1), weekend } · onDone(result)
  start(spec, info, onDone) {
    this.spec = spec;
    this.info = info;
    this.onDone = onDone;
    const seats = seatMap(spec);
    this.seats = seats;
    const n = Math.round(seats.length * info.load);
    this.pax = n;
    // layout along the cabin: x in inches from the first row, rows keep their real pitch
    const rows = [];
    let x = 0, last = null;
    for (const c of spec.cabin) {
      const skip = new Set(c.skip || []);
      if (last) x += 30; // galley / divider between cabins
      for (let r = c.rows[0]; r <= c.rows[1]; r++) {
        if (skip.has(r)) continue;
        if ((c.exits || []).includes(r)) x += 6;
        rows.push({ row: r, cls: c.cls, x, pitch: c.pitch, layout: c.layout });
        x += c.pitch;
      }
      last = c;
    }
    this.rows = rows;
    this.lenIn = x;
    const rowOf = new Map(rows.map((r) => [r.row, r]));
    const maxAbreast = Math.max(...spec.cabin.map((c) => c.layout.replace(/ /g, '').length + c.layout.split(' ').length - 1));
    this.lanes = maxAbreast;
    // seat lateral positions: letters left→right with an aisle lane between groups, centred
    for (const s of seats) {
      const r = rowOf.get(s.row);
      const groups = r.layout.split(' ');
      const total = groups.join('').length + groups.length - 1;
      let lane = (maxAbreast - total) / 2, found = null, aisles = [];
      for (let gi = 0; gi < groups.length; gi++) {
        for (const L of groups[gi]) {
          if (L === s.letter) found = lane;
          lane += 1;
        }
        if (gi < groups.length - 1) {
          aisles.push(lane);
          lane += 1;
        }
      }
      s.lane = found;
      s.x = r.x + r.pitch * 0.5;
      s.pitch = r.pitch;
      s.wide = r.cls !== 'Y';
      s.aisle = aisles.reduce(
        (a, b) => (Math.abs(b - s.lane) < Math.abs(a - s.lane) ? b : a),
        aisles[0] ?? maxAbreast / 2
      );
      s.who = null;
    }
    // who sits where (stable per flight): pick n seats, board J/F first, then economy back to front in zones
    let h = info.seed >>> 0 || 1;
    const rnd = () => {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      return (h >>> 0) / 4294967296;
    };
    const pool = seats.map((s, i) => ({ s, k: rnd() + (s.exit ? 0.15 : 0) }))
      .sort((a, b) => a.k - b.k)
      .slice(0, n)
      .map((q) => q.s);
    const zone = (s) => (s.wide ? -1 : 3 - Math.floor((s.x / this.lenIn) * 4 * 0.999));
    this.queue = pool.map((s) => ({ s, z: zone(s), k: rnd() })).sort((a, b) => a.z - b.z || a.k - b.k)
      .map(({ s }) => ({ s, t0: 0, seated: false }));
    this.T = Math.min(7, Math.max(3.5, 2.5 + n * 0.012));
    const spawn = (this.T - 0.8) / Math.max(1, this.queue.length);
    this.queue.forEach((p, i) => { p.t0 = 0.35 + i * spawn; });
    this.lastClick = -1;
    this.t = 0;
    this.seated = 0;
    this.closedAt = null;
    this.active = true;
    this.root.classList.remove('hidden');
    this.root.querySelector('[data-title]').textContent = info.title;
    this.root.querySelector('[data-sub]').textContent = info.sub;
    this.resize();
    this.draw();
  }

  resize() {
    const c = this.canvas,
      w = Math.min(980, window.innerWidth - 40),
      hh = Math.min(300, Math.max(170, w * 0.3));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.style.width = `${w}px`;
    c.style.height = `${hh}px`;
    c.width = Math.round(w * dpr);
    c.height = Math.round(hh * dpr);
    this.dpr = dpr;
  }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    let seated = 0, fresh = 0;
    for (const p of this.queue) {
      if (!p.seated && this.t >= p.t0) {
        p.seated = true;
        p.s.who = true;
        fresh++;
      }
      if (p.seated) seated++;
    }
    this.seated = seated;
    // one soft click per seat, throttled to 1 every 55 ms so a fast fill stays a patter, not a buzz
    if (fresh && this.sound && this.t - this.lastClick > 0.055) {
      this.lastClick = this.t;
      this.sound.seat(seated);
    }
    if (seated === this.queue.length && this.closedAt === null) {
      this.closedAt = this.t;
      if (this.sound) this.sound.doors();
    }
    this.draw();
    if (this.closedAt !== null && this.t - this.closedAt > 1.1) this.finish();
  }

  finish() {
    if (!this.active) return;
    for (const p of this.queue) {
      p.seated = true;
      p.s.who = true;
    }
    this.seated = this.queue.length;
    this.active = false;
    this.root.classList.add('hidden');
    const cb = this.onDone;
    this.onDone = null;
    if (cb) cb({ passengers: this.pax, seats: this.seats.length, load: this.info.load });
  }

  draw() {
    const c = this.canvas, x = c.getContext('2d'), d = this.dpr;
    const W = c.width / d, H = c.height / d;
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, W, H);
    const nose = W * 0.09, tail = W * 0.1;
    const x0 = nose + 10, x1 = W - tail - 10;
    const sx = (x1 - x0) / this.lenIn; // px per inch
    const laneH = Math.min((H - 70) / (this.lanes + 0.8), 26);
    const bodyH = laneH * (this.lanes + 0.8);
    const cy = H / 2 + 6, top = cy - bodyH / 2;
    // wings (behind the fuselage)
    x.fillStyle = 'rgba(160,180,205,0.18)';
    const wx = x0 + (x1 - x0) * 0.36, wl = (x1 - x0) * 0.22;
    for (const sg of [-1, 1]) {
      x.beginPath();
      x.moveTo(wx, cy + sg * bodyH * 0.45);
      x.lineTo(wx + wl * 0.9, cy + sg * (H * 0.5));
      x.lineTo(wx + wl * 1.25, cy + sg * (H * 0.5));
      x.lineTo(wx + wl * 1.05, cy + sg * bodyH * 0.45);
      x.closePath();
      x.fill();
    }
    // fuselage shell
    x.fillStyle = 'rgba(235,240,247,0.94)';
    x.strokeStyle = 'rgba(255,255,255,0.9)';
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(x0, top);
    x.lineTo(x1, top);
    x.quadraticCurveTo(x1 + tail * 0.75, top + bodyH * 0.05, x1 + tail, cy - bodyH * 0.08);
    x.lineTo(x1 + tail, cy + bodyH * 0.08);
    x.quadraticCurveTo(x1 + tail * 0.75, top + bodyH * 0.95, x1, top + bodyH);
    x.lineTo(x0, top + bodyH);
    x.bezierCurveTo(x0 - nose * 0.55, top + bodyH, x0 - nose, cy + bodyH * 0.25, x0 - nose, cy);
    x.bezierCurveTo(x0 - nose, cy - bodyH * 0.25, x0 - nose * 0.55, top, x0, top);
    x.fill();
    x.stroke();
    // cockpit windows
    x.fillStyle = '#1c2632';
    x.beginPath();
    x.ellipse(x0 - nose * 0.72, cy, nose * 0.12, bodyH * 0.22, 0, 0, Math.PI * 2);
    x.fill();
    // forward door (boarding)
    x.fillStyle = '#ffcf3a';
    x.fillRect(x0 - 7, top - 3, 10, 5);
    // seats: an outline while empty, filled with the occupied colour once taken (hard-edged, no smoothing)
    const laneY = (lane) => top + laneH * 0.4 + (lane + 0.5) * laneH;
    for (const s of this.seats) {
      const w = Math.max(3, Math.round(s.pitch * sx * 0.72)),
        hgt = Math.round(laneH * (s.wide ? 0.86 : 0.78));
      const px = Math.round(x0 + s.x * sx - w / 2), py = Math.round(laneY(s.lane) - hgt / 2);
      const col = s.wide ? FILL.J : s.exit ? FILL.exit : FILL.Y;
      x.fillStyle = s.who ? col : EMPTY;
      x.fillRect(px, py, w, hgt);
      if (!s.who) {
        x.strokeStyle = col;
        x.lineWidth = 1;
        x.strokeRect(px + 0.5, py + 0.5, w - 1, hgt - 1);
      }
      else {
        x.fillStyle = 'rgba(0,0,0,0.22)';
        x.fillRect(px, py, Math.max(1, Math.round(w * 0.22)), hgt);
      } // seat back
    }
    // header numbers
    x.fillStyle = '#ffffff';
    x.font = '700 13px system-ui, sans-serif';
    x.textBaseline = 'top';
    const pct = Math.round((this.seated / Math.max(1, this.seats.length)) * 100);
    const done = this.closedAt !== null;
    x.fillText(
      done
        ? `Boarding complete · ${this.pax} passengers · doors closed`
        : `Boarding… ${this.seated} / ${this.pax} passengers`,
      10,
      8
    );
    x.textAlign = 'right';
    x.fillText(`${pct}% of ${this.seats.length} seats${this.info.weekend ? ' · weekend' : ''}`, W - 10, 8);
    x.textAlign = 'left';
    // legend
    x.font = '11px system-ui, sans-serif';
    const leg = [];
    if (this.seats.some((s) => s.wide))
      leg.push([FILL.J, this.spec.cabin.filter((q) => q.cls !== 'Y').map((q) => q.name).join(' / ')]);
    leg.push(
      [FILL.Y, this.spec.cabin.filter((q) => q.cls === 'Y').map((q) => q.name).join(' / ')],
      [FILL.exit, 'Exit row'],
      [null, 'Empty seat']
    );
    let lx = 10;
    for (const [col, txt] of leg) {
      if (col) {
        x.fillStyle = col;
        x.fillRect(lx, H - 16, 10, 10);
      }
      else {
        x.fillStyle = EMPTY;
        x.fillRect(lx, H - 16, 10, 10);
        x.strokeStyle = FILL.Y;
        x.lineWidth = 1;
        x.strokeRect(lx + 0.5, H - 15.5, 9, 9);
      }
      x.fillStyle = 'rgba(255,255,255,0.8)';
      x.fillText(txt, lx + 14, H - 17);
      lx += x.measureText(txt).width + 32;
    }
  }
}
