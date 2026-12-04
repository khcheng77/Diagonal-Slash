import * as THREE from 'three';
import { config } from '../config.js';

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();

/**
 * 滿天七彩煙火（王國之心任務完成時）：duration 秒內，每秒 perSecond 發在鏡頭前方的天空炸開，
 * 顏色依序輪流七種。火花畫在 ShotEffects（加法混色、共用 geometry）。
 */
export class Fireworks {
  constructor(game) {
    this.game = game;
    this.time = 0;
    this._acc = 0;
    this._color = 0;
  }

  start() {
    this.time = config.quests.royal.fireworks.duration;
  }

  get active() {
    return this.time > 0;
  }

  render(frameDt) {
    if (this.time <= 0) return;
    const f = config.quests.royal.fireworks;
    const g = this.game;
    this.time -= frameDt;
    this._acc += frameDt * f.perSecond;
    g.camera.matrixWorld.extractBasis(_right, _up, _fwd);
    // 鏡頭往前看的水平方向（-z 軸是視線）
    const fx = -_fwd.x;
    const fz = -_fwd.z;
    const len = Math.hypot(fx, fz) || 1;
    const p = g.player.position;
    while (this._acc >= 1) {
      this._acc -= 1;
      const d = f.distance[0] + Math.random() * (f.distance[1] - f.distance[0]);
      const side = (Math.random() * 2 - 1) * f.width;
      const h = f.height[0] + Math.random() * (f.height[1] - f.height[0]);
      const pos = new THREE.Vector3(p.x + (fx / len) * d + _right.x * side, p.y + h, p.z + (fz / len) * d + _right.z * side);
      g.vfx.firework(pos, f.colors[this._color++ % f.colors.length]);
      g.sfx.play('blast');
    }
  }
}
