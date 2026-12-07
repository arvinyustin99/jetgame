// Real-world projection for the game world.
// Equirectangular around the middle of the region (Sumatra, west Java, Singapore, Malay Peninsula):
//   x = metres east of LON0, z = metres south of LAT0 (three.js: -z is north), heading 0 = north.
// Scale error is under 0.5 % between 7°S and 6°N and about 1.1 % at the south coast of Java (8.4°S), so
// distances and runway headings stay true.
export const LAT0 = -0.3;
export const LON0 = 101.0;
export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);

export function project(lat, lon) {
  return { x: (lon - LON0) * M_PER_DEG_LON, z: -(lat - LAT0) * M_PER_DEG_LAT };
}
export function unproject(x, z) {
  return { lat: LAT0 - z / M_PER_DEG_LAT, lon: LON0 + x / M_PER_DEG_LON };
}

// World bounds of the playable region (a bit larger than the airports and routes). v1.7: east to 111.9°E
// and south to 8.45°S for Central Java, Yogyakarta and the rest of West Java.
export const REGION = (() => {
  const w = 94.6, e = 111.9, s = -8.45, n = 6.6;
  const a = project(n, w), b = project(s, e);
  return { w, e, s, n, x0: a.x, x1: b.x, z0: a.z, z1: b.z };
})();

// Decode the delta-encoded coastline rings of data/coast.json into [lon, lat] pairs.
export function decodeRing(arr, q) {
  const out = [];
  let x = 0, y = 0;
  for (let i = 0; i < arr.length; i += 2) { x += arr[i]; y += arr[i + 1]; out.push([x / q, y / q]); }
  return out;
}
