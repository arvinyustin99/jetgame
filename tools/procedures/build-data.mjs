// Reads the charted procedures and writes src/gen/procedures-data.js (v1.9, flight_route.md).
//
//   data/procedures/enroute/XX_<ORIG>_<DEST>.json enroute routes (XX = pair id; v1.11) (node → next[]) and extra waypoints
//   data/procedures/airchart/<ICAO>_airchart.json procedure trees: "DEPT …" SIDs, "APCH …" / "ARR …" STARs
//   data/procedures/airnav/<ICAO>.csv            fix coordinates (new_latitude/new_longitude WGS84, else DDMMSS.ss)
//   data/airports.json                           runway thresholds
// Fix lookup order: the airnav files of the two airports first, then the enroute file's waypoints.
// Called by build.mjs; drop updated files into data/procedures/ and rebuild.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out;
}
function dms(s, degDigits) {
  const m = /^(\d+(?:\.\d+)?)([NSEW])$/.exec(String(s).trim());
  if (!m) return null;
  const [, num, h] = m, rest = num.slice(degDigits);
  const v = +num.slice(0, degDigits) + +rest.slice(0, 2) / 60 + +rest.slice(2) / 3600;
  return h === 'S' || h === 'W' ? -v : v;
}
// v1.11: the airnav files carry standardized WGS84 decimal degrees in the columns "new_latitude" /
// "new_longitude" (5th and 6th). Those are used when present; the DDMMSS.ss columns are the fallback (older
// exports without them).
export function loadAirnav(file) {
  const fixes = {};
  if (!fs.existsSync(file)) return fixes;
  const tag = path.basename(file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const head = splitCsv(lines[0] || '').map((h) => h.trim().toLowerCase());
  const iLat = head.indexOf('new_latitude'), iLon = head.indexOf('new_longitude');
  const iDLat = Math.max(2, head.indexOf('latitude')), iDLon = Math.max(3, head.indexOf('longitude'));
  for (const line of lines.slice(1)) {
    const c = splitCsv(line);
    if (!c[0]) continue;
    let lat = null, lon = null, wgs = false;
    if (iLat >= 0 && iLon >= 0 && c[iLat] && c[iLon] && isFinite(+c[iLat]) && isFinite(+c[iLon])) { lat = +c[iLat]; lon = +c[iLon]; wgs = true; }
    else if (c[iDLat] && c[iDLon]) { lat = dms(c[iDLat], 2); lon = dms(c[iDLon], 3); }
    if (lat == null || lon == null || !isFinite(lat) || !isFinite(lon)) continue;
    const name = c[0].trim();
    if (!fixes[name]) fixes[name] = { lat: +lat.toFixed(6), lon: +lon.toFixed(6), src: tag, ...(wgs ? {} : { dms: true }) };
  }
  return fixes;
}
const enrouteCoord = (s) => {
  const m = /^([NSEW])(\d+)\s+(\d+(?:\.\d+)?)$/.exec(String(s).trim());
  return m ? (m[1] === 'S' || m[1] === 'W' ? -1 : 1) * (+m[2] + +m[3] / 60) : null;
};
// destination point (great circle) from p, bearing brg (deg), m metres
function dest(p, brg, m) {
  const r = (d) => (d * Math.PI) / 180, d = m / 6371008.8, t = r(brg), p1 = r(p.lat), l1 = r(p.lon);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: (p2 * 180) / Math.PI, lon: (l2 * 180) / Math.PI };
}
function brg(a, b) {
  const r = (d) => (d * Math.PI) / 180, dl = r(b.lon - a.lon);
  const y = Math.sin(dl) * Math.cos(r(b.lat)), x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
// runway thresholds by ident ('02C': where a take-off on 02C starts and a landing on 02C touches down)
export function runwayThresholds(ap) {
  const out = {};
  const add = (idents, le, he) => {
    out[idents[0]] = { lat: +le.lat.toFixed(6), lon: +le.lon.toFixed(6), hdg: +brg(le, he).toFixed(2) };
    out[idents[1]] = { lat: +he.lat.toFixed(6), lon: +he.lon.toFixed(6), hdg: +brg(he, le).toFixed(2) };
  };
  const r = ap.runway, c = { lat: ap.lat, lon: ap.lon };
  add(r.idents, dest(c, r.heading_true + 180, r.length_m / 2), dest(c, r.heading_true, r.length_m / 2));
  for (const o of ap.other_runways || []) add(o.idents, { lat: o.le[0], lon: o.le[1] }, { lat: o.he[0], lon: o.he[1] });
  return out;
}

export function buildProcedureData(dir = path.join(ROOT, 'data', 'procedures')) {
  const AP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'airports.json'), 'utf8')).airports;
  const byIcao = Object.fromEntries(Object.values(AP).map((a) => [a.icao, a]));
  const D = { enroute: {}, airports: {}, fixes: {}, source: 'data/procedures (flight_route.md)' };
  const ls = (sub) => (fs.existsSync(path.join(dir, sub)) ? fs.readdirSync(path.join(dir, sub)) : []);
  const airnav = {};
  for (const f of ls('airnav').filter((f) => f.endsWith('.csv'))) airnav[f.slice(0, -4)] = loadAirnav(path.join(dir, 'airnav', f));
  for (const f of ls('airchart').filter((f) => /_airchart\.json$/.test(f))) {
    const icao = f.split('_')[0], j = JSON.parse(fs.readFileSync(path.join(dir, 'airchart', f), 'utf8'));
    const procs = j[icao] && typeof j[icao] === 'object' && !j[icao].next ? j[icao] : j; // WSSS nests under its ICAO
    D.airports[icao] = { procs, runways: byIcao[icao] ? runwayThresholds(byIcao[icao]) : {} };
  }
  const wanted = new Set();
  // v1.14: a chart fix named only in a next list counts too (WIMM DEPT RWY05 ends at TOGAR, WIRAN, DUAMO with no node of their own)
  for (const a of Object.values(D.airports)) for (const nodes of Object.values(a.procs)) for (const [k, n] of Object.entries(nodes)) { wanted.add(k); for (const x of (n && n.next) || []) wanted.add(x); }
  const enrouteWp = {};
  // v1.11: files are named XX_<ORIG>_<DEST>.json, XX = the city pair's flight identifier (the same both ways);
  // the older <ORIG>_<DEST>.json is still read
  for (const f of ls('enroute').filter((f) => /^(\d+_)?[A-Z]{4}_[A-Z]{4}\.json$/.test(f))) {
    const m = /^(?:(\d+)_)?([A-Z]{4})_([A-Z]{4})\.json$/.exec(f), key = `${m[2]}_${m[3]}`, o = m[2], d = m[3];
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'enroute', f), 'utf8'));
    D.enroute[key] = { routes: j.route, pairId: m[1] || null, file: f, speedKt: Array.isArray(j.speed_kt) ? j.speed_kt.map(Number) : null, stepMaxFt: Number.isFinite(j.step_max_ft) ? j.step_max_ft : null, skipFixes: Array.isArray(j.skip_fixes) ? j.skip_fixes : null, stepName: typeof j.step_name === 'string' ? j.step_name : null, ...(j.base_leg === true ? { baseLeg: true } : {}), ...(j.direct === true ? { direct: true } : {}), ...(j.prop === true ? { prop: true } : {}) }; // v1.12 (second round): route-wide speed band
    // v1.12 (second round): fixes named only in a next list count too (WIII_WIMM 02: GOBAS → MDN, MDN has no node)
    for (const r of Object.values(j.route)) for (const [k, n] of Object.entries(r)) { wanted.add(k); for (const x of n.next || []) wanted.add(x); }
    for (const w of j.waypoints || []) {
      const lat = enrouteCoord(w.latitude), lon = enrouteCoord(w.longitude);
      if (lat != null && lon != null && !enrouteWp[w.name]) enrouteWp[w.name] = { lat: +lat.toFixed(6), lon: +lon.toFixed(6), src: f };
    }
    void o; void d;
  }
  // v1.14: an airport an enroute file names but with no airchart (WMKP until its SIDs / STARs arrive) still has its
  // runway thresholds, so the planner and the report know its runways (no procedures: straight out, straight in)
  for (const e of Object.values(D.enroute)) for (const icao of e.file.replace(/\.json$/, '').split('_').slice(-2))
    if (!D.airports[icao] && byIcao[icao]) D.airports[icao] = { procs: {}, runways: runwayThresholds(byIcao[icao]) };
  // one fix table: airnav (any airport's file) first, then the enroute files' waypoints
  for (const name of [...wanted].sort()) {
    if (/^RWY?\d{2}[LCR]?$/.test(name) || /^[A-Z]{4}$/.test(name) && D.airports[name]) continue;
    const hit = Object.values(airnav).map((t) => t[name]).find(Boolean) || enrouteWp[name];
    if (hit) D.fixes[name] = hit;
  }
  return D;
}

export function writeProcedureModule() {
  const D = buildProcedureData();
  const file = path.join(ROOT, 'src', 'gen', 'procedures-data.js');
  fs.writeFileSync(file, `// generated by tools/procedures/build-data.mjs from data/procedures — do not edit\nexport const PROCEDURES = ${JSON.stringify(D)};\n`);
  return { file, pairs: Object.keys(D.enroute).length, airports: Object.keys(D.airports).length, fixes: Object.keys(D.fixes).length };
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(writeProcedureModule());
