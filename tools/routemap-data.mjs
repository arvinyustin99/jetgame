// Builds src/gen/routemap-data.js from the files in data/:
//   data/*_flight_routes.csv       route list (popularity, airlines, airway, distance, duration)
//   data/*_route_waypoints.json    waypoint profile for each route_id
//   data/coast.json                simplified coastline (tools/extract-coast.mjs)
//   data/airports.json             runway modelled at each airport (tools/real-routes.mjs)
// The same module feeds the Route Map and the game world (airports, Pilot Mode routes).
// Called by build.mjs. Drop updated CSV/JSON files into data/ and rebuild.
import fs from 'node:fs';
import path from 'node:path';

function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((v) => v !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((v) => v !== '')) rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

export function buildRouteMapData(dir = 'data') {
  const files = fs.readdirSync(dir);
  // the supplied route list plus extra_flight_routes.csv (routes added in later versions, e.g. Bandung in v1.6)
  const csvFiles = files.filter((f) => f.endsWith('_flight_routes.csv')).sort((a, b) => (a.startsWith('extra') ? 1 : 0) - (b.startsWith('extra') ? 1 : 0));
  const csvFile = csvFiles[0];
  const wpFile = files.find((f) => f.endsWith('_route_waypoints.json'));
  if (!csvFile || !wpFile) throw new Error('data/: need *_flight_routes.csv and *_route_waypoints.json');
  const rows = csvFiles.flatMap((f) => parseCSV(fs.readFileSync(path.join(dir, f), 'utf8')));
  const wp = JSON.parse(fs.readFileSync(path.join(dir, wpFile), 'utf8'));
  const coast = JSON.parse(fs.readFileSync(path.join(dir, 'coast.json'), 'utf8'));
  // v1.7: Natural Earth urban areas (data/urban.json) travel with the coastline; the terrain rasterises them
  const urbanFile = path.join(dir, 'urban.json');
  if (fs.existsSync(urbanFile)) { const u = JSON.parse(fs.readFileSync(urbanFile, 'utf8')); coast.urban = { q: u.q, rings: u.rings, source: u.source }; }
  // v1.10: OpenStreetMap coastline for the Medan – Singapore corridor (data/coast-detail.json, tools/extract-coast-detail.mjs)
  const detailFile = path.join(dir, 'coast-detail.json');
  if (fs.existsSync(detailFile)) { const c = JSON.parse(fs.readFileSync(detailFile, 'utf8')); coast.detail = { q: c.q, bbox: c.bbox, lines: c.lines, open: c.open || [], source: c.source }; }
  // v1.14: outlines and levels of the lakes on the east sheet of the map (data/lakes-east.json, tools/lakes-east.mjs)
  const lakeFile = path.join(dir, 'lakes-east.json');
  if (fs.existsSync(lakeFile)) coast.lakes = JSON.parse(fs.readFileSync(lakeFile, 'utf8')).lakes;
  // v2.0: exact lake outlines on the west sheet (data/lakes-west.json, tools/lakes-west.mjs; src/lakes.js)
  const westFile = path.join(dir, 'lakes-west.json');
  if (fs.existsSync(westFile)) coast.lakesWest = JSON.parse(fs.readFileSync(westFile, 'utf8')).lakes;
  const apFile = path.join(dir, 'airports.json');
  const apData = fs.existsSync(apFile) ? JSON.parse(fs.readFileSync(apFile, 'utf8')).airports : {};
  // v1.11: routes added after the main waypoint file was locked (read-only) come from data/route_waypoints_extra.json
  // v1.14: a route in both is the extra file's (rebuilt since the main file was locked: CGK⇄YIA)
  const extraWp = path.join(dir, 'route_waypoints_extra.json');
  if (fs.existsSync(extraWp)) for (const r of JSON.parse(fs.readFileSync(extraWp, 'utf8')).routes) { const i = wp.routes.findIndex((q) => q.route_id === r.route_id); if (i < 0) wp.routes.push(r); else wp.routes[i] = r; }
  const byId = new Map(wp.routes.map((r) => [r.route_id, r]));
  const PH = ['SID / Initial Climb', 'Climb', 'Cruise', 'STAR / Descent', 'Final Approach'];
  const airports = {}, routes = [], warnings = [];
  const addAp = (iata, icao, name, city, lat, lon) => {
    let a = airports[iata];
    if (!a) {
      a = airports[iata] = { iata, icao, name, city, lat, lon, dep: 0, arr: 0 };
      const x = apData[iata];
      if (x) { // runway midpoint, elevation and the modelled runway
        Object.assign(a, { name: x.name || name, city: x.city || city, lat: x.lat, lon: x.lon, elevFt: x.elevation_ft,
          rwy: { idents: x.runway.idents, hdg: x.runway.heading_true, len: x.runway.length_m, wid: x.runway.width_m }, note: x.note || '',
          rwOther: (x.other_runways || []).map((r) => ({ idents: r.idents, le: r.le, he: r.he, len: r.length_m, wid: r.width_m })) });
      }
    }
    if (a.lat == null && lat != null) { a.lat = lat; a.lon = lon; }
    return a;
  };
  // v1.12: only city pairs that have an enroute file (data/procedures/enroute/NN_ORIG_DEST.json) keep their routes,
  // so route work can be tracked on that set; every airport stays in the world (scenarios, Route Map markers)
  const enrDir = path.join(dir, 'procedures', 'enroute');
  const pairs = fs.existsSync(enrDir) ? new Set(fs.readdirSync(enrDir).map((f) => /^\d+_([A-Z]{4})_([A-Z]{4})\.json$/.exec(f)).filter(Boolean).map((m) => `${m[1]}_${m[2]}`)) : null;
  const pruned = [];
  for (const c of rows) {
    const r = byId.get(c.route_id);
    const keep = !pairs || pairs.has(`${c.origin_icao}_${c.destination_icao}`);
    if (!keep) {
      pruned.push(c.route_id);
      if (r) { addAp(c.origin_iata, c.origin_icao, c.origin_airport, c.origin_city, r.waypoints[0]?.position.latitude, r.waypoints[0]?.position.longitude); const w = r.waypoints; addAp(c.destination_iata, c.destination_icao, c.destination_airport, c.destination_city, w[w.length - 1]?.position.latitude, w[w.length - 1]?.position.longitude); }
      continue;
    }
    if (!r) { warnings.push(`${c.route_id}: no waypoints in ${wpFile}`); continue; }
    const w = r.waypoints.slice().sort((a, b) => a.sequence - b.sequence);
    const first = w[0].position, last = w[w.length - 1].position;
    const o = addAp(c.origin_iata, c.origin_icao, c.origin_airport, c.origin_city, first.latitude, first.longitude);
    const d = addAp(c.destination_iata, c.destination_icao, c.destination_airport, c.destination_city, last.latitude, last.longitude);
    const daily = +c.daily_flights_avg || 0;
    o.dep += daily; d.arr += daily;
    routes.push({
      id: c.route_id, corridor: c.corridor, from: c.origin_iata, to: c.destination_iata,
      nm: +c.distance_nm, min: +c.est_flight_duration_min, daily, weekly: +c.weekly_flights_total || Math.round(daily * 7),
      airway: r.ats_airway || c.ats_airway, airlines: c.operating_airlines.split(';').map((s) => s.trim()).filter(Boolean),
      depRwy: r.departure_runway || '', arrRwy: r.arrival_runway || '', cruise: r.cruise_level || '', pathNm: r.path_nm || +c.distance_nm,
      routeString: r.route_string || '', src: r.source || null, af: r.approach_fixes || null,
      // [code, lat, lon, altFt, kt, speedType, phase index, description, airway ('' = route airway), flight-level text,
      //  verified (1 = real fix/navaid/airport, 0 = extrapolated)]
      wp: w.map((x) => [x.code, x.position.latitude, x.position.longitude, x.altitude_ft, x.recommended_airspeed_kts,
        (x.airspeed_type || '').startsWith('T') ? 'T' : 'I', Math.max(0, PH.indexOf(x.phase)), x.description, x.airway === (r.ats_airway || c.ats_airway) ? '' : x.airway, x.flight_level || '',
        x.verified === false ? 0 : 1]),
    });
  }
  // v1.14: an airport of data/airports.json without a route row yet (UPG) is in the world too (Airport scenario)
  for (const [iata, x] of Object.entries(apData)) if (!airports[iata]) addAp(iata, x.icao, x.name, x.city, x.lat, x.lon);
  if (pairs) for (const k of pairs) if (!routes.some((r) => `${airports[r.from].icao}_${airports[r.to].icao}` === k)) warnings.push(`enroute ${k}: no route row in the CSV`);
  for (const r of wp.routes) if (!rows.some((c) => c.route_id === r.route_id)) warnings.push(`${r.route_id}: waypoints but no row in ${csvFile}`);
  // fix codes that appear at more than one position (real fix names are unique)
  const seen = new Map();
  for (const r of routes) for (const p of r.wp) {
    const k = p[0], pos = [p[1], p[2]];
    if (!seen.has(k)) seen.set(k, []);
    const list = seen.get(k);
    if (!list.some((q) => Math.hypot(q.pos[0] - pos[0], q.pos[1] - pos[1]) < 0.05)) list.push({ pos, route: r.id });
  }
  const dupes = {};
  for (const [k, list] of seen) if (list.length > 1) dupes[k] = list.map((q) => [+q.pos[0].toFixed(3), +q.pos[1].toFixed(3), q.route]);
  return { source: { routes: csvFile, waypoints: wpFile, coast: coast.source, airports: fs.existsSync(apFile) ? 'airports.json' : '', method: wp.metadata && wp.metadata.method },
    phases: PH, airports, routes, dupes, coast, warnings, pruned };
}

export function writeRouteMapModule(out = 'src/gen/routemap-data.js') {
  const data = buildRouteMapData();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `// Generated by tools/routemap-data.mjs from data/ — do not edit.\nexport const ROUTEMAP = ${JSON.stringify(data)};\n`);
  return data;
}
