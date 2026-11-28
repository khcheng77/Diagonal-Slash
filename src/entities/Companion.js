import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { dampFactor, shortestAngle } from '../utils/screenMath.js';
import { createCompanionModel } from './companionModels.js';

/**
 * 一位同伴：位置、朝向、移動與揮武器的動畫。
 * 怎麼找目標、怎麼攻擊由 CompanionSystem 決定（依職業）。
 */
export class Companion {
  constructor(kind, level, slot) {
    this.kind = kind;
    this.def = config.companions.types[kind];
    this.level = level;
    this.slot = slot; // 待命位置（圍繞玩家的角度序號）
    const model = createCompanionModel(kind);
    this.object = model.root;
    this.weaponPivot = model.weaponPivot;

    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.cooldown = 0;
    this.swing = 0; // 揮武器動畫剩餘時間
    this.walkPhase = 0;
    this.target = null;
  }

  /** 等級帶來的倍率 */
  get levelMultiplier() {
    return 1 + config.companions.levelBonus * (this.level - 1);
  }

  placeAt(x, z) {
    this.position.set(x, heightAt(x, z), z);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
  }

  /** 往 (tx, tz) 移動，距離小於 stopAt 時停下；回傳剩餘距離 */
  moveToward(dt, tx, tz, stopAt) {
    const dx = tx - this.position.x;
    const dz = tz - this.position.z;
    const dist = Math.hypot(dx, dz);
    let wantX = 0;
    let wantZ = 0;
    if (dist > stopAt) {
      // 距離越遠走越快（追上玩家），最多 1.6 倍速
      const speed = this.def.speed * Math.min(1.6, 0.6 + dist / 6);
      wantX = (dx / dist) * speed;
      wantZ = (dz / dist) * speed;
    }
    const k = dampFactor(10, dt);
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    return dist;
  }

  face(dt, tx, tz) {
    const target = Math.atan2(tx - this.position.x, tz - this.position.z);
    this.yaw += shortestAngle(this.yaw, target) * dampFactor(12, dt);
  }

  beginStep(dt) {
    this.prevPosition.copy(this.position);
    this.prevYaw = this.yaw;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.swing = Math.max(0, this.swing - dt);
  }

  endStep(dt) {
    this.position.y = heightAt(this.position.x, this.position.z);
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.3 && !this.target) this.face(dt, this.position.x + this.velocity.x, this.position.z + this.velocity.z);
    this.walkPhase += speed * dt * 2.4;
  }

  render(alpha) {
    this.object.position.lerpVectors(this.prevPosition, this.position, alpha);
    this.object.position.y += Math.abs(Math.sin(this.walkPhase)) * 0.06;
    this.object.rotation.y = this.prevYaw + shortestAngle(this.prevYaw, this.yaw) * alpha;
    // 揮武器：0.3 秒內由上往前下劈
    const t = this.swing > 0 ? 1 - this.swing / 0.3 : 0;
    this.weaponPivot.rotation.x = this.swing > 0 ? -1.6 + Math.sin(t * Math.PI) * 2.6 : -0.2;
  }
}
