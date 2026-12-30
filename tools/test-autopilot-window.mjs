// v2.0: where the autopilot may fly (src/game/controls.js): from the first waypoint after take-off until 20 s before the ILS final.
globalThis.document ??= { querySelector: () => null, querySelectorAll: () => [] };
const { Controls } = await import('../src/game/controls.js');
let fail = 0; const ok = (v, t) => { console.log((v ? 'ok   ' : 'FAIL ') + t); if (!v) fail++; };
const fly = ({ scale = 1, whole = false, air = false, offByHand = false } = {}) => {
  const B = [['dep'], ['dep'], ['star'], ['iaf'], [null, 'approach'], [null, 'approach']].map(([role, kind], i) => ({ role, kind: kind || 'box', x: 20000 * (i + 1), z: 0 }));
  const ev = [], game = { ac: { x: 0, z: 0, V: 100, onGround: false }, timeScale: scale, autopilot: whole ? { wholeFlight: true } : null, toast: (t) => ev.push([game.mission.t, t]), audio: { autopilotOff: () => ev.push([game.mission.t, 'SOUND', B[4].x - game.ac.x]) }, mission: { boxes: B, boxIdx: 0, phase: 'ENROUTE', t: 0, stage: { start: { type: air ? 'air' : 'gate' } } } };
  const c = new Controls(game), m = game.mission; m.offByHand = offByHand; let first = null, last = null;
  for (; game.ac.x < 118000; game.ac.x += 10 * game.timeScale, m.t += 0.1 * game.timeScale) {
    while (m.boxIdx < 5 && B[m.boxIdx].x <= game.ac.x) m.boxIdx++; if (B[m.boxIdx].kind === 'approach') m.phase = 'APPROACH';
    c.checkArrival(); if (c.autopilotLeft() > 0) { first ??= game.ac.x; last = game.ac.x; }
  }
  return { ev, first, last, sounds: ev.filter((e) => e[1] === 'SOUND'), game };
};
let r = fly(); ok(r.first >= 20000 && r.first < 20050, `available from the first waypoint (20.0 km): ${r.first / 1000} km`);
ok(Math.abs((100000 - r.last) / 100 - 20) < 0.3, `ends ${((100000 - r.last) / 100).toFixed(1)} s before the first ILS point`); ok(r.sounds.length === 1 && Math.abs(r.sounds[0][2] / 100 - 20) < 0.3, 'the sound plays once, there');
r = fly({ scale: 4 }); ok(r.game.timeScale === 1 && r.ev[0][1].startsWith('STAR reached'), 'time back to x1 at the STAR'); ok(r.sounds.length === 1, 'one sound with faster time too');
r = fly({ whole: true, scale: 4 }); ok(!r.ev.length && r.game.timeScale === 4, 'nothing on a flight the autopilot flies from gate to gate');
r = fly({ offByHand: true }); ok(!r.sounds.length && r.ev.some((e) => /you have control/.test(e[1])), 'switched off by the player before: no second sound, only the message');
r = fly({ air: true }); ok(r.first === 0, 'a flight that starts in the air: from the start'); process.exit(fail ? 1 : 0);
