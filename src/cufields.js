import * as THREE from 'three';
import { CUT_GLSL, OPEN, cuTextures, cutFor, openAt } from './cutiles.js';
import { mulberry32, hash2, vnoise, smoothstep, DEG } from './util.js';
import { WIND, CB, SUNLIGHT, noiseTexture, solidQuad, pattern } from './cumulonimbus.js';

// the ceiling of Cloudy weather (v2.0), base 3,000 ft, in regions that cover 40 % of the journey (cloud-regions.js), with gaps (cutiles.js): stratocumulus (closed and lumpy, small turrets, top 6,500 ft),
// cumulus congestus (big cauliflower heads up to 13,500 ft that grow out of it), cumulus radiatus (parallel rows along the wind, with gaps) and
// nimbostratus (thick, featureless, top about 11,000 ft). One turns into the other over tens of kilometres; no flat sheet lies between them.
// Where: smooth noises drawn from the flight's seed (cuAt). Over ground above about 1,000-1,500 ft it opens (the hats take over there).
//
// Drawn like the towers: a pass into a small target before the world pass, then one quad with its own depth. Two height maps (top and
// underside) give the overall shape, 3D noise the billows. the hats over high ground (weather.js Relief) are drawn here too.
// Neither near, no cost.
const FT = 0.3048;
export const CU = {
  base: 3000 * FT,
  top: 6500 * FT, // of the closed layer
  tower: 13500 * FT, // of the highest congestus that grows out of it
  open: [0.24, 0.42], // where the noise of the gaps (cuAt) is below the first there is none of it, above the second it is closed: over 80 % of the map
  // the share of the layer that is left between its gaps, and the camera heights between which it changes: seen from cruise half as much
  cover: { low: 0.78, high: 0.33, from: 10000 * FT, to: 20000 * FT },
  rain: 10500 * FT, // of the nimbostratus, into which the layer swells
  row: 4400,
  reach: 150000, // m: farther away the haze hides it, and nothing is drawn
  scale: 0.5
};
const PN = 64, PC = 6000, PM = PN * PC; // cover map: 64 x 64 texels of 6 km. R: cover, G: 0 heaped ... 1 radiatus, B: how much congestus towers up, A: how far it swells into nimbostratus
const TN = 512, TILE = 24000, TILE2 = 61000, POUCH = 105, FADE = 330, LOBE = 4200;

// cover (0 ... 1), the share of radiatus, of congestus and of nimbostratus at a place, before the ground is asked. All of them change over tens of
// kilometres, so one kind of cloud grows out of the other. What is neither is stratocumulus: a closed, lumpy
// ceiling (opacus) with small turrets (castellanus)
export function cuAt(x, z, seed, out = {}) {
  const gap = 0.6 * vnoise(x / 75000, z / 75000, seed + 401) + 0.4 * vnoise(x / 26000, z / 26000, seed + 402), kind = vnoise(x / 140000, z / 140000, seed + 403);
  out.rad = smoothstep(0.6, 0.86, kind);
  out.tow = 1 - smoothstep(0.3, 0.62, kind);
  out.ns = smoothstep(0.32, 0.62, pattern(x, z, seed)) * (1 - out.tow) * (1 - out.rad);
  out.w = Math.max(smoothstep(...CU.open, gap), smoothstep(0.2, 0.7, out.ns)); // the nimbostratus has no gaps
  return out;
}

export const CU_TILES = { near: TILE / 2, far: TILE2 / 2 }; // m, a Wang tile at the two sizes at which the shape is read

