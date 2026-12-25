// v2.0: the supplied propeller aircraft (ATR 72-600, ATR 42-600, Cessna 180) made ready for src/glb-aircraft.js.
//   node tools/prep-props.mjs <at76|at46|c180> <in.glb> <out.glb> [--list] [--image<N>=<file>]
// The files come from three different exporters. This writes one plain layout for all of them: metres, y up, nose
// towards +z, every node transform applied, one mesh per part and material, and the parts the game moves by themselves
// in meshes of their own, found by name: gearN_* (nose wheel, or the Cessna's tail wheel), gearM_* (main gear),
// propL_* / propR_* (propellers; propL is the only one on the Cessna). Cabin and cockpit interiors are left out.
//   --list        prints the loose pieces (triangles joined by their corners) with their bounds, and writes nothing
//   --image<N>=   uses <file> in place of the source's image N (a smaller copy)
import fs from 'node:fs';
const [kind, inp, out, ...flags] = process.argv.slice(2);
const b = fs.readFileSync(inp), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString());
const bin = b.subarray(20 + jl + 8);
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, SZ = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
const acc = (ai) => {
  const a = j.accessors[ai], v = j.bufferViews[a.bufferView], n = NC[a.type], sz = SZ[a.componentType], st = v.byteStride || n * sz;
  const base = (v.byteOffset || 0) + (a.byteOffset || 0), o = new Float64Array(a.count * n);
  const rd = { 5121: (p) => bin.readUInt8(p), 5123: (p) => bin.readUInt16LE(p), 5125: (p) => bin.readUInt32LE(p), 5126: (p) => bin.readFloatLE(p) }[a.componentType];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) o[i * n + c] = rd(base + i * st + c * sz);
  return o;
};
const mul = (A, B) => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
const loc = (n) => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, ...t, 1];
};

// per aircraft: axes (world -> nose +z), scale, what to leave out, and which part a loose piece belongs to.
// part(path, box, mat): path = node names from the root, box = [x0, x1, y0, y1, z0, z1] of the loose piece in metres
const mid = (B, k) => (B[2 * k] + B[2 * k + 1]) / 2;
const K = {
  at76: { // "ATR 72 - 600" by Oyan3D, CC-BY-4.0. Both propellers in one mesh, the gear in three
    axes: (x, y, z) => [x, y, z], length: 27.17,
    drop: () => false,
    part: (p, B) => (/Cylinder\.024/.test(p) ? (mid(B, 0) > 0 ? 'propL' : 'propR') : /Cylinder\.02[01]|Circle\.027/.test(p) ? 'gearN' : /Cylinder\.02[23]|Cube\.027/.test(p) ? 'gearM' : 'body'),
  },
  at46: { // "ATR 42-600" by AF267, CC-BY-4.0
    axes: (x, y, z) => [-z, y, x], length: 22.67,
    drop: (p, m) => /galley|bagbay|Material__|curtain/i.test(p) || /interior|curtain|^material$/.test(m),
    part: (p, B) => (/prop_|cone_/i.test(p) ? (mid(B, 0) > 0 ? 'propL' : 'propR') : /noseGear|noseDoor/.test(p) ? 'gearN' : /leftGear|rightGear|leftDoor|rightDoor/.test(p) ? 'gearM'
      : /leftFlap/.test(p) ? 'flapL' : /rightFlap/.test(p) ? 'flapR' : /leftSpoil/i.test(p) ? 'spoilL' : /rightSpoil/i.test(p) ? 'spoilR' : /leftAil/.test(p) || /trimAilL|leftTrim/i.test(p) ? 'ailL' : /rightAil/.test(p) ? 'ailR'
        : /elevator/.test(p) ? (mid(B, 0) > 0 ? 'elevL' : 'elevR') : /rudder/.test(p) ? 'rudder' : 'body'),
    lower: (p) => (/noseGear/.test(p) ? 0.231 : 0), // the nose gear is modelled with its strut pushed in: wheels down to the ground like the mains
  },
  c180: { // "Cessna 180 Skywagon (Bush version)" by helijah: exterior and glass only
    axes: (x, y, z) => [z, y, -x], length: 7.84,
    drop: (p, m) => !/^(DefaultWhite_texture\.png|transparent)$/.test(m),
    part: (p, B) => (3.92 - B[4] < 0.5 && Math.max(-B[0], B[1]) < 0.16 && (3.92 - B[5] < 0.02 || 3.92 - B[4] < 0.32) ? 'propL' : 'body'),
  },
}[kind];

