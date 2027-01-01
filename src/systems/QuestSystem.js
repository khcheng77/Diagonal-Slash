import * as THREE from 'three';
import { config } from '../config.js';
import { roads, crossesWater, resolveWater, inWater, bridgeSplit } from '../game/waterways.js';
import { heightAt } from '../game/terrain.js';
import { Caravan } from '../entities/Caravan.js';
import { Princess } from '../entities/Princess.js';
import { RoyalCarriage } from '../entities/RoyalCarriage.js';

const GATE_DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

/**
 * 冒險者公會的任務（一次只能接一個）：
 * - 商隊護送（每個村莊）：商隊從城門內出發，沿道路走到另一個村莊。玩家在 followRange 內商隊才前進；
 *   走到路程的幾個比例時路邊出現伏兵（一定先打商隊）。商隊血量歸零＝失敗。
 *   商隊是怪物的攻擊目標之一（Game 把它加進 allies），玩家與同伴的攻擊打不到它。
 * - 擊退怪物大軍（松林村、河谷村）：大軍從山路那一側分波殺過來；全部打倒＝成功，
 *   時間到、或玩家離開村莊太遠＝失敗。
 * 玩家倒下時進行中的任務失敗。完成得到報酬；失敗（含放棄）賠償報酬 × failPenalty（不夠付就記成欠款）。
 * 任務怪物 monster.quest 指向目前的任務：不佔一般怪物名額、不會因為離玩家太遠被回收。
 */
export class QuestSystem {
  constructor(game, merchantModel, princessModel = null, wagonGeometry = null, royalCarriageGeometry = null, coachmanModel = null, princessGeometry = null) {
    this.game = game;
    /** @type {object|null} 進行中的任務 */
    this.active = null;
    this.caravan = new Caravan(game.scene, merchantModel, wagonGeometry);
    this.princess = new Princess(game.scene, princessModel, princessGeometry); // 王國之心任務護送的公主
    this.beacon = this._createBeacon(game.scene); // 王國之心的終點光柱
    this.carriage = royalCarriageGeometry ? new RoyalCarriage(game.scene, royalCarriageGeometry, coachmanModel) : null; // 終點等公主的皇家馬車
    this.kingKills = 0; // 擊倒中央大魔王的累積次數（存檔；達到 royal.unlockKingKills 解鎖王國之心）
    this.routes = new Map(config.quests.escort.list.map((q) => [q.id, this._buildRoute(q)]));
    this.defenseWins = 0; // 「擊退怪物大軍」累積完成次數（存檔；每 revenge.triggerWins 次觸發一次報復，觸發後歸零重算）
    /** @type {{village: object, killed: number, warn: number, started: boolean}|null} 怪物大軍的報復（進行中） */
    this.revenge = null;
  }

  /** 某個公會（村莊名稱）可以接的任務定義 */
  offersAt(village) {
    const q = config.quests;
    const stats = this.game.progression.questStats();
    const out = [];
    for (const e of q.escort.list) {
      if (e.from !== village) continue;
      const reward = Math.round(stats.escortReward * e.rewardFactor);
      out.push({
        id: e.id,
        kind: 'escort',
        title: e.title,
        desc: `商隊在${gateName(e.startGate)}等你。跟在商隊旁邊（離太遠它會停下來等），沿路會有伏兵專打商隊。商人和馬車被打倒就失敗。`,
        detail: `商隊血量 ${Math.round(stats.caravanHp)}・路上約 ${q.escort.ambushAt.length} 批伏兵、每批 ${stats.ambushCount} 隻`,
        reward,
        penalty: Math.round(reward * q.failPenalty),
      });
    }
    // 王國之心：每個公會都能接（擊倒中央大魔王累積夠次數才解鎖）
    const R = q.royal;
    const royalReward = Math.round(R.reward + R.rewardPerLevel * (this.game.progression.level - 1));
    const locked = this.kingKills < R.unlockKingKills;
    out.push({
      id: 'royal',
      kind: 'royal',
      title: `👑 ${R.title}`,
      desc: locked
        ? `需要擊倒${config.demonKing.name} ${R.unlockKingKills} 次才能接（目前 ${Math.min(this.kingKills, R.unlockKingKills)}/${R.unlockKingKills}）。`
        : `到${config.demonKing.name}的戰場救出被搶走的公主，帶她往南走到地圖的南方邊境（金色光柱）。路線由你決定，公主會跟著你走過的路——中途要過河，只能走橋。路上有 ${R.pursuers.total + ambushTotal()} 隻區域魔王級的怪物——三分之一從後面追來、三分之二埋伏在河的南岸（過河時、沿路、終點前都有），公主被打倒就失敗。完成可得到「蒼石墜落」戒指一枚。`,
      detail: `公主血量 ${Math.round(R.hp + R.hpPerLevel * (this.game.progression.level - 1))}・完成另得 ${R.rewardXp} XP`,
      reward: royalReward,
      penalty: Math.round(royalReward * q.failPenalty),
      locked,
    });
    for (const d of q.defense.list) {
      if (d.village !== village) continue;
      const reward = stats.defenseReward;
      const total = this._armySize(stats.armyScale);
      out.push({
        id: d.id,
        kind: 'defense',
        title: d.title,
        desc: `怪物大軍正從山路往${village}殺過來，分 ${q.defense.waves.length} 波進攻。在 ${Math.round(q.defense.timeLimit / 60)} 分鐘內全部打倒；離開村莊太遠也算失敗。`,
        detail: `大軍約 ${total} 隻（最後一波有${config.quests.leader.name}與精英食人魔）・已擊退 ${this.defenseWins}/${q.revenge.triggerWins} 次（第 ${q.revenge.triggerWins} 次會引來大軍報復）`,
        reward,
        penalty: Math.round(reward * q.failPenalty),
      });
    }
    return out;
  }

