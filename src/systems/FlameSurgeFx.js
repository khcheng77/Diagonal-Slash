import * as THREE from 'three';
import createFlameSurge from '../vendor/flameSurge.js';
import { config } from '../config.js';

const _off = new THREE.Vector3();

/**
 * 玩家火魔法的火焰：00GameDevs Surging Flame Tide（MIT，src/vendor/flameSurge.js，原封不動）。
 * 一團往上翻捲的扇形火焰（burst，約 2～3 秒自己結束；size 2 時沿區域 x 展開約 4 公尺）。
 * - 施放時沿攻擊的扇形排好幾團（config.fire.surge.rows：每一排在射程 × fraction 的圓弧上、平均分成 count 段），
 *   每團轉成沿圓弧展開（區域 x＝切線方向）、依那一段的弧長縮放；越外排越晚出現（距離 ÷ flameSpeed，與傷害同步），
 *   整片火焰就是攻擊範圍的形狀
 * - 燒到敵人時在牠身上再冒一團小的（池子有空的才放，每次施放最多 maxHitSurges 團）
 * - 原模組約 3 秒才結束（burst，不能 stop）：施放後 life 秒一起收掉（最後 fadeTime 秒往下縮），與地上的扇形光同時消失
 * 物件池 poolSize（觸控 poolSizeTouch）；主火焰沒空位時搶最舊的。數值在 config.fire.surge。
 */
export class FlameSurgeFx {
  constructor(scene) {
    const c = config.fire.surge;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.slots = [];
    for (let i = 0; i < (touch ? c.poolSizeTouch : c.poolSize); i++) {
      const fx = createFlameSurge({ color: c.color, speed: c.speed, density: c.density, detail: c.detail, size: c.baseSize });
      fx.group.visible = false;
      fx.group.traverse((o) => (o.frustumCulled = false));
      scene.add(fx.group);
      this.slots.push({ fx, busy: false, age: 0 });
    }
    this._hitBudget = 0;
    this._sinceCast = 0;
    /** 排隊中的火焰（越外排越晚出現） */
    this._pending = [];
  }

  /**
   * 施放：沿攻擊扇形排好主火焰（越外排越晚出現）
   * @param {THREE.Vector3} origin 玩家位置（腳下）
   * @param {number} yaw 施放方向（0 = +z）
   * @param {number} range 射程（公尺）
   * @param {number} arcRad 扇形角度（弧度）
   * @param {(x: number, z: number) => number} groundAt 地面高度
   */
  cast(origin, yaw, range, arcRad, groundAt) {
    const c = config.fire.surge;
    const arc = Math.min(arcRad, Math.PI * 2);
    for (const row of c.rows) {
      const r = range * row.fraction;
      const seg = arc / row.count;
      const scale = THREE.MathUtils.clamp((r * seg * c.overlap) / c.spreadAtBase, c.minScale, c.maxScale);
      for (let i = 0; i < row.count; i++) {
        const a = yaw - arc / 2 + (i + 0.5) * seg;
        const x = origin.x + Math.sin(a) * r;
        const z = origin.z + Math.cos(a) * r;
        const delay = r / config.fire.flameSpeed;
        // 全部在施放後 life 秒一起收掉：越晚出現的那排，自己的壽命越短
        this._pending.push({ delay, x, y: groundAt(x, z), z, yaw: a, scale, life: Math.max(c.fadeTime, c.life - delay) });
      }
    }
    this._hitBudget = c.maxHitSurges;
    this._sinceCast = 0;
  }

  /** 燒到一隻敵人：在牠身上冒一團小火焰（池子有空的才放） */
  hit(pos, yaw, bodyScale = 1) {
    const c = config.fire.surge;
    if (this._hitBudget <= 0) return;
    const slot = this._take(false);
    if (!slot) return;
    this._hitBudget--;
    // 也在施放後 life 秒前收掉（傷害是陸續到的，越晚燒到的越短）
    const life = Math.max(c.fadeTime, Math.min(c.hitLife, c.life - this._sinceCast));
    this._play(slot, pos.x, pos.y, pos.z, yaw, c.hitScale * bodyScale, life);
  }

  _take(force) {
    const free = this.slots.find((s) => !s.busy);
    if (free || !force) return free ?? null;
    return this.slots.reduce((a, b) => (b.age > a.age ? b : a));
  }

  _play(slot, x, y, z, yaw, scale, life) {
    const c = config.fire.surge;
    const g = slot.fx.group;
    slot.busy = true;
    slot.age = 0;
    slot.life = life;
    slot.scale = scale;
    slot.fx.reset();
    g.visible = true;
    g.scale.set(scale, scale * c.heightFactor, scale);
    g.rotation.set(0, yaw, 0); // 區域 +z → 施放方向，火焰沿區域 x（左右）展開
    // 原模組的火焰中心不在原點：往回挪，讓火焰的中心對到 (x, z)
    _off.set(c.centerOffset[0], 0, c.centerOffset[1]).multiplyScalar(scale).applyEuler(g.rotation);
    g.position.set(x - _off.x, y + c.lift, z - _off.z);
  }

  /** 每幀推進；命中停頓時 dt = 0 */
  update(dt) {
    this._sinceCast += dt;
    if (this._pending.length) {
      for (const p of this._pending) {
        p.delay -= dt;
        if (p.delay <= 0) this._play(this._take(true), p.x, p.y, p.z, p.yaw, p.scale, p.life);
      }
      this._pending = this._pending.filter((p) => p.delay > 0);
    }
    const { fadeTime, heightFactor } = config.fire.surge;
    for (const s of this.slots) {
      if (!s.busy) continue;
      s.age += dt;
      s.fx.update(dt);
      // 原模組約 3 秒才結束（burst 不能 stop）：到了 life 就自己收——最後 fadeTime 秒火焰往下縮、往內收
      const left = s.life - s.age;
      if (s.fx.finished || left <= 0) {
        s.busy = false;
        s.fx.group.visible = false;
        continue;
      }
      if (left < fadeTime) {
        const k = left / fadeTime;
        const e = k * k * (3 - 2 * k);
        const xz = s.scale * (0.6 + 0.4 * e);
        s.fx.group.scale.set(xz, s.scale * heightFactor * e, xz);
      }
    }
  }

  /** 遊戲重置：全部收起來 */
  clear() {
    this._pending.length = 0;
    for (const s of this.slots) {
      s.busy = false;
      s.fx.group.visible = false;
    }
  }

  /** 預熱 shader：第一個暫時顯示在 pos，renderer.compile 之後呼叫 endWarmup() */
  beginWarmup(pos) {
    const s = this.slots[0];
    this._play(s, pos.x, pos.y, pos.z, 0, 1, 1);
    s.fx.update(0.5);
  }

  endWarmup() {
    const s = this.slots[0];
    s.busy = false;
    s.fx.group.visible = false;
  }
}
