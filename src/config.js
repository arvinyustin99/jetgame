// ---------------------------------------------------------------------------
// Game data. Aircraft types are pure data so new types can be added later:
// add an entry to AIRCRAFT (performance + geometry) and it shows up in the menu.
// ---------------------------------------------------------------------------

import { ARC_CARD, ARC_TEST } from './arc-test/card.js'; // arc-test
import { ROUTEMAP } from './gen/routemap-data.js';
import { project } from './geo.js';
import { FT } from './util.js';
import { applyAerodrome } from './aerodrome.js';

export const GAME_TITLE = 'JETLINE';
export const GAME_SUBTITLE = 'Gate to Gate';
export const WORLD_SEED = 7381;

// eight types. Every type inherits the 737-800's handling numbers and overrides its own
// dimensions, weights, speeds, engines and cabin. Geometry (geo) drives the parametric 3D model:
//   fusR fuselage radius (m) · sweep LE sweep factor vs the 737 · engX engine spanwise station ·
//   fan fan diameter (m) · track main-gear half track · axles per main bogie · wheelR tyre radius ·
//   stab tailplane span · flex wingtip upturn (m) · nacelle 'flat' (737 family) or 'round'.
// cl0Flaps is solved so lift-off happens near VR at the game weight (CL needed at VR minus ~4.3° of AoA).
// Seat maps: representative operators, rows as published (sources in CHANGELOG v1.6).
const B738 = {
  id: 'b738',
  maker: 'Boeing',
  name: '737-800',
  category: 'Narrow-body twinjet',
  // mass & geometry (SI)
  mass: 65000, // kg, typical operating weight in game
  mtow: 79016,
  wingArea: 124.6,
  span: 35.8,
  length: 39.5,
  height: 12.5,
  oswald: 0.78,
  // engines
  engines: 2,
  engineName: 'CFM56-7B27',
  engineMaker: 'CFM International',
  engineFamily: 'cfm',
  thrustMax: 242000, // N, both engines, sea level static
  idleThrust: 0.035,
  spoolUp: 2.6,
  spoolDown: 1.9,
  // aerodynamics
  cd0: 0.021,
  cdFlaps: 0.055,
  cdGear: 0.024,
  cdSpoiler: 0.07,
  cl0Clean: 0.3,
  cl0Flaps: 1.0,
  clAlphaPerDeg: 0.0925,
  stallAoaClean: 14,
  stallAoaFlaps: 15,
  spoilerLiftAir: 0.15,
  spoilerLiftGround: 0.55,
  // speeds (knots)
  vmo: 340,
  vfe: 185,
  vle: 270,
  v1: 145,
  vr: 150,
  vref: 145,
  v2: 160,
  flapsUpSpeed: 180,
  // handling
  maxPitchRate: 4.5,
  maxRollRate: 16,
  bankHold: 35,
  bankLimit: 50,
  tailstrikePitch: 10,
  wheelbase: 15.6,
  cgHeight: 3.0, // fuselage centreline height above ground with gear down
  maxSteer: 60,
  muRoll: 0.015,
  muBrake: 0.189,
  gearTime: 7,
  flapTime: 9,
  qRef: 3200,
  noseToCg: 18,
  minRunway: 1800, // m, shortest runway the scheduler sends this type to
  winglet: 'blended',
  wingletName: 'Blended winglets (Aviation Partners)',
  geo: {
    fusR: 1.88,
    sweep: 1,
    engX: 4.95,
    fan: 1.55,
    track: 2.86,
    axles: 1,
    wheelR: 0.57,
    stab: 14.35,
    flex: 0,
    nacelle: 'flat',
    chevron: false
  },
  operator: 'Garuda Indonesia (2-class)',
  cabin: [
    { cls: 'J', name: 'Business', layout: 'AC DF', rows: [6, 8], pitch: 42 },
    { cls: 'Y', name: 'Economy', layout: 'ABC DEF', rows: [21, 45], pitch: 31, exits: [30, 31] },
  ],
  model: 'b738',
  // drawn from the supplied GLB model (own livery)
  glb: 'b738', modelCredit: '"Boeing 737-800" by andriiharbut (Sketchfab), CC-BY-4.0',
  wheelbase: 15.84, cgHeight: 3.21, noseToCg: 18.86, // as measured on the model (its wheels touch the runway)
};

// the 737-800's GLB model, its credit and its measured gear geometry are not inherited
const B738_PARAM = { wheelbase: 15.6, cgHeight: 3.0, noseToCg: 18 };
// (types derive from the 737-800:) by the types derived from it
const type = (o) => ({
  ...B738,
  glb: undefined,
  modelCredit: undefined,
  ...B738_PARAM,
  ...o,
  geo: { ...B738.geo, ...(o.geo || {}) },
  model: o.id
});

