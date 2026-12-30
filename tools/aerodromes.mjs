// Aerodromes rebuilt from node-and-edge graphs (v1.8; v1.12 two formats).
//   data/airports/v1/<ICAO>/  the first format, one folder per airport:
//     aerodrome.json  pavement widths, light spacing, runway idents, which runway is active
//     graph.json      the ARP-polar node-and-edge graph (schemaVersion 2.0-arp-polar)
//     waypoints.csv   the fixes under that aerodrome's coverage (AirNav export)
//   data/airports/v2/<ICAO>_*.json  the revamped format (canvas cartesian nodes, typed edges), converted by
//     importV2 (tools/import-v2.mjs). An airport found in both uses v2; its v1 folder still supplies the
//     pavement widths, light spacing, active runway and waypoints, which the v2 file does not carry.
//   data/airports/v2/edge-styles.json  colour and ground-light pattern per v2 edge type
// build.mjs calls writeAerodromeModule(), which writes src/gen/aerodromes.js (keyed by IATA).
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { importV2 } from './import-v2.mjs';
import { runwayThresholds } from './procedures/build-data.mjs';

const ROOT = 'data/airports/v1';
const ROOT_V2 = 'data/airports/v2';

// CSV with quoted fields
function parseCsv(text) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// "045651.90S" / "1071539.70E" = degrees, minutes, seconds (DDMMSS.ss / DDDMMSS.ss). A few rows (the ones
// added without AIP references) are decimal degrees with the point dropped after the degrees
// ("060483.33S" = 6.048333° S): minutes or seconds of 60+ give them away, and they are read that way.
function parseCoord(s, degDigits, forceDecimal) {
  const m = /^(\d+(?:\.\d+)?)([NSEW])$/.exec(s.trim());
  if (!m) return null;
  const [num, hemi] = [m[1], m[2]];
  const [ip, fp = ''] = num.split('.');
  const deg = +ip.slice(0, degDigits);
  const rest = ip.slice(degDigits);
  const sign = hemi === 'S' || hemi === 'W' ? -1 : 1;
  let min = 0, sec = 0;
  if (rest.length >= 2) min = +rest.slice(0, 2);
  if (rest.length >= 4) sec = +(rest.slice(2, 4) + (fp ? '.' + fp : ''));
  const decimal = forceDecimal || min >= 60 || sec >= 60;
  if (decimal) {
    const digits = rest + fp;
    return { v: sign * (deg + (digits ? +digits / 10 ** digits.length : 0)), fmt: 'decimal' };
  }
  return { v: sign * (deg + min / 60 + sec / 3600), fmt: 'dms' };
}

function readWaypoints(file) {
  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  const head = rows.shift();
  const col = (n) => head.indexOf(n);
  const out = [];
  for (const r of rows) {
    const refs = (r[col('References')] || '').trim();
    const forceDec = !refs; // the six rows added without references are all decimal-degree encoded
    // v1.11: standardized WGS84 decimal degrees (new_latitude / new_longitude) when the export has them
    const nla = col('new_latitude'), nlo = col('new_longitude');
    const wgs = nla >= 0 && nlo >= 0 && r[nla] && r[nlo] && isFinite(+r[nla]) && isFinite(+r[nlo]);
    const la = wgs ? { v: +r[nla], fmt: 'dms' } : parseCoord(r[col('Latitude')], 2, forceDec), lo = wgs ? { v: +r[nlo], fmt: 'dms' } : parseCoord(r[col('Longitude')], 3, forceDec);
    if (!la || !lo) continue;
    out.push({
      name: r[0].trim(),
      icard: r[col('ICARD Status')].trim(),
      lat: +la.v.toFixed(6), lon: +lo.v.toFixed(6),
      purpose: r[col('Purpose')].trim(), // ENR = enroute, TA = terminal area
      airways: (r[col('Purpose') + 1] || '').split(',').map((s) => s.trim()).filter(Boolean),
      fir: r[col('FIR')].trim(),
      aerodromes: (r[col('Aerodrome')] || '').split(',').map((s) => s.trim()).filter(Boolean),
      status: r[col('Status')].trim(), // ACTIVE | DELETED
      ...(la.fmt !== 'dms' || lo.fmt !== 'dms' ? { coordFormat: 'decimal', verified: false } : {}),
      ...(refs ? {} : { note: 'no AIP reference in the source list' }),
      ...(/REPLACED BY|DELETED IN/.test(refs) ? { replaced: refs } : {}),
    });
  }
  return out;
}

