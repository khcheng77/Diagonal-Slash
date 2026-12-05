import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { EnergyBladeFlyingSlashVFX } from '../vendor/energyBladeSlash.js';

const _ndc = new THREE.Vector2();
const _ray = new THREE.Raycaster();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _local = new THREE.Vector3();
const _zero = new THREE.Vector3();

/**
 * 斬擊特效：00GameDevs 的「蒼刃連爆」（src/vendor/energyBladeSlash.js，MIT）。
 * 一筆有效的斬擊揮出 launchPx 之後（或筆劃結束時），沿著「筆劃投影到地面的方向」射出一串能量刀刃：
 * - 起點＝筆劃起點在地面上的位置（拉回玩家周圍 slashStats().reach 內），方向＝起點 → 目前位置
 * - 刀刃數、大小隨等級（Progression.slashFxStats），顏色沿用刀光的等級色（config.trail.tiers）
 * - 物件池：同時最多 maxActive 個（觸控裝置 maxActiveTouch），用完就重播最舊的；觸控裝置用 'low' 品質
 * 只是外觀：傷害仍由 CombatSystem 的螢幕空間判定決定。數值在 config.slashFx。
 */
export class BladeSlashFx {
  constructor(scene, camera, player, progression) {
    Object.assign(this, { scene, camera, player, progression });
    const c = config.slashFx;
    this.touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const n = this.touch ? c.maxActiveTouch : c.maxActive;
    this.pool = [];
    for (let i = 0; i < n; i++) {
      const fx = new EnergyBladeFlyingSlashVFX({ duration: c.duration, quality: this.touch ? c.qualityTouch : c.quality });
      fx.stop();
      const holder = new THREE.Group(); // 世界位置與縮放；fx 在 holder 的區域座標裡從原點射向目標
      holder.name = 'slashFx';
      holder.add(fx.root);
      scene.add(holder);
      this.pool.push({ fx, holder, startedAt: 0 });
    }
    this._clock = 0;
    this._color = new THREE.Color();
  }

  /**
   * 射出一串刀刃
   * @param {number} x0 筆劃起點（CSS px）
   * @param {number} y0
   * @param {number} x1 目前位置（CSS px）
   * @param {number} y1
   */
  launch(x0, y0, x1, y1) {
    const c = config.slashFx;
    if (!this._ground(x0, y0, _a) || !this._ground(x1, y1, _b)) return;
    const p = this.player.position;
    const { reach } = this.progression.slashStats();
    // 起點拉回玩家周圍 reach 內
    const dx = _a.x - p.x;
    const dz = _a.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > reach) {
      _a.x = p.x + (dx / d) * reach;
      _a.z = p.z + (dz / d) * reach;
    }
    let fx = _b.x - _a.x;
    let fz = _b.z - _a.z;
    const len = Math.hypot(fx, fz);
    if (len < 1e-3) {
      // 筆劃在地面上幾乎沒有長度（例如往天空劃）：沿玩家面向射出
      fx = Math.sin(this.player.yaw);
      fz = Math.cos(this.player.yaw);
    } else {
      fx /= len;
      fz /= len;
    }
    _a.y = heightAt(_a.x, _a.z);

    const stats = this.progression.slashFxStats();
    const slot = this.pool.find((s) => !s.fx.active) ?? this.pool.reduce((o, s) => (s.startedAt < o.startedAt ? s : o));
    slot.startedAt = this._clock;
    slot.holder.position.copy(_a);
    slot.holder.scale.setScalar(stats.scale);
    const blades = Math.min(stats.blades, this.touch ? c.maxBladesTouch : EnergyBladeFlyingSlashVFX.MAX_SLASHES);
    slot.fx.setParams({ slashCount: blades, primaryColor: this._levelColor() });
    // 區域座標：從原點往筆劃方向飛 travel 公尺（holder 有縮放，所以除以 scale）
    const travel = reach * c.travelFactor;
    _local.set((fx * travel) / stats.scale, 0, (fz * travel) / stats.scale);
    slot.fx.trigger(_zero, _local);
  }

  /** 每幀（渲染）推進；hit-stop 時傳 0 讓刀刃定格 */
  update(dt) {
    this._clock += dt;
    for (const s of this.pool) if (s.fx.active) s.fx.update(dt);
  }

  /** 啟動預熱：全部設成可見、停在中段，讓 renderer.compile 編譯所有 shader；之後呼叫 endWarmup() */
  beginWarmup() {
    for (const s of this.pool) {
      s.holder.position.set(0, -50, 0);
      s.fx.root.visible = true;
      s.fx.setProgress(0.35);
    }
  }

  endWarmup() {
    for (const s of this.pool) s.fx.stop();
  }

  reset() {
    for (const s of this.pool) s.fx.stop();
  }

  /** 刀光的等級色（config.trail.tiers 的 'r, g, b'）轉成 #rrggbb */
  _levelColor() {
    const level = this.progression.level;
    let glow = config.trail.tiers[0].glow;
    for (const tier of config.trail.tiers) if (level >= tier.level) glow = tier.glow;
    const [r, g, b] = glow.split(',').map((v) => Number(v) / 255);
    return '#' + this._color.setRGB(r, g, b, THREE.SRGBColorSpace).getHexString(THREE.SRGBColorSpace);
  }

  /** 螢幕座標 → 地面（先和玩家高度的水平面求交，再用交點的地形高度修正幾次） */
  _ground(x, y, out) {
    _ndc.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    _ray.setFromCamera(_ndc, this.camera);
    _plane.constant = -this.player.position.y;
    if (!_ray.ray.intersectPlane(_plane, out)) return null;
    for (let i = 0; i < config.magic.groundIterations; i++) {
      _plane.constant = -heightAt(out.x, out.z);
      if (!_ray.ray.intersectPlane(_plane, out)) return null;
    }
    return out;
  }
}