const tris = []; // {path, mat, v: [[x,y,z,u,v] x3]}
const walk = (i, M, path) => {
  const n = j.nodes[i], W = mul(M, loc(n)), p = path + '/' + (n.name || '');
  if (n.mesh != null) for (const pr of j.meshes[n.mesh].primitives) {
    if ((pr.mode ?? 4) !== 4) continue;
    const mat = pr.material ?? 0, mn = j.materials[mat].name || '';
    if (K.drop(p, mn)) continue;
    const P = acc(pr.attributes.POSITION), T = pr.attributes.TEXCOORD_0 != null ? acc(pr.attributes.TEXCOORD_0) : null;
    const I = pr.indices != null ? acc(pr.indices) : Float64Array.from({ length: P.length / 3 }, (_, k) => k);
    const flip = W[0] * (W[5] * W[10] - W[9] * W[6]) - W[4] * (W[1] * W[10] - W[9] * W[2]) + W[8] * (W[1] * W[6] - W[5] * W[2]) < 0;
    const at = (k) => { const x = P[3 * k], y = P[3 * k + 1], z = P[3 * k + 2]; const q = K.axes(W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]); return [...q, T ? T[2 * k] : 0, T ? T[2 * k + 1] : 0]; };
    for (let k = 0; k + 2 < I.length; k += 3) { const t = [at(I[k]), at(I[k + 1]), at(I[k + 2])]; if (flip) [t[1], t[2]] = [t[2], t[1]]; tris.push({ path: p, mat, v: t }); }
  }
  for (const c of n.children || []) walk(c, W, p);
};
for (const r of j.scenes[j.scene || 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], '');
// metres, centred on the middle of the wing span, lowest point at y = 0
const bb = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
const grow = (B, q) => { for (let k = 0; k < 3; k++) { B[2 * k] = Math.min(B[2 * k], q[k]); B[2 * k + 1] = Math.max(B[2 * k + 1], q[k]); } };
for (const t of tris) for (const q of t.v) grow(bb, q);
const s = K.length / (bb[5] - bb[4]), off = [(bb[0] + bb[1]) / 2, bb[2], (bb[4] + bb[5]) / 2];
for (const t of tris) for (const q of t.v) for (let k = 0; k < 3; k++) q[k] = (q[k] - off[k]) * s;
console.log(kind, 'triangles', tris.length, 'scale', s.toFixed(4), 'span', ((bb[1] - bb[0]) * s).toFixed(2), 'height', ((bb[3] - bb[2]) * s).toFixed(2), 'length', ((bb[5] - bb[4]) * s).toFixed(2));

// loose pieces: triangles joined by equal corners (within 1 mm), per node
const par = tris.map((_, i) => i), find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
const seen = new Map();
tris.forEach((t, i) => { for (const q of t.v) { const k = t.path + q.slice(0, 3).map((c) => Math.round(c * 1000)).join(); if (seen.has(k)) par[find(i)] = find(seen.get(k)); else seen.set(k, i); } });
const pieces = new Map();
tris.forEach((t, i) => { const r = find(i); let p = pieces.get(r); if (!p) pieces.set(r, (p = { path: t.path, B: [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity], n: 0, mats: new Set(), t: [] })); p.n++; p.mats.add(j.materials[t.mat].name); p.t.push(t); for (const q of t.v) grow(p.B, q); });
for (const p of pieces.values()) { p.part = K.part(p.path, p.B); const dy = K.lower && K.lower(p.path); if (dy) for (const t of p.t) for (const q of t.v) q[1] -= dy; }
if (flags.includes('--list')) {
  const zN = K.length / 2;
  for (const p of [...pieces.values()].sort((a, c) => c.n - a.n).slice(0, 90)) console.log(String(p.n).padStart(5), p.path.split('/').slice(-2).join('/').slice(-30).padEnd(30), 'x', p.B[0].toFixed(2), p.B[1].toFixed(2), ' h', p.B[2].toFixed(2), p.B[3].toFixed(2), ' aft', (zN - p.B[5]).toFixed(2), (zN - p.B[4]).toFixed(2), [...p.mats].join(','), p.part);
  process.exit(0);
}