const VERT = 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const f1 = (v) => v.toFixed(1);
// the shape of the fields, also used for their shadow (cloudshadow.js)
export const CU_SHAPE = `${CUT_GLSL}
  float gTow; float gNs; uniform sampler2D tMap; uniform float uCov; uniform sampler2D tLobe; uniform vec2 uMO; uniform vec2 uO1; uniform vec2 uO2; uniform vec2 uO3; uniform float uRow; uniform vec2 uW; uniform float uPix;
  const float BASE = ${f1(CU.base)}, T = ${f1(CU.top - CU.base)};
  // p: metres from the origin (the camera), t: distance; returns (top, underside, height 0 ... 1) of the layer; no cloud: height < 0.03. gTow: the big heads that
  // tower out of it, about 0.4 at the foot of one ... 1 in the middle of the strongest
  vec3 surf(vec2 p, float t) {
    gTow = gNs = 0.0; vec4 m = textureLod(tMap, p / ${f1(PM)} + uMO, 0.0); if (m.r < 0.02) return vec3(-1e4, 1e5, 0.0);
    float lod = max(0.0, log2(t * uPix * ${(TN / TILE).toFixed(6)}));
    vec4 w = cuT(p + uO2, ${f1(TILE2 / 2)}, max(0.0, log2(t * uPix * ${(TN / TILE2).toFixed(6)})));
    float n = w.b, v = ${OPEN.w[0]} * w.a - uCov + 0.03 * m.a; if (v < -${(OPEN.w[1] + OPEN.w[2]).toFixed(3)}) return vec3(-1e4, 1e5, 0.0); // no cloudlet can stand here
    vec4 a = cuT(p + uO1, ${f1(TILE / 2)}, lod); v += ${OPEN.w[1]} * a.a; if (v < -${OPEN.w[2].toFixed(3)}) return vec3(-1e4, 1e5, 0.0);
    if (v < 0.3) v += ${OPEN.w[2]} * cuT(p + uO1, ${f1(OPEN.near)}, max(lod + 1.5, 3.5)).a; float gap = smoothstep(0.0, 0.14, v), mid = smoothstep(0.0, 0.3, v); // mid: 0 at the edge of a bank and in single cloudlets, which stay low m.r *= gap; m.a *= gap; if (m.r < 0.02) return vec3(-1e4, 1e5, 0.0); // the gaps
    // e: 1 in the middle of the field ... 0 at its end. On the way out only the strongest heads and rows are left (wider and wider gaps), each narrower, lower and thinner
    float hc = 0.0, hr = 0.0, e = smoothstep(0.0, 0.85, m.r), g = 1.0 - e, low = (0.3 + 0.7 * e) * smoothstep(0.0, 0.1, e);
    if (m.g < 0.99) hc = (0.3 * smoothstep(0.35, 0.8, e) + 1.05 * smoothstep(0.12 + 0.6 * g, 0.95 + 0.1 * g, a.r + 0.5 * g * (a.b - 0.5)) * (0.4 + 0.6 * smoothstep(0.3, 0.7, n))) * low;
    if (m.b > 0.01) gTow = w.r - (1.0 - m.b * e) * 0.7 - 0.3 * (1.0 - mid);
    if (m.g > 0.01) { // rows along the wind
      float v = dot(p, vec2(-uW.y, uW.x)) / ${f1(CU.row)} + uRow + (n - 0.5) * 0.9, r = 1.0 - abs(2.0 * fract(v) - 1.0);
      hr = smoothstep(0.36 + 0.42 * g, 0.85 + 0.25 * g, r + 0.4 * (a.r - 0.45) + 0.3 * (a.b - 0.5)) * (0.25 + 0.75 * a.r) * mix(1.0, smoothstep(0.25, 0.6, a.r + 0.6 * (a.b - 0.5)), g) * low; // the rows also break up
    }
    gNs = m.a * ${f1(CU.rain - CU.top)} * (0.45 + 1.0 * n); // m, on top of the layer: the nimbostratus, gently uneven
    float h = mix(mix(hc, hr, m.g), 0.6 + 0.4 * hc, m.a), d = t > 14000.0 ? 0.35 : cuT(p + uO1, ${f1(TILE / 8)}, lod + 2.0).g; // fine billows near the camera
    h *= 0.22 + 0.78 * mid; h += 0.09 * (d - 0.5) * smoothstep(0.0, 0.15, h);
    float l = textureLod(tLobe, (p + uO3) / ${f1(LOBE)}, max(0.0, log2(t * uPix * ${(256 / LOBE).toFixed(5)}))).r;
    return vec3(BASE + T * min(h, 1.0), BASE + 20.0 - ${f1(POUCH)} * l * min(1.0, h * 7.0) * (1.0 - 0.75 * m.a), h);
  }`;
