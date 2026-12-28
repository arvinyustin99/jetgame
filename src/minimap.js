import { tasks } from './lifecycle.js';
import { DEG, FT, srgbToLinear } from './util.js';
import { REGION } from './geo.js';
import { SEAM_X } from './field.js';

const ILS_NM = 10, NM_M = 1852, ILS_HALF_PX = 1.6; // ILS rectangle length and half-width
const toS = (c) => Math.round(255 * Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2));

// North-up moving map at the bottom of the screen.
export class Minimap {
  constructor(canvas, game) {
    this.c = canvas;
    this.x = canvas.getContext('2d');
    this.g = game;
    this.zooms = [5000, 15000, 45000, 120000, 237056]; // radius in metres: 2.7, 8, 24, 65 and 128 NM
    this.zoom = 1;
    this.img = null;
    this.bounds = { x0: -22000, x1: 72000, z0: -82000, z1: 16000 };
    this.mpp = 2000; // whole region at 2 km per pixel (coarse on purpose: pixel-art map)
    this.local = null; // 64 km tile at 250 m per pixel around the aircraft, rebuilt as it moves
    this.localJob = null;
    this.tiles = new Map();
    this.tileJob = null; // overview tiles of the map outside the start-up overview
  }

  // shaded pixel colour for a height sample (shared by the overview and the local tile)
  shade(field, x, z, h, west, north, mpp, col, coarse) {
    let r, g, bl;
    if (h < 0) {
      r = 0.07;
      g = 0.25;
      bl = 0.42;
    }
    else {
      if (coarse) field.coarseColor(x, z, h, col);
      else field.color(x, z, h, Math.hypot(h - west, h - north) / mpp, col);
      if (field.macro(x, z).lk > 0.5 && field.S.lv > 0) {
        r = 0.10;
        g = 0.30;
        bl = 0.46;
        return [r, g, bl];
      }
      r = Math.pow(col[0], 1 / 2.2);
      g = Math.pow(col[1], 1 / 2.2);
      bl = Math.pow(col[2], 1 / 2.2);
      const shade = 1 + ((west - h) * 0.6 + (north - h) * 0.9) / mpp * (coarse ? 4 : 1.6);
      r *= shade;
      g *= shade;
      bl *= shade;
    }
    return [r, g, bl];
  }