export const AIRCRAFT = {
  b738: B738,
  b739: type({
    id: 'b739', name: '737-900ER', category: 'Narrow-body twinjet, stretched',
    mass: 72000, mtow: 85139, wingArea: 124.6, span: 35.8, length: 42.1, height: 12.5,
    engineName: 'CFM56-7B26', thrustMax: 2 * 121400, cl0Flaps: 1.06,
    v1: 150, vr: 155, v2: 162, vref: 150, vfe: 180,
    maxPitchRate: 4.3, maxRollRate: 15, tailstrikePitch: 9, minRunway: 2100,
    wheelbase: 17.52, cgHeight: 3.36, noseToCg: 20.56, // as measured on the GLB model (its wheels touch the runway; was 17.2 / 3.0 / 19.2)
    geo: { doors: [6.6] },
    // drawn from the supplied GLB model (its own Lion Air livery, PK-LGO)
    glb: 'b739', modelCredit: '"Boeing 737-900ER (Lion Air)" by prajaandromeda (Sketchfab), CC-BY-NC-4.0',
    operator: 'Lion Air (all-economy)',
    cabin: [{
      cls: 'Y',
      name: 'Economy',
      layout: 'ABC DEF',
      rows: [1, 39],
      skip: [13, 14],
      pitch: 28,
      exits: [20, 21, 32],
      partial: { 1: 'BC', 30: 'ABCDE', 31: 'BCDE' }
    }],
  }),
  // the 737 MAX 9 is replaced by the 737 MAX 8, drawn from the supplied GLB model (Lion Air livery).
  // Boeing / SKYbrary: length 39.52 m, span 35.9 m, height 12.3 m, MTOW 82,191 kg, 2 × CFM LEAP-1B (130 kN),
  // wing 127 m² (same wing as the MAX 9), wheelbase as the 737-800. cl0Flaps solved for lift-off at VR.
  b38m: type({
    id: 'b38m', name: '737 MAX 8', category: 'Narrow-body twinjet, re-engined',
    mass: 66000, mtow: 82191, wingArea: 127, span: 35.9, length: 39.5, height: 12.3,
    engineName: 'LEAP-1B27', engineFamily: 'cfm', thrustMax: 2 * 130000, thrustTune: 0.9, cl0Flaps: 1.06, cd0: 0.0205, // 10% less power (thrust/weight 0.40 → 0.36, the highest of the fleet before)
    spoolUp: 2.9, spoolDown: 2.1,
    v1: 143, vr: 147, v2: 155, vref: 144,
    maxPitchRate: 4.5, maxRollRate: 16, tailstrikePitch: 10, wheelbase: 15.6, cgHeight: 3.45, noseToCg: 18.55, minRunway: 1900,
    winglet: 'split', wingletName: 'Advanced Technology split-tip winglets',
    geo: { fan: 1.76, chevron: true },
    glb: 'b38m', modelCredit: '"737 MAX Lion Air" by Oyan3D (Sketchfab), CC-BY-4.0',
    operator: 'Lion Air (all-economy)',
    cabin: [{
      cls: 'Y',
      name: 'Economy',
      layout: 'ABC DEF',
      rows: [1, 32],
      skip: [13, 14],
      pitch: 29,
      exits: [16, 17]
    }],
  }),
  b788: type({
    id: 'b788', name: '787-8 Dreamliner', category: 'Wide-body twinjet',
    mass: 170000, mtow: 227930, wingArea: 377, span: 60.1, length: 56.7, height: 16.9, oswald: 0.82,
    engineName: 'Trent 1000', engineMaker: 'Rolls-Royce', engineFamily: 'rr', thrustMax: 2 * 284000,
    spoolUp: 3.3, spoolDown: 2.4, cd0: 0.018, cl0Flaps: 0.81, cl0Clean: 0.28,
    vmo: 340, vfe: 180, vle: 270, v1: 145, vr: 150, v2: 158, vref: 140, flapsUpSpeed: 190,
    maxPitchRate: 3.8, maxRollRate: 13, tailstrikePitch: 10.5, wheelbase: 22.8, cgHeight: 4.6, maxSteer: 65, noseToCg: 25.6,
    gearTime: 9, flapTime: 11, minRunway: 2500,
    winglet: 'raked', wingletName: 'Raked wingtips (no winglet)',
    glb: 'b788', glbLivery: true, modelCredit: '"Boeing 787 Dreamliner" by iSteven (Sketchfab), CC-BY-NC-4.0',
    geo: {
      fusR: 2.88,
      sweep: 1.25,
      engX: 9.8,
      fan: 2.85,
      track: 4.9,
      axles: 2,
      wheelR: 0.64,
      stab: 19.6,
      flex: 1.3,
      nacelle: 'round',
      chevron: true,
      doors: [-12.0, 6.8],
      owExits: false,
      winPitch: 0.61,
      winW: 0.28,
      winH: 0.47
    },
    operator: 'Scoot (2-class)',
    cabin: [
      { cls: 'J', name: 'ScootPlus', layout: 'AC DEF HK', rows: [1, 3], pitch: 38 },
      {
        cls: 'Y',
        name: 'Economy',
        layout: 'ABC DEF HJK',
        rows: [6, 41],
        skip: [13],
        pitch: 31,
        exits: [21],
        partial: { 41: 'ABC DE HJK' }
      },
    ],
  }),
  b772: type({
    id: 'b772', name: '777-200', category: 'Wide-body twinjet',
    mass: 200000, mtow: 247200, wingArea: 427.8, span: 60.9, length: 63.7, height: 18.5, oswald: 0.8,
    engineName: 'PW4077', engineMaker: 'Pratt & Whitney', engineFamily: 'pw', thrustMax: 2 * 342500, thrustTune: 1.035, // 10% less power
    spoolUp: 3.6, spoolDown: 2.6, cd0: 0.0185, cl0Flaps: 0.78, cl0Clean: 0.27,
    vmo: 330, vfe: 180, vle: 270, v1: 150, vr: 155, v2: 162, vref: 140, flapsUpSpeed: 195,
    maxPitchRate: 3.5, maxRollRate: 12, tailstrikePitch: 11, wheelbase: 25.9, cgHeight: 5.1, maxSteer: 70, noseToCg: 29,
    gearTime: 10, flapTime: 12, minRunway: 2800,
    winglet: 'none', wingletName: 'None (plain raked tip)',
    geo: {
      fusR: 3.1,
      sweep: 1.22,
      engX: 9.9,
      fan: 2.84,
      track: 5.5,
      axles: 3,
      wheelR: 0.66,
      stab: 21.5,
      flex: 0.6,
      nacelle: 'round',
      doors: [-14.5, 7.8],
      owExits: false,
      winPitch: 0.533,
      winW: 0.26,
      winH: 0.38
    },
    // drawn from the supplied GLB model (Emirates colours, parametric gear)
    glb: 'b772', modelCredit: 'supplied 777-200 model (Blender export; no author or licence in the file)',
    operator: 'Emirates (2-class)',
    cabin: [
      { cls: 'J', name: 'Business', layout: 'AC DEF HK', rows: [11, 16], pitch: 50, partial: { 16: 'AHK' } },
      {
        cls: 'Y',
        name: 'Economy',
        layout: 'ABC DEF HJK',
        rows: [31, 56],
        pitch: 32,
        exits: [41],
        partial: { 56: 'DEF' }
      },
    ],
  }),
  // A350-900 from the supplied GLB model (Airbus house colours, own gear).
  // Airbus: length 66.8 m, span 64.75 m, height 17.05 m, wing 442 m², MTOW 283,000 kg, 2 × Trent XWB-84
  // (374.5 kN), wheelbase 28.7 m, track 10.6 m. cl0Flaps / cd0 as the 787 (same class of wing).
  a359: type({
    id: 'a359', maker: 'Airbus', name: 'A350-900', category: 'Wide-body twinjet',
    mass: 205000, mtow: 283000, wingArea: 442, span: 64.75, length: 66.8, height: 17.05, oswald: 0.83,
    engineName: 'Trent XWB-84', engineMaker: 'Rolls-Royce', engineFamily: 'rr', thrustMax: 2 * 374500, thrustTune: 1.035, // 10% less power
    spoolUp: 3.5, spoolDown: 2.5, cd0: 0.0175, cl0Flaps: 0.8, cl0Clean: 0.28,
    vmo: 340, vfe: 185, vle: 250, v1: 148, vr: 153, v2: 160, vref: 140, flapsUpSpeed: 195,
    maxPitchRate: 3.6, maxRollRate: 12, tailstrikePitch: 11, wheelbase: 27.97, cgHeight: 5.92, maxSteer: 70, noseToCg: 31.47, // gear as measured on the model
    gearTime: 10, flapTime: 12, minRunway: 2700,
    winglet: 'blended', wingletName: 'Curved blended wingtips',
    glb: 'a359', modelCredit: '"A350" by manilov.ap (Sketchfab), CC-BY-4.0',
    geo: {
      fusR: 2.98,
      sweep: 1.3,
      engX: 10.3,
      fan: 3.0,
      track: 5.3,
      axles: 2,
      wheelR: 0.68,
      stab: 19.2,
      flex: 1.4,
      nacelle: 'round',
      chevron: false,
      doors: [-14.8, 8.2],
      owExits: false,
      winPitch: 0.61,
      winW: 0.28,
      winH: 0.42
    },
    operator: 'Singapore Airlines (medium-haul, 2-class)',
    cabin: [
      { cls: 'J', name: 'Business', layout: 'A DF K', rows: [11, 20], pitch: 60 },
      { cls: 'Y', name: 'Economy', layout: 'ABC DEF HJK', rows: [31, 60], pitch: 32, exits: [41] },
    ],
  }),
  b753: type({
    id: 'b753', name: '757-300', category: 'Narrow-body twinjet, long fuselage',
    mass: 105000, mtow: 123600, wingArea: 185.25, span: 41.1, length: 54.4, height: 13.6,
    engineName: 'RB211-535E4', engineMaker: 'Rolls-Royce', engineFamily: 'rr', thrustMax: 2 * 191700,
    spoolUp: 2.8, spoolDown: 2.0, cd0: 0.0205, cl0Flaps: 1.17,
    vmo: 350, vfe: 180, vle: 270, v1: 136, vr: 148, v2: 155, vref: 140,
    maxPitchRate: 4.1, maxRollRate: 14, tailstrikePitch: 8.5, wheelbase: 22.4, cgHeight: 3.95, noseToCg: 25.5,
    gearTime: 8, flapTime: 10, minRunway: 2300,
    wingletName: 'Blended winglets (Aviation Partners retrofit)',
    geo: {
      engX: 7.3,
      fan: 1.88,
      track: 3.66,
      axles: 2,
      wheelR: 0.55,
      stab: 15.2,
      nacelle: 'round',
      doors: [-8.5, 9.6]
    },
    // drawn from the supplied GLB model in its own Boeing house colours
    glb: 'b753', modelCredit: 'AIG (ALPHA-INDIA Group) 757-300 AI model, freeware (Boeing house colours)',
    operator: 'United Airlines (2-class)',
    cabin: [
      { cls: 'F', name: 'First', layout: 'AC DF', rows: [1, 6], pitch: 38 },
      {
        cls: 'Y',
        name: 'Economy / Economy Plus',
        layout: 'ABC DEF',
        rows: [7, 43],
        skip: [13],
        pitch: 31,
        exits: [21, 22, 35],
        partial: { 7: 'DEF', 22: 'BCDE', 43: 'ABCDE' }
      },
    ],
  }),
  // the A320-200 and A321neo are replaced by one A320neo, drawn from the supplied GLB model
  // (FAIB AI A320 in its own Airbus rollout paint, built winglets). Airbus: length 37.57 m, span 35.8 m (sharklets),
  // height 11.76 m, wing 122.6 m², MTOW 79,000 kg, 2 × CFM LEAP-1A26 (120.6 kN), wheelbase 12.64 m.
  a20n: type({
    id: 'a20n', maker: 'Airbus', name: 'A320neo', category: 'Narrow-body twinjet, re-engined',
    mass: 64000, mtow: 79000, wingArea: 122.6, span: 35.8, length: 37.57, height: 11.76,
    engineName: 'LEAP-1A26', engineMaker: 'CFM International', engineFamily: 'cfm', thrustMax: 2 * 120600,
    spoolUp: 2.9, spoolDown: 2.1, cd0: 0.0205, cl0Flaps: 1.15,
    v1: 140, vr: 143, v2: 148, vref: 136, vmo: 350, vfe: 177, vle: 250,
    maxRollRate: 15, tailstrikePitch: 11.5, wheelbase: 12.64, cgHeight: 3.4, noseToCg: 16.8, minRunway: 1900,
    winglet: 'sharklet', wingletName: 'Sharklets',
    geo: {
      fusR: 1.98,
      engX: 5.75,
      fan: 1.98,
      track: 3.8,
      wheelR: 0.58,
      stab: 12.45,
      nacelle: 'round',
      winPitch: 0.533,
      winW: 0.23,
      winH: 0.33
    },
    glb: 'a20n', modelCredit: 'supplied A320 model (FAIB AI aircraft, Airbus rollout paint by Erez Werber, 2013; no licence in the file)',
    operator: 'Citilink (all-economy)',
    cabin: [{ cls: 'Y', name: 'Economy', layout: 'ABC DEF', rows: [1, 30], pitch: 28, exits: [11, 12] }],
  }),
  // three types from supplied GLB models. cruise: typical Mach number; ceiling: maximum operating altitude (ft).
  // L-1011-500 (TriStar 500), three engines, the third in the tail. FAA TCDS A23WE (L-1011-385-3): MTOW 510,000 lb,
  // VMO 350 kt at sea level (375 kt from 10,000 ft) / M 0.90, 43,000 ft, flap limits 250 kt (4°) to 210 kt (33°), gear
  // down 300 kt. tristar500.net: 50.05 × 50.09 × 16.87 m, wing 328.96 m², wheelbase 18.79 m, track 10.97 m, 3 × RB211-524B (222.4 kN).
  // Speeds and cl0Flaps / cd0 for the game weight, as the other types.
  l101: type({
    id: 'l101', maker: 'Lockheed', name: 'L-1011-500 TriStar', category: 'Wide-body trijet',
    mass: 160000, mtow: 231332, wingArea: 329, span: 50.09, length: 50.05, height: 16.87, oswald: 0.8,
    engines: 3, engineName: 'RB211-524B', engineMaker: 'Rolls-Royce', engineFamily: 'rr', thrustMax: 3 * 222400, thrustTune: 0.9, // thrust / weight 0.38, as the other wide-bodies
    spoolUp: 3.4, spoolDown: 2.4, cd0: 0.0195, cl0Flaps: 0.98, cl0Clean: 0.28,
    vmo: 350, vfe: 210, vle: 300, v1: 139, vr: 146, v2: 155, vref: 138, flapsUpSpeed: 195,
    maxPitchRate: 3.7, maxRollRate: 13, tailstrikePitch: 12, wheelbase: 18.79, cgHeight: 4.8, maxSteer: 65, noseToCg: 26.5,
    gearTime: 10, flapTime: 12, minRunway: 2600, cruise: 0.83, ceiling: 43000,
    winglet: 'none', wingletName: 'None (extended tips)',
    geo: {
      fusR: 2.99,
      sweep: 1.22,
      engX: 10.5,
      fan: 2.15,
      track: 5.49,
      axles: 2,
      wheelR: 0.64,
      stab: 21.8,
      flex: 0,
      nacelle: 'round',
      doors: [-12.5, 7.0],
      owExits: false,
      winPitch: 0.51,
      winW: 0.24,
      winH: 0.35
    },
    glb: 'l101', modelCredit: '"L1011" by manilov.ap (Sketchfab), CC-BY-4.0',
    operator: 'Air Transat (all-economy, representative)',
    cabin: [{
      cls: 'Y',
      name: 'Economy',
      layout: 'ABC DEFG HJK',
      rows: [1, 32],
      skip: [13],
      pitch: 30,
      exits: [10, 22],
      partial: { 32: 'ABC HJK' }
    }],
  }),
  // A350-1000. Airbus: 73.79 × 64.75 × 17.08 m, wheelbase 32.48 m, track 10.73 m, MTOW 319,000 kg (322,000 kg since
  // 2024), 2 × Trent XWB-97 (431.5 kN); wing 464 m². Six-wheel bogies. Seat counts as published by Cathay Pacific (46 / 32 / 256).
  a35k: type({
    id: 'a35k', maker: 'Airbus', name: 'A350-1000', category: 'Wide-body twinjet, stretched',
    mass: 230000, mtow: 319000, wingArea: 464.3, span: 64.75, length: 73.79, height: 17.08, oswald: 0.83,
    engineName: 'Trent XWB-97', engineMaker: 'Rolls-Royce', engineFamily: 'rr', thrustMax: 2 * 431500,
    spoolUp: 3.6, spoolDown: 2.6, cd0: 0.0175, cl0Flaps: 0.9, cl0Clean: 0.28,
    vmo: 340, vfe: 185, vle: 250, v1: 147, vr: 152, v2: 160, vref: 142, flapsUpSpeed: 200,
    maxPitchRate: 3.4, maxRollRate: 12, tailstrikePitch: 9.9, wheelbase: 32.48, cgHeight: 5.45, maxSteer: 72, noseToCg: 34.97,
    gearTime: 10, flapTime: 12, minRunway: 2800, cruise: 0.85, ceiling: 41450,
    winglet: 'blended', wingletName: 'Curved blended wingtips',
    geo: {
      fusR: 2.98,
      sweep: 1.3,
      engX: 10.4,
      fan: 3.0,
      track: 5.37,
      axles: 3,
      wheelR: 0.68,
      stab: 19.2,
      flex: 1.4,
      nacelle: 'round',
      chevron: false,
      doors: [-17.5, 9.0],
      owExits: false,
      winPitch: 0.61,
      winW: 0.28,
      winH: 0.42
    },
    glb: 'a35k', modelCredit: '"Airbus A350-1000" by OUTPISTON (Sketchfab), CC-BY-NC-SA-4.0',
    operator: 'Cathay Pacific (3-class)',
    cabin: [
      {
        cls: 'J',
        name: 'Business',
        layout: 'A DG K',
        rows: [11, 23],
        skip: [13],
        pitch: 45,
        partial: { 23: 'DG' }
      },
      { cls: 'W', name: 'Premium Economy', layout: 'AC DEFG HK', rows: [30, 33], pitch: 40 },
      {
        cls: 'Y',
        name: 'Economy',
        layout: 'ABC DEF HJK',
        rows: [39, 67],
        pitch: 32,
        exits: [52],
        partial: { 67: 'AC HK' }
      },
    ],
  }),
  // 777-300ER. Boeing: 73.86 × 64.8 × 18.5 m, wing 436.8 m², MTOW 351,535 kg, 2 × GE90-115B (513.9 kN), wheelbase 31.2 m,
  // track 11.0 m. Seat counts of Qatar Airways' Qsuite version (42 / 312).
  // propeller aircraft for short runways. prop: flown with speeds and boxes of their own (mission.js propBox:
  // boxKt climb / cruise speeds, IAS; approach boxes scaled by VREF). powerW: shaft power, all engines; propEff the
  // propellers' efficiency; vfeN the limits for flap 1 / 2 / 3; ceiling the certified maximum altitude.
  // powerW and thrustMax are raised over the data sheet as asked: the ATRs by 10 % and then 20 % (x 1.32), the Cessna by 20 %.
  // ATR 72-600: ATR data sheet: 27.17 x 27.05 x 7.65 m, wing 61 m2, MTOW 23,000 kg, 2 x PW127M 2,475 shp, VMO 250 kt,
  // ceiling 25,000 ft, cruise 275 kt true; flaps 15 / 25 / 35 degrees
  at76: type({
    id: 'at76', maker: 'ATR', name: '72-600', category: 'Twin turboprop, regional', prop: true,
    mass: 21500, mtow: 23000, wingArea: 61, span: 27.05, length: 27.17, height: 7.65, oswald: 0.8,
    engineName: 'PW127M', engineMaker: 'Pratt & Whitney Canada', engineFamily: 'prop',
    thrustMax: 102960, powerW: 2 * 2437e3, propEff: 0.82, powerLapse: 0.6, propRps: 20, idleThrust: 0.012, spoolUp: 1.4, spoolDown: 1.1,
    cd0: 0.027, cdFlaps: 0.06, cdGear: 0.022, cdSpoiler: 0.05, cl0Clean: 0.35, cl0Flaps: 1.55, stallAoaClean: 14, stallAoaFlaps: 14,
    vmo: 250, vfe: 150, vfeN: [185, 165, 150], vle: 185, v1: 105, vr: 108, v2: 114, vref: 107, flapsUpSpeed: 140,
    boxKt: [165, 210], maxPitchRate: 4.5, maxRollRate: 17, bankHold: 30, bankLimit: 45, tailstrikePitch: 8,
    muBrake: 0.189, qRef: 1700, gearTime: 6, flapTime: 8, minRunway: 1290, cruiseKt: 275, ceiling: 25000,
    wheelbase: 10.79, cgHeight: 2.05, noseToCg: 11.61, // as measured on the model
    winglet: 'none', wingletName: 'None', geo: {
      fusR: 1.4,
      sweep: 0.2,
      engX: 4.1,
      fan: 1.0,
      track: 2.05,
      wheelR: 0.36,
      stab: 7.2,
      doors: [4.2]
    },
    glb: 'at76', modelCredit: '"ATR 72 - 600" by Oyan3D (Sketchfab), CC-BY-4.0',
    operator: 'Wings Air (all-economy)', cabin: [{
      cls: 'Y',
      name: 'Economy',
      layout: 'AC DF',
      rows: [1, 18],
      pitch: 30,
      exits: [1]
    }],
  }),
  // ATR 42-600: 22.67 x 24.57 x 7.59 m, wing 54.5 m2, MTOW 18,600 kg, 2 x PW127M 2,400 shp, cruise 300 kt true
  at46: type({
    id: 'at46', maker: 'ATR', name: '42-600', category: 'Twin turboprop, regional', prop: true,
    mass: 17000, mtow: 18600, wingArea: 54.5, span: 24.57, length: 22.67, height: 7.59, oswald: 0.8,
    engineName: 'PW127M', engineMaker: 'Pratt & Whitney Canada', engineFamily: 'prop',
    thrustMax: 95040, powerW: 2 * 2363e3, propEff: 0.82, powerLapse: 0.6, propRps: 20, idleThrust: 0.012, spoolUp: 1.4, spoolDown: 1.1,
    cd0: 0.0255, cdFlaps: 0.06, cdGear: 0.022, cdSpoiler: 0.05, cl0Clean: 0.35, cl0Flaps: 1.6, stallAoaClean: 14, stallAoaFlaps: 14,
    vmo: 250, vfe: 150, vfeN: [180, 160, 150], vle: 185, v1: 98, vr: 102, v2: 108, vref: 100, flapsUpSpeed: 132,
    boxKt: [165, 210], maxPitchRate: 4.8, maxRollRate: 18, bankHold: 30, bankLimit: 45, tailstrikePitch: 10,
    muBrake: 0.189, qRef: 1500, gearTime: 6, flapTime: 8, minRunway: 1100, cruiseKt: 300, ceiling: 25000,
    wheelbase: 8.77, cgHeight: 2.25, noseToCg: 9.43, // as measured on the model
    winglet: 'none', wingletName: 'None', geo: {
      fusR: 1.4,
      sweep: 0.2,
      engX: 4.06,
      fan: 1.0,
      track: 2.05,
      wheelR: 0.38,
      stab: 7.0,
      doors: [4.2]
    },
    glb: 'at46', modelCredit: '"ATR 42-600" by AF267 (Sketchfab), CC-BY-4.0',
    operator: 'Japan Air Commuter (all-economy)', cabin: [{
      cls: 'Y',
      name: 'Economy',
      layout: 'AC DF',
      rows: [1, 12],
      pitch: 30,
      exits: [1]
    }],
  }),
  // Cessna 180 Skywagon: 7.85 x 10.9 x 2.36 m, wing 16.2 m2, MTOW 1,270 kg, Continental O-470 230 hp (a piston engine, so
  // it is not on the turboprop schedule), never-exceed 167 kt, ceiling 17,700 ft, cruise 141 kt; flaps 10 / 20 / 40 degrees
  c180: type({
    id: 'c180', maker: 'Cessna', name: '180 Skywagon', category: 'Single piston, tail wheel', prop: true, fixedGear: true,
    mass: 1160, mtow: 1270, wingArea: 16.2, span: 10.9, length: 7.85, height: 2.36, oswald: 0.75,
    engines: 1, engineName: 'O-470', engineMaker: 'Continental', engineFamily: 'prop',
    thrustMax: 4440, powerW: 205.8e3, propEff: 0.8, powerLapse: 1.05, propRps: 43, idleThrust: 0.02, spoolUp: 0.5, spoolDown: 0.5,
    cd0: 0.029, cdFlaps: 0.055, cdGear: 0, cdSpoiler: 0.05, cl0Clean: 0.3, cl0Flaps: 0.8, stallAoaClean: 14.5, stallAoaFlaps: 14,
    vmo: 167, vfe: 87, vfeN: [96, 91, 87], vle: 167, v1: 50, vr: 55, v2: 62, vref: 62, flapsUpSpeed: 75,
    boxKt: [85, 130], maxPitchRate: 6, maxRollRate: 26, bankHold: 35, bankLimit: 55, tailstrikePitch: 14,
    muBrake: 0.1575, qRef: 480, gearTime: 1, flapTime: 4, minRunway: 400, cruiseKt: 141, ceiling: 17700,
    wheelbase: 5.95, cgHeight: 1.74, noseToCg: 1.95, // as measured on the model
    winglet: 'none', wingletName: 'None', geo: {
      fusR: 0.6,
      sweep: 0,
      engX: 1,
      fan: 0.6,
      track: 1.2,
      wheelR: 0.45,
      stab: 3.2,
      doors: [1.6]
    },
    glb: 'c180', modelCredit: '"Cessna 180 Skywagon (Bush version)" by helijah (Sketchfab), Sketchfab Standard licence',
    operator: 'Private', cabin: [{ cls: 'Y', name: 'Cabin', layout: 'A C', rows: [1, 2], pitch: 34 }],
  }),
  b77w: type({
    id: 'b77w', name: '777-300ER', category: 'Wide-body twinjet, stretched',
    mass: 245000, mtow: 351535, wingArea: 436.8, span: 64.8, length: 73.86, height: 18.5, oswald: 0.82,
    engineName: 'GE90-115B', engineMaker: 'General Electric', engineFamily: 'ge', thrustMax: 2 * 513900, thrustTune: 0.9, // thrust / weight 0.38, as the other wide-bodies
    spoolUp: 3.8, spoolDown: 2.7, cd0: 0.0185, cl0Flaps: 0.96, cl0Clean: 0.27,
    vmo: 330, vfe: 180, vle: 270, v1: 152, vr: 158, v2: 165, vref: 146, flapsUpSpeed: 205,
    maxPitchRate: 3.2, maxRollRate: 11.5, tailstrikePitch: 9, wheelbase: 31.15, cgHeight: 5.68, maxSteer: 70, noseToCg: 36.17, // gear as measured on the model
    gearTime: 10, flapTime: 12, minRunway: 2900, cruise: 0.84, ceiling: 43100,
    winglet: 'raked', wingletName: 'Raked wingtips (no winglet)',
    geo: {
      fusR: 3.1,
      sweep: 1.22,
      engX: 9.7,
      fan: 3.25,
      track: 5.43,
      axles: 3,
      wheelR: 0.67,
      stab: 21.5,
      flex: 0.8,
      nacelle: 'round',
      doors: [-19.0, 8.0],
      owExits: false,
      winPitch: 0.533,
      winW: 0.26,
      winH: 0.38
    },
    glb: 'b77w', modelCredit: '"777-300ER Qatar Airways F1 2025 Livery" by prometheus (Sketchfab), CC-BY-4.0',
    operator: 'Qatar Airways (2-class)',
    cabin: [
      { cls: 'J', name: 'Business', layout: 'A EF K', rows: [1, 11], pitch: 50, partial: { 11: 'EF' } },
      {
        cls: 'Y',
        name: 'Economy',
        layout: 'ABC DEFG HJK',
        rows: [16, 47],
        pitch: 31,
        exits: [29],
        partial: { 16: 'DEFG', 47: 'ABC EF HJK' }
      },
    ],
  }),
};
// saves and careers from before v1.8 may name the retired 737 MAX 9: they fly the MAX 8 (not listed twice)
Object.defineProperty(AIRCRAFT, 'b39m', { value: AIRCRAFT.b38m, enumerable: false });
// saves and careers that name the retired A320-200 or A321neo fly the A320neo
for (const old of ['a320', 'a21n'])
  Object.defineProperty(AIRCRAFT, old, { value: AIRCRAFT.a20n, enumerable: false });

