import { project } from './geo.js';
import { AERODROMES } from './gen/aerodromes.js';

// aerodromes rebuilt from an ARP-polar node-and-edge graph (data/aerodromes/<ICAO>/). Every point is
// (bearingDeg, distanceM) from the ARP: east = d·sin θ, north = d·cos θ, then lat/lon from the ARP
// (lat += north / 111320, lon += east / (111320 · cos lat)) and the game's own projection.
export { AERODROMES };

export function polarToWorld(meta, p) {
  const t = p.bearingDeg * Math.PI / 180;
  const east = p.distanceM * Math.sin(t), north = p.distanceM * Math.cos(t);
  const lat = meta.arp.latitude + north / 111320;
  const lon = meta.arp.longitude + east / (111320 * Math.cos(meta.arp.latitude * Math.PI / 180));
  return { ...project(lat, lon), lat, lon, east, north };
}

// Override the airport definition (position, active runway, other runways) with the graph's runways so the
// runway frame, the paving and the taxi graph all agree.
export function applyAerodrome(def) {
  const A = AERODROMES[def.id];
  if (!A) return def;
  const G = A.graph, meta = G.metadata;
  const node = new Map(G.nodes.map((n) => [n.id, n]));
  const W = (id) => polarToWorld(meta, node.get(id));
  const rws = G.runways.map((r) => {
    const [h0, h1] = r.halves;
    const le = W(h0.thrNodeId), he = W(h1.thrNodeId);
    return {
      name: r.name,
      idents: (A.idents && A.idents[r.name])
        || [h0.designator.replace(/^RWY?/, ''), h1.designator.replace(/^RWY?/, '')],
      le,
      he,
      len: Math.hypot(he.x - le.x, he.z - le.z),
      wid: r.widthM,
      halves: r.halves
    };
  });
  const act = rws.find((r) => r.name === A.activeRunway) || rws[0];
  const hdg = ((Math.atan2(act.he.x - act.le.x, -(act.he.z - act.le.z)) * 180 / Math.PI) + 360) % 360;
  const arp = polarToWorld(meta, { bearingDeg: 0, distanceM: 0 });
  return {
    ...def,
    x: (act.le.x + act.he.x) / 2, z: (act.le.z + act.he.z) / 2,
    heading: hdg, length: act.len, width: act.wid, idents: act.idents,
    rwOther: rws.filter((r) => r !== act).map((r) => ({
      idents: r.idents,
      le: { x: r.le.x, z: r.le.z },
      he: { x: r.he.x, z: r.he.z },
      len: r.len,
      wid: r.wid
    })),
    elev: def.elev, arp: { x: arp.x, z: arp.z },
    aero: A, aeroRunways: rws,
  };
}
