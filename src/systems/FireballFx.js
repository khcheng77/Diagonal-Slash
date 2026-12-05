import * as THREE from 'three';
import createFireball from '../vendor/fireball.js';
import { config } from '../config.js';

const _dir = new THREE.Vector3();

/**
 * 同伴巫師的火球外觀：00GameDevs Blazing Fireball（MIT，src/vendor/fireball.js，原封不動）。
 * 物件池 config.vfx.wizardFireball.poolSize：發射時取一個、每幀跟著火球的插值位置走，
 * 命中時 hit() 播放爆炸（弧光、火星、裂紋），finished 後回到池子。
 * 原模組的全畫面光暈後處理（fx.render）對手機太重，不使用；光暈改用 ShotEffects.glow。
 * 飛行約 2 個 draw call、爆炸約 7 個。
 */
export class FireballFx {
  constructor(scene) {
    const c = config.vfx.wizardFireball;
    this.slots = [];
    for (let i = 0; i < c.poolSize; i++) {
      const fx = createFireball({ size: c.size, speed: c.speed, detail: c.detail, density: c.density, color: c.color });
      fx.group.visible = false;
      fx.group.traverse((o) => (o.frustumCulled = false));
      scene.add(fx.group);
      this.slots.push({ fx, busy: false, age: 0 });
    }
  }

  /** 發射：回傳 slot（池子用完就搶最舊的） */
  launch(pos, vel) {
    let slot = this.slots.find((s) => !s.busy);
    if (!slot) slot = this.slots.reduce((a, b) => (b.age > a.age ? b : a));
    slot.busy = true;
    slot.age = 0;
    slot.fx.reset();
    slot.fx.group.position.copy(pos);
    slot.fx.setDirection(_dir.copy(vel), 0); // 只轉向；位置由遊戲邏輯決定
    return slot;
  }

  /** 飛行中：放到這一幀的插值位置 */
  follow(slot, pos) {
    if (slot.busy) slot.fx.group.position.copy(pos);
  }

  /** 命中：在 pos 爆開（之後自己收尾） */
  impact(slot, pos) {
    if (slot.busy) slot.fx.hit(pos);
  }

  /** 每幀推進；命中停頓時 dt = 0 */
  update(dt) {
    for (const s of this.slots) {
      if (!s.busy) continue;
      s.age += dt;
      s.fx.update(dt);
      if (s.fx.finished) {
        s.busy = false;
        s.fx.group.visible = false;
      }
    }
  }

  /** 預熱 shader（飛行與爆炸的所有材質） */
  prewarm(renderer, camera) {
    this.slots[0].fx.prewarm?.(renderer, camera);
  }
}
