// Builds the real-world route data used by the game and the Route Map:
//   data/airports.json                                   17 airports, the runway each one models
//   data/jakarta_sumatra_singapore_route_waypoints.json  corrected waypoints for the 46 routes
// Inputs: data/reference/ourairports_extract.json (OurAirports, public domain),
//         data/jakarta_sumatra_singapore_flight_routes.csv (popularity),
//         the fix list and route definitions below (sources noted per entry).
// The supplied waypoint file is kept as data/original/…original.json for reference.
// Run: node tools/real-routes.mjs
import fs from 'node:fs';

const D2R = Math.PI / 180, NMR = 3440.065;
const hav = (a, b) => { const la1 = a.lat * D2R, la2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R; const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dl / 2) ** 2; return 2 * NMR * Math.asin(Math.sqrt(h)); };
const brg = (a, b) => { const la1 = a.lat * D2R, la2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R; return (Math.atan2(Math.sin(dl) * Math.cos(la2), Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl)) / D2R + 360) % 360; };
const dest = (p, bDeg, nm) => { const d = nm / NMR, b = bDeg * D2R, la1 = p.lat * D2R, lo1 = p.lon * D2R; const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b)); const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2)); return { lat: +(la2 / D2R).toFixed(5), lon: +(lo2 / D2R).toFixed(5) }; };
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// ---------------------------------------------------------------- airports (runway modelled per airport)
// Runway positions/headings from OurAirports threshold coordinates; lengths checked against
// Wikipedia / SkyVector / Flight Plan Database where OurAirports was out of date.
const RUNWAYS = {
  CGK: { pick: '07R', city: 'Jakarta / Tangerang', note: 'Southern runway 07R/25L (terminals lie between the two main runways)' },
  HLP: { pick: '06', city: 'Jakarta', length_m: 3000, note: 'Runway 06/24, 3,000 m x 45 m; the painted threshold of 24 is displaced by about 200 m, the game lands on the full pavement (rebuilt from the map in v2.0)' },
  KNO: { pick: '05', city: 'Medan / Deli Serdang', length_m: 3750 },
  PLM: { pick: '11', city: 'Palembang', length_m: 3000, note: 'Extended to 3,000 m (Wikipedia, SkyVector)' },
  BTH: { pick: '04', city: 'Batam', length_m: 4025 },
  TKG: { pick: '14', city: 'Bandar Lampung' },
  PDG: { pick: '15', city: 'Padang / Padang Pariaman', length_m: 3000 },
  DJB: { pick: '13', city: 'Jambi', length_m: 2600 },
  PKU: { pick: '18', city: 'Pekanbaru', length_m: 2600, note: 'Extended to 2,600 m (Wikipedia)' },
  PGK: { pick: '16', city: 'Pangkalpinang', length_m: 2250 },
  BTJ: { pick: '17', city: 'Banda Aceh', length_m: 3000, note: 'Runway 17/35, 3,000 m x 45 m (rebuilt from the map in v2.0)' },
  BKS: { pick: '13', city: 'Bengkulu', length_m: 2250, hdg: 133.4, note: 'No threshold coordinates in OurAirports; runway centred on the airport reference point' },
  TJQ: { pick: '18', city: 'Tanjung Pandan', length_m: 2500 },
  DTB: { pick: '09', city: 'Siborong-Borong / Lake Toba', length_m: 2650, note: 'Runway 09/27, 2,650 m x 45 m (rebuilt from the map in v2.0)' },
  TNJ: { pick: '04', city: 'Tanjungpinang', length_m: 2256 },
  LLJ: { pick: '02', city: 'Lubuklinggau', length_m: 2220, le: [-3.29717, 102.9115], he: [-3.27817, 102.91767], note: 'Thresholds and 2,220 m length from SkyVector' },
  BDO: { pick: '11', city: 'Bandung', length_m: 2250, note: 'Runway 11/29, 2,250 m x 45 m at 2,436 ft; no parallel taxiway, so departures backtrack on the runway (added in v1.6)' },
  SIN: { pick: '02C', city: 'Singapore', length_m: 4000, note: 'Runway 02C/20C (terminals lie between 02L/20R and 02C/20C)' },
  // v1.7: Central Java, Yogyakarta and West Java (thresholds from the supplied charts / SkyVector, see ourairports_extract.json source_v17)
  YIA: { pick: '11', city: 'Kulon Progo / Yogyakarta', length_m: 3250, note: 'Runway 11/29, 3,250 m x 45 m; thresholds from the supplied AIP chart (added in v1.7)' },
  JOG: { pick: '09', city: 'Yogyakarta', length_m: 2200, note: 'Runway 09/27, 2,200 m x 45 m, joint civil / air force (added in v1.7)' },
  SOC: { pick: '08', city: 'Surakarta (Solo)', length_m: 2600, note: 'Runway 08/26, 2,600 m x 45 m (rebuilt from the map in v2.0)' },
  SRG: { pick: '13', city: 'Semarang', length_m: 2680, note: 'Runway 13/31, 2,680 m x 45 m (2,560 m usable for landing) (added in v1.7)' },
  PCB: { pick: '18', city: 'South Tangerang (Jakarta)', length_m: 2000, note: 'Runway 18/36 (183°/003°), 2,000 m x 45 m (added in v1.7)' },
  KJT: { pick: '14', city: 'Majalengka', length_m: 3000, note: 'Runway 14/32, 3,000 m x 60 m (added in v1.7)' },
  // v2.0: traced from the map and the owner's aerodrome charts (tools/osm-airports.mjs); no routes yet
  SUB: { pick: '10', city: 'Surabaya', length_m: 3000, note: 'Runway 10/28, 3,000 m x 45 m (added in v2.0)' },
  DPS: { pick: '09', city: 'Denpasar, Bali', length_m: 3000, note: 'Runway 09/27, 3,000 m x 45 m (added in v2.0)' },
  LOP: { pick: '13', city: 'Praya, Lombok', length_m: 3300, note: 'Runway 13/31, 3,300 m x 45 m (added in v2.0)' },
  // v2.0: AIP Malaysia (tools/osm-airports.mjs); no routes yet
  KUL: { pick: '14R', city: 'Sepang / Kuala Lumpur', length_m: 4000, note: 'Runways 14L/32R 4,019 m, 14R/32L 4,000 m, 15/33 3,960 m, all 60 m wide (added in v2.0)' },
  // v2.0: Nias, Sibolga and Sabang (tools/osm-airports.mjs): turboprop fields
  GNS: { pick: '09', city: 'Gunungsitoli, Nias', length_m: 2243, note: 'Runway 09/27, 2,243 m between the painted thresholds x 30 m (added in v2.0)' },
  FLZ: { pick: '12', city: 'Sibolga / Pinangsori', length_m: 2190, note: 'Runway 12/30, 2,190 m between the painted thresholds x 30 m (added in v2.0)' },
  SBG: { pick: '10', city: 'Sabang, Weh island', length_m: 1849, note: 'Runway 10/28, 1,849 m x 30 m (added in v2.0)' },
  // v1.14: Makassar Sultan Hasanuddin (WAAA): OurAirports thresholds; 13/31 is drawn as the second runway
  UPG: { pick: '03', city: 'Makassar / Maros', length_m: 3100, note: 'Runway 03/21, 3,100 m x 45 m; crossing runway 13/31, 2,500 m (added in v1.14)' },
  // v1.14: Penang International (WMKP): OurAirports thresholds (THR 04 within 33 m of the RWY 04 point of the WMKP waypoint table)
  PEN: { pick: '04', city: 'Penang / Bayan Lepas', length_m: 3352, note: 'Runway 04/22, 3,352 m x 45 m (added in v1.14)' },
  // v1.14 (twenty-seventh round): North Sulawesi (tools/sulut-airports.mjs: thresholds measured on Esri World Imagery / OSM)
  MDC: { pick: '18', city: 'Manado', length_m: 2650, note: 'Runway 18/36, 2,650 m x 45 m (added in v1.14)' },
  MNA: { pick: '18', city: 'Melonguane, Talaud', length_m: 1557, note: 'Runway 18/36, about 1,590 m of pavement x 30 m (painted thresholds displaced; the game lands on the pavement) (added in v1.14)' },
  NAH: { pick: '15', city: 'Tahuna, Sangihe', length_m: 1494, note: 'Runway 15/33, about 1,500 m x 30 m (added in v1.14)' },
  BRG: { pick: '02', city: 'Ondong, Siau', length_m: 1312, note: 'Runway 02/20, about 1,330 m of pavement x 30 m (1,410 m declared) (added in v1.14)' },
  IAX: { pick: '03', city: 'Miangas', length_m: 1362, note: 'Runway 03/21, 1,362 m between the thresholds x 30 m (added in v1.14)' },
};
const OA = JSON.parse(fs.readFileSync('data/reference/ourairports_extract.json', 'utf8')).airports;
const AIRPORTS = {};
for (const [iata, cfg] of Object.entries(RUNWAYS)) {
  const a = OA[iata];
  const rw = a.runways.find((r) => r.le === cfg.pick || r.he === cfg.pick) || a.runways[0];
  let le = cfg.le ? { lat: cfg.le[0], lon: cfg.le[1] } : rw.le_lat != null ? { lat: rw.le_lat, lon: rw.le_lon } : null;
  let he = cfg.he ? { lat: cfg.he[0], lon: cfg.he[1] } : rw.he_lat != null ? { lat: rw.he_lat, lon: rw.he_lon } : null;
  let hdg, mid;
  if (le && he) { hdg = brg(le, he); mid = { lat: (le.lat + he.lat) / 2, lon: (le.lon + he.lon) / 2 }; }
  else { hdg = cfg.hdg; mid = { lat: a.lat, lon: a.lon }; }
  const lengthM = cfg.length_m || Math.round(rw.length_ft * 0.3048);
  AIRPORTS[iata] = {
    iata, icao: a.gps_code || a.ourairports_ident, name: a.name.replace(/ \/ Roesmin.*$/, ''), city: cfg.city,
    lat: +mid.lat.toFixed(6), lon: +mid.lon.toFixed(6), elevation_ft: a.elevation_ft,
    runway: { idents: [rw.le, rw.he], heading_true: +hdg.toFixed(1), length_m: lengthM, width_m: Math.round((rw.width_ft || 148) * 0.3048) },
    note: cfg.note || '',
  };
}
// every other open runway at the airport (drawn in the game; the modelled runway above is the active one)
{
  const ALL = JSON.parse(fs.readFileSync('data/reference/ourairports_runways_all.json', 'utf8')).runways;
  for (const [iata, ap] of Object.entries(AIRPORTS)) {
    ap.other_runways = (ALL[iata] || []).filter((r) => !r.idents.includes(ap.runway.idents[0])).map((r) => ({
      idents: r.idents, le: r.le, he: r.he, length_m: Math.round(r.length_ft * 0.3048), width_m: Math.round((r.width_ft || 148) * 0.3048),
    }));
  }
}
AIRPORTS.DTB.elevation_ft = 4660; // Wikipedia (OurAirports 4,700)
AIRPORTS.TJQ.icao = 'WIKT'; AIRPORTS.DJB.icao = 'WIJJ'; AIRPORTS.PGK.icao = 'WIKK'; AIRPORTS.BKS.icao = 'WIGG'; AIRPORTS.PDG.icao = 'WIEE';

