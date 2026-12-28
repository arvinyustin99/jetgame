// Fire and smoke after a crash.
import * as THREE from 'three';

export class CrashFire {
  constructor(game) {
    this.game = game;
  }

  spawnFire() {
    const { game } = this;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,240,180,1)');
    g.addColorStop(0.3, 'rgba(255,140,30,0.9)');
    g.addColorStop(0.7, 'rgba(120,40,10,0.5)');
    g.addColorStop(1, 'rgba(40,40,40,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const grp = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        opacity: 1
      }));
      s.userData = {
        v: new THREE.Vector3((Math.random() - 0.5) * 30, 8 + Math.random() * 25, (Math.random() - 0.5) * 30),
        life: 0,
        max: 2 + Math.random() * 3
      };
      grp.add(s);
    }
    grp.position.set(game.ac.x, game.ac.y - 1, game.ac.z);
    this.fire = grp;
    game.scene.add(grp);
  }

  clearFire() {
    if (!this.fire) return;
    this.game.scene.remove(this.fire);
    this.fire = null;
  }

  updateFire(dt) {
    if (!this.fire) return;
    for (const s of this.fire.children) {
      const u = s.userData;
      u.life += dt;
      const k = u.life / u.max;
      if (k >= 1) {
        u.life = 0;
        s.position.set(0, 0, 0);
      }
      s.position.addScaledVector(u.v, dt * (1 - k * 0.5));
      const sc = 10 + k * 50;
      s.scale.set(sc, sc, 1);
      s.material.opacity = 1 - k;
      s.material.color.setRGB(1 - k * 0.7, 1 - k * 0.8, 1 - k * 0.8);
    }
  }
}
