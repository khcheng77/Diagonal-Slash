import * as THREE from 'three';
import { config } from '../config.js';
import { dampFactor, shortestAngle } from '../utils/screenMath.js';
import { heightAt } from '../game/terrain.js';
import { getMonsterGeometry } from './monsterModels.js';
import { AnimatedModel } from './AnimatedModel.js';

const WHITE = new THREE.Color(1, 1, 1);
const BLACK = new THREE.Color(0, 0, 0);
const _tint = new THREE.Color();
const _defTint = new THREE.Color();
const _emissive = new THREE.Color();

export { getMonsterGeometry };

/**
 * 怪物（所有種類與 Boss 共用）。
 * 共通部分：計時器、彼此推擠、貼地、面向玩家、走路彈跳。
 * 行為依種類（config.enemies[type].behavior 或 Boss）分派，
 * fixedUpdate 回傳這一步產生的「事件」交給 Game 處理：
 *   { type: 'melee', damage }                      近戰打中玩家
 *   { type: 'shoot', from: Vector3 }               射出一支箭
 *   { type: 'slamWarn' } / { type: 'slam', x, z, radius, damage }   Boss 重踏預警／落下
 *   { type: 'summon', count }                      Boss 召喚
 *   { type: 'windup' }                             食人魔開始蓄力
 *   { type: 'engage' } / { type: 'disengage' }     區域魔王開戰／脫戰回巢
 */