// ---------------------------------------------------------------- real fixes and navaids
// VOR/DME/NDB: OurAirports navaids (public domain) / Flight Plan Database navdata.
// 5-letter fixes: coordinates as listed by flightplandatabase.com route tables (navdata cycle used by that site).
const FIX = {
  OSNIS: [-0.601958, 100.671828], // v1.12 (second round): W22, = TMABY (WIEE.csv)
  ADJIS: [-6.409978, 106.953333], LUTKI: [-6.6295, 107.206389], DAGUM: [-6.797669, 107.275625], // v1.12 (second round): Bandung (WICC.csv)
  // Jakarta terminal area and southern Sumatra
  SIKAD: [-5.73861, 106.271], DOLTA: [-5.12614, 105.925], DOMIL: [-3.91892, 105.238], PAKAR: [-6.04843, 106.822], RATIH: [-5.92238, 107.006],
  BIKAL: [-4.87884, 106.468], BIDAK: [-4.04127, 106.032], TODAK: [-2.52186, 105.388], FIR07: [-0.20833, 104.407],
  ABASA: [-4.94775, 107.261], ALTAR: [-3.72177, 107.533], ATOSO: [-5.14791, 107.46711], AMBOY: [-4.13333, 108.167],
  BUNIK: [-4.86167, 106.623], BOSLO: [-3.625, 106.392], LEPAR: [-2.80133, 106.25], SADAI: [-2.41471, 106.184], KIRDA: [0.00245, 104.993],
  IBULA: [0.84333, 104.6], RUVIK: [1.23944, 104.342], RAMAL: [-5.17472, 106.76639], LUVAX: [-5.47333, 106.90167], RAMBU: [-5.71833, 106.898],
  PRIOK: [-5.9609, 106.89293], KMARO: [-2.95194, 104.86306], UBKEN: [-3.38, 105.24806], BORAS: [-3.61056, 105.52111],
  TUNDA: [-4.69733, 104.547], TALAM: [-2.5029, 102.141], TOLIT: [-4.91443, 104.475],
  // central / northern Sumatra
  KUALA: [-1.1438, 103.143], JATAM: [-1.07232, 102.894], MEDIA: [1.94494, 100.046], JILAT: [4.4088, 97.1896],
  PARDI: [-0.56667, 104.217], FIR11: [-0.26833, 104.155], REPOV: [0.27306, 104.05], REMES: [0.72833, 103.96], SAMKO: [1.09153, 103.882],
  AMVIL: [2.855, 100.088], SALAX: [2.20667, 101.56167], REKOP: [1.55167, 103.08917], TAROS: [0.7, 102.27], ASUNA: [0.99667, 103.165],
  LANGI: [2.26056, 98.9853], AEKGO: [1.38333, 99.45], JAMIS: [1.45329, 99.4268],
  // Singapore Changi SID / STAR / ILS 02C fixes (SQ952 decoded plan; AIP Singapore REPOV 2A STAR and ILS/DME RWY 02C chart)
  ELMIN: [1.43047, 104.028], POSUB: [1.45694, 104.13], DOKTA: [1.435, 104.178], DUMUP: [0.90833, 103.92111], LEPNA: [1.11333, 103.89417],
  LELON: [1.21209, 103.936], LASIN: [1.26056, 103.95611],
  // v1.7 Java: airway fixes as listed by flightplandatabase.com route tables (G461 KASAL–CA–PIALA, W13 KIMON–KIDET–MADIN,
  // W18 SPADA–ABILO, plans 97880 / 288450 / 807294 / 8483823 / 4002578 / 2983034 / 8052330)
  KASAL: [-6.54399, 107.94058], PIALA: [-6.79036, 109.13682], KIMON: [-6.21259, 107.973], KIDET: [-6.30083, 109.327], MADIN: [-6.29833, 110.383],
  LASEM: [-6.61833, 111.615], SPADA: [-5.67825, 107.911], ABILO: [-5.29667, 109.048],
  // v1.14 Yogyakarta International (WAHI) terminal fixes: the AIP coordinates of the AirNav export (data/procedures/airnav/WAHI.csv;
  // v1.7 had estimated them). AGUSA (= VASRI), RINCH (= RINOH) and HK401 / HK402 / HK501 / HK502 are derived: see that file's References.
  NASWA: [-8.057861, 110.096083], MATUR: [-8.357056, 110.235417], ROVIN: [-8.135056, 109.863389], BRAMA: [-8.123889, 109.587222], BETHA: [-8.253361, 109.552722], RINCH: [-8.307750, 109.756528],
  PROGO: [-9.027222, 110.766667], PAWON: [-7.983556, 109.845833], SERMO: [-8.045333, 109.782778], SUWUN: [-8.438528, 110.069528], WAHYU: [-8.288333, 109.995139], AUDIA: [-7.894944, 109.971056],
  AGUSA: [-7.761333, 109.977111], VEREL: [-7.650222, 109.875472], NOPEM: [-7.526111, 109.805306], AFNOP: [-7.453194, 109.764083], PIRGO: [-7.275417, 109.479750], GUDEG: [-8.203889, 109.989806],
  BOTAX: [-8.122139, 110.007917], ASIAM: [-8.050250, 109.964861], KATON: [-7.935694, 109.896250], DEHEN: [-8.019722, 110.134639], AGABE: [-8.025167, 109.906750], ABDEG: [-8.176806, 109.866722],
  HK502: [-7.943757, 110.162791], HK501: [-7.933354, 110.134225], HK402: [-7.857265, 109.925479], HK401: [-7.877252, 109.980284],
  PUSPA: [-5.973956, 106.816786], // v1.14: WIII.csv
  // v1.14 Jakarta ⇄ Makassar (WAAA): W52 / W13 fixes from flightplandatabase.com plans 4262508 / 4294499 (SIPUT, SOLOM, GUANO, CUCUT),
  // the WAAA terminal fixes from data/procedures/airnav/WAAA.csv, GETES from WIII.csv
  SIPUT: [-6.28333, 112.583], SOLOM: [-5.84, 115.063], GUANO: [-5.63014, 116.543], CUCUT: [-6.295, 111.1], GETES: [-6.124444, 108.152778],
  OVINA: [-5.525994, 117.067878], NAZUL: [-5.397306, 118.094], EMYRE: [-5.295, 118.909083], BADOK: [-5.292944, 119.428333],
  AULIA: [-4.958194, 119.558694], LUHAK: [-4.937694, 118.743194], PONGE: [-5.137, 117.8625], TABIS: [-5.193742, 117.025583],
  // v1.14 Singapore ⇄ Makassar (M774 / L504 / W35): OBDOS, ENPIN from the Pontianak AirNav export (data/procedures/airnav/WIOO.csv),
  // GURNI from WAAA.csv, BAVUS / TEPEV (= EBONY) / IKAGO from flightplandatabase.com plans 9248062 / 7323086
  OBDOS: [0.4175, 106.930833], BAVUS: [0.0, 109.0], TEPEV: [-0.90833, 110.70333], ENPIN: [-1.467931, 111.590325], GURNI: [-3.980014, 117.252264],
  IKAGO: [0.63778, 105.49194],
  // v1.14 Penang (WMKP) routes: R325 / A457 / A464 / N633 fixes from flightplandatabase.com plans 9253511, 9212089, 9196813,
  // 9008873, 1200051, 5577581, 1421266, 8118037 (the enroute files 17-20 carry them); MADUM, GORVU from WMKP.csv; GOTLA from
  // WIMM.csv; MASBO, LELIB, TEBUN, ARAMA from WSSS.csv; BAVAL as data/procedures/enroute/05_WIII_WIMM.json
  REDUK: [2.3325, 103.083], LATUK: [2.92117, 102.563], ANSOM: [4.07333, 101.539], TEPUS: [4.17033, 100.75917], SUKAT: [3.59033, 101.02],
  BILIK: [3.34533, 101.1275], AGOSA: [3.14467, 101.22033], RUMID: [2.33833, 101.607], DAKUS: [3.80383, 101.317], GUNIP: [4.498, 99.5305],
  MADUM: [4.9692, 99.9706], GORVU: [4.82396, 100.47414], GOTLA: [4.29139, 99.33222], MASBO: [2.04667, 102.88083], LELIB: [1.45806, 103.41389],
  TEBUN: [1.24861, 103.26583], ARAMA: [1.615, 103.12], BAVAL: [0.755, 104.045],
  // v1.14 (twenty-seventh round) Manado (WAMM.csv, the AirNav export: real fixes) and the North Sulawesi island airports
  // (WAMN / WAMH / WAMO / WAMS.csv: FICTIONAL, the supplied imaginary waypoints; SU341 moved onto the Siau RWY 02 final)
  RISTA: [3.1372222, 125.1425], RUMUL: [2.7333333, 125.1297222], VIKOP: [2.4780556, 125.1786111], GUPKA: [2.0136111, 125.1069444],
  SAVDA: [2.0536111, 125.5044444], PUPAG: [1.8883333, 125.0077778], ALGIV: [1.8377778, 124.9652778], PALVI: [1.7011389, 124.9040833],
  MN361: [4.053333, 126.671667], MN362: [4.141667, 126.635], KARAK: [4.266667, 126.575], TALAU: [4.423333, 126.466667], MELOS: [4.6, 126.333333],
  SANGI: [3.8, 126.25], MN184: [3.941667, 126.408333], MN183: [4.103333, 126.53], MN182: [4.163333, 126.648333], MN181: [4.09, 126.6725],
  NH151: [3.636667, 125.556667], NH152: [3.55, 125.608333], MAROR: [3.425, 125.633333], KALON: [3.266667, 125.575], TAHUN: [3.083333, 125.5],
  AWU1B: [3.1, 125.8], NH334: [3.275, 125.72], NH333: [3.446667, 125.648333], NH332: [3.54, 125.601667], NH331: [3.613333, 125.563333],
  SU161: [2.601667, 125.424983], SU162: [2.516667, 125.448309], TAGUL: [2.391667, 125.45], BIARO: [2.233333, 125.375], KARAQ: [2.066667, 125.3],
  SITAR: [2.133333, 125.666667], SU344: [2.205, 125.375], SU343: [2.33, 125.3073], SU342: [2.5022, 125.37], SU341: [2.5649, 125.3929],
  MS211: [5.513333, 126.551667], MS212: [5.416667, 126.503333], NORTH: [5.275, 126.466667], NANSA: [5.1, 126.441667], MNGAS: [4.9, 126.416667],
  BORDR: [4.966667, 126.266667], MS034: [5.136667, 126.358333], MS033: [5.3, 126.44], MS032: [5.408333, 126.496667], MS031: [5.49, 126.54],
  // Singapore departures towards Medan (SQ990)
  DOGRA: [1.09033, 104.23967], AGROT: [1.01883, 103.96883], ADMIM: [0.95917, 103.50917], MIBEL: [1.3975, 102.13783], AKPAG: [2.35617, 100.5305],
  BUHIT: [2.57917, 100.15667], MOZES: [2.71383, 99.93117], LAWAS: [3.25133, 99.51533], ELMOM: [3.52783, 99.33533], SUNTO: [3.69033, 99.17617], HORAS: [3.81867, 99.05033],
};
const NAV = {
  PLB: [-2.87859, 104.653, 'Palembang VOR/DME'], JMB: [-1.63601, 103.645, 'Jambi VOR/DME'], PKU: [0.42558, 101.442, 'Pekanbaru VOR/DME'],
  MDN: [3.50455, 98.6077, 'Medan VOR/DME'], BAC: [5.52263, 95.4222, 'Banda Aceh VOR/DME'], TKG: [-5.26034, 105.194, 'Bandar Lampung VOR/DME'],
  MKB: [-0.787, 100.278, 'Minangkabau VOR/DME'], BKL: [-3.86051, 102.333, 'Bengkulu VOR/DME'], BTM: [1.13688, 104.133, 'Batam VOR/DME'],
  TPG: [0.90354, 104.515, 'Tanjung Pinang VOR/DME'], PKP: [-2.15681, 106.14, 'Pangkal Pinang VOR/DME'], TPN: [-2.72454, 107.753, 'Tanjung Pandan VOR/DME'],
  NE: [-0.483, 104.576, 'NE NDB'], AD: [-0.34917, 102.335, 'Rengat NDB'], DKI: [-5.96119, 107.036, 'Jakarta VOR/DME'], HLM: [-6.27194, 106.887, 'Halim VOR/DME'],
  VTK: [1.41539, 104.022, 'Tekong VOR/DME'], CKG: [-6.18789, 106.53, 'Cengkareng VOR/DME'],
  // v1.7 Java navaids (flightplandatabase.com plans 97880, 1947935, 807351, 8483823, 8052330)
  CA: [-6.69798, 108.55976, 'Cirebon NDB'], CLP: [-7.64467, 109.036, 'Cilacap VOR/DME'], BND: [-6.88208, 107.512, 'Bandung VOR/DME'],
  IMU: [-6.3042, 108.339, 'Indramayu VOR/DME'], BA: [-6.99264, 111.419, 'Blora NDB'],
  PNK: [-0.07916, 109.375, 'Pontianak VOR/DME'], BDM: [-3.4368, 114.731, 'Banjarmasin VOR/DME'], // v1.14: W35 / L504 (flightplandatabase.com plan 9248062)
  ANY: [-6.97469, 110.38, 'Semarang VOR/DME'], // v1.14: G461 / W52 (flightplandatabase.com plan 4262508)
  // v1.14 Penang routes (flightplandatabase.com plans 9253511, 1421266, 5577581)
  SJ: [1.22267, 103.854, 'Sinjon NDB'], VJB: [1.66383, 103.66083, 'Johor Bahru VOR/DME'], VKL: [2.7245, 101.738, 'Kuala Lumpur VOR/DME'],
  VBA: [3.32483, 101.457, 'Batu Arang VOR/DME'], VIH: [4.573, 101.094, 'Ipoh VOR/DME'],
};
const FPDB = (id, kind) => ({ kind, ref: `https://flightplandatabase.com/plan/${id}` });
const SRC = {
  REAL_SQ955: { kind: 'real flight SQ955 (decoded)', ref: 'https://flightplandatabase.com/plan/1589550' },
  REAL_SQ952: { kind: 'real flight SQ952 (decoded)', ref: 'https://flightplandatabase.com/plan/1589269' },
  REAL_SQ990: { kind: 'real flight SQ990 (decoded)', ref: 'https://flightplandatabase.com/plan/5941812' },
  REAL_QG885: { kind: 'real flight QG885 (decoded)', ref: 'https://flightplandatabase.com/plan/4693200' },
};

