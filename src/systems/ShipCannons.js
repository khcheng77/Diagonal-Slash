import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 飛行海盜船的艦炮（config.cannon）。在海盜船上取代原本的攻擊：
 * - 自動：autoRange 內有敵人就每 interval 秒往最近的敵人開一砲（預判移動）
 * - 手動：點地面就往那裡打，按住連發（和自動共用冷卻）
 * 兩邊船舷各三門砲，往目標那一側輪流開火；砲彈走拋物線，落地爆炸，範圍內的敵人受傷：
 * Boss 級（isBoss：排程 Boss、區域魔王、中央大魔王、大軍統領、王國之心的追兵）扣最大血量 × bossFraction，其他 × normalFraction。
 * 砲彈是一個 InstancedMesh（1 個 draw call）＋ShotEffects 的拖尾。
 */
export class ShipCannons {
  constructor({ scene, spawner, combat, vfx, sfx, dust, cameraFollow, groundPoint }) {
    const c = config.cannon;
    this.spawner = spawner;
    this.combat = combat;
    this.vfx = vfx;
    this.sfx = sfx;
    this.dust = dust;
    this.cameraFollow = cameraFollow;
    this.groundPoint = groundPoint; // (x, y) 螢幕座標 → 地面點（PlayerAbilities._groundPoint）
    this.auto = c.autoDefault;
    this.cooldown = 0;
    this._muzzle = 0;
    this._queue = []; // 這一幀手動點的地面點
    this._held = null;
    this.balls = [];
    for (let i = 0; i < c.maxBalls; i++) this.balls.push({ alive: false, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), t: 0, T: 0, target: new THREE.Vector3() });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(c.ballSize, 10, 8), new THREE.MeshLambertMaterial({ color: c.ballColor }), c.maxBalls);
    this.mesh.name = 'cannonballs';
    this.mesh.frustumCulled = false;
    for (let i = 0; i < c.maxBalls; i++) this.mesh.setMatrixAt(i, ZERO);
    scene.add(this.mesh);
  }

  toggleAuto() {
    this.auto = !this.auto;
    return this.auto;
  }

  /** 畫面輸入（render 之後，每幀）：按下的位置馬上排進佇列，按住的位置冷卻一好就再打 */
  handlePointer(presses, held) {
    for (const t of presses) {
      const p = this.groundPoint(t.x, t.y);
      if (p) this._queue.push(p);
    }
    this._held = held.length ? held[0] : null;
  }

  /** 收起來（下船、倒下）：清掉輸入，空中的砲彈照樣落地 */
  release() {
    this._queue.length = 0;
    this._held = null;
  }

  /**
   * @param {number} dt
   * @param {import('../entities/Airship.js').Airship|null} ship 開火中的海盜船（沒有就只推進空中的砲彈）
   * @param {object} player
   */
  fixedUpdate(dt, ship, player) {
    const c = config.cannon;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (ship && this.cooldown <= 0) {
      let target = null;
      if (this._queue.length) target = this._queue.shift();
      else if (this._held) target = this.groundPoint(this._held.x, this._held.y);
      else if (this.auto) target = this._autoTarget(player);
      if (target) this._fire(ship, player, target);
    }
    if (!ship) this.release();
    for (const b of this.balls) {
      if (!b.alive) continue;
      b.prev.copy(b.pos);
      b.t += dt;
      b.vel.y -= c.gravity * dt;
      b.pos.addScaledVector(b.vel, dt);
      if (b.t >= b.T || b.pos.y < heightAt(b.pos.x, b.pos.z) - 0.2) {
        b.alive = false;
        this._explode(b.target, player);
      }
    }
  }

  /** 自動：autoRange 內最近的敵人，預判牠在砲彈落地時的位置 */
  _autoTarget(player) {
    const c = config.cannon;
    const p = player.position;
    let best = null;
    let bestD = c.autoRange;
    for (const m of this.spawner.monsters) {
      if (!m.alive || m.rising) continue;
      const d = Math.hypot(m.position.x - p.x, m.position.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    if (!best) return null;
    const T = this._flightTime(bestD);
    const v = best.velocity;
    const x = best.position.x + (v ? v.x * T * c.lead : 0);
    const z = best.position.z + (v ? v.z * T * c.lead : 0);
    return new THREE.Vector3(x, heightAt(x, z), z);
  }

  _flightTime(d) {
    const c = config.cannon;
    return THREE.MathUtils.clamp(d / c.speed, c.minFlight, c.maxFlight);
  }

  _fire(ship, player, target) {
    const c = config.cannon;
    const ball = this.balls.find((b) => !b.alive);
    if (!ball) return;
    const p = player.position;
    // 太遠拉回射程
    let dx = target.x - p.x;
    let dz = target.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > c.range) {
      dx *= c.range / d;
      dz *= c.range / d;
      target = new THREE.Vector3(p.x + dx, 0, p.z + dz);
      target.y = heightAt(target.x, target.z);
    }
    // 目標在船的哪一側（船的區域 x：右舷為 +）
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const side = dx * cos - dz * sin >= 0 ? 1 : -1;
    const zs = c.muzzles.z;
    const local = [side * c.muzzles.x, c.muzzles.y, zs[this._muzzle++ % zs.length]];
    const from = ship.localToWorld(local, player, new THREE.Vector3());
    const T = this._flightTime(Math.hypot(target.x - from.x, target.z - from.z));
    ball.alive = true;
    ball.t = 0;
    ball.T = T;
    ball.pos.copy(from);
    ball.prev.copy(from);
    ball.target.copy(target);
    // 拋物線：T 秒後剛好落在目標
    ball.vel.set((target.x - from.x) / T, (target.y - from.y + 0.5 * c.gravity * T * T) / T, (target.z - from.z) / T);
    this.cooldown = c.interval;
    this.vfx?.burst('cannonFlash', from);
    this.dust?.burst(from.x, from.y, from.z, 0.6, 8, 0.5);
    this.sfx?.play('cannon');
  }

  _explode(at, player) {
    const c = config.cannon;
    this.vfx?.burst('explosion', at, c.explosionScale);
    this.dust?.burst(at.x, at.y + 0.3, at.z, 2.2, 22, 1.2);
    this.sfx?.play('blast');
    const dist = Math.hypot(at.x - player.position.x, at.z - player.position.z);
    this.cameraFollow?.addTrauma(c.trauma * Math.max(0, 1 - dist / c.traumaRange));
    for (const m of [...this.spawner.monsters]) {
      if (!m.alive || m.rising) continue;
      const r = c.radius + config.monster.radius * (m.size ?? 1);
      if (Math.hypot(m.position.x - at.x, m.position.z - at.z) > r) continue;
      const damage = m.maxHp * (m.isBoss ? c.bossFraction : c.normalFraction) + 0.01;
      _n.set(m.position.x - at.x, 0, m.position.z - at.z);
      if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
      _n.normalize().cross(UP).normalize();
      this.combat.damageMonster(m, damage, at, _n.clone());
    }
  }

  render(alpha) {
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (!b.alive) {
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      _p.lerpVectors(b.prev, b.pos, alpha);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q.identity(), _s.set(1, 1, 1)));
      this.vfx?.trail(b, _p, 'cannonTrail');
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
