import * as THREE from 'three';
import { config } from '../config.js';
import { dampFactor, shortestAngle } from '../utils/screenMath.js';
import { heightAt } from '../game/terrain.js';
import { AnimatedModel } from './AnimatedModel.js';
import { createChibi } from './RigidCharacter.js';
import { characterModelOptions } from '../game/characterAssets.js';

const WHITE = new THREE.Color(1, 1, 1);

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * 玩家：有動畫模型（KayKit Adventurers）就用模型，否則用方塊人。
 * 邏輯狀態（position / velocity / yaw）在 fixedUpdate 中推進，
 * render(alpha) 依上一步與這一步插值後寫入 mesh。
 */
export class Player {
  constructor() {
    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.walkPhase = 0;
    this.walkAmount = 0; // 0..1，目前移動速度佔最大速度比例

    this.maxHp = config.player.maxHp;
    this.hp = this.maxHp;
    this.invulnTimer = 0;
    this.flashTimer = 0;

    this.object = this._buildMesh();
    /** @type {AnimatedModel|null} */
    this.anim = null;
    this.attackAnim = 0; // 揮劍動作剩餘時間
    this.attacks = null; // 輪流播的攻擊動作（Q 版骨架）；沒有就用 characterModels.player.attack
    this.attackIndex = -1;
    this.hitAnim = 0;
    this.dead = false; // 倒下中（畫面漸暗、等待在公會醒來）
    // 飛天船（entities/Airship.js）：riding 時腳底高度用 flightY（不貼地）、移動速度 × speedFactor、站著不動（播待機）
    this.riding = false;
    this.flightY = null;
    this.speedFactor = 1;
  }

  /** 換成動畫模型（隱藏方塊人） */
  useModel(entry) {
    const role = config.characterModels.player;
    this.anim = new AnimatedModel(entry, characterModelOptions(entry, role));
    this.anim.model.traverse((o) => {
      if (o.isMesh) o.castShadow = true; // 只有主角投影
    });
    for (const child of [...this.object.children]) child.visible = false;
    this.object.add(this.anim.root);
  }

  /** 換成 Q 版角色（有骨架的 entry，或沒有骨架的幾何體） */
  useChibi(asset) {
    this.anim = createChibi(asset);
    this.attacks = asset.attacks ?? null;
    this.anim.model.traverse((o) => {
      if (o.isMesh) o.castShadow = true; // 只有主角投影
    });
    for (const child of [...this.object.children]) child.visible = false;
    this.object.add(this.anim.root);
  }

  /** 揮劍（玩家做出有效斬擊時） */
  playAttack() {
    if (this.attacks && this.attackAnim > config.characterModels.attackAnimTime * config.characterModels.chibi.rig.chainAt) return; // 連發時先把這一招揮完
    this.attackAnim = config.characterModels.attackAnimTime;
    this.attackIndex++;
  }

  /** 推進動畫（實際經過時間；命中停頓時為 0） */
  animate(dt) {
    if (!this.anim) return;
    const c = config.characterModels;
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    this.hitAnim = Math.max(0, this.hitAnim - dt);
    const speed = this.riding ? 0 : Math.hypot(this.velocity.x, this.velocity.z); // 站在飛天船上：待機
    if (this.dead) this.anim.play(c.clips.death, 1, true);
    else if (this.hitAnim > 0) this.anim.play(c.clips.hit);
    else if (this.attackAnim > 0) this.anim.play(this.attacks?.[this.attackIndex % this.attacks.length] ?? c.player.attack, 1.4);
    else if (speed < 0.3) this.anim.play(c.clips.idle);
    else if (speed > c.runThreshold) this.anim.play(c.clips.run, speed / c.runReferenceSpeed);
    else this.anim.play(c.clips.walk, speed / c.walkReferenceSpeed);
    this.anim.update(dt);
  }

  /**
   * 受到傷害。回傳是否真的扣血（無敵時間內不扣）。
   * @param {number} fromX 攻擊來源位置，用來決定擊退方向
   */
  takeDamage(amount, fromX, fromZ) {
    if (this.invulnTimer > 0 || this.hp <= 0) return false;
    const p = config.player;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = p.invulnTime;
    this.flashTimer = p.hurtFlashTime;
    this.hitAnim = config.characterModels.hitAnimTime;
    const dx = this.position.x - fromX;
    const dz = this.position.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    this.velocity.x += (dx / len) * p.hurtKnockback;
    this.velocity.z += (dz / len) * p.hurtKnockback;
    return true;
  }