  /** 接任務；回傳是否成功 */
  accept(id, village) {
    if (this.active) return false;
    const offer = this.offersAt(village).find((o) => o.id === id);
    if (!offer || offer.locked) return false;
    const g = this.game;
    const q = { ...offer, killed: 0, time: 0 };
    if (offer.kind === 'royal') {
      const R = config.quests.royal;
      Object.assign(q, { def: { to: '南方邊境' }, goal: { x: R.goal[0], z: R.goal[1] }, crumbs: [], warnIndex: 0, met: false, waiting: false, spawned: 0, ambushSpawned: 0, ambushQueue: 0, ambushTriggered: false, crossDist: 0, waveIndex: 0, guardTriggered: false, guardQueue: 0, guardSpawned: 0, spawnTimer: R.pursuers.startDelay });
      const [sx, sz] = R.start;
      this.princess.start(sx, sz, Math.atan2(R.goal[0] - sx, R.goal[1] - sz), R.hp + R.hpPerLevel * (g.progression.level - 1));
      this.beacon.position.set(R.goal[0], heightAt(R.goal[0], R.goal[1]), R.goal[1]);
      this.beacon.visible = true;
      this.carriage?.park(R.goal[0], R.goal[1]);
      this.active = q;
      g.banner.show(`接下任務：${R.title}`, [`公主被關在${config.demonKing.name}的戰場（小地圖金色方塊）`, `報酬 ${offer.reward} 金幣・失敗賠 ${offer.penalty}`]);
    } else if (offer.kind === 'escort') {
      const def = config.quests.escort.list.find((e) => e.id === id);
      const route = this.routes.get(id); // pts 是 Vector2（x, y = 世界 x, z）
      Object.assign(q, { def, route, distance: 0, ambushIndex: 0, warnIndex: 0, met: false, waitingNotice: 0 });
      const p0 = route.pts[0];
      const p1 = route.pts[1];
      this.caravan.start(p0.x, p0.y, Math.atan2(p1.x - p0.x, p1.y - p0.y), g.progression.questStats().caravanHp);
      this.active = q;
      g.banner.show(`接下任務：${offer.title}`, [`商隊在${def.from}${gateName(def.startGate)}等你`, `報酬 ${offer.reward} 金幣・失敗賠 ${offer.penalty}`]);
    } else {
      const def = config.quests.defense.list.find((d) => d.id === id);
      const v = config.villageModels.villages.find((x) => x.name === def.village);
      Object.assign(q, { def, village: v, wave: 0, waveTimer: config.quests.defense.firstDelay, members: [], total: this._armySize(g.progression.questStats().armyScale) + 1 }); // ＋1：最後一波的大軍統領
      this.active = q;
      g.banner.show(`接下任務：${offer.title}`, [`${config.quests.defense.firstDelay} 秒後大軍從山路殺到`, `報酬 ${offer.reward} 金幣・失敗賠 ${offer.penalty}`]);
    }
    g.sfx.play('buy');
    return true;
  }

  /** 放棄＝失敗（賠償） */
  abandon() {
    if (this.active) this.fail('放棄了任務');
  }

  /** 商隊（給怪物當目標用）；沒有護送任務時不在清單裡 */
  get targets() {
    const e = this._escortee();
    return e?.alive && !e.boarded ? [e] : []; // 搭上飛天船的公主不是地面怪物的目標
  }

  /** 護送中的對象：商隊或公主（沒有護送任務時是 null） */
  _escortee(q = this.active) {
    if (q?.kind === 'escort') return this.caravan;
    if (q?.kind === 'royal') return this.princess;
    return null;
  }

  /** 怪物打中商隊或公主（EncounterDirector.hurt） */
  hurtCaravan(damage) {
    const q = this.active;
    const c = this._escortee(q);
    if (!c?.alive || c.boarded) return false; // 在飛天船上的公主打不到
    const royal = q.kind === 'royal';
    c.hp = Math.max(0, c.hp - damage);
    c.flash();
    const warn = royal ? config.quests.royal.warnFractions : config.quests.escort.warnFractions;
    const who = royal ? '公主' : '商隊';
    if (q.warnIndex < warn.length && c.hp / c.maxHp <= warn[q.warnIndex]) {
      q.warnIndex++;
      this.game.banner.show(`${who}遭到攻擊！`, [`${who}血量剩 ${Math.round((c.hp / c.maxHp) * 100)}%`], 'red');
    }
    if (c.hp <= 0) this.fail(royal ? '公主被追兵抓走了' : '商隊被消滅了');
    return true;
  }

  /** 擊倒中央大魔王（Game.onKill）：累積到門檻就解鎖王國之心 */
  onKingDefeated() {
    const R = config.quests.royal;
    this.kingKills++;
    if (this.kingKills === R.unlockKingKills) {
      this.game.banner.show(`${R.title}任務解鎖！`, [`公主被${config.demonKing.name}搶走了`, '到任何一間冒險者公會接任務'], 'gold');
    }
  }

  onKill(monster) {
    const q = this.active;
    if (q && monster.quest === q) q.killed++;
    if (this.revenge && monster.quest === this.revenge) {
      if (monster.isLeader) this.revenge.leaderKilled = true; // 統領另外記，不算在 240 隻裡
      else this.revenge.killed++;
    }
  }

  /** 玩家倒下（Game.onPlayerDeath） */
  onPlayerDeath() {
    if (this.active) this.fail('你倒下了');
  }

  fixedUpdate(dt) {
    this.carriage?.fixedUpdate(dt);
    if (this.revenge) this._updateRevenge(dt);
    const q = this.active;
    if (!q) return;
    q.time += dt;
    if (q.kind === 'royal') this._updateRoyal(q, dt);
    else if (q.kind === 'escort') this._updateEscort(q, dt);
    else this._updateDefense(q, dt);
  }

  // ---------- 商隊護送 ----------

