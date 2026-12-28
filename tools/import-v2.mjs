// importV2 (v1.12): airport graphs in the v2 format (data/airports/v2/*.json, e.g. WIII_CGK_Aerodrome_Graph_norm_fixed.json)
// → the internal ARP-polar graph (schemaVersion 2.0-arp-polar) the game already builds airports from.
//
// v2 file: { aerodrome, chart_reference, cartographic_scale "1:X", scale_denominator, arp_reference {latitude,
// longitude, canvas_center_norm}, verbal_description, nodes[], edges[] }
//   nodes: { id, type: ARP | thr | runway | taxiway | twy-twy | gate, label, latitude, longitude,
//            delta_from_arp_m {east_m, north_m}, canvas_normalized {x, y} }
//   edges: { id, origin_node, destination_node, type: rwy_rwy | rwy_twy | twy_twy | pri_twy | sec_twy | cul_de_sac,
//            distance_m, azimuth_deg }
//
// Positions (method 2 of the brief): every node's cartesian offset from the canvas ARP (delta_from_arp_m, which
// is canvas_normalized − canvas ARP times the canvas size in metres at the chart scale), placed on the real ARP.
// The chart carries a ~1.6 % mapping error (mostly a few % of east/north scale), so the offsets are then mapped
// through a 2×2 linear fit (scale + rotation, no translation: still anchored at the ARP) to the real runway
// thresholds in data/airports.json, the same thresholds the SID/STAR planner uses. Latitude/longitude are
// recalculated from the result (WGS84 local tangent at the ARP); the file's own latitude/longitude are ignored.
//
// Edge types → the internal edge levels the ground router understands:
//   rwy_rwy → runway               rwy_twy → taxiway "exit" (runway link, holding position, lead-on lights)
//   twy_twy → taxiway "main"       pri_twy → taxiway "primary" (apron taxilane)
//   sec_twy → taxiway "gate_lead"  cul_de_sac → taxiway "main" with a turn pad
// Each edge keeps its v2 type as `style`; data/airports/v2/edge-styles.json gives every style its colours and
// ground-light pattern (src/airport-mesh.js draws from it).
//
// Structures (the v2 file has none): aprons are hulls around each apron's taxilane nodes and stands; terminal
// buildings follow the stands of each terminal (a concourse band behind the stand noses, so T1 / T2 come out as
// the crescents the verbal description names); the cargo apron gets a warehouse.

import fs from 'node:fs';

const DEG = Math.PI / 180;
export const EDGE_MAP = {
  rwy_rwy: { type: 'runway' },
  rwy_twy: { type: 'taxiway', subtype: 'exit', isConnectedToRunway: true },
  twy_twy: { type: 'taxiway', subtype: 'main' },
  pri_twy: { type: 'taxiway', subtype: 'primary' },
  sec_twy: { type: 'taxiway', subtype: 'gate_lead' },
  cul_de_sac: { type: 'taxiway', subtype: 'main', pad: true },
  cds_twy: { type: 'taxiway', subtype: 'main', pad: true }, // v1.12 (second round): WICC names its turn pads "cds"
};
// v1.12 (second round): edge types drawn with another type's style
const STYLE_ALIAS = { cds_twy: 'cul_de_sac' };

// WGS84 metres per degree at a latitude (local tangent plane)
export function wgsScale(lat) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), s = Math.sin(lat * DEG);
  const M = (a * (1 - e2)) / (1 - e2 * s * s) ** 1.5, N = a / Math.sqrt(1 - e2 * s * s);
  return { mE: N * Math.cos(lat * DEG) * DEG, mN: M * DEG };
}
// the game's own metric (src/aerodrome.js polarToWorld): 111,320 m per degree
const GAME_M = 111320;

// least squares 2×2 M with M·v ≈ w (no translation)
function fitLinear(V, W) {
  let a = 0, b = 0, d = 0, p = 0, q = 0, r = 0, s = 0; // Σ v vᵀ = [[a b][b d]], Σ w vᵀ = [[p q][r s]]
  for (let i = 0; i < V.length; i++) {
    const [x, y] = V[i], [u, v] = W[i];
    a += x * x; b += x * y; d += y * y; p += u * x; q += u * y; r += v * x; s += v * y;
  }
  const det = a * d - b * b, ia = d / det, ib = -b / det, id = a / det;
  return [[p * ia + q * ib, p * ib + q * id], [r * ia + s * ib, r * ib + s * id]];
}
const apply = (M, [x, y]) => [M[0][0] * x + M[0][1] * y, M[1][0] * x + M[1][1] * y];
// scales and rotation of a 2×2 (for the report)
function decompose(M) {
  const sx = Math.hypot(M[0][0], M[1][0]), sy = Math.hypot(M[0][1], M[1][1]);
  return { scaleEast: +sx.toFixed(4), scaleNorth: +sy.toFixed(4), rotationDeg: +(Math.atan2(M[1][0], M[0][0]) / DEG).toFixed(3) };
}

function hull(pts) {
  const P = [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (P.length < 3) return P;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// grow a convex polygon (counter-clockwise or clockwise) by d metres, corners rounded with a few points
function buffer(poly, d, seg = 3) {
  const out = [], n = poly.length;
  let area = 0; for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sg = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i + n - 1) % n], p = poly[i], p1 = poly[(i + 1) % n];
    const n0 = norm([(p[1] - p0[1]) * sg, -(p[0] - p0[0]) * sg]), n1 = norm([(p1[1] - p[1]) * sg, -(p1[0] - p[0]) * sg]);
    let a0 = Math.atan2(n0[1], n0[0]), a1 = Math.atan2(n1[1], n1[0]);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= seg; k++) { const t = a0 + (da * k) / seg; out.push([p[0] + Math.cos(t) * d, p[1] + Math.sin(t) * d]); }
  }
  return out;
}
const norm = ([x, y]) => { const L = Math.hypot(x, y) || 1; return [x / L, y / L]; };
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * @param v2 parsed v2 JSON
 * @param o.v1Spec  the airport's v1 aerodrome.json (pavement, light spacing, idents, active runway), if any
 * @param o.v1Graph the airport's v1 graph.json (runway widths), if any
 * @param o.refThresholds { ident: [lat, lon] } real runway thresholds (data/airports.json)
 * @param o.styles   edge styles (data/airports/v2/edge-styles.json)
 */
