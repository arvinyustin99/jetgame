// The two routes of the arc test and its form in the Scenario menu.
import { DEG, NM } from '../util.js';
import { customOptions } from '../routes.js';
import { Store } from '../store.js';
import { $ } from '../game/dom.js';
import { ARC_CARD } from './card.js';

// FICTIONAL course over Java and the Java Sea to CGK 25R: made up for this test, no chart has these points.
// Name, turn there (degrees, + right), leg to the next point (NM), altitude (ft), speed (kt IAS).
const COURSE = [
  ['ARC01', 30, 18, 20000, 290], // gentle
  ['ARC02', -60, 18, 17000, 280], // medium
  ['ARC03', 90, 14, 13000, 270], // sharp
  ['ARC04', -45, 5, 10000, 250], // two turns close together
  ['ARC05', 45, 10, 9000, 240],
  ['ARC06', 130, 14, 6500, 220], // very sharp: crossed first
  ['ARC07', 40, 13, 3500, 200] // onto the final
];
// Charted routes flown from before one of their waypoints: route, a way to pick its variant, first waypoint, NM before it.
const CHARTED = {
  'pku-kul': { find: (r) => r.id === 'PKU-KUL', first: 'SALAX', before: 20 },
  'cgk-sin': { find: (r) => r.id === 'CGK-SIN' && r.arrRwy === '20C' && r.boxes.some((b) => b.name === 'BIPOP'), first: 'REPOV', before: 15 }
};
const LEAD_IN = 15; // NM from the start to the first point

function courseBoxes(airport, rw) {
  const { ops, dir } = airport.runwayFor(rw), { sg, thrA } = ops.rwyEnd(dir);
  const end = ops.toWorld(thrA, 0), out = [];
  let h = ops.runwayHeading(dir) * DEG, { x, z } = end;
  for (const [name, turn, leg, alt, kt] of [...COURSE].reverse()) {
    x -= Math.sin(h) * leg * NM;
    z += Math.cos(h) * leg * NM;
    h -= turn * DEG;
    out.unshift({ name, x: Math.round(x), z: Math.round(z), alt, spd: [kt - 15, kt + 15], kind: 'star', verified: false, desc: 'FICTIONAL' });
  }
  out[out.length - 1].kind = 'iaf';
  return { boxes: out, h, before: LEAD_IN, dir };
}

export function buildArcStage({ route = 'course', turns = 'arc', pilot = 'auto' }, airports, routes) {
  if (route === 'pku-pdg') return wholeRoute(routes.find((r) => r.id === 'PKU-PDG'), airports, turns, pilot);
  let A, rw, R;
  const chart = CHARTED[route];
  if (chart) {
    const r = routes.flatMap((q) => [q, ...(q.variants || [])]).find(chart.find), all = r.boxes.map((b) => ({ ...b })), i = all.findIndex((b) => b.name === chart.first);
    A = airports.find((a) => a.id === r.to);
    rw = r.arrRwy;
    const p = all[i - 1], q = all[i];
    R = { boxes: all.slice(i), h: Math.atan2(q.x - p.x, -(q.z - p.z)), before: chart.before, dir: r.arrDir, finalsFrom: r.finalsFrom };
  } else {
    A = airports.find((a) => a.id === 'CGK');
    rw = '25R';
    R = courseBoxes(A, rw);
  }
  const f = R.boxes[0], arc = turns === 'arc';
  const gate = (customOptions(A).gates.find((g) => !g.cargo) || { i: 0 }).i;
  const list = R.boxes.map((b) => b.name).join(' → ');
  return {
    ...ARC_CARD, id: `arc-test-${route}-${turns}`, from: A.id, to: A.id, arcs: arc,
    autoFly: pilot === 'auto',
    subtitle: `${chart ? `${route.toUpperCase()} from before ${chart.first}` : 'FICTIONAL course to CGK'} · ${arc ? 'arcs' : 'old boxes'} · RWY ${rw}`,
    desc: `Airborne ${R.before} NM before ${f.name}: ${list}, then the final to runway ${rw}.`,
    arrRwy: rw, arrDir: R.dir, finalsFrom: R.finalsFrom || null,
    start: {
      type: 'air',
      x: Math.round(f.x - Math.sin(R.h) * R.before * NM),
      z: Math.round(f.z + Math.cos(R.h) * R.before * NM),
      alt: f.alt, hdg: (R.h / DEG + 360) % 360, ias: (f.spd[0] + f.spd[1]) / 2,
      flaps: false, gear: false, thrust: 0.5
    },
    boxes: R.boxes, approach: true, arrGate: gate
  };
}

// PKU-PDG as charted, from the take-off: 161 degrees at NMBIN, then 92 degrees at IF15 onto the final to runway 15
function wholeRoute(r, airports, turns, pilot) {
  const A = airports.find((a) => a.id === r.from), B = airports.find((a) => a.id === r.to), arc = turns === 'arc';
  return {
    ...ARC_CARD, id: `arc-test-pku-pdg-${turns}`, from: A.id, to: B.id, arcs: arc, autoFly: pilot === 'auto',
    subtitle: `PKU-PDG by RWY 15 · ${arc ? 'arcs' : 'old boxes'}`,
    desc: `Lined up at Pekanbaru, runway ${r.depRwy}: ${r.boxes.map((b) => b.name).join(' → ')}, then the final to Padang runway ${r.arrRwy}.`,
    depRwy: r.depRwy, depDir: r.depDir, arrRwy: r.arrRwy, arrDir: r.arrDir, finalsFrom: r.finalsFrom || null,
    start: { type: 'runway' }, boxes: r.boxes.map((b) => ({ ...b })), approach: true, minutes: '35',
    arrGate: (customOptions(B).gates.find((g) => !g.cargo) || { i: 0 }).i
  };
}

export class ArcScenario {
  constructor(game) {
    this.game = game;
    this.form = { route: 'course', turns: 'arc', pilot: 'auto', ...Store.get('arcTest', null) };
  }

  stage() {
    const { game } = this;
    const st = buildArcStage(this.form, game.airports, game.routes);
    st.tod = game.scenarioTod;
    $('#arc-sum').textContent = st.desc;
    return st;
  }

  bind() {
    for (const k of ['route', 'turns', 'pilot']) {
      const el = $(`#arc-${k}`);
      el.value = this.form[k];
      el.addEventListener('change', () => {
        this.form[k] = el.value;
        Store.set('arcTest', this.form);
        if (this.game.state === 'menu') this.game.menu.selectScenario(ARC_CARD);
      });
    }
  }
}