  updateLocal(ac) {
    const T = 64000, mpp = 250, N = T / mpp;
    const field = this.field;
    if (!field) return;
    const want = (c) => Math.round(c / 16000) * 16000;
    const cx = want(ac.x), cz = want(ac.z);
    if (!this.localJob && (!this.local || this.local.cx !== cx || this.local.cz !== cz)) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = N;
      const ctx = cv.getContext('2d');
      this.localJob = { cx, cz, cv, ctx, id: ctx.createImageData(N, N), row: 0, prev: new Float32Array(N) };
    }
    const J = this.localJob;
    if (!J) return;
    const t0 = performance.now(), col = [0, 0, 0];
    const q = (v) => Math.round(Math.round(Math.min(1, Math.max(0, v)) * 10) / 10 * 255);
    while (J.row < N && performance.now() - t0 < 1.5) {
      const j = J.row, z = J.cz - T / 2 + (j + 0.5) * mpp;
      let left = 0;
      for (let i = 0; i < N; i++) {
        const x = J.cx - T / 2 + (i + 0.5) * mpp;
        const h = field.height(x, z);
        const north = j ? J.prev[i] : h, west = i ? left : h;
        const [r, g, bl] = this.shade(field, x, z, h, west, north, mpp, col, false);
        const k = (j * N + i) * 4;
        J.id.data[k] = q(r);
        J.id.data[k + 1] = q(g);
        J.id.data[k + 2] = q(bl);
        J.id.data[k + 3] = 255;
        J.prev[i] = h;
        left = h;
      }
      J.row++;
    }
    if (J.row >= N) {
      J.ctx.putImageData(J.id, 0, 0);
      this.local = { cx: J.cx, cz: J.cz, img: J.cv, x0: J.cx - T / 2, z0: J.cz - T / 2, size: T, mpp };
      this.localJob = null;
    }
  }

  // the map east (and south) of the start-up overview in tiles of 128 × 128 pixels (256 km) at the same scale,
  // drawn when the view first reaches them: 1.5 ms a frame, nearest first. East of the seam only once its sheet is in.
  updateTiles(ac, reach) {
    const field = this.field, b = this.bounds, mpp = this.mpp, n = 128, T = n * mpp;
    if (!field || !this.img) return;
    if (!this.tileJob) {
      let best = null, bd = 1e18;
      for (let j = Math.floor((ac.z - reach - b.z0) / T); j <= Math.floor((ac.z + reach - b.z0) / T); j++)
        for (let i = Math.floor((ac.x - reach - b.x0) / T); i <= Math.floor((ac.x + reach - b.x0) / T); i++) {
          const x0 = b.x0 + i * T, z0 = b.z0 + j * T, k = i + ',' + j;
          if (this.tiles.has(k)
            || i < 0
            || j < 0
            || x0 > REGION.x1
            || z0 > REGION.z1
            || ((i + 1) * n <= this.imgW && (j + 1) * n <= this.imgH))
            continue;
          if (x0 + T > SEAM_X && !field.east) continue;
          const d = Math.hypot(x0 + T / 2 - ac.x, z0 + T / 2 - ac.z);
          if (d < bd) {
            bd = d;
            best = { k, x0, z0 };
          }
        }
      if (!best) return;
      const cv = document.createElement('canvas');
      cv.width = cv.height = n;
      const ctx = cv.getContext('2d');
      this.tileJob = { ...best, cv, ctx, id: ctx.createImageData(n, n), row: 0, prev: new Float32Array(n) };
    }
    const ox = b.x0 + this.imgW * mpp, oz = b.z0 + this.imgH * mpp;
    const J = this.tileJob,
      t0 = performance.now(),
      col = [0, 0, 0],
      q = (v) => Math.round(Math.round(Math.min(1, v) * 10) / 10 * 255);
    while (J.row < n && performance.now() - t0 < 1.5) {
      const j = J.row++, z = J.z0 + (j + 0.5) * mpp;
      let left = field.coarseHeight(J.x0 - 0.5 * mpp, z);
      for (let i = 0; i < n; i++) {
        const x = J.x0 + (i + 0.5) * mpp;
        if (x > REGION.x1 || z > REGION.z1) break;
        const h = field.coarseHeight(x, z), north = j ? J.prev[i] : field.coarseHeight(x, z - mpp);
        if (x < ox - mpp && z < oz - mpp) {
          J.prev[i] = h;
          left = h;
          continue;
        } // the overview has it (one pixel of overlap)
        const [r, g, bl] = this.shade(field, x, z, h, left, north, mpp, col, true), k = (j * n + i) * 4;
        J.id.data[k] = q(r);
        J.id.data[k + 1] = q(g);
        J.id.data[k + 2] = q(bl);
        J.id.data[k + 3] = 255;
        J.prev[i] = h;
        left = h;
      }
    }
    if (J.row < n) return;
    J.ctx.putImageData(J.id, 0, 0);
    this.tiles.set(J.k, { cv: J.cv, x0: J.x0, z0: J.z0, T });
    this.tileJob = null;
  }

  async buildOverview(field, onProgress) {
    this.field = field;
    const b = this.bounds, mpp = this.mpp;
    const W = Math.floor((b.x1 - b.x0) / mpp), H = Math.floor((b.z1 - b.z0) / mpp); // whole pixels only, so no half-outside column at the seam
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    const id = ctx.createImageData(W, H);
    const prev = new Float32Array(W);
    const col = [0, 0, 0];
    for (let j = 0; j < H; j++) {
      const z = b.z0 + (j + 0.5) * mpp;
      let left = 0;
      for (let i = 0; i < W; i++) {
        const x = b.x0 + (i + 0.5) * mpp;
        const h = field.coarseHeight(x, z);
        const north = j ? prev[i] : h;
        const west = i ? left : h;
        const [r, g, bl] = this.shade(field, x, z, h, west, north, mpp, col, true);
        const k = (j * W + i) * 4;
        const q = (v) => Math.round(Math.round(Math.min(1, v) * 10) / 10 * 255);
        id.data[k] = q(r);
        id.data[k + 1] = q(g);
        id.data[k + 2] = q(bl);
        id.data[k + 3] = 255;
        prev[i] = h;
        left = h;
      }
      if (j % 48 === 0) {
        onProgress && onProgress(j / H);
        await tasks.sleep(0);
        if (!tasks.alive) return;
      }
    }
    ctx.putImageData(id, 0, 0);
    this.img = cv;
    this.imgW = W;
    this.imgH = H;
  }

  cycle() { this.zoom = (this.zoom + 1) % this.zooms.length; }

  // the airports are drawn into a layer twice as wide as the map, which is drawn again only once the aircraft
  // has moved a quarter of its width (650 m on the ground), at another zoom or with other airports in view
  // (land: the terrain picture round the aircraft, laid under them, so that the map is one picture to copy a frame)
  blitAirports(aps, ac, scale, W, H, dpr, land) {
    const ids = aps.map((q) => q.id).join(), w = W * 2, h = H * 2;
    let L = this.apLayer;
    if (!L
      || L.scale !== scale
      || L.ids !== ids
      || L.W !== W
      || L.H !== H
      || L.dpr !== dpr
      || L.land !== land
      || Math.abs(ac.x - L.cx) * scale > W / 2
      || Math.abs(ac.z - L.cz) * scale > H / 2) {
      const cv = (L && L.cv) || document.createElement('canvas');
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      L = this.apLayer = { cv, scale, ids, W, H, dpr, land, cx: ac.x, cz: ac.z };
      const x = cv.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, w, h);
      if (land) {
        x.imageSmoothingEnabled = false;
        const s = land.size * scale;
        x.drawImage(land.img, w / 2 + (land.x0 - L.cx) * scale, h / 2 + (land.z0 - L.cz) * scale, s, s);
      }
      this.drawAirports(x, aps, scale, (wx, wz) => [
        w / 2 + (wx - L.cx) * scale,
        h / 2 + (wz - L.cz) * scale
      ]);
    }
    const px = (v) => Math.round(v * dpr) / dpr; // whole pixels: sharp edges
    this.x.imageSmoothingEnabled = false;
    this.x.drawImage(L.cv, px(-W / 2 + (L.cx - ac.x) * scale), px(-H / 2 + (L.cz - ac.z) * scale), w, h);
  }
  drawAirports(x, aps, scale, P) {
    for (const ap of aps) {
      // real layout: every runway, taxiways, aprons (oriented boxes in the airport frame)
      // as a few cached paths in the airport frame (KUL has 6,450 pieces: drawn one by one they took 7-11 ms a frame)
      if (!ap._mmPaved) ap._mmPaved = pavedPaths(ap);
      const [ox, oy] = P(ap.toWorld(0, 0).x, ap.toWorld(0, 0).z),
        [ax, ay] = P(ap.toWorld(1, 0).x, ap.toWorld(1, 0).z),
        [bx, by] = P(ap.toWorld(0, 1).x, ap.toWorld(0, 1).z);
      x.save();
      x.transform(ax - ox, ay - oy, bx - ox, by - oy, ox, oy);
      for (const q of ap._mmPaved)
        if (scale >= 0.004 || q.runway) {
          x.fillStyle = q.fill;
          x.fill(q.path);
        }
      x.restore();
      // chart airports: aprons, taxiways and buildings drawn from the chart (cached paths in the airport frame)
      if (ap.chart && scale >= 0.004) {
        if (!ap._mmPaths) ap._mmPaths = chartPaths(ap.chart, ap.taxiStrips);
        const pth = ap._mmPaths;
        x.save();
        x.transform(ax - ox, ay - oy, bx - ox, by - oy, ox, oy);
        x.fillStyle = '#6f7277';
        x.fill(pth.paved, 'evenodd');
        if (pth.wide) x.fill(pth.wide);
        if (pth.strips) {
          x.strokeStyle = '#6f7277';
          x.lineWidth = ap.chart.stripW;
          x.lineCap = 'round';
          x.stroke(pth.strips);
        }
        if (scale > 0.02) {
          x.fillStyle = '#c9c2b4';
          x.fill(pth.bld);
        }
        x.restore();
      }
      x.lineWidth = Math.max(1, 2 * Math.min(1, scale * 20));
      for (const rw of ap.runways) {
        const p0 = ap.rwPoint(rw, -rw.L2), p1 = ap.rwPoint(rw, rw.L2);
        const a = ap.toWorld(p0.a, p0.b), b = ap.toWorld(p1.a, p1.b);
        x.strokeStyle = rw.main ? '#fff' : 'rgba(255,255,255,0.55)';
        x.beginPath();
        x.moveTo(...P(a.x, a.z));
        x.lineTo(...P(b.x, b.z));
        x.stroke();
      }
      // terminals
      if (scale > 0.02 && ap.buildingsG)
        for (const q of ap.buildingsG) {
          x.fillStyle = '#6b4a33';
          x.beginPath();
          q.pts.forEach(([a, b], i) => {
            const w = ap.toWorld(a, b);
            const pp = P(w.x, w.z);
            i ? x.lineTo(...pp) : x.moveTo(...pp);
          });
          x.closePath();
          x.fill();
        }
      if (scale > 0.02 && !ap.chart && !ap.aero)
        for (const T of ap.terminals) {
          const f0 = T.faceA(T.s0 + 45), f1 = T.faceA(T.s1 - 45);
          const q = [
            f0,
            f1,
            { a: f1.a + T.na * T.depth, b: f1.b + T.nb * T.depth },
            { a: f0.a + T.na * T.depth, b: f0.b + T.nb * T.depth }
          ].map((p) => {
            const w = ap.toWorld(p.a, p.b);
            return P(w.x, w.z);
          });
          x.fillStyle = '#c9c2b4';
          x.beginPath();
          q.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)));
          x.closePath();
          x.fill();
        }
    }
  }

  draw() {
    const g = this.g, ac = g.ac;
    if (g.vsPanel && g.vsPanel.on) return; // the other tab is open
    const c = this.c, x = this.x;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = '#0b1a24';
    x.fillRect(0, 0, W, H);
    if (!ac) return;
    const onGround = ac.onGround || ac.agl < 8;
    const radius = onGround ? 1300 : this.zooms[this.zoom];
    const scale = (Math.min(W, H) / 2) / radius; // px per metre
    const cxp = W / 2, cyp = H / 2;
    const P = (wx, wz) => [cxp + (wx - ac.x) * scale, cyp + (wz - ac.z) * scale];
    // finer local tile near the aircraft (zoomed-in views)
    if (radius <= 20000) this.updateLocal(ac);
    const L = radius <= 20000 ? this.local : null, hx = W / scale, hz = H / scale; // the airport layer reaches a map's width each way
    const land = L && Math.abs(ac.x - L.x0 - L.size / 2) + 1.5 * hx < L.size / 2 && Math.abs(ac.z - L.z0 - L.size / 2) + 1.5 * hz < L.size / 2
      ? L
      : null;
    // terrain image, unless the finer tile covers the whole map
    if (this.img && !land) {
      const b = this.bounds;
      const sx = (ac.x - b.x0) / this.mpp - (W / 2) / (scale * this.mpp);
      const sy = (ac.z - b.z0) / this.mpp - (H / 2) / (scale * this.mpp);
      const sw = W / (scale * this.mpp), sh = H / (scale * this.mpp);
      x.imageSmoothingEnabled = false;
      x.globalAlpha = 0.95;
      const reach = Math.hypot(W, H) / 2 / scale; // tiles outside the overview
      if (ac.x + reach > b.x0 + this.imgW * this.mpp || ac.z + reach > b.z0 + this.imgH * this.mpp) {
        this.updateTiles(ac, reach);
        for (const t of this.tiles.values()) {
          if (Math.abs(t.x0 + t.T / 2 - ac.x) > reach + t.T / 2
            || Math.abs(t.z0 + t.T / 2 - ac.z) > reach + t.T / 2)
            continue;
          const [tx, ty] = P(t.x0, t.z0);
          x.drawImage(t.cv, tx, ty, t.T * scale + 0.6, t.T * scale + 0.6); // no hairline between tiles
        }
      }
      x.drawImage(this.img, sx, sy, sw, sh, 0, 0, W, H);
      x.globalAlpha = 1;
    }
    if (L && !land) {
      const [lx, ly] = P(L.x0, L.z0);
      x.imageSmoothingEnabled = false;
      x.drawImage(L.img, lx, ly, L.size * scale, L.size * scale);
    }
    // airports
    const viewR = Math.hypot(W, H) / 2 / scale + 6000;
    const shownAps = [];
    for (const ap of g.airports) {
      // culled by the farthest runway end, so a runway in view always shows
      if (ap._mmReach == null)
        ap._mmReach = Math.max(0, ...ap.runways.map((rw) => Math.hypot(rw.ca, rw.cb) + rw.L2));
      if (Math.hypot(ap.x - ac.x, ap.z - ac.z) > viewR + ap._mmReach) continue;
      shownAps.push(ap);
    }
    if (shownAps.length || land) this.blitAirports(shownAps, ac, scale, W, H, dpr, land);
    for (const ap of shownAps) {
      if (!onGround) {
        x.fillStyle = '#fff';
        x.font = '600 11px system-ui, sans-serif';
        x.textAlign = 'left';
        x.textBaseline = 'middle';
        const p = P(ap.x, ap.z);
        x.fillText(ap.id, p[0] + 10, p[1] - 10);
      }
    }
    // ILS line: a plain rectangle outline 10 NM out from the arrival runway's threshold
    // along the extended centreline, only on the approach below 6,000 ft. Drawn after the airports, not inside
    // their loop: that loop skips an airport whose centre is out of view, which at the 2.7 NM zoom hid the line
    // for most of the approach (WSSS: the 20C threshold and the line are well off the airport's centre).
    {
      const m = g.mission, arr = m && m.stage && m.stage.approach && m.arr;
      if (arr
        && !onGround
        && (m.phase === 'ENROUTE' || m.phase === 'APPROACH')
        && ac.y / FT < 6000
        && scale > 0.0006) {
        x.strokeStyle = '#5fe6ff';
        x.lineWidth = 0.8;
        const { sg, thrA } = arr.rwyEnd(m.arrDir);
        const a = arr.toWorld(thrA, 0), b = arr.toWorld(thrA - sg * ILS_NM * NM_M, 0);
        const p0 = P(a.x, a.z), p1 = P(b.x, b.z), L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
        const nx = (-(p1[1] - p0[1]) / L) * ILS_HALF_PX, ny = ((p1[0] - p0[0]) / L) * ILS_HALF_PX;
        x.beginPath();
        x.moveTo(p0[0] + nx, p0[1] + ny);
        x.lineTo(p1[0] + nx, p1[1] + ny);
        x.lineTo(p1[0] - nx, p1[1] - ny);
        x.lineTo(p0[0] - nx, p0[1] - ny);
        x.closePath();
        x.stroke();
      }
    }
    const m = g.mission;
    if (m) {
      // route line
      const pts = m.boxes.map((b) => P(b.x, b.z));
      if (m.stage.approach) {
        const ap = m.arr;
        const e = ap.rwyEnd(m.arrDir);
        const t = ap.toWorld(e.thrA, 0);
        pts.push(P(t.x, t.z));
      }
      x.strokeStyle = 'rgba(255,92,225,0.85)';
      x.lineWidth = 2;
      x.setLineDash([6, 4]);
      x.beginPath();
      pts.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)));
      x.stroke();
      x.setLineDash([]);
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
      m.boxes.forEach((b, i) => {
        const c0 = P(b.x, b.z);
        const next = i === m.boxIdx;
        if (b.kind === 'approach'
          && !next
          && !b.done
          && Math.abs(i - m.boxIdx) > 1
          && this.zoom > 0
          && !onGround) {
          x.fillStyle = '#5fe6ff';
          x.fillRect(Math.round(c0[0]) - 2, Math.round(c0[1]) - 2, 5, 5);
          return;
        }
        const col = b.done
          ? (b.result && b.result.pts > 0 ? '#4dff7a' : '#ff4a4a')
          : next ? '#ffffff' : b.kind === 'approach' || b.blue ? '#5fe6ff' : '#ff5ce1';
        const r = next ? 6 + 2 * pulse : b.done ? 4 : 5.5; // a third smaller
        // square "box" icon rotated to the box orientation
        x.save();
        x.translate(c0[0], c0[1]);
        x.rotate(Math.atan2(b.rz, b.rx));
        x.fillStyle = 'rgba(0,0,0,0.65)';
        x.fillRect(-r - 2, -r * 0.65 - 2, 2 * r + 4, 1.3 * r + 4);
        x.strokeStyle = col;
        x.lineWidth = next ? 2.5 : 2;
        x.strokeRect(-r, -r * 0.65, 2 * r, 1.3 * r);
        if (next) {
          x.fillStyle = col;
          x.fillRect(-2, -2, 4, 4);
        }
        x.restore();
        // a name only on the next box and the one after it, so the map stays readable
        if (!b.done && (i === m.boxIdx || i === m.boxIdx + 1) && !onGround) {
          x.font = `800 ${next ? 12 : 11}px system-ui, sans-serif`;
          x.textAlign = 'left';
          x.textBaseline = 'middle';
          const tw = x.measureText(b.name).width;
          x.fillStyle = 'rgba(0,0,0,0.6)';
          x.fillRect(c0[0] + r + 4, c0[1] - 8, tw + 6, 16);
          x.fillStyle = col;
          x.fillText(b.name, c0[0] + r + 7, c0[1]);
        }
      });
      // runways stay on top of the route line and box icons (v1.14 twenty-fourth round)
      if (!onGround) {
        x.lineWidth = Math.max(1, 2 * Math.min(1, scale * 20));
        for (const ap of shownAps)
          for (const rw of ap.runways) {
            const p0 = ap.rwPoint(rw, -rw.L2), p1 = ap.rwPoint(rw, rw.L2);
            const a = ap.toWorld(p0.a, p0.b), b = ap.toWorld(p1.a, p1.b);
            x.strokeStyle = rw.main ? '#fff' : 'rgba(255,255,255,0.55)';
            x.beginPath();
            x.moveTo(...P(a.x, a.z));
            x.lineTo(...P(b.x, b.z));
            x.stroke();
          }
      }
      // taxi path
      if (m.taxi
        && (m.phase === 'TAXI_OUT'
          || m.phase === 'TAXI_IN'
          || m.phase === 'PARKING'
          || m.phase === 'LINEUP')) {
        const cps = m.taxi.cps;
        x.strokeStyle = '#4dff7a';
        x.lineWidth = 3;
        x.beginPath();
        m.taxi.line.forEach((c2, i) => {
          const p = P(c2.x, c2.z);
          i ? x.lineTo(...p) : x.moveTo(...p);
        });
        x.stroke();
        const n = cps[Math.min(m.taxi.idx, cps.length - 1)];
        const pn = P(n.x, n.z);
        x.fillStyle = '#4dff7a';
        x.beginPath();
        x.arc(pn[0], pn[1], 5, 0, 7);
        x.fill();
      }
    }
    // next box off the map: edge arrow with distance in kilometres
    if (m && !onGround) {
      const b = m.boxes[m.boxIdx];
      if (b) {
        const [bx, by] = P(b.x, b.z);
        const pad = 14;
        if (bx < pad || bx > W - pad || by < 18 + pad || by > H - pad) {
          const ang = Math.atan2(by - cyp, bx - cxp);
          const rx = W / 2 - pad, ry = H / 2 - pad - 9;
          const t = 1 / Math.max(Math.abs(Math.cos(ang)) / rx, Math.abs(Math.sin(ang)) / ry);
          const ax = cxp + Math.cos(ang) * t, ay = cyp + 4 + Math.sin(ang) * t;
          const col = b.kind === 'approach' || b.blue ? '#5fe6ff' : '#ff5ce1';
          x.save();
          x.translate(ax, ay);
          x.rotate(ang);
          x.fillStyle = col;
          x.strokeStyle = '#000';
          x.lineWidth = 1.5;
          x.beginPath();
          x.moveTo(10, 0);
          x.lineTo(-6, -8);
          x.lineTo(-3, 0);
          x.lineTo(-6, 8);
          x.closePath();
          x.fill();
          x.stroke();
          x.restore();
          // the arrow and the name only; the distance is on the route box card
          const label = b.name;
          x.font = '800 12px system-ui, sans-serif';
          const tw = x.measureText(label).width + 10;
          let lx = ax - Math.cos(ang) * 30 - tw / 2, ly = ay - Math.sin(ang) * 22 - 9;
          lx = Math.max(4, Math.min(W - tw - 4, lx));
          ly = Math.max(22, Math.min(H - 22, ly));
          x.fillStyle = 'rgba(0,0,0,0.75)';
          x.fillRect(lx, ly, tw, 18);
          x.fillStyle = col;
          x.textAlign = 'left';
          x.textBaseline = 'middle';
          x.fillText(label, lx + 5, ly + 9);
        }
      }
    }
    // turn arc above 5° of bank: the circle of the current turn radius
    // (true airspeed and bank), drawn ahead of the aircraft for half the zoom's range (1.4 NM at the
    // 2.7 NM zoom, 4 NM at 8 NM), at most one full circle
    {
      const R = ac.turnRadius;
      if (R) {
        const r = Math.abs(R), sgn = Math.sign(R), fx = Math.sin(ac.psi), fz = -Math.cos(ac.psi);
        const ccx = ac.x - fz * sgn * r, ccz = ac.z + fx * sgn * r; // centre on the inside of the turn
        const sweep = Math.min(Math.PI * 2, (0.5 * radius) / r), a0 = Math.atan2(ac.z - ccz, ac.x - ccx);
        const [qx, qy] = P(ccx, ccz);
        x.strokeStyle = 'rgba(120,255,140,0.9)';
        x.lineWidth = 3;
        x.setLineDash([8, 6]);
        x.beginPath();
        x.arc(qx, qy, r * scale, a0, a0 + sgn * sweep, sgn < 0);
        x.stroke();
        x.setLineDash([]);
      }
    }
    // aircraft
    x.save();
    x.translate(cxp, cyp);
    x.rotate(ac.psi);
    x.fillStyle = '#ffd23a';
    x.strokeStyle = '#000';
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(0, -10);
    x.lineTo(2, -3);
    x.lineTo(9, 2);
    x.lineTo(9, 4);
    x.lineTo(2, 2);
    x.lineTo(1.5, 7);
    x.lineTo(4, 9);
    x.lineTo(4, 10.5);
    x.lineTo(0, 9.5);
    x.lineTo(-4, 10.5);
    x.lineTo(-4, 9);
    x.lineTo(-1.5, 7);
    x.lineTo(-2, 2);
    x.lineTo(-9, 4);
    x.lineTo(-9, 2);
    x.lineTo(-2, -3);
    x.closePath();
    x.fill();
    x.stroke();
    x.restore();
    // frame info
    x.fillStyle = 'rgba(0,0,0,0.55)';
    x.fillRect(0, 0, W, 18);
    x.fillStyle = '#fff';
    x.font = '600 11px system-ui, sans-serif';
    x.textBaseline = 'middle';
    x.textAlign = 'left';
    x.fillText('N ▲', 6, 9);
    x.textAlign = 'right';
    x.fillText(
      onGround ? 'AIRPORT' : `${(radius / 1852).toFixed(radius < 9000 ? 1 : 0)} NM · M to zoom`,
      W - 6,
      9
    );
  }
}

