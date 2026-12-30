// Route Map: a 2D chart of the real Jakarta / Sumatra / Singapore network from data/.
// Draws only when something changes (no idle animation loop) and the 3D scene is paused
// while it is open (see Game.frame).
import { ROUTEMAP } from './gen/routemap-data.js';
import { farOf } from './geo.js';
import { tasks } from './lifecycle.js';

const $ = (s) => document.querySelector(s);
const NMR = 3440.065; // earth radius in NM
const D2R = Math.PI / 180;
const ORANGE = '#e76624'; // selected route (validated dark-surface series colour)
const INK = '#e8f0f6';
const ACC = '#ffcf3a';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const fmtDur = (m) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const fmtAlt = (ft) => (ft >= 18000 ? `FL${Math.round(ft / 100)}` : `${fmtInt(ft)} ft`);
// the data's own level text ("FL380", "1534 FT"), tidied; falls back to feet
const fmtFL = (t, ft) => {
  const m = /^\s*(\d+)\s*FT\s*$/i.exec(t || '');
  if (m) return `${fmtInt(+m[1])} ft`;
  return t ? t.trim().toUpperCase() : fmtAlt(ft);
};
const PH_SHORT = ['SID', 'Climb', 'Cruise', 'STAR', 'Final'];
const short = (city) => city.split('/')[0].trim();
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export function havNm(a, b) {
  const la1 = a.lat * D2R, la2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R;
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dl / 2) ** 2;
  return 2 * NMR * Math.asin(Math.min(1, Math.sqrt(h)));
}
function decode(arr, q) {
  const out = new Float32Array(arr.length);
  let x = 0, y = 0;
  for (let i = 0; i < arr.length; i += 2) {
    x += arr[i];
    y += arr[i + 1];
    out[i] = x / q;
    out[i + 1] = y / q;
  }
  return out;
}
function bboxOf(f) {
  let w = 1e9, e = -1e9, s = 1e9, n = -1e9;
  for (let i = 0; i < f.length; i += 2) {
    w = Math.min(w, f[i]);
    e = Math.max(e, f[i]);
    s = Math.min(s, f[i + 1]);
    n = Math.max(n, f[i + 1]);
  }
  return { w, e, s, n };
}
function wpKind(code, desc) {
  if (/airport/i.test(desc) || /^W[A-Z]{3}$/.test(code) && /\((Departure|Arrival)\)/.test(desc)) return 'apt';
  if (/VOR|NDB|DME/i.test(desc)) return 'vor';
  return 'fix';
}

// Geography labels (lon, lat, rotation°, kind; 'isle' = like 'small', only when zoomed in a little)
const GEO_LABELS = [
  ['SUMATRA', 101.2, -0.9, -40, 'land'], ['JAVA', 107.6, -7.15, -8, 'land'], ['BORNEO', 110.35, 0.6, -80, 'land'],
  [
    'PENINSULAR MALAYSIA',
    102.35,
    3.75,
    -52,
    'land'
  ], ['BANGKA', 105.72, -1.72, -35, 'small'], ['BELITUNG', 108.05, -3.15, 0, 'small'],
  ['Strait of Malacca', 99.9, 3.95, -40, 'sea'], ['Java Sea', 108.6, -5.2, 0, 'sea'], ['Indian Ocean', 97.2, -4.6, 0, 'sea'],
  ['South China Sea', 107.0, 4.6, 0, 'sea'], ['Karimata Strait', 108.9, -1.5, -70, 'sea'], ['Sunda Strait', 105.25, -6.45, 35, 'sea'],
  // the northern Peninsula and the islands east to Papua
  ['THAILAND', 100.35, 7.75, 0, 'land'], ['KALIMANTAN', 114.0, -1.2, 0, 'land'], ['SULAWESI', 120.45, -2.9, 0, 'land'], ['PAPUA', 138.2, -4.4, 0, 'land'],
  ['PAPUA NEW GUINEA', 142.4, -5.6, -90, 'small'], ['SARAWAK', 113.6, 2.4, -30, 'small'], ['SABAH', 117.0, 5.4, 0, 'small'], ['HALMAHERA', 128.0, 0.95, 0, 'small'],
  ['SERAM', 129.4, -3.1, 0, 'isle'], ['BURU', 126.6, -3.4, 0, 'isle'], ['BALI', 115.15, -8.35, 0, 'isle'], ['LOMBOK', 116.35, -8.62, 0, 'isle'], ['SUMBAWA', 117.7, -8.68, 0, 'isle'],
  ['FLORES', 121.1, -8.68, 0, 'isle'], ['SUMBA', 119.95, -9.7, 25, 'isle'], ['TIMOR', 124.5, -9.35, -32, 'isle'], ['MINDANAO', 124.9, 7.5, 0, 'small'],
  ['Makassar Strait', 118.0, -1.6, -75, 'sea'], ['Celebes Sea', 121.8, 3.4, 0, 'sea'], ['Flores Sea', 120.8, -7.4, 0, 'sea'], ['Banda Sea', 127.2, -5.6, 0, 'sea'],
  ['Molucca Sea', 125.7, 0.3, -70, 'sea'], ['Arafura Sea', 134.8, -8.6, 0, 'sea'], ['Pacific Ocean', 136.0, 2.6, 0, 'sea'], ['Savu Sea', 121.9, -9.4, 0, 'sea'],
];

