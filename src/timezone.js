import { unproject, farOf } from './geo.js';

// the time zone of a place, by the owner's map: UTC+7 (WIB) Sumatra, Java, West and Central Kalimantan; UTC+8 (WITA) the rest of
// Borneo, Sulawesi, Bali, Nusa Tenggara, Malaysia, Singapore; UTC+9 (WIT) Maluku with Taliabu, Yamdena and Aru, and Papua.
// as in reality: Timor-Leste with Oecusse and Atauro UTC+9 (the owner's map had it in +8), Papua New Guinea UTC+10.
// Lines as [lon, lat] from north to south; east of LINE_78 is +8, east of LINE_89 is +9.
export const LINE_78 = [
  [109.58, 90],
  [109.58, 2.5],
  [109.65, 2.08],
  [109.66, 1.6],
  [109.95, 1.35],
  [110.5, 0.9],
  [111.2, 1.03],
  [111.85, 1.03],
  [112.2, 1.4],
  [113, 1.5],
  [113.6, 1.25],
  [113.9, 1.35],
  [114.05, 0.7],
  [114.95, 0.55],
  [115.1, 0.1],
  [115.3, -0.5],
  [115.8, -1.25],
  [115.4, -1.75],
  [114.9, -2.3],
  [114.5, -2.75],
  [114.35, -3.3],
  [114.3, -3.6],
  [113.9, -5.2],
  [115.85, -6.5],
  [115.9, -7.05], // Borneo, Java Sea
  [114.5, -7.8],
  [114.418, -8.15],
  [114.47, -8.4],
  [114.75, -8.8],
  [114.75, -9.2],
  [112.16, -9.2],
  [112.16, -90]
]; // Bali Strait, Indian Ocean
export const LINE_89 = [
  [127.45, 90],
  [127.45, 2.84],
  [124, -1.75],
  [125.5, -8.1],
  [125.3, -8.25],
  [125.2, -8.6],
  [124.945, -8.94],
  [125, -9.02],
  [125.13, -9.07],
  [125.16, -9.2],
  [125.09, -9.47],
  [125.3, -10.2],
  [125.3, -90]
]; // the land border on Timor
export const OECUSSE = [
  [124.03, -9.33],
  [124.2, -9.12],
  [124.46, -9.1],
  [124.465, -9.25],
  [124.45, -9.38],
  [124.33, -9.5],
  [124.13, -9.5],
  [124.04, -9.42]
]; // part of Timor-Leste, on the north coast of West Timor
export const LINE_9A = [[141, -1], [141, -6.3], [140.87, -6.6], [141, -6.9], [141.02, -9.1], [141.02, -10.4]]; // Indonesia / Papua New Guinea; the sea north and south of it stays +9
// the Malay Peninsula and Singapore (+8), down the middle of the straits of Malacca and Singapore, back along the Thai border
export const MALAYA = [
  [99.3, 6.4],
  [99.2, 5.5],
  [99.7, 4.2],
  [100.5, 3.2],
  [101, 2.75],
  [101.65, 2.3],
  [102.25, 1.9],
  [102.65, 1.72],
  [103.05, 1.42],
  [103.35, 1.2],
  [103.7, 1.17],
  [103.9, 1.21],
  [104.1, 1.27],
  [104.45, 1.32],
  [104.75, 2.2],
  [104.6, 3.5],
  [103.8, 5.6],
  [102.4, 6.6],
  [102.09, 6.25],
  [102.07, 6.16],
  [101.97, 6.03],
  [101.93, 5.85],
  [101.8, 5.74],
  [101.65, 5.85],
  [101.4, 5.85],
  [101.25, 5.72],
  [101.14, 5.63],
  [101.03, 5.71],
  [100.98, 5.85],
  [101.08, 6.22],
  [100.85, 6.22],
  [100.76, 6.46],
  [100.42, 6.52],
  [100.34, 6.67],
  [100.18, 6.7],
  [100.13, 6.43],
  [99.65, 6.5]
];
const PNG = [...LINE_9A, [160, -10.4], [160, -1]];
const close = (l) => [...l, [400, -90], [400, 90]]; // everything east of a line
const inside = (P, x, y) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if ((P[i][1] > y) !== (P[j][1] > y)
      && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
      c = !c;
  return c;
};
const E8 = close(LINE_78), E9 = close(LINE_89);
export const zoneAt = (lat, lon) => farOf(lat, lon)?.zone ?? (inside(PNG, lon, lat)
  ? 10
  : inside(E9, lon, lat) || inside(OECUSSE, lon, lat)
    ? 9
    : inside(E8, lon, lat) || inside(MALAYA, lon, lat) ? 8 : 7);
export const zoneAtXZ = (x, z) => {
  const g = unproject(x, z);
  return zoneAt(g.lat, g.lon);
};
export const zoneName = (z) => `UTC+${z}`;