// Path2D objects (airport frame, metres) for a chart airport's paved areas, taxiway strips and buildings
function chartPaths(C, wide) {
  const paved = new Path2D(), bld = new Path2D();
  const ring = (p, pts) => {
    pts.forEach(([a, b], i) => (i ? p.lineTo(a, b) : p.moveTo(a, b)));
    p.closePath();
  };
  for (const q of C.paved) {
    ring(paved, q.o);
    for (const h of q.h || []) ring(paved, h);
  }
  for (const b of C.bld) ring(bld, b.p);
  let strips = null;
  if (C.stripW) {
    strips = new Path2D();
    const N = C.taxi.n;
    for (const [i, j] of C.taxi.e) {
      strips.moveTo(N[i][0], N[i][1]);
      strips.lineTo(N[j][0], N[j][1]);
    }
  }
  let widePath = null; // the widened taxiways
  if (wide) {
    widePath = new Path2D();
    for (const q of wide) {
      const s = new Path2D();
      ring(s, q.pts);
      widePath.addPath(s);
    }
  }
  return { paved, bld, strips, wide: widePath };
}

// an airport's pavement as paths in the airport frame (metres), one per kind and colour in drawing order. All rings
// turn the same way, so overlapping pieces of one path do not cancel out.
function pavedPaths(ap) {
  const out = [], by = new Map();
  for (const kind of ['poly', 'disc', 'apron', 'jpoly', 'lane', 'taxiway', 'pad', 'runway'])
    for (const r of ap.paved) {
      if (r.kind !== kind) continue;
      const sty = r.edge && r.edge.style && ap.aero && ap.aero.edgeStyles && ap.aero.edgeStyles[r.edge.style]; // v2 edge colours
      const own = kind === 'poly' || kind === 'disc' || kind === 'jpoly'; // v1.8 graph aerodromes: apron polygons, junction polygons (taxiway colour)
      const fill = own
        ? (kind === 'poly' ? '#8a8d91' : '#5b5e63')
        : kind === 'runway'
          ? (r.main ? '#2a2c30' : '#3a3c40')
          : sty ? sty.mapColor : kind === 'apron' ? '#8a8d91' : '#5b5e63';
      let q = by.get(kind + fill);
      if (!q) {
        q = { path: new Path2D(), fill, runway: kind === 'runway' };
        by.set(kind + fill, q);
        out.push(q);
      }
      if (kind === 'disc') {
        q.path.moveTo(r.a + r.r, r.b);
        q.path.arc(r.a, r.b, r.r, 0, Math.PI * 2);
        q.path.closePath();
        continue;
      }
      let pts = own
        ? r.pts
        : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) =>
          [r.a + su * r.hl * r.ua - sv * r.hw * r.ub, r.b + su * r.hl * r.ub + sv * r.hw * r.ua]);
      let area = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
        area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
      if (area < 0) pts = [...pts].reverse();
      pts.forEach(([a, b], i) => (i ? q.path.lineTo(a, b) : q.path.moveTo(a, b)));
      q.path.closePath();
    }
  return out;
}