export class RouteMap {
  constructor(game) {
    this.game = game;
    const d = ROUTEMAP;
    this.d = d;
    this.isOpen = false;
    this.land = d.coast.land.map((a) => {
      const f = decode(a, d.coast.q);
      return { f, bb: bboxOf(f) };
    });
    this.borders = d.coast.borders.map((a) => decode(a, d.coast.q));
    this.aps = Object.values(d.airports)
      .filter((a) => !farOf(a.lat, a.lon)) // PKX, DXB, BKK, HKG, LRK: Scenario Mode only, far off this map
      .map((a) => ({ ...a, tot: a.dep + a.arr }))
      .sort((a, b) => b.tot - a.tot || a.iata.localeCompare(b.iata));
    this.apById = Object.fromEntries(this.aps.map((a) => [a.iata, a]));
    this.maxTot = Math.max(...this.aps.map((a) => a.tot));
    // routes flown on charted SID/STARs show the game's procedure route (runway, SID, enroute, STAR, finals)
    const flown = Object.fromEntries((game.routes || []).filter((g) => g.chartWp).map((g) => [g.id, g]));
    this.routes = d.routes.map((r0) => {
      const g = flown[r0.id];
      const r = g ? {
        ...r0, wp: g.chartWp, depRwy: g.depRwy, arrRwy: g.arrRwy, routeString: g.routeString, charted: {
          sid: g.sid,
          star: g.star,
          changed: g.runwayChanged
        },
        src: {
          type: 'Charted SID/STAR',
          reference: '',
          note: `${g.variants ? `enroute ${g.variants.map((v) => `${v.enroute} ${Math.round(v.weight * 100)}%`).join(', ')} (drawn per flight; shown: ${g.enroute}) · ` : ''}${[g.sid, g.star].filter(Boolean).map((p) => p.replace(/^DEPT\s+/, 'SID ').replace(/^(APCH|ARR)\s+/, 'STAR ').replace(/_/g, ' ')).join(' → ')} · ${g.routeString}`
        }
      } : r0;
      const pts = r.wp.map((w) => ({
        code: w[0],
        lat: w[1],
        lon: w[2],
        alt: w[3],
        kt: w[4],
        st: w[5],
        ph: w[6],
        desc: w[7],
        airway: w[8] || r.airway,
        fl: fmtFL(w[9], w[3]),
        kind: wpKind(w[0], w[7]),
        ver: w[10] !== 0
      }));
      let s = 0, climb = 0, desc = 0;
      pts.forEach((p, i) => {
        if (i) {
          const dd = havNm(pts[i - 1], p);
          s += dd;
          const rate = (p.alt - pts[i - 1].alt) / Math.max(dd, 0.5);
          climb = Math.max(climb, rate);
          desc = Math.max(desc, -rate);
        }
        p.s = s;
        const others = d.dupes[p.code];
        p.dupe = others ? others.filter((o) => Math.hypot(o[0] - p.lat, o[1] - p.lon) > 0.05) : null;
        if (p.dupe && !p.dupe.length) p.dupe = null;
      });
      const direct = havNm(pts[0], pts[pts.length - 1]);
      return { ...r, pts, pathNm: s, direct, climb, desc, top: Math.max(...pts.map((p) => p.alt)) };
    });
    this.byId = Object.fromEntries(this.routes.map((r) => [r.id, r]));
    this.maxDaily = Math.max(...this.routes.map((r) => r.daily));
    // undirected city pairs for the network layer
    const pairs = new Map();
    for (const r of this.routes) {
      const k = [r.from, r.to].sort().join('-');
      const p = pairs.get(k) || { k, a: this.apById[r.from], b: this.apById[r.to], daily: 0, routes: [] };
      p.daily = Math.max(p.daily, r.daily);
      p.routes.push(r);
      pairs.set(k, p);
    }
    this.pairs = [...pairs.values()].sort((a, b) => a.daily - b.daily); // popular drawn last (on top)
    this.sel = { ap: null, dir: 'dep', route: null };
    this.view = null;
    this.hover = null;
    this.hl = -1; // highlighted waypoint index of the selected route
    this.anim = null;
    this.viewAnim = null;
    this.raf = 0;
    this.buildUI();
  }