  reset() {
    this.hp = this.maxHp;
    this.invulnTimer = config.player.invulnTime;
    this.velocity.set(0, 0, 0);
    this.dead = false;
    this.hitAnim = 0;
    this.attackAnim = 0;
  }

  /** 瞬間移動（不插值），面向 yaw */
  placeAt(x, z, yaw = this.yaw) {
    this.position.set(x, heightAt(x, z), z);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.yaw = this.prevYaw = yaw;
  }

  _buildMesh() {
    const p = config.player;
    const bodyMat = new THREE.MeshLambertMaterial({ color: p.bodyColor });
    const skinMat = new THREE.MeshLambertMaterial({ color: p.skinColor });
    const legMat = new THREE.MeshLambertMaterial({ color: p.legColor });
    this.materials = [bodyMat, skinMat, legMat];
    this._flashColor = new THREE.Color(p.hurtFlashColor);

    const root = new THREE.Group();
    root.name = 'player';

    const part = (mat, sx, sy, sz, x, y, z, parent = root) => {
      const m = new THREE.Mesh(UNIT_BOX, mat);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    // 手腳用 pivot 群組，讓旋轉中心在肩膀／髖部
    const limb = (mat, sx, sy, sz, x, pivotY) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, pivotY, 0);
      root.add(pivot);
      part(mat, sx, sy, sz, 0, -sy / 2, 0, pivot);
      return pivot;
    };

    part(bodyMat, 0.7, 0.75, 0.4, 0, 1.15, 0); // 軀幹
    part(skinMat, 0.45, 0.45, 0.45, 0, 1.78, 0); // 頭
    part(legMat, 0.32, 0.08, 0.05, 0, 1.82, 0.24); // 面罩（顯示面向）

    this.leftArm = limb(skinMat, 0.2, 0.7, 0.2, -0.47, 1.5);
    this.rightArm = limb(skinMat, 0.2, 0.7, 0.2, 0.47, 1.5);
    this.leftLeg = limb(legMat, 0.26, 0.78, 0.28, -0.17, 0.78);
    this.rightLeg = limb(legMat, 0.26, 0.78, 0.28, 0.17, 0.78);

    return root;
  }

  /**
   * @param {number} dt 固定步長
   * @param {{x:number, z:number}} move 世界座標下的移動方向，長度 0..1
   */
  fixedUpdate(dt, move) {
    const p = config.player;
    this.prevPosition.copy(this.position);
    this.prevYaw = this.yaw;
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.flashTimer = Math.max(0, this.flashTimer - dt);

    // 速度朝目標速度逼近（有加速度、減速度）
    const targetX = move.x * p.moveSpeed * this.speedFactor;
    const targetZ = move.z * p.moveSpeed * this.speedFactor;
    const hasInput = move.x !== 0 || move.z !== 0;
    const maxDelta = (hasInput ? p.acceleration : p.deceleration) * dt;
    const dx = targetX - this.velocity.x;
    const dz = targetZ - this.velocity.z;
    const dLen = Math.hypot(dx, dz);
    if (dLen <= maxDelta) {
      this.velocity.x = targetX;
      this.velocity.z = targetZ;
    } else {
      this.velocity.x += (dx / dLen) * maxDelta;
      this.velocity.z += (dz / dLen) * maxDelta;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // 活動範圍
    const b = config.world.playBounds;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -b, b);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -b, b);
    this.position.y = this.flightY ?? heightAt(this.position.x, this.position.z);

    // 面向移動方向
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.1) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      this.yaw += shortestAngle(this.yaw, targetYaw) * dampFactor(p.turnSpeed, dt);
    }

    // 走路擺動
    this.walkAmount = this.riding ? 0 : Math.min(speed / p.moveSpeed, 1);
    this.walkPhase += speed * dt * p.walkCycleSpeed * Math.PI;
  }

  /** 依插值係數更新 mesh。 */
  render(alpha) {
    this.object.position.lerpVectors(this.prevPosition, this.position, alpha);
    this.object.rotation.y = this.prevYaw + shortestAngle(this.prevYaw, this.yaw) * alpha;

    const swing = Math.sin(this.walkPhase) * config.player.walkSwing * this.walkAmount;
    this.leftArm.rotation.x = swing;
    this.rightArm.rotation.x = -swing;
    this.leftLeg.rotation.x = -swing;
    this.rightLeg.rotation.x = swing;

    // 受傷閃紅
    const flash = this.flashTimer / config.player.hurtFlashTime;
    if (this.anim) this.anim.setLook(WHITE, this._flashColor, flash);
    else for (const m of this.materials) m.emissive.copy(this._flashColor).multiplyScalar(flash);
  }
}
