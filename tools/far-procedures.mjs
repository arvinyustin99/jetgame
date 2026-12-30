// SIDs and STARs for the three airports far outside the map (PKX / ZBAD, DXB / OMDB, BKK / VTBS; Scenario Mode only),
// and for the two of Hong Kong (HKG / VHHH, LRK / VHLR).
// INVENTED: their real charts are not freely available, so these are simple procedures made up for the game: two departures a
// runway (one to each side) and two arrivals (one from each side), gentle turns, 250 kt. Fixes are called AD101 …, DB101 …,
// BS101 … (the last two letters of the airport code). Real charts replace them: put the supplied <ICAO>_airchart.json and
// <ICAO>.csv in data/procedures and do not run this again.
// Run: node tools/far-procedures.mjs   → data/procedures/airchart/<ICAO>_airchart.json, data/procedures/airnav/<ICAO>.csv
import fs from 'node:fs';
import { runwayThresholds } from './procedures/build-data.mjs';

const D = Math.PI / 180, NM = 1852, MLAT = 111320;
const DISPLACED = { VHHH: { '07C': 172, '25C': 177, '07R': 160 }, VHLR: { 13: 600, 31: 204 }, OMDB: { '12L': 450, '30R': 300, '12R': 715, '30L': 132 } }; // landing thresholds inside the pavement (m)
// Hong Kong: departures from the centre and south runways, landings on the north and south ones, as in use today; higher over the hills in the east
const HIGH = { '25L': 600, '25R': 600 };
// Kai Tak: 13 is reached along the beam to the checkerboard hill (src/layouts.js bend); 31 departs with a left turn at once,
// south of the Kowloon hills
const BEND = { 'VHLR 13': { turn: 47, cross: 2252, radius: 1300 } }, LEFT = { 'VHLR 31': true };
const USE = { VHHH: { dep: ['07C', '07R', '25C', '25L'], arr: ['07L', '07R', '25L', '25R'] }, ZBAD: { dep: ['17L', '35R', '17R', '35L', '19R', '01L', '11L'], arr: ['17L', '35R', '17R', '35L', '19R', '01L'] } };
const AP = Object.values(JSON.parse(fs.readFileSync('data/airports.json', 'utf8')).airports);
for (const icao of (process.argv[2] ? process.argv.slice(2) : ['ZBAD', 'OMDB', 'VTBS', 'VHHH', 'VHLR'])) {
  const ap = AP.find((a) => a.icao === icao), R = runwayThresholds(ap), pre = icao === 'VHLR' ? 'LR' : icao === 'VHHH' ? 'HK' : icao.slice(2), J = {}, F = [], use = USE[icao] || { dep: Object.keys(R), arr: Object.keys(R) };
  const elev = ap.elevation_ft;
  // ahead: NM along the runway heading from the point p; right: NM to its right
  const at = (p, hdg, ahead, right, back = 0) => { const s = Math.sin(hdg * D), c = Math.cos(hdg * D), n = (ahead * NM + back) * c - right * NM * s, e = (ahead * NM + back) * s + right * NM * c; return { lat: p.lat + n / MLAT, lon: p.lon + e / (MLAT * Math.cos(p.lat * D)) }; };
  let k = 100;
  const fix = (p, note) => { const id = `${pre}${++k}`; F.push([id, p, note]); return id; };
  const node = (altitude, next, airspeed = null) => ({ altitude, airspeed, next });
  for (const rw of use.dep) {
    const end = R[rw], L = Object.entries(R).find(([q]) => q !== rw && Math.abs(((R[q].hdg - end.hdg + 540) % 360) - 180) > 178 && Math.abs(+q.slice(0, 2) - +rw.slice(0, 2)) === 18 && (q[2] || '') === ({ L: 'R', R: 'L', C: 'C' }[rw[2]] || ''))[1];
    if (LEFT[`${icao} ${rw}`]) {
      const o = at(L, end.hdg, 1, 0), A1 = fix(o, `RWY${rw} straight ahead, then left`), h = 265;
      for (const [side, nm] of [[-1, 'A'], [1, 'B']]) {
        const B1 = fix(at(o, h, 6, 0), 'departure'), C1 = fix(at(o, h, 14, side > 0 ? 2 : -5), 'departure'), E1 = fix(at(o, h, 24, side > 0 ? 12 : -15), 'end of the departure');
        J[`DEPT ${E1}_1${nm}`] = { [`RWY${rw}`]: node(null, [A1]), [A1]: node('below 1700', [B1], 'max 210'), [B1]: node('above 2500', [C1], 'max 250'), [C1]: node('above 5000', [E1], 'max 250'), [E1]: node('above 8000', []) };
      }
      continue;
    }
    const A1 = fix(at(L, end.hdg, 5, 0), `RWY${rw} straight ahead`);
    for (const [side, nm] of [[-1, 'A'], [1, 'B']]) {
      const B1 = fix(at(L, end.hdg, 11, side * 3), 'departure'), C1 = fix(at(L, end.hdg, 19, side * 11), 'departure'), E1 = fix(at(L, end.hdg, 27, side * 24), 'end of the departure');
      J[`DEPT ${E1}_1${nm}`] = { [`RWY${rw}`]: node(null, [A1]), [A1]: node('above 2000', [B1], 'max 250'), [B1]: node('above 4000', [C1], 'max 250'), [C1]: node('above 7000', [E1], 'max 250'), [E1]: node('above 10000', []) };
    }
  }
  for (const rw of use.arr) {
    let t = R[rw], d = (DISPLACED[icao] || {})[rw] || 0;
    const bend = BEND[`${icao} ${rw}`];
    if (bend) { // the same distances, along the beam: a stand-in threshold so far ahead on it as the way through the turn is long
      const th = bend.turn * D, e = bend.cross - bend.radius * Math.tan(th / 2), o = at(t, t.hdg, 0, (bend.radius * (1 - Math.cos(th))) / NM, d - e - bend.radius * Math.sin(th));
      const hdg = t.hdg - bend.turn, q = at(o, hdg, 0, 0, e + bend.radius * th); t = { lat: q.lat, lon: q.lon, hdg }; d = 0;
    }
    const F1 = fix(at(t, t.hdg, -13, 0, d), `RWY${rw} final`);
    for (const [side, nm] of [[-1, 'C'], [1, 'D']]) {
      const B1 = fix(at(t, t.hdg, -22, side * 5, d), 'arrival'), C1 = fix(at(t, t.hdg, -32, side * 13, d), 'arrival'), E1 = fix(at(t, t.hdg, -42, side * 25, d), 'start of the arrival');
      J[`APCH ${E1}_1${nm}`] = { [E1]: node('below 12000', [C1], 'max 280'), [C1]: node('9000', [B1], 'max 250'), [B1]: node('6000', [F1], 'max 220'), [F1]: node(`${Math.round((elev + 3900 + (icao === 'VHHH' ? HIGH[rw] || 0 : 0)) / 100) * 100}`, [`RWY${rw}`], 'max 190'), [`RWY${rw}`]: node(null, []) };
    }
  }
  const dms = (v, w, p, n) => { const a = Math.abs(v), dd = Math.floor(a), m = Math.floor((a - dd) * 60), s = ((a - dd) * 60 - m) * 60; return `${String(dd).padStart(w, '0')}${String(m).padStart(2, '0')}${s.toFixed(2).padStart(5, '0')}${v >= 0 ? p : n}`; };
  fs.writeFileSync(`data/procedures/airchart/${icao}_airchart.json`, JSON.stringify(J, null, 1) + '\n');
  fs.writeFileSync(`data/procedures/airnav/${icao}.csv`, 'Name,ICARD Status,Latitude,Longitude,new_latitude,new_longitude,Purpose,,FIR,Aerodrome,References,Status\n' + F.map(([id, p, n]) => `${id},INVENTED,${dms(p.lat, 2, 'N', 'S')},${dms(p.lon, 3, 'E', 'W')},${p.lat.toFixed(7)},${p.lon.toFixed(7)},TA,,,${icao},"INVENTED for the game (${n}); no public chart",ACTIVE`).join('\n') + '\n');
  console.log(icao, Object.keys(J).length, 'procedures', F.length, 'fixes');
}