  // ------------------------------------------------------------------ UI
  buildUI() {
    this.el = $('#routemap');
    this.cv = $('#rm-map');
    this.ctx = this.cv.getContext('2d');
    this.pcv = $('#rm-prof');
    this.pctx = this.pcv.getContext('2d');
    const nAp = this.aps.length, nR = this.routes.length;
    const corridors = [...new Set(this.routes.map((r) => r.corridor))].join(' · ');
    $('#rm-sub').textContent = `${nR} routes · ${nAp} airports · ${corridors}`;
    $('#rm-foot').innerHTML = `Data: ${esc(this.d.source.routes)} (popularity = average daily flights) and corrected waypoints: real fixes and navaids from Flight Plan Database / OurAirports, runway-aligned departure and approach points extrapolated (dashed).<br>Coastline: Natural Earth (public domain); Krakatau, and the Medan – Singapore corridor in the 3D world: © OpenStreetMap contributors (ODbL). Not for real-world navigation.`;
    const apEl = $('#rm-aps');
    apEl.innerHTML = `<button class="rm-ap sel" data-ap=""><b>ALL</b><small>${nAp} airports</small></button>` +
      this.aps.map((a) =>
        `<button class="rm-ap" data-ap="${a.iata}" title="${esc(a.name)} (${a.icao}) · ${a.dep.toFixed(1)} departures/day"><b>${a.iata}</b><small>${esc(short(a.city))}</small></button>`).join('');
    apEl.addEventListener('click', (e) => {
      const b = e.target.closest('.rm-ap');
      if (b) this.selectAirport(b.dataset.ap || null);
    });
    $('#rm-dir').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) {
        this.sel.dir = b.dataset.dir;
        this.sel.route = null;
        this.renderSide();
        this.showDetail();
        this.fitSelection();
      }
    });
    $('#rm-list').addEventListener('click', (e) => {
      const b = e.target.closest('.rm-route');
      if (b) this.selectRoute(b.dataset.id);
    });
    $('#rm-close').addEventListener('click', () => this.close());
    $('#rm-zin').addEventListener('click', () => this.zoomAt(this.W / 2, this.H / 2, 1.5));
    $('#rm-zout').addEventListener('click', () => this.zoomAt(this.W / 2, this.H / 2, 1 / 1.5));
    $('#rm-fit').addEventListener('click', () => this.fitSelection());
    $('#rm-legend').innerHTML = `
      <svg width="26" height="10"><line x1="1" y1="5" x2="25" y2="5" stroke="rgba(150,190,220,.6)" stroke-width="3" stroke-linecap="round"/></svg><span>Route network · width = flights/day</span>
      <svg width="26" height="10"><line x1="1" y1="5" x2="25" y2="5" stroke="#05101a" stroke-width="6" stroke-linecap="round"/><line x1="1" y1="5" x2="25" y2="5" stroke="${ORANGE}" stroke-width="3" stroke-linecap="round"/></svg><span>Selected route through waypoints</span>
      <svg width="26" height="14"><circle cx="13" cy="7" r="5" fill="${INK}" stroke="#05101a" stroke-width="2"/></svg><span>Airport · size = daily flights</span>
      <svg width="26" height="14"><polygon points="${hexPts(13, 7, 5.5)}" fill="#0b1823" stroke="${ORANGE}" stroke-width="2"/></svg><span>VOR/DME</span>
      <svg width="26" height="14"><polygon points="13,1.5 18.5,12 7.5,12" fill="#0b1823" stroke="${ORANGE}" stroke-width="2"/></svg><span>RNAV fix</span>`;
    // map interaction
    const cv = this.cv;
    this.ptrs = new Map();
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      this.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY });
      this.dragged = false;
      if (this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = this.ptrs.get(e.pointerId);
      if (!p) {
        this.onHover(e.offsetX, e.offsetY);
        return;
      }
      const dx = e.offsetX - p.x, dy = e.offsetY - p.y;
      p.x = e.offsetX;
      p.y = e.offsetY;
      if (Math.hypot(p.x - p.x0, p.y - p.y0) > 4) this.dragged = true;
      if (this.ptrs.size === 2 && this.pinch) {
        const [a, b] = [...this.ptrs.values()];
        const dd = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, dd / Math.max(1, this.pinch.d));
        this.pinch.d = dd;
      } else if (this.dragged) {
        this.viewAnim = null;
        this.view.lon -= dx / this.view.k;
        this.view.lat += dy / this.view.k;
        cv.classList.add('drag');
        this.hideTip();
        this.draw();
      }
    });
    const up = (e) => {
      const p = this.ptrs.get(e.pointerId);
      this.ptrs.delete(e.pointerId);
      if (this.ptrs.size < 2) this.pinch = null;
      cv.classList.remove('drag');
      if (p && !this.dragged && this.ptrs.size === 0) this.onClick(e.offsetX, e.offsetY);
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', (e) => {
      this.ptrs.delete(e.pointerId);
      this.pinch = null;
      cv.classList.remove('drag');
    });
    cv.addEventListener('pointerleave', () => {
      if (!this.ptrs.size) {
        this.hover = null;
        this.hideTip();
        this.setHl(-1);
      }
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)));
    }, { passive: false });
    this.pcv.addEventListener('pointermove', (e) => this.onProfileHover(e.offsetX, e.offsetY));
    this.pcv.addEventListener('pointerleave', () => {
      this.profHover = null;
      this.setHl(-1);
      this.hideTip();
    });
    $('#rm-wrows').addEventListener('pointerover', (e) => {
      const tr = e.target.closest('tr');
      if (tr) this.setHl(+tr.dataset.i, false);
    });
    $('#rm-wrows').addEventListener('pointerleave', () => this.setHl(-1, false));
    $('#rm-wrows').addEventListener('click', (e) => {
      const tr = e.target.closest('tr');
      if (tr) {
        const p = this.sel.route.pts[+tr.dataset.i];
        this.flyTo(p.lon, p.lat, Math.max(this.view.k, 260));
      }
    });
    tasks.listen(window, 'keydown', (e) => {
      if (this.isOpen && e.code === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    }, true);
    this.ro = tasks.observe(new ResizeObserver(() => {
      if (this.isOpen) {
        this.resize();
        this.draw();
      }
    }));
    this.ro.observe($('#rm-mapwrap'));
    this.ro.observe(this.pcv.parentElement);
  }

  open() {
    this.isOpen = true;
    this.el.classList.remove('hidden');
    this.resize();
    if (!this.view) this.fitBounds(this.boundsAll(), 30, false);
    this.renderSide();
    this.draw();
  }

  close() {
    this.isOpen = false;
    this.anim = null;
    this.viewAnim = null;
    if (this.raf) tasks.cancelRaf(this.raf);
    this.raf = 0;
    this.el.classList.add('hidden');
    this.hideTip();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.cv.getBoundingClientRect();
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.dpr = dpr;
    this.cv.width = Math.round(this.W * dpr);
    this.cv.height = Math.round(this.H * dpr);
    const pr = this.pcv.getBoundingClientRect();
    this.PW = Math.max(1, pr.width);
    this.PH = Math.max(1, pr.height);
    this.pcv.width = Math.round(this.PW * dpr);
    this.pcv.height = Math.round(this.PH * dpr);
  }

  renderSide() {
    const { ap, dir } = this.sel;
    $('#rm-aps').querySelectorAll('.rm-ap').forEach((b) => b.classList.toggle('sel', (b.dataset.ap || null) === ap));
    const dEl = $('#rm-dir');
    dEl.classList.toggle('off', !ap);
    dEl.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.dir === dir));
    const list = this.listRoutes();
    const a = ap && this.apById[ap];
    $('#rm-list-title').textContent = a
      ? `${dir === 'dep' ? 'Departures from' : 'Arrivals to'} ${a.iata} · most popular first`
      : 'All routes · most popular first';
    $('#rm-list').innerHTML = list.map((r, i) => {
      const o = this.apById[r.from], t = this.apById[r.to];
      return `<button class="rm-route${this.sel.route === r ? ' sel' : ''}" data-id="${r.id}">
        <span class="rk">${i + 1}</span>
        <span class="od"><b>${r.from} → ${r.to}</b><small>${esc(short(o.city))} → ${esc(short(t.city))}</small></span>
        <span class="pop">${r.daily.toFixed(1)}<small>/day</small></span>
        <span class="bar"><i style="width:${(100 * r.daily / this.maxDaily).toFixed(1)}%"></i></span>
        <span class="meta">${fmtInt(r.weekly)}/week · ${fmtInt(r.nm)} NM · ${fmtDur(r.min)} · ${esc(r.airway)}</span>
      </button>`;
    }).join('') || '<div style="opacity:.6;font-size:12px;padding:8px">No routes.</div>';
  }

  listRoutes() {
    const { ap, dir } = this.sel;
    return this.routes.filter((r) => !ap || (dir === 'dep' ? r.from === ap : r.to === ap))
      .sort((a, b) => b.daily - a.daily || b.weekly - a.weekly || a.nm - b.nm || a.id.localeCompare(b.id));
  }

  selectAirport(ap) {
    if (ap && this.sel.ap === ap) ap = null;
    this.sel.ap = ap;
    if (this.sel.route && ap && this.sel.route.from !== ap && this.sel.route.to !== ap) this.sel.route = null;
    if (this.sel.route && ap) this.sel.dir = this.sel.route.from === ap ? 'dep' : 'arr';
    if (!ap) this.sel.route = null;
    this.renderSide();
    this.showDetail();
    this.fitSelection();
  }

  selectRoute(id) {
    const r = this.byId[id];
    if (!r) return;
    this.sel.route = r;
    this.hl = -1;
    this.renderSide();
    const b = $('#rm-list').querySelector('.rm-route.sel');
    if (b) b.scrollIntoView({ block: 'nearest' });
    this.showDetail();
    this.resize();
    this.fitSelection();
    this.play();
  }

  play() {
    this.anim = {
      t0: performance.now() + (this.viewAnim ? 350 : 0),
      draw: 1400,
      fly: Math.min(9000, 2500 + this.sel.route.pathNm * 6)
    };
    this.draw();
  }

  showDetail() {
    const r = this.sel.route, det = $('#rm-detail');
    if (!r) {
      det.classList.add('hidden');
      this.resize();
      this.draw();
      return;
    }
    det.classList.remove('hidden');
    const o = this.apById[r.from], t = this.apById[r.to];
    $('#rm-dhead').innerHTML = `
      <div><div class="od">${r.from} → ${r.to}</div><div class="nm">${esc(o.name)} → ${esc(t.name)}</div></div>
      <div class="rm-chips">
        <span><b>${r.daily.toFixed(1)}</b> flights/day</span><span><b>${fmtInt(r.weekly)}</b>/week</span>
        <span><b>${fmtInt(r.nm)}</b> NM</span><span>~<b>${fmtDur(r.min)}</b></span><span>Airway <b>${esc(r.airway)}</b></span><span>Top <b>${esc(r.pts.find((p) => p.alt === r.top).fl)}</b></span>${r.depRwy ? `<span>RWY <b>${esc(r.depRwy)} → ${esc(r.arrRwy)}</b></span>` : ''}
      </div>
      <div class="btns"><button class="btn" id="rm-play">▶ Replay</button><button class="btn" id="rm-unsel">✕</button></div>`;
    const dupes = r.pts.filter((p) => p.dupe).length;
    const extra = ((r.pathNm / r.direct) - 1) * 100;
    $('#rm-sub2').innerHTML = `Operated by ${esc(r.airlines.join(', '))} · path ${fmtInt(r.pathNm)} NM through ${r.pts.length} waypoints (${extra < 0.5 ? 'straight line' : `+${extra.toFixed(0)}% vs direct`}) · steepest climb ${fmtInt(r.climb)} ft/NM, descent ${fmtInt(r.desc)} ft/NM` +
      (dupes
        ? ` · <span class="warn">⚠ ${dupes} fix name${dupes > 1 ? 's' : ''} also used at another position in the data</span>`
        : '')
      +
      (r.src
        ? `<br>Routing: ${r.src.reference ? `<a href="${esc(r.src.reference)}" target="_blank" rel="noopener">${esc(r.src.type)}</a>` : esc(r.src.type)}${r.src.note ? ` · ${esc(r.src.note)}` : ''} · ${r.pts.filter((p) => p.ver && p.kind !== 'apt').length} real fixes/navaids, ${r.pts.filter((p) => !p.ver).length} extrapolated (dashed)`
        : '');
    $('#rm-play').addEventListener('click', () => this.play());
    $('#rm-unsel').addEventListener('click', () => {
      this.sel.route = null;
      this.renderSide();
      this.showDetail();
      this.fitSelection();
    });
    $('#rm-wrows').innerHTML = r.pts.map((p, i) => {
      const warn = p.dupe
        ? ` <span class="warn" title="${esc(`${p.code} also appears at ${p.dupe.map((q) => `${q[0].toFixed(2)}, ${q[1].toFixed(2)} (${q[2]})`).join('; ')}. Real fix names are unique: check against official charts.`)}">⚠</span>`
        : '';
      const ex = p.ver ? '' : ' <span class="ex" title="Extrapolated point (not a published fix)">≈</span>';
      return `<tr data-i="${i}" class="${p.ver ? '' : 'xp'}"><td>${i + 1}</td><td class="cd">${esc(p.code)}${ex}${warn}</td><td class="ds">${esc(p.desc)}${p.airway !== r.airway ? ` · ${esc(p.airway)}` : ''}</td><td title="${esc(this.d.phases[p.ph])}">${PH_SHORT[p.ph]}</td><td class="n">${p.fl}</td><td class="n">${p.kt} kt ${p.st === 'T' ? 'TAS' : 'IAS'}</td><td class="n">${fmtInt(p.s)}</td></tr>`;
    }).join('');
  }

  // ------------------------------------------------------------------ view
  boundsAll() {
    const lons = this.aps.map((a) => a.lon), lats = this.aps.map((a) => a.lat);
    return {
      w: Math.min(...lons) - 0.6,
      e: Math.max(...lons) + 0.6,
      s: Math.min(...lats) - 0.6,
      n: Math.max(...lats) + 0.6
    };
  }

  boundsOf(pts) {
    const lons = pts.map((a) => a.lon), lats = pts.map((a) => a.lat);
    return { w: Math.min(...lons), e: Math.max(...lons), s: Math.min(...lats), n: Math.max(...lats) };
  }

  fitSelection() {
    const { ap, route } = this.sel;
    if (route) this.fitBounds(this.boundsOf(route.pts), 70);
    else if (ap) {
      const rs = this.listRoutes();
      const pts = [this.apById[ap], ...rs.map((r) => this.apById[r.from === ap ? r.to : r.from])];
      this.fitBounds(this.boundsOf(pts), 60);
    } else
      this.fitBounds(this.boundsAll(), 30);
  }

  fitBounds(b, pad = 40, animate = true) {
    const W = this.W, H = this.H;
    const dw = Math.max(0.3, b.e - b.w), dh = Math.max(0.3, b.n - b.s);
    // leave room on the left for the legend box (bottom-left corner)
    const padL = pad + (W > 700 ? 90 : 0);
    const k = clamp(Math.min((W - padL - pad) / dw, (H - 2 * pad) / dh), 20, 1600);
    this.flyTo((b.w + b.e) / 2 - (padL - pad) / 2 / k, (b.s + b.n) / 2, k, animate);
  }

  flyTo(lon, lat, k, animate = true) {
    const to = { lon, lat, k: clamp(k, 20, 1600) };
    if (!animate || !this.view) {
      this.view = to;
      this.draw();
      return;
    }
    this.viewAnim = { from: { ...this.view }, to, t0: performance.now(), dur: 450 };
    this.draw();
  }

  zoomAt(x, y, f) {
    this.viewAnim = null;
    const v = this.view;
    const k2 = clamp(v.k * f, 20, 1600);
    const lon = (x - this.W / 2) / v.k + v.lon, lat = -(y - this.H / 2) / v.k + v.lat;
    v.lon = lon - (x - this.W / 2) / k2;
    v.lat = lat + (y - this.H / 2) / k2;
    v.k = k2;
    this.hideTip();
    this.draw();
  }

  X(lon) { return (lon - this.view.lon) * this.view.k + this.W / 2; }
  Y(lat) { return -(lat - this.view.lat) * this.view.k + this.H / 2; }

  // ------------------------------------------------------------------ drawing (on demand)
  draw() {
    if (this.raf || !this.isOpen) return;
    this.raf = tasks.raf((t) => {
      this.raf = 0;
      this.paint(t);
    });
  }

  paint(now) {
    let again = false;
    if (this.viewAnim) {
      const a = this.viewAnim, q = clamp((now - a.t0) / a.dur, 0, 1), e = easeInOut(q);
      const lk = Math.log(a.from.k) + (Math.log(a.to.k) - Math.log(a.from.k)) * e;
      this.view = {
        lon: a.from.lon + (a.to.lon - a.from.lon) * e,
        lat: a.from.lat + (a.to.lat - a.from.lat) * e,
        k: Math.exp(lk)
      };
      if (q < 1) again = true; else this.viewAnim = null;
    }
    let prog = 1, fly = -1;
    if (this.anim && this.sel.route) {
      const a = this.anim, t = now - a.t0;
      prog = clamp(t / a.draw, 0, 1);
      fly = t > a.draw ? clamp((t - a.draw) / a.fly, 0, 1) : -1;
      if (fly < 1) again = true; else {
        this.anim = null;
        fly = -1;
      }
    }
    this.paintMap(prog, fly);
    if (this.sel.route) this.paintProfile(prog, fly);
    if (again) this.draw();
  }

  paintMap(prog, fly) {
    const c = this.ctx, W = this.W, H = this.H, v = this.view;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1f30');
    g.addColorStop(1, '#081624');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    const vw = this.X.bind(this), vh = this.Y.bind(this);
    const lonW = v.lon - W / 2 / v.k,
      lonE = v.lon + W / 2 / v.k,
      latN = v.lat + H / 2 / v.k,
      latS = v.lat - H / 2 / v.k;
    // graticule
    const step = v.k > 400 ? 0.5 : v.k > 110 ? 1 : 2;
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(255,255,255,0.05)';
    c.beginPath();
    for (let lo = Math.ceil(lonW / step) * step; lo <= lonE; lo += step) {
      const x = Math.round(vw(lo)) + 0.5;
      c.moveTo(x, 0);
      c.lineTo(x, H);
    }
    for (let la = Math.ceil(latS / step) * step; la <= latN; la += step) {
      const y = Math.round(vh(la)) + 0.5;
      c.moveTo(0, y);
      c.lineTo(W, y);
    }
    c.stroke();
    // land
    c.beginPath();
    for (const r of this.land) {
      if (r.bb.e < lonW || r.bb.w > lonE || r.bb.n < latS || r.bb.s > latN) continue;
      const f = r.f;
      c.moveTo(vw(f[0]), vh(f[1]));
      for (let i = 2; i < f.length; i += 2) c.lineTo(vw(f[i]), vh(f[i + 1]));
      c.closePath();
    }
    c.fillStyle = '#1b2b26';
    c.fill('evenodd');
    c.strokeStyle = '#4d6b5c';
    c.lineWidth = 1;
    c.stroke();
    // borders
    c.setLineDash([4, 4]);
    c.strokeStyle = 'rgba(255,255,255,0.28)';
    c.beginPath();
    for (const f of this.borders) {
      c.moveTo(vw(f[0]), vh(f[1]));
      for (let i = 2; i < f.length; i += 2) c.lineTo(vw(f[i]), vh(f[i + 1]));
    }
    c.stroke();
    c.setLineDash([]);
    // equator
    if (latS < 0 && latN > 0) {
      const y = Math.round(vh(0)) + 0.5;
      c.setLineDash([10, 6]);
      c.strokeStyle = 'rgba(255,207,58,0.28)';
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
      c.setLineDash([]);
      c.font = '700 10px system-ui,sans-serif';
      c.fillStyle = 'rgba(255,207,58,0.55)';
      c.textAlign = 'left';
      c.textBaseline = 'bottom';
      c.fillText('EQUATOR', 8, y - 3);
    }
    // graticule labels
    c.font = '600 10px "SF Mono",Consolas,monospace';
    c.fillStyle = 'rgba(232,240,246,0.42)';
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    for (let lo = Math.ceil(lonW / step) * step; lo <= lonE; lo += step)
      c.fillText(`${Math.abs(lo).toFixed(step < 1 ? 1 : 0)}°${lo >= 0 ? 'E' : 'W'}`, vw(lo), H - 4);
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    for (let la = Math.ceil(latS / step) * step; la <= latN; la += step)
      if (Math.abs(la) > 1e-6)
        c.fillText(`${Math.abs(la).toFixed(step < 1 ? 1 : 0)}°${la > 0 ? 'N' : 'S'}`, W - 6, vh(la));
    // geography labels
    for (const [t, lo, la, rot, kind] of GEO_LABELS) {
      if (kind === 'isle' && v.k < 36) continue; // the small islands' names would run into each other
      const x = vw(lo), y = vh(la);
      if (x < -200 || x > W + 200 || y < -100 || y > H + 100) continue;
      c.save();
      c.translate(x, y);
      c.rotate(rot * D2R);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (kind === 'sea') {
        c.font = `italic 500 ${clamp(v.k / 12, 10, 15)}px Georgia,serif`;
        c.fillStyle = 'rgba(140,190,230,0.38)';
      }
      else if (kind === 'small' || kind === 'isle') {
        c.font = '700 10px system-ui,sans-serif';
        c.fillStyle = 'rgba(200,225,210,0.33)';
      }
      else {
        c.font = `800 ${clamp(v.k / 6, 12, 26)}px system-ui,sans-serif`;
        c.fillStyle = 'rgba(200,225,210,0.22)';
      }
      if (kind !== 'sea') { c.letterSpacing = kind === 'land' ? '0.3em' : '0.15em'; }
      c.fillText(t, 0, 0);
      c.restore();
    }
    // network
    const sel = this.sel, selAp = sel.ap, route = sel.route;
    c.lineCap = 'round';
    for (const p of this.pairs) {
      const lit = selAp && (p.a.iata === selAp || p.b.iata === selAp);
      const hov = this.hover && this.hover.kind === 'pair' && this.hover.p === p;
      const w = 0.8 + 3.2 * Math.sqrt(p.daily / this.maxDaily);
      let col = 'rgba(150,190,220,0.34)';
      if (route) col = 'rgba(150,190,220,0.12)';
      else if (selAp) col = lit ? 'rgba(255,207,58,0.6)' : 'rgba(150,190,220,0.12)';
      if (hov) col = 'rgba(255,255,255,0.85)';
      c.strokeStyle = col;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(vw(p.a.lon), vh(p.a.lat));
      c.lineTo(vw(p.b.lon), vh(p.b.lat));
      c.stroke();
    }
    const placed = [];
    // selected route
    if (route) this.paintRoute(c, route, prog, fly, placed);
    // airports
    const related = new Set();
    if (route) {
      related.add(route.from);
      related.add(route.to);
    }
    else if (selAp) {
      related.add(selAp);
      for (const r of this.listRoutes()) {
        related.add(r.from);
        related.add(r.to);
      }
    }
    for (const a of this.aps) {
      const x = vw(a.lon), y = vh(a.lat);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      const r = 3.5 + 6 * Math.sqrt(a.tot / this.maxTot);
      const dim = (route || selAp) && !related.has(a.iata);
      c.globalAlpha = dim ? 0.4 : 1;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = INK;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#05101a';
      c.stroke();
      if (a.iata === selAp || (this.hover && this.hover.kind === 'ap' && this.hover.a === a)) {
        c.beginPath();
        c.arc(x, y, r + 4, 0, Math.PI * 2);
        c.lineWidth = 2.5;
        c.strokeStyle = a.iata === selAp ? ACC : INK;
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    // airport labels (after markers, collision-aware, important ones first); keep markers uncovered
    for (const a of this.aps) {
      const r = 3.5 + 6 * Math.sqrt(a.tot / this.maxTot) + 2, x = vw(a.lon), y = vh(a.lat);
      placed.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });
    }
    const order = [...this.aps].sort((p, q) => (related.has(q.iata) - related.has(p.iata)) || q.tot - p.tot);
    for (const a of order) {
      const x = vw(a.lon), y = vh(a.lat);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      const r = 3.5 + 6 * Math.sqrt(a.tot / this.maxTot);
      const dim = (route || selAp) && !related.has(a.iata);
      const showCity = !dim && (v.k > 160 || related.has(a.iata));
      const lines = showCity ? [a.iata, short(a.city)] : [a.iata];
      this.label(c, x, y, r + 5, lines, placed, { dim, primary: !dim });
    }
    // scale bar
    const pxPerNm = v.k / 60;
    const nice = [5, 10, 20, 25, 50, 100, 200, 250, 500].find((n) => n * pxPerNm >= 70) || 500;
    const L = nice * pxPerNm, bx = W - 18 - L, by = H - 26;
    c.strokeStyle = INK;
    c.lineWidth = 2;
    c.globalAlpha = 0.75;
    c.beginPath();
    c.moveTo(bx, by - 5);
    c.lineTo(bx, by);
    c.lineTo(bx + L, by);
    c.lineTo(bx + L, by - 5);
    c.stroke();
    c.font = '700 10px "SF Mono",Consolas,monospace';
    c.fillStyle = INK;
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    c.fillText(`${nice} NM`, bx + L / 2, by - 3);
    c.globalAlpha = 1;
    // attribution
    c.font = '500 9.5px system-ui,sans-serif';
    c.fillStyle = 'rgba(232,240,246,0.4)';
    c.textAlign = 'left';
    c.textBaseline = 'bottom';
    c.fillText(
      'Coastline © Natural Earth (public domain), Krakatau © OpenStreetMap contributors · north up',
      8,
      H - 18
    );
  }

  paintRoute(c, r, prog, fly, placed) {
    const pts = r.pts, sEnd = prog * r.pathNm;
    const P = pts.map((p) => ({ x: this.X(p.lon), y: this.Y(p.lat) }));
    // partial polyline up to sEnd
    const path = [P[0]];
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].s <= sEnd) {
        path.push(P[i]);
        continue;
      }
      const f = (sEnd - pts[i - 1].s) / Math.max(1e-6, pts[i].s - pts[i - 1].s);
      path.push({ x: P[i - 1].x + (P[i].x - P[i - 1].x) * f, y: P[i - 1].y + (P[i].y - P[i - 1].y) * f });
      break;
    }
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (const [w, col] of [[7, 'rgba(3,9,15,0.85)'], [3.2, ORANGE]]) {
      c.lineWidth = w;
      c.strokeStyle = col;
      c.beginPath();
      path.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.stroke();
    }
    // direction chevrons every ~80 px along the drawn path
    c.fillStyle = 'rgba(255,214,180,0.95)';
    let acc = 40;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      let t = acc;
      while (t < L) {
        const x = a.x + (b.x - a.x) * (t / L), y = a.y + (b.y - a.y) * (t / L);
        c.save();
        c.translate(x, y);
        c.rotate(ang);
        c.beginPath();
        c.moveTo(4, 0);
        c.lineTo(-3, -3.5);
        c.lineTo(-1, 0);
        c.lineTo(-3, 3.5);
        c.closePath();
        c.fill();
        c.restore();
        t += 80;
      }
      acc = t - L;
    }
    // waypoint markers + labels (only those already reached by the draw-in)
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].s > sEnd + 1e-6) break;
      const p = pts[i], q = P[i], hl = i === this.hl;
      if (p.kind === 'apt') continue; // airport dot drawn later
      c.beginPath();
      if (p.kind === 'vor') {
        const s = hl ? 8 : 6;
        for (let k = 0; k < 6; k++) {
          const an = Math.PI / 6 + k * Math.PI / 3;
          c[k ? 'lineTo' : 'moveTo'](q.x + Math.cos(an) * s, q.y + Math.sin(an) * s);
        }
        c.closePath();
      }
      else {
        const s = hl ? 8 : 6;
        c.moveTo(q.x, q.y - s);
        c.lineTo(q.x + s * 0.92, q.y + s * 0.62);
        c.lineTo(q.x - s * 0.92, q.y + s * 0.62);
        c.closePath();
      }
      c.fillStyle = hl ? ORANGE : '#0b1823';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = hl ? INK : ORANGE;
      if (!p.ver) c.setLineDash([2.5, 2]); // extrapolated point (departure fix, join point, 12 NM fix)
      c.stroke();
      c.setLineDash([]);
    }
    for (let i = 0; i < pts.length; i++) placed.push({ x: P[i].x - 8, y: P[i].y - 8, w: 16, h: 16 });
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].s > sEnd + 1e-6) break;
      const p = pts[i], q = P[i];
      if (p.kind === 'apt') continue;
      this.label(c, q.x, q.y, 9, [p.code + (p.dupe ? ' ⚠' : ''), p.fl], placed, { route: true, hl: i === this.hl });
    }
    // aircraft along the route
    if (fly >= 0) {
      const s = easeInOut(fly) * r.pathNm;
      let i = 1;
      while (i < pts.length - 1 && pts[i].s < s) i++;
      const f = clamp((s - pts[i - 1].s) / Math.max(1e-6, pts[i].s - pts[i - 1].s), 0, 1);
      const x = P[i - 1].x + (P[i].x - P[i - 1].x) * f, y = P[i - 1].y + (P[i].y - P[i - 1].y) * f;
      const ang = Math.atan2(P[i].y - P[i - 1].y, P[i].x - P[i - 1].x);
      this.flyPos = { s, i, f };
      c.save();
      c.translate(x, y);
      c.rotate(ang);
      c.beginPath();
      // simple top-view airliner silhouette
      c.moveTo(11, 0);
      c.lineTo(7, -1.6);
      c.lineTo(1.5, -1.6);
      c.lineTo(-3, -9);
      c.lineTo(-5.5, -9);
      c.lineTo(-2.5, -1.6);
      c.lineTo(-7, -1.4);
      c.lineTo(-9.5, -4.5);
      c.lineTo(-11, -4.5);
      c.lineTo(-10, 0);
      c.lineTo(-11, 4.5);
      c.lineTo(-9.5, 4.5);
      c.lineTo(-7, 1.4);
      c.lineTo(-2.5, 1.6);
      c.lineTo(-5.5, 9);
      c.lineTo(-3, 9);
      c.lineTo(1.5, 1.6);
      c.lineTo(7, 1.6);
      c.closePath();
      c.fillStyle = INK;
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = '#05101a';
      c.stroke();
      c.restore();
    } else
      this.flyPos = null;
  }

  // label with a dark pill; tries 4 positions and skips if all collide (unless primary)
  label(c, x, y, off, lines, placed, o = {}) {
    const fs = o.primary || o.dim ? 12 : 10.5;
    c.font = `800 ${fs}px "SF Mono",Consolas,monospace`;
    const w0 = c.measureText(lines[0]).width;
    c.font = `600 ${fs - 1.5}px system-ui,sans-serif`;
    const w1 = lines[1] ? c.measureText(lines[1]).width : 0;
    const w = Math.max(w0, w1) + 10, h = lines.length * (fs + 1) + 5;
    const cands = [
      [x + off, y - h / 2],
      [x - off - w, y - h / 2],
      [x - w / 2, y - off - h],
      [x - w / 2, y + off]
    ];
    let pos = null;
    for (const [lx, ly] of cands) {
      const r = { x: lx, y: ly, w, h };
      if (lx < 2 || ly < 2 || lx + w > this.W - 2 || ly + h > this.H - 2) continue;
      if (!placed.some((p) => r.x < p.x + p.w && r.x + r.w > p.x && r.y < p.y + p.h && r.y + r.h > p.y)) {
        pos = r;
        break;
      }
    }
    if (!pos) {
      if (!o.primary && !o.hl) return;
      pos = { x: cands[0][0], y: cands[0][1], w, h };
    }
    placed.push(pos);
    c.globalAlpha = o.dim ? 0.45 : 1;
    c.fillStyle = o.hl ? 'rgba(231,102,36,0.95)' : 'rgba(5,12,20,0.82)';
    roundRect(c, pos.x, pos.y, pos.w, pos.h, 5);
    c.fill();
    if (o.route && !o.hl) {
      c.strokeStyle = 'rgba(231,102,36,0.55)';
      c.lineWidth = 1;
      c.stroke();
    }
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.font = `800 ${fs}px "SF Mono",Consolas,monospace`;
    c.fillStyle = INK;
    c.fillText(lines[0], pos.x + 5, pos.y + 3);
    if (lines[1]) {
      c.font = `600 ${fs - 1.5}px system-ui,sans-serif`;
      c.fillStyle = o.hl ? INK : 'rgba(232,240,246,0.72)';
      c.fillText(lines[1], pos.x + 5, pos.y + 4 + fs);
    }
    c.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ vertical profile
  profGeom() {
    const r = this.sel.route, W = this.PW, H = this.PH;
    const m = { l: 56, r: 14, t: 26, b: 30 };
    const top = r.top;
    const step = top > 30000 ? 10000 : top > 12000 ? 5000 : 2000;
    const yMax = Math.ceil((top * 1.12) / step) * step;
    const xMax = r.pathNm;
    return {
      m,
      W,
      H,
      yMax,
      step,
      xMax,
      x: (s) => m.l + (s / xMax) * (W - m.l - m.r),
      y: (a) => H - m.b - (a / yMax) * (H - m.t - m.b)
    };
  }

  paintProfile(prog, fly) {
    const c = this.pctx, r = this.sel.route, G = this.profGeom(), { m, W, H } = G;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.font = '600 10px system-ui,sans-serif';
    c.fillStyle = 'rgba(232,240,246,0.6)';
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillText('Altitude (ft) along the route', m.l, 6);
    // grid + y labels
    c.strokeStyle = 'rgba(255,255,255,0.07)';
    c.lineWidth = 1;
    c.font = '600 10px "SF Mono",Consolas,monospace';
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    for (let a = 0; a <= G.yMax; a += G.step) {
      const y = Math.round(G.y(a)) + 0.5;
      c.beginPath();
      c.moveTo(m.l, y);
      c.lineTo(W - m.r, y);
      c.stroke();
      c.fillStyle = 'rgba(232,240,246,0.55)';
      c.fillText(a === 0 ? '0' : fmtInt(a), m.l - 6, y);
    }
    // x ticks
    const xs = [10, 20, 25, 50, 100, 200, 250].find((n) => (G.xMax / n) <= 8) || 250;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let s = 0; s <= G.xMax + 1e-6; s += xs) c.fillText(`${s}`, G.x(s), H - m.b + 6);
    c.textAlign = 'right';
    c.fillText('NM', W - m.r, H - m.b + 6);
    // area + line up to the draw-in progress
    const sEnd = prog * r.pathNm, pts = r.pts;
    const line = [];
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].s <= sEnd) {
        line.push([G.x(pts[i].s), G.y(pts[i].alt)]);
        continue;
      }
      const f = (sEnd - pts[i - 1].s) / Math.max(1e-6, pts[i].s - pts[i - 1].s);
      line.push([G.x(sEnd), G.y(pts[i - 1].alt + (pts[i].alt - pts[i - 1].alt) * f)]);
      break;
    }
    if (line.length > 1) {
      c.beginPath();
      c.moveTo(line[0][0], G.y(0));
      for (const [x, y] of line) c.lineTo(x, y);
      c.lineTo(line[line.length - 1][0], G.y(0));
      c.closePath();
      c.fillStyle = 'rgba(231,102,36,0.13)';
      c.fill();
      c.beginPath();
      line.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = ORANGE;
      c.lineWidth = 2;
      c.lineJoin = 'round';
      c.stroke();
    }
    // markers + code labels
    let lastR = -1e9;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].s > sEnd + 1e-6) break;
      const x = G.x(pts[i].s), y = G.y(pts[i].alt), hl = i === this.hl;
      c.beginPath();
      c.arc(x, y, hl ? 5.5 : 4, 0, Math.PI * 2);
      c.fillStyle = hl ? ORANGE : '#0b1823';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = hl ? INK : ORANGE;
      c.stroke();
      c.font = '700 10px "SF Mono",Consolas,monospace';
      const t = pts[i].code, w = c.measureText(t).width;
      const lx = clamp(x, m.l + w / 2, W - m.r - w / 2);
      if (lx - w / 2 > lastR + 4 || hl) {
        c.fillStyle = hl ? INK : 'rgba(232,240,246,0.8)';
        c.textAlign = 'center';
        c.textBaseline = 'bottom';
        c.fillText(t, lx, y - 7);
        lastR = lx + w / 2;
      }
    }
    // aircraft position during the replay
    if (fly >= 0 && this.flyPos) {
      const { s, i, f } = this.flyPos;
      const a = pts[i - 1].alt + (pts[i].alt - pts[i - 1].alt) * f;
      c.beginPath();
      c.arc(G.x(s), G.y(a), 5, 0, Math.PI * 2);
      c.fillStyle = INK;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#05101a';
      c.stroke();
    }
    // hover crosshair
    if (this.hl >= 0) {
      const x = Math.round(G.x(pts[this.hl].s)) + 0.5;
      c.strokeStyle = 'rgba(232,240,246,0.35)';
      c.lineWidth = 1;
      c.setLineDash([3, 3]);
      c.beginPath();
      c.moveTo(x, m.t);
      c.lineTo(x, H - m.b);
      c.stroke();
      c.setLineDash([]);
    }
  }

  // ------------------------------------------------------------------ hover / click
  hit(x, y) {
    const r = this.sel.route;
    if (r) {
      let best = null, bd = 11;
      r.pts.forEach((p, i) => {
        const d = Math.hypot(this.X(p.lon) - x, this.Y(p.lat) - y);
        if (d < bd) {
          bd = d;
          best = { kind: 'wp', i };
        }
      });
      if (best && r.pts[best.i].kind !== 'apt') return best;
    }
    let ap = null, ad = 1e9;
    for (const a of this.aps) {
      const d = Math.hypot(this.X(a.lon) - x, this.Y(a.lat) - y),
        rr = Math.max(10, 3.5 + 6 * Math.sqrt(a.tot / this.maxTot) + 4);
      if (d < rr && d < ad) {
        ad = d;
        ap = a;
      }
    }
    if (ap) return { kind: 'ap', a: ap };
    if (!r) {
      let bp = null, bd = 6;
      for (const p of this.pairs) {
        const ax = this.X(p.a.lon), ay = this.Y(p.a.lat), bx = this.X(p.b.lon), by = this.Y(p.b.lat);
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1);
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d < bd) {
          bd = d;
          bp = p;
        }
      }
      if (bp) return { kind: 'pair', p: bp };
    }
    return null;
  }

  onHover(x, y) {
    const h = this.hit(x, y);
    const same = (a, b) => a && b && a.kind === b.kind && a.i === b.i && a.a === b.a && a.p === b.p;
    this.cv.classList.toggle('hot', !!h);
    if (!h) {
      if (this.hover) {
        this.hover = null;
        this.hideTip();
        this.setHl(-1);
        this.draw();
      }
      return;
    }
    if (!same(h, this.hover)) {
      this.hover = h;
      this.draw();
    }
    if (h.kind === 'wp') {
      this.setHl(h.i);
      const p = this.sel.route.pts[h.i];
      this.showTip(x, y, this.wpTip(p));
    } else {
      this.setHl(-1);
      if (h.kind === 'ap') {
        const a = h.a, deps = this.routes.filter((r) => r.from === a.iata).length;
        const rw = a.rwy
          ? `<br>Runway ${esc(a.rwy.idents.join('/'))} · ${fmtInt(a.rwy.len)} m · ${Math.round(a.rwy.hdg)}°T · elev ${fmtInt(a.elevFt)} ft`
          : '';
        this.showTip(
          x,
          y,
          `<b>${a.iata}</b> · ${a.icao}<br>${esc(a.name)}<br>${esc(a.city)}${rw}<br>${a.dep.toFixed(1)} departures/day · ${deps} route${deps === 1 ? '' : 's'}<br><span style="opacity:.7">Click to list its routes</span>`
        );
      } else {
        const p = h.p;
        this.showTip(
          x,
          y,
          `<b>${p.a.iata} ⇄ ${p.b.iata}</b><br>${esc(short(p.a.city))} – ${esc(short(p.b.city))}<br>${p.daily.toFixed(1)} flights/day each way · ${fmtInt(p.routes[0].nm)} NM<br><span style="opacity:.7">Click to draw the route</span>`
        );
      }
    }
  }

  wpTip(p) {
    const warn = p.dupe
      ? `<br><span class="warn">⚠ ${esc(p.code)} also appears at ${p.dupe.map((q) => `${q[0].toFixed(2)}, ${q[1].toFixed(2)} (${q[2]})`).join('; ')}</span>`
      : '';
    return `<b>${esc(p.code)}</b> · ${esc(this.d.phases[p.ph])} · ${p.ver ? 'real' : 'extrapolated'}<br>${esc(p.desc)}<br>${p.fl} (${fmtInt(p.alt)} ft) · ${p.kt} kt ${p.st === 'T' ? 'TAS' : 'IAS'} · ${fmtInt(p.s)} NM from origin<br><span style="opacity:.7">${p.lat.toFixed(4)}, ${p.lon.toFixed(4)} · ${esc(p.airway)}</span>${warn}`;
  }

  onClick(x, y) {
    const h = this.hit(x, y);
    if (!h) return;
    if (h.kind === 'ap') this.selectAirport(h.a.iata);
    else if (h.kind === 'pair') {
      const { ap, dir } = this.sel;
      let r = h.p.routes[0];
      if (ap) r = h.p.routes.find((q) => (dir === 'dep' ? q.from === ap : q.to === ap)) || r;
      else
        r = h.p.routes.slice().sort((a, b) => (this.apById[b.from].tot - this.apById[a.from].tot))[0];
      this.selectRoute(r.id);
    } else if (h.kind === 'wp') {
      const tr = $('#rm-wrows').querySelector(`tr[data-i="${h.i}"]`);
      if (tr) tr.scrollIntoView({ block: 'nearest' });
    }
  }

  onProfileHover(x, y) {
    const r = this.sel.route;
    if (!r) return;
    const G = this.profGeom();
    let bi = -1, bd = 1e9;
    r.pts.forEach((p, i) => {
      const d = Math.abs(G.x(p.s) - x);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    if (bi < 0 || x < G.m.l - 10 || x > G.W - G.m.r + 10) {
      this.setHl(-1);
      this.hideTip();
      return;
    } // snap to the nearest waypoint
    this.setHl(bi);
    const pr = this.pcv.getBoundingClientRect(), mr = $('.rm-main').getBoundingClientRect();
    this.showTip(
      pr.left - mr.left + G.x(r.pts[bi].s),
      pr.top - mr.top + G.y(r.pts[bi].alt),
      this.wpTip(r.pts[bi]),
      true
    );
  }

  setHl(i, scroll = true) {
    if (i === this.hl) return;
    this.hl = i;
    const rows = $('#rm-wrows');
    rows.querySelectorAll('tr.hl').forEach((t) => t.classList.remove('hl'));
    if (i >= 0) {
      const tr = rows.querySelector(`tr[data-i="${i}"]`);
      if (tr) {
        tr.classList.add('hl');
        if (scroll) tr.scrollIntoView({ block: 'nearest' });
      }
    }
    this.draw();
  }

  showTip(x, y, html, above = false) {
    const t = $('#rm-tip');
    t.innerHTML = html;
    t.classList.remove('hidden');
    const tw = t.offsetWidth, th = t.offsetHeight, mr = $('.rm-main').getBoundingClientRect();
    let lx = x + 14, ly = above ? y - th - 12 : y + 14;
    if (lx + tw > mr.width - 6) lx = x - tw - 14;
    if (ly + th > mr.height - 6) ly = y - th - 14;
    t.style.left = `${Math.max(6, lx)}px`;
    t.style.top = `${Math.max(6, ly)}px`;
  }

  hideTip() { $('#rm-tip').classList.add('hidden'); }
}

function hexPts(cx, cy, s) {
  const o = [];
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + k * Math.PI / 3;
    o.push(`${(cx + Math.cos(a) * s).toFixed(1)},${(cy + Math.sin(a) * s).toFixed(1)}`);
  }
  return o.join(' ');
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
