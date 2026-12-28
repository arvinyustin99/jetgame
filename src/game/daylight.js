// The game clock, day and night, and the weather.
import { TOD } from '../config.js';
import { zoneAtXZ } from '../timezone.js';
import { M_PER_DEG_LON } from '../geo.js';

export class Daylight {
  constructor(game) {
    this.game = game;
  }

  // Instant time of day (stage load). also starts the game clock — the departure time for Pilot Mode
  // flights, the preset's own clock for scenario stages.
  applyTimeOfDay(id, clockMin) {
    const { game } = this;
    const t = TOD[id] || TOD.morning;
    game.todId = t.id; // the departure preset (recorded with the flight)
    game.gameClock = clockMin ?? t.clock; // minutes after midnight at the place of departure, unwrapped (may pass 1440)
    game.clockRef = null; // the place this clock belongs to (localClock)
    game.world.setTimeOfDay(t.id, game.gameClock);
    this.applyNightFlags();
  }

  // the weather picked in the menu; a cumulonimbus is placed near each of the stage's airports
  applyWeather(stage) {
    const { game } = this;
    const anchors = [...new Set([stage.from, stage.to].filter(Boolean))].map((id) => game.airport(id))
      .filter(Boolean)
      .map((a) => ({ x: a.x, z: a.z, heading: a.heading }));
    stage.weather = game.weather;
    const ends = [stage.from, stage.to].map((id) => id && game.airport(id));
    game.world.cloudy.path = [ends[0], ...(stage.boxes || []), ends[1]].filter(Boolean); // the regions of massive cloud are laid along it
    game.world.setWeather(game.weather, anchors);
  }

  // gameClock keeps the time zone of the place the flight started. clock: the local time where the aircraft is now, an hour on or
  // back as it crosses a zone line; sun: the clock that drives the sun, which moves with the longitude (4 minutes a degree) and never jumps
  localClock() {
    const { game } = this;
    const ac = game.ac,
      r = game.clockRef || (game.clockRef = { x: ac.x, zone: zoneAtXZ(ac.x, ac.z) }),
      zone = zoneAtXZ(ac.x, ac.z);
    return {
      zone,
      clock: game.gameClock + (zone - r.zone) * 60,
      sun: game.gameClock + ((ac.x - r.x) / M_PER_DEG_LON) * 4
    };
  }

  // Per frame: the world moves the sun and the light with the game clock, every ten minutes of it. Discrete night
  // flags follow the world's night flag.
  tickTimeOfDay(dt) {
    const { game } = this;
    if (game.gameClock === undefined) return;
    game.world.tickTimeOfDay(this.localClock().sun, dt);
    if (game.world.night !== game.night) this.applyNightFlags();
  }

  applyNightFlags() {
    const { game } = this;
    game.night = game.world.night;
    const k = game.night ? 1 : 0;
    if (game.model) game.model.setNight(k);
    for (const t of game.parkedTpl || []) t.setNight(k * 0.6);
    if (game.taxiSigns) game.taxiSigns.setNight(k);
    document.body.classList.toggle('night', !!game.night);
  }
}
