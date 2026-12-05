import * as THREE from 'three';
import createPlasmaBolt from '../vendor/plasmaBolt.js';
import { config } from '../config.js';
import { recolorShaders } from '../utils/recolorShaders.js';

const _dir = new THREE.Vector3();
const _n = new THREE.Vector3(0, 1, 0);

/**
 * 光箭落下的外觀：00GameDevs Plasma Dart（MIT，src/vendor/plasmaBolt.js，原封不動），
 * 顏色換成光箭的白金色：模組的 color 選項＋把每個 shader 的輸出依亮度換成金色色階（bolt.ramp，utils/recolorShaders.js）。
 * 物件池 poolSize（觸控 poolSizeTouch）：每支開始落下時取一個，setDirection(落下方向, 0) 只轉向，
 * 位置每幀跟著光箭的插值位置；落地 hit(地面點) 爆開後自己收尾。池子用完的那支照舊畫 ShotEffects 的光帶。
 */
export class LightBoltFx {
  constructor(scene) {
    const c = config.magic.lightRain.bolt;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.slots = [];
    for (let i = 0; i < (touch ? c.poolSizeTouch : c.poolSize); i++) {
      const fx = createPlasmaBolt({ size: c.size, speed: c.speed, detail: c.detail, density: c.density, color: c.color });
      recolorShaders(fx.group, c.ramp);
      fx.group.visible = false;
      fx.group.traverse((o) => (o.frustumCulled = false));
      scene.add(fx.group);
      this.slots.push({ fx, busy: false, flying: false });
    }
  }

  /** 開始落下：回傳 slot，池子用完回傳 null */
  launch(pos, dir) {
    const slot = this.slots.find((s) => !s.busy);
    if (!slot) return null;
    slot.busy = true;
    slot.flying = true;
    slot.fx.reset();
    slot.fx.group.visible = true;
    slot.fx.group.position.copy(pos);
    slot.fx.setDirection(_dir.copy(dir), 0); // 只轉向；位置由遊戲邏輯決定
    return slot;
  }

  /** 落下中：放到這一幀的插值位置 */
  follow(slot, pos) {
    if (slot.flying) slot.fx.group.position.copy(pos);
  }

  /** 落地：前端對到地面點爆開（之後自己收尾） */
  impact(slot, pos) {
    if (!slot.flying) return;
    slot.flying = false;
    slot.fx.hit(pos, _n);
  }

  /** 每幀推進；命中停頓時 dt = 0 */
  update(dt) {
    for (const s of this.slots) {
      if (!s.busy) continue;
      s.fx.update(dt);
      if (s.fx.finished) {
        s.busy = false;
        s.flying = false;
        s.fx.group.visible = false;
      }
    }
  }

  /** 遊戲重置：全部收起來 */
  clear() {
    for (const s of this.slots) {
      s.busy = false;
      s.flying = false;
      s.fx.reset();
      s.fx.group.visible = false;
    }
  }

  /** 預熱 shader：飛行與爆炸的所有材質 */
  prewarm(renderer, camera, scene, pos) {
    const s = this.slots[0];
    const fx = s.fx;
    if (fx.prewarm) {
      fx.prewarm(renderer, camera);
      return;
    }
    fx.reset();
    fx.group.position.copy(pos);
    fx.group.visible = true;
    fx.update(0.1);
    renderer.compile(scene, camera);
    fx.hit(pos, _n);
    fx.update(0.05);
    renderer.compile(scene, camera);
    fx.reset();
    fx.group.visible = false;
  }
}
