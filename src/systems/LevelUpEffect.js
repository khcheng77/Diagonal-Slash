import * as THREE from 'three';
import { config } from '../config.js';

/**
 * 升級特效：腳下擴散的光環 + 往上淡出的光柱。
 * 只建立一次、平時隱藏；播放時 2 個 draw call。
 */
export class LevelUpEffect {
  constructor(scene) {
    const fx = config.levelUpFx;
    this.time = -1;

    const ringGeo = new THREE.RingGeometry(0.85, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: fx.ringColor,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );

    // 光柱：開口圓柱，貼圖由下往上漸淡
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 64, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 64);
    const beamGeo = new THREE.CylinderGeometry(fx.beamRadius, fx.beamRadius, fx.beamHeight, 24, 1, true);
    beamGeo.translate(0, fx.beamHeight / 2, 0);
    this.beam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        color: fx.beamColor,
        map: new THREE.CanvasTexture(c),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );

    for (const m of [this.ring, this.beam]) {
      m.visible = false;
      m.renderOrder = 2;
      m.frustumCulled = false;
      scene.add(m);
    }
  }

  play() {
    this.time = 0;
    this.ring.visible = this.beam.visible = true;
  }

  /** 每幀呼叫（視覺特效，用實際經過時間） */
  update(frameDt, position) {
    if (this.time < 0) return;
    const fx = config.levelUpFx;
    this.time += frameDt;
    const t = this.time / fx.duration;
    if (t >= 1) {
      this.time = -1;
      this.ring.visible = this.beam.visible = false;
      return;
    }
    const ease = 1 - Math.pow(1 - t, 3);
    this.ring.position.set(position.x, position.y + 0.05, position.z);
    this.ring.scale.setScalar(0.3 + ease * fx.ringMaxRadius);
    this.ring.material.opacity = 1 - t;

    this.beam.position.set(position.x, position.y, position.z);
    this.beam.scale.set(1 - t * 0.6, 0.4 + ease * 0.8, 1 - t * 0.6);
    this.beam.material.opacity = (1 - t) * 0.8;
  }
}
