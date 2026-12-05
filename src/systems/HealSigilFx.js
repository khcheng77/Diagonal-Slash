import createHealingField from '../vendor/healingField.js';
import { config } from '../config.js';

/**
 * 神官大量治療時，被治療者腳下的「療光法陣」（00GameDevs Healing Sigil，MIT，src/vendor/healingField.js）。
 * 物件池：啟動時建好 config.vfx.healSigil.poolSize 個，不用時隱藏；播放時跟著目標走，
 * holdTime 秒後 stop() 讓它自然收尾，finished 後回到池子。每個法陣 3 個 draw call。
 */
export class HealSigilFx {
  constructor(scene) {
    const c = config.vfx.healSigil;
    this.slots = [];
    for (let i = 0; i < c.poolSize; i++) {
      const fx = createHealingField({ size: c.size, color: c.color, density: c.density, speed: c.speed, detail: c.detail });
      fx.group.visible = false;
      scene.add(fx.group);
      this.slots.push({ fx, target: null, t: -1 });
    }
  }

  /** 在 target（有 position 的物件）腳下播放一次；池子用完就搶最舊的那個 */
  play(target) {
    let slot = this.slots.find((s) => s.target === target) ?? this.slots.find((s) => s.t < 0);
    if (!slot) slot = this.slots.reduce((a, b) => (b.t > a.t ? b : a));
    slot.fx.reset();
    slot.target = target;
    slot.t = 0;
    this._place(slot);
  }

  /** 每幀（render）推進；命中停頓時 dt = 0 */
  update(dt) {
    const hold = config.vfx.healSigil.holdTime;
    for (const s of this.slots) {
      if (s.t < 0) continue;
      const before = s.t;
      s.t += dt;
      if (before < hold && s.t >= hold) s.fx.stop();
      s.fx.update(dt);
      if (s.fx.finished) {
        s.t = -1;
        s.target = null;
        s.fx.group.visible = false;
        continue;
      }
      this._place(s);
    }
  }

  _place(s) {
    const p = s.target.position;
    s.fx.group.position.set(p.x, p.y + config.vfx.healSigil.lift, p.z);
  }

  /** 預熱 shader：讓第一個法陣暫時可見，renderer.compile 之後再呼叫 endWarmup() */
  beginWarmup(pos) {
    const fx = this.slots[0].fx;
    fx.update(1);
    fx.group.position.copy(pos);
    fx.group.visible = true;
    fx.group.traverse((o) => (o.frustumCulled = false));
  }

  endWarmup() {
    const fx = this.slots[0].fx;
    fx.reset();
    fx.group.visible = false;
  }
}
