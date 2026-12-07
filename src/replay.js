import { tasks } from './lifecycle.js';
// Results-screen replay of the approach: expected 3° glide path vs the path actually flown.
// Side view (height above threshold) and top view (lateral offset), animated, with hover readout.
// Colours: dark-surface categorical slots 1 (blue, expected) and 2 (orange, actual) — validated pair.
const C = { surface: '#0e1823', grid: 'rgba(255,255,255,0.07)', axis: 'rgba(255,255,255,0.28)', text: '#efefef', text2: '#9c9c9c', expected: '#338ced', actual: '#e76624', box: 'rgba(239,239,239,0.35)', runway: '#efefef' };
const TAN3 = Math.tan((3 * Math.PI) / 180);

export class Replay {
  constructor(canvas) {
    this.c = canvas;
    this.x = canvas.getContext('2d');
    this.data = null;
    this.t = 0;
    this.hover = null;
    this.raf = null;
    canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); this.hover = { x: e.clientX - r.left, y: e.clientY - r.top }; this.draw(); });
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.draw(); });
  }

  set(data) { this.data = data; this.play(); }

  play() {
    tasks.cancelRaf(this.raf);
    const t0 = performance.now(), dur = 5000;
    const tick = (now) => {
      this.t = Math.min(1, (now - t0) / dur);
      this.draw();
      if (this.t < 1) this.raf = tasks.raf(tick);
    };
    this.raf = tasks.raf(tick);
  }

  draw() {
    const d = this.data, cv = this.c, x = this.x;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = C.surface; x.fillRect(0, 0, W, H);
    if (!d || d.samples.length < 2) {
      x.fillStyle = C.text2; x.font = '13px system-ui, sans-serif'; x.textAlign = 'center';
      x.fillText('No approach recorded', W / 2, H / 2);
      return;
    }
    const s = d.samples;
    const dMax = Math.max(2, Math.ceil(Math.max(...s.map((p) => p.d)) + 0.3));
    const dMin = Math.min(-0.5, Math.floor(Math.min(...s.map((p) => p.d)) * 2) / 2);
    const hMax = Math.max(500, Math.ceil(Math.max(...s.map((p) => p.h), TAN3 * (dMax * 1852 + d.aim) / 0.3048) / 500) * 500);
    const L = 52, R = 16, T1 = 30, H1 = H * 0.5, T2 = T1 + H1 + 30, H2 = H - T2 - 34;
    const X = (nm) => L + ((dMax - nm) / (dMax - dMin)) * (W - L - R);
    const Y1 = (ft) => T1 + H1 - (ft / hMax) * H1;
    // lateral scale from the final 8 NM (the intercept turn further out would flatten everything)
    const fin = s.filter((p) => p.d < 8);
    const latMax = Math.min(400, Math.max(160, Math.ceil(Math.max(0, ...fin.map((p) => Math.abs(p.lat))) / 50) * 50));
    const Y2 = (m) => T2 + H2 / 2 - (Math.max(-latMax, Math.min(latMax, m)) / latMax) * (H2 / 2);
    const n = Math.max(2, Math.round(this.t * s.length));

    // grid + axes (recessive)
    x.font = '11px system-ui, sans-serif'; x.lineWidth = 1;
    x.textAlign = 'right'; x.textBaseline = 'middle';
    for (let ft = 0; ft <= hMax; ft += hMax > 2000 ? 1000 : 500) {
      x.strokeStyle = C.grid; x.beginPath(); x.moveTo(L, Y1(ft)); x.lineTo(W - R, Y1(ft)); x.stroke();
      x.fillStyle = C.text2; x.fillText(ft.toLocaleString(), L - 6, Y1(ft));
    }
    x.textAlign = 'center'; x.textBaseline = 'top';
    for (let nm = Math.ceil(dMin); nm <= dMax; nm++) {
      x.strokeStyle = C.grid; x.beginPath(); x.moveTo(X(nm), T1); x.lineTo(X(nm), T1 + H1); x.moveTo(X(nm), T2); x.lineTo(X(nm), T2 + H2); x.stroke();
      x.fillStyle = C.text2; x.fillText(nm === 0 ? 'THR' : String(nm), X(nm), T2 + H2 + 6);
    }
    x.strokeStyle = C.axis;
    x.beginPath(); x.moveTo(L, T1 + H1); x.lineTo(W - R, T1 + H1); x.stroke();
    x.beginPath(); x.moveTo(L, Y2(0)); x.lineTo(W - R, Y2(0)); x.stroke();
    x.fillStyle = C.text2; x.textAlign = 'left'; x.textBaseline = 'bottom';
    x.fillText('Height above threshold (ft)', L, T1 - 6);
    x.fillText('Lateral offset from centreline (m)', L, T2 - 4);
    x.textAlign = 'left'; x.fillText('NM to threshold →', L, H - 2);
    x.textAlign = 'right'; x.textBaseline = 'middle';
    x.fillText(`+${latMax}`, L - 6, Y2(latMax)); x.fillText(`−${latMax}`, L - 6, Y2(-latMax)); x.fillText('0', L - 6, Y2(0));

    // runway and boxes
    x.strokeStyle = C.runway; x.lineWidth = 4;
    x.beginPath(); x.moveTo(X(0), Y1(0)); x.lineTo(X(Math.max(dMin, -d.rwyNm)), Y1(0)); x.stroke();
    x.strokeStyle = C.box; x.lineWidth = 1.5;
    for (const b of d.boxes) {
      if (b.d > dMax || b.d < dMin) continue;
      const w = 6;
      x.strokeRect(X(b.d) - w / 2, Y1(b.h + b.hh), w, Y1(b.h - b.hh) - Y1(b.h + b.hh));
      x.strokeRect(X(b.d) - w / 2, Y2(b.w), w, Y2(-b.w) - Y2(b.w));
    }
    // expected paths
    x.strokeStyle = C.expected; x.lineWidth = 2; x.setLineDash([6, 5]);
    x.beginPath();
    const aimNm = -d.aim / 1852;
    x.moveTo(X(dMax), Y1(TAN3 * (dMax * 1852 + d.aim) / 0.3048)); x.lineTo(X(aimNm), Y1(0));
    x.stroke();
    x.beginPath(); x.moveTo(X(dMax), Y2(0)); x.lineTo(X(dMin), Y2(0)); x.stroke();
    x.setLineDash([]);
    // actual (animated)
    x.strokeStyle = C.actual; x.lineWidth = 2; x.lineJoin = 'round';
    x.beginPath(); for (let i = 0; i < n; i++) { const p = s[i]; i ? x.lineTo(X(p.d), Y1(p.h)) : x.moveTo(X(p.d), Y1(p.h)); } x.stroke();
    x.beginPath(); for (let i = 0; i < n; i++) { const p = s[i]; i ? x.lineTo(X(p.d), Y2(p.lat)) : x.moveTo(X(p.d), Y2(p.lat)); } x.stroke();
    const cur = s[n - 1];
    const dot = (px, py, col) => { x.fillStyle = C.surface; x.beginPath(); x.arc(px, py, 6, 0, 7); x.fill(); x.fillStyle = col; x.beginPath(); x.arc(px, py, 4.5, 0, 7); x.fill(); };
    dot(X(cur.d), Y1(cur.h), C.actual);
    dot(X(cur.d), Y2(cur.lat), C.actual);
    // touchdown label when the animation reaches it
    if (d.td && this.t >= 1) {
      dot(X(d.td.d), Y1(0), C.actual);
      x.fillStyle = C.text; x.font = '600 11px system-ui, sans-serif'; x.textBaseline = 'bottom';
      const label = `Touchdown ${Math.round(d.td.vs)} fpm`;
      x.textAlign = X(d.td.d) + x.measureText(label).width / 2 > W - R ? 'right' : 'center';
      x.fillText(label, x.textAlign === 'right' ? W - R : X(d.td.d), Y1(0) - 10);
    }
    // legend (two series → legend + direct identity by line style)
    const lg = [[C.expected, 'Expected 3° path', true], [C.actual, 'Actual', false]];
    x.font = '12px system-ui, sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'left';
    let lx = W - R - 250;
    for (const [col, label, dash] of lg) {
      x.strokeStyle = col; x.lineWidth = 2; x.setLineDash(dash ? [6, 5] : []);
      x.beginPath(); x.moveTo(lx, 12); x.lineTo(lx + 22, 12); x.stroke(); x.setLineDash([]);
      x.fillStyle = C.text; x.fillText(label, lx + 28, 12);
      lx += 28 + x.measureText(label).width + 18;
    }
    // hover crosshair + tooltip
    if (this.hover && this.hover.x > L && this.hover.x < W - R) {
      const nm = dMax - ((this.hover.x - L) / (W - L - R)) * (dMax - dMin);
      let best = null;
      for (let i = 0; i < n; i++) if (!best || Math.abs(s[i].d - nm) < Math.abs(best.d - nm)) best = s[i];
      if (best) {
        const px = X(best.d);
        x.strokeStyle = C.axis; x.lineWidth = 1;
        x.beginPath(); x.moveTo(px, T1); x.lineTo(px, T2 + H2); x.stroke();
        const exp = Math.max(0, TAN3 * (best.d * 1852 + d.aim) / 0.3048);
        const lines = [`${best.d.toFixed(1)} NM`, `Expected ${Math.round(exp)} ft`, `Actual ${Math.round(best.h)} ft (${best.h - exp >= 0 ? '+' : ''}${Math.round(best.h - exp)})`, `Lateral ${best.lat >= 0 ? 'R' : 'L'} ${Math.abs(best.lat).toFixed(0)} m · ${Math.round(best.ias)} kt`];
        x.font = '12px system-ui, sans-serif';
        const bw = Math.max(...lines.map((l) => x.measureText(l).width)) + 16, bh = lines.length * 16 + 10;
        let bx = px + 12; if (bx + bw > W - 4) bx = px - 12 - bw;
        x.fillStyle = 'rgba(0,0,0,0.85)'; x.fillRect(bx, T1 + 4, bw, bh);
        x.textAlign = 'left'; x.textBaseline = 'top';
        lines.forEach((l, i) => { x.fillStyle = i ? C.text : C.text2; x.fillText(l, bx + 8, T1 + 9 + i * 16); });
      }
    }
  }
}

export function summarize(d) {
  if (!d || d.samples.length < 3) return '';
  const air = d.samples.filter((p) => p.d > 0.15 && p.h > 50);
  if (!air.length) return '';
  const devs = air.map((p) => p.h - TAN3 * (p.d * 1852 + d.aim) / 0.3048);
  const avg = devs.reduce((a, b) => a + b, 0) / devs.length;
  const max = devs.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
  const lat = air.filter((p) => p.d < 8).reduce((m, p) => Math.max(m, Math.abs(p.lat)), 0);
  return `Glide path: average ${avg >= 0 ? '+' : ''}${Math.round(avg)} ft, largest ${max >= 0 ? '+' : ''}${Math.round(max)} ft · centreline (last 8 NM): within ${Math.round(lat)} m`;
}