// Seat list for a cabin definition: [{row, letter, cls, x (0..1 across), exit}]
export function seatMap(spec) {
  const seats = [];
  for (const c of spec.cabin) {
    const skip = new Set(c.skip || []);
    for (let r = c.rows[0]; r <= c.rows[1]; r++) {
      if (skip.has(r)) continue;
      const lay = (c.partial && c.partial[r]) || null;
      const full = c.layout.replace(/ /g, '');
      for (const L of full) {
        if (lay && !lay.includes(L)) continue;
        seats.push({ row: r, letter: L, cls: c.cls, exit: (c.exits || []).includes(r) });
      }
    }
  }
  return seats;
}
export function seatCount(spec) { return seatMap(spec).length; }

// Fictional airlines only.
export const LIVERIES = [
  {
    id: 'azura',
    name: 'Azura Sky',
    reg: 'PK-AZR',
    style: 'swoosh',
    body: '#f7f8fa',
    belly: '#dfe5ea',
    primary: '#0b9fb5',
    secondary: '#08506e',
    accent: '#ffc83d',
    engine: '#0b9fb5',
    winglet: '#0b9fb5',
    title: '#08506e',
    logo: 'wave'
  },
  {
    id: 'kestrel',
    name: 'Kestrel Air',
    reg: 'PK-KTA',
    style: 'tailwrap',
    body: '#ffffff',
    belly: '#2a3348',
    primary: '#f26b1d',
    secondary: '#20283a',
    accent: '#ffffff',
    engine: '#20283a',
    winglet: '#f26b1d',
    title: '#20283a',
    logo: 'bird'
  },
  {
    id: 'monsoon',
    name: 'Monsoon Airways',
    reg: 'PK-MSW',
    style: 'stripe',
    body: '#f4f6f9',
    belly: '#f4f6f9',
    primary: '#1f3c99',
    secondary: '#ffd23f',
    accent: '#ffd23f',
    engine: '#1f3c99',
    winglet: '#ffd23f',
    title: '#1f3c99',
    logo: 'sun'
  },
  {
    id: 'coral',
    name: 'Coral Wings',
    reg: 'PK-CRW',
    style: 'belly',
    body: '#ffffff',
    belly: '#ff6f61',
    primary: '#ff6f61',
    secondary: '#7a1f3d',
    accent: '#ffd1c2',
    engine: '#7a1f3d',
    winglet: '#ff6f61',
    title: '#7a1f3d',
    logo: 'petal'
  },
  {
    id: 'equator',
    name: 'Equator Jet',
    reg: 'PK-EQJ',
    style: 'swoosh',
    body: '#f5f7f5',
    belly: '#d8e2da',
    primary: '#1e9b52',
    secondary: '#0c4a2a',
    accent: '#c7e86b',
    engine: '#f5f7f5',
    winglet: '#1e9b52',
    title: '#0c4a2a',
    logo: 'globe'
  },
  {
    id: 'plain',
    name: 'Ferry White',
    reg: 'PK-FRY',
    style: 'plain',
    body: '#ffffff',
    belly: '#c9ced6',
    primary: '#5a6472',
    secondary: '#9aa3ad',
    accent: '#d6262e',
    engine: '#c9ced6',
    winglet: '#ffffff',
    title: '#5a6472',
    logo: 'stripes'
  },
];

