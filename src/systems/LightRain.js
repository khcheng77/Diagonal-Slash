import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { LightBoltFx } from './LightBoltFx.js';

const _head = new THREE.Vector3();
const _n = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 光箭（魔法模式下點地面）：天上降下一陣光箭，落在點的位置周圍（散佈半徑 lightRainStats().radius）。
 * - 每支光箭在 spreadTime 內的隨機時間開始落下，從 height 高、略為斜著落下（slant）
 * - 落地時對 impactRadius（加上怪物體型）內的所有敵人造成傷害（combat.damageMonster，一樣會切成兩半）
 * - 畫面：施放時地上出現落點光圈；落下中是白金色的光帶拖尾＋頭部光暈；落地時閃光、衝擊環、光點
 * 落下中的光箭是 00GameDevs Plasma Dart（LightBoltFx，物件池，換成光箭的金色），落地時在地面爆開；
 * 池子用完的那支照舊畫 ShotEffects 的光帶拖尾＋頭部光暈。落點光圈與落地閃光也在 ShotEffects。
 */
export class LightRain {
  /**
   * @param {object} deps
   * @param {() => object[]} deps.monsters
   * @param {(m: object, damage: number, from: THREE.Vector3, normal: THREE.Vector3) => void} deps.hit 傷害一隻怪物
   * @param {import('./ShotEffects.js').ShotEffects|null} deps.vfx
   */
  constructor({ scene, monsters, hit, sfx, dust, cameraFollow }) {
    Object.assign(this, { monsters, hit, sfx, dust, cameraFollow });
    this.bolts = new LightBoltFx(scene);
    this.vfx = null; // Game 注入
    /** @type {{x:number, z:number, gy:number, delay:number, y:number, prevY:number, dx:number, dz:number, damage:number, done:boolean}[]} */
    this.arrows = [];
  }

  /**
   * 施放：在 center 周圍落下光箭
   * @param {THREE.Vector3} center 地面上的點
   * @param {{arrows:number, radius:number, damage:number}} stats
   * @param {number} yaw 施放者面向（光箭從身後的天空斜斜落下）
   */
  cast(center, stats, yaw) {
    const r = config.magic.lightRain;
    // 斜落方向：從玩家身後往前（水平位移 = slant × 高度）
    const dx = -Math.sin(yaw) * r.slant * r.height;
    const dz = -Math.cos(yaw) * r.slant * r.height;
    for (let i = 0; i < stats.arrows; i++) {
      // 第一支落在正中央，其他在圓內均勻散佈
      const a = Math.random() * Math.PI * 2;
      const d = i === 0 ? 0 : Math.sqrt(Math.random()) * stats.radius;
      const x = center.x + Math.cos(a) * d;
      const z = center.z + Math.sin(a) * d;
      const gy = heightAt(x, z);
      this.arrows.push({
        x,
        z,
        gy,
        delay: i === 0 ? 0 : Math.random() * r.spreadTime,
        y: gy + r.height,
        prevY: gy + r.height,
        dx,
        dz,
        damage: stats.damage,
        done: false,
        bolt: undefined, // LightBoltFx 的 slot（開始落下時取；null＝池子用完）
      });
    }
    this.vfx?.burst('lightMark', new THREE.Vector3(center.x, heightAt(center.x, center.z) + 0.35, center.z), stats.radius);
    this.sfx.play('lightCast');
  }

  /** 固定步長：落下、落地判定 */
  fixedUpdate(dt) {
    const r = config.magic.lightRain;
    for (const a of this.arrows) {
      if (a.delay > 0) {
        a.delay -= dt;
        continue;
      }
      a.prevY = a.y;
      a.y -= r.fallSpeed * dt;
      if (a.y <= a.gy) {
        a.done = true;
        this._impact(a);
      }
    }
    this.arrows = this.arrows.filter((a) => !a.done);
  }

  _impact(a) {
    const r = config.magic.lightRain;
    const pos = new THREE.Vector3(a.x, a.gy + 0.2, a.z);
    const from = new THREE.Vector3(a.x + a.dx, a.gy + r.height, a.z + a.dz);
    for (const m of this.monsters()) {
      if (!m.alive || m.rising) continue;
      const reach = r.impactRadius + config.monster.radius * m.size;
      if (Math.hypot(m.position.x - a.x, m.position.z - a.z) > reach) continue;
      // 切面：包含落下方向的垂直平面
      _n.set(a.dx, 0, a.dz);
      if (_n.lengthSq() < 1e-4) _n.set(0, 0, 1);
      _n.normalize().cross(UP).normalize();
      this.hit(m, a.damage, from, _n.clone());
    }
    if (a.bolt) this.bolts.impact(a.bolt, _head.set(a.x, a.gy, a.z));
    this.vfx?.burst('lightImpact', pos);
    this.dust.burst(a.x, a.gy + 0.1, a.z, 0.4, 5, 0.5);
    this.cameraFollow.addTrauma(r.trauma);
    this.sfx.play('lightHit');
  }

  /** 畫落下中的光箭；alpha 插值，animDt＝特效動畫的時間（命中停頓時 0） */
  render(alpha, animDt) {
    const r = config.magic.lightRain;
    const g = config.vfx.lightArrowGlow;
    for (const a of this.arrows) {
      if (a.delay > 0) continue;
      const y = a.prevY + (a.y - a.prevY) * alpha;
      const k = (y - a.gy) / r.height; // 1 = 剛出發（天上），0 = 落地
      _head.set(a.x + a.dx * k, y, a.z + a.dz * k);
      if (a.bolt === undefined) a.bolt = this.bolts.launch(_head, _n.set(-a.dx, -r.height, -a.dz));
      if (a.bolt) {
        this.bolts.follow(a.bolt, _head);
      } else if (this.vfx) {
        this.vfx.trail(a, _head, 'lightArrowTrail');
        this.vfx.glow(_head, g.size, g.color, g.intensity);
      }
    }
    this.bolts.update(animDt);
  }

  reset() {
    this.arrows.length = 0;
    this.bolts.clear();
  }
}
