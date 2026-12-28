// (asked for: twice as bright): the lights of the towns by the airports. 1 within FULL_M of an airport, falling to 0 at
// NONE_M; the lit windows, street lamps, glowing tiles and towers there shine TOWN_GAIN times as bright, from the ground and from the air.
export const TOWN_GAIN = 2;
const FULL_M = 60000, NONE_M = 80000;
let AP = [];
export const setNearAirports = (list) => { AP = list.map((a) => [a.x, a.z]); };
export function nearAirports(x, z) {
  let d2 = 1e18;
  for (const a of AP) {
    const dx = x - a[0], dz = z - a[1], d = dx * dx + dz * dz;
    if (d < d2) d2 = d;
  }
  if (d2 >= NONE_M * NONE_M) return 0;
  if (d2 <= FULL_M * FULL_M) return 1;
  const t = (NONE_M - Math.sqrt(d2)) / (NONE_M - FULL_M);
  return t * t * (3 - 2 * t);
}
export const townGain = (x, z) => 1 + (TOWN_GAIN - 1) * nearAirports(x, z);
