import { Store } from './store.js';
import { parseYAML } from './yaml.js';
import { TIMES_OF_DAY, TOD, AIRPORTS } from './config.js';
import { zoneAt, zoneName } from './timezone.js';
import { scheduleFor } from './routes.js';

export const DAY_START = 4 * 60 + 30; // 04:30
export const TURNAROUND = 20; // minutes between arrival and next departure

// every clock is the local time of its place; fmtLocal adds the zone, zoneOf gives an airport's
export const fmtLocal = (min, zone) => `${fmtClock(min)} ${zoneName(zone)}`;
export const zoneOf = (id) => {
  const a = AIRPORTS.find((q) => q.id === id);
  return a ? zoneAt(a.lat, a.lon) : 7;
};
export const fmtClock = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function rankFor(miles) {
  if (miles < 300) return 'Cadet';
  if (miles < 1200) return 'Second Officer';
  if (miles < 3000) return 'First Officer';
  if (miles < 7000) return 'Captain';
  return 'Senior Captain';
}

// mileage multiplier: v1.14 (twenty-fourth round): 1.0 on every flight, weekday or weekend, whatever the score
// (was: 75% of max score = 100%, linear, capped at 120%; weekends up to 175%). A crash still earns no mileage.
export function mileageMultiplier(pct, weekend = false) {
  // eslint-disable-line no-unused-vars
  return 1;
}
// Career calendar: day 1 is the date the career was created; each rest moves to the next date.
export function careerDate(c) {
  const d = new Date(c && c.created ? c.created : Date.now());
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + (((c && c.day) || 1) - 1));
  return d;
}
export const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
export const fmtDate = (d) => d.toLocaleDateString('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short'
});
// Load factor for a flight (stable per flight and day): 70–100%, weekends 95–100%
export function loadFactor(seed, weekend) {
  let h = seed >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  const u = (h >>> 0) / 4294967296;
  return weekend ? 0.95 + 0.05 * u : 0.7 + 0.3 * u;
}

export class Records {
  constructor(routes) {
    this.routes = routes;
    this.career = Store.get('career', null);
    this.history = Store.get('history', []);
    this.validate();
  }

  // Careers from versions with the fictional airports are moved to Jakarta (CGK), keeping mileage and history.
  validate() {
    const c = this.career;
    if (!c) return;
    const known = (id) => this.routes.some((r) => r.from === id);
    if (!known(c.location)) {
      c.movedFrom = c.location;
      c.location = known(c.start) ? c.start : 'CGK';
    }
    if (!known(c.start)) c.start = c.location;
  }

  save() {
    Store.set('career', this.career);
    Store.set('history', this.history);
  }

  newCareer(airportId, name) {
    this.career = {
      name: name || 'Pilot',
      start: airportId,
      location: airportId,
      day: 1,
      minutes: DAY_START,
      miles: 0,
      flights: 0,
      created: new Date().toISOString()
    };
    this.save();
  }
  resetCareer() {
    this.career = null;
    this.save();
  }

  // departures still available today from the current airport
  board() {
    const c = this.career;
    if (!c) return [];
    return scheduleFor(this.routes, c.location, c.day, careerDate(c).getDay()).map((d) => {
      const t = TOD[d.slot];
      const dep = d.dep ?? t.clock;
      return {
        route: d.route,
        slot: d.slot,
        tod: t,
        dep,
        flightNo: d.flightNo,
        aircraft: d.aircraft,
        fixed: !!d.fixed,
        days: d.days || null,
        open: dep >= c.minutes,
        weekend: isWeekend(careerDate(c))
      };
    }).sort((a, b) => a.dep - b.dep);
  }
  restUntilTomorrow() {
    const c = this.career;
    c.day += 1;
    c.minutes = DAY_START;
    this.save();
  }

  // apply a finished pilot flight
  completeFlight(entry, res, crashed) {
    const c = this.career;
    const weekend = entry.weekend ?? isWeekend(careerDate(c));
    const mult = crashed ? 0 : mileageMultiplier(res.pct, weekend);
    const miles = crashed ? 0 : Math.round(entry.route.distNm * mult * 10) / 10;
    const blockMin = Math.round(res.time / 60);
    const shift = crashed ? 0 : (zoneOf(entry.route.to) - zoneOf(entry.route.from)) * 60; // the clock of the place one is at
    c.minutes = entry.dep + blockMin + TURNAROUND + shift;
    if (!crashed) c.location = entry.route.to;
    c.miles = Math.round((c.miles + miles) * 10) / 10;
    c.flights += crashed ? 0 : 1;
    if (c.minutes >= 24 * 60) {
      c.day += 1;
      c.minutes = DAY_START;
    }
    this.save();
    return { miles, mult, weekend, blockMin, arrival: entry.dep + blockMin + shift };
  }

  log(rec) {
    this.history.push(rec);
    if (this.history.length > 500) this.history.splice(0, this.history.length - 500);
    this.save();
  }

  snapshot(extra = {}) {
    return {
      app: 'JETLINE', format: 2,
      career: this.career,
      history: this.history,
      liveries: (Store.get('liveries', []) || []).map((l) => {
        const c = { ...l };
        delete c.logoImg;
        return c;
      }),
      settings: { sound: Store.get('sound', null), options: Store.get('options', null) },
      ...extra,
    };
  }
  toJSON() {
    return JSON.stringify({ ...this.snapshot(), exported: new Date().toISOString() }, null, 2) + '\n';
  }

  // JSON save (current format); older YAML backups are still accepted
  parse(text) {
    let d = null;
    try { d = JSON.parse(text); } catch (e) { d = parseYAML(text); }
    if (!d || d.app !== 'JETLINE') throw new Error('This is not a JETLINE save file');
    return d;
  }

  restore(text) { return this.restoreData(this.parse(text)); }

  restoreData(d) {
    this.career = d.career || null;
    this.history = Array.isArray(d.history) ? d.history : [];
    this.validate();
    if (Array.isArray(d.liveries)) Store.set('liveries', d.liveries);
    if (d.settings && d.settings.sound) Store.set('sound', d.settings.sound);
    if (d.settings && d.settings.options) Store.set('options', d.settings.options);
    this.save();
    return d;
  }
}

export { TIMES_OF_DAY };
