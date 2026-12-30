import { DEG, FT, KT, NM, FPM, clamp, angDiffDeg, wrap360 } from './util.js';
import { flapVfe } from './flight.js';
import { K } from './keys.js';

// Predicts upcoming actions from distance / speed and returns:
//   now:  instruction that is due right now (or null)
//   next: the soonest upcoming action with its ETA in seconds (or null)
// Upcoming actions are announced ~60 s before they are due.
export function advise(m, ac, g) {
  const items = []; // {key, eta, text, now}
  const spec = ac.spec;
  const ias = ac.ias / KT;
  const gs = Math.max(1, ac.V * Math.cos(ac.gamma));
  const altFt = (ac.y - spec.cgHeight) / FT;
  const aglFt = ac.agl / FT;
  const vsFpm = ac.vs / FPM;
  const accel = g.trendIas || 0;
  const push = (key, eta, text, now) => items.push({ key, eta, text, now: now || text });
  const ph = m.phase;
  const turnWord = (d) => (d < 0 ? 'left' : 'right');
  const hdgStr = (h) => String(Math.round(wrap360(h))).padStart(3, '0') + '°';

  // ---------------- ground: taxi guidance ----------------
  const taxiActive = m.taxi
    && (ph === 'TAXI_OUT' || ph === 'TAXI_IN' || ph === 'PARKING' || ph === 'LANDING');
  if (ac.onGround && ph === 'TAXI_OUT' && ac.V < 0.5 && ac.throttle < 0.12) {
    push('roll', 0, '', 'Add thrust (↑) to about 20% to start rolling, then back to ~10% once moving');
  }
  if (taxiActive && ac.onGround) {
    const T = m.taxi, cps = T.cps;
    const v = Math.max(ac.V, 4);
    const cn = (T.corners || []).find((c) => c.cp >= T.idx);
    if (cn) {
      const dist = Math.hypot(cn.start.x - ac.x, cn.start.z - ac.z);
      // once past the start of the bend, keep the "steer now" prompt until the arc middle
      const L = T.line || [], p0 = L[Math.max(0, cn.lineStart - 1)], p1 = L[cn.lineStart];
      let past = false;
      if (p0 && p1) {
        const dx = p1.x - p0.x, dz = p1.z - p0.z, n = Math.hypot(dx, dz);
        if (n > 0.5) past = ((cn.start.x - ac.x) * dx + (cn.start.z - ac.z) * dz) / n <= 0;
      }
      const eta = past ? 0 : dist / v - 1;
      push(
        'turn' + cn.cp + T.kind,
        eta,
        `Curve ${cn.dir} ${cn.turnDeg}° onto heading ${hdgStr(cn.outHdg)} — under 15 kt, start steering at the bend`,
        `Curve ${cn.dir} now (${cn.dir === 'left' ? 'A' : 'D'}) — follow the taxi signs`
      );
      if (ias > 17 && eta < 15)
        push('slow' + cn.cp, 0, '', 'Slow down for the bend: thrust idle (↓), tap brakes (C)');
    }
    const total = (() => {
      let s = T.idx < cps.length ? Math.hypot(cps[T.idx].x - ac.x, cps[T.idx].z - ac.z) : 0;
      for (let k = T.idx + 1; k < cps.length; k++)
        s += Math.hypot(cps[k].x - cps[k - 1].x, cps[k].z - cps[k - 1].z);
      return s;
    })();
    if (T.kind === 'out') {
      const eta = total / Math.max(ac.V, 7);
      if (ac.flapSel !== 1)
        push(
          'flapsTO',
          eta - 10,
          'Set flaps 1 for take-off (G down, T up) before you reach the runway',
          ac.flapSel ? `Flaps ${ac.flapSel} — take-off is flaps 1 (T)` : 'Set flaps 1 (G) for take-off'
        );
      push('lineup', eta, `Line up on runway ${m.dep.ident(m.depDir)}, then thrust 100% (↑) for takeoff`);
    } else {
      const eta = total / Math.max(ac.V, 5);
      push(
        'gate',
        eta,
        `Gate ${m.arr.standName(m.stage.arrGate)}: slow to 5 kt, stop on the stop bar, then Space to park`
      );
    }
    if (ias > 30 && ph !== 'LANDING')
      push('taxispd', 0, '', 'Too fast for taxi — thrust idle (↓) and brake (C)');
  }
  if (ph === 'PARKING' && m.docking) {
    const d = m.docking;
    if (ac.V < 2 && d.inArea && Math.abs(d.remain) < 6)
      push('park', 0, '', 'At the stop bar — press Space to park and finish');
    else if (d.remain < 12 && d.remain > -3)
      push('stop', 0, '', 'Stop now: thrust idle (X), brakes (C), then Space to park');
    else
      push(
        'dock',
        0,
        '',
        'Creep in under 5 kt · stop with the nose on the stop bar (brakes C) · Space to park'
      );
  }
  if (ph === 'LINEUP') {
    push(
      'lu',
      0,
      '',
      `Line up on the runway ${m.dep.ident(m.depDir)} centreline facing ${hdgStr(m.dep.runwayHeading(m.depDir))} (steer A/D)`
    );
    push('tonext', 15, `Takeoff: thrust 100% (↑ or 0), rotate at ${spec.vr} kt by holding ${K.up}`);
  }

  // ---------------- takeoff roll ----------------
  if (ph === 'TAKEOFF' && ac.onGround) {
    if (!ac.flapsDown) push('toflaps', 0, '', 'Flaps are UP — set flaps 1 (G) before take-off!');
    if (ac.throttle < 0.95) push('tothr', 0, '', 'Thrust 100% — hold ↑ (or press 0)');
    const etaR = Math.max(0, spec.vr - ias) / Math.max(accel, 1.8);
    if (ias >= spec.vr - 3)
      push('rotate', 0, '', `ROTATE — hold ${K.up} to raise the nose to about 12°`);
    else
      push('rotate', etaR, `Rotate at ${spec.vr} kt — hold ${K.up} to raise the nose to about 12°`);
    push(
      'gearplan',
      etaR + 6,
      `After liftoff: ${spec.fixedGear ? '' : 'gear UP (H), then '}flaps UP (T) passing ${spec.flapsUpSpeed} kt`
    );
    push('cl', 0, '', `Keep the centreline with A/D (${K.yawL}/${K.yawR} rudder)`);
  }

  // ---------------- airborne ----------------
  if (!ac.onGround && (ph === 'TAKEOFF' || ph === 'ENROUTE' || ph === 'APPROACH' || ph === 'LANDING')) {
    // LANDING = past the PAPI below 100 ft, or a bounce
    const departing = m.flags.liftoff && ph !== 'APPROACH' && ph !== 'LANDING';
    if (departing && ac.gearDown && aglFt > 40 && !spec.fixedGear)
      push('gearup', 0, '', 'Positive climb — gear UP (H)');
    if (departing && ac.flapsDown) {
      const tgt = spec.flapsUpSpeed;
      if (ias >= tgt - 3)
        push('flapsup', 0, '', `Flaps UP (T) now — limit ${Math.round(ac.flapLimit())} kt`);
      else push('flapsup', (tgt - ias) / Math.max(accel, 0.6), `Flaps UP (T) passing ${tgt} kt`);
    }
    const b = m.boxes[m.boxIdx];
    if (b) {
      const along = -((ac.x - b.x) * b.nx + (ac.z - b.z) * b.nz);
      const etaBox = Math.max(0, along) / gs;
      // altitude planning
      const dh = b.altFt - altFt;
      const climbing = dh > 0;
      // descents plan at the route's own rate into this box (routes.js planDescent, ≤ 2,000 fpm), so the cue
      // comes early enough that the box never needs more than about 2,500 fpm
      const rate = climbing ? 1500 : Math.max(1200, Math.min(2000, -(b.vs || 0)));
      const tNeed = (Math.abs(dh) / rate) * 60;
      const tStart = etaBox - tNeed - 15;
      const req = Math.round(Math.abs(dh) / Math.max(etaBox / 60, 0.2) / 100) * 100;
      const doingIt = climbing ? vsFpm > 0.7 * Math.min(req, 2500) : vsFpm < -0.7 * Math.min(req, 2500);
      if (Math.abs(dh) > 250 && b.kind === 'enroute') {
        if (tStart > 0)
          push(
            'alt' + b.name,
            tStart,
            `${climbing ? 'Climb' : 'Descend'} to ${b.altFt.toLocaleString()} ft for ${b.name} — ${climbing ? K.up + ' nose up' : K.down + ' nose down'}, about ${rate} fpm`
          );
        else if (!doingIt)
          push(
            'alt' + b.name,
            0,
            '',
            `${climbing ? 'Climb' : 'Descend'} now to ${b.altFt.toLocaleString()} ft — about ${Math.min(req, climbing ? 3000 : 2500)} fpm (${climbing ? K.up : K.down})`
          );
      } else if (Math.abs(dh) < 300 && Math.abs(vsFpm) > 600 && b.kind === 'enroute') {
        push(
          'lvl' + b.name,
          0,
          '',
          `Level off at ${b.altFt.toLocaleString()} ft (${vsFpm > 0 ? K.down : K.up})`
        );
      }
      // speed planning
      const [lo, hi] = b.spd;
      if (ias > hi + 3) {
        const t = etaBox - (ias - hi) / 1.0 - 10;
        if (t > 0)
          push('spd' + b.name, t, `Slow to ${hi} kt or less for ${b.name}: thrust back (↓), airbrake (R)`);
        else
          push('spd' + b.name, 0, '', `Too fast for ${b.name} (max ${hi} kt): thrust back (↓), airbrake (R)`);
      } else if (ias < lo - 3) {
        const t = etaBox - (lo - ias) / 1.2 - 10;
        if (t > 0)
          push('spd' + b.name, t, `Speed up to ${lo} kt or more for ${b.name}: thrust (↑), airbrake in (F)`);
        else
          push('spd' + b.name, 0, '', `Too slow for ${b.name} (min ${lo} kt): thrust (↑), airbrake in (F)`);
      }
      // the box itself and the turn after it
      push('box' + b.name, etaBox, `${b.name} box: ${b.altFt.toLocaleString()} ft, ${lo}–${hi} kt`);
      const nb = m.boxes[m.boxIdx + 1];
      let hNext = null;
      if (nb) hNext = Math.atan2(nb.x - b.x, -(nb.z - b.z)) / DEG;
      else if (m.stage.approach) hNext = m.arr.runwayHeading(m.arrDir);
      const arc = m.arcs && m.arcs.nextTurn(ac);
      if (arc)
        push('turn' + b.name, arc.eta, `After ${b.name}: turn ${turnWord(arc.turn)} to ${hdgStr(arc.course)}, along the curve (bank with ${arc.turn < 0 ? 'A' : 'D'})`);
      else if (hNext !== null && !m.arcs) {
        const d = angDiffDeg(hNext, ac.psi / DEG);
        if (Math.abs(d) > 12)
          push(
            'turn' + b.name,
            etaBox,
            `After ${b.name}: turn ${turnWord(d)} to ${hdgStr(hNext)} (bank with ${d < 0 ? 'A' : 'D'})`
          );
      }
    }
    // approach configuration & glide path
    if (m.stage.approach) {
      const idx = (nm) => m.boxes.findIndex((q) => q.kind === 'approach' && q.name === `${nm} NM`);
      // time to reach box i flying the remaining route (not straight-line distance)
      const etaTo = (i) => {
        if (i < 0 || i < m.boxIdx) return -1;
        const bs = m.boxes;
        let d = Math.hypot(bs[m.boxIdx].x - ac.x, bs[m.boxIdx].z - ac.z);
        for (let k = m.boxIdx; k < i; k++) d += Math.hypot(bs[k + 1].x - bs[k].x, bs[k + 1].z - bs[k].z);
        return d / gs;
      };
      const bend = m.boxes.findIndex((q) => q.blue), i8 = bend >= 0 ? bend : idx(8), i6 = idx(6), i4 = idx(4);
      // flaps in three steps — 1 descending toward the approach (8 NM box), 2 before the 6 NM
      // box, 3 (full) on final before the 4 NM box
      const flapStep = (n, i, lead, where) => {
        if (ac.flapSel >= n || i < 0) return;
        const lim = Math.round(flapVfe(spec, n)), e = etaTo(i), t = e < 0 ? 0 : e - lead;
        if (t > 0) push('appflaps' + n, t, `Slow below ${lim} kt, then flaps ${n} (G) ${where}`);
        else if (ac.flapSel === n - 1)
          push(
            'appflaps' + n,
            0,
            '',
            ias < lim
              ? `Flaps ${n} (G)`
              : `Slow below ${lim} kt for flaps ${n}: thrust idle (↓), airbrake (R)`
          );
      };
      flapStep(1, i8, 60, bend >= 0 ? 'before the turn to final' : 'as you descend toward the 8 NM box');
      flapStep(2, i6, 30, 'before the 6 NM box');
      flapStep(3, i4, 15, 'with the gear before the 4 NM box');
      if (!ac.gearDown && i4 >= 0) {
        const e = etaTo(i4);
        const t = e < 0 ? 0 : e - 25;
        if (t > 0) push('appgear', t, 'Gear DOWN (H) before the 4 NM box');
        else push('appgear', 0, '', 'Gear DOWN (H)');
      }
      if (i8 >= 0 && m.boxIdx <= i8) {
        const e = etaTo(i8);
        push(
          'gp',
          e,
          `Glide path starts at the 8 NM box: descend about ${Math.round((gs / KT) * 5.3 / 50) * 50} fpm (3°) — PAPI 2 white / 2 red`
        );
      }
      if ((ph === 'APPROACH' || ph === 'LANDING') && m.ils) {
        if (ac.gearDown && ac.flapsDown && vsFpm < -100 && m.ils.dGS < 3 * NM) {
          const t = (aglFt - 30) / (-vsFpm / 60);
          if (aglFt <= 35)
            push('flare', 0, '', `FLARE — hold ${K.up} gently to raise the nose, thrust idle (X)`);
          else push('flare', t, `Flare at 30 ft: raise the nose gently (${K.up}), thrust idle (X)`);
        }
        if (m.ils.dGS < 4 * NM && ias > spec.vref + 25)
          push('fast', 0, '', `Too fast — target ${spec.vref + 5} kt: thrust back (↓), airbrake (R)`);
        if (m.ils.dGS < 6 * NM && aglFt > 300 && m.onIls()) {
          // from the first approach box
          if (m.ils.gsDots > 1)
            push('gshi', 0, '', `Above the glide path — nose down a little (${K.down})`);
          else if (m.ils.gsDots < -1)
            push('gslo', 0, '', `Below the glide path — nose up a little (${K.up}), add thrust (↑)`);
        }
      }
    }
  }

  // ---------------- landing rollout ----------------
  if (ph === 'LANDING' && ac.onGround) {
    if (ias > 35)
      push('roll', 0, '', 'Thrust idle (X) · airbrake full (R) · brakes (C) · keep the centreline (A/D)');
    if (m.taxi) {
      const c = m.taxi.cps[Math.min(m.taxi.idx, m.taxi.cps.length - 1)];
      const eta = Math.hypot(c.x - ac.x, c.z - ac.z) / Math.max(ac.V, 5);
      push('exit', eta, 'Exit the runway at the next taxiway — be below 30 kt');
    }
  }

  // choose
  let now = null, next = null;
  for (const it of items) if (it.eta <= 0 && it.now && !now) now = it;
  for (const it of items) if (it.eta > 0 && it.text && (!next || it.eta < next.eta)) next = it;
  return { now, next };
}