export class Monster {
  /**
   * @param {{flash: THREE.Material, windup: THREE.Material}} sharedMaterials
   * @param {Map<string, object>|null} models 動畫模型（loadMonsterAssets 的結果）；沒有就用方塊模型
   */
  constructor(sharedMaterials, models = null) {
    this.materials = sharedMaterials;
    this.models = models;
    this.material = null; // 依種類／精英在 spawn 時指定
    this.blockMesh = new THREE.Mesh(getMonsterGeometry('goblin'), sharedMaterials.flash);
    this.blockMesh.name = 'monster';
    /** 放進場景的物件：方塊模型是 blockMesh，動畫模型是 anim.root */
    this.mesh = this.blockMesh;
    /** @type {AnimatedModel|null} */
    this.anim = null;
    /** 物件區域座標的包圍盒（斬擊判定與切割平面用） */
    this.localBox = this.blockMesh.geometry.boundingBox;
    this.attackAnim = 0; // 近戰動作剩餘時間
    this.hitAnim = 0;

    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.type = 'goblin';
    this.def = config.enemies.goblin;
    this.isBoss = false; // Boss 與區域魔王（重踏＋召喚的行為）
    /** 區域魔王的巢穴 { x, z, type, village }；一般怪物與 Boss 為 null */
    this.lair = null;
    /** @type {{x:number, z:number}|null} 繞路點（MonsterSpawner 依牆的狀態設定） */
    this.waypoint = null;
    this.engaged = true; // 區域魔王：是否已開戰
    this.provoked = false; // 區域魔王：沒開戰時被砍到
    this.elite = false;
    this.hp = 0;
    this.maxHp = 0;
    this.size = 1; // 體型倍率
    this.speed = 0;
    this.damage = 0;
    this.xp = 0;
    this.alive = false;
    this.spawnTimer = 0;
    this.attackTimer = 0;
    this.flashTimer = 0;
    this.windupTimer = 0; // > 0：蓄力中（發紅光、不移動）
    this.summonTimer = 0;
    this.strafeDir = 1;
    this.age = 0;
    this.bobPhase = 0;
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {object} opts
   * @param {string} opts.type 敵人種類（config.enemies 的鍵）或 'boss'
   * @param {THREE.Material} opts.material
   * @param {number} opts.hp 血量（已含等級成長；精英倍率在這裡套用）
   * @param {boolean} [opts.elite]
   * @param {object} [opts.def] 數值定義（區域魔王用；預設依種類取 config）
   * @param {object} [opts.lair] 區域魔王的巢穴
   */
  spawn(x, z, { type, material, hp, elite = false, def = null, lair = null, boss = false }) {
    const m = config.monster;
    const e = config.elite;
    this.type = type;
    this.lair = lair;
    this.squad = null; // 弓箭手部隊（ArcherSquads 設定）
    this.quest = null; // 公會任務的怪物（QuestSystem 設定：不佔名額、不會被回收）
    this.questTarget = null; // 一定要打的目標（護送任務的伏兵 → 商隊）
    this.horde = null; // 中央大魔王的護衛（指向大魔王的戰場）
    this.isLeader = false; // 任務的大軍統領（MonsterSpawner.spawnLeader 設定；物件池重用時要清掉）
    this.goldFactor = null; // 特別的金幣倍率（王國之心的追兵）
    this.royalRole = null; // 王國之心：'chase'（追兵）或 'ambush'（埋伏）
    this.guardSpot = null; // 護衛的崗位
    this.holdSpot = null; // 守在這裡（只走過去、不攻擊），QuestSystem 決定何時放開（王國之心終點前的守衛）
    this.waypoint = null;
    this.routeTimer = 0;
    this.engaged = !lair;
    this.provoked = false;
    this.isBoss = type === 'boss' || !!lair || boss; // boss：任務的大軍統領（Boss 行為，但不是排程 Boss）
    this.def = def ?? (type === 'boss' ? config.boss : config.enemies[type]);
    this.elite = elite && !this.isBoss;
    const entry = this.models?.get(type);
    if (entry) {
      if (!this.anim || this.anim.type !== type) {
        this.anim?.material.dispose();
        this.anim = new AnimatedModel(entry);
      }
      this.mesh = this.anim.root;
      this.localBox = entry.box;
    } else {
      this.anim = null;
      this.mesh = this.blockMesh;
      this.mesh.geometry = getMonsterGeometry(lair || boss ? 'boss' : type); // 方塊版區域魔王、大軍統領沿用 Boss 外型
      this.localBox = this.mesh.geometry.boundingBox;
    }
    this.attackAnim = 0;
    this.hitAnim = 0;

    this.position.set(x, heightAt(x, z), z);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.material = material;
    this.size = (this.def.scale ?? 1) * (this.elite ? e.scale : 1);
    this.maxHp = hp * (this.elite ? e.hpMultiplier : 1);
    this.hp = this.maxHp;
    this.speed = this.def.speed * (this.elite ? e.speedMultiplier : 1);
    this.damage = (this.isBoss ? this.def.slamDamage : this.def.damage) * (this.elite ? e.damageMultiplier : 1);
    this.xp = this.isBoss ? 0 : m.xp * this.def.xpMultiplier * (this.elite ? e.xpMultiplier : 1); // Boss 經驗另計
    this.mesh.scale.setScalar(this.size);
    this.alive = true;
    this.spawnTimer = m.spawnRiseTime * (this.isBoss ? 2.5 : 1);
    this.attackTimer = (this.def.attackCooldown ?? this.def.slamCooldown ?? 1) * 0.5;
    this.flashTimer = 0;
    this.windupTimer = 0;
    this.summonTimer = this.isBoss ? this.def.summonInterval * 0.5 : 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.age = Math.random() * 10;
    this.bobPhase = Math.random() * Math.PI * 2;
    if (!this.anim) this.mesh.material = this.material;
    this.mesh.visible = true;
  }

  /** 尚在從地面升起 */
  get rising() {
    return this.spawnTimer > 0;
  }

  /** 接觸距離（隨體型放大） */
  get contact() {
    return (this.def.contactDistance ?? 1.1) * this.size;
  }

  /**
   * @param {number} dt
   * @param {import('./Player.js').Player} player
   * @param {Monster[]} others
   * @returns {object|null} 這一步產生的事件
   */
  fixedUpdate(dt, player, others) {
    const m = config.monster;
    this.prevPosition.copy(this.position);
    this.prevYaw = this.yaw;
    this.age += dt;
    this.spawnTimer = Math.max(0, this.spawnTimer - dt);
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    this.hitAnim = Math.max(0, this.hitAnim - dt);

    const dx = player.position.x - this.position.x;
    const dz = player.position.z - this.position.z;
    const raw = Math.hypot(dx, dz) || 0.0001;
    const ux = dx / raw;
    const uz = dz / raw;
    // 體型大的目標（護送任務的商隊）：距離從它的外緣算起
    const dist = Math.max(0.0001, raw - (player.bodyRadius ?? 0));

    // ---- 行為：決定期望速度與事件 ----
    let wantX = 0;
    let wantZ = 0;
    let event = null;
    // 繞路點（村莊的牆擋住時去缺口，或在牆外等）：往那裡走，不攻擊
    let bx = ux;
    let bz = uz;
    let bdist = dist;
    if (this.waypoint) {
      const wx = this.waypoint.x - this.position.x;
      const wz = this.waypoint.z - this.position.z;
      const wd = Math.hypot(wx, wz);
      bdist = Infinity;
      bx = wd > 0.6 ? wx / wd : 0;
      bz = wd > 0.6 ? wz / wd : 0;
    }
    if (!this.rising) {
      const r = this.behave(dt, bdist, bx, bz, player);
      wantX = r.wantX;
      wantZ = r.wantZ;
      event = r.event;
    }

    // ---- 與其他怪物分開 ----
    for (const o of others) {
      if (o === this || !o.alive) continue;
      const minSep = m.radius * (this.size + o.size);
      const ox = this.position.x - o.position.x;
      const oz = this.position.z - o.position.z;
      const d = Math.hypot(ox, oz);
      if (d > 0 && d < minSep) {
        // 體型大的比較推不動
        const push = ((minSep - d) / minSep) * m.separationStrength * (o.size / this.size);
        wantX += (ox / d) * push;
        wantZ += (oz / d) * push;
      }
    }

    // ---- 移動（速度平滑逼近，被擊退時會自然恢復） ----
    const k = dampFactor(8, dt);
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // 不與玩家重疊
    const pdx = this.position.x - player.position.x;
    const pdz = this.position.z - player.position.z;
    const pd = Math.hypot(pdx, pdz);
    const minPlayer = this.contact * 0.8 + (player.bodyRadius ?? 0);
    if (pd > 0 && pd < minPlayer) {
      this.position.x = player.position.x + (pdx / pd) * minPlayer;
      this.position.z = player.position.z + (pdz / pd) * minPlayer;
    }
    this.position.y = heightAt(this.position.x, this.position.z);

    // 面向玩家；脫戰回巢的區域魔王面向移動方向
    const homing = this.lair && !this.engaged && Math.hypot(this.velocity.x, this.velocity.z) > 0.3;
    const faceYaw = homing ? Math.atan2(this.velocity.x, this.velocity.z) : Math.atan2(dx, dz);
    this.yaw += shortestAngle(this.yaw, faceYaw) * dampFactor(m.turnSpeed, dt);
    this.bobPhase += Math.hypot(this.velocity.x, this.velocity.z) * dt * m.bobSpeed * 0.4;
    return event;
  }

  /** 依種類分派行為；回傳 { wantX, wantZ, event } */
  behave(dt, dist, ux, uz, player) {
    if (this.isBoss) return this._boss(dt, dist, ux, uz, player);
    switch (this.def.behavior) {
      case 'zigzag':
        return this._zigzag(dist, ux, uz);
      case 'ranged':
        return this._ranged(dt, dist, ux, uz);
      case 'windup':
        return this._windup(dt, dist, ux, uz);
      default:
        return this._chase(dist, ux, uz);
    }
  }

  _melee() {
    if (this.attackTimer > 0) return null;
    this.attackTimer = this.def.attackCooldown;
    this.attackAnim = config.monsterModels.attackAnimTime;
    return { type: 'melee', damage: this.damage };
  }

  /** 直接追，接觸就攻擊 */
  _chase(dist, ux, uz) {
    const contact = this.contact;
    const moving = dist > contact * 0.9;
    return {
      wantX: moving ? ux * this.speed : 0,
      wantZ: moving ? uz * this.speed : 0,
      event: dist <= contact ? this._melee() : null,
    };
  }

  /** 蛇行衝刺：前進方向左右擺動，接近後直接撲上來 */
  _zigzag(dist, ux, uz) {
    const contact = this.contact;
    if (dist < 3) return this._chase(dist, ux, uz);
    const a = Math.sin(this.age * this.def.zigzagFrequency * Math.PI) * this.def.zigzagAngle;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return {
      wantX: (ux * c - uz * s) * this.speed,
      wantZ: (ux * s + uz * c) * this.speed,
      event: dist <= contact ? this._melee() : null,
    };
  }

  /** 弓手：保持距離、繞圈，拉弓（發光）後射箭 */
  _ranged(dt, dist, ux, uz) {
    const d = this.def;
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        this.windupTimer = 0;
        this.attackTimer = d.shootCooldown;
        const from = this.position.clone();
        from.y += 1.2 * this.size;
        return { wantX: 0, wantZ: 0, event: { type: 'shoot', from } };
      }
      return { wantX: 0, wantZ: 0, event: null };
    }
    let wantX = 0;
    let wantZ = 0;
    if (dist > d.keepMax) {
      wantX = ux * this.speed;
      wantZ = uz * this.speed;
    } else if (dist < d.keepMin) {
      wantX = -ux * this.speed;
      wantZ = -uz * this.speed;
    } else {
      // 側移繞圈，偶爾換方向
      if (Math.random() < dt * 0.3) this.strafeDir *= -1;
      wantX = -uz * this.speed * 0.6 * this.strafeDir;
      wantZ = ux * this.speed * 0.6 * this.strafeDir;
    }
    if (dist <= d.shootRange && this.attackTimer === 0) this.windupTimer = d.drawTime;
    return { wantX, wantZ, event: null };
  }

  /** 食人魔：近身後停下蓄力（發紅光），結束時玩家還在範圍內才打中 */
  _windup(dt, dist, ux, uz) {
    const d = this.def;
    const contact = this.contact;
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        this.windupTimer = 0;
        this.attackTimer = d.attackCooldown;
        const hit = dist <= contact * d.reachMultiplier;
        this.attackAnim = config.monsterModels.attackAnimTime;
        return { wantX: 0, wantZ: 0, event: hit ? { type: 'melee', damage: this.damage } : null };
      }
      return { wantX: 0, wantZ: 0, event: null };
    }
    const moving = dist > contact * 0.9;
    let event = null;
    if (dist <= contact && this.attackTimer === 0) {
      this.windupTimer = d.windupTime;
      event = { type: 'windup' };
    }
    return { wantX: moving ? ux * this.speed : 0, wantZ: moving ? uz * this.speed : 0, event };
  }

  /** Boss：靠近後蓄力重踏（地面出現警示圈），並定時召喚小兵 */
  _boss(dt, dist, ux, uz, target) {
    const b = this.def;
    if (this.lair && !this.windupTimer) {
      const r = this._lairBehavior(dt, target);
      if (r) return r;
    }
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        this.windupTimer = 0;
        this.attackTimer = b.slamCooldown;
        this.attackAnim = config.monsterModels.attackAnimTime;
        return {
          wantX: 0,
          wantZ: 0,
          event: { type: 'slam', x: this.position.x, z: this.position.z, radius: b.slamRadius, damage: this.damage },
        };
      }
      return { wantX: 0, wantZ: 0, event: null };
    }
    this.summonTimer -= dt;
    if (this.summonTimer <= 0) {
      this.summonTimer = b.summonInterval;
      return { wantX: 0, wantZ: 0, event: { type: 'summon', count: b.summonCount } };
    }
    if (dist <= b.slamRange && this.attackTimer === 0) {
      this.windupTimer = b.slamWindup;
      return { wantX: 0, wantZ: 0, event: { type: 'slamWarn' } };
    }
    const moving = dist > this.contact;
    return { wantX: moving ? ux * this.speed : 0, wantZ: moving ? uz * this.speed : 0, event: null };
  }

  /**
   * 區域魔王：守在巢穴。目標進入 aggroRadius（或被砍）才開戰；
   * 目標離巢穴超過 leashRadius 就脫戰，走回巢穴並慢慢回血。
   * 回傳 null 表示照一般 Boss 行為（開戰中）。
   */
  _lairBehavior(dt, target) {
    const a = config.areaBoss;
    const lair = this.lair;
    const aggro = lair.aggroRadius ?? a.aggroRadius; // 中央大魔王的戰場有自己的範圍
    const leash = lair.leashRadius ?? a.leashRadius;
    const fromLair = Math.hypot(target.position.x - lair.x, target.position.z - lair.z);
    if (this.engaged) {
      if (fromLair <= leash) return null;
      this.engaged = false;
      return { wantX: 0, wantZ: 0, event: { type: 'disengage' } };
    }
    if (fromLair < aggro || this.provoked) {
      this.engaged = true;
      this.provoked = false;
      this.attackTimer = Math.max(this.attackTimer, this.def.slamCooldown * 0.3);
      this.summonTimer = this.def.summonInterval * 0.5;
      return { wantX: 0, wantZ: 0, event: { type: 'engage' } };
    }
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * (lair.regenPerSecond ?? a.regenPerSecond) * dt);
    const hx = this.lair.x - this.position.x;
    const hz = this.lair.z - this.position.z;
    const home = Math.hypot(hx, hz);
    if (home < 1) return { wantX: 0, wantZ: 0, event: null };
    return { wantX: (hx / home) * this.speed, wantZ: (hz / home) * this.speed, event: null };
  }

  /** 從某點往外擊退 */
  knockback(fromX, fromZ, speed) {
    const dx = this.position.x - fromX;
    const dz = this.position.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    this.velocity.x = (dx / len) * speed;
    this.velocity.z = (dz / len) * speed;
  }

  /** 受到斬擊；回傳是否死亡。沒死時閃白並後退（體型越大退越少）。 */
  hit(damage, fromX, fromZ) {
    this.hp -= damage;
    if (this.lair && !this.engaged) this.provoked = true;
    // 打到大魔王的護衛：大魔王（與整支大軍）開戰
    const king = this.horde?.monster;
    if (king && !king.engaged) king.provoked = true;
    if (this.hp > 0) {
      const m = config.monster;
      this.flashTimer = m.hitFlashTime;
      this.hitAnim = config.monsterModels.hitAnimTime;
      this.knockback(fromX, fromZ, m.hitKnockback / (this.size * this.size));
    }
    return this.hp <= 0;
  }

  render(alpha) {
    const m = config.monster;
    this.mesh.position.lerpVectors(this.prevPosition, this.position, alpha);
    // 升起動畫
    const rise = this.spawnTimer / (m.spawnRiseTime * (this.isBoss ? 2.5 : 1));
    this.mesh.position.y += -rise * 1.8 * this.size + Math.abs(Math.sin(this.bobPhase)) * m.bobHeight * this.size;
    this.mesh.rotation.y = this.prevYaw + shortestAngle(this.prevYaw, this.yaw) * alpha;
    // 蓄力時閃爍紅光；被砍時閃白
    const windupGlow = this.windupTimer > 0 && Math.sin(this.age * 30) > -0.3;
    if (this.anim) {
      const mm = config.monsterModels;
      _tint.copy(this.elite ? this.material.color : this.def.tint ? _defTint.set(this.def.tint) : WHITE);
      if (this.flashTimer > 0) this.anim.setLook(_tint, WHITE, mm.flashIntensity);
      else if (windupGlow) this.anim.setLook(_tint, _emissive.set(m.windupColor), mm.windupIntensity);
      else this.anim.setLook(_tint, BLACK, 0);
      return;
    }
    let mat = this.material;
    if (windupGlow) mat = this.materials.windup;
    if (this.flashTimer > 0) mat = this.materials.flash;
    this.mesh.material = mat;
  }

  /** 依狀態選擇動作並推進動畫（只有動畫模型；dt 為實際經過時間，命中停頓時傳 0） */
  animate(dt) {
    if (!this.anim) return;
    const mm = config.monsterModels;
    const c = mm.clips;
    const speed = Math.hypot(this.velocity.x, this.velocity.z) / this.size;
    if (this.hitAnim > 0) this.anim.play(c.hit);
    else if (this.windupTimer > 0) this.anim.play(this.def.behavior === 'windup' ? c.attack : c.aim, this.def.behavior === 'windup' ? 0.6 : 1);
    else if (this.attackAnim > 0) this.anim.play(c.attack);
    else if (this.rising || speed < 0.3) this.anim.play(c.idle);
    else if (speed > mm.runThreshold) this.anim.play(c.run, speed / mm.runReferenceSpeed);
    else this.anim.play(c.walk, speed / mm.walkReferenceSpeed);
    this.anim.update(dt);
  }
}
