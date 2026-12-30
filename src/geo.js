// Real-world projection for the game world.
// Equirectangular around Sumatra (the middle of the west sheet below):
//   x = metres east of LON0, z = metres south of LAT0 (three.js: -z is north), heading 0 = north.
// Scale error is under 0.5 % between 7°S and 6°N and about 1.1 % at the south coast of Java (8.4°S), so
// distances and runway headings stay true; 1.9 % (east–west) at 11°S, the south edge of the east sheet.
export const LAT0 = -0.3;
export const LON0 = 101.0;
export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);

// Airports far outside the map (Scenario Mode only: Beijing Daxing, Dubai, Bangkok Suvarnabhumi, Hong Kong). Each has a small sheet of its
// own, FAR_KM round it, drawn true to scale round its own latitude (the map's projection would stretch Daxing by 30 % east-west).
// The sheet's middle stands where the map's projection puts the airport, far from every cell of the map and of the other sheets.
// Hong Kong's sheet holds two airports 29 km apart, today's (HKG) and the old one at Kai Tak (LRK, a made-up name); sea: it has
// a coastline of its own (src/far-coast.js).
export const FAR_KM = 170;
export const FAR = [
  { id: 'PKX', lat: 39.509, lon: 116.4105, zone: 8, h: 24 },
  { id: 'DXB', lat: 25.2528, lon: 55.3644, zone: 4, h: 12 },
  { id: 'BKK', lat: 13.69, lon: 100.75, zone: 7, h: 2 },
  { id: 'HKG', lat: 22.31, lon: 114.05, zone: 8, h: 6, sea: true },
].map((f) => ({
  ...f,
  x: (f.lon - LON0) * M_PER_DEG_LON,
  z: -(f.lat - LAT0) * M_PER_DEG_LAT,
  mLat: 111320,
  mLon: 111320 * Math.cos(f.lat * Math.PI / 180)
}));
const FAR_R = FAR_KM * 1000;
export const farOf = (lat, lon) => (lat < 9 ? null : FAR.find((f) => Math.abs(lat - f.lat) * f.mLat < FAR_R && Math.abs(lon - f.lon) * f.mLon < FAR_R) || null);
export const farAt = (x, z) => (z > -1.0e6 ? null : FAR.find((f) => Math.abs(x - f.x) < FAR_R && Math.abs(z - f.z) < FAR_R) || null);

export function project(lat, lon) {
  const f = farOf(lat, lon);
  if (f) return { x: f.x + (lon - f.lon) * f.mLon, z: f.z - (lat - f.lat) * f.mLat };
  return { x: (lon - LON0) * M_PER_DEG_LON, z: -(lat - LAT0) * M_PER_DEG_LAT };
}
export function unproject(x, z) {
  const f = farAt(x, z);
  if (f) return { lat: f.lat - (z - f.z) / f.mLat, lon: f.lon + (x - f.x) / f.mLon };
  return { lat: LAT0 - z / M_PER_DEG_LAT, lon: LON0 + x / M_PER_DEG_LON };
}

// World bounds of the playable region (a bit larger than the airports and routes). east to 111.9°E
// and south to 8.45°S for Central Java, Yogyakarta and the rest of West Java. two sheets (the projection and
// its origin did not change, so every airport and route stays where it was):
//  - WEST: the region as before at 400 m, plus 160 km to the north (8.05°N: the Malay Peninsula past the Thai border);
//    160 km is a whole number of 400 m, 1 km and 6.4 km cells, so every existing grid cell keeps its place;
//  - EAST: Borneo, east Java and Bali to Papua (142°E, 11.1°S) at 800 m, loaded only when the camera gets near it
//    (src/east.js). It overlaps the west sheet by 45 km, where the two blend.
const box = (w, e, s, n) => {
  const a = project(n, w), b = project(s, e);
  return { w, e, s, n, x0: a.x, x1: b.x, z0: a.z, z1: b.z };
};
const NORTH = 6.6 + 160000 / M_PER_DEG_LAT;
export const WEST = box(94.6, 111.9, -8.45, NORTH);
export const EAST = box(111.5, 142.05, -11.1, NORTH);
// the whole map
export const REGION = box(WEST.w, EAST.e, EAST.s, NORTH);

// Decode the delta-encoded coastline rings of data/coast.json into [lon, lat] pairs.
export function decodeRing(arr, q) {
  const out = [];
  let x = 0, y = 0;
  for (let i = 0; i < arr.length; i += 2) {
    x += arr[i];
    y += arr[i + 1];
    out.push([x / q, y / q]);
  }
  return out;
}
