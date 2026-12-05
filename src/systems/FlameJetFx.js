import * as THREE from 'three';
import createFlameFlow from '../vendor/animeFlameFlow.js';
import { config } from '../config.js';

// 原模組的固定配置（區域座標，見 src/vendor/animeFlameFlow.js）：噴嘴在 (-3.6, 1.65, 0)，
// 預設瞄準的圓球中心在 (0.65, 1.65, 0)、半徑 1.2；沒打中東西時火焰最多前進 10 個單位後散開
const NOZZLE = new THREE.Vector3(-3.6, 1.65, 0);
const SPHERE_DIST = 4.25;
const MISS_LENGTH = 10;

const _v = new THREE.Vector3();
const _from = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 玩家火魔法的火焰：00GameDevs Anime Flame Flow（MIT，src/vendor/animeFlameFlow.js，原封不動）。
 * 物件池 config.fire.flow.poolSize（觸控 poolSizeTouch），每次施放取一個（用完就搶最舊的）。
 * - 打中敵人：把模組內建的（隱藏的）圓球對到那隻敵人身上，火焰撞上去沿著身體翻捲、整團包住（放大 hitScale 倍）
 * - 沒打中：往旁邊 missAngle 度瞄準避開圓球，再把整組轉回來，讓火柱往點的方向噴 range 公尺後散開
 * 噴 sustain 秒後 stop()，之後約 2 秒的餘焰與煙。
 * 原模組的全畫面光暈後處理（fx.render）對手機太重，不使用。
 */
export class FlameJetFx {
  constructor(scene) {
    const c = config.fire.flow;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.slots = [];
    for (let i = 0; i < (touch ? c.poolSizeTouch : c.poolSize); i++) {
      const fx = createFlameFlow({ color: c.color, speed: c.speed });
      // 藏起來的圖層：示範用的圓球與方塊、圓球上的受熱與焦痕、冷卻後包在圓球上的濃煙（看起來像一顆灰色石頭）
      for (const layer of c.hiddenLayers) fx.setLayerVisible(layer, false);
      fx.stop();
      fx.update(10); // 先收掉（finished），用到才 reset()
      fx.group.visible = false;
      scene.add(fx.group);
      this.slots.push({ fx, age: Infinity, stopped: true });
    }
  }

  /**
   * 施放一次
   * @param {THREE.Vector3} from 噴嘴（玩家手的位置）
   * @param {number} yaw 噴的方向（與 player.yaw 相同：0 = +z）
   * @param {number} range 射程（公尺）
   * @param {THREE.Vector3|null} target 打中的敵人身體中心（沒有就是沒打中）
   */
  cast(from, yaw, range, target = null) {
    const c = config.fire.flow;
    const slot = this.slots.find((s) => s.fx.finished) ?? this.slots.reduce((a, b) => (b.age > a.age ? b : a));
    const fx = slot.fx;
    const g = fx.group;
    let dx = Math.sin(yaw);
    let dz = Math.cos(yaw);
    let scale;
    let theta;
    if (target) {
      // 圓球中心＝敵人：縮放讓噴嘴到圓球的距離等於玩家到敵人的距離
      dx = target.x - from.x;
      dz = target.z - from.z;
      const d = Math.max(c.minHitDistance, Math.hypot(dx, dz));
      // 放大 hitScale 倍：圓球（敵人）不動，噴嘴往後退，火柱與包住敵人的火焰都跟著變大
      scale = (d * c.hitScale) / SPHERE_DIST;
      theta = Math.atan2(-dz, dx); // 區域 +x 轉到 (dx, dz)
      const back = d * (c.hitScale - 1);
      from = _from.set(from.x - (dx / d) * back, from.y, from.z - (dz / d) * back);
    } else {
      scale = range / MISS_LENGTH;
      theta = Math.atan2(-dz, dx) + THREE.MathUtils.degToRad(c.missAngle);
    }
    g.visible = true;
    g.scale.setScalar(scale);
    g.quaternion.copy(_q.setFromAxisAngle(UP, theta));
    // 噴嘴對到 from
    g.position.copy(from).sub(_v.copy(NOZZLE).multiplyScalar(scale).applyQuaternion(g.quaternion));
    g.updateMatrixWorld(true);
    fx.reset();
    if (target) {
      g.localToWorld(_v.set(SPHERE_DIST + NOZZLE.x, NOZZLE.y, 0));
    } else {
      const a = THREE.MathUtils.degToRad(c.missAngle);
      g.localToWorld(_v.set(NOZZLE.x + Math.cos(a) * MISS_LENGTH, NOZZLE.y, Math.sin(a) * MISS_LENGTH));
    }
    fx.setAim(_v);
    slot.age = 0;
    slot.stopped = false;
  }

  /** 每幀推進；命中停頓時 dt = 0 */
  update(dt) {
    const sustain = config.fire.flow.sustain;
    for (const s of this.slots) {
      if (!s.fx.group.visible) continue;
      s.age += dt;
      if (!s.stopped && s.age >= sustain) {
        s.fx.stop();
        s.stopped = true;
      }
      s.fx.update(dt);
      if (s.fx.finished) s.fx.group.visible = false;
    }
  }

  /** 預熱 shader：第一個暫時顯示在 pos，renderer.compile 之後呼叫 endWarmup() */
  beginWarmup(pos) {
    this.cast(pos, 0, 5, null);
    this.slots[0].fx.update(0.5);
  }

  endWarmup() {
    const s = this.slots[0];
    s.fx.stop();
    s.fx.update(10);
    s.fx.group.visible = false;
    s.stopped = true;
  }
}