  /** 路線：城門內 → 城門 → 道路 → 目的地的門 → 門內 */
  _buildRoute(def) {
    const c = config.quests.escort;
    const villages = config.villageModels.villages;
    const gate = (name, dir, inset) => {
      const v = villages.find((x) => x.name === name);
      const [dx, dz] = GATE_DIRS[dir];
      const r = v.radius + config.walls.offset - inset;
      return { x: v.x + dx * r, z: v.z + dz * r };
    };
    const road = roads.find((r) => r.name === def.road);
    const roadPts = def.reverse ? [...road.pts].reverse() : road.pts;
    const pts = [gate(def.from, def.startGate, c.gateInset), gate(def.from, def.startGate, 0), ...roadPts, gate(def.to, def.endGate, 0), gate(def.to, def.endGate, c.gateInset)].map(
      (p) => new THREE.Vector2(p.x, p.z),
    );
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return { pts, cum, length: cum[cum.length - 1] };
  }

  /** 路線上距離 s 的位置與方向 */
  _pointAt(route, s, out) {
    const { pts, cum } = route;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const a = pts[i - 1];
    const b = pts[i];
    const t = Math.min(1, Math.max(0, (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1])));
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.y + (b.y - a.y) * t;
    out.yaw = Math.atan2(b.x - a.x, b.y - a.y);
    return out;
  }

  _updateEscort(q, dt) {
    const royal = false;
    const c = config.quests.escort;
    const g = this.game;
    const car = this.caravan;
    car.prevPosition.copy(car.position);
    car.prevYaw = car.yaw;
    const near = Math.hypot(g.player.position.x - car.position.x, g.player.position.z - car.position.z) < c.followRange;
    if (near && !q.met) {
      q.met = true;
      if (royal) g.banner.show('救出公主了！', ['護送公主往北走到地圖的北方邊境', '追兵就要來了，快走！'], 'red');
      else g.banner.show('商隊出發了', [`目的地：${q.def.to}`, '跟緊商隊，保護它不被怪物打倒']);
    }
    // 怪物貼在馬車旁邊時停下來（被包圍就走不了，要玩家把怪物打跑）；公主被包圍也照樣往前走
    const reach = car.bodyRadius + c.blockedRange;
    q.blocked = !royal && g.spawner.monsters.some((m) => m.alive && Math.hypot(m.position.x - car.position.x, m.position.z - car.position.z) < reach + config.monster.radius * m.size);
    car.moving = near && !q.blocked && q.distance < q.route.length;
    if (car.moving) q.distance = Math.min(q.route.length, q.distance + c.speed * dt);
    const at = this._pointAt(q.route, q.distance, {});
    car.position.set(at.x, heightAt(at.x, at.z), at.z);
    // 轉向平滑一點
    const dy = Math.atan2(Math.sin(at.yaw - car.yaw), Math.cos(at.yaw - car.yaw));
    car.yaw += dy * Math.min(1, dt * 4);
    // 前後輪高度差 → 車身前後傾斜
    const fx = Math.sin(car.yaw) * 1.6;
    const fz = Math.cos(car.yaw) * 1.6;
    car.pitch = Math.atan2(heightAt(at.x + fx, at.z + fz) - heightAt(at.x - fx, at.z - fz), 3.2);

    // 推開玩家與怪物（不要穿過馬車）
    pushOut(g.player.position, car.position, car.bodyRadius + config.village.collisionRadius);
    for (const m of g.spawner.monsters) pushOut(m.position, car.position, car.bodyRadius + config.monster.radius * m.size);

    // 伏兵
    const frac = q.distance / q.route.length;
    if (q.ambushIndex < c.ambushAt.length && frac >= c.ambushAt[q.ambushIndex]) {
      q.ambushIndex++;
      this._ambush(q, at);
    }
    if (q.distance >= q.route.length) this.succeed(`商隊平安抵達${q.def.to}`);
  }

  /**
   * 王國之心（固定步長）：公主跟著玩家走（玩家在附近、中間沒有河或牆就直接走向玩家；
   * 否則沿著玩家走過的腳印走，所以會走同一座橋、同一道門），被包圍也不會停；玩家太遠就停下來等。
   */
  _updateRoyal(q, dt) {
    const R = config.quests.royal;
    const g = this.game;
    const pr = this.princess;
    const p = g.player.position;
    pr.prevPosition.copy(pr.position);
    pr.prevYaw = pr.yaw;
    const dPlayer = Math.hypot(p.x - pr.position.x, p.z - pr.position.z);
    const near = !g.player.dead && dPlayer < R.followRange;
    if (near && !q.met && dPlayer < config.quests.escort.followRange) {
      q.met = true;
      q.crumbs.length = 0;
      g.banner.show('救出公主了！', ['帶公主往南走到地圖的南方邊境（金色光柱）', '中途要過河——只能走橋，追兵就要來了！'], 'red');
    }
    pr.moving = false;
    // 飛天船：飛到公主旁邊就上船，之後跟著船走（飛到光柱上方就算抵達）
    const ship = g.airship;
    if (q.met && !pr.boarded && g.player.riding && ship.state !== 'landing' && dPlayer < config.airship.boardRange) {
      pr.boarded = true;
      g.sfx.play('portal');
      g.vfx.burst('portalOpen', pr.position.clone().setY(pr.position.y + 1), 0.6);
      g.banner.show('公主搭上飛天船！', ['飛到南方邊境的金色光柱上方就完成護送'], 'gold');
    }
    if (pr.boarded) {
      ship.localToWorld(ship.def.princessSeat, g.player, pr.position);
      pr.yaw = g.player.yaw;
      q.waiting = false;
      q.crumbs.length = 0;
      this._updatePursuers(q, dt);
      if (Math.hypot(pr.position.x - q.goal.x, pr.position.z - q.goal.z) < R.goalRadius) this._royalVictory();
      return;
    }
    if (q.met) {
      // 記下玩家的腳印
      const last = q.crumbs[q.crumbs.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.z - last.z) > R.crumbSpacing) q.crumbs.push({ x: p.x, z: p.z });
      q.waiting = !near;
      if (near) {
        // 中間沒有河、也沒有擋路的牆：直接走向玩家（腳印清掉）；否則沿腳印走
        const direct = !bridgeSplit(pr.position.x, pr.position.z, p.x, p.z) && !crossesWater(pr.position.x, pr.position.z, p.x, p.z) && !g.walls.blocks(pr.position.x, pr.position.z, p.x, p.z, 'ally');
        if (direct) q.crumbs.length = 0;
        // 已經到終點附近（中間沒有河）：自己走進光柱
        const nearGoal = Math.hypot(q.goal.x - pr.position.x, q.goal.z - pr.position.z) < R.goalAttract && !crossesWater(pr.position.x, pr.position.z, q.goal.x, q.goal.z);
        const target = nearGoal ? q.goal : direct ? p : q.crumbs[0];
        const stop = nearGoal ? 0 : direct ? R.keepDistance : 0;
        if (target) {
          const dx = target.x - pr.position.x;
          const dz = target.z - pr.position.z;
          const d = Math.hypot(dx, dz);
          if (!direct && !nearGoal && d < 0.8) q.crumbs.shift();
          else if (d > stop) {
            const step = Math.min(R.speed * dt, d - stop);
            pr.position.x += (dx / d) * step;
            pr.position.z += (dz / d) * step;
            pr.yaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - pr.yaw), Math.cos(Math.atan2(dx, dz) - pr.yaw)) * Math.min(1, dt * 8);
            pr.moving = true;
          }
        }
        // 碰撞：建築、樹石、河岸（只能走橋）、村莊的牆（可以過門）
        g.buildings.resolveCircle(pr.position, R.radius);
        g.chunks.resolveCircle(pr.position, R.radius);
        resolveWater(pr.position, pr.prevPosition, R.radius);
        g.walls.resolve(pr.position, pr.prevPosition, R.radius, 'ally');
      }
      pr.position.y = heightAt(pr.position.x, pr.position.z);
      // 不要和玩家重疊
      pushOut(p, pr.position, pr.bodyRadius + config.village.collisionRadius);
      this._updatePursuers(q, dt);
      if (Math.hypot(pr.position.x - q.goal.x, pr.position.z - q.goal.z) < R.goalRadius) this._royalVictory();
    }
  }

  /**
   * 王國之心的追兵與埋伏（都一定先打公主）：
   * - 追兵（1/3）：從公主身後（從終點看過去的那一側）陸續出現
   * - 埋伏（2/3）：公主一過河（和出發點隔著河）就在她前方（往終點方向）冒出來，之後陸續補上
   * 被河或牆甩在 recycleDistance 外的收回（沒被打倒，之後重來）
   */
  _updatePursuers(q, dt) {
    const P = config.quests.royal.pursuers;
    const A = P.ambush;
    const g = this.game;
    const pr = this.princess.position;
    let chase = 0;
    let ambush = 0;
    for (const m of [...g.spawner.monsters]) {
      if (m.quest !== q) continue;
      if (Math.hypot(m.position.x - pr.x, m.position.z - pr.z) > P.recycleDistance) {
        g.spawner.remove(m);
        if (m.royalRole === 'ambush') {
          q.ambushSpawned--;
          q.ambushQueue++;
        } else if (m.royalRole === 'guard') {
          q.guardQueue++;
          q.guardSpawned--;
        }
        else q.spawned--;
        continue;
      }
      if (m.royalRole === 'ambush') ambush++;
      else if (m.royalRole === 'chase') chase++;
    }
    const toGoal = Math.atan2(q.goal.x - pr.x, q.goal.z - pr.z);
    // 追兵：從身後
    q.spawnTimer -= dt;
    if (q.spawnTimer <= 0 && q.spawned < P.total && chase < P.maxActive) {
      q.spawnTimer = P.interval;
      if (this._spawnRoyal(q, toGoal + Math.PI, P.behind, P.spread, 'chase')) {
        q.spawned++;
        if (q.spawned === 1) g.banner.show('追兵來了！', [`區域魔王級的怪物從後方追來`, '河的對岸還埋伏著更多'], 'red');
        if (q.spawned % 10 === 1) g.sfx.play('roar');
      }
    }
    // 埋伏：公主過了河才出現（過河時一批，之後沿路分批，終點前守著一批）
    const [sx, sz] = config.quests.royal.start;
    const dGoal = Math.hypot(q.goal.x - pr.x, q.goal.z - pr.z);
    if (!q.ambushTriggered) {
      if (!crossesWater(pr.x, pr.z, sx, sz)) return;
      q.ambushTriggered = true;
      q.crossDist = dGoal;
      q.ambushQueue += A.crossing;
      g.sfx.play('roar');
      g.cameraFollow.addTrauma(0.4);
      g.banner.show('埋伏！', [`${ambushTotal()} 隻區域魔王級的怪物埋伏在河的南岸`, '殺出一條路，帶公主往南走！'], 'red');
    }
    const W = A.route.at;
    while (q.waveIndex < W.length && dGoal <= q.crossDist * W[q.waveIndex]) {
      const i = q.waveIndex++;
      const n = Math.floor(A.route.total / W.length) + (i < A.route.total % W.length ? 1 : 0);
      q.ambushQueue += n;
      g.sfx.play('roar');
      g.banner.show('又有埋伏！', [`前方冒出 ${n} 隻區域魔王級的怪物`], 'red');
    }
    for (let i = 0; i < A.spawnPerStep && q.ambushQueue > 0 && ambush < A.maxActive; i++) {
      if (!this._spawnRoyal(q, toGoal, A.ahead, A.spread, 'ambush')) break;
      q.ambushQueue--;
      q.ambushSpawned++;
      ambush++;
    }
    // 終點前的守衛：公主接近終點時在光柱前站崗，公主走近（或被打到）才衝過來
    const G = A.guard;
    if (!q.guardTriggered && dGoal <= G.triggerDistance) {
      q.guardTriggered = true;
      q.guardQueue = G.count;
      g.sfx.play('roar');
      g.banner.show('終點前的守衛！', [`${G.count} 隻區域魔王級的怪物守在光柱前`], 'red');
    }
    const back = Math.atan2(pr.x - q.goal.x, pr.z - q.goal.z); // 從終點往公主的方向
    for (let i = 0; i < A.spawnPerStep && q.guardQueue > 0; i++) {
      const m = this._spawnRoyal(q, back, G.ring, G.spread, 'guard', q.goal);
      if (!m) break;
      q.guardQueue--;
      q.guardSpawned++;
      m.holdSpot = m.position.clone();
    }
    for (const m of g.spawner.monsters) {
      if (m.quest !== q || !m.holdSpot) continue;
      if (m.hp < m.maxHp || Math.hypot(m.position.x - pr.x, m.position.z - pr.z) < G.engageDistance) m.holdSpot = null;
    }
  }

  /** 在公主（或 from）的某個方向 dist 公尺外（左右散開 spread）生成一隻區域魔王級的怪物；不能在河裡、牆內，也不隔著河 */
  _spawnRoyal(q, dir, dist, spread, role, from = this.princess.position) {
    const g = this.game;
    const pr = from;
    for (let k = 0; k < 8; k++) {
      const d = dist[0] + Math.random() * (dist[1] - dist[0]);
      const side = (Math.random() * 2 - 1) * spread;
      const x = pr.x + Math.sin(dir) * d + Math.cos(dir) * side;
      const z = pr.z + Math.cos(dir) * d - Math.sin(dir) * side;
      if (g.spawner.isBlocked(x, z, pr.x, pr.z)) continue;
      const m = g.spawner.spawnPursuer(x, z);
      m.quest = q;
      m.questTarget = this.princess;
      m.royalRole = role;
      return m;
    }
    return null;
  }

  /** 王國之心完成：追兵全部消失、滿天七彩煙火 */
  /** 飛天船降落（或玩家倒下時收起）：船上的公主下船，站在玩家旁邊 */
  onAirshipLanded() {
    const pr = this.princess;
    if (!pr?.boarded) return;
    pr.boarded = false;
    const g = this.game;
    const p = g.player.position;
    const d = config.airship.disembarkOffset;
    const R = config.quests.royal;
    pr.position.set(p.x + Math.cos(g.player.yaw) * d, 0, p.z - Math.sin(g.player.yaw) * d);
    if (inWater(pr.position.x, pr.position.z, R.radius) || crossesWater(p.x, p.z, pr.position.x, pr.position.z)) pr.position.set(p.x, 0, p.z);
    g.buildings.resolveCircle(pr.position, R.radius);
    g.chunks.resolveCircle(pr.position, R.radius);
    pr.position.y = heightAt(pr.position.x, pr.position.z);
    pr.prevPosition.copy(pr.position);
    if (this.active?.kind === 'royal') this.active.crumbs.length = 0;
  }

  _royalVictory() {
    const R = config.quests.royal;
    const g = this.game;
    const q = this.active;
    this.princess.boarded = false;
    for (const m of [...g.spawner.monsters]) {
      if (m.quest !== q) continue;
      g.vfx.burst('portalOpen', m.position.clone().setY(m.position.y + 1.5), 0.8);
      g.spawner.remove(m);
    }
    g.fireworks.start();
    // 公主坐上皇家馬車離開
    if (this.carriage) {
      g.vfx.burst('portalOpen', this.carriage.doorPosition().setY(this.princess.position.y + 1.2), 0.6);
      this.carriage.depart();
    }
    const gained = g.progression.addXp(R.rewardXp);
    if (gained > 0) g.onLevelUp(gained);
    g.stoneFall.add(1); // 額外獎勵：蒼石墜落戒指一枚（可以累積）
    const sf = config.stoneFall;
    this.succeed(`公主平安抵達南方邊境，追兵全部消失了（另得 ${R.rewardXp} XP、${sf.icon} ${sf.name}戒指一枚）`);
    g.banner.show(`👑 ${R.title}`, ['王國得救了！', `得到 ${sf.icon} ${sf.name}戒指（持有 ${g.stoneFall.rings} 枚）`], 'gold');
  }

  _ambush(q, at) {
    const c = config.quests.escort;
    const g = this.game;
    const n = g.progression.questStats().ambushCount;
    // 商隊前方、道路的一側（隨機左右）
    const side = Math.random() < 0.5 ? 1 : -1;
    const fx = Math.sin(at.yaw);
    const fz = Math.cos(at.yaw);
    const cx = at.x + fx * c.ambushDistance * 0.6 + fz * side * c.ambushDistance * 0.8;
    const cz = at.z + fz * c.ambushDistance * 0.6 - fx * side * c.ambushDistance * 0.8;
    let spawned = 0;
    for (let i = 0; i < n; i++) {
      const type = c.ambushTypes[Math.floor(Math.random() * c.ambushTypes.length)];
      const m = this._spawnNear(type, cx, cz, 5, this.caravan.position, false, q);
      if (m) {
        m.questTarget = this.caravan; // 伏兵一定先打商隊
        spawned++;
      }
    }
    if (spawned) {
      g.sfx.play('roar');
      g.banner.show('伏兵！', [`${spawned} 隻怪物衝向商隊`], 'red');
    }
  }

  // ---------- 擊退大軍 ----------

  _armySize(scale) {
    return config.quests.defense.waves.reduce((n, w) => n + Object.values(w).reduce((a, k) => a + Math.max(1, Math.round(k * scale)), 0), 0);
  }

  _updateDefense(q, dt) {
    const d = config.quests.defense;
    const g = this.game;
    const v = q.village;
    if (Math.hypot(g.player.position.x - v.x, g.player.position.z - v.z) > d.leaveDistance) {
      this.fail(`你丟下${v.name}離開了`);
      return;
    }
    if (q.time >= d.timeLimit) {
      this.fail(`${v.name}失守了`);
      return;
    }
    const alive = q.members.filter((m) => m.alive && m.quest === q).length;
    if (q.wave < d.waves.length) {
      if (q.wave > 0 && alive > d.nextWaveAlive) return;
      q.waveTimer -= dt;
      if (q.waveTimer <= 0) {
        this._spawnWave(q);
        q.waveTimer = d.waveDelay;
      }
    } else if (alive === 0) {
      this.succeed(`擊退了攻擊${v.name}的怪物大軍`);
    }
  }

  _spawnWave(q) {
    const d = config.quests.defense;
    const g = this.game;
    const scale = g.progression.questStats().armyScale;
    const wave = d.waves[q.wave];
    const [fx, fz] = q.def.from;
    const ref = { x: fx, z: fz }; // 出發點本身（以村莊中心為參考會被牆擋住）
    for (const [key, count] of Object.entries(wave)) {
      const elite = key.startsWith('elite');
      const type = elite ? key.slice(5).toLowerCase() : key;
      const n = Math.max(1, Math.round(count * scale));
      for (let i = 0; i < n; i++) {
        const m = this._spawnNear(type, fx, fz, d.spread, ref, elite, q);
        if (m) q.members.push(m);
      }
    }
    q.wave++;
    // 最後一波：大軍統領領軍
    if (q.wave === d.waves.length) {
      const leader = this._spawnLeaderNear(fx, fz, d.spread, ref);
      if (leader) {
        leader.quest = q;
        q.members.push(leader);
      }
    }
    g.sfx.play('roar');
    g.cameraFollow.addTrauma(0.25);
    g.banner.show(`第 ${q.wave} 波大軍來襲！`, [q.wave === d.waves.length ? `最後一波：${config.quests.leader.name}與精英食人魔領軍` : '從山路殺過來了'], 'red');
  }

  /** 在 (cx, cz) 附近生成大軍統領（找不到位置就回傳 null） */
  _spawnLeaderNear(cx, cz, spread, ref) {
    const s = this.game.spawner;
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!s.isBlocked(x, z, ref.x, ref.z)) return s.spawnLeader(x, z);
    }
    return null;
  }

  /** 在 (cx, cz) 附近找一個可以生成的位置（不在牆內、不隔著河），找不到就算了 */
  _spawnNear(type, cx, cz, spread, ref, elite, q) {
    const s = this.game.spawner;
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (s.isBlocked(x, z, ref.x, ref.z)) continue;
      const m = s._spawn(type, x, z, { elite });
      m.quest = q;
      return m;
    }
    return null;
  }

  // ---------- 結束 ----------

  succeed(message) {
    const q = this.active;
    const g = this.game;
    this._end();
    g.economy.add(q.reward);
    g.goldPopups.show(g.player.position.clone().setY(g.player.position.y + 2.2), q.reward);
    g.sfx.play('victory');
    g.banner.show('任務完成！', [message, `報酬 ${q.reward} 金幣`]);
    // 擊退大軍累積到 triggerWins 次：最近的村莊會遭到報復
    if (q.kind === 'defense') {
      this.defenseWins++;
      if (this.defenseWins >= config.quests.revenge.triggerWins && !this.revenge) {
        this.defenseWins -= config.quests.revenge.triggerWins;
        this.startRevenge();
      }
    }
    g.saveNow();
  }

  // ---------- 怪物大軍的報復 ----------

  /** 在離玩家最近的村莊觸發報復（villageName 指定時用那個村莊：讀檔恢復用） */
  startRevenge(villageName = null, killed = 0, leaderKilled = false) {
    const r = config.quests.revenge;
    const g = this.game;
    const villages = config.villageModels.villages;
    const p = g.player.position;
    const village = villageName
      ? villages.find((v) => v.name === villageName)
      : villages.reduce((best, v) => (Math.hypot(v.x - p.x, v.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z) ? v : best));
    if (!village) return;
    this.revenge = { village, killed, leaderKilled, warn: villageName ? 0 : r.warnTime, started: !!villageName };
    if (!villageName) {
      g.sfx.play('roar');
      g.cameraFollow.addTrauma(0.5);
      g.banner.show('怪物大軍的報復！', [`被擊退 ${r.triggerWins} 次的怪物大軍要報仇了`, `${r.warnTime} 秒後，${r.total} 隻怪物會殺向${village.name}`], 'red');
    }
  }

  /** 場上的報復怪物（被距離收起來或倒下清場的會自動回到後備） */
  _revengeActive() {
    let n = 0;
    for (const m of this.game.spawner.monsters) if (m.quest === this.revenge) n++;
    return n;
  }

  _updateRevenge(dt) {
    const r = config.quests.revenge;
    const g = this.game;
    const rv = this.revenge;
    const v = rv.village;
    if (rv.warn > 0) {
      rv.warn -= dt;
      if (rv.warn > 0) return;
    }
    if (!rv.started) {
      rv.started = true;
      g.sfx.play('roar');
      g.cameraFollow.addTrauma(0.4);
      g.banner.show(`${r.total} 隻怪物殺向${v.name}！`, ['從村外四面八方衝過來了'], 'red');
    }
    const p = g.player.position;
    const near = !g.player.dead && Math.hypot(p.x - v.x, p.z - v.z) < r.activeDistance;
    // 玩家離開：暫停（場上的收起來，回到後備）
    if (!near) {
      for (const m of [...g.spawner.monsters]) if (m.quest === rv) g.spawner.remove(m);
      return;
    }
    // 大軍統領：還沒被打倒、也不在場上（剛開始，或離開後收起來了）就從牆外出現
    const leaderOnField = g.spawner.monsters.some((m) => m.quest === rv && m.isLeader);
    if (!rv.leaderKilled && !leaderOnField) {
      const wallR = v.radius + config.walls.offset + r.ringMin;
      const a = Math.random() * Math.PI * 2;
      const leader = this._spawnLeaderNear(v.x + Math.cos(a) * (wallR + 6), v.z + Math.sin(a) * (wallR + 6), 6, { x: v.x + Math.cos(a) * (wallR + 6), z: v.z + Math.sin(a) * (wallR + 6) });
      if (leader) leader.quest = rv;
    }
    let active = this._revengeActive() - (rv.leaderKilled ? 0 : 1); // 統領不佔 60 隻的名額
    const left = r.total - rv.killed;
    if (left <= 0 && active <= 0 && rv.leaderKilled) {
      this._finishRevenge();
      return;
    }
    // 補怪：從牆外的圓環上隨機方向出現
    const wallR = v.radius + config.walls.offset;
    for (let i = 0; i < r.spawnPerStep && active < r.maxActive && left - active > 0; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = wallR + r.ringMin + Math.random() * (r.ringMax - r.ringMin);
      const x = v.x + Math.cos(a) * d;
      const z = v.z + Math.sin(a) * d;
      if (g.spawner.isBlocked(x, z, x, z)) continue;
      const type = r.types[Math.floor(Math.random() * r.types.length)];
      const m = g.spawner._spawn(type, x, z, { elite: Math.random() < r.eliteChance });
      m.quest = rv; // 不佔一般名額、不會因為距離被回收
      active++;
    }
  }

  _finishRevenge() {
    const r = config.quests.revenge;
    const g = this.game;
    const v = this.revenge.village;
    this.revenge = null;
    const reward = Math.round(g.progression.questStats().defenseReward * r.rewardFactor);
    g.economy.add(reward);
    g.goldPopups.show(g.player.position.clone().setY(g.player.position.y + 2.2), reward);
    g.sfx.play('victory');
    g.cameraFollow.addTrauma(0.5);
    g.banner.show('擊退了大軍的報復！', [`${v.name}守住了：${r.total} 隻全部打倒`, `報酬 ${reward} 金幣`]);
    g.saveNow();
  }

  /** 存檔用：進行中的報復（村莊名稱與已擊倒數） */
  get revengeSave() {
    return this.revenge ? { village: this.revenge.village.name, killed: this.revenge.killed, leaderKilled: this.revenge.leaderKilled } : null;
  }

  /** 讀檔：恢復擊退次數與進行中的報復 */
  restore(defenseWins, revenge) {
    // 門檻改小時（舊存檔可能超過）：最多留到差一次就觸發
    this.defenseWins = Math.min(defenseWins ?? 0, config.quests.revenge.triggerWins - 1);
    if (revenge) this.startRevenge(revenge.village, revenge.killed, revenge.leaderKilled);
  }

  fail(reason) {
    const q = this.active;
    const g = this.game;
    this._end();
    const { owed } = g.economy.charge(q.penalty);
    g.goldPopups.show(g.player.position.clone().setY(g.player.position.y + 2.2), -q.penalty);
    g.sfx.play('denied');
    g.banner.show('任務失敗', [reason, `賠償 ${q.penalty} 金幣${owed > 0 ? `（欠 ${owed}）` : ''}`], 'red');
    g.saveNow();
  }

  /** 收尾：剩下的任務怪物變回一般怪物，商隊消失 */
  _end() {
    const q = this.active;
    this.active = null;
    for (const m of this.game.spawner.monsters) {
      if (m.quest === q) {
        m.quest = null;
        m.holdSpot = null;
      }
      if (m.questTarget === this.caravan || m.questTarget === this.princess) m.questTarget = null;
    }
    this.caravan.hide();
    this.princess.hide();
    this.beacon.visible = false;
    if (!this.carriage?.departing) this.carriage?.hide();
  }

  /** 存檔：進行中的任務記成「待賠償」（重新載入＝任務中斷＝失敗） */
  get pendingPenalty() {
    return this.active ? { title: this.active.title, penalty: this.active.penalty } : null;
  }

  /** 讀檔時：上次的任務中斷了，照樣賠償 */
  settleInterrupted(p) {
    if (!p) return;
    const g = this.game;
    g.economy.charge(p.penalty);
    g.banner.show('上次的任務中斷了', [`「${p.title}」失敗，賠償 ${p.penalty} 金幣`], 'red');
  }

  /** 給 HUD 任務欄與小地圖的狀態 */
  status() {
    const q = this.active;
    if (!q) return this._revengeStatus();
    const g = this.game;
    const p = g.player.position;
    if (q.kind === 'royal') return this._royalStatus(q);
    if (q.kind === 'escort') {
      const royal = false;
      const car = this._escortee(q);
      const left = Math.max(0, q.route.length - q.distance);
      const target = q.met ? (Math.hypot(car.position.x - p.x, car.position.z - p.z) > config.quests.escort.followRange ? car.position : null) : car.position;
      const end = q.route.pts[q.route.pts.length - 1];
      const chasers = royal ? g.spawner.monsters.filter((m) => m.quest === q).length : 0;
      const line = royal
        ? !q.met
          ? `前往${config.demonKing.name}的戰場救出公主`
          : car.moving
            ? `往北方邊境・剩 ${Math.round(left)}m・追兵 ${chasers} 隻（還有 ${config.quests.royal.pursuers.total - q.spawned} 隻）`
            : '公主在等你（靠近她）'
        : !q.met
          ? `到${gateName(q.def.startGate)}與商隊會合`
          : car.moving
            ? `前往${q.def.to}・剩 ${Math.round(left)}m`
            : q.blocked
              ? '商隊被怪物包圍了！'
              : '商隊在等你（靠近它）';
      return {
        title: q.title,
        line,
        bar: car.hp / car.maxHp,
        barLabel: royal ? '公主' : '商隊',
        target: target ? { dx: target.x - p.x, dz: target.z - p.z, distance: Math.hypot(target.x - p.x, target.z - p.z) } : { dx: end.x - p.x, dz: end.y - p.z, distance: Math.hypot(end.x - p.x, end.y - p.z) },
        markers: [
          { x: car.position.x, z: car.position.z, kind: 'caravan' },
          { x: end.x, z: end.y, kind: 'goal' },
          ...(royal ? g.spawner.monsters.filter((m) => m.quest === q).map((m) => ({ x: m.position.x, z: m.position.z, kind: 'enemy' })) : []),
        ],
      };
    }
    const d = config.quests.defense;
    const alive = q.members.filter((m) => m.alive && m.quest === q);
    const left = Math.max(0, d.timeLimit - q.time);
    let tx = q.def.from[0];
    let tz = q.def.from[1];
    if (alive.length) {
      tx = alive.reduce((a, m) => a + m.position.x, 0) / alive.length;
      tz = alive.reduce((a, m) => a + m.position.z, 0) / alive.length;
    }
    return {
      title: `${q.title}（${q.village.name}）`,
      line: q.wave === 0 ? `大軍即將來襲・${Math.ceil(q.waveTimer)} 秒` : `第 ${q.wave}/${d.waves.length} 波・已擊倒 ${q.killed}/${q.total}・剩 ${alive.length} 隻在場`,
      timer: `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`,
      urgent: left < 60,
      target: { dx: tx - p.x, dz: tz - p.z, distance: Math.hypot(tx - p.x, tz - p.z) },
      markers: alive.map((m) => ({ x: m.position.x, z: m.position.z, kind: 'enemy' })),
    };
  }

  /** 報復進行中（沒有接任務時）給任務欄與小地圖的狀態 */
  _revengeStatus() {
    const rv = this.revenge;
    if (!rv) return null;
    const r = config.quests.revenge;
    const g = this.game;
    const p = g.player.position;
    const v = rv.village;
    const members = g.spawner.monsters.filter((m) => m.quest === rv && m.alive);
    let tx = v.x;
    let tz = v.z;
    if (members.length) {
      tx = members.reduce((a, m) => a + m.position.x, 0) / members.length;
      tz = members.reduce((a, m) => a + m.position.z, 0) / members.length;
    }
    const far = Math.hypot(p.x - v.x, p.z - v.z) >= r.activeDistance;
    return {
      title: `怪物大軍的報復（${v.name}）`,
      line: rv.warn > 0 ? `大軍即將殺到・${Math.ceil(rv.warn)} 秒` : far ? `回到${v.name}迎戰（已擊倒 ${rv.killed}/${r.total}）` : `已擊倒 ${rv.killed}/${r.total}・場上 ${members.length} 隻${rv.leaderKilled ? '' : `・${config.quests.leader.name}在場`}`,
      bar: 1 - rv.killed / r.total,
      barLabel: '大軍',
      urgent: true,
      target: far ? { dx: v.x - p.x, dz: v.z - p.z, distance: Math.hypot(v.x - p.x, v.z - p.z) } : { dx: tx - p.x, dz: tz - p.z, distance: Math.hypot(tx - p.x, tz - p.z) },
      markers: [{ x: v.x, z: v.z, kind: 'goal' }, ...members.map((m) => ({ x: m.position.x, z: m.position.z, kind: 'enemy' }))],
    };
  }

  /** 王國之心的任務欄與小地圖狀態 */
  _royalStatus(q) {
    const R = config.quests.royal;
    const g = this.game;
    const p = g.player.position;
    const pr = this.princess.position;
    const chasers = g.spawner.monsters.filter((m) => m.quest === q);
    const toGoal = Math.hypot(pr.x - q.goal.x, pr.z - q.goal.z);
    const t = !q.met || q.waiting ? pr : q.goal;
    return {
      title: q.title,
      line: !q.met
        ? `前往${config.demonKing.name}的戰場救出公主`
        : q.waiting
          ? '公主在等你（回到她身邊）'
          : `帶公主往南方邊境（金色光柱）・剩 ${Math.round(toGoal)}m・場上 ${chasers.length} 隻（追兵還有 ${R.pursuers.total - q.spawned}、埋伏還有 ${ambushTotal() - q.ambushSpawned - q.guardSpawned}）`,
      bar: this.princess.hp / this.princess.maxHp,
      barLabel: '公主',
      target: { dx: t.x - p.x, dz: t.z - p.z, distance: Math.hypot(t.x - p.x, t.z - p.z) },
      markers: [
        { x: pr.x, z: pr.z, kind: 'caravan' },
        { x: q.goal.x, z: q.goal.z, kind: 'goal' },
        ...chasers.map((m) => ({ x: m.position.x, z: m.position.z, kind: 'enemy' })),
      ],
    };
  }

  /** 王國之心的終點：金色光柱＋地上光圈（不受霧影響，遠遠看得到） */
  _createBeacon(scene) {
    const b = config.quests.royal.beacon;
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: b.color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(b.radius, b.radius * 1.3, b.height, 24, 1, true), mat);
    pillar.position.y = b.height / 2;
    const ring = new THREE.Mesh(new THREE.RingGeometry(b.radius * 1.4, b.radius * 2.2, 40).rotateX(-Math.PI / 2), mat);
    ring.position.y = 0.1;
    group.add(pillar, ring);
    group.visible = false;
    group.name = 'royal-beacon';
    scene.add(group);
    this._beaconMat = mat;
    return group;
  }

  render(alpha, frameDt) {
    this.caravan.render(alpha, frameDt);
    this.carriage?.render(alpha, frameDt);
    this.princess.render(alpha, frameDt);
    if (this.princess.boarded) this.game.airship.placeRider(this.princess.object, this.game.airship.def.princessSeat); // 跟著這一幀的船浮動
    if (this.beacon.visible) {
      this._beaconT = (this._beaconT ?? 0) + frameDt;
      this._beaconMat.opacity = 0.35 + Math.sin(this._beaconT * 3) * 0.12;
    }
  }

}

/** 王國之心的埋伏總數（過河＋沿路＋終點前的守衛） */
function ambushTotal() {
  const A = config.quests.royal.pursuers.ambush;
  return A.crossing + A.route.total + A.guard.count;
}

function gateName(dir) {
  return { north: '北門', south: '南門', east: '東門', west: '西門' }[dir];
}

function pushOut(pos, center, r) {
  const dx = pos.x - center.x;
  const dz = pos.z - center.z;
  const d = Math.hypot(dx, dz);
  if (d > 0 && d < r) {
    pos.x = center.x + (dx / d) * r;
    pos.z = center.z + (dz / d) * r;
  }
}
