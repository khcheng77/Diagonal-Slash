import * as THREE from 'three';
import { config } from '../config.js';
import { crossesWater, inWater } from '../game/waterways.js';

const NEVER = () => false;
import { Companion } from '../entities/Companion.js';
import { heightAt } from '../game/terrain.js';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * 同伴系統：雇用／升級、AI（待命、索敵、攻擊）、巫師火球、神官治療、勇者光環。
 *
 * 職業行為
 * - 大劍戰士：衝向目標，橫掃前方扇形範圍內所有敵人
 * - 盜賊：快速連刺單一目標，優先攻擊弓手
 * - 巫師：留在玩家身邊，朝範圍內的敵人丟火球，命中後範圍爆炸
 * - 神官：留在玩家身邊，持續回血並定時大量治療
 * - 勇者：強力近戰；在場時玩家斬擊傷害提高
 *
 * 同伴有血量：怪物、箭、Boss 重踏都打得到；血量歸零就倒下（等級保留），回冒險者公會付費復活。
 * 造成的擊殺透過 combat.damageMonster 處理（一樣會一刀兩段，經驗與金幣歸玩家）。
 */
export class CompanionSystem {
  /**
   * @param {object} deps
   * @param {THREE.Scene} deps.scene
   * @param {import('../entities/Player.js').Player} deps.player
   * @param {import('./MonsterSpawner.js').MonsterSpawner} deps.spawner
   * @param {import('./CombatSystem.js').CombatSystem} deps.combat
   * @param {import('./Progression.js').Progression} deps.progression
   * @param {import('./DustParticles.js').DustParticles} deps.dust
   * @param {import('./Audio.js').Sfx} deps.sfx
   */
  constructor({ scene, player, spawner, combat, progression, dust, sfx, onDowned, models = null }) {
    /** @type {(ax:number, az:number, bx:number, bz:number, who:string) => boolean} 村莊的牆是否擋住（Game 注入） */
    /** @type {import('./ShotEffects.js').ShotEffects | null} 火球特效（Game 注入） */
    this.vfx = null;
    /** @type {import('./HealSigilFx.js').HealSigilFx | null} 神官大量治療的地面法陣（Game 注入） */
    this.sigils = null;
    this.wallBlocks = NEVER;
    Object.assign(this, { scene, player, spawner, combat, progression, dust, sfx, onDowned });
    /** 動畫模型（characterAssets）；沒有就用方塊模型 */
    this.models = models;
    /** @type {Map<string, Companion>} */
    this.members = new Map();
    this.healTimer = 0;
    this._createFireballs();
    this._createHealRing();
  }

  // ---------- 雇用與升級 ----------

  levelOf(kind) {
    return this.members.get(kind)?.level ?? 0;
  }

  /** 還站著的同伴（怪物的攻擊目標候選） */
  get alive() {
    return [...this.members.values()].filter((m) => m.alive);
  }

  isDowned(kind) {
    return !!this.members.get(kind)?.downed;
  }

  /** 復活價格 */
  revivePriceOf(kind) {
    const c = config.companions;
    return Math.round(c.types[kind].price * c.reviveCostFactor * this.levelOf(kind));
  }

  /** 雇用（等級 0 → 1）或升級的價格；已滿級回傳 null */
  priceOf(kind) {
    const c = config.companions;
    const lv = this.levelOf(kind);
    if (lv >= c.maxLevel) return null;
    const base = c.types[kind].price;
    return lv === 0 ? base : Math.round(base * c.upgradeCostFactor * lv);
  }

  /** 雇用或升級一級 */
  hireOrUpgrade(kind) {
    const member = this.members.get(kind);
    if (member) {
      member.level = Math.min(member.level + 1, config.companions.maxLevel);
      member.hp = member.maxHp; // 升級順便補滿
      return member.level;
    }
    this._add(kind, 1);
    return 1;
  }

  /** 讀檔時直接設定成員、等級與倒下狀態 */
  restore(levels, downed = []) {
    for (const [kind, lv] of Object.entries(levels)) {
      if (this.members.has(kind)) continue;
      this._add(kind, lv, false);
      if (downed.includes(kind)) this._setDowned(this.members.get(kind), true);
    }
  }

