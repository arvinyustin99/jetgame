// The airports far off the map (Beijing Daxing ZBAD, Dubai OMDB, Bangkok Suvarnabhumi VTBS): raw Overpass answers
// ("out body geom") → data/airports/osm/<ICAO>.osm.json.gz and <ICAO>.roads.json, the input of tools/osm-airports.mjs.
// Run: node tools/far-osm.mjs DIR   (DIR/ZBAD.json, DIR/OMDB.json, DIR/VTBS.json; © OpenStreetMap contributors, ODbL 1.0)
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const DIR = process.argv[2], CREDIT = 'OpenStreetMap contributors, ODbL 1.0; retrieved 2026-12-28 (Overpass API)';
// roads: only the ones with a purpose at the airport (box S, W, N, E): motorways, main roads and their links, the terminals' kerb roads
const AREA = {
  ZBAD: { houses: 0.05, roads: [39.465, 116.365, 39.552, 116.475], keep: /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/, service: [39.5085, 116.4005, 39.5215, 116.4215] },
  OMDB: { houses: 0.026, roads: [25.222, 55.325, 25.278, 55.415], keep: /^(motorway|trunk|primary|secondary)(_link)?$/ },
  VHHH: { houses: 0.05, roads: [22.283, 113.885, 22.33, 113.96], keep: /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/ },
  VTBS: { houses: 0.045, roads: [13.645, 100.71, 13.728, 100.79], keep: /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/ },
};
const r7 = (v) => Math.round(v * 1e7) / 1e7, pts = (g) => g.map((q) => [r7(q.lat), r7(q.lon)]);
const W1 = { motorway: 3.7, trunk: 3.6, primary: 3.5, secondary: 3.5, tertiary: 3.5 }, LANES = { motorway: 3, trunk: 3, primary: 3, secondary: 2, tertiary: 2 };
for (const [icao, A] of Object.entries(AREA)) {
  if (!fs.existsSync(path.join(DIR, `${icao}.json`))) continue;
  const E = JSON.parse(fs.readFileSync(path.join(DIR, `${icao}.json`), 'utf8')).elements;
  const ways = [], buildings = [], nodes = [], roads = [], rails = [], water = [];
  const inBox = (g, b) => g.some((q) => q.lat > b[0] && q.lat < b[2] && q.lon > b[1] && q.lon < b[3]);
  const rw = E.find((e) => e.tags?.aeroway === 'runway').geometry[0];
  for (const e of E) {
    const t = e.tags || {};
    if (e.type === 'node') { if (t.aeroway && t.aeroway !== 'holding_position') nodes.push({ id: e.id, aeroway: t.aeroway, ref: t.ref || t.name || '', nav: t.navigationaid, p: [r7(e.lat), r7(e.lon)] }); continue; }
    if (e.type === 'relation') {
      if (t.building || t.aeroway === 'terminal') {
        const outer = e.members.filter((m) => m.role === 'outer' && m.geometry), inner = e.members.filter((m) => m.role === 'inner' && m.geometry);
        if (outer.length === 1) buildings.push({ id: e.id, rel: true, building: t.building || 'yes', aeroway: t.aeroway, height: t.height, 'building:levels': t['building:levels'], name: t['name:en'] || t.name, p: pts(outer[0].geometry), inner: inner.map((m) => pts(m.geometry)) });
      }
      continue;
    }
    if (!e.geometry) continue;
    if (['runway', 'taxiway', 'taxilane', 'apron', 'parking_position', 'jet_bridge', 'terminal'].includes(t.aeroway)) {
      if (t.aeroway !== 'terminal') { ways.push({ id: e.id, ref: t.ref, name: t.ref ? undefined : t['name:en'] || t.name, aeroway: t.aeroway, surface: t.surface, width: t.width, p: pts(e.geometry), n: e.nodes }); continue; }
    }
    if (t.building || t.aeroway === 'terminal' || t.aeroway === 'hangar') {
      if (Math.abs(e.geometry[0].lat - rw.lat) > A.houses + 0.03) continue;
      buildings.push({ id: e.id, building: t.building, aeroway: t.aeroway, height: t.height, 'building:levels': t['building:levels'], name: t['name:en'] || t.name, p: pts(e.geometry) });
      continue;
    }
    if (t.natural === 'water' && e.geometry.length > 6) water.push({ id: e.id, p: pts(e.geometry) });
    if (t.highway) {
      const k = t.highway.replace('_link', ''), link = /_link$/.test(t.highway), srv = t.highway === 'service';
      if (!inBox(e.geometry, A.roads)) continue;
      if (!(A.keep.test(t.highway) || (srv && A.service && !t.service && inBox(e.geometry, A.service)))) continue;
      const lanes = +t.lanes || (link || srv ? 1 : LANES[k] || 2);
      roads.push({ name: (t['name:en'] || t.name || t.ref || '').toUpperCase(), widthM: Math.round(Math.max(6, lanes * (W1[k] || 3.5) + (link ? 2 : 1)) * 10) / 10, lanes, ...(t.oneway === 'yes' || link ? { oneway: true } : {}), ...(t.bridge && t.bridge !== 'no' ? { bridge: true } : {}), ...(t.tunnel && t.tunnel !== 'no' ? { tunnel: true } : {}), p: pts(e.geometry) });
    }
    if (/^(rail|light_rail|subway|monorail)$/.test(t.railway || '') && !t.service && inBox(e.geometry, A.roads)) rails.push({ name: t['name:en'] || t.name || '', ...(t.bridge ? { bridge: true } : {}), ...((t.tunnel && t.tunnel !== 'no') || t.railway === 'subway' && icao === 'ZBAD' ? { tunnel: true } : {}), p: pts(e.geometry) });
  }
  fs.writeFileSync(`data/airports/osm/${icao}.osm.json.gz`, zlib.gzipSync(JSON.stringify({ icao, credit: CREDIT, ways, buildings, nodes, water }), { level: 9 }));
  fs.writeFileSync(`data/airports/osm/${icao}.roads.json`, JSON.stringify({ credit: CREDIT, roads, rails }));
  console.log(icao, { ways: ways.length, buildings: buildings.length, nodes: nodes.length, roads: roads.length, rails: rails.length, water: water.length }, fs.statSync(`data/airports/osm/${icao}.osm.json.gz`).size, fs.statSync(`data/airports/osm/${icao}.roads.json`).size);
}