// ---------------------------------------------------------------- route definitions (directed)
// via: fixes after departure / before arrival (terminal fixes within ~12 NM are added automatically).
// Notes say what was extrapolated where no published routing was found.
// opt.sid: real departure fixes (replace the extrapolated departure fix); opt.star: real arrival fixes, the last one
// on the final approach course (replaces the extrapolated 12 NM fix); opt.finals: real approach fixes that rename
// and move the matching final approach boxes ({ boxNm: [code, nm from threshold] }).
const R = (via, airway, src, note = '', opt = {}) => ({ via, airway, src, note, ...opt });
const ROUTES = {
  'CGK-KNO': R(['DOLTA', 'DOMIL', 'PLB', 'JATAM', 'PKU', 'MDN'], 'G579 / A585', FPDB(1250159, 'airway route (generated)')),
  'KNO-CGK': R(['MDN', 'PKU', 'JATAM', 'PLB', 'DOMIL', 'DOLTA'], 'A585 / G579', FPDB(4264744, 'airway route (generated)')),
  'CGK-PLM': R(['DOLTA', 'DOMIL'], 'G579', FPDB(4337610, 'airway route (generated)')),
  'PLM-CGK': R(['UBKEN', 'BORAS', 'BUNIK', 'RAMAL', 'LUVAX', 'RAMBU', 'PRIOK'], 'B470 (arrival via PRIOK)', SRC.REAL_QG885),
  'CGK-BTH': R(['BIKAL', 'BIDAK', 'TODAK', 'NE'], 'B469', { kind: 'airway route (generated)', ref: 'https://flightplandatabase.com/popular?page=882' }),
  'BTH-CGK': R(['NE', 'TODAK', 'BIDAK', 'BIKAL'], 'B469', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4262783' }, 'B469 flown in reverse'),
  'CGK-TKG': R(['SIKAD', 'TKG'], 'W11', FPDB(4294445, 'airway route (generated)'), 'SIKAD added from the real Jakarta departures (SQ955)'),
  'TKG-CGK': R(['SIKAD'], 'W11', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4294445' }, 'Reverse of the TKG departure track'),
  'CGK-PDG': R(['TKG', 'TUNDA', 'TALAM', 'MKB'], 'W11', FPDB(7664433, 'airway route (generated)')),
  'PDG-CGK': R(['TALAM', 'TUNDA', 'TKG'], 'W11', FPDB(2104270, 'airway route (generated)')),
  'CGK-DJB': R(['DOLTA', 'DOMIL', 'PLB'], 'G579', FPDB(4263349, 'airway route (generated)')),
  'DJB-CGK': R(['PLB', 'DOMIL', 'DOLTA'], 'G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4263349' }, 'G579 flown in reverse'),
  'CGK-PKU': R(['DOLTA', 'DOMIL', 'PLB', 'JMB', 'KUALA', 'AD'], 'G579 / W12', FPDB(4263579, 'airway route (generated)')),
  'PKU-CGK': R(['AD', 'KUALA', 'JMB', 'PLB', 'DOMIL', 'DOLTA'], 'W12 / G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4263579' }, 'W12 / G579 flown in reverse'),
  'CGK-PGK': R(['BUNIK', 'BOSLO'], 'B470', FPDB(8472544, 'airway route (generated)')),
  'PGK-CGK': R(['BOSLO', 'BUNIK', 'RATIH'], 'B470', SRC.REAL_SQ952, 'Tail of the real SQ952 arrival into Jakarta'),
  'CGK-BTJ': R(['DOLTA', 'DOMIL', 'PLB', 'JMB', 'KUALA', 'AD', 'PKU', 'MEDIA', 'MDN', 'JILAT', 'BAC'], 'W12', FPDB(4850016, 'real flight route (decoded)')),
  'BTJ-CGK': R(['BAC', 'JILAT', 'MDN', 'MEDIA', 'PKU', 'AD', 'KUALA', 'JMB', 'PLB', 'DOMIL', 'DOLTA'], 'W12', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4850016' }, 'W12 flown in reverse'),
  'CGK-BKS': R(['TKG', 'TOLIT', 'BKL'], 'M766', FPDB(4954012, 'airway route (generated)')),
  'BKS-CGK': R(['TOLIT', 'TKG'], 'M766', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4954012' }, 'M766 flown in reverse'),
  'CGK-TJQ': R(['ABASA', 'ALTAR'], 'W14', FPDB(4981746, 'airway route (generated)')),
  'TJQ-CGK': R(['AMBOY', 'ATOSO'], 'P648', { kind: 'airway route (generated)', ref: 'https://flightplandatabase.com/u/ANZ175/plans' }),
  'CGK-DTB': R(['DOLTA', 'DOMIL', 'PLB', 'JATAM', 'PKU', 'MEDIA'], 'G579 / A585 / W12', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4850016' }, 'Jakarta–Medan airways to MEDIA, then direct Silangit'),
  'DTB-CGK': R(['MEDIA', 'PKU', 'JATAM', 'PLB', 'DOMIL', 'DOLTA'], 'W12 / A585 / G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4264744' }, 'Direct MEDIA, then the Medan–Jakarta airways'),
  'CGK-TNJ': R(['BIKAL', 'BIDAK', 'TODAK', 'NE', 'TPG'], 'B469 / W24', FPDB(1700552, 'airway route (generated)')),
  'TNJ-CGK': R(['KIRDA', 'PKP', 'BOSLO', 'BUNIK'], 'W26 / B470', FPDB(2328733, 'airway route (generated)'), 'Singapore–Jakarta W26/B470 airways joined at KIRDA'),
  'CGK-LLJ': R(['TKG', 'TOLIT'], 'M766', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4954012' }, 'M766 to TOLIT, then direct Lubuklinggau (SLP VOR)'),
  'LLJ-CGK': R(['TOLIT', 'TKG'], 'M766', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4954012' }, 'Direct TOLIT, then M766'),
  'HLP-PLM': R(['DOLTA', 'DOMIL'], 'G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4337610' }, 'Halim departure joining G579 at DOLTA'),
  'PLM-HLP': R(['UBKEN', 'BORAS', 'BUNIK', 'RAMAL', 'LUVAX'], 'B470', SRC.REAL_QG885, 'Real QG885 path, then Halim arrival'),
  'HLP-PKU': R(['DOLTA', 'DOMIL', 'PLB', 'JMB', 'KUALA', 'AD'], 'G579 / W12', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4263579' }, 'Halim departure joining G579 at DOLTA'),
  'PKU-HLP': R(['AD', 'KUALA', 'JMB', 'PLB', 'DOMIL', 'DOLTA'], 'W12 / G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4263579' }, 'W12 / G579 flown in reverse'),
  'CGK-SIN': R(['SIKAD', 'DOLTA', 'DOMIL', 'PLB', 'PARDI', 'FIR11', 'REPOV', 'REMES'], 'G579', SRC.REAL_SQ955,
    'Detailed (v1.6): CKG departure, REPOV 2A STAR (DUMUP, SAMKO) and the ILS/DME 02C fixes LEPNA, LELON (7.8 DME), LASIN (FAF 4.6 DME) from AIP Singapore',
    { sid: ['CKG'], star: ['DUMUP', 'SAMKO', 'LEPNA'], finals: { 8: ['LELON', 7.8], 4: ['LASIN', 4.6] } }),
  'SIN-CGK': R(['RUVIK', 'IBULA', 'KIRDA', 'SADAI', 'LEPAR', 'BOSLO', 'BUNIK'], 'W26 / B470', SRC.REAL_SQ952,
    'Detailed (v1.6): SID ELMIN, POSUB, DOKTA and arrival RATIH, DKI, PAKAR as in the decoded SQ952 plan',
    { sid: ['ELMIN', 'POSUB', 'DOKTA'], star: ['RATIH', 'DKI', 'PAKAR'] }),
  // Bandung (added in v1.6): modelled on the real airways used by the neighbouring Jakarta routes
  'BDO-SIN': R(['RATIH', 'BUNIK', 'BOSLO', 'LEPAR', 'SADAI', 'KIRDA', 'IBULA', 'RUVIK'], 'B470', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1589269' }, 'B470 northbound, the SQ952 airway flown in reverse from the Jakarta TMA'),
  'SIN-BDO': R(['RUVIK', 'IBULA', 'KIRDA', 'SADAI', 'LEPAR', 'BOSLO', 'BUNIK', 'RATIH'], 'B470', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1589269' }, 'SQ952 airway to RATIH, then direct Bandung', { sid: ['ELMIN', 'POSUB', 'DOKTA'] }),
  'BDO-KNO': R(['DOLTA', 'DOMIL', 'PLB', 'JATAM', 'PKU', 'MDN'], 'G579 / A585', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4041098' }, 'Direct DOLTA, then G579 / A585 as Jakarta–Medan'),
  'KNO-BDO': R(['MDN', 'PKU', 'JATAM', 'PLB', 'DOMIL', 'DOLTA'], 'A585 / G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4264744' }, 'A585 / G579 as Medan–Jakarta, then direct Bandung'),
  'BDO-BTH': R(['RATIH', 'BUNIK', 'BOSLO', 'LEPAR', 'SADAI', 'KIRDA', 'IBULA'], 'B470', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1589269' }, 'B470 northbound to IBULA, then Batam'),
  'BTH-BDO': R(['IBULA', 'KIRDA', 'SADAI', 'LEPAR', 'BOSLO', 'BUNIK', 'RATIH'], 'B470', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1589269' }, 'B470 southbound to RATIH, then direct Bandung'),
  'KNO-SIN': R(['AMVIL', 'SALAX', 'REKOP'], 'N563 / A576', FPDB(4265903, 'airway route (generated)')),
  'SIN-KNO': R(['DOGRA', 'ADMIM', 'ASUNA', 'MIBEL', 'AKPAG', 'BUHIT', 'MOZES', 'LAWAS', 'ELMOM', 'SUNTO'], 'R469 / direct', SRC.REAL_SQ990, 'Radar-vector loop near MOZES removed'),
  'PKU-SIN': R(['TAROS', 'ASUNA'], 'R469', FPDB(4400909, 'airway route (generated)')),
  'SIN-PKU': R(['ASUNA', 'TAROS'], 'R469', FPDB(4978054, 'airway route (generated)')),
  'PLM-SIN': R(['PARDI', 'FIR11', 'REPOV', 'REMES', 'SAMKO'], 'G579', { kind: 'airway route (from real SQ955)', ref: 'https://flightplandatabase.com/plan/1589550' }, 'G579 north of Palembang as flown by SQ955'),
  'SIN-PLM': R(['REMES', 'REPOV', 'FIR11', 'PARDI'], 'G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1589550' }, 'G579 flown in reverse'),
  'PDG-SIN': R(['PKU', 'TAROS', 'ASUNA'], 'direct / R469', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4400909' }, 'Direct Pekanbaru VOR, then R469 into Singapore'),
  'SIN-PDG': R(['ASUNA', 'TAROS', 'PKU'], 'R469 / direct', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4978054' }, 'R469 to Pekanbaru, then direct Minangkabau'),
  // v1.11: Medan ⇄ Pekanbaru (data/procedures enroute 02: the charted SID/STAR route replaces this in the game)
  'KNO-PKU': R(['MEDIA'], 'W12', { kind: 'extrapolated', ref: 'data/procedures/enroute/02_WIMM_WIBB.json' }, 'Direct MEDIA, then Pekanbaru'),
  'PKU-KNO': R(['MEDIA'], 'W12', { kind: 'extrapolated', ref: 'data/procedures/enroute/02_WIBB_WIMM.json' }, 'Direct MEDIA, then Kualanamu'),
  // v1.12 (second round): Padang ⇄ Medan and Padang ⇄ Pekanbaru (data/procedures enroute 06 and 08: the charted SID/STAR route replaces this in the game)
  'KNO-PDG': R(['JAMIS'], 'direct', { kind: 'extrapolated', ref: 'data/procedures/enroute/06_WIMM_WIEE.json' }, 'Direct JAMIS, then the JAMIS arrival into Minangkabau'),
  'PDG-KNO': R(['JAMIS'], 'direct', { kind: 'extrapolated', ref: 'data/procedures/enroute/06_WIEE_WIMM.json' }, 'Departure to JAMIS, then direct Kualanamu'),
  'PKU-PDG': R(['OSNIS'], 'W22', { kind: 'extrapolated', ref: 'data/procedures/enroute/08_WIBB_WIEE.json' }, 'Across the Bukit Barisan to OSNIS (TMABY), then the TMABY arrival', { prop: true }),
  'PDG-PKU': R(['OSNIS'], 'W22', { kind: 'extrapolated', ref: 'data/procedures/enroute/08_WIEE_WIBB.json' }, 'Departure over the Bukit Barisan to OSNIS (TMABY), then Pekanbaru', { prop: true }),
  // v1.12 (second round): Jakarta ⇄ Bandung (data/procedures enroute 11: the charted SID/STAR route replaces this in the game)
  'CGK-BDO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/11_WIII_WICC.json' }, 'Straight from runway 07R or 25L to the runway 11 final, for turboprops (fixes fictional)', { prop: true }),
  'BDO-CGK': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/11_WICC_WIII.json' }, 'Straight from runway 29 to the runway 25L final, for turboprops (fixes fictional)', { prop: true }),
  'HLP-BDO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/55_WIHH_WICC.json' }, 'Straight from Halim to the final at Bandung, for turboprops (some fixes fictional)', { prop: true }),
  'BDO-HLP': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/55_WICC_WIHH.json' }, 'Straight from Bandung to the final at Halim, for turboprops (some fixes fictional)', { prop: true }),
  // ------------------------------------------------ v1.7: Central Java, Yogyakarta, West Java (modelled routes, data/extra_flight_routes.csv)
  // Airways from flightplandatabase.com plans: W17 BND–CLP (WAHH–WIII 1947935, WILL–WAHI 3153429), G461 KASAL–CA–PIALA (WARS–WIII 97880,
  // WIII–WARQ 807294), W13 DKI–KIMON–IMU–KIDET (8483823), PIALA–WICA (2983034). YIA / KJT procedure fixes: positions estimated (see FIX).
  // v1.14: rebuilt from data/procedures enroute 09 and the WAHI airchart (the charted SID/STAR route replaces this in the game)
  'CGK-YIA': R(['PUSPA', 'LUTKI', 'DAGUM', 'CLP'], 'direct', { kind: 'extrapolated', ref: 'data/procedures/enroute/09_WIII_WAHI.json' }, 'PW 2A (runway 07L) or PW 2C (25L), Bandung and Cilacap VORs, then the CLP 1A arrival over the sea to RWY 29',
    { star: ['AGUSA', 'AGABE', 'ABDEG', 'GUDEG', 'BOTAX', 'DEHEN', 'HK502'], finals: { 4: ['HK501', 4.0] } }),
  'YIA-CGK': R(['CLP', 'DAGUM', 'ADJIS'], 'direct', { kind: 'extrapolated', ref: 'data/procedures/enroute/09_WAHI_WIII.json' }, 'RWY 29 departure CLP 2A (PAWON SERMO BRAMA) to Cilacap VOR, then Indramayu VOR (IMU) and the Soekarno-Hatta arrival to RWY 25L or 06',
    { sid: ['PAWON', 'SERMO', 'BRAMA'] }),
  // v1.14: Jakarta ⇄ Makassar (data/procedures enroute 12: the charted SID/STAR route replaces this in the game)
  'CGK-UPG': R(['KASAL', 'CA', 'PIALA', 'ANY', 'LASEM', 'SIPUT', 'SOLOM', 'GUANO'], 'G461 / W52', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/12_WIII_WAAA.json' },
    'CA 2B (runway 07R) or CA 2C (25L), G461 to Semarang VOR, W52 along the Java Sea, then the OVINA 1C arrival NAZUL EMYRE BADOK to RWY 03 (flightplandatabase.com plan 4262508)', { star: ['OVINA', 'NAZUL', 'EMYRE', 'BADOK'] }),
  'UPG-CGK': R(['GUANO', 'SOLOM', 'SIPUT', 'CUCUT', 'MADIN', 'KIDET', 'IMU', 'GETES'], 'W52 / W13 / M766', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/12_WAAA_WIII.json' },
    'RWY 03 departure TABIS 1A (AULIA LUHAK PONGE TABIS), W52 to SIPUT, W13 / M766 to Indramayu VOR, then the Soekarno-Hatta arrival to RWY 25L or 06 (flightplandatabase.com plan 4294499)',
    { sid: ['AULIA', 'LUHAK', 'PONGE', 'TABIS'] }),
  // v1.14: Singapore ⇄ Makassar (data/procedures enroute 16, two routes each way: the charted SID/STAR route replaces this in the game)
  'SIN-UPG': R(['TPG', 'OBDOS', 'BAVUS', 'PNK', 'TEPEV', 'ENPIN', 'BDM'], 'M774 / L504 / W35', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/16_WSSS_WAAA.json' },
    'ANITO departure to Tanjung Pinang, M774, L504 over Pontianak, W35 over Banjarmasin, then the GURNI 1C arrival to RWY 03 (flightplandatabase.com plan 9248062)', { star: ['GURNI', 'EMYRE', 'BADOK'] }),
  'UPG-SIN': R(['BDM', 'ENPIN', 'TEPEV', 'PNK', 'BAVUS', 'OBDOS', 'IKAGO'], 'W35 / L504 / M774', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/16_WAAA_WSSS.json' },
    'RWY 03 departure GURNI 1A, W35 over Banjarmasin and Pontianak, L504 to OBDOS, then the REPOV arrival (flightplandatabase.com plans 9230944, 7323086)', { sid: ['AULIA', 'GURNI'], star: ['REPOV', 'REMES', 'SAMKO'] }),
  // v1.14: Medan ⇄ Yogyakarta International (data/procedures enroute 13, two routes each way: the charted SID/STAR route replaces this in the game)
  'KNO-YIA': R(['MEDIA', 'PKU', 'JATAM', 'PLB', 'DOMIL', 'DOLTA', 'LUTKI', 'DAGUM', 'CLP'], 'A585 / G579 / W17', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/13_WIMM_WAHI.json' },
    'A585 / G579 as Medan–Jakarta, west of the Jakarta terminal area to Cilacap VOR, then the CLP 1A arrival to RWY 29 (flightplandatabase.com plan 9228897)',
    { star: ['AGUSA', 'AGABE', 'ABDEG', 'GUDEG', 'BOTAX', 'DEHEN', 'HK502'], finals: { 4: ['HK501', 4.0] } }),
  'YIA-KNO': R(['CLP', 'DAGUM', 'ADJIS', 'DOLTA', 'DOMIL', 'PLB', 'JATAM', 'PKU', 'MEDIA'], 'W17 / G579 / A585', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/13_WAHI_WIMM.json' },
    'RWY 29 departure CLP 2A (PAWON SERMO BRAMA) to Cilacap VOR, west of Jakarta to DOLTA, then G579 / A585 to Medan (flightplandatabase.com plan 9271342)', { sid: ['PAWON', 'SERMO', 'BRAMA'] }),
  // v1.14: Penang (data/procedures enroute 17-20; the charted SID/STAR route replaces this in the game: WMKP_airchart.json, RWY 22 departures, GORVU / MADUM 1E to RWY 04)
  'CGK-PEN': R(['DOLTA', 'DOMIL', 'PLB', 'PARDI', 'FIR11', 'REPOV', 'REMES', 'SJ', 'VJB', 'REDUK', 'LATUK', 'ANSOM'], 'G579 / R325', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/19_WIII_WMKP.json' },
    'G579 by Palembang and Singapore, R325 up the Malay Peninsula to ANSOM, then straight in (flightplandatabase.com plan 9253511)'),
  'PEN-CGK': R(['ANSOM', 'LATUK', 'REDUK', 'VJB', 'SJ', 'BAVAL', 'FIR07', 'NE', 'TODAK', 'BIDAK'], 'R325 / G579 / B469', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/19_WMKP_WIII.json' },
    'R325 south to Johor, B469 by Tanjung Pinang and Bangka, then the Soekarno-Hatta arrival from BIDAK (flightplandatabase.com plan 9212089)', { star: ['BIKAL'] }),
  'SIN-PEN': R(['LATUK', 'ANSOM'], 'R325', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/20_WSSS_WMKP.json' },
    'MASBO 3A departure (RWY 02C), R325 from LATUK to ANSOM, then straight in (flightplandatabase.com plan 9196813)', { sid: ['MASBO'] }),
  'PEN-SIN': R(['ANSOM', 'LATUK', 'REDUK', 'VJB'], 'R325', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/20_WMKP_WSSS.json' },
    'R325 to Johor Bahru VOR, then the LELIB / TEBUN arrival (flightplandatabase.com plan 9250566)', { star: ['LELIB'] }),
  'KNO-PEN': R(['GUNIP', 'MADUM'], 'direct', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/17_WIMM_WMKP.json' },
    'RWY 05 departure to GOTLA, direct GUNIP and MADUM across the Strait of Malacca (flightplandatabase.com plan 9247827)', { sid: ['GOTLA'] }),
  'PEN-KNO': R(['MADUM', 'GUNIP'], 'direct', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/17_WMKP_WIMM.json' },
    'MADUM and GUNIP, then the Kualanamu arrival from GOTLA (flightplandatabase.com plan 9204733)', { star: ['GOTLA'] }),
  'PKU-PEN': R(['SALAX', 'RUMID', 'VKL', 'AGOSA', 'BILIK', 'SUKAT', 'TEPUS'], 'N633 / A457', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/18_WIBB_WMKP.json' },
    'SALAX departure, N633 to Kuala Lumpur VOR, A457 to TEPUS, then straight in (flightplandatabase.com plan 9008873)'),
  'PEN-PKU': R(['TEPUS', 'SUKAT', 'BILIK', 'AGOSA', 'VKL', 'RUMID', 'SALAX'], 'A457 / B335', { kind: 'airway route (generated)', ref: 'data/procedures/enroute/18_WMKP_WIBB.json' },
    'A457 to Kuala Lumpur VOR, B335 to SALAX, then the Pekanbaru arrival (flightplandatabase.com plan 1200051)'),
  // v1.14 (thirtieth round): Manado ⇄ the North Sulawesi islands (enroute 30-33), Makassar (22) and Jakarta (21), on the user's
  // WAMM chart (named SIDs / STARs on both runways; v2.0: the islands straight, for turboprops); each enroute file has one route per runway combination. Islands below FL200.
  'MDC-MNA': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/31_WAMM_WAMN.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'MNA-MDC': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/31_WAMN_WAMM.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'MDC-NAH': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/30_WAMM_WAMH.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'NAH-MDC': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/30_WAMH_WAMM.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'MDC-BRG': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/32_WAMM_WAMO.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'BRG-MDC': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/32_WAMO_WAMM.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'MDC-IAX': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/33_WAMM_WAMS.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'IAX-MDC': R([], 'direct', { kind: 'game route (v2.0)', ref: 'data/procedures/enroute/33_WAMS_WAMM.json' }, 'Turboprop route: straight from a fix off the runway to the final, no SID or STAR', { prop: true }),
  'MDC-UPG': R([], 'W32', { kind: 'game procedures (v1.14)', ref: 'data/procedures/enroute/22_WAMM_WAAA.json' }, 'LUANG 1H / 1J departure, W32 by ENTEG to LIGLA (Luwuk), then KANIP 1D to RWY 21 or ZELDY 1C to RWY 03'),
  'UPG-MDC': R([], 'W32', { kind: 'game procedures (v1.14)', ref: 'data/procedures/enroute/22_WAAA_WAMM.json' }, 'KANIP 1A (RWY 21) or RUDAL 1A (RWY 03) departure, LIGLA, W32 by ENTEG to LUANG, then LUANG 1K to RWY 18 or LUANG 1L to RWY 36'),
  'CGK-MDC': R([], 'T9', { kind: 'game procedures (v1.14)', ref: 'data/procedures/enroute/21_WIII_WAMM.json' }, 'Soekarno-Hatta departure to ABILO, T9 by BUTNU, ELAPA and UDEVA, then ARITO 1C to RWY 18 or ARITO 1D to RWY 36'),
  'MDC-CGK': R([], 'T14', { kind: 'game procedures (v1.14)', ref: 'data/procedures/enroute/21_WAMM_WIII.json' }, 'GONTA 1J / 1K departure, T14 by OBDEX and BIKPI, BUTNU, then the Soekarno-Hatta arrival from AKSOX to RWY 25L or 06'),
  'CGK-SRG': R(['KASAL', 'CA', 'PIALA'], 'G461', FPDB(97880, 'airway route (generated)')),
  'SRG-CGK': R(['PIALA', 'CA', 'KASAL'], 'G461', FPDB(97562, 'airway route (generated)')),
  'HLP-SRG': R(['KASAL', 'CA', 'PIALA'], 'G461', FPDB(1760392, 'airway route (generated)'), 'Same G461 track as the Pondok Cabe–Semarang plan'),
  'SRG-HLP': R(['PIALA', 'CA', 'KASAL'], 'G461', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/97562' }, 'G461 flown towards Halim'),
  'CGK-SOC': R(['KASAL', 'CA', 'PIALA'], 'G461', FPDB(807294, 'airway route (generated)')),
  'SOC-CGK': R(['PIALA', 'CA', 'KASAL'], 'G461', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/807294' }, 'G461 flown in reverse'),
  'BTH-YIA': R(['NE', 'TODAK', 'BIDAK', 'BIKAL', 'DKI', 'KIMON', 'IMU', 'KIDET'], 'B469 / W13', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/8483823' },
    'B469 to Jakarta VOR, W13 east to KIDET, then the YIA arrival GUDEG BOTAX ASIAM KATON (fix positions estimated)', { star: ['GUDEG', 'BOTAX', 'ASIAM'], finals: { 6: ['KATON', 6.0] } }),
  'YIA-BTH': R(['PIALA', 'CA', 'IMU', 'KIMON', 'DKI', 'BIKAL', 'BIDAK', 'TODAK', 'NE'], 'W13 / B469', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/8483823' },
    'RWY 29 right-turn departure VEREL NOPEM AFNOP PIRGO (fix positions estimated), then north via Cirebon and Jakarta', { sid: ['VEREL', 'NOPEM', 'AFNOP', 'PIRGO'] }),
  'BTH-SRG': R(['NE', 'TODAK', 'BIDAK', 'BIKAL', 'DKI', 'KIMON', 'IMU', 'KIDET'], 'B469 / W13', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/8483823' }, 'B469 to Jakarta VOR, then W13 east'),
  'SRG-BTH': R(['KIDET', 'IMU', 'KIMON', 'DKI', 'BIKAL', 'BIDAK', 'TODAK', 'NE'], 'W13 / B469', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/8483823' }, 'W13 west, then B469 north'),
  'KJT-KNO': R(['DKI', 'DOLTA', 'DOMIL', 'PLB', 'JATAM', 'PKU', 'MDN'], 'G579 / A585', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1250159' },
    'Departure, then the Jakarta–Medan airways'),
  'KNO-KJT': R(['MDN', 'PKU', 'JATAM', 'PLB', 'DOMIL', 'DOLTA', 'DKI', 'KIMON'], 'A585 / G579', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/4264744' },
    'Medan–Jakarta airways'),
  'KJT-BTH': R(['KIMON', 'DKI', 'BIKAL', 'BIDAK', 'TODAK', 'NE'], 'W13 / B469', FPDB(3002922, 'airway route (generated)'), 'Departure, then B469 north'),
  'BTH-KJT': R(['NE', 'TODAK', 'BIDAK', 'BIKAL', 'DKI', 'KIMON'], 'B469 / W13', FPDB(3002922, 'airway route (generated)'), 'B469 to Jakarta VOR'),
  'SRG-KJT': R(['PIALA'], 'direct', FPDB(2983034, 'airway route (generated)'), 'Direct PIALA'),
  'KJT-SRG': R(['PIALA'], 'direct', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/2983034' }, 'Direct PIALA, then Semarang'),
  'PCB-JOG': R(['BND', 'CLP'], 'W17', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1947935' }, 'Pondok Cabe departure, W17 Bandung–Cilacap, then Adisutjipto'),
  'JOG-PCB': R(['CLP', 'BND'], 'W17', FPDB(1947935, 'airway route (from real plans)'), 'W17 Cilacap–Bandung, then Pondok Cabe'),
  'HLP-JOG': R(['BND', 'CLP'], 'W17', { kind: 'extrapolated', ref: 'https://flightplandatabase.com/plan/1947935' }, 'Halim departure, W17, then Adisutjipto'),
  'JOG-HLP': R(['CLP', 'BND'], 'W17', FPDB(1947935, 'airway route (from real plans)'), 'W17 Cilacap–Bandung, then Halim'),
  // v2.0: the jet routes of Java, Bali and Surabaya, and the turboprop routes
  'CGK-SUB': R([], 'T1 / W16', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/34_WIII_WARR.json' }, 'Charted SID, published airways and charted STAR'),
  'SUB-CGK': R([], 'T1 / W16', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/34_WARR_WIII.json' }, 'Charted SID, published airways and charted STAR'),
  'SIN-SUB': R([], 'M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/35_WSSS_WARR.json' }, 'Charted SID, published airways and charted STAR'),
  'SUB-SIN': R([], 'M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/35_WARR_WSSS.json' }, 'Charted SID, published airways and charted STAR'),
  'CGK-DPS': R([], 'T1 / W16', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/36_WIII_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-CGK': R([], 'T1 / W16', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/36_WADD_WIII.json' }, 'Charted SID, published airways and charted STAR'),
  'SIN-DPS': R([], 'M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/37_WSSS_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-SIN': R([], 'M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/37_WADD_WSSS.json' }, 'Charted SID, published airways and charted STAR'),
  'UPG-DPS': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/38_WAAA_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-UPG': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/38_WADD_WAAA.json' }, 'Charted SID, published airways and charted STAR'),
  'SUB-DPS': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/39_WARR_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-SUB': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/39_WADD_WARR.json' }, 'Charted SID, published airways and charted STAR'),
  'BDO-DPS': R([], 'T1 / W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/40_WICC_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-BDO': R([], 'T1 / W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/40_WADD_WICC.json' }, 'Charted SID, published airways and charted STAR'),
  'BDO-SUB': R([], 'W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/41_WICC_WARR.json' }, 'Charted SID, published airways and charted STAR'),
  'SUB-BDO': R([], 'W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/41_WARR_WICC.json' }, 'Charted SID, published airways and charted STAR'),
  'KNO-DPS': R([], 'W12 / T5', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/42_WIMM_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-KNO': R([], 'W12 / T5', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/42_WADD_WIMM.json' }, 'Charted SID, published airways and charted STAR'),
  'SIN-KJT': R([], 'M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/43_WSSS_WICA.json' }, 'Charted SID, published airways and charted STAR'),
  'KJT-SIN': R([], 'M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/43_WICA_WSSS.json' }, 'Charted SID, published airways and charted STAR'),
  'KNO-KUL': R([], 'R461', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/56_WIMM_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-KNO': R([], 'R461', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/56_WMKK_WIMM.json' }, 'Charted SID, published airways and charted STAR'),
  'CGK-KUL': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/57_WIII_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-CGK': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/57_WMKK_WIII.json' }, 'Charted SID, published airways and charted STAR'),
  'SIN-KUL': R([], 'A457 / A464', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/58_WSSS_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-SIN': R([], 'A457 / A464', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/58_WMKK_WSSS.json' }, 'Charted SID, published airways and charted STAR'),
  'KNO-SBG': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/44_WIMM_WITN.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'SBG-KNO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/44_WITN_WIMM.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'BTJ-SBG': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/45_WITT_WITN.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'SBG-BTJ': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/45_WITN_WITT.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'BTJ-PEN': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/46_WITT_WMKP.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'PEN-BTJ': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/46_WMKP_WITT.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'YIA-SOC': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/47_WAHI_WAHQ.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'SOC-YIA': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/47_WAHQ_WAHI.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'KNO-DTB': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/48_WIMM_WIMN.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'DTB-KNO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/48_WIMN_WIMM.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'KNO-FLZ': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/49_WIMM_WIMS.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'FLZ-KNO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/49_WIMS_WIMM.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'FLZ-GNS': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/50_WIMS_WIMB.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'GNS-FLZ': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/50_WIMB_WIMS.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'KNO-GNS': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/51_WIMM_WIMB.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'GNS-KNO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/51_WIMB_WIMM.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'PDG-GNS': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/52_WIEE_WIMB.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'GNS-PDG': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/52_WIMB_WIEE.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'PDG-FLZ': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/53_WIEE_WIMS.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'FLZ-PDG': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/53_WIMS_WIEE.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'MNA-IAX': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/54_WAMN_WAMS.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'IAX-MNA': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/54_WAMS_WAMN.json' }, 'Straight from a fix off the departure runway to the final, for turboprops (fixes fictional)', { prop: true }),
  'KUL-PKU': R([], 'A457', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/23_WMKK_WIBB.json' }, 'Charted SID, published airways and charted STAR'),
  'PKU-KUL': R([], 'A457', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/23_WIBB_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-PDG': R([], 'A457 / W22', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/24_WMKK_WIEE.json' }, 'Charted SID, published airways and charted STAR'),
  'PDG-KUL': R([], 'A457 / W22', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/24_WIEE_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-KJT': R([], 'A464 / M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/25_WMKK_WICA.json' }, 'Charted SID, published airways and charted STAR'),
  'KJT-KUL': R([], 'A464 / M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/25_WICA_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-BDO': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/26_WMKK_WICC.json' }, 'Charted SID, published airways and charted STAR'),
  'BDO-KUL': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/26_WICC_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-HLP': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/27_WMKK_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-KUL': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/27_WIHH_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-SUB': R([], 'A464 / M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/28_WMKK_WARR.json' }, 'Charted SID, published airways and charted STAR'),
  'SUB-KUL': R([], 'A464 / M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/28_WARR_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-DPS': R([], 'A464 / M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/29_WMKK_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-KUL': R([], 'A464 / M635', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/29_WADD_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-YIA': R([], 'G579 / W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/59_WMKK_WAHI.json' }, 'Charted SID, published airways and charted STAR'),
  'YIA-KUL': R([], 'G579 / W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/59_WAHI_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'KUL-UPG': R([], 'A464 / M774', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/60_WMKK_WAAA.json' }, 'Charted SID, published airways and charted STAR'),
  'UPG-KUL': R([], 'A464 / M774', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/60_WAAA_WMKK.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-SIN': R([], 'G579', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/62_WIHH_WSSS.json' }, 'Charted SID, published airways and charted STAR'),
  'SIN-HLP': R([], 'G579', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/62_WSSS_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-PDG': R([], 'W11', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/63_WIHH_WIEE.json' }, 'Charted SID, published airways and charted STAR'),
  'PDG-HLP': R([], 'W11', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/63_WIEE_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-YIA': R([], 'W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/64_WIHH_WAHI.json' }, 'Charted SID, published airways and charted STAR'),
  'YIA-HLP': R([], 'W17', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/64_WAHI_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-DPS': R([], 'W45', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/65_WIHH_WADD.json' }, 'Charted SID, published airways and charted STAR'),
  'DPS-HLP': R([], 'W45', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/65_WADD_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-KNO': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/66_WIHH_WIMM.json' }, 'Charted SID, published airways and charted STAR'),
  'KNO-HLP': R([], 'G579 / A585', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/66_WIMM_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'HLP-UPG': R([], 'G461 / W52', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/67_WIHH_WAAA.json' }, 'Charted SID, published airways and charted STAR'),
  'UPG-HLP': R([], 'G461 / W52', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/67_WAAA_WIHH.json' }, 'Charted SID, published airways and charted STAR'),
  'BDO-KJT': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/61_WICC_WICA.json' }, 'Straight between Bandung and Kertajati over charted fixes, for turboprops', { prop: true }),
  'KJT-BDO': R([], 'direct', { kind: 'game procedures (v2.0)', ref: 'data/procedures/enroute/61_WICA_WICC.json' }, 'Straight between Bandung and Kertajati over charted fixes, for turboprops', { prop: true }),
};
// v1.7: procedure fixes whose coordinates are estimated or derived (shown as not verified in the Route Map)
const EST = new Set(['AGUSA', 'RINCH', 'HK502', 'HK501', 'HK402', 'HK401']);

// ---------------------------------------------------------------- profile model
const M_CRUISE = 0.78;
function isa(hFt) { const h = hFt * 0.3048, T = h < 11000 ? 288.15 - 0.0065 * h : 216.65; const sigma = Math.pow(Math.max(0.3, 1 - 2.25577e-5 * h), 4.2559); return { a: 340.29 * Math.sqrt(T / 288.15), sigma }; }
const tasAt = (mach, hFt) => mach * isa(hFt).a / 0.514444;
const iasFromTas = (tas, hFt) => tas * Math.sqrt(isa(hFt).sigma);
function cruiseFL(distNm, trackDeg) {
  let fl = distNm < 130 ? 170 : distNm < 200 ? 230 : distNm < 260 ? 270 : distNm < 330 ? 310 : distNm < 450 ? 350 : 370;
  const east = trackDeg < 180; // semicircular rule: magnetic (≈ true here) 000–179 odd, 180–359 even thousands
  const odd = Math.round(fl / 10) % 2 === 1;
  if (east !== odd) fl += fl >= 370 ? -10 : 10;
  return fl * 100;
}
// climb: 330 ft/NM to FL100, 220 ft/NM to FL250, 140 ft/NM above. descent: 3:1 (about 320 ft/NM), level 3,000 ft AAL from 15 NM
// v2.0: turboprop routes ({ prop: true }) cruise low, by distance: 7,000 ft on the shortest, 15,000 ft at most
const propMaxFt = (distNm) => (distNm < 60 ? 7000 : distNm < 100 ? 9000 : distNm < 140 ? 11000 : distNm < 200 ? 13000 : 15000);
function climbDist(h0, h1) { let d = 0, h = h0; const seg = (top, rate) => { if (h < top && h < h1) { const t = Math.min(top, h1); d += (t - h) / rate; h = t; } }; seg(10000, 330); seg(25000, 220); seg(99999, 140); return d; }
function climbAlt(h0, s) { let h = h0, left = s; for (const [top, rate] of [[10000, 330], [25000, 220], [99999, 140]]) { if (h >= top) continue; const need = (top - h) / rate; if (left <= need) return h + left * rate; h = top; left -= need; } return h; }

function profile(pts, cruise, depElev, arrElev) {
  const S = pts[pts.length - 1].s, Siaf = pts[pts.length - 2].s;
  const iafAlt = arrElev + Math.min(3500, Math.round((S - Siaf) * 318)); // about a 3° path from 12 NM (v1.14: from a closer entry, HK502 at 5.8 NM)
  const raw = (s) => s <= Siaf ? Math.min(climbAlt(depElev, s), cruise, iafAlt + (Siaf - s) * 320) : iafAlt + (arrElev - iafAlt) * ((s - Siaf) / (S - Siaf));
  let top = 0, sPeak = 0;
  for (let s = 0; s <= Siaf; s += 0.5) { const a = raw(s); if (a > top) { top = a; sPeak = s; } }
  top = Math.floor(top / 1000) * 1000;
  const alt = (s) => Math.min(raw(s), Math.max(top, iafAlt));
  return pts.map((p, i) => {
    let a = i === 0 ? depElev : i === pts.length - 1 ? arrElev : alt(p.s);
    const climbing = p.s < sPeak && a < top - 50, descending = p.s > sPeak && a < top - 50;
    const phase = i === pts.length - 1 || p.kind === 'iaf' ? 'Final Approach' : climbing ? (p.s < 30 ? 'SID / Initial Climb' : 'Climb') : descending ? 'STAR / Descent' : 'Cruise';
    return { ...p, alt: Math.round(Math.max(0, a) / 100) * 100, phase, top };
  });
}
function speedFor(p) {
  if (p.phase === 'Final Approach') return { kt: p.final ? 145 : 210, type: 'IAS' };
  if (p.kind === 'join') return { kt: 220, type: 'IAS' };
  if (p.alt < 10000) return { kt: p.phase === 'SID / Initial Climb' && p.s < 12 ? 210 : 250, type: 'IAS' };
  if (p.phase === 'Cruise') return { kt: Math.round(tasAt(M_CRUISE, p.alt)), type: 'TAS' };
  // climb/descent: 290 kt IAS, or M0.78 above the crossover altitude
  const ias = Math.min(290, iasFromTas(tasAt(M_CRUISE, p.alt), p.alt));
  return { kt: Math.round(ias / 5) * 5, type: 'IAS' };
}

// ---------------------------------------------------------------- build
const rows = ['data/jakarta_sumatra_singapore_flight_routes.csv', 'data/extra_flight_routes.csv'].flatMap((f) => {
  const t = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/);
  const head = t[0].split(',');
  return t.slice(1).map((l) => { const c = l.split(','); return Object.fromEntries(head.map((h, i) => [h, c[i]])); });
});
const rwyDir = (ap, wantDeg) => (angDiff(ap.runway.heading_true, wantDeg) <= angDiff((ap.runway.heading_true + 180) % 360, wantDeg) ? 0 : 1);
const ptOf = (code) => {
  if (FIX[code] && EST.has(code)) return { code, lat: FIX[code][0], lon: FIX[code][1], kind: 'fix', desc: `Procedure fix ${code} (position estimated)`, verified: false, source: 'name from the published procedure; position estimated (AIP coordinates not public)' };
  if (FIX[code]) return { code, lat: FIX[code][0], lon: FIX[code][1], kind: 'fix', desc: `Enroute fix ${code}`, verified: true, source: 'Flight Plan Database navdata' };
  if (NAV[code]) return { code, lat: NAV[code][0], lon: NAV[code][1], kind: 'navaid', desc: NAV[code][2], verified: true, source: 'OurAirports navaids / Flight Plan Database' };
  throw new Error('unknown fix ' + code);
};

const out = [];
const report = [];
const JOINS = new Map();
for (const c of rows) {
  const id = c.route_id, def = ROUTES[id];
  if (!def) throw new Error('no route definition for ' + id);
  const A = AIRPORTS[c.origin_iata], B = AIRPORTS[c.destination_iata];
  let via = def.via.map(ptOf);
  // terminal fixes closer than 12 NM to either airport are folded into the generated departure/arrival legs
  via = via.filter((p) => hav(p, A) > 12 && hav(p, B) > 12);
  const sid = (def.sid || []).map((c) => ({ ...ptOf(c), kind: 'sid', desc: `${ptOf(c).desc} (departure procedure)` }));
  const star = (def.star || []).map((c) => ({ ...ptOf(c), desc: `${ptOf(c).desc} (arrival procedure)` }));
  const dropped = [];
  const halfA = A.runway.length_m / 2 / 1852, halfB = B.runway.length_m / 2 / 1852;
  let depDir, arrDir, depHdg, arrHdg, depRwy, arrRwy, dep, iaf;
  const terminal = () => {
    const first = sid[0] || via[0] || B, last = star[star.length - 1] || via[via.length - 1] || A;
    depDir = rwyDir(A, brg(A, first));
    arrDir = rwyDir(B, brg(last, B));
    depHdg = (A.runway.heading_true + (depDir ? 180 : 0)) % 360; arrHdg = (B.runway.heading_true + (arrDir ? 180 : 0)) % 360;
    depRwy = A.runway.idents[depDir]; arrRwy = B.runway.idents[arrDir];
    // extrapolated departure fix: 8 NM straight out along the departure runway
    dep = { code: `${A.iata}${depRwy}D`, ...dest(A, depHdg, halfA + 8), kind: 'sid', desc: `Departure fix, runway ${depRwy} heading + 8 NM (extrapolated)`, verified: false, source: 'extrapolated' };
    // extrapolated initial approach fix: 12 NM on the extended centreline of the landing runway
    iaf = { code: `${B.iata}${arrRwy}`, ...dest(B, (arrHdg + 180) % 360, halfB + 12), kind: 'iaf', desc: `Initial approach fix, 12 NM final runway ${arrRwy} (extrapolated)`, verified: false, source: 'extrapolated' };
    if (star.length) { const L = star[star.length - 1]; iaf = { ...L, kind: 'iaf', desc: `${L.desc}, joins the final runway ${arrRwy}` }; }
  };
  const turnAt = (p, q, r) => { const t = ((brg(q, r) - brg(p, q) + 540) % 360) - 180; return t; };
  // Hairpins next to an airport (a fix that makes the aircraft turn back by more than 120° within 30 NM of
  // the departure or arrival airport, e.g. overflying a VOR on the far side of the field) are removed:
  // in reality those are radar-vectored or flown on a different procedure.
  for (let guard = 0; guard < 6; guard++) {
    terminal();
    const chain = [...(sid.length ? sid : [dep]), ...via, ...star.slice(0, -1), iaf];
    let worst = -1, worstT = 120;
    for (let i = 1; i < chain.length - 1; i++) {
      const p = chain[i];
      if (hav(p, A) > 30 && hav(p, B) > 30) continue;
      const t = Math.abs(turnAt(chain[i - 1], p, chain[i + 1]));
      if (t > worstT) { worstT = t; worst = i - 1; }
    }
    if (worst < 0) break;
    if (worst - (sid.length ? sid.length - 1 : 0) < 0 || worst - (sid.length ? sid.length - 1 : 0) >= via.length) break; // procedure fixes are kept
    worst -= sid.length ? sid.length - 1 : 0;
    dropped.push(`${via[worst].code} (${Math.round(worstT)}° turn next to ${hav(via[worst], A) <= 30 ? A.iata : B.iata})`);
    via.splice(worst, 1);
  }
  // Join the final at no more than 30°: when the leg into the 12 NM fix would need a turn of more than 60°,
  // add an extrapolated join point 5 NM before it on the side the route comes from.
  const join = [];
  if (!star.length) {
    const prev = via[via.length - 1] || dep;
    const t = turnAt(prev, iaf, dest(iaf, arrHdg, 1));
    if (Math.abs(t) > 60) {
      const side = t > 0 ? -1 : 1; // arriving from the left of the final course => join from the left
      const J = { code: `${B.iata}${arrRwy}J`, ...dest(iaf, (arrHdg + 180 + side * 30 + 360) % 360, 5), kind: 'join',
        desc: `Arrival join point, 30° intercept to the runway ${arrRwy} final (extrapolated)`, verified: false, source: 'extrapolated' };
      // the same runway can be joined from either side: a second join point gets its own name (…J2)
      for (let k = 2; JOINS.has(J.code) && hav(JOINS.get(J.code), J) > 1; k++) J.code = `${B.iata}${arrRwy}J${k}`;
      JOINS.set(J.code, J);
      if (hav(prev, J) > 6) join.push(J);
    }
  }
  const pts = [
    { code: A.icao, lat: A.lat, lon: A.lon, kind: 'apt', desc: `${A.name} (Departure, runway ${depRwy})`, verified: true, source: 'OurAirports' },
    ...(sid.length ? sid : [dep]), ...via, ...star.slice(0, -1), ...join, iaf,
    { code: B.icao, lat: B.lat, lon: B.lon, kind: 'apt', desc: `${B.name} (Arrival, runway ${arrRwy})`, verified: true, source: 'OurAirports', final: true },
  ];
  let s = 0;
  pts.forEach((p, i) => { if (i) s += hav(pts[i - 1], p); p.s = s; });
  const track = brg(A, B);
  let cruise = cruiseFL(c.distance_nm ? +c.distance_nm : s, track);
  // v1.14 (twenty-seventh round): opt.maxFt caps the cruise (North Sulawesi: below FL200), at the highest semicircular level under it
  const maxFt = def.prop ? propMaxFt(+c.distance_nm || s) : def.maxFt;
  if (maxFt && cruise > maxFt) { cruise = Math.floor(maxFt / 1000) * 1000; if ((track < 180) !== ((cruise / 1000) % 2 === 1)) cruise -= 1000; }
  const prof = profile(pts, cruise, A.elevation_ft, B.elevation_ft);
  const wps = prof.map((p, i) => {
    const sp = speedFor(p);
    return {
      sequence: i + 1, code: p.code, description: p.desc, phase: p.phase,
      airway: p.kind === 'sid' ? (p.verified ? 'SID' : 'SID (extrapolated)') : p.kind === 'iaf' || p.kind === 'join' ? (p.verified ? 'STAR / approach' : 'STAR / approach (extrapolated)') : /arrival procedure/.test(p.desc || '') ? 'STAR' : def.airway,
      position: { latitude: +p.lat.toFixed(5), longitude: +p.lon.toFixed(5) }, altitude_ft: p.alt,
      flight_level: p.alt >= 11000 ? `FL${Math.round(p.alt / 100)}` : `${p.alt} FT`,
      recommended_airspeed_kts: sp.kt, airspeed_type: sp.type, verified: p.verified, source: p.source,
    };
  });
  out.push({
    route_id: id, corridor: c.corridor,
    origin: { iata: A.iata, icao: A.icao, airport: A.name, city: A.city }, destination: { iata: B.iata, icao: B.icao, airport: B.name, city: B.city },
    distance_nm: +c.distance_nm, path_nm: Math.round(s), est_flight_duration_min: +c.est_flight_duration_min, daily_flights_avg: +c.daily_flights_avg,
    ats_airway: def.airway, departure_runway: depRwy, arrival_runway: arrRwy, cruise_level: prof[0].top >= 11000 ? `FL${prof[0].top / 100}` : `${prof[0].top} ft`,
    route_string: [A.icao + '/' + depRwy, ...sid.map((p) => p.code), ...via.map((p) => p.code), ...star.map((p) => p.code), B.icao + '/' + arrRwy].join(' '),
    approach_fixes: def.finals ? Object.entries(def.finals).map(([box, [code, nm]]) => ({ box: +box, code, nm, ...(FIX[code] ? { lat: FIX[code][0], lon: FIX[code][1] } : {}) })) : undefined,
    source: { type: def.src.kind, reference: def.src.ref, note: [def.note, dropped.length ? `Removed hairpin: ${dropped.join(', ')}` : ''].filter(Boolean).join('; ') },
    waypoints: wps,
  });
  report.push(`${id.padEnd(8)} ${String(Math.round(s)).padStart(4)} NM (gc ${c.distance_nm})  rwy ${depRwy}→${arrRwy}  top ${prof[0].top}  ${[...sid, ...via, ...star].map((p) => p.code).join(' ')}  ${prof.map((p) => p.alt).join('/')}`);
}
fs.writeFileSync('data/airports.json', JSON.stringify({
  source: 'OurAirports (public domain) runway thresholds; lengths checked against Wikipedia, SkyVector and Flight Plan Database (see notes)',
  projection: { lat0: -0.3, lon0: 101.0, note: 'game world: equirectangular, x east, z south, metres (src/geo.js)' }, airports: AIRPORTS,
}, null, 1));
// v1.11: the main waypoint file is read-only (kept as supplied); routes it does not have go to data/route_waypoints_extra.json
// v1.14: REBUILT routes are in the main file but have been redefined since; they go to the extra file too, which wins (routemap-data.mjs)
const REBUILT = new Set(['CGK-YIA', 'YIA-CGK']); // (CGK-UPG / UPG-CGK, v1.14, are new: not in the main file)
const WP_MAIN = 'data/jakarta_sumatra_singapore_route_waypoints.json';
let mainWritable = true; try { fs.accessSync(WP_MAIN, fs.constants.W_OK); } catch { mainWritable = false; }
if (!mainWritable) {
  const have = new Set(JSON.parse(fs.readFileSync(WP_MAIN, 'utf8')).routes.map((r) => r.route_id));
  fs.writeFileSync('data/route_waypoints_extra.json', JSON.stringify({ note: 'routes not in the read-only main waypoint file, and routes rebuilt since (they replace those; tools/real-routes.mjs)', routes: out.filter((r) => !have.has(r.route_id) || REBUILT.has(r.route_id)) }, null, 1));
}
if (mainWritable) fs.writeFileSync(WP_MAIN, JSON.stringify({
  metadata: {
    description: 'Corrected IFR waypoint profiles for the direct routes between Jakarta (CGK/HLP), Sumatra and Singapore (SIN)',
    total_directional_routes: out.length, altitude_unit: 'feet (AMSL)', airspeed_unit: 'knots (IAS during climb/descent, TAS during cruise)',
    method: 'Enroute fixes and navaids are real (coordinates from Flight Plan Database navdata and OurAirports). Routings come from published Flight Plan Database plans (real decoded flights or airway routes) where available; otherwise they are extrapolated from the same airways (marked in source.type). Departure fixes (8 NM out on the departure runway heading), initial approach fixes (12 NM final) and, where the route meets the final at more than 60°, a join point 5 NM before the 12 NM fix (30° intercept) are extrapolated. A fix that would force a turn-back of more than 120° within 30 NM of an airport is removed (noted per route). Altitude/speed profiles are modelled: climb 330/220/140 ft per NM, cruise M0.78 at a semicircular-rule level chosen by distance, 3:1 descent, 250 kt below 10,000 ft.',
    replaced: 'data/original/jakarta_sumatra_singapore_route_waypoints.original.json (the supplied file; 21 of its fix names appeared at two different positions and most enroute fixes could not be found in any navdata)',
  },
  routes: out,
}, null, 1));
console.log(report.join('\n'));