  /** 存檔用：{ 職業: 等級 } */
  get levels() {
    return Object.fromEntries([...this.members].map(([k, m]) => [k, m.level]));
  }

  /** 存檔用：倒下中的職業 */
  get downedKinds() {
    return [...this.members.values()].filter((m) => m.downed).map((m) => m.kind);
  }

  /** 在冒險者公會復活：回滿血，出現在玩家身邊 */
  revive(kind) {
    const m = this.members.get(kind);
    if (!m?.downed) return false;
    m.downed = false;
    m.downTimer = 0;
    m.hp = m.maxHp;
    m.target = null;
    const h = this._home(m);
    m.placeAt(h.x, h.z);
    if (!m.object.parent) this.scene.add(m.object);
    this.dust.burst(m.position.x, m.position.y + 0.3, m.position.z, 0.6, 14, 0.6);
    return true;
  }

  /** 全部站著的同伴瞬間回到玩家身邊（玩家在公會醒來時） */
  regroup() {
    for (const m of this.alive) {
      const h = this._home(m);
      m.target = null;
      m.velocity.set(0, 0, 0);
      m.placeAt(h.x, h.z);
    }
  }

  /** 解散（在冒險者公會）：離開隊伍，等級不保留；之後要重新雇用（從 Lv1 開始） */
  release(kind) {
    const m = this.members.get(kind);
    if (!m) return false;
    if (m.object.parent) this.scene.remove(m.object);
    this.dust.burst(m.position.x, m.position.y + 0.3, m.position.z, 0.6, 12, 0.6);
    this.members.delete(kind);
    return true;
  }

  /** 受到傷害；回傳是否真的扣血 */
  hurt(m, damage, fromX, fromZ, extraKnockback = 0) {
    if (!m || m.downed) return false;
    m.hp = Math.max(0, m.hp - damage);
    m.flashTimer = config.companions.hurtFlashTime;
    const dx = m.position.x - fromX;
    const dz = m.position.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const push = 4 + extraKnockback;
    m.velocity.x += (dx / len) * push;
    m.velocity.z += (dz / len) * push;
    this.sfx.play('hit');
    if (m.hp <= 0) this._setDowned(m, false);
    return true;
  }

  /** 餓肚子扣血（不擊退、不播音效）；扣到 0 就倒下 */
  starve(m, amount) {
    if (!m || m.downed) return;
    m.hp = Math.max(0, m.hp - amount);
    if (m.hp <= 0) this._setDowned(m, false);
  }

  /** 全部回滿血（玩家升級時） */
  healAll() {
    for (const m of this.alive) m.hp = m.maxHp;
  }

  _setDowned(m, silent) {
    m.downed = true;
    m.hp = 0;
    m.target = null;
    m.velocity.set(0, 0, 0);
    if (silent) {
      // 讀檔時已經倒下：不顯示倒地動畫
      m.downTimer = Infinity;
      this.scene.remove(m.object);
      return;
    }
    m.downTimer = 0;
    this.dust.burst(m.position.x, m.position.y + 0.2, m.position.z, 0.8, 16, 0.6);
    this.sfx.play('down');
    this.onDowned?.(m);
  }

  _add(kind, level, effect = true) {
    const slot = Object.keys(config.companions.types).indexOf(kind);
    const role = config.characterModels.companions[kind];
    const m = new Companion(kind, level, slot, this.models?.get(role.file) ?? null);
    const home = this._home(m);
    m.placeAt(home.x, home.z);
    this.members.set(kind, m);
    this.scene.add(m.object);
    if (effect) this.dust.burst(m.position.x, m.position.y + 0.3, m.position.z, 0.6, 14, 0.6);
  }

  /** 傳回玩家身邊（待命位置在河裡或隔著河時，直接放在玩家腳邊） */
  _placeNearPlayer(m) {
    const p = this.player.position;
    const h = this._home(m);
    if (inWater(h.x, h.z, 0.5) || crossesWater(p.x, p.z, h.x, h.z) || this.wallBlocks(p.x, p.z, h.x, h.z, 'ally')) m.placeAt(p.x, p.z);
    else m.placeAt(h.x, h.z);
    m.target = null;
  }

