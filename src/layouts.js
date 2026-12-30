// Real airport layouts. Runways come from OurAirports survey data (data/airports.json: the active runway
// plus every other open runway). What is described here, per airport, is how the ground side sits around
// them, from public descriptions (OpenStreetMap could not be reached when this was built, so terminal
// positions are approximate, closest at CGK and SIN):
//   side       which side of the active runway the terminal area is on (-1 = left of the first runway
//              direction, +1 = right)
//   par        parallel taxiway {off: centreline distance m, side, f0, f1: extent as a fraction of half the
//              runway} — null = no parallel taxiway, aircraft backtrack on the runway and turn on the pads
//   exits      runway connectors as fractions of half the runway length (−1 / +1 = the ends)
//   terminals  {name, pre (gate prefix), a (m along the active runway from its midpoint), d (m from the
//              runway centreline to the apron taxilane), n (contact stands), depth (m), rw/side to face
//              another runway}
//   others     settings for the other runways (parallel taxiways)
//   links      cross taxiways from the active runway's parallel to another runway's parallel at a
//   look       the building style that gives the airport its identity, colours, and the name sign
// Stand geometry: stop point 100 m from the taxilane toward the terminal, terminal face 55 m beyond it,
// stands 65 m apart (code C, 737-800).
export const STAND = { lead: 100, face: 55, pitch: 65 };