// every v2 airport file, converted (the v1 folder of the same ICAO, if any, fills in what v2 lacks)
export function loadV2Airports() {
  if (!fs.existsSync(ROOT_V2)) return [];
  const stylesFile = path.join(ROOT_V2, 'edge-styles.json');
  const styles = fs.existsSync(stylesFile) ? JSON.parse(fs.readFileSync(stylesFile, 'utf8')) : null;
  const AP = Object.values(JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports);
  const out = [];
  for (const f of fs.readdirSync(ROOT_V2).filter((f) => /^[A-Z]{4}_.*\.json$/.test(f)).sort()) {
    const v2 = JSON.parse(fs.readFileSync(path.join(ROOT_V2, f), 'utf8'));
    const icao = f.slice(0, 4), dir = path.join(ROOT, icao);
    const v1Spec = fs.existsSync(path.join(dir, 'aerodrome.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'aerodrome.json'), 'utf8')) : null;
    const v1Graph = v1Spec && fs.existsSync(path.join(dir, v1Spec.graph || 'graph.json')) ? JSON.parse(fs.readFileSync(path.join(dir, v1Spec.graph || 'graph.json'), 'utf8')) : null;
    const ap = AP.find((a) => a.icao === icao);
    const sf = path.join(ROOT_V2, `${icao}.structures.json`); // v1.12 (second round): hand-drawn buildings (WSSS)
    const structures = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null;
    let thr = ap ? Object.fromEntries(Object.entries(runwayThresholds(ap)).map(([k, v]) => [k, [v.lat, v.lon]])) : null;
    // v1.14: "refThresholds": "v1" (WIMM): the chart is fitted to the v1 graph's own thresholds, so the runway the game
    // flew stays where it was (data/airports.json puts the WIMM runway 1.6 km off it)
    if (structures && structures.refThresholds === 'v1' && v1Graph) {
      const A = v1Graph.metadata.arp, D = Math.PI / 180;
      thr = {};
      for (const r of v1Graph.runways) for (const h of r.halves) {
        const n = v1Graph.nodes.find((q) => q.id === h.thrNodeId), e = n.distanceM * Math.sin(n.bearingDeg * D), no = n.distanceM * Math.cos(n.bearingDeg * D);
        thr[h.designator.replace(/^RWY?/, '')] = [A.latitude + no / 111320, A.longitude + e / (111320 * Math.cos(A.latitude * D))];
      }
    }
    const r = importV2(v2, { v1Spec, v1Graph, refThresholds: thr, styles, structures, iata: ap && ap.iata });
    const wpFile = path.join(dir, (v1Spec && v1Spec.waypoints) || 'waypoints.csv');
    out.push({ ...r, file: f, waypoints: fs.existsSync(wpFile) ? readWaypoints(wpFile) : [] });
  }
  return out;
}

// majority of each f×f block of a land-cover grid (cellM → target metres), RLE again
function coarsenLandcover(lc, target) {
  const f = Math.max(1, Math.round(target / lc.cellM));
  let src;
  if (lc.enc === 'deflate') { if (f === 1) return { credit: lc.credit, bounds: lc.bounds, w: lc.w, h: lc.h, cellM: lc.cellM, enc: 'deflate', data: lc.data, ...(lc.volcano ? { own: lc.own, tex: lc.tex } : {}) }; src = new Uint8Array(zlib.inflateRawSync(Buffer.from(lc.data, 'base64'))); }
  else { src = new Uint8Array(lc.w * lc.h); let k = 0; for (const run of lc.rle.split('.')) { const n = parseInt(run.slice(1), 36); src.fill(+run[0], k, k + n); k += n; } }
  const w = Math.floor(lc.w / f), h = Math.floor(lc.h / f), cls = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = new Uint8Array(8); for (let dj = 0; dj < f; dj++) for (let di = 0; di < f; di++) v[src[(j * f + dj) * lc.w + i * f + di]]++;
    let best = 0; for (let c = 1; c < 8; c++) if (v[c] > v[best] || (v[c] === v[best] && c === 7)) best = c; // ties: airfield wins (clean hull edge)
    cls[j * w + i] = best;
  }
  const b = lc.bounds, dLat = ((b.north - b.south) * (h * f)) / lc.h, dLon = ((b.east - b.west) * (w * f)) / lc.w;
  // v1.12: embedded as raw-deflated class bytes (base64), unpacked by src/landcover.js with fflate
  return { credit: lc.credit, bounds: { north: b.north, south: b.north - dLat, west: b.west, east: b.west + dLon }, w, h, cellM: lc.cellM * f, enc: 'deflate', data: zlib.deflateRawSync(Buffer.from(cls), { level: 9 }).toString('base64') };
}

// v1.12: satellite land-cover canvases (tools/landcover.mjs, data/airports/landcover/<ICAO>.landcover.json) for any
// airport, embedded at each file's embedM (default 20 m) in src/gen/landcover.js, keyed by IATA; world.landcover.json
// (the west sheet of the map at 400 m) under WORLD, east.landcover.json (v1.14, the east sheet at 800 m) under EAST
export function writeLandcoverModule() {
  const dir = path.join('data', 'airports', 'landcover'), out = {};
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((f) => /^([A-Z]{4}(-wide)?|world|east|volcano-[a-z-]+|region-[a-z]+)\.landcover\.json$/.test(f)).sort()) {
    const lc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    out[lc.iata] = coarsenLandcover(lc, lc.embedM || 20);
  }
  fs.mkdirSync('src/gen', { recursive: true });
  fs.writeFileSync('src/gen/landcover.js', `// Generated by tools/aerodromes.mjs from data/airports/landcover/ — do not edit.\nexport const LANDCOVER = ${JSON.stringify(out)};\n`);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, `${v.w}×${v.h} @ ${v.cellM} m`]));
}

