import * as THREE from 'three';
import { DEG, FT, KT, FPM, NM, clamp, wrap360 } from './util.js';

// Day palette / night palette (dimmer, less glare in the dark)
const DAY = {
  GREEN: '#6dff9c',
  AMBER: '#ffbf3a',
  RED: '#ff4a4a',
  MAGENTA: '#ff5ce1',
  CYAN: '#5fe6ff',
  WHITE: '#ffffff'
};
const NIGHT = {
  GREEN: '#3fc47a',
  AMBER: '#d99a2b',
  RED: '#d63a3a',
  MAGENTA: '#c64bb0',
  CYAN: '#3fa9c4',
  WHITE: '#c8d2dc'
};
const OUTLINE = 'rgba(0,0,0,0.82)';
const LINE_K = 0.8; // HUD line width scale
let GREEN = DAY.GREEN,
  AMBER = DAY.AMBER,
  RED = DAY.RED,
  MAGENTA = DAY.MAGENTA,
  CYAN = DAY.CYAN,
  WHITE = DAY.WHITE;

export class Hud {
  // canvas: the HUD (hard-edged, see the #jl-hard filter in template.html) · hz: the horizon line's own
  // canvas, the one thing on screen that keeps smooth (anti-aliased) edges
  constructor(canvas, hz = null) {
    this.c = canvas;
    this.x = canvas.getContext('2d');
    this.hz = hz;
    this.hx = hz ? hz.getContext('2d') : null;
    // every HUD line and outline is 20% thinner (set at the context, so all lineWidth values
    // drawn below scale alike; the horizon canvas too)
    for (const c of [this.x, this.hx].filter(Boolean)) {
      const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'lineWidth');
      Object.defineProperty(c, 'lineWidth', {
        get() {
          return d.get.call(c) / LINE_K;
        }, set(v) {
          d.set.call(c, v * LINE_K);
        }, configurable: true
      });
      // and every HUD text 20% lighter: a numeric weight × 0.8 to the nearest 100 (600 → 500, 700/800 → 600)
      const f = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
      Object.defineProperty(c, 'font', {
        get() {
          return f.get.call(c);
        }, set(v) {
          f.set.call(
            c,
            String(v).replace(/^(\d{3}) /, (m, w) => `${Math.max(300, Math.round(w * 0.8 / 100) * 100)} `)
          );
        }, configurable: true
      });
    }
    this.v = new THREE.Vector3();
    this.flash = 0;
    this.installOutline();
  }

  // High contrast without glow: every stroke, text and bright fill gets a thin dark outline drawn
  // underneath (one extra plain stroke) instead of the old shadowBlur, which blurred every glyph.
  installOutline() {
    const c = this.x, self = this;
    const stroke = c.stroke.bind(c), fill = c.fill.bind(c), fillText = c.fillText.bind(c);
    let lastStyle = '', lastDark = false;
    const dark = (st) => {
      if (typeof st !== 'string') return true;
      if (st === lastStyle) return lastDark;
      let r = 255, g = 255, b = 255, a = 1, m;
      if (st[0] === '#') {
        const n = parseInt(st.slice(1, 7), 16);
        r = n >> 16;
        g = (n >> 8) & 255;
        b = n & 255;
      }
      else if ((m = /rgba?\(([^)]+)\)/.exec(st))) { [r, g, b, a = 1] = m[1].split(',').map(Number); }
      lastStyle = st;
      lastDark = a < 0.5 || 0.2126 * r + 0.7152 * g + 0.0722 * b < 70;
      return lastDark;
    };
    const outlinePath = (a, width) => {
      const ss = c.strokeStyle, lw = c.lineWidth;
      c.strokeStyle = OUTLINE;
      c.lineWidth = width;
      if (a[0] instanceof Path2D) stroke(a[0]); else stroke();
      c.strokeStyle = ss;
      c.lineWidth = lw;
    };
    this.outline = true;
    c.stroke = (...a) => {
      if (self.outline) outlinePath(a, c.lineWidth + self.ow);
      stroke(...a);
    };
    c.fill = (...a) => {
      if (self.outline && !dark(c.fillStyle)) outlinePath(a, self.ow);
      fill(...a);
    };
    c.fillText = (t, X, Y, mw) => {
      if (self.outline && !dark(c.fillStyle)) {
        const ss = c.strokeStyle, lw = c.lineWidth, lj = c.lineJoin;
        c.strokeStyle = OUTLINE;
        c.lineWidth = self.ow;
        c.lineJoin = 'round';
        if (mw === undefined) c.strokeText(t, X, Y); else c.strokeText(t, X, Y, mw);
        c.strokeStyle = ss;
        c.lineWidth = lw;
        c.lineJoin = lj;
      }
      if (mw === undefined) fillText(t, X, Y); else fillText(t, X, Y, mw);
    };
  }

  resize(w, h, dpr) {
    this.c.width = Math.round(w * dpr);
    this.c.height = Math.round(h * dpr);
    this.c.style.width = w + 'px';
    this.c.style.height = h + 'px';
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    if (this.hz) {
      // the smooth horizon line is drawn at the full device resolution
      const d = Math.min(2, window.devicePixelRatio || 1);
      this.hz.width = Math.round(w * d);
      this.hz.height = Math.round(h * d);
      this.hz.style.width = w + 'px';
      this.hz.style.height = h + 'px';
      this.hzDpr = d;
    }
  }

  proj(cam, dx, dy, dz) {
    const v = this.v.set(
      cam.position.x + dx * 1e4,
      cam.position.y + dy * 1e4,
      cam.position.z + dz * 1e4
    ).project(cam);
    if (v.z > 1 || v.z < -1) return null;
    return [(v.x * 0.5 + 0.5) * this.w, (-v.y * 0.5 + 0.5) * this.h];
  }
  projPoint(cam, x, y, z) {
    const v = this.v.set(x, y, z);
    const camSpace = v.clone().applyMatrix4(cam.matrixWorldInverse);
    const behind = camSpace.z > 0;
    v.project(cam);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, behind };
  }

  draw(game, dt) {
    const x = this.x, w = this.w, h = this.h;
    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    const jolt = game.cloudShake && game.cloudShake.hud; // reverse thrust shakes the instruments too
    if (jolt && jolt.x) x.translate(jolt.x * h, jolt.y * h);
    const hx = this.hx;
    if (hx) {
      hx.setTransform(this.hzDpr, 0, 0, this.hzDpr, 0, 0);
      hx.clearRect(0, 0, w, h);
    }
    const ac = game.ac;
    if (!game.hudVisible || !ac || game.state === 'menu') return;
    const P = game.night ? NIGHT : DAY;
    ({ GREEN, AMBER, RED, MAGENTA, CYAN, WHITE } = P);
    this.flash += dt;
    const blink = Math.floor(this.flash * 3) % 2 === 0;
    const cam = game.camera;
    const s = 0.8 * clamp(Math.min(w / 1250, h / 780), 0.55, 1.4); // HUD drawn 20% smaller
    this.s = s;
    const cx = w / 2, cy = h * 0.47;
    x.lineJoin = 'round';
    x.lineCap = 'round';
    this.ow = 2.2 * s; // outline width (extra px around strokes and text)
    this.outline = true;
    const font = (px, wgt = 600) =>
      `${wgt} ${Math.round(px * s)}px "SF Mono", "Consolas", "Menlo", monospace`;
    const spec = ac.spec;
    const ias = ac.ias / KT;
    const altFt = ac.y / FT - spec.cgHeight / FT;
    const vsFpm = ac.vs / FPM;
    const hdg = wrap360(ac.psi / DEG);
    const mission = game.mission;
    this.lastAc = ac;

    // -------- pitch ladder (conformal) --------
    const psi = ac.psi;
    const R = [Math.cos(psi), 0, Math.sin(psi)];
    const dir = (pit) => [Math.cos(pit) * Math.sin(psi), Math.sin(pit), -Math.cos(pit) * Math.cos(psi)];
    x.save();
    x.beginPath();
    const clipW = 300 * s, clipH = 260 * s;
    x.rect(cx - clipW, cy - clipH, clipW * 2, clipH * 2);
    x.clip();
    x.strokeStyle = GREEN;
    x.fillStyle = GREEN;
    x.lineWidth = 2 * s;
    x.font = font(12);
    for (let p = -30; p <= 40; p += 5) {
      const d = dir(p * DEG);
      const k = Math.cos(p * DEG);
      if (p === 0) {
        const a = this.proj(cam, d[0] - R[0] * 3, d[1], d[2] - R[2] * 3);
        const b = this.proj(cam, d[0] + R[0] * 3, d[1], d[2] + R[2] * 3);
        const a2 = this.proj(cam, d[0] - R[0] * 0.05, d[1], d[2] - R[2] * 0.05);
        const b2 = this.proj(cam, d[0] + R[0] * 0.05, d[1], d[2] + R[2] * 0.05);
        if (a && b && a2 && b2) {
          // the horizon line half as long: ±clipW / 2 along the line from the point nearest the
          // screen centre (it ran the full clip width), the gap at the heading kept where it falls inside
          {
            const ux0 = b[0] - a[0],
              uy0 = b[1] - a[1],
              ul = Math.hypot(ux0, uy0) || 1,
              ux = ux0 / ul,
              uy = uy0 / ul;
            const t0 = (cx - a[0]) * ux + (cy - a[1]) * uy,
              o = [a[0] + ux * t0, a[1] + uy * t0],
              L = clipW / 2;
            const at = (t) => [o[0] + ux * t, o[1] + uy * t];
            const ta = clamp((a2[0] - o[0]) * ux + (a2[1] - o[1]) * uy, -L, L),
              tb = clamp((b2[0] - o[0]) * ux + (b2[1] - o[1]) * uy, -L, L);
            a.splice(0, 2, ...at(-L));
            b.splice(0, 2, ...at(L));
            a2.splice(0, 2, ...at(ta));
            b2.splice(0, 2, ...at(tb));
          }
          if (hx) {
            // smooth (anti-aliased) horizon on its own canvas, same clip and dark outline as the HUD
            hx.save();
            hx.beginPath();
            hx.rect(cx - clipW, cy - clipH, clipW * 2, clipH * 2);
            hx.clip();
            hx.lineCap = 'round';
            hx.beginPath();
            hx.moveTo(...a);
            hx.lineTo(...a2);
            hx.moveTo(...b2);
            hx.lineTo(...b);
            hx.strokeStyle = OUTLINE;
            hx.lineWidth = 2.5 * s + this.ow;
            hx.stroke();
            hx.strokeStyle = GREEN;
            hx.lineWidth = 2.5 * s;
            hx.stroke();
            hx.restore();
          } else {
            x.lineWidth = 2.5 * s;
            x.beginPath();
            x.moveTo(...a);
            x.lineTo(...a2);
            x.moveTo(...b2);
            x.lineTo(...b);
            x.stroke();
            x.lineWidth = 2 * s;
          }
        }
        continue;
      }
      const inner = 0.035 * k, outer = 0.1 * k;
      const pA = this.proj(cam, d[0] - R[0] * outer, d[1], d[2] - R[2] * outer);
      const pB = this.proj(cam, d[0] - R[0] * inner, d[1], d[2] - R[2] * inner);
      const pC = this.proj(cam, d[0] + R[0] * inner, d[1], d[2] + R[2] * inner);
      const pD = this.proj(cam, d[0] + R[0] * outer, d[1], d[2] + R[2] * outer);
      if (!pA || !pB || !pC || !pD) continue;
      x.setLineDash(p < 0 ? [6 * s, 5 * s] : []);
      x.beginPath();
      x.moveTo(...pA);
      x.lineTo(...pB);
      x.moveTo(...pC);
      x.lineTo(...pD);
      x.stroke();
      // end ticks toward the horizon
      const tick = (q, toward) => {
        const ang = Math.atan2(pD[1] - pA[1], pD[0] - pA[0]);
        const nx = -Math.sin(ang), ny = Math.cos(ang);
        const sg = p > 0 ? 1 : -1;
        x.beginPath();
        x.moveTo(...q);
        x.lineTo(q[0] + nx * 8 * s * sg, q[1] + ny * 8 * s * sg);
        x.stroke();
      };
      tick(pA);
      tick(pD);
      x.setLineDash([]);
      x.textAlign = 'right';
      x.textBaseline = 'middle';
      x.fillText(String(Math.abs(p)), pA[0] - 6 * s, pA[1]);
      x.textAlign = 'left';
      x.fillText(String(Math.abs(p)), pD[0] + 6 * s, pD[1]);
    }
    x.restore();

    // -------- boresight (nose) --------
    const nose = this.proj(
      cam,
      ...[Math.cos(ac.theta) * Math.sin(psi), Math.sin(ac.theta), -Math.cos(ac.theta) * Math.cos(psi)]
    );
    if (nose) {
      x.strokeStyle = GREEN;
      x.lineWidth = 2 * s;
      x.beginPath();
      x.moveTo(nose[0] - 22 * s, nose[1]);
      x.lineTo(nose[0] - 9 * s, nose[1]);
      x.lineTo(nose[0] - 4.5 * s, nose[1] + 6 * s);
      x.lineTo(nose[0], nose[1]);
      x.lineTo(nose[0] + 4.5 * s, nose[1] + 6 * s);
      x.lineTo(nose[0] + 9 * s, nose[1]);
      x.lineTo(nose[0] + 22 * s, nose[1]);
      x.stroke();
    }
    // -------- flight path vector / aircraft symbol (stall state) --------
    const fpv = this.proj(
      cam,
      Math.cos(ac.gamma) * Math.sin(psi),
      Math.sin(ac.gamma),
      -Math.cos(ac.gamma) * Math.cos(psi)
    );
    const margin = (ac.stallAoa() - ac.alpha) / DEG;
    let fcol = GREEN;
    if (!ac.onGround) {
      if (ac.stalled) fcol = blink ? RED : '#ffffff';
      else if (margin < 2) fcol = RED;
      else if (margin < 4) fcol = AMBER;
    }
    if (fpv) {
      const [fx, fy] = fpv;
      x.strokeStyle = fcol;
      x.lineWidth = 2.5 * s;
      x.beginPath();
      x.arc(fx, fy, 9 * s, 0, Math.PI * 2);
      x.stroke();
      x.beginPath();
      x.moveTo(fx - 9 * s, fy);
      x.lineTo(fx - 26 * s, fy);
      x.moveTo(fx + 9 * s, fy);
      x.lineTo(fx + 26 * s, fy);
      x.moveTo(fx, fy - 9 * s);
      x.lineTo(fx, fy - 18 * s);
      x.stroke();
      // AoA margin bracket
      if (!ac.onGround) {
        const br = clamp(margin / 10, 0, 1);
        x.strokeStyle = fcol;
        x.lineWidth = 2 * s;
        x.beginPath();
        x.moveTo(fx - 34 * s, fy - br * 26 * s - 4 * s);
        x.lineTo(fx - 38 * s, fy - br * 26 * s - 4 * s);
        x.lineTo(fx - 38 * s, fy + 4 * s);
        x.lineTo(fx - 34 * s, fy + 4 * s);
        x.stroke();
      }
      if (ac.stalled) {
        x.fillStyle = RED;
        x.font = font(26, 800);
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        if (blink) x.fillText('STALL', fx, fy + 48 * s);
      }
    }

    // -------- next target marker --------
    // A waypoint shows only its box (drawn in 3D), its code and the distance to it.
    // Taxi / line-up / runway targets have no box, so they keep a bracket reticle.
    const tgt = mission && mission.nextTarget(ac);
    if (tgt) {
      const isBox = tgt.kind === 'box';
      const col = isBox
        ? ((tgt.box.kind === 'approach' || tgt.box.blue) ? CYAN : MAGENTA)
        : tgt.kind === 'taxi' ? '#4dff7a' : CYAN;
      // approach boxes are named by their range ("1.5 NM"), so tag them to keep the code apart from the distance
      const code = isBox && (tgt.box.kind === 'approach' || tgt.box.blue) ? `${tgt.label} BOX` : tgt.label;
      const lines = [code, fmtDist(tgt.dist)];
      const p = this.projPoint(cam, tgt.x, tgt.y, tgt.z);
      const onScreen = !p.behind && p.x > 50 && p.x < w - 50 && p.y > 70 && p.y < h - 70;
      if (onScreen && isBox) {
        // a box in view is shown on its own, no code or distance tag (the distance is under the
        // minimap; the route box card names it)
      } else if (onScreen) {
        const r = 22 * s, k = 8 * s;
        x.strokeStyle = col;
        x.lineWidth = 3 * s;
        for (const [sx2, sy2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          x.beginPath();
          x.moveTo(p.x + sx2 * r, p.y + sy2 * (r - k));
          x.lineTo(p.x + sx2 * r, p.y + sy2 * r);
          x.lineTo(p.x + sx2 * (r - k), p.y + sy2 * r);
          x.stroke();
        }
        this.labelBox(p.x, p.y + r + 8 * s, lines, col, 'top');
      } else {
        let ex = p.x - cx, ey = p.y - cy;
        if (p.behind) {
          ex = -ex;
          ey = -ey;
          if (Math.hypot(ex, ey) < 1) ey = 1;
        }
        const ang = Math.atan2(ey, ex);
        const rx = w * 0.42, ry = h * (ey < 0 ? 0.29 : 0.31); // keep clear of the advice/target cards and the minimap
        let t2 = 1 / Math.max(Math.abs(Math.cos(ang)) / rx, Math.abs(Math.sin(ang)) / ry);
        // the square minimap sits top right: pull the arrow in so it stays left of it
        const mr = game.mapRect;
        if (mr && Math.cos(ang) > 0) {
          const ax0 = cx + Math.cos(ang) * t2, ay0 = cy + Math.sin(ang) * t2;
          if (ax0 > mr.x - 50 * s && ay0 < mr.y + mr.h + 30 * s)
            t2 = Math.min(t2, (mr.x - 50 * s - cx) / Math.cos(ang));
        }
        const ax = cx + Math.cos(ang) * t2, ay = cy + Math.sin(ang) * t2;
        x.save();
        x.translate(ax, ay);
        x.rotate(ang);
        x.fillStyle = col;
        x.beginPath();
        x.moveTo(30 * s, 0);
        x.lineTo(-12 * s, -20 * s);
        x.lineTo(-4 * s, 0);
        x.lineTo(-12 * s, 20 * s);
        x.closePath();
        x.fill();
        x.restore();
        const lx = ax - Math.cos(ang) * 60 * s, ly = ay - Math.sin(ang) * 44 * s;
        this.labelBox(lx, ly, lines, col, 'middle');
      }
    }

    // -------- speed tape --------
    // the three big readouts (speed, altitude, heading digits) get a dark outline 1 px
    // thicker on each side than the rest of the HUD (lineWidth is scaled by LINE_K, hence 2 / LINE_K); see readoutText
    this.owBig = this.ow + 2 / LINE_K;
    const tapeH = 340 * s, tapeW = 100 * s;
    const sx = cx - 390 * s, ty = cy - tapeH / 2;
    const vs1g = ac.stallIas() / KT;
    const bands = [];
    if (!ac.onGround || ias > 60) {
      bands.push({ from: 0, to: vs1g, color: RED });
      bands.push({ from: vs1g, to: vs1g * 1.13, color: AMBER });
    }
    let vmax = spec.vmo;
    if (ac.flapPos > 0.05) vmax = Math.min(vmax, ac.flapLimit());
    if (ac.gearPos > 0.05) vmax = Math.min(vmax, spec.vle);
    bands.push({ from: vmax, to: 999, color: RED });
    const bugs = [];
    if (tgt && tgt.kind === 'box')
      bugs.push({
        v: (tgt.spd[0] + tgt.spd[1]) / 2,
        lo: tgt.spd[0],
        hi: tgt.spd[1],
        color: (tgt.box.kind === 'approach' || tgt.box.blue) ? CYAN : MAGENTA
      });
    if (mission && (mission.phase === 'TAKEOFF') && ac.onGround) {
      // V1 / VR / V2 bugs from the type's takeoff speeds
      bugs.push({ v: spec.v1 || spec.vr - 5, label: '1', color: CYAN });
      bugs.push({ v: spec.vr, label: 'R', color: CYAN });
      bugs.push({ v: spec.v2, label: '2', color: CYAN });
    }
    if (mission && mission.phase === 'APPROACH') bugs.push({ v: spec.vref, label: 'REF', color: CYAN });
    this.tape(sx, ty, tapeW, tapeH, ias, 3.4 * s, 10, 20, // 3.4 px/kt, scaled in
      'left', bands, bugs, (v) => String(Math.round(v)), Math.max(0, Math.round(ias)), 'IAS');
    // speed trend
    if (game.trendIas != null) {
      const tr = clamp(game.trendIas * 10, -60, 60) * 2.6 * s;
      x.strokeStyle = GREEN;
      x.lineWidth = 2.5 * s;
      x.beginPath();
      x.moveTo(sx + tapeW + 4 * s, cy);
      x.lineTo(sx + tapeW + 4 * s, cy - tr);
      x.stroke();
    }
    x.fillStyle = GREEN;
    x.font = font(13);
    x.textAlign = 'center';
    x.textBaseline = 'top';
    x.font = font(15, 800);
    x.fillStyle = GREEN;
    x.fillText('IAS KT', sx + tapeW / 2, ty + tapeH + 6 * s);
    x.font = font(13, 700);
    x.fillStyle = GREEN;
    x.fillText(`GS ${Math.round(ac.V * Math.cos(ac.gamma) / KT)}`, sx + tapeW / 2, ty + tapeH + 26 * s);

    // -------- altitude tape --------
    const axp = cx + 390 * s - tapeW;
    const altBugs = [];
    if (tgt && tgt.kind === 'box')
      altBugs.push({
        v: tgt.altFt,
        lo: tgt.altFt - tgt.box.h / FT / 2,
        hi: tgt.altFt + tgt.box.h / FT / 2,
        color: (tgt.box.kind === 'approach' || tgt.box.blue) ? CYAN : MAGENTA
      });
    const altBands = [];
    if (ac.ground) altBands.push({ from: -9999, to: ac.ground.h / FT, color: '#b8742c' });
    this.tape(
      axp,
      ty,
      tapeW,
      tapeH,
      altFt,
      0.26 * s,
      100,
      500,
      'right',
      altBands,
      altBugs,
      (v) => String(Math.round(v)),
      Math.round(altFt / 10) * 10,
      'ALT'
    );
    x.fillStyle = GREEN;
    x.font = font(13);
    x.textAlign = 'center';
    x.textBaseline = 'top';
    x.font = font(15, 800);
    x.fillStyle = GREEN;
    x.fillText('ALT FT', axp + tapeW / 2, ty + tapeH + 6 * s);
    // vertical speed
    const vsx = axp + tapeW + 10 * s;
    x.strokeStyle = GREEN;
    x.lineWidth = 1.5 * s;
    x.beginPath();
    x.moveTo(vsx, cy - 110 * s);
    x.lineTo(vsx, cy + 110 * s);
    x.stroke();
    for (const v of [-2000, -1000, -500, 0, 500, 1000, 2000]) {
      const yy = cy - vsScale(v) * 110 * s;
      x.beginPath();
      x.moveTo(vsx, yy);
      x.lineTo(vsx + (v === 0 ? 10 : 5) * s, yy);
      x.stroke();
    }
    const vy = cy - vsScale(vsFpm) * 110 * s;
    x.fillStyle = Math.abs(vsFpm) > 2000 && ac.agl < 2500 * FT ? AMBER : GREEN;
    x.beginPath();
    x.moveTo(vsx + 2 * s, vy);
    x.lineTo(vsx + 12 * s, vy - 6 * s);
    x.lineTo(vsx + 12 * s, vy + 6 * s);
    x.closePath();
    x.fill();
    x.font = font(13);
    x.textAlign = 'left';
    x.textBaseline = 'middle';
    x.fillText(`${vsFpm >= 0 ? '+' : ''}${Math.round(vsFpm / 10) * 10}`, vsx + 15 * s, vy);
    x.fillStyle = GREEN;
    x.textBaseline = 'top';
    x.textAlign = 'center';
    x.fillText('V/S', vsx + 14 * s, cy + 116 * s);
    // radio altitude
    const raFt = ac.agl / FT;
    if (raFt < 2500 && !ac.onGround) {
      x.font = font(18, 700);
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillStyle = raFt < 200 ? AMBER : GREEN;
      x.fillText(`RA ${Math.round(raFt)}`, axp + tapeW / 2, ty - 22 * s);
    }

    // -------- heading tape --------
    // moved down from the top of the screen to sit just above the bank arc, its centre over
    // the bank pointer (the arc's 0° tick reaches cy − 257 px·s); the heading readout sits on top of the tape
    this.headingTape(cx, cy - 245 * s - 52 * s, 420 * s, 34 * s, hdg, tgt);

    // -------- bank pointer --------
    this.bankScale(cx, cy, 245 * s, ac.phi);

    // -------- slip indicator (rudder) --------
    {
      const bx = cx + clamp(-(ac.beta || 0) / DEG / 6, -1, 1) * 22 * s;
      const by = cy - 245 * s + 18 * s;
      x.fillStyle = Math.abs(ac.beta || 0) > 2 * DEG ? AMBER : GREEN;
      x.fillRect(bx - 10 * s, by, 20 * s, 5 * s);
    }

    // -------- turn radius (v1.12 second round): above 5° of bank, from true airspeed and bank --------
    {
      const R = ac.turnRadius;
      if (R) {
        const nm = Math.abs(R) / 1852;
        x.font = font(12);
        x.fillStyle = GREEN;
        x.textAlign = 'center';
        x.textBaseline = 'top';
        x.fillText(
          `${R > 0 ? '' : '◀ '}TURN R ${nm < 10 ? nm.toFixed(1) : Math.round(nm)} NM${R > 0 ? ' ▶' : ''}`,
          cx,
          cy - 245 * s + 30 * s
        );
      }
    }

    // -------- ILS & PAPI --------
    if (mission && mission.ils && mission.phase === 'APPROACH') this.ils(cx, cy, mission.ils);

    // -------- G / AoA readouts --------
    x.font = font(12);
    x.fillStyle = GREEN;
    x.textAlign = 'left';
    x.textBaseline = 'top';
    x.fillText(`G ${ac.nz.toFixed(2)}`, sx, ty - 40 * s);
    x.fillText(`AOA ${(ac.alpha / DEG).toFixed(1)}`, sx, ty - 24 * s);

    // -------- docking guidance --------
    if (mission && mission.docking && mission.docking.active && mission.phase === 'PARKING')
      this.docking(cx, 100 * s, mission.docking);

    // -------- warnings --------
    const warns = game.warnings || [];
    if (warns.length) {
      x.font = font(22, 800);
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      warns.slice(0, 2).forEach((wn, i) => {
        if (wn.level === 'red' && !blink) return;
        x.fillStyle = wn.level === 'red' ? RED : AMBER;
        x.fillText(wn.text, cx, cy + 150 * s + i * 28 * s);
      });
    }
  }

  // no dark plate behind the tape any more (fully transparent). Every line, tick, band,
  // value box, pointer and label keeps the HUD's own colour and gets the thin dark outline drawn under it (one extra
  // stroke per path: the ticks go out as one path), so it reads on bright sky and cloud, dark ground and at night.
  tape(x0, y0, w, hgt, value, pxPerUnit, minor, major, side, bands, bugs, labelFn, readout, title) {
    const x = this.x, s = this.s;
    const cy = y0 + hgt / 2;
    const bw = w * 1.02, bh = 44 * s;
    x.save();
    const edge = side === 'left' ? x0 + w : x0;
    const dirx = side === 'left' ? -1 : 1;
    // clip vertically to the tape; a little room sideways so the outline round the spine is not cut in half
    x.beginPath();
    x.rect(x0 - 6 * s, y0, w + 12 * s, hgt);
    x.clip();
    for (const b of bands) {
      const ya = cy - (b.to - value) * pxPerUnit, yb = cy - (b.from - value) * pxPerUnit;
      const t = Math.max(ya, y0 - 4 * s), u = Math.min(yb, y0 + hgt + 4 * s);
      if (u <= t) continue;
      x.fillStyle = b.color;
      x.globalAlpha = 0.9;
      x.beginPath();
      x.rect(side === 'left' ? edge - 8 * s : edge, t, 8 * s, u - t);
      x.fill();
      x.globalAlpha = 1;
    }
    x.strokeStyle = GREEN;
    x.fillStyle = GREEN;
    x.lineWidth = 2 * s;
    x.font = `700 ${Math.round(16 * s)}px "SF Mono", Consolas, Menlo, monospace`;
    x.textBaseline = 'middle';
    x.textAlign = side === 'left' ? 'right' : 'left';
    const range = hgt / 2 / pxPerUnit;
    const start = Math.floor((value - range) / minor) * minor;
    // the spine and every tick in one path; ticks and labels behind the (now clear) readout box are left out
    x.beginPath();
    x.moveTo(edge, y0);
    x.lineTo(edge, cy - bh / 2);
    x.moveTo(edge, cy + bh / 2);
    x.lineTo(edge, y0 + hgt);
    const labels = [];
    for (let v = start; v <= value + range; v += minor) {
      const yy = cy - (v - value) * pxPerUnit;
      const isMajor = Math.abs(v % major) < 1e-6;
      const len = (isMajor ? 14 : 7) * s;
      if (Math.abs(yy - cy) > bh / 2 + 2 * s) {
        x.moveTo(edge, yy);
        x.lineTo(edge + dirx * len, yy);
      }
      if (isMajor && v >= 0 && Math.abs(yy - cy) > bh / 2 + 9 * s) labels.push([labelFn(v), yy]);
    }
    x.stroke();
    for (const [t, yy] of labels) x.fillText(t, edge + dirx * 20 * s, yy);
    for (const b of bugs) {
      x.strokeStyle = b.color;
      x.fillStyle = b.color;
      if (b.lo != null) {
        const ya = cy - (b.hi - value) * pxPerUnit, yb = cy - (b.lo - value) * pxPerUnit;
        const t = Math.max(ya, y0 - 4 * s), u = Math.min(yb, y0 + hgt + 4 * s);
        if (u > t) {
          x.globalAlpha = 0.35;
          x.beginPath();
          x.rect(side === 'left' ? edge - 18 * s : edge, t, 18 * s, u - t);
          x.fill();
          x.globalAlpha = 1;
        }
      }
      const yy = cy - (b.v - value) * pxPerUnit;
      const yyc = clamp(yy, y0 + 8 * s, y0 + hgt - 8 * s);
      x.lineWidth = 3 * s;
      x.beginPath();
      x.moveTo(edge, yyc - 9 * s);
      x.lineTo(edge + dirx * 11 * s, yyc - 9 * s);
      x.lineTo(edge + dirx * 11 * s, yyc + 9 * s);
      x.lineTo(edge, yyc + 9 * s);
      x.stroke();
      if (b.label) {
        x.font = `800 ${Math.round(12 * s)}px monospace`;
        x.fillText(b.label, edge + dirx * 34 * s, yyc);
      }
    }
    x.restore();
    // big readout box with pointer: clear inside, white frame and digits, both outlined
    x.save();
    const bx = side === 'left' ? x0 + w - bw : x0;
    x.strokeStyle = GREEN;
    x.lineWidth = 2.5 * s;
    x.beginPath();
    if (side === 'left') {
      x.moveTo(bx, cy - bh / 2);
      x.lineTo(bx + bw, cy - bh / 2);
      x.lineTo(bx + bw + 12 * s, cy);
      x.lineTo(bx + bw, cy + bh / 2);
      x.lineTo(bx, cy + bh / 2);
    }
    else {
      x.moveTo(bx + bw, cy - bh / 2);
      x.lineTo(bx, cy - bh / 2);
      x.lineTo(bx - 12 * s, cy);
      x.lineTo(bx, cy + bh / 2);
      x.lineTo(bx + bw, cy + bh / 2);
    }
    x.closePath();
    x.stroke();
    x.fillStyle = GREEN;
    x.font = `800 ${Math.round(28 * s)}px "SF Mono", Consolas, Menlo, monospace`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    this.readoutText(String(readout), bx + bw / 2, cy + 1);
    x.restore();
  }

  // a big readout's digits, with the thicker outline (owBig) instead of the HUD's normal one
  readoutText(t, X, Y) {
    const ow = this.ow;
    this.ow = this.owBig || ow;
    this.x.fillText(t, X, Y);
    this.ow = ow;
  }

  labelBox(px, py, lines, col, valign) {
    const x = this.x, s = this.s;
    x.save();
    this.outline = false;
    x.font = `800 ${Math.round(16 * s)}px "SF Mono", Consolas, Menlo, monospace`;
    const lh = 19 * s;
    const wmax = Math.max(...lines.map((l, i) => {
      x.font = `${i ? 700 : 800} ${Math.round((i ? 14 : 17) * s)}px "SF Mono", Consolas, Menlo, monospace`;
      return x.measureText(l).width;
    })) + 16 * s;
    const hh = lines.length * lh + 8 * s;
    let top = valign === 'top' ? py : valign === 'bottom' ? py - hh : py - hh / 2;
    top = clamp(top, 60 * s, this.h - hh - 10);
    const left = clamp(px - wmax / 2, 10, this.w - wmax - 10);
    x.fillStyle = 'rgba(0,0,0,0.72)';
    x.fillRect(left, top, wmax, hh);
    x.fillStyle = col;
    x.fillRect(left, top, 4 * s, hh);
    x.textAlign = 'center';
    x.textBaseline = 'top';
    lines.forEach((l, i) => {
      x.font = `${i ? 700 : 800} ${Math.round((i ? 14 : 17) * s)}px "SF Mono", Consolas, Menlo, monospace`;
      x.fillStyle = i ? '#ffffff' : col;
      x.fillText(l, left + wmax / 2 + 2 * s, top + 5 * s + i * lh);
    });
    x.restore();
    this.outline = true;
  }

  // no dark strip and no dark readout fill (fully transparent): the scale, labels, the
  // magenta waypoint pointer and the readout keep their colour with the dark outline under them. The readout box now
  // sits on top of the tape (the tape itself sits just above the bank arc), with a baseline along the tape's foot.
  headingTape(cx, y, w, hgt, hdg, tgt) {
    const x = this.x, s = this.s;
    x.save();
    x.beginPath();
    x.rect(cx - w / 2 - 4 * s, y - 4 * s, w + 8 * s, hgt + 8 * s);
    x.clip();
    const ppd = w / 60;
    x.strokeStyle = GREEN;
    x.fillStyle = GREEN;
    x.lineWidth = 1.5 * s;
    x.font = `600 ${Math.round(12 * s)}px "SF Mono", Consolas, Menlo, monospace`;
    x.textAlign = 'center';
    x.textBaseline = 'top';
    x.beginPath();
    x.moveTo(cx - w / 2, y + hgt);
    x.lineTo(cx + w / 2, y + hgt);
    const labels = [];
    for (let d = Math.floor(hdg - 32); d <= hdg + 32; d++) {
      if (d % 5) continue;
      const xx = cx + (d - hdg) * ppd;
      if (Math.abs(xx - cx) > w / 2) continue;
      const major = d % 10 === 0;
      x.moveTo(xx, y + hgt);
      x.lineTo(xx, y + hgt - (major ? 10 : 5) * s);
      if (major) {
        const v = wrap360(d);
        labels.push([
          v === 0
            ? 'N'
            : v === 90 ? 'E' : v === 180 ? 'S' : v === 270 ? 'W' : String(v / 10).padStart(2, '0'),
          xx
        ]);
      }
    }
    x.stroke();
    for (const [lab, xx] of labels) x.fillText(lab, xx, y + 3 * s);
    if (tgt) {
      const ac = this.lastAc;
      const brg = wrap360(Math.atan2(tgt.x - ac.x, -(tgt.z - ac.z)) / DEG);
      const dd = ((brg - hdg + 540) % 360) - 180;
      const xx = cx + clamp(dd, -29, 29) * ppd;
      x.fillStyle = MAGENTA;
      x.beginPath();
      x.moveTo(xx, y + hgt);
      x.lineTo(xx - 6 * s, y + hgt - 9 * s);
      x.lineTo(xx + 6 * s, y + hgt - 9 * s);
      x.closePath();
      x.fill();
    }
    x.restore();
    const by = y - 26 * s;
    x.strokeStyle = GREEN;
    x.lineWidth = 2 * s;
    x.beginPath();
    x.rect(cx - 26 * s, by, 52 * s, 24 * s);
    x.stroke();
    x.fillStyle = GREEN;
    x.font = `700 ${Math.round(16 * s)}px "SF Mono", Consolas, Menlo, monospace`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    this.readoutText(String(Math.round(hdg) % 360).padStart(3, '0'), cx, by + 12 * s);
    this.hdgTop = by;
  }

  bankScale(cx, cy, r, phi) {
    const x = this.x, s = this.s;
    x.strokeStyle = GREEN;
    x.lineWidth = 1.5 * s;
    for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
      const ang = (a - 90) * DEG;
      const len = (a === 0 ? 12 : Math.abs(a) % 30 === 0 ? 10 : 6) * s;
      x.beginPath();
      x.moveTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      x.lineTo(cx + Math.cos(ang) * (r + len), cy + Math.sin(ang) * (r + len));
      x.stroke();
    }
    const ang = (-phi / DEG - 90) * DEG;
    x.fillStyle = Math.abs(phi) > 35 * DEG ? AMBER : GREEN;
    const px = cx + Math.cos(ang) * (r - 2 * s), py = cy + Math.sin(ang) * (r - 2 * s);
    x.save();
    x.translate(px, py);
    x.rotate(ang + Math.PI / 2);
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(-7 * s, 11 * s);
    x.lineTo(7 * s, 11 * s);
    x.closePath();
    x.fill();
    x.restore();
  }

  ils(cx, cy, info) {
    const x = this.x, s = this.s;
    // glide slope scale (right of centre)
    const gx = cx + 250 * s;
    x.strokeStyle = '#ffffff';
    x.lineWidth = 1.5 * s;
    for (let i = -2; i <= 2; i++) {
      const yy = cy + i * 28 * s;
      if (i === 0) {
        x.beginPath();
        x.moveTo(gx - 9 * s, yy);
        x.lineTo(gx + 9 * s, yy);
        x.stroke();
      }
      else {
        x.beginPath();
        x.arc(gx, yy, 4 * s, 0, Math.PI * 2);
        x.stroke();
      }
    }
    const gd = clamp(-info.gsDots, -2.3, 2.3);
    this.diamond(gx, cy - gd * 28 * s, 8 * s, MAGENTA, Math.abs(info.gsDots) > 2.3);
    x.fillStyle = '#ffffff';
    x.font = `600 ${Math.round(11 * s)}px monospace`;
    x.textAlign = 'center';
    x.textBaseline = 'bottom';
    x.fillText(info.nav === 'LOC' ? 'VPATH' : 'GS', gx, cy - 66 * s); // no glide slope on a LOC / RNP runway
    // localizer scale (top, above the heading readout since v1.14 twenty-fourth round moved the tape down)
    const ly = (this.hdgTop ?? 160 * s) - 54 * s;
    for (let i = -2; i <= 2; i++) {
      const xx = cx + i * 36 * s;
      if (i === 0) {
        x.beginPath();
        x.moveTo(xx, ly - 9 * s);
        x.lineTo(xx, ly + 9 * s);
        x.stroke();
      }
      else {
        x.beginPath();
        x.arc(xx, ly, 4 * s, 0, Math.PI * 2);
        x.stroke();
      }
    }
    const ld = clamp(-info.locDots, -2.3, 2.3);
    this.diamond(cx + ld * 36 * s, ly, 8 * s, MAGENTA, Math.abs(info.locDots) > 2.3);
    x.fillStyle = '#ffffff';
    x.textAlign = 'right';
    x.textBaseline = 'middle';
    x.fillText('LOC', cx - 90 * s, ly);
    // PAPI (as seen from the cockpit: outer unit on the left)
    const order = [3, 2, 1, 0];
    const pw = 16 * s;
    const px0 = cx - pw * 1.5;
    const py = ly + 28 * s;
    x.fillStyle = 'rgba(0,0,0,0.6)';
    x.fillRect(px0 - pw * 0.8, py - pw * 0.7, pw * 4.6, pw * 1.4);
    order.forEach((u, i) => {
      x.fillStyle = info.papi[u] ? '#ffffff' : '#ff3030';
      x.beginPath();
      x.arc(px0 + i * pw * 1.0, py, 5.5 * s, 0, Math.PI * 2);
      x.fill();
    });
    x.fillStyle = '#ffffff';
    x.textAlign = 'left';
    x.fillText('PAPI', px0 + pw * 3.4, py);
    x.textAlign = 'right';
    x.fillText(`${(info.dGS / NM).toFixed(1)} NM`, px0 - pw, py);
  }

  diamond(x0, y0, r, col, hollow) {
    const x = this.x;
    x.beginPath();
    x.moveTo(x0, y0 - r);
    x.lineTo(x0 + r, y0);
    x.lineTo(x0, y0 + r);
    x.lineTo(x0 - r, y0);
    x.closePath();
    if (hollow) {
      x.strokeStyle = col;
      x.stroke();
    } else {
      x.fillStyle = col;
      x.fill();
    }
  }

  docking(cx, y, d) {
    const x = this.x, s = this.s;
    const w = 220 * s, h = 120 * s;
    x.fillStyle = 'rgba(10,10,10,0.82)';
    x.fillRect(cx - w / 2, y, w, h);
    x.strokeStyle = '#444';
    x.lineWidth = 2 * s;
    x.strokeRect(cx - w / 2, y, w, h);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const rem = d.remain;
    let text, col = '#ffd23a';
    if (rem < -1) {
      text = 'TOO FAR';
      col = RED;
    }
    else if (rem <= 0.6) {
      text = 'STOP';
      col = RED;
    }
    else text = `${rem < 20 ? rem.toFixed(1) : Math.round(rem)} m`;
    x.fillStyle = col;
    x.font = `800 ${Math.round(34 * s)}px "SF Mono", Consolas, monospace`;
    x.fillText(text, cx, y + 40 * s);
    // closing bar
    const frac = clamp(rem / 20, 0, 1);
    x.fillStyle = '#ffd23a';
    x.fillRect(cx - 6 * s, y + 64 * s, 12 * s, 40 * s * frac);
    // lateral arrows
    const lat = d.lat;
    x.font = `800 ${Math.round(22 * s)}px sans-serif`;
    if (Math.abs(lat) > 0.8) {
      x.fillStyle = '#ffd23a';
      // positive lat = aircraft right of the lead-in line -> steer left
      x.fillText(lat > 0 ? '◀' : '▶', cx + (lat > 0 ? -60 : 60) * s, y + 84 * s);
      x.font = `600 ${Math.round(12 * s)}px monospace`;
      x.fillText(`${Math.abs(lat).toFixed(1)} m`, cx + (lat > 0 ? -60 : 60) * s, y + 106 * s);
    } else {
      x.fillStyle = '#5dff8f';
      x.font = `700 ${Math.round(12 * s)}px monospace`;
      x.fillText('ON LINE', cx + 60 * s, y + 84 * s);
    }
  }
}

function vsScale(v) {
  const a = Math.abs(v);
  const k = a <= 1000 ? (a / 1000) * 0.6 : 0.6 + Math.min(1, (a - 1000) / 1000) * 0.4;
  return Math.sign(v) * k;
}

export function fmtDist(m) {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / NM).toFixed(1)} NM`;
}