export const LAYOUTS = {
  // Soekarno-Hatta: two parallel runways 2.4 km apart (+ the third runway 06/24 north of them); Terminals 1
  // and 2 between them, each a group of gate pavilions with Javanese tiered (joglo) roofs, Terminal 3 to the
  // east with its long wave roof; cross taxiways at both ends of the terminal area.
  CGK: {
    side: -1, par: { off: 190 }, exits: [-1, -0.72, -0.4, -0.05, 0.3, 0.62, 1],
    terminals: [
      { name: 'Terminal 1', pre: 'A', a: -640, d: 330, n: 9, depth: 140, style: 'pavilions' },
      { name: 'Terminal 2', pre: 'D', a: 360, d: 330, n: 9, depth: 140, style: 'pavilions' },
      { name: 'Terminal 3', pre: 'G', a: 1300, d: 330, n: 7, depth: 110, style: 'wave' },
    ],
    others: {
      '07L': { par: { side: 1, off: 190 }, exits: [-1, -0.5, 0, 0.5, 1] },
      '06': { par: { side: -1, off: 190 }, exits: [-1, 0, 1] }
    },
    links: [{ a: -1640, to: '07L' }, { a: 1780, to: '07L' }],
    complex: { a0: -1150, a1: 1620, d0: 640, d1: 1700 },
    tower: { a: -140, d: 820, h: 72 },
    look: {
      roof: '#6b3f26',
      roof2: '#4e2d1b',
      wall: '#efe4d2',
      glass: '#5b7f9c',
      sign: 'SOEKARNO-HATTA',
      style: 'cgk'
    },
  },
  // Changi: runways 02L/20R and 02C/20C 1.6 km apart and staggered, 02R/20L to the east (Changi East);
  // Terminals 1–3 between 02L and 02C (T3 facing 02L), T4 in the south; the control tower and the Jewel dome.
  SIN: {
    side: -1, par: { off: 190 }, exits: [-1, -0.64, -0.28, 0.08, 0.44, 0.78, 1],
    terminals: [
      { name: 'Terminal 4', pre: 'G', a: -1380, d: 330, n: 5, depth: 90, style: 'glass' },
      { name: 'Terminal 2', pre: 'E', a: -330, d: 330, n: 8, depth: 170, style: 'glass' },
      { name: 'Terminal 1', pre: 'C', a: 520, d: 330, n: 7, depth: 170, style: 'glass' },
      { name: 'Terminal 3', pre: 'A', a: 1200, rw: '02L', side: 1, d: 330, n: 8, depth: 170, style: 'glass' },
    ],
    others: {
      '02L': { par: { side: 1, off: 190 } },
      '02R': { par: { side: -1, off: 190 }, exits: [-1, -0.3, 0.3, 1] }
    },
    links: [{ a: -120, to: '02L' }, { a: 2260, to: '02L' }],
    tower: { a: 60, d: 760, h: 80 },
    look: {
      roof: '#e8ecef',
      roof2: '#cfd6dc',
      wall: '#dfe5ea',
      glass: '#6f97b4',
      sign: 'SINGAPORE CHANGI',
      style: 'changi'
    },
  },
  // Halim Perdanakusuma: air force base and city airport; civil terminal west of the middle, military hangars.
  HLP: {
    side: -1, par: { off: 175 }, exits: [-1, -0.55, -0.1, 0.4, 1],
    terminals: [{ name: 'Terminal', pre: '', a: -380, d: 300, n: 6, depth: 70, style: 'modern' }],
    hangars: 5,
    look: {
      roof: '#9aa6b1',
      roof2: '#6f7d89',
      wall: '#e6e8ea',
      glass: '#5d7f99',
      sign: 'HALIM PERDANAKUSUMA',
      style: 'modern'
    },
  },
  // Sultan Hasanuddin, Makassar: built from the supplied v2 chart (WAAA.structures.json, src/upg-buildings.js)
  UPG: {
    side: -1, par: null, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 300, n: 8, depth: 80, style: 'modern' }],
    look: {
      roof: '#9aa6b1',
      roof2: '#a9b3bb',
      wall: '#eceeef',
      glass: '#5b7f9c',
      sign: 'SULTAN HASANUDDIN',
      style: 'modern'
    },
  },
  // Penang International: built from the supplied v2 chart (WMKP.structures.json, src/pen-buildings.js)
  PEN: {
    side: -1, par: { off: 190 }, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: 'G', a: -700, d: 520, n: 7, depth: 100, style: 'modern' }],
    look: {
      roof: '#b9c0c6',
      roof2: '#a9b1b8',
      wall: '#d9dde0',
      glass: '#2e3b46',
      sign: 'PENANG INTERNATIONAL AIRPORT',
      style: 'modern'
    },
  },
  // North Sulawesi, built from imagery as v2 graphs (tools/sulut-airports.mjs,
  // WAM?.structures.json): Manado with a parallel taxiway; the island fields backtrack and turn on pads at both ends
  MDC: {
    side: 1, par: { off: 180 }, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 330, n: 4, depth: 90, style: 'modern' }],
    look: {
      roof: '#8d97a0',
      roof2: '#6f7a84',
      wall: '#eceeef',
      glass: '#4f7391',
      sign: 'SAM RATULANGI',
      style: 'modern'
    },
  },
  MNA: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 160, n: 1, depth: 25, style: 'modern' }],
    look: {
      roof: '#3f6f9e',
      roof2: '#2f5679',
      wall: '#f1efe8',
      glass: '#5b7f9c',
      sign: 'MELONGUANE',
      style: 'modern'
    },
  },
  NAH: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 160, n: 1, depth: 25, style: 'modern' }],
    look: {
      roof: '#9a4a32',
      roof2: '#7a3826',
      wall: '#f1ece2',
      glass: '#5b7f9c',
      sign: 'NAHA',
      style: 'modern'
    },
  },
  BRG: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 140, n: 1, depth: 40, style: 'modern' }],
    look: {
      roof: '#b0412e',
      roof2: '#3d6d9a',
      wall: '#f2ede4',
      glass: '#5b7f9c',
      sign: 'SIAU',
      style: 'modern'
    },
  },
  IAX: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 190, n: 1, depth: 25, style: 'modern' }],
    look: {
      roof: '#2f6fb3',
      roof2: '#255a91',
      wall: '#f4f4f1',
      glass: '#5b7f9c',
      sign: 'MIANGAS',
      style: 'modern'
    },
  },
  // traced from the map (tools/osm-airports.mjs, data/airports/v2/<ICAO>.structures.json, src/nusantara-buildings.js)
  SUB: {
    side: -1, par: { off: 190 }, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 700, d: 600, n: 13, depth: 90, style: 'modern' }],
    look: {
      roof: '#e8e1cb',
      roof2: '#a7adb1',
      wall: '#ece8dd',
      glass: '#4f6f86',
      sign: 'JUANDA',
      style: 'modern'
    },
  },
  DPS: {
    runwayShoulder: 7.5, // 45 m runway + shoulders = 60 m, the least for wide-bodies (ICAO Annex 14, code E)
    side: -1, par: { off: 183 }, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 370, n: 18, depth: 90, style: 'modern' }],
    look: {
      roof: '#a4573a',
      roof2: '#a7adb1',
      wall: '#e6dccb',
      glass: '#4f6f86',
      sign: 'I GUSTI NGURAH RAI',
      style: 'modern'
    },
  },
  // Kuala Lumpur (WMKK.structures.json draws the real terminals)
  KUL: {
    side: -1, par: { off: 210 }, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 700, n: 20, depth: 120, style: 'modern' }],
    look: {
      roof: '#d8d0b8',
      roof2: '#a7adb1',
      wall: '#e9e5da',
      glass: '#54748a',
      sign: 'KUALA LUMPUR INTERNATIONAL AIRPORT',
      style: 'modern'
    },
  },
  // three airports far outside the map, Scenario Mode only (tools/far-airports.mjs; the structures files draw the real
  // terminals, src/far-terminals.js). pals: the whole precision lighting on every runway
  PKX: { towerStyle: 'ft-pkx',
    side: -1, par: { off: 200 }, exits: [-1, 1], pals: true, runwaySurface: 'concrete',
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 700, n: 20, depth: 120, style: 'modern' }],
    look: { roof: '#b8763c', roof2: '#8d5a2e', wall: '#dfe2e3', glass: '#3f505c', sign: '', style: 'modern' },
  },
  DXB: { towerStyle: 'ft-dxb',
    side: 1, par: { off: 200 }, exits: [-1, 1], pals: true,
    // landing thresholds inside the pavement (m; OurAirports)
    displaced: { '12L': 450, '30R': 300, '12R': 715, '30L': 132 },
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 700, n: 20, depth: 120, style: 'modern' }],
    look: { roof: '#cfd4d6', roof2: '#a9b0b4', wall: '#e6e0d2', glass: '#4c6c80', sign: '', style: 'modern' },
  },
  BKK: { towerStyle: 'ft-bkk',
    side: 1, par: { off: 200 }, exits: [-1, 1], pals: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 700, n: 20, depth: 120, style: 'modern' }],
    look: { roof: '#d5dadc', roof2: '#a7adb1', wall: '#d9dcdd', glass: '#51707f', sign: '', style: 'modern' },
  },
  // Hong Kong: today's airport, and the old one at Kai Tak as in 1998 under a made-up name (LRK, tools/kai-tak.mjs)
  HKG: { towerStyle: 'ft-hkg',
    side: 1, par: { off: 200 }, exits: [-1, 1], pals: true,
    displaced: { '07C': 172, '25C': 177, '07R': 160 }, // OurAirports
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 700, n: 20, depth: 120, style: 'modern' }],
    look: { roof: '#c9ced0', roof2: '#a7adb1', wall: '#dfe2e2', glass: '#3f5a68', sign: '', style: 'modern' },
  },
  LRK: { towerStyle: 'ft-lrk',
    side: -1, par: { off: 200 }, exits: [-1, 1],
    displaced: { 13: 600, 31: 204 }, // 31: OpenHistoricalMap; 13: ESTIMATED
    // the guidance beam (IGS) of runway 13 points at the checkerboard hill, 47 degrees left of the runway (the courses 088 and 135
    // magnetic); the radius is ESTIMATED: 25 degrees of bank at 150 kt
    bend: { 13: { turnDeg: 47, crossM: 2252, radiusM: 1300 } },
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 700, n: 20, depth: 120, style: 'modern' }],
    look: { roof: '#d9d8d2', roof2: '#a7adb1', wall: '#e7e4da', glass: '#50626c', sign: '', style: 'modern' },
  },
  LOP: {
    side: 1, par: { off: 190 }, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 450, n: 7, depth: 120, style: 'modern' }],
    look: {
      roof: '#f2f2ee',
      roof2: '#a7adb1',
      wall: '#efece4',
      glass: '#547489',
      sign: 'LOMBOK INTERNATIONAL AIRPORT',
      style: 'modern'
    },
  },
  // Kualanamu: one 3,750 m runway, terminal with a long curved roof north-west of it, rail link to Medan.
  KNO: {
    side: -1, par: { off: 200 }, exits: [-1, -0.56, -0.18, 0.22, 0.6, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 180, d: 340, n: 10, depth: 120, style: 'wave' }],
    look: {
      roof: '#c9d2d8',
      roof2: '#9fb0bb',
      wall: '#eef1f2',
      glass: '#5b7f9c',
      sign: 'KUALANAMU',
      style: 'wave'
    },
  },
  // Sultan Mahmud Badaruddin II, Palembang: terminal south of the runway with Palembang limas roofs.
  PLM: {
    side: 1, par: { off: 180 }, exits: [-1, -0.5, 0, 0.5, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 260, d: 300, n: 7, depth: 80, style: 'limas' }],
    look: {
      roof: '#8c3a24',
      roof2: '#6d2a19',
      wall: '#f2e7d5',
      glass: '#5b7f9c',
      accent: '#d9a441',
      sign: 'SULTAN MAHMUD BADARUDDIN II',
      style: 'limas'
    },
  },
  // Hang Nadim, Batam: 4,025 m runway along the east coast, terminal on the inland side with Malay roofs.
  BTH: {
    side: -1, par: { off: 200 }, exits: [-1, -0.58, -0.2, 0.2, 0.58, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 150, d: 330, n: 8, depth: 90, style: 'melayu' }],
    look: {
      roof: '#2f6f8f',
      roof2: '#245a74',
      wall: '#f1ede4',
      glass: '#5b7f9c',
      accent: '#e0b23c',
      sign: 'HANG NADIM',
      style: 'melayu'
    },
  },
  // Nias, Sibolga and Sabang (WIMB / WIMS / WITN.structures.json draw the real buildings)
  GNS: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 150, n: 4, depth: 50, style: 'gable' }],
    look: {
      roof: '#4f8fc4',
      roof2: '#3a6f9a',
      wall: '#f1ede4',
      glass: '#5b7f9c',
      accent: '#d8b04a',
      sign: 'BINAKA',
      style: 'gable'
    },
  },
  FLZ: {
    side: -1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 120, n: 3, depth: 40, style: 'gable' }],
    look: {
      roof: '#e8eaea',
      roof2: '#a7adb1',
      wall: '#f1ede4',
      glass: '#5b7f9c',
      accent: '#d8b04a',
      sign: 'DR. FERDINAND LUMBAN TOBING',
      style: 'gable'
    },
  },
  SBG: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 120, n: 3, depth: 40, style: 'gable' }],
    look: {
      roof: '#a4573a',
      roof2: '#7a3a26',
      wall: '#f4f1ea',
      glass: '#5b7f9c',
      accent: '#d8b04a',
      sign: 'MAIMUN SALEH',
      style: 'gable'
    },
  },
  // Radin Inten II, Lampung: the terminal front carries the Lampung siger (crown).
  TKG: {
    side: 1, par: { off: 170 }, exits: [-1, -0.4, 0.4, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 290, n: 6, depth: 75, style: 'siger' }],
    look: {
      roof: '#b23a2b',
      roof2: '#8a2a1e',
      wall: '#f3ead8',
      glass: '#5b7f9c',
      accent: '#e2b23a',
      sign: 'RADIN INTEN II',
      style: 'siger'
    },
  },
  // Minangkabau, Padang: runway along the coast, terminal inland with the rumah gadang gonjong (horn) roofs.
  // v2.0: drawn from the map (WIEE.structures.json, src/landmark-buildings.js); only `look` is used here.
  PDG: {
    side: -1, par: { off: 180 }, exits: [-1, -0.45, 0.1, 0.55, 1],
    terminals: [{ name: 'Terminal', pre: '', a: -150, d: 300, n: 7, depth: 80, style: 'gonjong' }],
    look: {
      roof: '#4a2a22',
      roof2: '#3a201a',
      wall: '#f0e3cc',
      glass: '#5b7f9c',
      accent: '#c9932f',
      sign: 'MINANGKABAU',
      style: 'gonjong'
    },
  },
  // Sultan Thaha, Jambi: Jambi "kajang leko" roofs with curved gable ends.
  DJB: {
    side: -1, par: { off: 170 }, exits: [-1, -0.3, 0.45, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 130, d: 280, n: 5, depth: 70, style: 'melayu' }],
    look: {
      roof: '#7a3524',
      roof2: '#5e2819',
      wall: '#f2e8d6',
      glass: '#5b7f9c',
      accent: '#d8a63c',
      sign: 'SULTAN THAHA',
      style: 'melayu'
    },
  },
  // Sultan Syarif Kasim II, Pekanbaru: Riau Malay roofs with crossed selembayung ornaments.
  PKU: {
    side: -1, par: { off: 175 }, exits: [-1, -0.42, 0.1, 0.5, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 290, n: 7, depth: 85, style: 'selembayung' }],
    look: {
      roof: '#1f6b4e',
      roof2: '#17523c',
      wall: '#f2ecdf',
      glass: '#5b7f9c',
      accent: '#e3b53f',
      sign: 'SULTAN SYARIF KASIM II',
      style: 'selembayung'
    },
  },
  // Depati Amir, Pangkalpinang (Bangka).
  PGK: {
    side: -1, par: { off: 160 }, exits: [-1, -0.2, 0.35, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 260, n: 4, depth: 60, style: 'melayu' }],
    look: {
      roof: '#2f5f86',
      roof2: '#244a68',
      wall: '#f1ece2',
      glass: '#5b7f9c',
      accent: '#d9b04a',
      sign: 'DEPATI AMIR',
      style: 'melayu'
    },
  },
  // Sultan Iskandar Muda, Banda Aceh: terminal crowned by black domes like the Baiturrahman mosque.
  BTJ: {
    side: 1, par: { off: 180 }, exits: [-1, -0.35, 0.35, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 290, n: 5, depth: 75, style: 'domes' }],
    look: {
      roof: '#26282c',
      roof2: '#1a1b1e',
      wall: '#f4f1ea',
      glass: '#5b7f9c',
      accent: '#d6b25a',
      sign: 'SULTAN ISKANDAR MUDA',
      style: 'domes'
    },
  },
  // Fatmawati Soekarno, Bengkulu: tiered "bubungan lima" roof.
  BKS: {
    side: -1, par: { off: 160 }, exits: [-1, -0.1, 0.45, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 260, n: 4, depth: 60, style: 'tiered' }],
    look: {
      roof: '#7b2f22',
      roof2: '#5d2318',
      wall: '#f2e7d4',
      glass: '#5b7f9c',
      accent: '#d7a43b',
      sign: 'FATMAWATI SOEKARNO',
      style: 'tiered'
    },
  },
  // H.A.S. Hanandjoeddin, Belitung.
  TJQ: {
    side: 1, par: { off: 160 }, exits: [-1, -0.2, 0.4, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 260, n: 4, depth: 60, style: 'melayu' }],
    look: {
      roof: '#2c6e7a',
      roof2: '#21545d',
      wall: '#f1ece2',
      glass: '#5b7f9c',
      accent: '#d9b04a',
      sign: 'H.A.S. HANANDJOEDDIN',
      style: 'melayu'
    },
  },
  // Silangit, Toba plateau: small terminal under a Batak (rumah bolon) saddle roof; no parallel taxiway.
  DTB: {
    side: -1, par: null, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 150, d: 230, n: 4, depth: 60, style: 'batak' }],
    look: {
      roof: '#3b2a24',
      roof2: '#2a1d18',
      wall: '#efe6d6',
      glass: '#5b7f9c',
      accent: '#c4352b',
      sign: 'SILANGIT',
      style: 'batak'
    },
  },
  // Raja Haji Fisabilillah, Tanjungpinang (Bintan).
  TNJ: {
    side: -1, par: { off: 160 }, exits: [-1, -0.15, 0.45, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 120, d: 260, n: 4, depth: 60, style: 'selembayung' }],
    look: {
      roof: '#2a6a4a',
      roof2: '#1f5038',
      wall: '#f2ecdf',
      glass: '#5b7f9c',
      accent: '#e3b53f',
      sign: 'RAJA HAJI FISABILILLAH',
      style: 'selembayung'
    },
  },
  // Silampari, Lubuklinggau: small terminal, no parallel taxiway.
  LLJ: {
    side: -1, par: null, exits: [-1, 1],
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 220, n: 3, depth: 50, style: 'limas' }],
    look: {
      roof: '#86372a',
      roof2: '#68291e',
      wall: '#f2e7d5',
      glass: '#5b7f9c',
      accent: '#d9a441',
      sign: 'SILAMPARI',
      style: 'limas'
    },
  },
  // Bandung: built from the supplied BDO.svg (gen/charts.js); no parallel taxiway, turn pads at both
  // ends, terminal south of the runway. Sundanese julang ngapak gables (roof ends flared like wings).
  BDO: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 200, n: 3, depth: 60, style: 'julang' }],
    look: {
      roof: '#6e3b24',
      roof2: '#4f2a19',
      wall: '#f1e9da',
      glass: '#5b7f9c',
      accent: '#c9973a',
      sign: 'HUSEIN SASTRANEGARA',
      style: 'julang'
    },
  },
  // airports, all built from the supplied charts (gen/charts.js). side: the terminal side of the runway
  // (sign of the chart stands' b; the turn pads go on that side and the layout sheets put it at the top);
  // pads: backtrack on the runway and turn on the pads.
  // Yogyakarta International (Kulon Progo): full parallel taxiway, long terminal north of runway 11/29,
  // a wide modern roof stepped like a Javanese joglo.
  YIA: {
    side: -1, par: null, exits: [-1, 1], padMesh: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 300, n: 8, depth: 90, style: 'joglo' }],
    look: {
      roof: '#8d939a',
      roof2: '#6f767e',
      wall: '#efeae0',
      glass: '#5b7f9c',
      accent: '#c9973a',
      sign: 'YOGYAKARTA INTERNATIONAL',
      style: 'joglo'
    },
  },
  // Adisutjipto, Yogyakarta: air force base; the civil apron is north of runway 09/27 under a joglo roof,
  // no civil parallel taxiway (aircraft backtrack).
  JOG: {
    side: -1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 200, n: 6, depth: 60, style: 'joglo' }],
    look: {
      roof: '#7a3a26',
      roof2: '#5a2a1a',
      wall: '#f1e7d4',
      glass: '#5b7f9c',
      accent: '#c9973a',
      sign: 'ADISUTJIPTO',
      style: 'joglo'
    },
  },
  // Adi Soemarmo, Surakarta (Solo): apron north of runway 08/26 near the 08 end, joglo roof, backtrack.
  SOC: {
    side: -1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 200, n: 6, depth: 60, style: 'joglo' }],
    look: {
      roof: '#5c3426',
      roof2: '#43251a',
      wall: '#f2ead9',
      glass: '#5b7f9c',
      accent: '#d2a447',
      sign: 'ADI SOEMARMO',
      style: 'joglo'
    },
  },
  // Ahmad Yani, Semarang: civil and main aprons south-west of runway 13/31 as drawn on the supplied chart,
  // no parallel taxiway (backtrack).
  SRG: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 200, n: 5, depth: 60, style: 'gable' }],
    look: {
      roof: '#3f6f8f',
      roof2: '#2f5670',
      wall: '#f1ede4',
      glass: '#5b7f9c',
      accent: '#d8b04a',
      sign: 'AHMAD YANI',
      style: 'gable'
    },
  },
  // Pondok Cabe, South Tangerang: small field (2,000 m), hangars and apron on the west side, backtrack.
  PCB: {
    side: 1, par: null, exits: [-1, 1], pads: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 200, n: 4, depth: 50, style: 'gable' }],
    look: {
      roof: '#9a4b32',
      roof2: '#7a3a26',
      wall: '#efe8dc',
      glass: '#5b7f9c',
      accent: '#d8a63c',
      sign: 'PONDOK CABE',
      style: 'gable'
    },
  },
  // Kertajati (West Java International, Majalengka): parallel taxiway NP, apron and terminal off its west
  // link; the terminal roof sweeps up like a peacock's tail.
  KJT: {
    side: 1, par: null, exits: [-1, 1], padMesh: true,
    terminals: [{ name: 'Terminal', pre: '', a: 0, d: 300, n: 8, depth: 90, style: 'wave' }],
    look: {
      roof: '#d7dde2',
      roof2: '#a9b5be',
      wall: '#eef1f2',
      glass: '#4f7593',
      accent: '#2e8a8a',
      sign: 'KERTAJATI',
      style: 'wave'
    },
  },
};
