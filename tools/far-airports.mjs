// The three airports far outside the map, for Scenario Mode only (src/geo.js FAR): Beijing Daxing (PKX / ZBAD), Dubai
// (DXB / OMDB) and Bangkok Suvarnabhumi (BKK / VTBS). Specs for tools/osm-airports.mjs: runways, taxiways, stands and outlines
// from OpenStreetMap (ODbL), thresholds from OurAirports, buildings after Esri World Imagery and photographs from the ground.
// Every taxiway keeps its real name; widths are ESTIMATED (25 m, code F). Heights of the terminals are ESTIMATED where noted.
const all = (ids, type, lengthM = 900) => Object.fromEntries(ids.map((id) => [id, { type, lengthM }]));
const box = ([s0, s1, c0, c1]) => [[s0, c0], [s1, c0], [s1, c1], [s0, c1]];
import fs from 'node:fs';
import { KAI_TAK } from './kai-tak.mjs'; // the old Hong Kong airport, under a made-up name (LRK / VHLR)
export const FAR_SPECS = {
  VHLR: KAI_TAK,
  ZBAD: {
    v: 'v2.0', iata: 'PKX', name: 'Beijing Daxing International', frame: [[39.517906, 116.396111], [39.483929, 116.401474]], arp: [2360, -1190],
    runways: [
      { idents: ['17L', '35R'], c: 0, thr: [0, 3800], width: 60, lengthM: 3800, papi: { '17L': -1, '35R': -1 } },
      { idents: ['17R', '35L'], c: 760.3, thr: [0, 3800], width: 45, lengthM: 3800, papi: { '17R': -1, '35L': -1 } },
      { idents: ['19R', '01L'], c: -2378.8, thr: [2110, 5510], width: 60, lengthM: 3400, papi: { '19R': -1, '01L': -1 } },
      { idents: ['11L', '29R'], line: [[39.516701, 116.431], [39.5089, 116.473999]], width: 60, lengthM: 3800, papi: { '11L': -1, '29R': -1 } },
    ],
    rwSnap: 4, rwOver: 130, holdM: 107, adopt: true, bend: 15, minChord: 9, taxi: {}, taxiDef: { widthM: 25, surface: 'concrete' },
    desc: 'Beijing Daxing International: runways 17L/35R and 17R/35L west of the terminal, 01L/19R east of it, 11L/29R north-east at an angle of 63 degrees. The starfish terminal with five arms and the north wing in the middle, cargo west of the eastern runway and north. A Scenario Mode airport, off the map.',
    mapStands: { gap: 34, space: 105, remoteSpace: 700, bridges: true, info: (ref, s, c, P, near) => ({ term: near.d < 60 ? near.name : 'REMOTE', apron: near.d < 60 ? near.name : 'R' }) },
    lights: all(['17L', '35R', '17R', '35L', '19R', '01L', '11L', '29R'], 'cat2'), noHull: true, joinEnds: 45, weld: 2, ramp: 75, maxBlock: 90000, houseH: 6, wall: 'modern', noHouses: true,
    tower: { sc: [1920, -905], heightM: 81 }, complex: [[-2500, 7500, -7000, 2100]],
    blockAs: { 741308: { style: 'fp-carpark', height: 10, roof: { heightM: 10 } }, 741309: { style: 'fp-carpark', height: 10, roof: { heightM: 10 } }, 506047: { drop: true } }, // two car parks; the north wing is part of src/far-terminals.js
    osmBodies: [{ osm: 12731810, name: 'TERMINAL', style: 'ft-starfish', height: 25, tol: 0.8 }],
    buildings: [],
  },
  OMDB: {
    v: 'v2.0', iata: 'DXB', name: 'Dubai International', frame: [[25.25619506, 55.35831833], [25.23529969, 55.39600065]], arp: [2100, 100],
    runways: [
      { idents: ['12R', '30L'], c: 1, thr: [0, 4446], width: 60, lengthM: 4446, papi: {} },
      { idents: ['12L', '30R'], c: -382.4, thr: [-1613.3, 2736], width: 60, lengthM: 4349, papi: {} },
    ],
    rwSnap: 5, rwOver: 60, holdM: 107, adopt: true, bend: 15, minChord: 9, taxi: {}, taxiDef: { widthM: 25, surface: 'asphalt' },
    desc: 'Dubai International: two parallel runways, 12L/30R and 12R/30L, with displaced landing thresholds. Concourses A, B and C with Terminal 3 and Concourse D with Terminal 1 south-west of them, Terminal 2 and the cargo village to the north-east. A Scenario Mode airport, off the map.',
    mapStands: { gap: 34, space: 150, remoteSpace: 600, info: (ref, s, c, P, near) => ({ term: near.d < 60 ? near.name : 'REMOTE', apron: near.d < 60 ? near.name : 'R' }) },
    lights: all(['12L', '30R', '12R', '30L'], 'cat2'), noHull: true, joinEnds: 45, weld: 2, ramp: 165, maxBlock: 90000, maxHouses: 9000, houseH: 7, wall: 'modern',
    tower: { sc: [830, 380], heightM: 87 }, complex: [[-1700, 2800, -1300, -600], [2800, 5200, -700, 700], [-2300, -1500, -450, 760], [-1500, 2800, 180, 900], [-600, 1500, 900, 1250]],
    osmBodies: [
      { osm: 87185819, name: 'CONCOURSE B', style: 'ft-dxb', height: 26 }, { osm: 231888210, name: 'CONCOURSE A', style: 'ft-dxb', height: 26 },
      { osm: 10315513, name: 'CONCOURSE C', style: 'ft-dxbc', height: 20 }, { osm: 302538629, name: 'CONCOURSE D', style: 'ft-dxbd', height: 22 },
      { osm: 98425196, name: 'TERMINAL 1', style: 'ft-hall', height: 18 }, { osm: 98425234, name: 'TERMINAL 2', style: 'ft-hall', height: 14 }, { osm: 98425182, name: 'TERMINAL 3', style: 'ft-hall', height: 18 },
    ],
    buildings: [],
  },
  VTBS: {
    v: 'v2.0', iata: 'BKK', name: 'Suvarnabhumi', frame: [[13.671278, 100.734665], [13.703669, 100.743179]], arp: [1850, 900],
    runways: [
      { idents: ['02R', '20L'], c: 2.4, thr: [0, 3700], width: 60, lengthM: 3700, papi: { '02R': -1, '20L': -1 } },
      { idents: ['02L', '20R'], c: -403, thr: [-797, 3203], width: 60, lengthM: 4000, papi: { '02L': -1, '20R': -1 } },
      { idents: ['01', '19'], c: 2202.5, thr: [-1100, 2900], width: 60, lengthM: 4000, papi: { '01': -1, 19: -1 } },
    ],
    rwSnap: 7, rwOver: 60, holdM: 107, adopt: true, bend: 15, minChord: 9, taxi: {}, taxiDef: { widthM: 25, surface: 'asphalt' },
    desc: 'Suvarnabhumi, Bangkok: runways 02L/20R and 02R/20L west and 01/19 east of the terminals. The main terminal with its cross of seven barrel-vaulted concourses (A to G) to the north, the midfield satellite SAT-1 between the runways. A Scenario Mode airport, off the map.',
    mapStands: { gap: 34, space: 150, remoteSpace: 420, bridges: true, info: (ref, s, c, P, near) => ({ term: near.d < 60 ? near.name : 'REMOTE', apron: near.d < 60 ? near.name : 'R' }) },
    lights: { ...all(['01', '19', '02R', '20L'], 'cat2'), ...all(['02L', '20R'], 'cat1') }, noHull: true, joinEnds: 45, weld: 2, ramp: 165, maxBlock: 90000, houseH: 5, wall: 'modern',
    tower: { sc: [2870, 1080], heightM: 132 }, complex: [[-1500, 5600, -900, 2900]],
    blockAs: { 197050: { style: 'fp-carpark', height: 20, roof: { heightM: 20 } }, 197053: { style: 'fp-carpark', height: 20, roof: { heightM: 20 } } }, // the car parks north of the terminal
    osmBodies: [{ osm: 26071844, name: 'MAIN TERMINAL', style: 'ft-bkk', height: 25, tol: 0.6 }, { osm: 763466015, name: 'SAT-1', style: 'ft-sat', height: 22, tol: 0.6 }],
    buildings: [],
  },
  VHHH: {
    v: 'v2.0', iata: 'HKG', name: 'Hong Kong International', frame: [[22.3104, 113.8960037], [22.3215996, 113.9309998]], arp: [2100, 0],
    runways: [
      { idents: ['07C', '25C'], c: 0, thr: [0, 3800], width: 60, lengthM: 3800, papi: { '07C': -1, '25C': -1 } },
      { idents: ['07R', '25L'], line: [[22.2962, 113.898003], [22.307431, 113.932819]], width: 60, lengthM: 3800, papi: { '07R': -1, '25L': -1 } },
      { idents: ['07L', '25R'], line: [[22.321074, 113.880692], [22.332306, 113.915558]], width: 60, lengthM: 3800, papi: { '07L': -1, '25R': -1 } },
    ],
    rwSnap: 6, rwOver: 300, holdM: 107, adopt: true, bend: 15, minChord: 9, taxi: {}, taxiDef: { widthM: 25, surface: 'asphalt' },
    desc: 'Hong Kong International (Chek Lap Kok), on an island of new land north of Lantau: three parallel runways, 07L/25R, 07C/25C and 07R/25L. Terminal 1 with its Y of vaulted concourses and the midfield concourse between the centre and south runways, the cargo terminals south of 07R/25L, Lantau with its peaks of 900 m to the south. A Scenario Mode airport.',
    mapStands: { gap: 34, space: 150, remoteSpace: 420, bridges: true, info: (ref, s, c, P, near) => ({ term: near.d < 60 ? near.name : 'REMOTE', apron: near.d < 60 ? near.name : 'R' }) },
    lights: all(['07L', '25R', '07C', '25C', '07R', '25L'], 'cat2'), noHull: true, joinEnds: 45, weld: 2, ramp: 165, maxBlock: 120000, houseH: 6, wall: 'modern', noHouses: true, exactStands: true, shore: true,
    paved: JSON.parse(fs.readFileSync('data/airports/v2/VHHH.aprons.json', 'utf8')).map((sc, i) => ({ name: `APRON ${i + 1}`, sc })), // tools/far-aprons.mjs
    tower: { sc: [2480, 838], heightM: 86 }, complex: [],
    osmBodies: [
      { osm: 772085062, name: 'TERMINAL 1', style: 'ft-hkvault', height: 24, tol: 0.8 }, { osm: 155502514, name: 'T1 SATELLITE', style: 'ft-hkvault', height: 18, tol: 0.6 },
      { osm: 393009711, name: 'MIDFIELD CONCOURSE', style: 'ft-hkvault', height: 18, tol: 0.8 }, { osm: 1204348925, name: 'TERMINAL 2', style: 'ft-hkhall', height: 27, tol: 0.6 },
      { osm: 42876917, name: 'CARGO TERMINAL', style: 'ft-hkcargo', height: 42 }, { osm: 59048200, name: '', style: 'ft-hkcargo', height: 24 }, { osm: 59048556, name: '', style: 'ft-hkcargo', height: 36 },
      { osm: 59048574, name: '', style: 'ft-hkwave', height: 30 }, { osm: 390166187, name: '', style: 'ft-hkcargo', height: 38 }, { osm: 59153532, name: '', style: 'ft-hkwave', height: 22 },
      { osm: 114227165, name: '', style: 'ft-hkwave', height: 30 }, { osm: 114227170, name: '', style: 'ft-hkwave', height: 32 }, { osm: 280219253, name: '', style: 'ft-hkwave', height: 30 },
      { osm: 398541911, name: '', style: 'ft-hkglass', height: 26 }, { osm: 1204353064, name: '', style: 'ft-hkcargo', height: 55 },
    ],
    buildings: [],
  },
};