// a volume like the towers, no longer the surface of a height map (whose steep sides showed streaks and a dotted rim close by).
// The height maps give the overall shape; 3D noise pushes the place where they are read about, so the sides bulge, overhang and fray.
const HN = 72, HC = 1500, HM = HN * HC; // the hats' map: 72 x 72 nodes of 1.5 km (weather.js HAT)
const BAND_MS = 1; // ms of JavaScript a frame for the night map (placeBand)
const NT = 4800, ND = 1200; // m, tiles of the noise: billows, detail (NT / ND whole)
const MARCH = `precision highp float; precision highp sampler3D;
  layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oDep; in vec2 vUv;
  uniform vec3 uF; uniform vec3 uR; uniform vec3 uU; uniform float uCamY; uniform float uLogF; uniform sampler3D tNoise; uniform vec2 uO4;
  uniform vec3 uL; uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uAmbT; uniform vec3 uAmbB; uniform float uSunE; uniform vec3 uFloor; uniform vec3 uFog; uniform vec2 uHaze;
  uniform sampler2D tBand; uniform vec2 uBO; uniform vec3 uDN; // the cloud over high ground by night (nightclouds.js), A its density; uDN: how much of the day's, the night's; z: 1 = there are fields too
  uniform sampler2D tFrC; uniform sampler2D tFrD; uniform float uNear; uniform vec4 uVeil; uniform float uFront; // uVeil: the blue haze in the gaps, seen from cruise: colour, how much; uFront: the towers, already drawn, when they may stand before this cloud (seen from above)
  uniform vec2 uSlab; uniform sampler2D tHat; uniform vec2 uHO; // the hats over high ground (weather.js Relief): R how much, G base, B thickness (km)
  const float FAR = 170000.0, TOWER = ${f1(CU.tower - CU.base)};
  float gDen; // the density of the cloud found last (cloud())
  ${SUNLIGHT}
  ${CU_SHAPE}
  // distance (m, roughly) to the cloud, negative inside; far from any cover 1e4. crease: 0 in the folds ... 1 on the billows; m: how thick the cloud is there, height in it
  float cloud(vec2 p, float y, float t, bool fine, out float crease, out vec2 m) {
    gDen = 1.0; crease = 0.5; m = vec2(0.0);
    if (uDN.z < 0.5) { // open air: no noise to look up
      float h = 0.0; if (uDN.x > 0.0) h = textureLod(tHat, p / ${f1(HM)} + uHO, 0.0).r; if (uDN.y > 0.0) h = max(h, textureLod(tBand, p / ${f1(HM)} + uBO, 0.0).r); if (h < 0.003 || dot(p, p) > 2.8e9) return 1e4;
    }
    if (y > BASE + T + 900.0) { // the clear air between the layer and the heads of the towers: how high the cloud can reach here, without any noise
      vec4 M = textureLod(tMap, p / ${f1(PM)} + uMO, 0.0); float up = clamp((0.7 * M.b - 0.08) / 0.52, 0.0, 1.0);
      float over = y - BASE - T - 700.0 - M.a * ${f1((CU.rain - CU.top) * 1.45)} - TOWER * pow(up, 0.667);
      if (over > 200.0 && (uDN.x <= 0.0 || textureLod(tHat, p / ${f1(HM)} + uHO, 0.0).r < 0.003) && (uDN.y <= 0.0 || textureLod(tBand, p / ${f1(HM)} + uBO, 0.0).r < 0.003)) return min(over * 0.7, 8999.0);
    }
    float px = t * uPix; vec3 w = vec3(p.x + uO4.x, y, p.y + uO4.y); crease = 0.5; m = vec2(0.0);
    vec3 n = px > 250.0 ? vec3(0.47) : textureLod(tNoise, w / ${f1(NT)}, max(0.0, log2(px * 1.6 / ${f1(NT / CB.noise.size)}))).rgb;
    float b = n.r * 0.5 + n.g * 0.33 + n.b * 0.17, k = 1.0 - smoothstep(50.0, 250.0, px), d = 1e4; vec2 q = p + (n.gb - 0.5) * 450.0 * k;
    vec3 s = surf(q, max(t, 1500.0));
    if (s.x > -1.0) {
      float hh = min(s.z, 1.0), top = BASE + T * mix(hh, 1.0 - (1.0 - hh) * (1.0 - hh), hh) + gNs; // rounder heads with steeper sides than the map's
      float lo = BASE + 60.0 - (BASE + 20.0 - s.y) * ${f1(FADE / POUCH)}; // the pouches hang about 1,000 ft down, thinner and thinner
      d = max(max(y - top, lo - y) * 0.6, (0.09 - s.z) * 2600.0); m = vec2(s.z, (y - BASE) / T); if (m.y > 0.1) m.y = 0.1 + (m.y - 0.1) * T / (T + gNs);
      if (gTow > 0.05) { // congestus: the higher, the narrower; its foot is part of the layer
        float u = clamp((y - BASE) / TOWER, 0.0, 1.2), e = max((mix(0.4, 0.92, u * sqrt(u)) - gTow) * 2800.0, (lo - y) * 0.6);
        if (e < d + 200.0 && y > BASE + 0.1 * T) m = vec2(max(m.x, clamp((gTow - 0.35) * 2.0, 0.0, 1.0)), min(m.y, 0.1 + u));
        float h = clamp(0.5 + 0.5 * (d - e) / 400.0, 0.0, 1.0); d = mix(d, e, h) - 400.0 * h * (1.0 - h);
      }
    }
    float near = 1.0 - smoothstep(44000.0, 52000.0, length(p)), amp = 1.0;
    for (int i = 0; i < 2; i++) { // the day's hats, the night's collars and veils
      float dn = i == 0 ? uDN.x : uDN.y; if (dn < 0.01 || near <= 0.0) continue;
      vec4 H = i == 0 ? textureLod(tHat, q / ${f1(HM)} + uHO, 0.0) : textureLod(tBand, q / ${f1(HM)} + uBO, 0.0); H.r *= near * dn; if (H.r <= 0.02) continue;
      float veil = 1.0 - smoothstep(0.3, 0.9, H.a);
      float a = cuT(q + uO1, ${f1(TILE / 4)}, max(0.0, log2(px * ${(TN * 2 / TILE).toFixed(6)}))).r, l = textureLod(tLobe, (p + uO3) / ${f1(LOBE)}, max(0.0, log2(px * ${(256 / LOBE).toFixed(5)}))).r, th = max(H.b * 1000.0, i == 0 ? 250.0 : 120.0), lo = H.g * 1000.0;
      float e = max(max(y - lo - th * (0.4 + 0.8 * a), lo + 60.0 - ${f1(FADE)} * l * (1.0 - 0.75 * veil) - y) * 0.6, (0.24 - 0.2 * a - H.r) * 2200.0);
      if (e < d) { d = e; m = vec2(min(1.0, H.r * 1.2), (y - lo) / th); gDen = H.a; amp = i == 0 ? 1.0 : 0.65 - 0.4 * veil; }
    }
    if (d > 9000.0) return d;
    d -= (b - 0.47) * 760.0 * amp * (0.25 + 0.75 * k) * (0.15 + 0.85 * smoothstep(0.0, 0.35, m.y)); crease = b;
    if (fine && k > 0.05 && d < 260.0) {
      vec3 f3 = textureLod(tNoise, w.zxy / ${f1(ND)}, max(0.0, log2(px * 1.6 / ${f1(ND / CB.noise.size)}))).rgb;
      float f = f3.r * 0.5 + f3.g * 0.32 + f3.b * 0.18; d -= (f - 0.47) * 300.0 * amp * k * smoothstep(260.0, 130.0, d); crease = b * 0.5 + f * 0.5;
    }
    return d;
  }
  float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
  // the light of a stretch of cloud: at its mean depth td; Ti: what still shines through it, cr: crease, m: as in cloud()
  vec3 shade(vec3 rd, float td, float Ti, float cr, vec2 m) {
    if (td > uHaze.y) return uFog;
    vec2 p = rd.xz * td, o; float y = uCamY + rd.y * td, fr = clamp(m.y, 0.0, 1.0), tau = 0.0, at = 0.0, s = 60.0, x;
    for (int i = 0; i < 5; i++) { // toward the sun
      at += s; vec3 g = uL * (at - 0.5 * s);
      if (y + g.y < uSlab.y) tau += clamp(-cloud(p + g.xz, y + g.y, i > 2 ? max(td, 260.0 / uPix) : max(td, s * 2.0), i < 2, x, o) / max(260.0, 0.6 * s), 0.0, 1.0) * s;
      s *= 2.2; if (i == 3 && td > 7000.0) break; // far away the last, longest step does not show
    }
    tau = (tau + 60.0 * m.x * (1.0 - smoothstep(0.0, 0.3, fr))) * ${CB.extinction.toFixed(3)}; // the base lies under all of the cloud
    float mu = dot(rd, uL), ph = min(mix(hg(mu, -0.15), hg(mu, 0.45), 0.35), 1.5), fold = smoothstep(0.26, 0.62, cr);
    float lit = (exp(-tau) + ${CB.scatter.a} * exp(-${CB.scatter.b} * tau) + ${(CB.scatter.a ** 2).toFixed(4)} * exp(-${(CB.scatter.b ** 2).toFixed(5)} * tau)) * mix(1.0, fold, ${f1(CB.powder)});
    float rim = ${f1(CB.silver)} * Ti * pow(max(mu, 0.0), 5.0) * exp(-0.006 * tau);
    vec3 key = sunAt(y) + uMoon, amb = mix(uAmbB, uAmbT, 0.2 + 0.8 * fr) * (0.38 + 0.74 * fold) * (1.0 - 0.3 * smoothstep(0.1, 0.7, m.x) * (1.0 - smoothstep(0.0, 0.25, fr))); // darkest under the thickest part
    vec3 c = max(key * (pow(lit, 1.5) * ph * 0.53 + rim * 2.4) + amb * 0.8, uFloor * (0.6 + 0.5 * fr) * (0.8 + 0.3 * fold));
    c = mix(c, 1.0 - 0.3 * exp(-(c - 0.7) / 0.3), step(0.7, c)); // the brightest parts keep their shape
    c = mix(c, uAmbT * (0.55 + 0.35 * fr) + key * (0.12 + 0.2 * fr), 0.7 * (1.0 - smoothstep(150.0, 900.0, td))); // inside it: an even grey
    return mix(c, uFog, smoothstep(uHaze.x, uHaze.y, td));
  }
  void main(){
    vec2 q = vUv * 2.0 - 1.0; vec3 v = uF + q.x * uR + q.y * uU; float len = length(v); vec3 rd = v / len;
    float t0 = 0.0, t1 = FAR; oCol = vec4(0.0); oDep = vec4(1.0);
    if (abs(rd.y) > 1e-5) { float a = (uSlab.x - uCamY) / rd.y, b = (uSlab.y - uCamY) / rd.y; t0 = max(0.0, min(a, b)); t1 = min(FAR, max(a, b)); } else if (uCamY < uSlab.x || uCamY > uSlab.y) return;
    float te = t1; if (uFront > 0.5 && texture(tFrC, vUv).a > 0.98) { vec2 z = texture(tFrD, vUv).rg; t1 = min(t1, (exp2((z.r + z.g / 255.0) / uLogF) - 1.0) * len + 600.0); }
    if (t0 >= t1) return; float tv = t1 < te ? 0.0 : t1 - t0;
    float t = max(t0, uDN.x + uDN.y > 0.0 ? 0.0 : uNear) + 20.0, // nothing stands nearer than uNear
      tr = 1.0, first = 0.0, Ti = 1.0, td = 0.0, tw = 0.0, cr = 0.0, x, tp = t, dp = -1.0; vec2 m, mm = vec2(0.0); vec3 sum = vec3(0.0); int seg = 0; bool back = false;
    for (int i = 0; i < 90; i++) {
      bool end = t >= t1 || i == 89; float px = t * uPix, d = end ? 1.0 : cloud(rd.xz * t, uCamY + rd.y * t, t, true, x, m);
      if (d < 0.0) {
        float thin = step(gDen, 0.9), den = mix(1.0, gDen * max(abs(rd.y), 0.025), thin); // a veil is as see-through at a slant as from straight above, or it would close the view of the runway on the approach
        if (!back && dp > 0.0 && t - tp > 1.5 * max(20.0, px)) { for (int r = 0; r < 5; r++) { float g = 0.5 * (tp + t); if (cloud(rd.xz * g, uCamY + rd.y * g, g, true, x, m) < 0.0) t = g; else tp = g; } back = true; continue; } // the step went too far in: back to the surface, or the uneven steps show as dots
        float k0 = ${CB.extinction.toFixed(3)} * den * clamp(-d / 170.0, 0.02, 1.0) * exp(-max(0.1 - m.y, 0.0) * T / 42.0) * smoothstep(60.0, 450.0, t);
        float ds = mix(clamp(0.3 / max(k0, 1e-5), max(40.0, px * 0.6), max(40.0, t * 0.03)), 40.0 / max(abs(rd.y), 0.08), thin), ab = Ti * (1.0 - exp(-k0 * ds)); // long steps where it is thin, or a slanting ray never gets through the haze under the ceiling. // Beer-Lambert; thin round the camera
        td += ab * t; cr += ab * x; mm += ab * m; tw += ab; Ti -= ab; dp = -1.0; back = false; t += ds;
        if (Ti > 0.02) continue;
        Ti = 0.0; end = true;
      }
      if (tw > 0.01 && (d > 60.0 || end)) { // the end of a stretch of cloud: it gets its own light, or a thin rim before a far cloud is lit in the empty air between them
        float a = (1.0 - Ti) * (1.0 - smoothstep(0.75, 1.0, td / tw / FAR)); if (seg == 0 || tr > 0.9) first = td / tw;
        sum += tr * a * shade(rd, td / tw, Ti, cr / tw, mm / tw); tr *= 1.0 - a; seg++;
        if (seg > 2 || tr < 0.03) break;
        Ti = 1.0; td = tw = cr = 0.0; mm = vec2(0.0);
      }
      if (end) break;
      tp = t; dp = d; t += d > 9000.0 ? max(400.0, t * 0.015) : max(d * 0.75, max(35.0, t * mix(0.028, 0.06, smoothstep(0.25, 0.9, t / uHaze.y)))); // open sky: the cover map is smooth, 6 km a texel
    }
    if (uVeil.a > 0.0 && rd.y < 0.0 && tv > 0.0) { // it stands behind the cloud and in front of all ground, whose tops are lower than the slab's
      float a = uVeil.a * (1.0 - exp(-tv / 14000.0)) * (1.0 - smoothstep(0.7, 1.0, t0 / FAR)); if (tr > 0.97) first = t0; sum += tr * a * mix(uVeil.rgb, uFog, smoothstep(uHaze.x, uHaze.y, t0)); tr *= 1.0 - a;
    }
    float al = 1.0 - tr; if (al < 0.01) return;
    float z = clamp(log2(1.0 + max(first, 260.0) / len) * uLogF, 0.0, 1.0) * 255.0; // never nearer than 260 m: the aircraft stays in view inside cloud
    oCol = vec4(sqrt(clamp(sum / al, 0.0, 1.0)), al); oDep = vec4(floor(z) / 255.0, fract(z), 0.0, 1.0);
  }`;

