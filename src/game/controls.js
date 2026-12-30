// Keys and buttons in flight.
import { FT } from '../util.js';
import { $ } from './dom.js';

const HAND_BACK = 20; // seconds before the ILS final at which the autopilot lets go

export class Controls {
  constructor(game) {
    this.game = game;
  }

  // M: the next zoom; from the V/S CALC tab, back to the map
  mapKey() {
    const { game } = this;
    if (game.vsPanel.on) game.vsPanel.show(false); else game.minimap.cycle();
  }

  handleEvent(e) {
    const { game } = this;
    const playing = game.state === 'playing';
    if (game.state === 'replay' && e !== 'mute') {
      game.replay.event(e);
      return;
    }
    if (game.boardingActive
      && playing
      && !game.paused
      && e !== 'pause'
      && e !== 'help'
      && e !== 'mute'
      && e !== 'map'
      && e !== 'mapTab'
      && e !== 'speedCard')
      return; // controls wait until the doors close
    if (e === 'pause') {
      if (playing) this.togglePause();
      return;
    }
    if (e === 'help') {
      $('#help').classList.toggle('hidden');
      return;
    }
    if (e === 'mute') {
      game.audio.setMuted(!game.audio.muted);
      $('#opt-sound').checked = !game.audio.muted;
      game.toast(game.audio.muted ? 'Sound off' : 'Sound on');
      return;
    }
    if (e === 'map') {
      this.mapKey();
      return;
    }
    if (e === 'mapTab') {
      game.vsPanel.show(!game.vsPanel.on);
      return;
    }
    if (e === 'speedCard') {
      game.speeds.toggleSpeedCard();
      return;
    }
    if (e === 'camera') {
      game.cameraRig.cycleCamera();
      return;
    }
    if (!playing || game.paused) return;
    const ac = game.ac;
    if (e === 'gear') {
      ac.toggleGear();
      game.audio.tick();
    } // lever click; the gear itself is heard as it moves
    if (e === 'flapsUp') ac.flapsLess(); // T / G step the flap lever one notch
    if (e === 'flapsDown') ac.flapsMore();
    if (e === 'flapsToggle' || e === 'flaps') ac.toggleFlaps();
    if (e === 'speedBrake') this.speedBrakeKey();
    if (e === 'time') this.timeKey();
  }

  // the parking brake at the gate, else the speed brake
  speedBrakeKey() {
    const { game } = this;
    const ac = game.ac;
    const m = game.mission;
    if (m && m.phase === 'PARKING' && m.docking && m.docking.inArea) {
      const r = m.tryPark(ac);
      if (r.ok) {
        game.input.throttle = 0;
        game.input.airbrake = 1;
      } else if (r.why)
        game.toast(r.why, 'warn');
    } else {
      game.input.airbrake = game.input.airbrake > 0.5 ? 0 : 1;
      const out = game.input.airbrake > 0.5;
      if (out && ac.canReverse(game.input.throttle)) {
        game.input.throttle = 0; // so the engines stay at idle once the reversers have closed
        game.toast('Speed brake EXTENDED · reverse thrust');
      } else game.toast(out ? 'Speed brake EXTENDED' : 'Speed brake retracted');
    }
  }

  timeKey() {
    const { game } = this;
    const ok = game.canAccelerate();
    if (!ok) {
      game.toast('Time acceleration: only enroute above 2,000 ft AGL', 'warn');
      game.timeScale = 1;
    }
    else {
      game.timeScale = game.timeScale === 1 ? 2 : game.timeScale === 2 ? 4 : 1;
      game.toast(`Time ×${game.timeScale}`);
    }
  }

  canAccelerate() {
    const { game } = this;
    const m = game.mission;
    return m && m.phase === 'ENROUTE' && game.ac.agl > 2000 * FT && !game.ac.onGround;
  }

  checkTimeScale() {
    const { game } = this;
    if (game.timeScale > 1 && !game.canAccelerate()) {
      game.timeScale = 1;
      game.toast('Time ×1');
    }
  }

  // Where the autopilot may fly: from the first waypoint passed after take-off until HAND_BACK seconds before the first
  // point of the ILS final. Seconds left until then, or 0 where it may not. The Mac app's O key asks here too.
  autopilotLeft() {
    const { mission: m, ac } = this.game;
    if (!m || ac.onGround || m.handedBack || (m.phase !== 'ENROUTE' && m.phase !== 'APPROACH')) return 0;
    const { boxes, boxIdx } = m;
    if (boxIdx < 1 && m.stage.start.type !== 'air') return 0;
    const final = boxes.findIndex((b) => b.kind === 'approach'), end = final < 0 ? boxes.length - 1 : final;
    if (boxIdx > end) return 0;
    let way = Math.hypot(boxes[boxIdx].x - ac.x, boxes[boxIdx].z - ac.z);
    for (let i = boxIdx; i < end; i++) way += Math.hypot(boxes[i + 1].x - boxes[i].x, boxes[i + 1].z - boxes[i].z);
    return Math.max(0, way / Math.max(60, ac.V) - (final < 0 ? 0 : HAND_BACK));
  }

  // On the way in, each once a flight: normal time at the first STAR point; and where the autopilot must let go before
  // the ILS, its warble and normal time (no warble when the player has switched it off before: mission.offByHand). Not for
  // a flight the autopilot flies from gate to gate.
  checkArrival() {
    const { game } = this;
    const m = game.mission;
    if (!m || m.handedBack || (m.phase !== 'ENROUTE' && m.phase !== 'APPROACH')) return;
    const whole = game.autopilot && game.autopilot.wholeFlight;
    if (m.starIdx === undefined) m.starIdx = m.boxes.findIndex((b) => b.role === 'star');
    if (!m.starReached && m.starIdx > 0 && m.boxIdx > m.starIdx) {
      m.starReached = true;
      if (!whole && game.timeScale > 1) {
        game.timeScale = 1;
        game.toast('STAR reached: time ×1');
      }
    }
    const final = m.boxes.findIndex((b) => b.kind === 'approach');
    if (final < 0 || (m.boxIdx < 1 && m.stage.start.type !== 'air') || this.autopilotLeft() > 0) return;
    m.handedBack = true;
    if (whole || m.boxIdx > final) return; // already past it: a flight that starts on the final
    if (!m.offByHand) game.audio.autopilotOff(); // switched off by the player before: the sound was heard then
    const fast = game.timeScale > 1;
    game.timeScale = 1;
    game.toast(`ILS final in ${HAND_BACK} seconds: you have control${fast ? ' · time ×1' : ''}`, 'warn');
  }

  togglePause() {
    const { game } = this;
    game.paused = !game.paused;
    $('#pause').classList.toggle('hidden', !game.paused);
    $('#boarding').classList.toggle('paused-under', !!game.paused); // the boarding card must not cover the pause menu
    game.state = 'playing';
  }
}
