// Report of the SID/STAR selection for one city pair (the game uses the same logic, src/procedures.js).
//
//   node tools/procedures/resolve.mjs [ORIG] [DEST] [--data=DIR]      (default WSSS WIII, data/procedures)
//
// Writes tools/procedures/out/<ORIG>_<DEST>.json (every runway against the procedures) and .html (maps).
import fs from 'node:fs';
import path from 'node:path';
import { buildProcedureData } from './build-data.mjs';
import { planProcedures } from '../../src/procedures.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const args = process.argv.slice(2);
const dataArg = (args.find((a) => a.startsWith('--data=')) || '').slice(7);
const [ORIG = 'WSSS', DEST = 'WIII'] = args.filter((a) => !a.startsWith('--'));
const OUT = path.join(ROOT, 'tools', 'procedures', 'out');

const strip = (c) => c && { proc: c.proc, path: c.seq.map((s) => s.id), join: c.how, nm: +c.nm.toFixed(1), addedTurns: c.addedTurns, sharp: c.sharp, missing: c.missing, ok: c.ok,
  restrictions: c.seq.filter((s) => s.alt || s.spd).map((s) => ({ fix: s.id, alt: s.alt, spd: s.spd, altFt: s.altFt, spdKt: s.spdKt, inherited: s.inherited })) };

const D = buildProcedureData(dataArg ? path.resolve(ROOT, dataArg) : undefined);
const r = planProcedures(D, ORIG, DEST, (args.find((a) => a.startsWith('--route=')) || '').slice(8) || null);
if (!r) { console.error(`no enroute route ${ORIG}_${DEST}`); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const report = {
  flight: `${ORIG} → ${DEST}`, route: r.routeId, enroute: r.chain.join(' '), departure_waypoint: r.D, arrival_waypoint: r.A,
  departure: r.dep.map((d) => ({ runway: d.rw, status: d.status, best: strip(d.best), alternatives: d.candidates.filter((c) => c !== d.best).map(strip) })),
  arrival: r.arr.map((d) => ({ runway: d.rw, status: d.status, best: strip(d.best), alternatives: d.candidates.filter((c) => c !== d.best).map(strip) })),
  data_issues: r.issues, fixes_without_coordinates: r.noPos,
};
const base = path.join(OUT, `${ORIG}_${DEST}`);
fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
const { renderHtml } = await import('./render.mjs');
fs.writeFileSync(`${base}.html`, renderHtml({ ...r, fromAlias: [] }));
const line = (d, kind) => {
  const b = d.best;
  if (!b) return `  ${kind} RW${d.rw.padEnd(4)} NOT FOUND — ${d.status}${d.candidates[0] ? ` (closest try ${d.candidates[0].proc}: ${d.candidates[0].addedTurns.map((t) => `${t.deg}° at ${t.at}`).join(', ')})` : ''}`;
  return `  ${kind} RW${d.rw.padEnd(4)} ${b.proc.padEnd(16)} ${b.seq.map((s) => s.id).join(' ')}  ${b.nm.toFixed(0)} NM${b.missing.length ? `  [no coords: ${b.missing.join(', ')}]` : ''}`;
};
console.log(`${report.flight}  route ${r.routeId}: ${report.enroute}   departure_waypoint=${r.D} arrival_waypoint=${r.A}`);
console.log('Departure'); r.dep.forEach((d) => console.log(line(d, 'SID ')));
console.log('Arrival'); r.arr.forEach((d) => console.log(line(d, 'STAR')));
console.log('Issues'); [...r.issues, `no coordinates: ${r.noPos.join(', ') || '—'}`].forEach((s) => console.log('  ' + s));
console.log(`wrote ${path.relative(ROOT, base)}.json / .html`);