  /** 待命位置：圍繞在玩家身後的半圈 */
  _home(m) {
    const n = Object.keys(config.companions.types).length;
    const a = Math.PI * (0.15 + (0.7 * m.slot) / Math.max(1, n - 1)); // 畫面下方（玩家身後）的半圈
    const d = config.companions.followDistance;
    return { x: this.player.position.x + Math.cos(a) * d, z: this.player.position.z + Math.sin(a) * d };
  }

  // ---------- 數值 ----------

  /** 同伴的攻擊力：跟著玩家的斬擊傷害成長 */
  damageOf(m) {
    return this.progression.slashStats().damage * m.def.damageRatio * m.levelMultiplier;
  }

  /** 玩家斬擊傷害倍率（勇者光環） */
  playerDamageMultiplier() {
    const hero = this.members.get('hero');
    return hero ? 1 + hero.def.auraDamage * hero.levelMultiplier : 1;
  }

  // ---------- 更新 ----------

  fixedUpdate(dt, resolveCircle) {
    const c = config.companions;
    const p = this.player.position;
    for (const m of this.members.values()) {
      if (m.downed) {
        // 倒下：躺一陣子後從場景移除（等級保留，回冒險者公會復活）
        m.downTimer += dt;
        if (m.downTimer > c.downedLingerTime && m.object.parent) this.scene.remove(m.object);
        continue;
      }
      m.beginStep(dt);
      const toPlayer = Math.hypot(m.position.x - p.x, m.position.z - p.z);
      // 太遠，或被河隔開（河過不去，同伴不會自己找橋）：傳回玩家身邊
      m.waterCheck = (m.waterCheck ?? 0) - dt;
      let across = false;
      if (m.waterCheck <= 0 && toPlayer > c.followDistance * 2) {
        m.waterCheck = c.waterCheckInterval;
        across = crossesWater(m.position.x, m.position.z, p.x, p.z) || this.wallBlocks(m.position.x, m.position.z, p.x, p.z, 'ally');
      }
      if (toPlayer > c.teleportDistance || across) {
        this._placeNearPlayer(m);
        continue;
      }
      switch (m.kind) {
        case 'wizard':
          this._wizard(dt, m);
          break;
        case 'priest':
          this._priest(dt, m);
          break;
        default:
          this._melee(dt, m, toPlayer);
      }
      resolveCircle(m.position, 0.4, m.prevPosition);
      m.endStep(dt);
    }
    this._updateFireballs(dt);
    this._updateHealRing(dt);
  }

  /** 以玩家為中心、aggroRange 內最近的敵人；prefer 為優先的種類 */
  _findTarget(from, range, prefer = null) {
    const p = this.player.position;
    const aggro = config.companions.aggroRange;
    let best = null;
    let bestScore = Infinity;
    for (const mon of this.spawner.monsters) {
      if (!mon.alive || mon.rising) continue;
      if (Math.hypot(mon.position.x - p.x, mon.position.z - p.z) > aggro) continue;
      const d = Math.hypot(mon.position.x - from.x, mon.position.z - from.z);
      if (d > range) continue;
      if (crossesWater(from.x, from.z, mon.position.x, mon.position.z)) continue; // 隔著河打不到
      if (this.wallBlocks(from.x, from.z, mon.position.x, mon.position.z, 'attack')) continue; // 隔著牆打不到
      const score = d - (prefer && mon.type === prefer ? 100 : 0);
      if (score < bestScore) {
        best = mon;
        bestScore = score;
      }
    }
    return best;
  }

  _returnHome(dt, m) {
    const h = this._home(m);
    m.moveToward(dt, h.x, h.z, 0.4);
  }