export class CuFields {
  constructor(group, relief, stencil, lobes, regions) {
    this.relief = relief;
    this.regions = regions;
    this.lobes = lobes;
    this.seed = 1;
    this.key = null;
    this.any = false;
    this.cover = CU.cover.low;
    this.show = true;
    this._o = {};
    this.data = new Uint8Array(PN * PN * 4);
    this.map = new THREE.DataTexture(this.data, PN, PN);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.at = { x: 0, z: 0 };
    const v3 = () => ({ value: new THREE.Vector3() }),
      v2 = () => ({ value: new THREE.Vector2() }),
      col = () => ({ value: new THREE.Color() });
    this.u = {
      uF: v3(), uR: v3(), uU: v3(), tMap: { value: this.map }, tCu: { value: null }, tCuI: { value: null }, uCov: { value: 1 }, tLobe: { value: null }, uMO: v2(), uO1: v2(), uO2: v2(), uO3: v2(), uRow: { value: 0 }, uW: { value: new THREE.Vector2(Math.cos(WIND), Math.sin(WIND)) },
      tFrC: { value: null }, tFrD: { value: null }, uFront: { value: 0 }, uCamY: { value: 0 }, uPix: { value: 0 }, uLogF: { value: 1 }, uL: v3(), uFog: col(), uHaze: v2(), tNoise: { value: null }, uO4: v2(), uSun: col(), uMoon: col(), uAmbT: col(), uAmbB: col(), uSunE: { value: 0 }, uFloor: col(), uSlab: v2(), uHO: v2(), tHat: { value: null }, tBand: { value: null }, uBO: v2(), uDN: v3(), uVeil: { value: new THREE.Vector4() }, uNear: { value: 0 }
    };
    this.hat = new THREE.DataTexture(new Uint16Array(HN * HN * 4), HN, HN, THREE.RGBAFormat, THREE.HalfFloatType);
    this.hat.magFilter = this.hat.minFilter = THREE.LinearFilter;
    this.u.tHat.value = this.hat;
    this.hats = false;
    this.hatAt = { x: 0, z: 0, lo: 0, hi: 0 };
    this.band = new THREE.DataTexture(new Uint16Array(HN * HN * 4), HN, HN, THREE.RGBAFormat, THREE.HalfFloatType);
    this.band.magFilter = this.band.minFilter = THREE.LinearFilter;
    this.u.tBand.value = this.band;
    this.bands = false;
    this.bandAt = { x: 0, z: 0, lo: 0, hi: 0 };
    this.bandKey = null;
    this.job = null;
    this.dayK = 1;
    this.nightK = 0;
    const quad = new THREE.PlaneGeometry(2, 2);
    this.pass = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: this.u,
      vertexShader: VERT,
      fragmentShader: MARCH
    }));
    this.pass.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.pass);
    this.cam = new THREE.Camera();
    this.quad = new THREE.Mesh(quad, stencil(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, glslVersion: THREE.GLSL3, /* v1.21: blended, no stipple */ vertexShader: VERT, uniforms: { tCol: { value: null }, tDep: { value: null } },
      fragmentShader: `precision highp float; layout(location = 0) out highp vec4 pc_fragColor; in vec2 vUv; uniform sampler2D tCol; uniform sampler2D tDep;
        void main(){ vec4 c = texture(tCol, vUv); if (c.a < 0.03) discard; vec2 d = texture(tDep, vUv).rg; gl_FragDepth = d.r + d.g / 255.0;
          pc_fragColor = linearToOutputTexel(vec4(c.rgb * c.rgb, c.a)); }`,
    })));
    this.quad.frustumCulled = false;
    this.quad.renderOrder = 1;
    this.quad.visible = false;
    this.solid = solidQuad(this.quad, stencil);
    group.add(this.quad, this.solid);
    this.sz = new THREE.Vector2();
    this.v = new THREE.Vector3();
  }
  reset(seed = this.seed) {
    this.seed = seed;
    this.key = null;
    this.near = 0;
    this.any = false;
    this.bandKey = null;
    this.job = null;
    this.bands = false;
  }
  // cover and kind at a place with its gaps, as they are now
  sample(x, z, out = this._o) {
    this.field(x, z, out);
    if (out.w > 0) {
      const v = openAt(x, z) - cutFor(this.cover) + 0.03 * out.ns, gap = smoothstep(0, 0.14, v);
      out.mid = smoothstep(0, 0.3, v); // as in CU_SHAPE
      out.w *= gap;
      out.ns *= gap;
    }
    return out;
  }
  // the same without the gaps; none over ground above 300-450 m
  field(x, z, out = this._o) {
    cuAt(x, z, this.seed, out);
    const reg = this.regions.at(x, z);
    out.w *= reg;
    out.ns *= reg;
    if (out.w > 0) {
      // the mean of 15 km, so it thins out toward the hills too
      const i = Math.floor(x / 3000), j = Math.floor(z / 3000), R = this.relief;
      let h = R.node(i, j);
      if (h > 450) h = 1e3;
      else {
        h *= 2;
        for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) h += R.node(i + a, j + b);
        h /= 6;
      }
      out.w *= 1 - smoothstep(130, 450, h);
    }
    return out;
  }
  place(cp) {
    const C = CU.cover;
    this.cover = C.low + (C.high - C.low) * smoothstep(C.from, C.to, cp.y);
    this.u.uCov.value = cutFor(this.cover);
    const ci = Math.floor(cp.x / PC / 2) * 2, cj = Math.floor(cp.z / PC / 2) * 2, key = ci + ',' + cj;
    if (key === this.key) return;
    this.key = key;
    this.any = false;
    let near = 1e9; // m, how far the nearest cloud is
    const D = this.data, h = PN / 2;
    for (let j = 0; j < PN; j++)
      for (let i = 0; i < PN; i++) {
        const s = this.field((ci + i - h + 0.5) * PC, (cj + j - h + 0.5) * PC), k = (j * PN + i) * 4;
        D[k] = 255 * s.w;
        D[k + 1] = 255 * s.rad;
        D[k + 2] = 255 * s.tow;
        D[k + 3] = 255 * s.ns;
        if (s.w > 0.02) near = Math.min(near, Math.hypot(i - h + 0.5, j - h + 0.5) * PC);
      }
    this.near = Math.max(0, near - PC * 4.5); // the camera moves up to two cells before the map is made again
    this.any = near < CU.reach;
    this.at.x = ci * PC;
    this.at.z = cj * PC;
    this.map.needsUpdate = true;
  }
  // the hats round the camera (3 km cell ix0, iz0) into their map
  placeHats(ix0, iz0) {
    const D = this.hat.image.data,
      h = HN / 2,
      half = THREE.DataUtils.toHalfFloat,
      R = this.relief,
      A = this.hatAt;
    this.hats = false;
    A.lo = 1e5;
    A.hi = 0;
    for (let j = 0; j < HN; j++)
      for (let i = 0; i < HN; i++) {
        const a = ix0 * 2 + i - h, b = iz0 * 2 + j - h, q = R.hat(a, b), k = (j * HN + i) * 4;
        let y = q.base, th = q.th;
        if (q.w) {
          this.hats = true;
          A.lo = Math.min(A.lo, y);
          A.hi = Math.max(A.hi, y + th * 1.2);
        }
        else {
          let c = 0;
          y = th = 0;
          for (let v = -1; v <= 1; v++)
            for (let u = -1; u <= 1; u++) {
              const o = R.hat(a + u, b + v);
              if (o.w) {
                y += o.base;
                th += o.th;
                c++;
              }
            }
          if (c) {
            y /= c;
            th /= c;
          }
        } // the rim stays level
        D[k] = half(q.w);
        D[k + 1] = half(y / 1000);
        D[k + 2] = half(th / 1000);
        D[k + 3] = half(1);
      }
    A.x = ix0 * 2 * HC;
    A.z = iz0 * 2 * HC;
    this.hat.needsUpdate = true;
  }
  // the same for the night, a few rows a frame (BAND_MS) into a copy, or all at once (now)
  placeBand(ix0, iz0, now) {
    const key = ix0 + ',' + iz0, half = THREE.DataUtils.toHalfFloat, R = this.relief;
    if (key !== this.bandKey && !this.job)
      this.job = {
        key,
        a0: ix0 * 2 - HN / 2,
        b0: iz0 * 2 - HN / 2,
        j: 0,
        D: new Uint16Array(HN * HN * 4),
        lo: 1e5,
        hi: 0
      };
    const J = this.job, t = performance.now();
    if (!J) return;
    for (; J.j < HN && (now || performance.now() - t < BAND_MS); J.j++)
      for (let i = 0; i < HN; i++) {
        const a = J.a0 + i, b = J.b0 + J.j, q = R.band(a, b), k = (J.j * HN + i) * 4;
        let y = q.base, th = q.th, den = q.den;
        if (q.w) {
          J.lo = Math.min(J.lo, y);
          J.hi = Math.max(J.hi, y + th * 1.2);
        }
        else {
          let c = 0;
          y = th = den = 0;
          for (let v = -1; v <= 1; v++)
            for (let u = -1; u <= 1; u++) {
              const o = R.band(a + u, b + v);
              if (o.w) {
                y += o.base;
                th += o.th;
                den += o.den;
                c++;
              }
            }
          if (c) {
            y /= c;
            th /= c;
            den /= c;
          }
        } // the rim stays level
        J.D[k] = half(q.w);
        J.D[k + 1] = half(y / 1000);
        J.D[k + 2] = half(th / 1000);
        J.D[k + 3] = half(den);
      }
    if (J.j < HN) return;
    this.band.image.data.set(J.D);
    this.band.needsUpdate = true;
    this.bands = J.hi > 0;
    this.bandKey = J.key;
    this.job = null;
    Object.assign(this.bandAt, { x: (J.a0 + HN / 2) * HC, z: (J.b0 + HN / 2) * HC, lo: J.lo, hi: J.hi });
  }
  // 0 ... 1: how much of the sky over p these fields close, at its height
  gloom(p) {
    if (!this.any || !this.show) return 0;
    const o = this.sample(p.x, p.z);
    return smoothstep(0.3, 0.8, o.w) * (1 - 0.12 * o.rad) * (1 - smoothstep(CU.base + 100, CU.top - 150, p.y));
  }
  bake() {
    const u = this.u;
    if (!u.tCu.value) {
      const t = performance.now();
      const { tiles, index } = cuTextures();
      u.tCu.value = tiles;
      u.tCuI.value = index;
      u.tLobe.value = this.lobes();
      this.bakeMs = performance.now() - t;
    }
  }
  // where the textures lie for a shader whose origin is at x, z
  origin(u, x, z) {
    const md = (v, m) => ((v % m) + m) % m;
    u.uMO.value.set((x - this.at.x) / PM + 0.5, (z - this.at.z) / PM + 0.5);
    u.uO1.value.set(md(x, TILE * 32), md(z, TILE * 32)); // where the arrangement of the tiles closes (cutiles.js)
    u.uO2.value.set(md(x, TILE2 * 32), md(z, TILE2 * 32));
    u.uO3.value.set(md(x, LOBE), md(z, LOBE));
    u.uRow.value = md((z * Math.cos(WIND) - x * Math.sin(WIND)) / CU.row, 1);
  }
  // a: { light (world.js cbLight), lit (their colour by night), fog (THREE.Fog) }
  render(r, cam, k, a, front = null) {
    this.quad.visible = this.solid.visible = false;
    const hats = this.hats && this.dayK > 0.01, bands = this.bands && this.nightK > 0.01;
    if (!(this.any || hats || bands || !this.warm) || !this.show)
      return; // warm: once while a flight loads, so nothing is baked or compiled at dusk
    this.warm = true;
    cam.updateMatrixWorld();
    const u = this.u,
      e = cam.matrixWorld.elements,
      cp = this.v.setFromMatrixPosition(cam.matrixWorld),
      th = Math.tan(cam.fov * DEG / 2);
    u.uF.value.set(-e[8], -e[9], -e[10]);
    u.uR.value.set(e[0], e[1], e[2]).multiplyScalar(th * cam.aspect);
    u.uU.value.set(e[4], e[5], e[6]).multiplyScalar(th);
    this.bake();
    r.getDrawingBufferSize(this.sz);
    const s = Math.min(k, CU.scale) * (cp.y < CU.base - 100 ? 0.75 : 1), // the ceiling from below is soft and fills the view
      w = Math.max(64, Math.floor(this.sz.x * s)),
      h = Math.max(64, Math.floor(this.sz.y * s));
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: false,
        count: 2
      });
      const c = this.quad.material.uniforms;
      c.tCol.value = this.rt.textures[0];
      c.tDep.value = this.rt.textures[1];
    }
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.origin(u, cp.x, cp.z);
    u.uFront.value = front ? 1 : 0;
    u.tFrC.value = front ? front.textures[0] : null;
    u.tFrD.value = front ? front.textures[1] : null;
    u.uCamY.value = cp.y;
    u.uPix.value = 2 * th / h;
    u.uLogF.value = 1 / Math.log2(cam.far + 1);
    const L = a.light;
    u.uL.value.copy(L.dir);
    u.uSun.value.copy(L.sun);
    u.uMoon.value.copy(L.moon);
    u.uAmbT.value.copy(L.ambTop);
    u.uAmbB.value.copy(L.ambBase);
    u.uSunE.value = L.elev * DEG;
    const A = this.hatAt,
      B = this.bandAt,
      lo = Math.min(this.any ? CU.base : 1e5, hats ? A.lo : 1e5, bands ? B.lo : 1e5),
      hi = Math.max(this.any ? CU.tower : 0, hats ? A.hi : 0, bands ? B.hi : 0);
    u.uSlab.value.set(lo - FADE, hi + 250);
    u.uDN.value.set(hats ? this.dayK : 0, bands ? this.nightK : 0, this.any ? 1 : 0);
    u.uBO.value.set((cp.x - B.x) / HM + 0.5, (cp.z - B.z) / HM + 0.5);
    u.uHO.value.set((cp.x - A.x) / HM + 0.5, (cp.z - A.z) / HM + 0.5);
    u.uFloor.value.copy(a.lit).multiplyScalar(0.8 * (1 - smoothstep(-9, -3, L.elev)));
    if (!u.tNoise.value) u.tNoise.value = noiseTexture();
    u.uO4.value.set(((cp.x % NT) + NT) % NT, ((cp.z % NT) + NT) % NT);
    u.uFog.value.copy(a.fog.color);
    const up = smoothstep(CU.base, CU.top + 1500, cp.y);
    u.uHaze.value.set(a.fog.near * (1 + 0.6 * up), a.fog.far * (1.15 + 0.35 * up));
    const g = L.ambTop.r * 0.3 + L.ambTop.g * 0.59 + L.ambTop.b * 0.11;
    u.uVeil.value.set(0.22 * g, 0.42 * g, 0.72 * g, this.any ? 0.5 * smoothstep(CU.tower + 300, CU.tower + 2600, cp.y) * this.regions.at(cp.x, cp.z, 0.12) : 0);
    u.uNear.value = this.near;
    const old = r.getRenderTarget();
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.setRenderTarget(old);
    this.quad.visible = this.solid.visible = true;
    this.quad.renderOrder = cp.y > CU.top ? 0.9 : 1.68;
    this.solid.renderOrder = this.quad.renderOrder + 0.01; // the towers (1): behind this layer seen from below, over it from above
  }
}
