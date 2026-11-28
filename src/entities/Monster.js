import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { dampFactor, shortestAngle } from '../utils/screenMath.js';

let sharedGeometry = null;

/**
 * 哥布林外型：多個方塊合併成一個帶頂點色的幾何體。
 * 一隻怪物 = 1 個 mesh = 1 個 draw call，切開時也只需處理一個 mesh。
 */
export function getMonsterGeometry() {
  if (sharedGeometry) return sharedGeometry;
  const c = config.monster.colors;
  const parts = [
    // [寬, 高, 深, x, y, z, 顏色]
    [0.8, 0.8, 0.6, 0, 0.78, 0, c.body], // 軀幹
    [0.62, 0.55, 0.55, 0, 1.45, 0.02, c.head], // 頭
    [0.12, 0.28, 0.08, -0.38, 1.55, 0, c.head], // 耳
    [0.12, 0.28, 0.08, 0.38, 1.55, 0, c.head],
    [0.13, 0.1, 0.05, -0.14, 1.5, 0.3, c.eyes], // 眼
    [0.13, 0.1, 0.05, 0.14, 1.5, 0.3, c.eyes],
    [0.2, 0.62, 0.22, -0.52, 0.82, 0.06, c.body], // 手
    [0.2, 0.62, 0.22, 0.52, 0.82, 0.06, c.body],
    [0.26, 0.4, 0.3, -0.2, 0.2, 0, c.legs], // 腳
    [0.26, 0.4, 0.3, 0.2, 0.2, 0, c.legs],
  ];
  const color = new THREE.Color();
  const geos = parts.map(([w, h, d, x, y, z, hex]) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    color.set(hex);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  });
  sharedGeometry = mergeGeometries(geos);
  sharedGeometry.computeBoundingBox();
  geos.forEach((g) => g.dispose());
  return sharedGeometry;
}

/** 怪物：朝玩家走、彼此推擠、接觸時攻擊。 */
export class Monster {
  constructor(material, flashMaterial) {
    this.material = material;
    this.flashMaterial = flashMaterial;
    this.mesh = new THREE.Mesh(getMonsterGeometry(), material);
    this.mesh.name = 'monster';
    this.mesh.userData.monster = this;

    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.hp = 0;
    this.alive = false;
    this.spawnTimer = 0;
    this.attackTimer = 0;
    this.flashTimer = 0;
    this.bobPhase = 0;
  }

  spawn(x, z) {
    const m = config.monster;
    this.position.set(x, 0, z);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.hp = m.hp;
    this.alive = true;
    this.spawnTimer = m.spawnRiseTime;
    this.attackTimer = m.attackCooldown * 0.5;
    this.flashTimer = 0;
    this.bobPhase = Math.random() * Math.PI * 2;
    this.mesh.material = this.material;
    this.mesh.visible = true;
  }

  /** 尚在從地面升起 */
  get rising() {
    return this.spawnTimer > 0;
  }

  /**
   * @param {number} dt
   * @param {import('./Player.js').Player} player
   * @param {Monster[]} others
   * @returns {boolean} 這一步是否對玩家造成攻擊
   */
  fixedUpdate(dt, player, others) {
    const m = config.monster;
    this.prevPosition.copy(this.position);
    this.prevYaw = this.yaw;
    this.spawnTimer = Math.max(0, this.spawnTimer - dt);
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.flashTimer = Math.max(0, this.flashTimer - dt);

    const dx = player.position.x - this.position.x;
    const dz = player.position.z - this.position.z;
    const dist = Math.hypot(dx, dz) || 0.0001;

    // 期望速度：朝玩家走，接觸距離內停下
    let wantX = 0;
    let wantZ = 0;
    if (!this.rising && dist > m.contactDistance * 0.9) {
      wantX = (dx / dist) * m.moveSpeed;
      wantZ = (dz / dist) * m.moveSpeed;
    }

    // 與其他怪物分開
    const minSep = m.radius * 2;
    for (const o of others) {
      if (o === this || !o.alive) continue;
      const ox = this.position.x - o.position.x;
      const oz = this.position.z - o.position.z;
      const d = Math.hypot(ox, oz);
      if (d > 0 && d < minSep) {
        const push = ((minSep - d) / minSep) * m.separationStrength;
        wantX += (ox / d) * push;
        wantZ += (oz / d) * push;
      }
    }

    // 速度平滑逼近（被擊退時會自然恢復）
    const k = dampFactor(8, dt);
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // 不與玩家重疊
    const pdx = this.position.x - player.position.x;
    const pdz = this.position.z - player.position.z;
    const pd = Math.hypot(pdx, pdz);
    const minPlayer = m.contactDistance * 0.8;
    if (pd > 0 && pd < minPlayer) {
      this.position.x = player.position.x + (pdx / pd) * minPlayer;
      this.position.z = player.position.z + (pdz / pd) * minPlayer;
    }

    // 面向玩家
    const targetYaw = Math.atan2(dx, dz);
    this.yaw += shortestAngle(this.yaw, targetYaw) * dampFactor(m.turnSpeed, dt);
    this.bobPhase += Math.hypot(this.velocity.x, this.velocity.z) * dt * m.bobSpeed * 0.4;

    // 攻擊
    if (!this.rising && dist <= m.contactDistance && this.attackTimer === 0) {
      this.attackTimer = m.attackCooldown;
      return true;
    }
    return false;
  }

  /** 被砍但沒死 */
  hit(damage, fromX, fromZ) {
    this.hp -= damage;
    if (this.hp > 0) {
      const m = config.monster;
      this.flashTimer = m.hitFlashTime;
      const dx = this.position.x - fromX;
      const dz = this.position.z - fromZ;
      const len = Math.hypot(dx, dz) || 1;
      this.velocity.x = (dx / len) * m.hitKnockback;
      this.velocity.z = (dz / len) * m.hitKnockback;
    }
    return this.hp <= 0;
  }

  render(alpha) {
    const m = config.monster;
    this.mesh.position.lerpVectors(this.prevPosition, this.position, alpha);
    // 升起動畫
    const rise = this.spawnTimer / m.spawnRiseTime;
    this.mesh.position.y = -rise * 1.8 + Math.abs(Math.sin(this.bobPhase)) * m.bobHeight;
    this.mesh.rotation.y = this.prevYaw + shortestAngle(this.prevYaw, this.yaw) * alpha;
    this.mesh.material = this.flashTimer > 0 ? this.flashMaterial : this.material;
  }
}
