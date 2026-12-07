import * as THREE from 'three';
import { config } from '../config.js';
import { Monster } from '../entities/Monster.js';
import { heightAt, normalAt } from '../game/terrain.js';

const _up = new THREE.Vector3(0, 1, 0);
const _nrm = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _v3 = new THREE.Vector3();

/** 假影子容量：一般怪上限 + Boss、區域魔王與召喚的小兵 */
const BLOB_EXTRA = 20 + config.demonKing.horde.maxActive + 2; // 圓形陰影的容量：Boss 召喚、大魔王與護衛另外多留
/** 同時顯示的重踏警示圈數量（Boss＋區域魔王） */
const TELEGRAPHS = 3;

/**
 * 管理怪物的生成、更新、回收（物件池），以及：
 * - 依等級挑選敵人種類（權重）與精英
 * - Boss 的生成與召喚、重踏警示圈
 * - 區域魔王：每個巢穴一隻，玩家走近才生成，被擊敗後隔一段時間重新出現
 * - 所有怪物共用的圓形假影子（一個 InstancedMesh，1 個 draw call）
 */
export class MonsterSpawner {
  /**
   * @param {THREE.Scene} scene
   * @param {import('./Progression.js').Progression} progression 依玩家等級決定難度
   * @param {Map<string, object>|null} models 動畫怪物模型；沒有就用方塊模型
   */
  constructor(scene, progression, models = null) {
    this.scene = scene;
    this.progression = progression;
    this.models = models;
    this.monsters = []; // 存活中（含 Boss）
    this.pool = [];
    this.spawnTimer = 0;
    this.boss = null;
    /** 區域魔王的巢穴狀態 */
    this.lairs = config.areaBoss.lairs.map((l) => ({ ...l, monster: null, respawnTimer: 0 }));
    // 中央大魔王的戰場（也是一種巢穴：Monster.lair 指向它）。unlocked：三個區域魔王同時被擊敗後出現，被打倒後關閉
    const k = config.demonKing;
    this.king = {
      x: k.x,
      z: k.z,
      type: 'demonKing',
      isKing: true,
      unlocked: false,
      monster: null,
      reserve: 0, // 還沒上場的護衛
      respawnTimer: 0,
      aggroRadius: k.aggroRadius,
      leashRadius: k.leashRadius,
      regenPerSecond: k.regenPerSecond,
    };
    /** @type {(() => void) | null} 中央大魔王解封時（Game 注入：橫幅、音效） */
    this.onKingUnlocked = null;
    /** @type {((lair: object) => void) | null} 區域魔王被擊敗時（Game 注入：開傳送門） */
    this.onLairDefeated = null;
    /** @type {(x:number, z:number, cx?:number, cz?:number) => boolean} 生成點是否被擋住（建築、樹、石頭、河），或與參考點 (cx, cz) 隔著河 */
    this.isBlocked = () => false;

    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.eliteMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, color: config.elite.tint });
    this.sharedMaterials = {
      flash: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0.9 }),
      windup: new THREE.MeshLambertMaterial({
        vertexColors: true,
        emissive: config.monster.windupColor,
        emissiveIntensity: 0.8,
      }),
    };
    this.flashMaterial = this.sharedMaterials.flash;

    this.blobs = this._createBlobShadows();
    scene.add(this.blobs);
    this.telegraphs = Array.from({ length: TELEGRAPHS }, () => this._createTelegraph());
    this.telegraphs.forEach((t) => scene.add(t));
    this.telegraph = this.telegraphs[0]; // shader 預熱用
    this._m4 = new THREE.Matrix4();
  }

  /** 所有會用到的材質（啟動時預編譯 shader 用） */
  get allMaterials() {
    return [this.material, this.eliteMaterial, this.sharedMaterials.flash, this.sharedMaterials.windup];
  }

  _createBlobShadows() {
    const m = config.monster;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const geo = new THREE.PlaneGeometry(m.blobShadowRadius * 2, m.blobShadowRadius * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      opacity: m.blobShadowOpacity,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, m.maxAliveCap + BLOB_EXTRA);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.name = 'monster-blob-shadows';
    return mesh;
  }

  /** Boss 重踏的地面警示圈（半徑 1，依實際半徑縮放） */
  _createTelegraph() {
    const geo = new THREE.RingGeometry(0.9, 1, 48);
    geo.rotateX(-Math.PI / 2);
    const fill = new THREE.CircleGeometry(0.9, 48);
    fill.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: config.boss.telegraphColor,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(geo, mat);
    const inner = new THREE.Mesh(fill, mat.clone());
    ring.add(inner);
    ring.visible = false;
    ring.renderOrder = 1;
    ring.userData.inner = inner;
    return ring;
  }

  /** 依權重挑選目前等級可出現的種類 */
  _pickType() {
    const level = this.progression.level;
    const entries = Object.entries(config.enemies).filter(([, d]) => level >= d.minLevel);
    const total = entries.reduce((s, [, d]) => s + d.weight, 0);
    let r = Math.random() * total;
    for (const [type, d] of entries) {
      r -= d.weight;
      if (r <= 0) return type;
    }
    return entries[0][0];
  }

  /** 在 (cx, cz) 周圍 [min, max] 距離內找一個沒被擋住的生成點；找不到回傳 null（例如玩家在村莊牆內） */
  _findSpot(cx, cz, min, max) {
    const b = config.world.playBounds;
    for (let tries = 0; tries < 8; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = min + Math.random() * (max - min);
      const x = THREE.MathUtils.clamp(cx + Math.cos(angle) * dist, -b, b);
      const z = THREE.MathUtils.clamp(cz + Math.sin(angle) * dist, -b, b);
      if (!this.isBlocked(x, z, cx, cz)) return [x, z];
    }
    return null;
  }

  _spawn(type, x, z, { elite = false, hp } = {}) {
    const monster = this.pool.pop() ?? new Monster(this.sharedMaterials, this.models);
    const diff = this.progression.difficulty();
    const def = config.enemies[type];
    monster.spawn(x, z, {
      type,
      material: elite ? this.eliteMaterial : this.material,
      hp: hp ?? diff.monsterHp * def.hpMultiplier,
      elite,
    });
    this.monsters.push(monster);
    this.scene.add(monster.mesh);
    return monster;
  }

  _spawnNear(player) {
    const m = config.monster;
    const diff = this.progression.difficulty();
    const spot = this._findSpot(player.position.x, player.position.z, m.spawnDistanceMin, m.spawnDistanceMax);
    if (!spot) return null; // 附近沒有能生成的地方（在村莊牆內、四周都是河…）
    return this._spawn(this._pickType(), spot[0], spot[1], { elite: Math.random() < diff.eliteChance });
  }

  /** 生成 Boss：出現在玩家前方（鏡頭前方＝畫面上方），一定看得到；附近沒地方（玩家在牆內）回傳 null，稍後再試 */
  spawnBoss(player, forward) {
    if (this.boss) return this.boss;
    const b = config.boss;
    const level = this.progression.level;
    let x = player.position.x + forward.x * b.spawnDistance;
    let z = player.position.z + forward.y * b.spawnDistance;
    if (this.isBlocked(x, z, player.position.x, player.position.z)) {
      const spot = this._findSpot(player.position.x, player.position.z, b.spawnDistance * 0.6, b.spawnDistance);
      if (!spot) return null;
      [x, z] = spot;
    }
    const boss = this.pool.pop() ?? new Monster(this.sharedMaterials, this.models);
    boss.spawn(x, z, { type: 'boss', material: this.material, hp: b.hpBase + b.hpPerLevel * level });
    boss.xp = b.xpBase + b.xpPerLevel * level;
    this.monsters.push(boss);
    this.scene.add(boss.mesh);
    this.boss = boss;
    return boss;
  }

  /** 生成某個巢穴的區域魔王（血量、傷害、經驗依 Boss 數值放大） */
  _spawnAreaBoss(lair) {
    const a = config.areaBoss;
    const b = config.boss;
    const level = this.progression.level;
    const def = {
      ...b,
      name: a.types[lair.type].name,
      scale: a.scale,
      slamDamage: b.slamDamage * a.damageFactor,
    };
    const monster = this.pool.pop() ?? new Monster(this.sharedMaterials, this.models);
    monster.spawn(lair.x, lair.z, {
      type: lair.type,
      material: this.material,
      hp: (b.hpBase + b.hpPerLevel * level) * a.hpFactor,
      def,
      lair,
    });
    monster.xp = (b.xpBase + b.xpPerLevel * level) * a.xpFactor;
    this.monsters.push(monster);
    this.scene.add(monster.mesh);
    lair.monster = monster;
    return monster;
  }

  /** 巢穴：玩家走近才生成，沒開戰且走遠就收起來；被擊敗後倒數重新出現 */
  _updateLairs(dt, player) {
    const a = config.areaBoss;
    for (const lair of this.lairs) {
      lair.respawnTimer = Math.max(0, lair.respawnTimer - dt);
      const d = Math.hypot(player.position.x - lair.x, player.position.z - lair.z);
      const m = lair.monster;
      if (!m && lair.respawnTimer === 0 && d < a.activateDistance) this._spawnAreaBoss(lair);
      else if (m && !m.engaged && d > a.deactivateDistance) this.remove(m);
    }
  }

  /**
   * 任務的大軍統領：Boss 行為（重踏＋召喚），數值以區域魔王為基準（config.quests.leader），一生成就開戰
   * @returns {import('../entities/Monster.js').Monster}
   */
  spawnLeader(x, z) {
    const a = config.areaBoss;
    const b = config.boss;
    const L = config.quests.leader;
    const level = this.progression.level;
    const def = { ...b, name: L.name, scale: L.scale, tint: L.tint, slamDamage: b.slamDamage * a.damageFactor * L.damageFactor };
    const monster = this.pool.pop() ?? new Monster(this.sharedMaterials, this.models);
    monster.spawn(x, z, { type: 'hordeLeader', material: this.material, hp: (b.hpBase + b.hpPerLevel * level) * a.hpFactor * L.hpFactor, def, boss: true });
    monster.xp = (b.xpBase + b.xpPerLevel * level) * a.xpFactor * L.xpFactor;
    monster.isLeader = true;
    this.monsters.push(monster);
    this.scene.add(monster.mesh);
    return monster;
  }

  /**
   * 王國之心的追兵：區域魔王級（血量、重踏傷害與區域魔王相同），跑得比公主快、不召喚小兵
   */
  spawnPursuer(x, z) {
    const a = config.areaBoss;
    const b = config.boss;
    const P = config.quests.royal.pursuers;
    const level = this.progression.level;
    const type = P.types[Math.floor(Math.random() * P.types.length)];
    const def = { ...b, name: a.types[type].name, scale: P.scale, speed: P.speed, summonInterval: 1e9, slamCooldown: P.slamCooldown, slamWindup: P.slamWindup, slamRadius: P.slamRadius, slamDamage: b.slamDamage * a.damageFactor };
    const monster = this.pool.pop() ?? new Monster(this.sharedMaterials, this.models);
    monster.spawn(x, z, { type, material: this.material, hp: (b.hpBase + b.hpPerLevel * level) * a.hpFactor, def, boss: true });
    monster.xp = (b.xpBase + b.xpPerLevel * level) * a.xpFactor * P.rewardFactor;
    monster.goldFactor = a.goldFactor * P.rewardFactor;
    this.monsters.push(monster);
    this.scene.add(monster.mesh);
    return monster;
  }

  /** 生成中央大魔王（數值以區域魔王為基準） */
  _spawnKing() {
    const a = config.areaBoss;
    const b = config.boss;
    const k = config.demonKing;
    const king = this.king;
    const level = this.progression.level;
    const def = {
      ...b,
      name: k.name,
      scale: k.scale,
      tint: k.tint,
      slamRange: k.slamRange,
      slamRadius: k.slamRadius,
      slamDamage: b.slamDamage * a.damageFactor * k.damageFactor,
    };
    const monster = this.pool.pop() ?? new Monster(this.sharedMaterials, this.models);
    monster.spawn(king.x, king.z, {
      type: 'demonKing',
      material: this.material,
      hp: (b.hpBase + b.hpPerLevel * level) * a.hpFactor * k.hpFactor,
      def,
      lair: king,
    });
    monster.xp = (b.xpBase + b.xpPerLevel * level) * a.xpFactor * k.xpFactor;
    this.monsters.push(monster);
    this.scene.add(monster.mesh);
    king.monster = monster;
    king.reserve = k.horde.total;
    return monster;
  }

  /** 中央大魔王：解封後玩家走近才生成（滿血、護衛補滿），走遠就收起來；護衛從後方陸續補上 */
  _updateKing(player) {
    const k = config.demonKing;
    const king = this.king;
    if (!king.unlocked) return;
    const d = Math.hypot(player.position.x - king.x, player.position.z - king.z);
    if (!king.monster) {
      if (d < k.activateDistance) this._spawnKing();
      return;
    }
    if (!king.monster.engaged && d > k.deactivateDistance) {
      this.remove(king.monster);
      return;
    }
    // 補護衛：場上不到 maxActive 隻就從後方補上
    const h = k.horde;
    let active = 0;
    for (const m of this.monsters) if (m.horde === king) active++;
    const diff = this.progression.difficulty();
    for (let i = 0; i < h.spawnPerStep && active < h.maxActive && king.reserve > 0; i++) {
      const spot = this._findSpot(king.x, king.z, h.ringMin, h.ringMax);
      if (!spot) break;
      const type = h.types[Math.floor(Math.random() * h.types.length)];
      const m = this._spawn(type, spot[0], spot[1], { elite: Math.random() < h.eliteChance, hp: diff.monsterHp * config.enemies[type].hpMultiplier });
      m.horde = king;
      m.guardSpot = new THREE.Vector3(spot[0], 0, spot[1]);
      king.reserve--;
      active++;
    }
  }

  /** 護衛還剩幾隻（場上＋後備；Boss 血條用） */
  hordeRemaining() {
    const king = this.king;
    if (!king.monster) return 0;
    return king.reserve + this.monsters.reduce((n, m) => n + (m.horde === king ? 1 : 0), 0);
  }

  /** 開戰中、離玩家最近的區域魔王或中央大魔王（血條與音樂用） */
  engagedAreaBoss(player) {
    let best = null;
    let bestD = Infinity;
    for (const lair of [...this.lairs, this.king]) {
      const m = lair.monster;
      if (!m?.engaged) continue;
      const d = m.position.distanceTo(player.position);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  /** Boss 召喚：在它周圍生成小兵（一般哥布林） */
  summonAround(x, z, count) {
    const diff = this.progression.difficulty();
    const r = config.boss.summonRadius;
    for (let i = 0; i < count; i++) {
      if (this.monsters.length >= config.monster.maxAliveCap + BLOB_EXTRA - 1) break;
      const spot = this._findSpot(x, z, r * 0.6, r);
      if (spot) this._spawn('goblin', spot[0], spot[1], { hp: diff.monsterHp });
    }
  }

  /** 移除（被殺死或太遠），放回物件池。 */
  remove(monster) {
    const i = this.monsters.indexOf(monster);
    // 已經移除過了（例如大魔王收起來時一起收掉的護衛又被刪一次）：不要再放回物件池，否則同一隻會被生成兩次
    if (i < 0) return;
    this.monsters.splice(i, 1);
    if (monster === this.boss) this.boss = null;
    if (monster.lair?.isKing) {
      const king = monster.lair;
      king.monster = null;
      // 被擊敗：關閉戰場，護衛變回一般怪物（會因為太遠被回收）；只是走遠收起來的話，護衛也一起收起來
      if (monster.hp <= 0) king.unlocked = false;
      for (const m of [...this.monsters]) {
        if (m.horde !== king) continue;
        if (monster.hp <= 0) m.horde = null;
        else this.remove(m);
      }
    } else if (monster.lair) {
      monster.lair.monster = null;
      // 被擊敗才倒數重生；只是走遠收起來的話，下次走近立刻出現（滿血）
      if (monster.hp <= 0) {
        monster.lair.respawnTimer = config.areaBoss.respawnTime;
        // 三個區域魔王同時都在倒數中（都被打倒了）→ 中央大魔王出現
        if (!this.king.unlocked && this.lairs.every((l) => l.respawnTimer > 0)) {
          this.king.unlocked = true;
          this.onKingUnlocked?.();
        }
        this.onLairDefeated?.(monster.lair); // 大魔王解封之後才呼叫：傳送門會通往大魔王的戰場
      }
    }
    monster.alive = false;
    this.scene.remove(monster.mesh);
    this.pool.push(monster);
  }

  clear() {
    for (const m of [...this.monsters]) this.remove(m);
    this.spawnTimer = 0;
  }

  /** 開場先生成幾隻 */
  spawnInitial(player) {
    for (let i = 0; i < config.monster.initialCount; i++) this._spawnNear(player);
  }

  /**
   * @param {object[]} allies 還站著的同伴（怪物也可能改打他們）
   * @returns {{monster: Monster, event: object, target: object}[]} 這一步怪物產生的事件與當時的攻擊目標
   */
  fixedUpdate(dt, player, allies = []) {
    const m = config.monster;
    const diff = this.progression.difficulty();
    const engaged = this.boss || this.lairs.some((l) => l.monster?.engaged) || this.king.monster?.engaged;
    const cap = engaged ? Math.floor(diff.maxAlive * config.boss.spawnCapFactor) : diff.maxAlive;
    this._updateLairs(dt, player);
    this._updateKing(player);
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = diff.spawnInterval;
      const regular = this.monsters.reduce((n, m) => n + (m.lair || m.squad || m.quest || m.horde ? 0 : 1), 0); // 巢穴魔王、弓箭手部隊、任務怪物、大魔王的護衛不佔名額
      if (regular < cap) this._spawnNear(player);
    }

    const events = [];
    for (const monster of [...this.monsters]) {
      const target = this._chooseTarget(monster, player, allies);
      // 大魔王的護衛：大魔王還沒開戰時守在自己的崗位（有 waypoint 時只走過去、不攻擊）
      const guarding = monster.horde && !monster.horde.monster?.engaged;
      // 目標在村莊牆的另一側：繞去缺口，沒有缺口就在牆外等（route 由 Game 注入）
      monster.routeTimer = (monster.routeTimer ?? 0) - dt;
      if (monster.routeTimer <= 0) {
        monster.routeTimer = config.walls.waypointInterval;
        monster.waypoint = this.route?.(monster, target) ?? null;
      }
      if (guarding) monster.waypoint = monster.guardSpot;
      if (monster.holdSpot) monster.waypoint = monster.holdSpot;
      const event = monster.fixedUpdate(dt, target, this.monsters);
      if (event) events.push({ monster, event, target });
      // 太遠就回收；弓箭手部隊用自己的（較遠的）距離
      const limit = monster.squad ? config.archerSquad.despawnDistance : m.despawnDistance;
      const far = monster.position.distanceTo(player.position) > limit;
      if (far && !monster.isBoss && !monster.quest && !monster.horde) this.remove(monster);
    }
    return events;
  }

  /** 預設打玩家；有同伴（或護送的商隊）明顯比玩家近時改打它 */
  _chooseTarget(monster, player, allies) {
    if (monster.questTarget?.alive) return monster.questTarget; // 護送任務的伏兵：一定先打商隊
    const p = monster.position;
    let target = player;
    let best = Math.hypot(player.position.x - p.x, player.position.z - p.z) * config.monster.targetCompanionFactor;
    for (const a of allies) {
      const d = Math.hypot(a.position.x - p.x, a.position.z - p.z);
      if (d < best) {
        best = d;
        target = a;
      }
    }
    return target;
  }

  /** 把半徑內的怪物往外推（升級震波）；Boss 不受影響 */
  shockwave(x, z, radius, speed) {
    for (const monster of this.monsters) {
      if (monster.isBoss) continue;
      const d = Math.hypot(monster.position.x - x, monster.position.z - z);
      if (d < radius) monster.knockback(x, z, speed * (1 - d / radius) + speed * 0.3);
    }
  }

  /**
   * @param {number} alpha 插值係數
   * @param {number} animDt 動畫推進時間（實際經過秒數；命中停頓時為 0）
   */
  render(alpha, animDt = 0) {
    const blobs = this.blobs;
    const cap = blobs.instanceMatrix.count;
    let n = 0;
    for (const monster of this.monsters) {
      monster.render(alpha);
      monster.animate(animDt);
      if (n >= cap) continue;
      const p = monster.mesh.position;
      // 假影子貼合地形坡度
      const { x, y, z } = monster.position;
      normalAt(x, z, _nrm);
      _quat.setFromUnitVectors(_up, _nrm);
      this._m4.compose(_v3.set(p.x, y + 0.04, p.z), _quat, _scl.set(monster.size, 1, monster.size));
      blobs.setMatrixAt(n++, this._m4);
    }
    blobs.count = n;
    blobs.instanceMatrix.needsUpdate = true;
    this._renderTelegraph();
  }

  /** Boss／區域魔王蓄力重踏時，在地面顯示逐漸填滿的警示圈 */
  _renderTelegraph() {
    let n = 0;
    for (const boss of this.monsters) {
      if (!boss.isBoss || boss.windupTimer <= 0 || n >= this.telegraphs.length) continue;
      const b = boss.def;
      const ring = this.telegraphs[n++];
      const t = 1 - boss.windupTimer / b.slamWindup; // 0 → 1
      ring.visible = true;
      ring.position.set(boss.position.x, heightAt(boss.position.x, boss.position.z) + 0.06, boss.position.z);
      ring.scale.setScalar(b.slamRadius);
      ring.material.opacity = 0.9;
      const inner = ring.userData.inner;
      inner.scale.setScalar(Math.max(t, 0.01));
      inner.material.opacity = 0.25 + t * 0.35;
    }
    for (let i = n; i < this.telegraphs.length; i++) this.telegraphs[i].visible = false;
  }
}
