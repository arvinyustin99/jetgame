// TEMPORARY TEST (v2.0): waypoints as anchors of an arc instead of boxes to fly through. The whole test hangs on this
// switch; to remove it, delete src/arc-test/ and the lines marked "arc-test" (the arcs themselves, src/arcs.js and
// src/arc-route.js, are part of every flight; tools/test-arc-turns.mjs flies the test's routes).
export const ARC_TEST = true;

export const ARC_CARD = {
  id: 'arc-test', arcTest: true,
  name: 'TEST · Arc turns',
  subtitle: 'Temporary test · waypoints as corners of an arc, or the old boxes, on the same route',
  desc: 'Three routes with gentle to very sharp turns, down to the gate. With arcs, the turn starts before the waypoint and the gate stands just before the curve; the waypoint is a small diamond on the map.',
  from: 'CGK', to: 'CGK', start: { type: 'none' }, route: [], approach: false, minutes: '15–35'
};