// Real airports (data/airports.json via src/gen/routemap-data.js): position = midpoint of the active runway,
// heading = true heading of idents[0], elevation; every other open runway (rwOther, world coordinates of its
// thresholds) is drawn too. The ground layout (taxiways, aprons, terminals, stands, identity buildings) is
// in layouts.js. Local frame: a = along the active runway (positive toward idents[0]), b = right of it.
const shortName = (n) =>
  n.replace(/ International Airport$/, ' Intl')
    .replace(/ Airport$/, '')
    .replace(/^Sultan Mahmud Badaruddin II/, 'S. M. Badaruddin II');
export const AIRPORTS = Object.values(ROUTEMAP.airports).map((a) => {
  const p = project(a.lat, a.lon);
  const P = ([lat, lon]) => project(lat, lon);
  return {
    id: a.iata, icao: a.icao, name: shortName(a.name), fullName: a.name, city: a.city, lat: a.lat, lon: a.lon,
    x: p.x, z: p.z, heading: a.rwy.hdg, elev: a.elevFt * FT, length: a.rwy.len, width: a.rwy.wid, idents: a.rwy.idents,
    rwOther: (a.rwOther || []).map((r) => ({
      idents: r.idents,
      le: P(r.le),
      he: P(r.he),
      len: r.len,
      wid: r.wid
    })),
    daily: a.dep,
  };
}).map(applyAerodrome); // graph-built aerodromes (data/aerodromes) take their runways from the graph