  /** 大劍戰士、盜賊、勇者：衝過去近戰 */
  _melee(dt, m, toPlayer) {
    const c = config.companions;
    if (toPlayer > c.leashDistance) m.target = null;
    else if (!m.target || !m.target.alive) m.target = this._findTarget(m.position, c.aggroRange * 1.5, m.kind === 'rogue' ? 'archer' : null);
    const t = m.target;
    if (!t) return this._returnHome(dt, m);

    const reach = m.def.attackRange + t.size * 0.4;
    const dist = m.moveToward(dt, t.position.x, t.position.z, reach * 0.85);
    m.face(dt, t.position.x, t.position.z);
    if (dist > reach || m.cooldown > 0) return;

    m.cooldown = m.def.cooldown;
    m.triggerAttack();
    const damage = this.damageOf(m);
    if (m.kind === 'warrior') {
      // 橫掃：前方扇形範圍內全部；切面接近水平（攔腰斬）
      const fx = Math.sin(m.yaw);
      const fz = Math.cos(m.yaw);
      _n.set(Math.random() * 0.3 - 0.15, 1, Math.random() * 0.3 - 0.15).normalize();
      for (const mon of [...this.spawner.monsters]) {
        if (!mon.alive || mon.rising) continue;
        const dx = mon.position.x - m.position.x;
        const dz = mon.position.z - m.position.z;
        const d = Math.hypot(dx, dz);
        if (d > m.def.cleaveRadius + mon.size * 0.4) continue;
        const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / (d || 1))));
        if (ang > m.def.cleaveAngle / 2 && d > 0.8) continue;
        this.combat.damageMonster(mon, damage, m.position, _n);
      }
      this.sfx.play('cleave');
    } else {
      // 單體：斜斬
      const side = Math.random() < 0.5 ? 1 : -1;
      _n.set(Math.cos(m.yaw) * side, 0.8, -Math.sin(m.yaw) * side).normalize();
      this.combat.damageMonster(t, damage, m.position, _n);
      this.sfx.play(m.kind === 'rogue' ? 'stab' : 'cleave');
    }
  }

  /** 巫師：留在玩家身邊丟火球 */
  _wizard(dt, m) {
    this._returnHome(dt, m);
    const t = this._findTarget(m.position, m.def.attackRange);
    m.target = t;
    if (!t) return;
    m.face(dt, t.position.x, t.position.z);
    if (m.cooldown > 0) return;
    m.cooldown = m.def.cooldown;
    m.triggerAttack();
    _v.copy(t.position);
    _v.y += 1.0 * t.size;
    this._fire(m, _v, this.damageOf(m));
    this.sfx.play('fire');
  }

  /** 神官：留在玩家身邊，幫玩家與還站著的同伴回血 */
  _priest(dt, m) {
    this._returnHome(dt, m);
    m.face(dt, this.player.position.x, this.player.position.z);
    const player = this.player;
    if (player.hp <= 0) return;
    const mult = m.levelMultiplier;
    // 對象：玩家（hp/maxHp）與同伴（hp/maxHp getter）
    const targets = [player, ...this.alive];
    const mote = config.vfx.healMote;
    for (const t of targets) {
      // 持續回血：還沒滿血的人身邊偶爾冒出綠色光點
      if (t.hp < t.maxHp && this.vfx && Math.random() < mote.perSecond * dt) this.vfx.mote(_v.copy(t.position).setY(t.position.y + 0.6), 'healMote');
      t.hp = Math.min(t.maxHp, t.hp + m.def.regenPerSecond * mult * dt);
    }
    this.healTimer += dt;
    if (this.healTimer >= m.def.healInterval) {
      this.healTimer = 0;
      if (targets.some((t) => t.hp < t.maxHp)) {
        for (const t of targets) t.hp = Math.min(t.maxHp, t.hp + t.maxHp * m.def.healFraction * mult);
        m.triggerAttack();
        this._playHealRing();
        this.sfx.play('heal');
        // 特效：神官連到每個人的治療光束、每個人腳下的療光法陣（HealSigilFx）
        const from = m.position.clone().setY(m.position.y + 1.7);
        for (const t of targets) {
          if (this.vfx && t !== m) this.vfx.burst('healBeam', from, 1, t.position.clone().setY(t.position.y + 1.1));
          this.sigils?.play(t);
        }
      }
    }
  }

  // ---------- 巫師火球 ----------

  _createFireballs() {
    const f = config.companions.fireball;
    const geo = new THREE.IcosahedronGeometry(f.size, 1);
    const mat = new THREE.MeshBasicMaterial({ color: f.color });
    this.fireballs = new THREE.InstancedMesh(geo, mat, f.maxActive);
    this.fireballs.frustumCulled = false;
    for (let i = 0; i < f.maxActive; i++) this.fireballs.setMatrixAt(i, ZERO);
    this.scene.add(this.fireballs);
    this.balls = Array.from({ length: f.maxActive }, () => ({
      alive: false,
      pos: new THREE.Vector3(),
      prev: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      age: 0,
      damage: 0,
    }));
  }

  _fire(m, target, damage) {
    const b = this.balls.find((x) => !x.alive);
    if (!b) return;
    b.alive = true;
    b.age = 0;
    b.damage = damage;
    b.pos.copy(m.position);
    b.pos.y += 1.9;
    b.prev.copy(b.pos);
    b.vel.copy(target).sub(b.pos).normalize().multiplyScalar(m.def.fireballSpeed);
    b.blastRadius = m.def.blastRadius;
    b.from = m.position.clone();
  }

  _updateFireballs(dt) {
    const f = config.companions.fireball;
    for (const b of this.balls) {
      if (!b.alive) continue;
      b.prev.copy(b.pos);
      b.age += dt;
      b.pos.addScaledVector(b.vel, dt);
      let hit = b.age > f.lifetime || b.pos.y < heightAt(b.pos.x, b.pos.z) + 0.1;
      if (!hit) {
        for (const mon of this.spawner.monsters) {
          if (mon.alive && Math.hypot(mon.position.x - b.pos.x, mon.position.z - b.pos.z) < 0.6 * mon.size + 0.3) {
            hit = true;
            break;
          }
        }
      }
      if (hit) this._explode(b);
    }
  }

  _explode(b) {
    b.alive = false;
    this.dust.burst(b.pos.x, b.pos.y, b.pos.z, 0.6, 18, 1.4);
    this.vfx?.burst('explosion', b.pos, b.blastRadius); // 火球爆炸：閃光、衝擊環、火星
    this.sfx.play('blast');
    for (const mon of [...this.spawner.monsters]) {
      if (!mon.alive) continue;
      if (Math.hypot(mon.position.x - b.pos.x, mon.position.z - b.pos.z) > b.blastRadius + mon.size * 0.4) continue;
      _n.set(Math.random() - 0.5, 0.6, Math.random() - 0.5).normalize();
      this.combat.damageMonster(mon, b.damage, b.pos, _n);
    }
  }

  // ---------- 神官治療光環 ----------

  _createHealRing() {
    const geo = new THREE.RingGeometry(0.8, 1, 40);
    geo.rotateX(-Math.PI / 2);
    this.healRing = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: '#7dffa0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.healRing.visible = false;
    this.scene.add(this.healRing);
    this.healT = -1;
  }

  _playHealRing() {
    this.healT = 0;
    this.healRing.visible = true;
  }

  _updateHealRing(dt) {
    if (this.healT < 0) return;
    this.healT += dt;
    const t = this.healT / 0.8;
    if (t >= 1) {
      this.healT = -1;
      this.healRing.visible = false;
      return;
    }
    const p = this.player.position;
    this.healRing.position.set(p.x, p.y + 0.08, p.z);
    this.healRing.scale.setScalar(0.5 + t * 2.5);
    this.healRing.material.opacity = 1 - t;
  }

  // ---------- 繪製 ----------

  /**
   * @param {number} alpha 插值係數
   * @param {number} animDt 動畫推進時間（命中停頓時為 0）
   */
  render(alpha, animDt = 0) {
    for (const m of this.members.values()) {
      if (!m.object.parent) continue;
      m.render(alpha);
      m.animate(animDt);
    }
    const glow = config.vfx.fireGlow;
    this.balls.forEach((b, i) => {
      if (!b.alive) return this.fireballs.setMatrixAt(i, ZERO);
      _v.lerpVectors(b.prev, b.pos, alpha);
      // 火球本體微微脈動、外圍光暈閃爍、身後拖著火焰
      const pulse = 1 + Math.sin(b.age * 40 + i) * 0.12;
      this.fireballs.setMatrixAt(i, _m.makeScale(pulse, pulse, pulse).setPosition(_v.x, _v.y, _v.z));
      if (this.vfx) {
        this.vfx.glow(_v, glow.size * (1 + (Math.random() - 0.5) * glow.flicker), glow.color);
        this.vfx.trail(b, _v, 'fireTrail');
      }
    });
    this.fireballs.instanceMatrix.needsUpdate = true;
  }
}