// out: one mesh per part and material, 16-bit indices where they fit, normals left to the game
const groups = new Map();
for (const p of pieces.values()) { const g = p.part; for (const t of p.t) { const k = g + '|' + t.mat; let l = groups.get(k); if (!l) groups.set(k, (l = [])); l.push(t); } }
const o = { asset: { version: '2.0', generator: 'jetline tools/prep-props.mjs' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: kind, children: [] }], meshes: [], materials: [], textures: [], images: [], samplers: [{}], accessors: [], bufferViews: [], buffers: [{}] };
const chunks = []; let len = 0;
const put = (buf, target) => { const pad = (4 - (len % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); len += pad; } o.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: buf.length, ...(target ? { target } : {}) }); chunks.push(buf); len += buf.length; return o.bufferViews.length - 1; };
const matMap = new Map(), imgMap = new Map();
const matOf = (mi) => {
  if (matMap.has(mi)) return matMap.get(mi);
  const m = j.materials[mi], pb = m.pbrMetallicRoughness || {}, n = { name: m.name, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: pb.roughnessFactor ?? 0.6 } };
  if (pb.baseColorFactor) n.pbrMetallicRoughness.baseColorFactor = pb.baseColorFactor;
  if (pb.baseColorTexture) {
    const si = j.textures[pb.baseColorTexture.index].source;
    if (!imgMap.has(si)) {
      const f = flags.find((x) => x.startsWith(`--image${si}=`)), im = j.images[si], v = j.bufferViews[im.bufferView];
      const file = f && f.slice(f.indexOf('=') + 1), data = file ? fs.readFileSync(file) : bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
      o.images.push({ mimeType: file ? (/\.png$/.test(file) ? 'image/png' : 'image/jpeg') : im.mimeType, bufferView: put(data) });
      o.textures.push({ source: o.images.length - 1, sampler: 0 }); imgMap.set(si, o.textures.length - 1);
      console.log('image', si, data.length);
    }
    n.pbrMetallicRoughness.baseColorTexture = { index: imgMap.get(si) };
  }
  o.materials.push(n); matMap.set(mi, o.materials.length - 1); return o.materials.length - 1;
};
for (const [k, L] of groups) {
  const [part, mi] = k.split('|'), m = matOf(+mi), tex = !!o.materials[m].pbrMetallicRoughness.baseColorTexture;
  const ix = new Map(), P = [], T = [], I = [];
  for (const t of L) for (const q of t.v) { const kk = q.map((c, i) => (i < 3 ? c.toFixed(4) : tex ? c.toFixed(5) : 0)).join(); let i = ix.get(kk); if (i == null) { i = ix.size; ix.set(kk, i); P.push(q[0], q[1], q[2]); T.push(q[3], q[4]); } I.push(i); }
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  P.forEach((c, i) => { mn[i % 3] = Math.min(mn[i % 3], Math.fround(c)); mx[i % 3] = Math.max(mx[i % 3], Math.fround(c)); });
  const A = (a) => { o.accessors.push(a); return o.accessors.length - 1; };
  const prim = { attributes: { POSITION: A({ bufferView: put(Buffer.from(Float32Array.from(P).buffer), 34962), componentType: 5126, count: ix.size, type: 'VEC3', min: mn, max: mx }) }, material: m };
  if (tex) prim.attributes.TEXCOORD_0 = A({ bufferView: put(Buffer.from(Float32Array.from(T).buffer), 34962), componentType: 5126, count: ix.size, type: 'VEC2' });
  const big = ix.size > 65535;
  prim.indices = A({ bufferView: put(Buffer.from((big ? Uint32Array : Uint16Array).from(I).buffer), 34963), componentType: big ? 5125 : 5123, count: I.length, type: 'SCALAR' });
  const name = `${part}_${(o.materials[m].name || 'm').replace(/[^A-Za-z0-9]/g, '')}`;
  o.meshes.push({ name, primitives: [prim] }); o.nodes.push({ name, mesh: o.meshes.length - 1 }); o.nodes[0].children.push(o.nodes.length - 1);
  console.log(name, L.length);
}
o.buffers[0].byteLength = len;
let js = Buffer.from(JSON.stringify(o)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
let bn = Buffer.concat(chunks); bn = Buffer.concat([bn, Buffer.alloc((4 - (bn.length % 4)) % 4)]);
const h = Buffer.alloc(12), h1 = Buffer.alloc(8), h2 = Buffer.alloc(8);
h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + bn.length, 8);
h1.writeUInt32LE(js.length, 0); h1.writeUInt32LE(0x4e4f534a, 4); h2.writeUInt32LE(bn.length, 0); h2.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(out, Buffer.concat([h, h1, js, h2, bn]));
console.log('->', out, fs.statSync(out).size);