// tower and Jewel from a structures file, as ARP-polar positions
function structExtras(SO, toXY) {
  if (!SO) return {};
  const th = (SO.axisDeg || 0) * DEG, out = {};
  const pol = ([u, v]) => { const e = u * Math.sin(th) + v * Math.cos(th), n = u * Math.cos(th) - v * Math.sin(th); return { bearingDeg: +(((Math.atan2(e, n) / DEG) + 360) % 360).toFixed(3), distanceM: +Math.hypot(e, n).toFixed(2) }; };
  const polEN = ([e, n]) => ({ bearingDeg: +(((Math.atan2(e, n) / DEG) + 360) % 360).toFixed(3), distanceM: +Math.hypot(e, n).toFixed(2) });
  // v1.12 (second round): "en" = east/north metres on the chart (WICC), taken through the chart's fit
  if (SO.tower) out.tower = { position: SO.tower.en ? polEN(toXY(SO.tower.en)) : pol(SO.tower.uv), heightM: SO.tower.heightM, style: SO.tower.style };
  if (SO.jewel) out.jewel = { position: { bearingDeg: SO.jewel.bearingDeg, distanceM: SO.jewel.distanceM }, radiusM: SO.jewel.radiusM, heightM: SO.jewel.heightM };
  return out;
}

