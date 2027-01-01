import createAstralGate from '../vendor/astralGate.js';
import { config } from '../config.js';

/**
 * 傳送門的門框：00GameDevs Gate of Astral Tracery（星紋之門，MIT，src/vendor/astralGate.js）。
 * 物件池 config.portal.gate.poolSize：open() 取一個、每幀 face() 轉向鏡頭，close() 之後自己收尾再回到池子。
 * 每個 3 個 draw call、約 2000 個三角形。池子用完時 open() 回傳 null，PortalSystem 改畫原本的光環。
 */
export class PortalGateFx {
  constructor(scene) {
    const c = config.portal.gate;
    this.slots = [];
    if (!c.enabled) return;
    for (let i = 0; i < c.poolSize; i++) {
      const fx = createAstralGate({ size: c.size, color: c.color, detail: c.detail, density: c.density, speed: c.speed });
      fx.group.visible = false;
      fx.group.traverse((o) => (o.frustumCulled = false));
      scene.add(fx.group);
      this.slots.push({ fx, busy: false });
    }
  }

  open(x, y, z) {
    const slot = this.slots.find((s) => !s.busy);
    if (!slot) return null;
    slot.busy = true;
    slot.fx.reset();
    slot.fx.group.position.set(x, y + config.portal.gate.lift, z);
    slot.fx.group.visible = true;
    return slot;
  }

  close(slot) {
    slot.fx.stop();
  }

  /** 推進動畫；原模型的正面是 +x，轉到鏡頭那一側（offset＝鏡頭相對玩家的方向） */
  update(dt, offset) {
    const yaw = Math.atan2(-offset.z, offset.x);
    for (const s of this.slots) {
      if (!s.busy) continue;
      s.fx.group.rotation.y = yaw;
      s.fx.update(dt);
      if (s.fx.finished) {
        s.busy = false;
        s.fx.group.visible = false;
      }
    }
  }

  /** 預熱 shader：renderer.compile 前後各呼叫一次 */
  beginWarmup(pos) {
    const fx = this.slots[0]?.fx;
    if (!fx) return;
    fx.update(1);
    fx.group.position.copy(pos);
    fx.group.visible = true;
  }

  endWarmup() {
    const fx = this.slots[0]?.fx;
    if (!fx) return;
    fx.reset();
    fx.group.visible = false;
  }
}
