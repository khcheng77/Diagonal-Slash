import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { dampFactor, shortestAngle } from '../utils/screenMath.js';
import { createCompanionModel } from './companionModels.js';
import { AnimatedModel } from './AnimatedModel.js';
import { createChibi } from './RigidCharacter.js';
import { characterModelOptions } from '../game/characterAssets.js';

const WHITE = new THREE.Color(1, 1, 1);
const HURT_RED = new THREE.Color('#ff2a2a');
const _tint = new THREE.Color();

/** 受傷時身體換成這個紅色發光材質（與頂點色相乘） */
const FLASH_MATERIAL = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ff2a2a', emissiveIntensity: 0.7 });

/**
 * 一位同伴：位置、朝向、移動與揮武器的動畫、血量。
 * 怎麼找目標、怎麼攻擊由 CompanionSystem 決定（依職業）。
 * 血量歸零就倒下（躺在原地一陣子後消失），等級保留，到教堂付費復活。
 */
export class Companion {
  /**
   * @param {object|null} modelEntry 動畫模型（characterAssets）；沒有就用方塊模型
   */
  /** @param {object|THREE.BufferGeometry|null} [chibi] Q 版角色（有的話優先用）：有骨架的 entry，或沒有骨架的幾何體 */
  constructor(kind, level, slot, modelEntry = null, chibi = null) {
    this.kind = kind;
    this.def = config.companions.types[kind];
    this.level = level;
    this.slot = slot; // 待命位置（圍繞玩家的角度序號）
    const model = createCompanionModel(kind);
    this.object = model.root;
    this.weaponPivot = model.weaponPivot;
    /** @type {AnimatedModel|null} */
    this.anim = null;
    this.attackAnim = 0;
    this.attacks = null; // 輪流播的攻擊動作（Q 版骨架）
    this.attackIndex = -1;
    if (chibi) {
      this.anim = createChibi(chibi);
      this.attacks = chibi.attacks ?? null;
      this.tint = new THREE.Color('#ffffff');
      for (const child of [...this.object.children]) child.visible = false;
      this.object.add(this.anim.root);
    } else if (modelEntry) {
      const role = config.characterModels.companions[kind];
      this.anim = new AnimatedModel(modelEntry, characterModelOptions(modelEntry, role));
      this.tint = new THREE.Color(role.tint ?? '#ffffff');
      for (const child of [...this.object.children]) child.visible = false;
      this.object.add(this.anim.root);
    }

    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.cooldown = 0;
    this.swing = 0; // 揮武器動畫剩餘時間
    this.walkPhase = 0;
    this.target = null;

    this.hp = this.maxHp;
    this.downed = false;
    this.downTimer = 0; // 倒下後經過的時間
    this.flashTimer = 0;
    this._baseColor = null;
  }

  get maxHp() {
    return this.def.maxHp * this.levelMultiplier;
  }

  get alive() {
    return !this.downed;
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
    this.flashTimer = Math.max(0, this.flashTimer - dt);
  }

  endStep(dt) {
    this.position.y = heightAt(this.position.x, this.position.z);
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.3 && !this.target) this.face(dt, this.position.x + this.velocity.x, this.position.z + this.velocity.z);
    this.walkPhase += speed * dt * 2.4;
  }

  /** 攻擊（CompanionSystem 出手時呼叫）：方塊模型揮武器、動畫模型播攻擊動作 */
  triggerAttack() {
    this.swing = 0.3;
    if (this.attacks && this.attackAnim > config.characterModels.attackAnimTime * config.characterModels.chibi.rig.chainAt) return; // 連發時先把這一招揮完
    this.attackAnim = config.characterModels.attackAnimTime;
    this.attackIndex++;
  }

  /** 推進動畫（實際經過時間；命中停頓時為 0） */
  animate(dt) {
    if (!this.anim) return;
    const c = config.characterModels;
    const role = c.companions[this.kind];
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    if (this.downed) this.anim.play(c.clips.death, 1, true);
    else if (this.flashTimer > 0) this.anim.play(c.clips.hit);
    else if (this.attackAnim > 0) this.anim.play(this.attacks?.[this.attackIndex % this.attacks.length] ?? role.attack, 1.4);
    else {
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      if (speed < 0.3) this.anim.play(c.clips.idle);
      else if (speed > c.runThreshold) this.anim.play(c.clips.run, speed / c.runReferenceSpeed);
      else this.anim.play(c.clips.walk, speed / c.walkReferenceSpeed);
    }
    this.anim.update(dt);
  }

  render(alpha) {
    const c = config.companions;
    if (this.anim) return this._renderAnimated(alpha);
    // 受傷閃紅：身體暫時換成紅色發光材質（武器維持原本的共用材質）
    const body = this.object.children[0];
    if (this.flashTimer > 0) body.material = FLASH_MATERIAL;
    else body.material = this.weaponPivot.children[0].material;

    if (this.downed) {
      // 往後倒下，躺一陣子後縮小消失
      const t = Math.min(this.downTimer / 0.5, 1);
      this.object.position.copy(this.position);
      this.object.rotation.set(-t * Math.PI * 0.5, this.yaw, 0, 'YXZ');
      const fade = Math.max(0, (this.downTimer - c.downedLingerTime + 0.5) / 0.5);
      this.object.scale.setScalar(1 - Math.min(fade, 1));
      return;
    }
    this.object.scale.setScalar(1);
    this.object.rotation.x = 0;
    this.object.position.lerpVectors(this.prevPosition, this.position, alpha);
    this.object.position.y += Math.abs(Math.sin(this.walkPhase)) * 0.06;
    this.object.rotation.y = this.prevYaw + shortestAngle(this.prevYaw, this.yaw) * alpha;
    // 揮武器：0.3 秒內由上往前下劈
    const t = this.swing > 0 ? 1 - this.swing / 0.3 : 0;
    this.weaponPivot.rotation.x = this.swing > 0 ? -1.6 + Math.sin(t * Math.PI) * 2.6 : -0.2;
  }

  /** 動畫模型：位置、朝向、受傷閃紅；倒下播放倒地動作，最後淡出 */
  _renderAnimated(alpha) {
    const c = config.companions;
    _tint.copy(this.tint);
    if (this.flashTimer > 0) this.anim.setLook(_tint, HURT_RED, 0.35);
    else this.anim.setLook(_tint, WHITE, 0);
    if (this.downed) {
      this.object.position.copy(this.position);
      const fade = Math.max(0, (this.downTimer - c.downedLingerTime + 0.6) / 0.6);
      this.anim.setOpacity(1 - Math.min(fade, 1));
      return;
    }
    this.anim.setOpacity(1);
    this.object.position.lerpVectors(this.prevPosition, this.position, alpha);
    this.object.rotation.y = this.prevYaw + shortestAngle(this.prevYaw, this.yaw) * alpha;
  }
}
