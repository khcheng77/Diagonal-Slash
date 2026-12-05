import * as THREE from 'three';
import createVerdant from '../vendor/verdantRestoration.js';
import { config } from '../config.js';

// 模組會在播放中新增物件，還沒用到的粒子位置是 NaN：不做視錐剔除，並給一個固定的包圍球
// （three.js 排序透明物件時會讀包圍球；自己算會因為 NaN 報錯）
const noCull = (o) => {
  o.frustumCulled = false;
  if (o.geometry && !o.geometry.boundingSphere) o.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
};

/**
 * 教堂回血中的人（玩家、同伴）身上的「森光治癒」：00GameDevs Verdant Restoration
 * （MIT，src/vendor/verdantRestoration.js，原封不動）。
 * 物件池：桌機 config.chapel.healFx.maxActive 個、觸控裝置 maxActiveTouch 個（每個約 14 個 draw call），
 * 玩家優先。正在被教堂回血就掛上並跟著走；滿血或離開範圍就 stop()（約 0.85 秒淡出）。
 * 原模組的全畫面光暈後處理（fx.render）對手機太重，不使用；每幀用 prepareRender(鏡頭) 讓面向鏡頭的部分轉向。
 */
export class ChapelHealFx {
  constructor(scene) {
    const c = config.chapel.healFx;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const n = touch ? c.maxActiveTouch : c.maxActive;
    this.slots = [];
    for (let i = 0; i < n; i++) {
      const fx = createVerdant({ size: c.size, speed: c.speed });
      fx.stop();
      fx.update(10); // 先收掉（finished），用到才 reset()
      fx.group.visible = false;
      fx.group.traverse(noCull);
      scene.add(fx.group);
      this.slots.push({ fx, target: null, fading: -1 });
    }
  }

  /**
   * 每幀：targets＝這一步正在被教堂回血的人（玩家在前面）
   * @param {{position: import('three').Vector3}[]} targets
   */
  render(frameDt, targets, camera) {
    // 不再回血的：開始淡出
    for (const s of this.slots) {
      if (s.target && !targets.includes(s.target)) {
        s.fx.stop();
        s.target = null;
        s.fading = 0;
      }
    }
    // 新開始回血的：找一個空的（已經淡出完的優先，其次正在淡出的）
    for (const t of targets) {
      if (this.slots.some((s) => s.target === t)) continue;
      const slot = this.slots.find((s) => !s.target && s.fx.finished) ?? this.slots.find((s) => !s.target);
      if (!slot) break;
      slot.target = t;
      slot.fx.group.visible = true;
      slot.fx.reset();
      slot.pos = t.position;
      slot.fading = -1;
    }
    const { lift, fadeTimeout } = config.chapel.healFx;
    // 模組的計時不檢查 dt：負數（恢復遊戲時的第一幀）或非數字會讓它卡住、永遠淡不完
    const dt = Number.isFinite(frameDt) && frameDt > 0 ? frameDt : 0;
    for (const s of this.slots) {
      if (!s.fx.group.visible) continue;
      // 保險：淡出開始後 fadeTimeout 秒還沒結束就直接收起來
      if (!s.target && s.fading >= 0) {
        s.fading += dt;
        if (s.fading > fadeTimeout) {
          s.fx.group.visible = false;
          continue;
        }
      }
      if (s.target) s.pos = s.target.position;
      s.fx.group.position.set(s.pos.x, s.pos.y + lift, s.pos.z);
      s.fx.prepareRender(camera);
      s.fx.update(dt);
      s.fx.group.traverse(noCull);
      if (!s.target && s.fx.finished) s.fx.group.visible = false;
    }
  }

  /** 預熱 shader：第一個暫時顯示在 pos，renderer.compile 之後呼叫 endWarmup() */
  beginWarmup(pos, camera) {
    const fx = this.slots[0].fx;
    fx.reset();
    fx.group.position.copy(pos);
    fx.group.visible = true;
    fx.prepareRender(camera);
    fx.update(1);
    fx.group.traverse(noCull);
  }

  endWarmup() {
    const fx = this.slots[0].fx;
    fx.stop();
    fx.update(10);
    fx.group.visible = false;
  }
}