// Times of day. the game clock drives sun and light together (world.js skyAt). The presets below are the looks at their
// own `clock`; between them the light is mixed along LIGHT_KEYS. sunElev/sunAz (degrees, azimuth clockwise from north) are the
// sun model's values at `clock` (world.js sunDirFromClock: rises due east at 06:00, 8° south of the zenith at noon, sets due
// west at 18:00), kept for reference. night => night HUD + airport/city lights (switched at the midpoint between two keys).
export const TIMES_OF_DAY = [
  {
    id: 'dawn', name: 'Dawn', clock: 5 * 60 + 10, sunElev: -12.5, sunAz: 89, night: false,
    sky: {
      top: '#1c2950',
      mid: '#4b5d8f',
      hor: '#e2a3a0'
    }, glow: '#ff9c7a', glowAmt: 0.9, fog: '#8f8fa6', stars: 0.35,
    sun: { color: '#9fb0e0', int: 0.55 }, hemi: { sky: '#8a98c8', ground: '#3a3a4a', int: 0.75 }, water: '#2a3f66', city: 0.6, sunDisk: 0
  },
  {
    id: 'sunrise', name: 'Sunrise', clock: 6 * 60, sunElev: 0, sunAz: 90, night: false,
    sky: {
      top: '#3f64a8',
      mid: '#93a9d2',
      hor: '#ffbf7a'
    }, glow: '#ff8a3c', glowAmt: 1.0, fog: '#d6b49a', stars: 0,
    sun: { color: '#ffb06a', int: 1.5 }, hemi: { sky: '#c9c4d8', ground: '#5a4f45', int: 0.95 }, water: '#3d5f8a', city: 0.15, sunDisk: 1
  },
  {
    id: 'morning', name: 'Morning', clock: 8 * 60 + 30, sunElev: 37, sunAz: 96, night: false,
    sky: {
      top: '#1f5fb8',
      mid: '#5f9ce0',
      hor: '#c6dcef'
    }, glow: '#fff0d0', glowAmt: 0.14, fog: '#c9dbea', stars: 0,
    sun: { color: '#fff1da', int: 2.5 }, hemi: { sky: '#cfe3ff', ground: '#5d6b45', int: 1.2 }, water: '#2a6f95', city: 0, sunDisk: 1
  },
  {
    id: 'noon', name: 'Noon', clock: 12 * 60, sunElev: 82, sunAz: 180, night: false,
    sky: {
      top: '#1450b0',
      mid: '#4c90e0',
      hor: '#d3e4f3'
    }, glow: '#ffffff', glowAmt: 0.1, fog: '#d3e2ee', stars: 0,
    sun: { color: '#ffffff', int: 3.0 }, hemi: { sky: '#d9eaff', ground: '#66734c', int: 1.3 }, water: '#22709e', city: 0, sunDisk: 1
  },
  {
    id: 'afternoon', name: 'Afternoon', clock: 15 * 60, sunElev: 44, sunAz: 262, night: false,
    sky: {
      top: '#1f5cb0',
      mid: '#6fa3d8',
      hor: '#dfe0d6'
    }, glow: '#ffdca0', glowAmt: 0.14, fog: '#d2d8d8', stars: 0,
    sun: { color: '#ffe6b8', int: 2.5 }, hemi: { sky: '#e3dcc8', ground: '#6a6a45', int: 1.15 }, water: '#2f6a8a', city: 0, sunDisk: 1
  },
  {
    id: 'daybreak', name: 'Daybreak', clock: 18 * 60 + 5, sunElev: -1.2, sunAz: 270, night: true, // 5 min earlier, so sunset starts within -2 to +4 degrees
    sky: {
      top: '#141a44',
      mid: '#4a3f7a',
      hor: '#ff8a56'
    }, glow: '#ff6a3a', glowAmt: 1.1, fog: '#5c4a6a', stars: 0.3,
    sun: { color: '#ff9a70', int: 0.45 }, hemi: { sky: '#6a5a9a', ground: '#2a2230', int: 0.55 }, water: '#2a2c55', city: 0.8, sunDisk: 1
  },
  {
    id: 'night', name: 'Night', clock: 20 * 60 + 30, sunElev: -37, sunAz: 272, night: true,
    sky: {
      top: '#03060f',
      mid: '#0a1430',
      hor: '#1b2a48'
    }, glow: '#2a3a66', glowAmt: 0.25, fog: '#0d1626', stars: 1,
    sun: { color: '#8fa6ff', int: 0.3 }, hemi: { sky: '#33406a', ground: '#0c0c14', int: 0.35 }, water: '#0b1a30', city: 1, sunDisk: 0,
    moon: { elev: 38, az: 150 }
  },
];
export const TOD = Object.fromEntries(TIMES_OF_DAY.map((t) => [t.id, t]));