export function importV2(v2, o = {}) {
  const warnings = [];
  // v1.12 (second round): the WICC file names its aerodrome with icao_code / aerodrome_name instead of
  // "aerodrome": "ICAO / IATA — name"; the IATA code then comes from data/airports.json (o.iata)
  const icao = v2.icao_code || (/^([A-Z]{4})/.exec(v2.aerodrome || '') || [])[1];
  const iata = (/\/\s*([A-Z]{3})\b/.exec(v2.aerodrome || '') || [])[1] || o.iata;
  // extra edges and one-way use from the structures file (WICC: stands left forward onto Primary Taxiway 2)
  const SX = o.structures || {};
  // v2.0: "addNodes" { id: { type, en } } and "dropEdges" [id]: an apron redrawn over the chart's (WIMM), the chart file verbatim
  if (SX.dropEdges) { const X = new Set(SX.dropEdges); v2 = { ...v2, edges: v2.edges.filter((e) => !X.has(e.id)) }; }
  if (SX.dropNodes) { const X = new Set(SX.dropNodes); v2 = { ...v2, nodes: v2.nodes.filter((n) => !X.has(n.id)) }; } // v2.0 (WIII)
  if (SX.addNodes) v2 = { ...v2, nodes: [...v2.nodes, ...Object.entries(SX.addNodes).map(([id, n]) => ({ id, type: n.type, label: id, moved: true, delta_from_arp_m: { east_m: n.en[0], north_m: n.en[1] } }))] };
  if (SX.edges || SX.edgeUse) v2 = { ...v2, edges: [...v2.edges.map((e) => (SX.edgeUse && SX.edgeUse[e.id] ? { ...e, use: SX.edgeUse[e.id] } : e)), ...(SX.edges || []).map((e) => ({ id: e.id, origin_node: e.from, destination_node: e.to, type: e.type, use: e.use, surface: e.surface, ...(e.taxiway !== undefined ? { taxiway: e.taxiway } : {}) }))] };
  // v1.14: nodes moved off their chart position by the structures file ("nodes": { id: { en: [east, north] } } in chart
  // metres; BDO gates), so the chart file stays a verbatim copy. Their own lat/lon no longer applies
  if (SX.nodes) v2 = { ...v2, nodes: v2.nodes.map((n) => (SX.nodes[n.id] ? { ...n, moved: true, delta_from_arp_m: { east_m: SX.nodes[n.id].en[0], north_m: SX.nodes[n.id].en[1] } } : n)) };
  // v1.14: buildings drawn in the chart as outlines of nodes joined by edges (WIMM: T_BLD_* terminal, CRG_BLD_*
  // cargo warehouse, "nodeBuildings": [{ match, name, style, height, roof }]). They are left out of the taxi graph
  // and become hand-drawn buildings (an open chain is closed)
  const bldOf = new Map();
  for (const B of SX.nodeBuildings || []) for (const n of v2.nodes) if (n.id.includes(B.match)) bldOf.set(n.id, B);
  const bldEdge = (e) => bldOf.has(e.origin_node) && bldOf.has(e.destination_node);
  let lat0 = v2.arp_reference.latitude, lon0 = v2.arp_reference.longitude;
  const { mE, mN } = wgsScale(lat0);
  const byId = new Map(v2.nodes.map((n) => [n.id, n]));

  // ---- 1. canvas cartesian (method 2) and the canvas size it implies ----
  const ca = v2.arp_reference.canvas_center_norm;
  const cart = new Map(v2.nodes.map((n) => [n.id, [n.delta_from_arp_m.east_m, n.delta_from_arp_m.north_m]]));
  const kx = [], ky = [];
  for (const n of v2.nodes) {
    if (n.moved) continue;
    const dx = n.canvas_normalized.x - ca.x, dy = n.canvas_normalized.y - ca.y;
    if (Math.abs(dx) > 0.05) kx.push(n.delta_from_arp_m.east_m / dx);
    if (Math.abs(dy) > 0.05) ky.push(-n.delta_from_arp_m.north_m / dy);
  }
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1] || 0; };
  const canvasM = { widthM: Math.round(med(kx)), heightM: Math.round(med(ky)) };
  const denom = v2.scale_denominator || +(String(v2.cartographic_scale || '').split(':')[1] || 0);
  if (denom) Object.assign(canvasM, { widthMmAtScale: r1((canvasM.widthM / denom) * 1000), heightMmAtScale: r1((canvasM.heightM / denom) * 1000) });

  // ---- 2. fit to the real thresholds (anchored at the ARP) ----
  const thrNodes = v2.nodes.filter((n) => n.type === 'thr');
  const V = [], W = [], used = [];
  for (const n of thrNodes) {
    const id = n.id.replace(/^THR_?/, ''), ref = o.refThresholds && o.refThresholds[id];
    if (!ref) continue;
    V.push(cart.get(n.id)); W.push([(ref[1] - lon0) * mE, (ref[0] - lat0) * mN]); used.push(id);
  }
  const fit = V.length >= 3 && o.fit !== 'none';
  // v1.12 (second round): a single runway (WICC) gives two thresholds: the chart is mapped onto them exactly by a
  // similarity (scale, rotation and a shift), so the runway is the real 2,250 m one the procedures fly to
  const fit2 = !fit && V.length === 2 && o.fit !== 'none';
  let M = fit ? fitLinear(V, W) : [[1, 0], [0, 1]], T = [0, 0];
  if (fit2) {
    const dv = [V[1][0] - V[0][0], V[1][1] - V[0][1]], dw = [W[1][0] - W[0][0], W[1][1] - W[0][1]], q = dv[0] ** 2 + dv[1] ** 2;
    const a = (dw[0] * dv[0] + dw[1] * dv[1]) / q, b = (dw[1] * dv[0] - dw[0] * dv[1]) / q; // dw = (a + ib)·dv
    M = [[a, -b], [b, a]];
    const m0 = apply(M, V[0]); T = [W[0][0] - m0[0], W[0][1] - m0[1]];
  }
  // v1.14: "fit": "similarity" (WAAA): a chart that is true to scale is mapped by one least-squares similarity
  // (scale, rotation and a shift) onto all its thresholds, not stretched about the ARP
  const fitS = fit && SX.fit === 'similarity';
  if (fitS) {
    // "fitThresholds": the thresholds the fit uses (WAAA: the main runway 03/21; the other runway follows the chart)
    const use = used.map((id, i) => i).filter((i) => !SX.fitThresholds || SX.fitThresholds.includes(used[i]));
    const k = use.length, mv = [0, 0], mw = [0, 0];
    for (const i of use) for (const j of [0, 1]) { mv[j] += V[i][j] / k; mw[j] += W[i][j] / k; }
    let sa = 0, sb = 0, sq = 0;
    for (const i of use) { const x = V[i][0] - mv[0], y = V[i][1] - mv[1], u = W[i][0] - mw[0], v = W[i][1] - mw[1]; sa += x * u + y * v; sb += x * v - y * u; sq += x * x + y * y; }
    const a = sa / sq, b = sb / sq;
    M = [[a, -b], [b, a]];
    const m0 = apply(M, mv); T = [mw[0] - m0[0], mw[1] - m0[1]];
  }
  const applyT = (v) => { const r = apply(M, v); return [r[0] + T[0], r[1] + T[1]]; };
  const residual = (k) => Math.hypot(...applyT(V[k]).map((v, i) => v - W[k][i]));
  const rawErr = (k) => Math.hypot(V[k][0] - W[k][0], V[k][1] - W[k][1]);
  const report = {
    icao, iata, chart: v2.chart_reference, scale: v2.cartographic_scale, canvas: canvasM,
    method: fitS ? 'method 2 (canvas cartesian from the ARP) + least-squares similarity onto the real thresholds (scale, rotation, shift)' : fit ? 'method 2 (canvas cartesian from the ARP) + linear fit to the real thresholds, anchored at the ARP'
      : fit2 ? 'method 2 (canvas cartesian from the ARP) + similarity onto the two real thresholds (scale, rotation, shift)' : 'method 2 (canvas cartesian from the ARP)',
    fit: fit || fit2 ? { ...decompose(M), ...(fit2 || fitS ? { shiftEastM: r1(T[0]), shiftNorthM: r1(T[1]), chartRunwayM: r1(Math.hypot(V[1][0] - V[0][0], V[1][1] - V[0][1])) } : {}) } : null,
    thresholds: used.map((id, k) => ({ ident: id, errorBeforeM: r1(rawErr(k)), errorAfterM: r1(residual(k)) })),
    fileLatLonVsMethod2MaxM: 0,
  };
  if (!fit && !fit2) warnings.push(`${icao}: no threshold fit (${V.length} reference thresholds); positions are method 2 only`);

  // ---- 3. every node: real position → lat/lon → the game's ARP-polar bearing/distance ----
  const pos = new Map();
  let fileErr = 0;
  for (const n of v2.nodes) {
    const [E, N] = applyT(cart.get(n.id));
    const lat = lat0 + N / mN, lon = lon0 + E / mE;
    const ge = (lon - lon0) * GAME_M * Math.cos(lat0 * DEG), gn = (lat - lat0) * GAME_M;
    pos.set(n.id, { lat, lon, ge, gn });
    const [e0, n0] = cart.get(n.id);
    if (!n.moved) fileErr = Math.max(fileErr, Math.hypot((n.longitude - lon0) * mE - e0, (n.latitude - lat0) * mN - n0));
  }
  report.fileLatLonVsMethod2MaxM = r1(fileErr);
  // v1.14: "arp": "chart" (WIMM): the chart ARP, where the fit puts it, is the graph's origin. The file's ARP
  // latitude / longitude is the airport's reference position (data/airports.json), not where the chart ARP lands
  // once the chart is fitted to the runway thresholds (1.6 km apart at WIMM)
  let toG = applyT;
  if (SX.arp === 'chart') {
    const [E0, N0] = applyT([0, 0]), fl = lat0, fo = lon0, la = fl + N0 / mN, lo = fo + E0 / mE;
    for (const p of pos.values()) { p.ge = (p.lon - lo) * GAME_M * Math.cos(la * DEG); p.gn = (p.lat - la) * GAME_M; }
    toG = (v) => { const [E, N] = applyT(v), lat = fl + N / mN, lon = fo + E / mE; return [(lon - lo) * GAME_M * Math.cos(la * DEG), (lat - la) * GAME_M]; };
    report.arp = { chartArp: [+la.toFixed(7), +lo.toFixed(7)], fileArp: [lat0, lon0] };
    lat0 = la; lon0 = lo;
  }
  const polar = (id) => { const p = pos.get(id); return { bearingDeg: +(((Math.atan2(p.ge, p.gn) / DEG) + 360) % 360).toFixed(3), distanceM: +Math.hypot(p.ge, p.gn).toFixed(2) }; };
  const polarXY = ([e, n]) => ({ bearingDeg: +(((Math.atan2(e, n) / DEG) + 360) % 360).toFixed(3), distanceM: +Math.hypot(e, n).toFixed(2) });
  const XY = (id) => { const p = pos.get(id); return [p.ge, p.gn]; };

  // ---- 4. runways ----
  const runwayOfId = (id) => {
    const m = /^RWY?(\d{2}[LCR]?)_(\d{2}[LCR]?)_/.exec(id);
    if (m) return `RWY ${m[1]}/${m[2]}`;
    // v1.14: runway nodes named after one end only (WAAA "RWY21_N1"): "runwayNodes": { "RWY21_": "RWY 03/21" }
    for (const [pre, nm] of Object.entries(SX.runwayNodes || {})) if (id.startsWith(pre) && byId.get(id)?.type === 'runway') return nm;
    return null;
  };
  const rwNames = new Map(); // name → [ident0, ident1]
  for (const n of v2.nodes) { const nm = runwayOfId(n.id); if (nm) rwNames.set(nm, nm.slice(4).split('/')); }
  // v1.12 (second round): runway nodes not named after both ends (WICC "RWY29_S1") on a field with one pair of
  // thresholds all belong to that runway
  const single = !rwNames.size && thrNodes.length === 2 ? `RWY ${thrNodes.map((n) => n.id.replace(/^THR_?/, '')).sort().join('/')}` : null;
  if (single) rwNames.set(single, single.slice(4).split('/'));
  for (const n of thrNodes) { // a runway that only has thresholds
    const id = n.id.replace(/^THR_?/, '');
    if (![...rwNames.values()].some((p) => p.includes(id))) warnings.push(`${icao}: threshold ${n.id} matches no runway node prefix`);
  }
  const thrOf = (ident) => thrNodes.find((n) => n.id.replace(/^THR_?/, '') === ident);
  const nodeRunway = new Map();
  for (const n of v2.nodes) {
    if (n.type === 'runway') nodeRunway.set(n.id, runwayOfId(n.id) || single);
    if (n.type === 'thr') { const id = n.id.replace(/^THR_?/, ''); for (const [nm, p] of rwNames) if (p.includes(id)) nodeRunway.set(n.id, nm); }
  }
  const adj = new Map(v2.nodes.map((n) => [n.id, []]));
  for (const e of v2.edges) { adj.get(e.origin_node)?.push({ to: e.destination_node, t: e.type }); adj.get(e.destination_node)?.push({ to: e.origin_node, t: e.type }); }
  // the v1 runway of the same idents, in either order (WIMM: "RWY 23/05" in v1, RWY05_23_* in v2)
  const v1R = (name) => ((o.v1Graph && o.v1Graph.runways) || []).find((r) => r.name === name || r.name.slice(4).split('/').sort().join() === name.slice(4).split('/').sort().join());
  const runways = [];
  for (const [name, [i0, i1]] of rwNames) {
    const t0 = thrOf(i0), t1 = thrOf(i1);
    if (!t0 || !t1) { warnings.push(`${icao}: ${name} is missing a threshold node`); continue; }
    const [x0, y0] = XY(t0.id), [x1, y1] = XY(t1.id), Lg = Math.hypot(x1 - x0, y1 - y0);
    const p0 = pos.get(t0.id), p1 = pos.get(t1.id), Lr = Math.hypot((p1.lon - p0.lon) * mE, (p1.lat - p0.lat) * mN);
    const brg = ((Math.atan2(x1 - x0, y1 - y0) / DEG) + 360) % 360;
    // entry nodes of a half: the runway nodes with a taxiway link nearest that half's threshold (up to two, within 40 %)
    const linked = v2.nodes.filter((n) => nodeRunway.get(n.id) === name && n.type === 'runway' && adj.get(n.id).some((a) => a.t !== 'rwy_rwy'));
    const entries = (t) => { const [tx, ty] = XY(t.id); return linked.map((n) => ({ id: n.id, d: Math.hypot(XY(n.id)[0] - tx, XY(n.id)[1] - ty) })).filter((q) => q.d < 0.4 * Lg).sort((p, q) => p.d - q.d).slice(0, 2).map((q) => q.id); };
    runways.push({
      name, lengthM: Math.round(Lr), widthM: (SX.runwayWidthM && (SX.runwayWidthM[name] || SX.runwayWidthM.all)) || v1R(name)?.widthM || 60, // v1.14: "runwayWidthM" (WAAA 45 m) surface: (SX.refThresholds === 'v1' && v1R(name)?.surface) || 'CONCRETE',
      halves: [
        { designator: `RWY${i0}`, bearingDeg: +brg.toFixed(2), thrNodeId: t0.id, entryNodeIds: (SX.entries && SX.entries[`RWY${i0}`]) || entries(t0) },
        { designator: `RWY${i1}`, bearingDeg: +((brg + 180) % 360).toFixed(2), thrNodeId: t1.id, entryNodeIds: (SX.entries && SX.entries[`RWY${i1}`]) || entries(t1) },
      ],
    });
  }

  // ---- 5. nodes ----
  const deg = new Map(); for (const e of v2.edges) if (!bldEdge(e)) for (const k of [e.origin_node, e.destination_node]) deg.set(k, (deg.get(k) || 0) + 1);
  const gateInfo = (n) => {
    const s = n.label || n.id;
    if (SX.stands && SX.stands[n.id]) return SX.stands[n.id]; // v1.12 (second round): named in the structures file (WICC)
    let m = /T(\d)-([A-Z])\d*$/.exec(s); if (m) return { terminal: `TERMINAL ${m[1]}`, apron: m[2] };
    if (/CRG/.test(s)) return { terminal: 'CARGO', apron: 'CARGO' };
    m = /REM-([A-Z])\d*$/.exec(s); if (m) return { terminal: 'REMOTE', apron: m[1] };
    return { terminal: 'Apron', apron: '' };
  };
  const nodes = [], dropped = [];
  for (const n of v2.nodes) {
    if (n.type === 'ARP' || bldOf.has(n.id)) continue;
    if (!deg.get(n.id)) { dropped.push(n.id); continue; }
    const p = pos.get(n.id), base = { id: n.id, ...polar(n.id), latitude: +p.lat.toFixed(7), longitude: +p.lon.toFixed(7) };
    if (n.type === 'thr' || n.type === 'runway') nodes.push({ ...base, type: 'runway', subtype: n.type === 'thr' ? 'threshold' : 'runway_node', runway: nodeRunway.get(n.id) });
    else if (n.type === 'gate') nodes.push({ ...base, type: 'gate', subtype: 'parking', ...gateInfo(n), label: n.label });
    else nodes.push({ ...base, type: 'taxiway', subtype: n.type === 'twy-twy' ? 'cross' : 'main', label: n.label });
  }
  if (dropped.length) warnings.push(`${icao}: unconnected node(s) left out: ${dropped.join(', ')}`);
  const kept = new Set(nodes.map((n) => n.id));

  // ---- 6. edges ----
  const baseName = (a, b) => {
    const A = String(a).split('_'), B = String(b).split('_'), out = [];
    for (let i = 0; i < Math.min(A.length, B.length) && A[i] === B[i]; i++) out.push(A[i]);
    return out.join('_') || `${A[0]}-${B[0]}`;
  };
  const edges = [];
  for (const e of v2.edges) {
    if (bldEdge(e)) continue;
    const m = EDGE_MAP[e.type];
    if (!m) { warnings.push(`${icao}: edge ${e.id} has unknown type ${e.type}`); continue; }
    if (!kept.has(e.origin_node) || !kept.has(e.destination_node)) { warnings.push(`${icao}: edge ${e.id} references a missing node`); continue; }
    const out = { id: e.id, label: e.id, baseName: baseName(e.origin_node, e.destination_node), from: e.origin_node, to: e.destination_node, type: m.type, isConnectedToRunway: !!m.isConnectedToRunway, style: STYLE_ALIAS[e.type] || e.type };
    // v2.0: a traced airport names every taxiway edge itself and gives its real width (m) and surface
    if (e.taxiway !== undefined) { out.twy = e.taxiway; if (e.taxiway) out.baseName = e.taxiway; }
    if (e.width_m) out.widthM = e.width_m;
    if (e.surface === 'concrete') out.surface = 'concrete';
    if (e.use) out.use = e.use;
    if (m.subtype) out.subtype = m.subtype;
    if (m.pad) out.pad = true;
    if (m.type === 'runway') out.runway = nodeRunway.get(e.origin_node) || nodeRunway.get(e.destination_node);
    edges.push(out);
  }

  // ---- 7. structures derived from the stands ----
  // The v2 file has stands but no buildings or aprons. Each terminal's stands are grouped into spatial clusters;
  // through each cluster an arc (a circle fit: T1 / T2, "mirrored semicircular crescent concourses") or a line
  // (T3, "extends northeast") is fitted, and the concourse is a band on the side away from the apron taxilanes
  // (the lead-in edges come from the taxilane side). Every stand's nose is then turned square to the concourse.
  const gates = nodes.filter((n) => n.type === 'gate');
  const S = gates.map((g) => {
    const e = v2.edges.find((q) => q.origin_node === g.id || q.destination_node === g.id);
    const ln = e ? (e.origin_node === g.id ? e.destination_node : e.origin_node) : null;
    const p = XY(g.id), l = ln ? XY(ln) : [p[0] - 1, p[1]];
    const n = norm([p[0] - l[0], p[1] - l[1]]);
    return { g, p, l, n, u: [-n[1], n[0]] };
  });
  const clusters = (list, gap) => { // single linkage
    const out = [];
    for (const s of list) {
      const near = out.filter((c) => c.some((q) => Math.hypot(q.p[0] - s.p[0], q.p[1] - s.p[1]) < gap));
      const merged = [s, ...near.flat()];
      for (const c of near) out.splice(out.indexOf(c), 1);
      out.push(merged);
    }
    return out;
  };
  const fitCircle = (P) => { // Kasa algebraic fit: x² + y² + D x + E y + F = 0
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, sxz = 0, syz = 0; const n = P.length;
    for (const [x, y] of P) { const z = x * x + y * y; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z; }
    const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], B = [-sxz, -syz, -sz];
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const d = det3(A); if (Math.abs(d) < 1e-9) return null;
    const col = (k) => A.map((row, i) => row.map((v, j) => (j === k ? B[i] : v)));
    const D = det3(col(0)) / d, E = det3(col(1)) / d, F = det3(col(2)) / d;
    const cx = -D / 2, cy = -E / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - F));
    const rms = Math.sqrt(P.reduce((t, [x, y]) => t + (Math.hypot(x - cx, y - cy) - r) ** 2, 0) / n);
    return { cx, cy, r, rms };
  };
  // taxiway / runway points (every 10 m along the non-stand edges) a polygon would cover
  const pip = (x, y, R) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const [xi, yi] = R[i], [xj, yj] = R[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const samples = [];
  for (const e of v2.edges) {
    if (e.type === 'sec_twy' || bldEdge(e) || !kept.has(e.origin_node) || !kept.has(e.destination_node)) continue;
    const A = XY(e.origin_node), B = XY(e.destination_node), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    for (let t = 0; t <= L; t += 10) samples.push([A[0] + ((B[0] - A[0]) * t) / L, A[1] + ((B[1] - A[1]) * t) / L]);
  }
  const blockedBy = (R) => samples.filter(([x, y]) => pip(x, y, R)).length;
  const buildings = [];
  const termStands = new Map();
  for (const s of S) if (/^TERMINAL/.test(s.g.terminal)) { if (!termStands.has(s.g.terminal)) termStands.set(s.g.terminal, []); termStands.get(s.g.terminal).push(s); }
  for (const [name, list] of termStands) for (const C of clusters(list, 400)) {
    // v1.12: the gate node is where the cockpit stops (nose 2.5 m beyond), so the facade stands 22 m ahead of it
    const front = 22, depth = /3$/.test(name) ? 60 : 46, margin = 45;
    const P = C.map((s) => s.p);
    let lx = 0, ly = 0; for (const s of C) { lx += s.l[0] / C.length; ly += s.l[1] / C.length; } // taxilane side
    let gx = 0, gy = 0; for (const p of P) { gx += p[0] / P.length; gy += p[1] / P.length; }
    const span = Math.max(...P.flatMap((p) => P.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))));
    const circ = C.length >= 4 ? fitCircle(P) : null;
    // both sides are built; the one whose band blocks fewer taxiway / runway points wins (ties: away from the taxilanes)
    const cands = [];
    for (const side of [1, -1]) {
      let ring, toB, kind;
      if (circ && circ.r < 3 * span && circ.rms < 0.15 * circ.r) {
        kind = 'crescent'; // an annular sector beside the arc
        const away = Math.hypot(lx - circ.cx, ly - circ.cy) > circ.r ? -1 : 1; // taxilanes outside → inside is "away"
        const sg = away * side, rs = P.map(([x, y]) => Math.hypot(x - circ.cx, y - circ.cy));
        const base = sg > 0 ? Math.max(...rs) : Math.min(...rs); // v1.12: the facade keeps front from the closest stand, not the average
        const r0 = base + sg * front, r1 = base + sg * (front + depth);
        const ang = P.map(([x, y]) => Math.atan2(y - circ.cy, x - circ.cx));
        const a0 = ang[0]; const rel = ang.map((a) => { let d = a - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; });
        const m = margin / circ.r, lo = Math.min(...rel) - m, hi = Math.max(...rel) + m, K = Math.max(8, Math.ceil((hi - lo) / 0.06));
        const at = (r, t) => [circ.cx + Math.cos(a0 + t) * r, circ.cy + Math.sin(a0 + t) * r];
        ring = [];
        for (let k = 0; k <= K; k++) ring.push(at(r0, lo + ((hi - lo) * k) / K));
        for (let k = K; k >= 0; k--) ring.push(at(r1, lo + ((hi - lo) * k) / K));
        toB = (p) => { const d = norm([p[0] - circ.cx, p[1] - circ.cy]); return [d[0] * sg, d[1] * sg]; };
      } else {
        kind = 'linear'; // along the stands' main axis (two or more stands) or across the lead-in (one stand)
        let ux, uy;
        if (C.length >= 2) {
          let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of P) { sxx += (x - gx) ** 2; syy += (y - gy) ** 2; sxy += (x - gx) * (y - gy); }
          const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); ux = Math.cos(th); uy = Math.sin(th);
        } else { ux = C[0].u[0]; uy = C[0].u[1]; }
        let nx = -uy, ny = ux;
        if ((lx - gx) * nx + (ly - gy) * ny > 0) { nx = -nx; ny = -ny; } // away from the taxilanes
        nx *= side; ny *= side;
        const ts = P.map(([x, y]) => (x - gx) * ux + (y - gy) * uy), off = Math.max(...P.map(([x, y]) => (x - gx) * nx + (y - gy) * ny));
        const t0 = Math.min(...ts) - margin, t1 = Math.max(...ts) + margin, d0 = off + front, d1 = off + front + depth;
        ring = [[t0, d0], [t1, d0], [t1, d1], [t0, d1]].map(([t, d]) => [gx + ux * t + nx * d, gy + uy * t + ny * d]);
        toB = () => [nx, ny];
      }
      cands.push({ ring, toB, kind, side, blocked: blockedBy(ring) });
    }
    cands.sort((p, q) => p.blocked - q.blocked || q.side - p.side);
    const { ring, toB, kind, blocked } = cands[0];
    if (blocked && !(SX.buildings || SX.nodeBuildings)) warnings.push(`${icao}: ${name} concourse overlaps ${blocked} taxiway/runway sample point(s)`);
    for (const s of C) { s.n = toB(s.p); s.u = [-s.n[1], s.n[0]]; s.g.noseBearingDeg = +(((Math.atan2(s.n[0], s.n[1]) / DEG) + 360) % 360).toFixed(1); }
    let ax = 0, ay = 0; for (const p of ring) { ax += p[0] / ring.length; ay += p[1] / ring.length; }
    buildings.push({ name, points: ring.map(polarXY), labelAnchor: polarXY([ax, ay]), derived: `${kind} through ${C.length} stand(s)`, _ring: ring, _kind: kind, _C: C });
  }
  // v1.12 (second round): a short linear concourse of a terminal that also has a crescent (CGK T3: the apron F
  // stands F1 / F2 and the G / H crescent) is one L-shaped building: the arm along the F stands is cut back at
  // its end toward the crescent and a wing joins it to the crescent's nearest end
  for (const arm of buildings.filter((b) => b._kind === 'linear')) {
    const cres = buildings.find((b) => b !== arm && b.name === arm.name && b._kind === 'crescent');
    if (!cres) continue;
    const R = arm._ring, K = cres._ring.length / 2 - 1, cr = cres._ring;
    const ends = [[cr[0], cr[2 * K + 1]], [cr[K], cr[K + 1]]];
    const amid = [(R[0][0] + R[2][0]) / 2, (R[0][1] + R[2][1]) / 2];
    const E = ends.map((e) => ({ e, d: Math.hypot((e[0][0] + e[1][0]) / 2 - amid[0], (e[0][1] + e[1][1]) / 2 - amid[1]) })).sort((p, q) => p.d - q.d)[0];
    if (E.d > 700) continue;
    // arm frame: u along R[0] → R[1], n from the facade (R[0]) to the back (R[3])
    const u = norm([R[1][0] - R[0][0], R[1][1] - R[0][1]]), n = norm([R[3][0] - R[0][0], R[3][1] - R[0][1]]);
    const T = (p) => (p[0] - R[0][0]) * u[0] + (p[1] - R[0][1]) * u[1], L = T(R[1]);
    const W = (t, d) => [R[0][0] + u[0] * t + n[0] * d, R[0][1] + u[1] * t + n[1] * d], depth = Math.hypot(R[3][0] - R[0][0], R[3][1] - R[0][1]);
    const em = [(E.e[0][0] + E.e[1][0]) / 2, (E.e[0][1] + E.e[1][1]) / 2], toEnd = T(em) > L / 2; // the crescent lies past R[1]
    const st = arm._C.map((s) => T(s.p)), last = toEnd ? Math.max(...st) + 25 : Math.min(...st) - 25;
    const [e0, e1] = [...E.e].sort((p, q) => (toEnd ? T(q) - T(p) : T(p) - T(q))); // e0: the far edge of the wing
    const tw = toEnd ? Math.min(last - 60, T(e1)) : Math.max(last + 60, T(e1)); // inner edge of the wing on the arm's back
    const ring = toEnd
      ? [W(0, 0), W(last, 0), e0, e1, W(tw, depth), W(0, depth)]
      : [W(L, depth), W(last, depth), e0, e1, W(tw, 0), W(L, 0)].reverse();
    const blocked = blockedBy(ring);
    if (blocked) warnings.push(`${icao}: ${arm.name} L wing overlaps ${blocked} taxiway/runway sample point(s)`);
    let ax = 0, ay = 0; for (const p of ring) { ax += p[0] / ring.length; ay += p[1] / ring.length; }
    Object.assign(arm, { points: ring.map(polarXY), labelAnchor: polarXY([ax, ay]), derived: `${arm.derived}, L wing to the ${arm.name} crescent` });
  }
  for (const b of buildings) { delete b._ring; delete b._kind; delete b._C; }
  // cargo warehouse behind the cargo stands (away from the taxilanes); remote stands get no building
  const cargo = S.filter((s) => s.g.terminal === 'CARGO');
  // v1.14: "cargoVillage": false (WMKP): the chart draws its own cargo buildings (CRG_BLD, BLK_A, BLK_B), no derived warehouse
  if (cargo.length && SX.cargoVillage === false) for (const s of cargo) { s.n = norm([s.p[0] - s.l[0], s.p[1] - s.l[1]]); s.u = [-s.n[1], s.n[0]]; s.g.noseBearingDeg = +(((Math.atan2(s.n[0], s.n[1]) / DEG) + 360) % 360).toFixed(1); }
  if (cargo.length && SX.cargoVillage !== false) {
    let cx = 0, cy = 0, lx = 0, ly = 0; for (const s of cargo) { cx += s.p[0] / cargo.length; cy += s.p[1] / cargo.length; lx += s.l[0] / cargo.length; ly += s.l[1] / cargo.length; }
    let [nx, ny] = norm([cx - lx, cy - ly]);
    if (cargo.length >= 2) { const [ux, uy] = norm([cargo[1].p[0] - cargo[0].p[0], cargo[1].p[1] - cargo[0].p[1]]); const s0 = nx * -uy + ny * ux; nx = -uy * Math.sign(s0 || 1); ny = ux * Math.sign(s0 || 1); }
    const ux = -ny, uy = nx, c = [cx + nx * 80, cy + ny * 80];
    const half = Math.max(110, cargo.length * 70), d = 38;
    const box = [[-half, -d], [half, -d], [half, d], [-half, d]].map(([t, q]) => [c[0] + ux * t + nx * q, c[1] + uy * t + ny * q]);
    for (const s of cargo) { s.n = [nx, ny]; s.u = [-ny, nx]; s.g.noseBearingDeg = +(((Math.atan2(nx, ny) / DEG) + 360) % 360).toFixed(1); }
    buildings.push({ name: 'CARGO VILLAGE', style: 'warehouse', points: box.map(polarXY), labelAnchor: polarXY(c), derived: 'cargo stands' });
  }
  // v1.12 (second round): hand-drawn buildings (data/airports/v2/<ICAO>.structures.json, WSSS) replace the derived
  // terminals (the cargo warehouse stays); each passenger stand then faces the nearest facade of its terminal, or
  // with noseAlongLead along its lead-in edge
  let SO = o.structures;
  if (SX.nodeBuildings) { // v1.14: the node outlines, in chart metres (the same "en" as a hand-drawn building)
    const extra = [];
    for (const B of SX.nodeBuildings) {
      if (B.hidden) continue; // v2.0: only taken out of the taxi graph
      const ids = [...bldOf].filter(([, b]) => b === B).map(([id]) => id), nb = new Map(ids.map((id) => [id, []]));
      for (const e of v2.edges) if (bldEdge(e) && nb.has(e.origin_node) && nb.has(e.destination_node)) { nb.get(e.origin_node).push(e.destination_node); nb.get(e.destination_node).push(e.origin_node); }
      let cur = ids.find((id) => nb.get(id).length === 1) || ids[0], prev = null;
      const ring = [];
      while (cur && !ring.includes(cur)) { ring.push(cur); const nx = nb.get(cur).find((q) => q !== prev && !ring.includes(q)); prev = cur; cur = nx; }
      if (ring.length !== ids.length) warnings.push(`${icao}: ${B.name} outline is not one ring or chain (${ring.length} of ${ids.length} nodes)`);
      // v1.14: "doorNodes": [id, id] (WAAA hangars): the outline edge between them is the door face (roof.door = its index)
      let roof = B.roof;
      if (B.doorNodes) { const k = ring.findIndex((id, j) => B.doorNodes.includes(id) && B.doorNodes.includes(ring[(j + 1) % ring.length])); if (k >= 0) roof = { ...(roof || {}), door: k }; else warnings.push(`${icao}: ${B.name} door nodes are not one outline edge`); }
      extra.push({ name: B.name, style: B.style, height: B.height, roof, en: ring.map((id) => cart.get(id)), nodes: ring });
    }
    SO = { ...SO, buildings: [...(SO.buildings || []), ...extra] };
  }
  if (SO && SO.buildings) {
    const th = (SO.axisDeg || 0) * DEG, uvXY = ([u, v]) => [u * Math.sin(th) + v * Math.cos(th), u * Math.cos(th) - v * Math.sin(th)];
    for (let i = buildings.length - 1; i >= 0; i--) if (buildings[i].style !== 'warehouse') buildings.splice(i, 1);
    const rings = [];
    for (const b of SO.buildings) {
      const ring = b.en ? b.en.map(toG) : b.uv.map(uvXY); rings.push({ name: b.name, ring });
      let ax = 0, ay = 0; for (const p of ring) { ax += p[0] / ring.length; ay += p[1] / ring.length; }
      buildings.push({ name: b.name, style: b.style, roof: { heightM: b.height, pier: !!b.pier, ...(b.roof || {}) }, points: ring.map(polarXY), labelAnchor: polarXY([ax, ay]), derived: 'hand-drawn (structures file)' });
    }
    for (const s of S) {
      if (s.g.terminal === 'CARGO' || s.g.terminal === 'Apron') continue;
      let best = null;
      for (const R of rings) {
        if (R.name.toUpperCase() !== String(s.g.terminal).toUpperCase()) continue;
        for (let k = 0; k < R.ring.length; k++) {
          const p = R.ring[k], q = R.ring[(k + 1) % R.ring.length], dx = q[0] - p[0], dy = q[1] - p[1];
          const t = Math.max(0, Math.min(1, ((s.p[0] - p[0]) * dx + (s.p[1] - p[1]) * dy) / (dx * dx + dy * dy)));
          const c = [p[0] + dx * t, p[1] + dy * t], d = Math.hypot(c[0] - s.p[0], c[1] - s.p[1]);
          if (!best || d < best.d) best = { d, c };
        }
      }
      if (!best || best.d < 1) continue;
      // the nose follows the chart's lead-in edge (taxilane node → stand), so the painted lead-in line, the
      // pavement and the parked aircraft stay in one line; the buildings are drawn to lie ahead of the noses
      const n = SO.noseAlongLead ? norm([s.p[0] - s.l[0], s.p[1] - s.l[1]]) : norm([best.c[0] - s.p[0], best.c[1] - s.p[1]]);
      s.g.noseBearingDeg = +(((Math.atan2(n[0], n[1]) / DEG) + 360) % 360).toFixed(1);
    }
  }
  // aprons: by apron letter, the hull of its taxilane nodes and its stands (aircraft footprint behind each nose)
  const apronKey = (id) => { const m = /^APN([A-Z]+)/.exec(id); return m ? (m[1] === 'CRG' ? 'CARGO' : m[1]) : null; };
  const groups = new Map();
  const put = (k, p) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); };
  for (const n of nodes) { const k = n.type === 'taxiway' ? apronKey(n.label || n.id) : null; if (k) put(k, XY(n.id)); }
  // v1.12 (second round): taxilane nodes named in the structures file pave the apron too (WICC: both primary taxiways)
  for (const [k, ids] of Object.entries((SO && SO.apronNodes) || {})) for (const id of ids) if (pos.has(id)) put(k, XY(id));
  for (const s of S) {
    const k = s.g.apron || 'X';
    // v1.12: cockpit at the gate node, the tail up to ~66 m behind
    for (const [f, w] of [[8, 36], [-70, 36]]) for (const sg of [-1, 1]) put(k, [s.p[0] + s.n[0] * f + s.u[0] * w * sg, s.p[1] + s.n[1] * f + s.u[1] * w * sg]);
  }
  const aprons = [];
  // v2.0: points of any structure as "en" (chart metres) or "uv" (along axisDeg, WSSS)
  const thS = (SX.axisDeg || 0) * DEG, pts = (r) => (r.en ? r.en.map(toG) : r.uv.map(([u, v]) => [u * Math.sin(thS) + v * Math.cos(thS), u * Math.cos(thS) - v * Math.sin(thS)]));
  for (const [k, pts] of SX.hullAprons === false ? [] : groups) { // v2.0 (WICC): the structures file draws every apron itself
    if (pts.length < 3) continue;
    const poly = buffer(hull(pts), 12);
    let cx = 0, cy = 0; for (const p of pts) { cx += p[0] / pts.length; cy += p[1] / pts.length; }
    aprons.push({ name: `APRON ${k}`, points: poly.map(polarXY), labelAnchor: polarXY([cx, cy]) });
  }
  // v1.14: extra paved areas drawn in the structures file ("aprons": [{ name, en: [[east, north], …] }] in chart metres;
  // WMKP: the helicopter apron in front of the tower)
  for (const A of SX.aprons || []) {
    const ring = pts(A); let cx = 0, cy = 0; for (const p of ring) { cx += p[0] / ring.length; cy += p[1] / ring.length; }
    aprons.push({ name: A.name, points: ring.map(polarXY), labelAnchor: polarXY([cx, cy]) });
  }
  // perimeter: hull of every node, 350 m out
  // (v2.0: or the real boundary, "perimeter": [[east, north] …], WICC)
  const perim = SX.perimeter ? SX.perimeter.map(toG) : buffer(hull(nodes.map((n) => XY(n.id))), 350, 2);

  const graph = {
    schemaVersion: '2.0-arp-polar',
    source: { format: 'v2', chart: v2.chart_reference, scale: v2.cartographic_scale, description: v2.verbal_description },
    metadata: { id: icao, airportTitle: (v2.aerodrome || '').split('—').pop().trim(), icao, iata, arp: { latitude: lat0, longitude: lon0, elevationFt: o.v1Graph?.metadata?.arp?.elevationFt }, positions: report.method },
    runways, nodes, edges,
    structures: { perimeter: perim.map(polarXY), aprons, buildings, jetbridges: [], ...structExtras(SO, toG),
      // v1.14: helicopter stands ("helipads": [{ en, radiusM }]; WMKP), painted as a circle with an H
      ...(SX.helipads ? { helipads: SX.helipads.map((h) => ({ position: polarXY(toG(h.en)), radiusM: h.radiusM || 12, headingDeg: h.headingDeg || 0 })) } : {}),
      // v1.14: roads off the airfield (WIMM: the highway behind the terminal), centre lines in the ARP-polar frame
      ...(SX.shore ? { shore: true } : {}), // v2.0: built out into the sea (DPS)
      ...(SX.roads ? { roads: SX.roads.map((r) => ({ name: r.name, widthM: r.widthM, lanes: r.lanes, ...(r.bridge ? { bridge: true } : {}), ...(r.flyover ? { flyover: true } : {}), ...(r.oneway ? { oneway: true } : {}), points: pts(r).map(polarXY) })) } : {}),
      // v2.0 (KUL): rail tracks, the perimeter fence, oil palm estates and the AIP obstacles
      ...Object.fromEntries(['rails', 'fences', 'palms', 'ponds'].filter((k) => SX[k]).map((k) => [k, SX[k].map((r) => ({ ...(r.name ? { name: r.name } : {}), ...(r.flyover ? { flyover: true } : {}), points: pts(r).map(polarXY) }))])),
      ...(SX.woods ? { woods: SX.woods.map((r) => ({ spacingM: r.spacingM, ...(r.row ? { row: true } : {}), points: pts(r).map(polarXY) })) } : {}), // v2.0: trees (WIMM)
      ...Object.fromEntries(['drawnStands', 'staticBridges'].filter((k) => SX[k]).map((k) => [k, SX[k].map((r) => ({ ...(r.name ? { name: r.name } : {}), points: pts(r).map(polarXY) }))])), // v2.0: real stands without a place in the taxi graph (WSSS)
      ...(SX.trench ? { trench: { ...SX.trench, en: undefined, points: SX.trench.en.map((p) => polarXY(toG(p))) } } : {}), // v2.0: a road under a taxiway (WIII)
      ...(SX.holdM ? { holdM: SX.holdM } : {}),
      ...(SX.masts ? { masts: SX.masts.map((q) => ({ name: q.name, topM: q.topM, ...(q.mark ? { mark: q.mark } : {}), position: polarXY(toG(q.en)) })) } : {}) },
  };
  const v1 = o.v1Spec || {};
  const spec = {
    ...v1, icao: icao || v1.icao, iata: iata || v1.iata, graph: 'v2', sourceFormat: 'v2',
    idents: Object.fromEntries(runways.map((r) => [r.name, r.name.slice(4).split('/')])),
    activeRunway: runways.some((r) => r.name === v1.activeRunway) ? v1.activeRunway : runways[0]?.name,
    edgeStyles: o.styles || null,
  };
  if (SO && SO.jetbridges) spec.jetbridges = { ...(spec.jetbridges || {}), ...SO.jetbridges };
  // v1.14: approach-light system per landing runway ("approachLights": { "04": { lengthM, type } }; WMKP: CAT I 900 m on
  // 04, a simple 300 m system on 22); runway ends not named keep the default lights
  if (SX.approachLights) spec.approachLights = SX.approachLights;
  // v1.14: PAPI from the chart's "papi" nodes (id RWYxx): metres past the threshold and to the left of the centre line,
  // measured after the fit (WMKP); runway ends without one keep the default (aim point, 15 m off the edge)
  const papi = {};
  for (const n of v2.nodes.filter((q) => q.type === 'papi')) {
    const id = n.id.replace(/^RWY?_?/, ''), rw = runways.find((r) => r.halves.some((h) => h.designator === `RWY${id}`));
    if (!rw) { warnings.push(`${icao}: PAPI ${n.id} matches no runway end`); continue; }
    const h = rw.halves.find((q) => q.designator === `RWY${id}`), t = XY(h.thrNodeId), p = XY(n.id), b = h.bearingDeg * DEG;
    const ua = Math.sin(b), ub = Math.cos(b), da = p[0] - t[0], db = p[1] - t[1];
    papi[id] = { alongM: r1(da * ua + db * ub), leftM: r1(-da * ub + db * ua) };
  }
  if (Object.keys(papi).length) spec.papi = papi;
  if (SO && SO.edgeStyles && spec.edgeStyles) { // per-airport light overrides (WSSS: runway links lit red)
    spec.edgeStyles = { ...spec.edgeStyles };
    for (const [k, v] of Object.entries(SO.edgeStyles)) if (k !== 'note' && spec.edgeStyles[k]) spec.edgeStyles[k] = { ...spec.edgeStyles[k], ...v, lights: { ...spec.edgeStyles[k].lights, ...(v.lights || {}) } };
  }
  return { spec, graph, report, warnings };
}

// report: node tools/aerodromes.mjs --v2 (converts every data/airports/v2 file and prints the fit and the runways)