// v1.12: measured terrain heights (tools/dem.mjs, data/terrain/<ICAO>.dem.json) embedded in src/gen/dem.js, keyed by IATA
export function writeDemModule() {
  const dir = path.join('data', 'terrain'), out = {};
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((f) => /^([A-Z]{4}(-[a-z]+)?|world(-[a-z]+)?|east(-[a-z]+)?)\.dem\.json$/.test(f)).sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    out[d.iata] = d;
  }
  fs.mkdirSync('src/gen', { recursive: true });
  fs.writeFileSync('src/gen/dem.js', `// Generated by tools/aerodromes.mjs from data/terrain/ — do not edit.\nexport const DEMS = ${JSON.stringify(out)};\n`);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, `${v.w}×${v.h} @ ${v.cellM} m`]));
}

// v2.0: the real houses round an airport (tools/osm-airports.mjs), embedded as they are, keyed by IATA
export function writeHousesModule() {
  const dir = path.join('data', 'airports', 'houses'), out = {};
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((f) => /^[A-Z]{4}\.houses\.json$/.test(f)).sort()) {
    const { iata, palette, count, data } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); out[iata] = { palette, count, data };
  }
  fs.mkdirSync('src/gen', { recursive: true });
  fs.writeFileSync('src/gen/houses.js', `// Generated by tools/aerodromes.mjs from data/airports/houses/ — do not edit.\nexport const HOUSES = ${JSON.stringify(out)};\n`);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.count]));
}

export function writeAerodromeModule() {
  const out = {}, warnings = [];
  if (fs.existsSync(ROOT)) for (const icao of fs.readdirSync(ROOT).sort()) {
    const dir = path.join(ROOT, icao), specFile = path.join(dir, 'aerodrome.json');
    if (!fs.existsSync(specFile)) continue;
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    const graph = JSON.parse(fs.readFileSync(path.join(dir, spec.graph || 'graph.json'), 'utf8'));
    if (graph.schemaVersion !== '2.0-arp-polar') warnings.push(`${icao}: unexpected schema ${graph.schemaVersion}`);
    const ids = new Set(graph.nodes.map((n) => n.id));
    for (const e of graph.edges) if (!ids.has(e.from) || !ids.has(e.to)) warnings.push(`${icao}: edge ${e.id} references a missing node`);
    const wpFile = path.join(dir, spec.waypoints || 'waypoints.csv');
    const waypoints = fs.existsSync(wpFile) ? readWaypoints(wpFile) : [];
    const { schemaVersion, metadata, runways, nodes, edges, structures } = graph;
    out[spec.iata] = { ...spec, graph: { schemaVersion, metadata, runways, nodes, edges, structures }, waypoints, format: 'v1' };
  }
  // v2 airports replace a v1 airport of the same ICAO
  const reports = [];
  for (const a of loadV2Airports()) {
    const { schemaVersion, metadata, runways, nodes, edges, structures } = a.graph;
    out[a.spec.iata] = { ...a.spec, graph: { schemaVersion, metadata, runways, nodes, edges, structures }, waypoints: a.waypoints, format: 'v2', v2File: a.file };
    warnings.push(...a.warnings); reports.push(a.report);
  }
  const js = `// Generated by tools/aerodromes.mjs from data/airports/v1/*/ and data/airports/v2/ — do not edit.\nexport const AERODROMES = ${JSON.stringify(out)};\n`;
  fs.mkdirSync('src/gen', { recursive: true });
  fs.writeFileSync('src/gen/aerodromes.js', js);
  return { aerodromes: out, warnings, reports };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('tools/aerodromes.mjs') && process.argv.includes('--v2')) {
  for (const a of loadV2Airports()) {
    console.log(JSON.stringify(a.report, null, 1));
    const S = a.graph.structures;
    console.log(`${a.spec.icao} (${a.file}): ${a.graph.nodes.length} nodes, ${a.graph.edges.length} edges, ${a.graph.runways.length} runways, ${S.aprons.length} aprons, ${S.buildings.length} buildings`);
    for (const r of a.graph.runways) console.log(' ', r.name, r.lengthM, 'm', r.halves.map((h) => `${h.designator} ${h.bearingDeg}° thr ${h.thrNodeId} entries ${h.entryNodeIds.join(',')}`).join(' | '));
    for (const w of a.warnings) console.warn('warning:', w);
  }
} else if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('tools/aerodromes.mjs')) {
  const r = writeAerodromeModule();
  for (const [k, a] of Object.entries(r.aerodromes)) {
    const act = a.waypoints.filter((w) => w.status === 'ACTIVE');
    console.log(`${k}/${a.icao}: ${a.graph.nodes.length} nodes, ${a.graph.edges.length} edges, ${a.waypoints.length} waypoints (${act.length} active)`);
    for (const w of a.waypoints.filter((w) => w.coordFormat)) console.log('  decimal-encoded:', w.name, w.lat, w.lon);
  }
  for (const w of r.warnings) console.warn('warning:', w);
}