// every SKY_STEP game minutes (at 10:00, 10:10, 10:20 …) the sun is placed anew and the light follows its height, over
// SKY_EASE seconds of real time. LIGHT_KEYS: [clock, preset] or [clock, preset, second preset, share of the second]. The extra
// keys keep orange light to a low sun: warm below about 15°, golden at 5°, and full night with the sun 15° down.
export const SKY_STEP = 10, SKY_EASE = 8;
export const LIGHT_KEYS = [
  [4 * 60 + 30, 'night'], [5 * 60, 'dawn'], [5 * 60 + 10, 'dawn'], [6 * 60, 'sunrise'], [7 * 60, 'sunrise', 'morning', 0.75],
  [8 * 60 + 30, 'morning'], [12 * 60, 'noon'], [15 * 60, 'afternoon'], [16 * 60 + 50, 'afternoon', 'sunrise', 0.2],
  [17 * 60 + 40, 'afternoon', 'sunrise', 0.8], [18 * 60 + 5, 'daybreak'], [19 * 60, 'night'],
];

// weather (world.js setWeather / weather.js). 'fair' is the look of every version before v1.14.
// a / b: the menu button's gradient.
export const WEATHERS = [
  { id: 'fair', name: 'Fair', desc: 'Scattered fair-weather cumulus', a: '#cfe0ee', b: '#3d78c4' },
  {
    id: 'cloudy',
    name: 'Cloudy',
    desc: 'Regions of massive broken cloud with gaps and cumulonimbus to 52,000 ft over about 40 % of the journey, gloomy below; small cumulus, cap clouds on the mountains and cirrus between them',
    a: '#b9bec4',
    b: '#5d6670'
  },
];
// a stored choice → a current one (the separate cumulonimbus option is now part of Cloudy)
export const weatherId = (id) => (id === 'cb' || id === 'cumulonimbus'
  ? 'cloudy'
  : WEATHERS.some((w) => w.id === id) ? id : 'fair');

// Final approach boxes, distance from threshold on a 3 deg glide path.
// Fixed daily departures on top of the popularity-weighted slot schedule: Jakarta ⇄ Singapore at
// 05:00, 09:00, 11:00, 14:00 and 19:00 both ways. tod = sky preset used for that departure time.
const NARROW = ['b738', 'a20n', 'b38m', 'b739'],
  MIXED = ['b738', 'a20n', 'b38m', 'b739', 'b788', 'a359', 'b772', 'l101'],
  WIDE = ['b788', 'a359', 'b772', 'l101'],
  PROPS = ['at76', 'at76', 'at46'];
