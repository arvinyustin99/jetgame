// The aircraft types in Scenario Mode, with their data.
import { AIRCRAFT, seatCount, aircraftAllowed } from '../config.js';
import { $ } from './dom.js';

export class AircraftPicker {
  constructor(game) {
    this.game = game;
  }

  // the type a scenario flies: the picked one, or the 737-800 where the airport takes narrow-bodies only (the
  // pick is kept for the other airports)
  scenarioType(stage = this.game.stage) {
    const a = AIRCRAFT[this.game.scenarioAircraft] || AIRCRAFT.b738;
    return !stage || aircraftAllowed(a, stage.from, stage.to) ? a.id : 'b738';
  }

  // aircraft picker (Scenario Mode) with each type's data sheet
  renderAircraft() {
    const a = AIRCRAFT[this.scenarioType()],
      S = this.game.stage,
      fits = (t) => !S || aircraftAllowed(t, S.from, S.to);
    const limited = !Object.values(AIRCRAFT).every(fits);
    const seats = seatCount(a);
    const cab = a.cabin.map((c) => `${c.name} ${c.layout.split(' ').map((g) => g.length).join('-')}`).join(' · ');
    $('#aircraft').innerHTML = `<div class="acpick">${Object.values(AIRCRAFT).map((t) => `<button data-ac="${t.id}" class="${t.id === a.id ? 'sel' : ''}"${fits(t) ? '' : ` disabled style="opacity:.35;cursor:not-allowed" title="${S.from} takes narrow-body aircraft only"`}>${t.maker} ${t.name}</button>`).join('')}</div>${limited ? `<small class="credit">${S.from} takes narrow-body aircraft only.</small>` : ''}
      <div class="actype sel"><b>${a.maker} ${a.name}</b><small>${a.category} · ${a.operator} seat map</small>
      <table><tr><td>Length</td><td>${a.length} m</td><td>Span</td><td>${a.span} m</td></tr>
      <tr><td>Height</td><td>${a.height} m</td><td>Wing area</td><td>${a.wingArea} m²</td></tr>
      <tr><td>Weight</td><td>${(a.mass / 1000).toFixed(a.mass < 30000 ? 1 : 0)} t (MTOW ${(a.mtow / 1000).toFixed(a.mass < 30000 ? 1 : 0)} t)</td><td>Winglet</td><td>${a.wingletName}</td></tr>
      <tr><td>Engines</td><td>${a.engines}× ${a.engineName}</td><td>Maker</td><td>${a.engineMaker}</td></tr>
      <tr>${a.powerW ? `<td>Power</td><td>${Math.round(a.powerW / a.engines / 1000).toLocaleString('en-US')} kW${a.engines > 1 ? ' each' : ''}</td>` : `<td>Thrust</td><td>${(a.thrustMax / a.engines / 1000).toFixed(0)} kN each</td>`}<td>Min runway</td><td>${a.minRunway} m</td></tr>
      <tr><td>V<sub>1</sub> / V<sub>R</sub> / V<sub>2</sub></td><td>${a.v1} / ${a.vr} / ${a.v2} kt</td><td>V<sub>REF</sub></td><td>${a.vref} kt</td></tr>
      <tr><td>Flap limit</td><td>${a.vfeN ? a.vfeN.join(' / ') : a.vfe} kt</td><td>Gear limit</td><td>${a.fixedGear ? 'fixed' : `${a.vle} kt`}</td></tr>
      ${a.cruiseKt ? `<tr><td>Cruise</td><td>${a.cruiseKt} kt true</td><td>Ceiling</td><td>${a.ceiling.toLocaleString('en-US')} ft</td></tr>` : ''}
      ${a.cruise ? `<tr><td>Cruise</td><td>Mach ${a.cruise.toFixed(2)}</td><td>Ceiling</td><td>${a.ceiling.toLocaleString('en-US')} ft</td></tr>` : ''}
      <tr><td>Seats</td><td>${seats}</td><td>Cabin</td><td>${cab}</td></tr></table>${a.modelCredit ? `<small class="credit">3D model: ${a.modelCredit} — ${a.glbLivery ? 'painted in your livery' : 'own livery, the livery picker does not apply'}</small>` : ''}</div>`;
  }
}
