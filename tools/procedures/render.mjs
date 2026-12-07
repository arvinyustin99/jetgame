// Map of the resolved departure and arrival paths (one SVG panel each) plus the runway × procedure table.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const COAST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'coast.json'), 'utf8'));
const decode = (a, q) => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o.push([x / q, y / q]); } return o; };
const LAND = COAST.land.map((a) => decode(a, COAST.q));
const COLORS = ['#2f7fd1', '#d9572b', '#2a9d6f', '#9b51c9', '#c99a12', '#d1407a'];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function panel({ title, sub, pts, bounds, runways, faint, picks, enroute, W = 920 }) {
  const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
  let [s, n, w, e] = bounds || [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  if (!bounds) { const pad = 0.06 * Math.max(n - s, e - w) + 0.04; s -= pad; n += pad; w -= pad; e += pad; }
  const k = Math.cos(((s + n) / 2) * Math.PI / 180);
  const H = Math.round(Math.min(720, Math.max(380, (W * (n - s)) / ((e - w) * k))));
  const sc = Math.min(W / ((e - w) * k), H / (n - s));
  const ox = (W - (e - w) * k * sc) / 2, oy = (H - (n - s) * sc) / 2;
  const X = (lon) => ox + (lon - w) * k * sc, Y = (lat) => oy + (n - lat) * sc;
  const P = (p) => `${X(p.lon).toFixed(1)},${Y(p.lat).toFixed(1)}`;
  let svg = '';
  for (const ring of LAND) {
    if (!ring.some(([lo, la]) => lo > w - 1 && lo < e + 1 && la > s - 1 && la < n + 1)) continue;
    svg += `<path class="land" d="M${ring.map(([lo, la]) => `${X(lo).toFixed(1)},${Y(la).toFixed(1)}`).join('L')}Z"/>`;
  }
  // graticule
  for (let g = Math.ceil(w); g <= e; g++) svg += `<line class="grid" x1="${X(g)}" y1="0" x2="${X(g)}" y2="${H}"/><text class="gl" x="${X(g) + 3}" y="${H - 6}">${g}°E</text>`;
  for (let g = Math.ceil(s); g <= n; g++) svg += `<line class="grid" x1="0" y1="${Y(g)}" x2="${W}" y2="${Y(g)}"/><text class="gl" x="4" y="${Y(g) - 3}">${Math.abs(g)}°${g < 0 ? 'S' : 'N'}</text>`;
  for (const f of faint) svg += `<polyline class="faint" points="${f.map(P).join(' ')}"/>`;
  if (enroute.length > 1) svg += `<polyline class="enroute" points="${enroute.map(P).join(' ')}"/>`;
  picks.forEach((pk, i) => {
    const c = COLORS[i % COLORS.length];
    const segs = []; let cur = [];
    pk.seq.forEach((st) => { if (st.pos) cur.push(st); else { if (cur.length) segs.push(cur); cur = []; } });
    if (cur.length) segs.push(cur);
    // known fixes joined in order; a gap over fixes without coordinates is drawn dashed
    const known = pk.seq.filter((st) => st.pos);
    for (let j = 1; j < known.length; j++) {
      const a = known[j - 1], b = known[j];
      const gap = pk.seq.indexOf(b) - pk.seq.indexOf(a) > 1;
      const direct = a.kind === 'enroute' || b.kind === 'enroute';
      svg += `<line x1="${X(a.pos.lon)}" y1="${Y(a.pos.lat)}" x2="${X(b.pos.lon)}" y2="${Y(b.pos.lat)}" stroke="${c}" stroke-width="3" ${gap ? 'stroke-dasharray="2 5"' : direct ? 'stroke-dasharray="9 5"' : ''} stroke-linecap="round" opacity=".92"/>`;
    }
  });
  const labelled = new Map();
  for (const pk of picks) for (const st of pk.seq) if (st.pos && st.kind !== 'rwy') labelled.set(st.id, st);
  for (const p of enroute) if (p.id) labelled.set(p.id, { ...labelled.get(p.id), id: p.id, pos: p, kind: labelled.get(p.id)?.kind || 'enroute' });
  for (const [id, st] of labelled) {
    const x = X(st.pos.lon), y = Y(st.pos.lat);
    const r = [st.alt, st.spd].filter(Boolean).join(' ');
    svg += st.kind === 'enroute'
      ? `<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" class="efix"/>`
      : `<path d="M${x},${y - 5.5}L${x + 5},${y + 3.5}L${x - 5},${y + 3.5}Z" class="fix"/>`;
    svg += `<text class="lbl" x="${x + 7}" y="${y - 6}">${esc(id)}</text>${r ? `<text class="rs${st.inherited?.length ? ' inh' : ''}" x="${x + 7}" y="${y + 8}">${esc(r)}</text>` : ''}`;
  }
  for (const [id, r] of Object.entries(runways)) {
    if (!/^[0-9]/.test(id)) continue;
    const h = (r.hdg * Math.PI) / 180, L = 0.018; // ≈ 2 km along the take-off / landing direction
    svg += `<line class="rwy" x1="${X(r.lon)}" y1="${Y(r.lat)}" x2="${X(r.lon + (L * Math.sin(h)) / k)}" y2="${Y(r.lat + L * Math.cos(h))}"/>`;
  }
  const legend = picks.map((pk, i) => `<span class="lg"><i style="background:${COLORS[i % COLORS.length]}"></i>RW${esc(pk.rw)} · ${esc(pk.proc)} · ${pk.nm.toFixed(0)} NM</span>`).join('');
  return `<section class="panel"><h2>${esc(title)}</h2><p class="sub">${esc(sub)}</p>
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${svg}
  <g transform="translate(${W - 132},16)"><rect width="118" height="62" rx="6" class="key"/><line x1="10" y1="16" x2="38" y2="16" class="kchart"/><text x="44" y="20" class="kt">charted</text>
  <line x1="10" y1="34" x2="38" y2="34" class="kdirect"/><text x="44" y="38" class="kt">direct</text><line x1="10" y1="51" x2="38" y2="51" class="kgap"/><text x="44" y="55" class="kt">no coords</text></g></svg>
  <div class="legend">${legend}</div></section>`;
}

export function renderHtml(r) {
  const allPts = (P, fix) => P.flatMap((p) => Object.keys(p.nodes)).map((n) => fix[n]).filter(Boolean);
  const branches = (P, kind, fix, rws) => P.filter((p) => p.kind === kind).flatMap((p) => {
    const lines = [];
    for (const [a, node] of Object.entries(p.nodes)) for (const b of node.next || []) {
      const pa = fix[a] || rws[a.replace(/^RWY?/, '')], pb = fix[b] || rws[b.replace(/^RWY?/, '')];
      if (pa && pb) lines.push([pa, pb]);
    }
    return lines;
  });
  const fix = r.fix;
  const enPts = r.chain.map((id) => (fix[id] ? { ...fix[id], id } : null)).filter(Boolean);
  const depPicks = r.dep.filter((d) => d.best).map((d) => ({ ...d.best, rw: d.rw }));
  const arrPicks = r.arr.filter((d) => d.best).map((d) => ({ ...d.best, rw: d.rw }));
  const ro = Object.values(r.Ro), rd = Object.values(r.Rd);
  const depPts = [...depPicks.flatMap((p) => p.seq.map((s) => s.pos)).filter(Boolean), ...ro, fix[r.D]].filter(Boolean);
  const arrPts = [...arrPicks.flatMap((p) => p.seq.map((s) => s.pos)).filter(Boolean), ...rd].filter(Boolean);
  const around = (rws, dLat, dLon) => { const c = rws[0]; return [c.lat - dLat, c.lat + dLat, c.lon - dLon, c.lon + dLon]; };
  const enDep = r.chain.slice(1, 3).map((id) => fix[id] && { ...fix[id], id }).filter(Boolean);
  const enArr = r.chain.slice(-3, -1).map((id) => fix[id] && { ...fix[id], id }).filter(Boolean);

  const row = (d, kind) => {
    const b = d.best;
    const cell = b
      ? `<td>${esc(b.proc)}</td><td class="path">${b.seq.map((s) => `<span class="${s.pos ? '' : 'np'} ${s.kind}">${esc(s.id)}</span>`).join(' → ')}</td><td class="n">${b.nm.toFixed(0)}</td><td class="rx">${b.seq.filter((s) => s.alt || s.spd).map((s) => `<span class="${s.inherited?.length ? 'inh' : ''}">${esc(s.id)} ${esc([s.alt, s.spd].filter(Boolean).join(' '))}</span>`).join('<br>') || '—'}</td><td>${b.addedTurns.map((t) => `${t.deg > 0 ? 'R' : 'L'}${Math.abs(t.deg)}° ${esc(t.at)}${Math.abs(t.deg) > 90 ? ' (sharp)' : ''}`).join(', ') || '—'}</td>`
      : `<td colspan="5" class="nf">Not found: ${esc(d.status)}${d.candidates[0] ? ` (closest try ${esc(d.candidates[0].proc)}, turn ${d.candidates[0].addedTurns.map((t) => `${Math.abs(t.deg)}° at ${esc(t.at)}`).join(', ')})` : ''}</td>`;
    const alts = d.candidates.filter((c) => c !== b).length;
    return `<tr class="${b ? '' : 'miss'}"><th>RW${esc(d.rw)}</th>${cell}<td class="n">${alts}</td></tr>`;
  };
  const table = (rows, kind, ap) => `<table><thead><tr><th>${ap} runway</th><th>${kind}</th><th>Path</th><th>NM</th><th>Restrictions</th><th>Turns the planner adds</th><th>Other options</th></tr></thead><tbody>${rows.map((d) => row(d, kind)).join('')}</tbody></table>`;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${r.orig}–${r.dst} Procedures</title><style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1d2430;--mut:#667085;--sea:#e3edf6;--land:#f1ede3;--coast:#c9bfa9;--line:#d5dbe3}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#11151b;--card:#181e26;--ink:#e6eaf0;--mut:#98a2b3;--sea:#0f2233;--land:#26282a;--coast:#45464a;--line:#2a323d}}
:root[data-theme=dark]{--bg:#11151b;--card:#181e26;--ink:#e6eaf0;--mut:#98a2b3;--sea:#0f2233;--land:#26282a;--coast:#45464a;--line:#2a323d}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:980px;margin:0 auto;padding:24px 16px 48px}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:0 0 2px}
.sub,.mut{color:var(--mut);margin:0 0 10px}.panel{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;margin:18px 0}
svg{width:100%;height:auto;background:var(--sea);border-radius:6px;display:block}.land{fill:var(--land);stroke:var(--coast);stroke-width:.8}
.grid{stroke:var(--coast);stroke-width:.5;stroke-dasharray:2 4;opacity:.6}.gl{font-size:10px;fill:var(--mut)}
.faint{fill:none;stroke:var(--mut);stroke-width:1.2;opacity:.35}line[stroke="#888"]{opacity:.4}
.enroute{fill:none;stroke:var(--ink);stroke-width:2;stroke-dasharray:3 4;opacity:.7}
.fix{fill:var(--card);stroke:var(--ink);stroke-width:1.3}.efix{fill:var(--ink)}.rwy{stroke:var(--ink);stroke-width:5;stroke-linecap:butt}
.lbl{font-size:11px;font-weight:600;fill:var(--ink);paint-order:stroke;stroke:var(--sea);stroke-width:3px}
.rs.inh{font-style:italic;opacity:.75}.rs{font-size:9.5px;fill:var(--mut);paint-order:stroke;stroke:var(--sea);stroke-width:3px}
.key{fill:var(--card);stroke:var(--line)}.kt{font-size:10px;fill:var(--ink)}.kchart,.kdirect,.kgap{stroke:var(--ink);stroke-width:2.5}.kdirect{stroke-dasharray:6 4}.kgap{stroke-dasharray:2 4}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;font-size:12.5px}.lg i{display:inline-block;width:18px;height:4px;border-radius:2px;margin-right:6px;vertical-align:middle}
.tw{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:12.5px;margin-top:6px}th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
thead th{color:var(--mut);font-weight:600}.n{text-align:right;font-variant-numeric:tabular-nums}.path span.np{color:#c0392b;text-decoration:underline dotted}
.path span.enroute{font-style:italic}td.rx{font-size:11.5px;white-space:nowrap}td.rx .inh{font-style:italic;color:var(--mut)}tr.miss th,.nf{color:var(--mut)}ul{margin:6px 0 0;padding-left:20px}
</style></head><body><main>
<h1>${r.orig} → ${r.dst}: departure and arrival procedures</h1>
<p class="mut">Enroute route ${esc(r.routeId)}: ${esc(r.chain.join(' → '))}. Departure waypoint <b>${esc(r.D)}</b>, arrival waypoint <b>${esc(r.A)}</b>. Taxi paths are not included. A turn the planner adds (onto or off a direct leg) may be at most 120°; turns over 90° are flagged as sharp. Turns inside a chart are flown as charted. Restrictions: a blank value carries the previous waypoint's (shown in italics); SID altitudes are minimums (≥), STAR altitudes maximums (≤), speeds are maximums.</p>
${panel({ title: `Departure: ${r.orig} SIDs to ${r.D}`, sub: 'Grey lines are every charted SID leg; coloured lines are the path chosen for each runway.', pts: depPts, runways: r.Ro, faint: branches(r.Po, 'SID', fix, r.Ro), picks: depPicks, enroute: enDep })}
${panel({ title: `Departure close-up: ${r.orig} terminal area`, sub: 'The first fixes of each SID, with their altitude restrictions.', pts: depPts, bounds: around(ro, 0.62, 0.95), runways: r.Ro, faint: branches(r.Po, 'SID', fix, r.Ro), picks: depPicks, enroute: enDep })}
<section class="panel"><h2>${r.orig} runways against SIDs</h2><div class="tw">${table(r.dep, 'SID', r.orig)}</div></section>
${panel({ title: `Arrival: ${r.A} to ${r.dst} STARs`, sub: 'Grey lines are every charted STAR leg; coloured lines are the path chosen for each runway.', pts: arrPts, runways: r.Rd, faint: branches(r.Pd, 'STAR', fix, r.Rd), picks: arrPicks, enroute: enArr })}
${panel({ title: `Arrival close-up: ${r.dst} terminal area`, sub: 'Final fixes into each runway. A dotted gap marks fixes with no coordinates.', pts: arrPts, bounds: ((b) => [b[0] + 0.14, b[1] + 0.14, b[2], b[3]])(around(rd, 0.3, 0.5)), runways: r.Rd, faint: branches(r.Pd, 'STAR', fix, r.Rd), picks: arrPicks, enroute: enArr })}
<section class="panel"><h2>STARs against ${r.dst} runways</h2><div class="tw">${table(r.arr, 'STAR', r.dst)}</div></section>
<section class="panel"><h2>Data notes</h2><ul>${[...r.issues, `Fixes with no coordinates in airnav (drawn as a dotted gap): ${r.noPos.join(', ')}`, ...r.fromAlias.map((s) => `Located from a deleted entry: ${s}`)].map((s) => `<li>${esc(s)}</li>`).join('')}</ul></section>
</main></body></html>`;
}