export const FIXED_DEPARTURES = [
  {
    route: 'CGK-SIN',
    flight: 951,
    times: [[300, 'dawn'], [540, 'morning'], [660, 'noon'], [840, 'afternoon'], [1140, 'night']],
    aircraft: ['a20n', 'b772', 'b738', 'b788', 'a359']
  },
  {
    route: 'SIN-CGK',
    flight: 952,
    times: [[300, 'dawn'], [540, 'morning'], [660, 'noon'], [840, 'afternoon'], [1140, 'night']],
    aircraft: ['b739', 'b788', 'a20n', 'b772', 'b38m']
  },
  // North Sulawesi. only: the route is flown at these times and never drawn for the ordinary
  // slots; days: weekdays (0 Sunday … 6 Saturday) it runs, every day when left out; pool: types drawn per day (those
  // the runways take, as assignAircraft), the route's usual equipment when left out. Jakarta and Makassar to Manado
  // allow wide-bodies (those Manado's 2,650 m runway takes: 787-8, L-1011); the islands narrow-bodies only.
  {
    route: 'CGK-MDC',
    flight: 740,
    only: true,
    times: [[510, 'morning'], [1090, 'daybreak']],
    pool: ['b788', 'l101', 'a359', 'b772', 'b739', 'b38m', 'a20n']
  },
  {
    route: 'MDC-CGK',
    flight: 741,
    only: true,
    times: [[510, 'morning'], [1090, 'daybreak']],
    pool: ['b788', 'l101', 'a359', 'b772', 'b739', 'b38m', 'a20n']
  },
  {
    route: 'MDC-UPG',
    flight: 620,
    only: true,
    times: [[720, 'noon'], [1230, 'night']],
    pool: ['b788', 'l101', 'b739', 'b38m', 'a20n', 'b738']
  },
  {
    route: 'UPG-MDC',
    flight: 621,
    only: true,
    times: [[720, 'noon'], [1230, 'night']],
    pool: ['b788', 'l101', 'b739', 'b38m', 'a20n', 'b738']
  },
  { route: 'MDC-BRG', flight: 730, only: true, times: [[540, 'morning']], pool: PROPS },
  { route: 'BRG-MDC', flight: 731, only: true, times: [[630, 'morning']], pool: PROPS },
  { route: 'MDC-NAH', flight: 732, only: true, times: [[600, 'morning']], pool: PROPS },
  { route: 'NAH-MDC', flight: 733, only: true, times: [[720, 'noon']], pool: PROPS },
  { route: 'MDC-MNA', flight: 734, only: true, times: [[780, 'noon']], pool: PROPS },
  { route: 'MNA-MDC', flight: 735, only: true, times: [[900, 'afternoon']], pool: PROPS },
  { route: 'MDC-IAX', flight: 736, only: true, times: [[840, 'afternoon']], pool: PROPS },
  { route: 'IAX-MDC', flight: 737, only: true, times: [[990, 'afternoon']], pool: PROPS },
  // three flights a day each way at sunrise, in the afternoon and at night, narrow and wide-bodies (Bandung takes
  // narrow-bodies only); Singapore to Kertajati on Saturdays and Sundays, morning and sunset
  {
    route: 'CGK-SUB',
    flight: 800,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SUB-CGK',
    flight: 806,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SIN-SUB',
    flight: 812,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SUB-SIN',
    flight: 818,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'CGK-DPS',
    flight: 824,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'DPS-CGK',
    flight: 830,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SIN-DPS',
    flight: 836,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'DPS-SIN',
    flight: 842,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'UPG-DPS',
    flight: 848,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'DPS-UPG',
    flight: 854,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SUB-DPS',
    flight: 860,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'DPS-SUB',
    flight: 866,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'BDO-DPS',
    flight: 872,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'DPS-BDO',
    flight: 878,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'BDO-SUB',
    flight: 884,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'SUB-BDO',
    flight: 890,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KNO-DPS',
    flight: 896,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'DPS-KNO',
    flight: 902,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SIN-KJT',
    flight: 908,
    only: true,
    days: [6, 0],
    times: [[510, 'morning'], [1085, 'daybreak']],
    pool: MIXED
  },
  {
    route: 'KJT-SIN',
    flight: 912,
    only: true,
    days: [6, 0],
    times: [[510, 'morning'], [1085, 'daybreak']],
    pool: MIXED
  },
  // Kuala Lumpur, on its own SIDs and STARs
  {
    route: 'KNO-KUL',
    flight: 916,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'KUL-KNO',
    flight: 922,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'CGK-KUL',
    flight: 928,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'KUL-CGK',
    flight: 934,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SIN-KUL',
    flight: 940,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'KUL-SIN',
    flight: 946,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  // the HLP charts and the KUL network: three times a day, with the types the owner named for each pair
  {
    route: 'KUL-PKU',
    flight: 952,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'PKU-KUL',
    flight: 958,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KUL-PDG',
    flight: 964,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'PDG-KUL',
    flight: 970,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KUL-KJT',
    flight: 976,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KJT-KUL',
    flight: 982,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KUL-BDO',
    flight: 988,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'BDO-KUL',
    flight: 994,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KUL-HLP',
    flight: 1000,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'HLP-KUL',
    flight: 1006,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'KUL-SUB',
    flight: 1012,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'SUB-KUL',
    flight: 1018,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KUL-DPS',
    flight: 1024,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'DPS-KUL',
    flight: 1030,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'KUL-YIA',
    flight: 1036,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'YIA-KUL',
    flight: 1042,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KUL-UPG',
    flight: 1048,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'UPG-KUL',
    flight: 1054,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'HLP-SIN',
    flight: 1060,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'SIN-HLP',
    flight: 1066,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'HLP-PDG',
    flight: 1072,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'PDG-HLP',
    flight: 1078,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'HLP-YIA',
    flight: 1084,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: WIDE
  },
  {
    route: 'YIA-HLP',
    flight: 1090,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: WIDE
  },
  {
    route: 'HLP-DPS',
    flight: 1096,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: WIDE
  },
  {
    route: 'DPS-HLP',
    flight: 1102,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: WIDE
  },
  {
    route: 'HLP-KNO',
    flight: 1108,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: WIDE
  },
  {
    route: 'KNO-HLP',
    flight: 1114,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: WIDE
  },
  {
    route: 'HLP-UPG',
    flight: 1120,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  {
    route: 'UPG-HLP',
    flight: 1126,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: MIXED
  },
  // Banda Aceh, on its own SIDs and STARs, every day
  {
    route: 'BTJ-KNO',
    flight: 1320,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'KNO-BTJ',
    flight: 1326,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'BTJ-CGK',
    flight: 1332,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  {
    route: 'CGK-BTJ',
    flight: 1338,
    only: true,
    times: [[360, 'sunrise'], [900, 'afternoon'], [1230, 'night']],
    pool: NARROW
  },
  // turboprop routes, every day (PROPS: ATR 72-600 and ATR 42-600, by what the runways take)
  { route: 'CGK-BDO', flight: 1200, only: true, times: [[420, 'sunrise'], [840, 'afternoon']], pool: PROPS },
  { route: 'BDO-CGK', flight: 1204, only: true, times: [[510, 'morning'], [930, 'afternoon']], pool: PROPS },
  // Sabang: turboprops from and to Banda Aceh only, on Saturdays at noon and on Sundays at sunset
  { route: 'BTJ-SBG', flight: 1216, only: true, days: [6], times: [[720, 'noon']], pool: PROPS },
  { route: 'SBG-BTJ', flight: 1220, only: true, days: [6], times: [[780, 'noon']], pool: PROPS },
  { route: 'BTJ-SBG', flight: 1218, only: true, days: [0], times: [[1065, 'daybreak']], pool: PROPS },
  { route: 'SBG-BTJ', flight: 1222, only: true, days: [0], times: [[1120, 'daybreak']], pool: PROPS },
  { route: 'BTJ-PEN', flight: 1224, only: true, times: [[600, 'morning']], pool: PROPS },
  { route: 'PEN-BTJ', flight: 1228, only: true, times: [[690, 'noon']], pool: PROPS },
  { route: 'YIA-SOC', flight: 1232, only: true, times: [[690, 'noon']], pool: PROPS },
  { route: 'SOC-YIA', flight: 1236, only: true, times: [[780, 'noon']], pool: PROPS },
  { route: 'KNO-DTB', flight: 1240, only: true, times: [[420, 'sunrise']], pool: PROPS },
  { route: 'DTB-KNO', flight: 1244, only: true, times: [[510, 'morning']], pool: PROPS },
  { route: 'KNO-FLZ', flight: 1248, only: true, times: [[480, 'morning']], pool: PROPS },
  { route: 'FLZ-KNO', flight: 1252, only: true, times: [[570, 'morning']], pool: PROPS },
  { route: 'FLZ-GNS', flight: 1256, only: true, times: [[540, 'morning']], pool: PROPS },
  { route: 'GNS-FLZ', flight: 1260, only: true, times: [[630, 'morning']], pool: PROPS },
  { route: 'KNO-GNS', flight: 1264, only: true, times: [[600, 'morning']], pool: PROPS },
  { route: 'GNS-KNO', flight: 1268, only: true, times: [[690, 'noon']], pool: PROPS },
  { route: 'PDG-GNS', flight: 1272, only: true, times: [[690, 'noon']], pool: PROPS },
  { route: 'GNS-PDG', flight: 1276, only: true, times: [[780, 'noon']], pool: PROPS },
  { route: 'PDG-FLZ', flight: 1280, only: true, times: [[420, 'sunrise']], pool: PROPS },
  { route: 'FLZ-PDG', flight: 1284, only: true, times: [[510, 'morning']], pool: PROPS },
  { route: 'MNA-IAX', flight: 1288, only: true, times: [[480, 'morning']], pool: PROPS },
  { route: 'IAX-MNA', flight: 1292, only: true, times: [[570, 'morning']], pool: PROPS },
  { route: 'HLP-BDO', flight: 1296, only: true, times: [[480, 'morning'], [870, 'afternoon']], pool: PROPS },
  { route: 'BDO-HLP', flight: 1300, only: true, times: [[570, 'morning'], [960, 'afternoon']], pool: PROPS },
  { route: 'BDO-KJT', flight: 1304, only: true, times: [[450, 'morning'], [840, 'afternoon']], pool: PROPS },
  { route: 'KJT-BDO', flight: 1308, only: true, times: [[540, 'morning'], [930, 'afternoon']], pool: PROPS },
  { route: 'PDG-PKU', flight: 1312, only: true, times: [[480, 'morning'], [870, 'afternoon']], pool: PROPS },
  { route: 'PKU-PDG', flight: 1316, only: true, times: [[570, 'morning'], [960, 'afternoon']], pool: PROPS },
];
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const APPROACH_BOXES = [
  { nm: 8, spd: [160, 200] },
  { nm: 6, spd: [145, 185] },
  { nm: 4, spd: [140, 165] },
  { nm: 2.5, spd: [138, 160] },
  { nm: 1.5, spd: [138, 158] },
  { nm: 0.8, spd: [135, 155] },
];

// airports whose apron takes narrow-body types only: the flight schedule, the parked traffic and the aircraft
// picker of the Airport scenario leave the wide-bodies out there
export const NARROW_BODY_ONLY = new Set(['BDO', 'MNA', 'NAH', 'BRG', 'IAX', 'GNS', 'FLZ', 'SBG', 'DTB']); // + the North Sulawesi island fields (1,300-1,600 m runways)
// small fields without boarding bridges, with turboprops only on their stands (Silangit, Sibolga, Nias, Miangas, Siau, Sabang)
export const PROPS_ONLY = new Set(['DTB', 'FLZ', 'GNS', 'IAX', 'BRG', 'SBG']);
// an obstacle behind the 10 end of Sabang: take-offs on 10 only (landings: the only arrival, to 28)
// Sibolga: its apron is beside the 30 end, so take-offs on 30 and landings on 12 leave only a short taxi
// Gunungsitoli (Nias): hills west of the field reach above the 3° path to 09, so landings on 27 only, as in reality
export const LANDING_ONLY = { FLZ: ['12'], GNS: ['27'] };
export const TAKEOFF_ONLY = { SBG: ['10'], FLZ: ['30'], PKX: ['17L', '35R', '17R', '35L', '01L', '19R', '11L'], HKG: ['07C', '07R', '25C', '25L'] };
export const isWideBody = (a) => a.geo.fusR >= 2.5;
export const aircraftAllowed = (a, ...airportIds) => !isWideBody(a) || !airportIds.some((id) => NARROW_BODY_ONLY.has(id));

export const BOX_WIDTH_FT = 1000;
export const BOX_HEIGHT_FT = 600;
export const APP_BOX_HEIGHT_FT = 300;

// Scenario Mode: scored single phases at real airports. The first card is the one the game starts with. Boxes and
// gates are filled in from the real routes at start-up (routes.js prepareStages).
// the cards Taxiing, Take-off and Landing are gone: the Airport scenario does all three.
export const STAGES = [
  {
    // built from the form under the list (routes.js buildCustomStage): airport, taxi / take-off /
    // landing, runway, SID / STAR and gate, each of them may be random
    id: 'custom', custom: true, placeholder: true,
    name: 'Airport scenario',
    subtitle: 'CGK · SIN · PKU · KNO · PDG · BDO · YIA · UPG · PEN · MDC · MNA · NAH · BRG · IAX · SUB · KJT · DPS · LOP · KUL · DTB · GNS · FLZ · SOC · BTJ · SBG · HLP · PKX · DXB · BKK · HKG · LRK — pick the mode, runway, SID / STAR and gate (or random)',
    desc: 'Taxi from a gate to the runway, take off and fly a SID, or fly a STAR, land and taxi to a gate, at any of these airports. Taxi routes come from the airport\'s node-and-edge graph.',
    from: 'CGK', to: 'CGK', start: { type: 'none' }, route: [], approach: false, minutes: '3–10',
  },
  {
    // replaces the Bandung backtrack (its BDO-SIN route was removed). Pekanbaru (WIBB) has no parallel
    // taxiway either: taxi onto the runway, backtrack to the threshold, turn on the pad, full-length take-off
    id: 'pku-backtrack',
    name: 'Pekanbaru backtrack',
    subtitle: 'PKU Sultan Syarif Kasim II · gate → RWY 18',
    desc: 'Pekanbaru has no parallel taxiway. Taxi onto runway 18, backtrack to the threshold, turn around on the pad and use the full runway for take-off. Then climb out through the D3 and D6 boxes to the first fix of the route towards Jakarta.',
    gateSeed: 5,
    from: 'PKU', to: 'PKU', depRwy: '18',
    start: { type: 'gate', gate: 0 },
    route: [],
    sid: { route: 'PKU-CGK', steps: [[3, 1500, [170, 215]], [6, 3000, [190, 230]]] },
    approach: false,
    minutes: '6–8',
  },
  ...(ARC_TEST ? [ARC_CARD] : []) // arc-test
];
