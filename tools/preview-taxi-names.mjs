// v1.12: preview of the taxiway names the placards would carry for a v2 airport (node tools/preview-taxi-names.mjs WSSS)
// → preview/v1.12/<iata>-taxiway-names.svg: taxiways coloured by name, one label per named run, runway
// links (the taxiways that lead onto a runway: red lights and red placards) in red, runways dark grey.
import fs from 'node:fs';
import { loadV2Airports } from './aerodromes.mjs';
import { taxiwayName } from '../src/taxi-placards.js';

const icao = process.argv[2] || 'WSSS';
const r = loadV2Airports().find((a) => a.file.startsWith(icao));
const G = r.graph, DEG = Math.PI / 180;
const N = new Map(G.nodes.map((n) => [n.id, { id: n.id, kind: n.type === 'runway' ? 'runway' : n.type === 'gate' ? 'gate' : 'taxiway', x: n.distanceM * Math.sin(n.bearingDeg * DEG), y: n.distanceM * Math.cos(n.bearingDeg * DEG), src: n }]));
const E = G.edges.map((e) => ({ ...e, sub: e.subtype || 'runway', A: N.get(e.from), B: N.get(e.to) }));
for (const e of E) e.name = taxiwayName(e);
const xs = [...N.values()].map((n) => n.x), ys = [...N.values()].map((n) => n.y);
const x0 = Math.min(...xs) - 300, x1 = Math.max(...xs) + 300, y0 = Math.min(...ys) - 300, y1 = Math.max(...ys) + 300;
const S = 0.42, W = (x1 - x0) * S, H = (y1 - y0) * S, X = (x) => ((x - x0) * S).toFixed(1), Y = (y) => ((y1 - y) * S).toFixed(1);
const names = [...new Set(E.map((e) => e.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${(H + 60).toFixed(0)}" width="${W.toFixed(0)}" height="${(H + 60).toFixed(0)}" font-family="Helvetica,Arial,sans-serif"><rect width="100%" height="100%" fill="#f4f1ea"/>`;
out += `<text x="16" y="28" font-size="20" font-weight="bold">${r.report.icao} / ${r.report.iata}: deduced taxiway names (${names.length})</text><text x="16" y="50" font-size="13">red = taxiway leading onto a runway (red centre lights, red runway placard); grey dashed = apron lane / stand lead-in (no placard); dark = runway</text>`;
out += `<g transform="translate(0,60)">`;
for (const e of E) {
  const col = e.type === 'runway' ? '#444' : e.isConnectedToRunway ? '#d0141e' : e.name ? `hsl(${hue(e.name)},60%,40%)` : '#999';
  const w = e.type === 'runway' ? 9 : e.isConnectedToRunway ? 4 : e.name ? 3 : 1.4;
  out += `<line x1="${X(e.A.x)}" y1="${Y(e.A.y)}" x2="${X(e.B.x)}" y2="${Y(e.B.y)}" stroke="${col}" stroke-width="${w}"${e.name || e.type === 'runway' ? '' : ' stroke-dasharray="4 3"'} stroke-linecap="round"/>`;
}
for (const n of N.values()) if (n.kind === 'gate') out += `<circle cx="${X(n.x)}" cy="${Y(n.y)}" r="2.5" fill="#1a5fb4"/>`;
// one label per connected run of a name (edges sharing nodes)
const runs = [];
for (const nm of names) {
  const es = E.filter((e) => e.name === nm), seen = new Set();
  for (const s of es) {
    if (seen.has(s)) continue;
    const comp = [s]; seen.add(s);
    for (let i = 0; i < comp.length; i++) for (const q of es) if (!seen.has(q) && [q.A, q.B].some((n) => n === comp[i].A || n === comp[i].B)) { seen.add(q); comp.push(q); }
    const L = (e) => Math.hypot(e.B.x - e.A.x, e.B.y - e.A.y);
    const big = comp.reduce((p, q) => (L(q) > L(p) ? q : p));
    runs.push({ nm, x: (big.A.x + big.B.x) / 2, y: (big.A.y + big.B.y) / 2, red: comp.some((e) => e.isConnectedToRunway) });
  }
}
for (const q of runs) {
  const w = 7 * q.nm.length + 8;
  out += `<g transform="translate(${X(q.x)},${Y(q.y)})"><rect x="${-w / 2}" y="-9" width="${w}" height="16" rx="2" fill="${q.red ? '#c8102e' : '#f2c21b'}" stroke="#111"/><text text-anchor="middle" y="4" font-size="11" font-weight="bold" fill="${q.red ? '#fff' : '#111'}">${q.nm}</text></g>`;
}
for (const rw of G.runways) for (const h of rw.halves) { const t = N.get(h.thrNodeId); out += `<text x="${+X(t.x) - 14}" y="${+Y(t.y) + (h.designator.match(/^RWY0/) ? 26 : -12)}" font-size="14" font-weight="bold" fill="#000">${h.designator.slice(3)}</text>`; }
out += `</g></svg>`;
const iata = r.report.iata.toLowerCase(), file = `preview/v1.12/${iata}-taxiway-names.svg`;
fs.writeFileSync(file, out);
const table = names.map((nm) => { const es = E.filter((e) => e.name === nm); return `${nm}${es.some((e) => e.isConnectedToRunway) ? '*' : ''}(${es.length})`; });
console.log(file, '\n', table.join(' '));
console.log('unnamed taxiway edges:', E.filter((e) => e.type !== 'runway' && !e.name).length, 'of', E.filter((e) => e.type !== 'runway').length);
if (process.argv[3]) for (const nm of process.argv[3].split(',')) console.log(nm, E.filter((e) => e.name === nm).map((e) => `${e.from}~${e.to}[${e.style}]`).join(' '));
if (process.argv[4]) console.log('UNNAMED', E.filter((e) => e.type !== 'runway' && !e.name).map((e) => `${e.from}~${e.to}[${e.style}]`).join(' '));
