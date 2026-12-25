// Which charted routes does a planner change move? Compares today's src/procedures.js with an older copy.
// Recovered from the "WSSS new SIDs/STARs" session.
//   git show HEAD:src/procedures.js > /tmp/old-procedures.mjs
//   node docs/session-notes/scripts/compare-plans.mjs /tmp/old-procedures.mjs [ICAO to leave out, e.g. WIII]
// It covers planner code only: both sides use the current chart and enroute data.
import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { buildProcedureData } from '../../../tools/procedures/build-data.mjs';
import * as N from '../../../src/procedures.js';
if (!process.argv[2]) { console.log('usage: node compare-plans.mjs OLD_PROCEDURES.mjs [ICAO]'); process.exit(1); }
const O = await import(pathToFileURL(path.resolve(process.argv[2])));
const skip = process.argv[3], D = buildProcedureData(); let n = 0, bad = 0;
for (const k of Object.keys(D.enroute).filter((k) => !skip || !k.includes(skip))) {
  const [o, d] = k.split('_');
  for (const id of N.enrouteIds(D, o, d)) {
    const plan = (M) => { const p = M.planProcedures(D, o, d, id); return JSON.stringify([p.dep, p.arr].map((l) => l.map((x) => x.best && [x.rw, x.best.proc, x.best.seq]))); };
    n++; if (plan(N) !== plan(O)) { bad++; console.log('differs', k, id); }
  }
}
console.log(n, 'routes compared,', bad, 'differ'); process.exit(bad ? 1 : 0);
