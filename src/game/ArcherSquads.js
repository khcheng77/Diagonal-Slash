import * as THREE from 'three';
import { config } from '../config.js';
import { ridges, ridgeAt } from './baseTerrain.js';

/**
 * 北邊山路的弓箭手部隊：
 * - 玩家站在山脊上（ridgeAt().p ≥ triggerRidge）而且目前沒有部隊、冷卻結束時，
 *   沿著山脊道路往前（或往後）spawnAhead 公尺的地方出現 size 名弓箭手，排成兩排
 * - 一次只有一隊；整隊被消滅給獎勵（金幣、經驗），被甩開（成員都被回收）就沒有獎勵；之後冷卻 cooldown 秒
 * 成員是一般的 'archer' 怪物（monster.squad 指向這一隊），不佔一般怪物的名額。
 */
export class ArcherSquads {
  constructor(game) {
    this.game = game;
    this.current = null; // { members: Monster[], size, killed }
    this.cooldown = config.archerSquad.firstDelay;
    const ridge = ridges[0];
    this.road = ridge ? ridge.pts : [];
  }

  /** 部隊成員被殺死時呼叫（Game.onKill） */
  onKill(monster) {
    const sq = this.current;
    if (!sq || monster.squad !== sq) return;
    sq.killed++;
  }

  fixedUpdate(dt) {
    const c = config.archerSquad;
    const g = this.game;
    const sq = this.current;
    if (sq) {
      const alive = sq.members.filter((m) => m.alive && m.squad === sq).length;
      if (alive > 0) return;
      // 整隊都不在了：全部被打倒才有獎勵
      if (sq.killed >= sq.size) this._reward();
      this.current = null;
      this.cooldown = c.cooldown;
      return;
    }
    if (this.cooldown > 0) {
      // 只在玩家上山時倒數（不在山上不會出現，也不會白白耗掉冷卻）
      if (this._onRidge()) this.cooldown -= dt;
      return;
    }
    if (this._onRidge() && !g.player.dead) this._spawn();
  }

  _onRidge() {
    const p = this.game.player.position;
    const r = ridgeAt(p.x, p.z);
    return !!r && r.p >= config.archerSquad.triggerRidge;
  }

  /** 沿山路找一個離玩家 spawnAhead 公尺的位置，排出兩排弓箭手 */
  _spawn() {
    const c = config.archerSquad;
    const g = this.game;
    const p = g.player.position;
    const pts = this.road;
    if (pts.length < 2) return;
    // 玩家在山路上最近的點
    let near = 0;
    let best = Infinity;
    pts.forEach((q, i) => {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < best) {
        best = d;
        near = i;
      }
    });
    // 往前或往後走 spawnAhead 公尺（取可以出現的那一邊，兩邊都可以就隨機）
    const step = Math.max(1e-3, Math.hypot(pts[1].x - pts[0].x, pts[1].z - pts[0].z));
    const k = Math.round(c.spawnAhead / step);
    const options = [near + k, near - k].filter((i) => i > 1 && i < pts.length - 2);
    if (!options.length) return;
    const idx = options[Math.floor(Math.random() * options.length)];
    const at = pts[idx];
    if (Math.hypot(at.x - p.x, at.z - p.z) < c.minDistance) return;
    // 隊形：沿道路方向排兩排（前排面向玩家）
    const dir = new THREE.Vector2(pts[idx + 1].x - pts[idx - 1].x, pts[idx + 1].z - pts[idx - 1].z).normalize();
    const side = new THREE.Vector2(-dir.y, dir.x);
    const toPlayer = Math.sign((p.x - at.x) * dir.x + (p.z - at.z) * dir.y) || 1;
    const sq = { members: [], size: c.size, killed: 0 };
    const hp = g.progression.difficulty().monsterHp * config.enemies.archer.hpMultiplier * c.hpMultiplier;
    for (let i = 0; i < c.size; i++) {
      const row = Math.floor(i / c.columns);
      const col = (i % c.columns) - (c.columns - 1) / 2;
      // 位置被樹、石頭擋住時，往道路中央或往後挪一點再試
      let spot = null;
      for (const [shrink, back] of [[1, 0], [0.6, 0], [0.3, 0.8], [0, 1.6], [0.5, 2.4]]) {
        const x = at.x + side.x * col * c.spacing * shrink - dir.x * toPlayer * (row * c.rowGap + back);
        const z = at.z + side.y * col * c.spacing * shrink - dir.y * toPlayer * (row * c.rowGap + back);
        if (!g.spawner.isBlocked(x, z)) {
          spot = [x, z];
          break;
        }
      }
      if (!spot) continue;
      const m = g.spawner._spawn('archer', spot[0], spot[1], { hp });
      m.squad = sq;
      sq.members.push(m);
    }
    sq.size = sq.members.length;
    if (!sq.size) return;
    this.current = sq;
    g.sfx.play('roar');
    g.banner.show('弓箭手部隊！', [`山路上出現 ${sq.size} 名弓箭手，全部打倒有獎勵`], 'red');
  }

  _reward() {
    const c = config.archerSquad;
    const g = this.game;
    g.economy.add(c.rewardGold);
    g.goldPopups.show(g.player.position.clone().setY(g.player.position.y + 2.2), c.rewardGold);
    const gained = g.progression.addXp(c.rewardXp);
    if (gained > 0) g.onLevelUp(gained);
    g.sfx.play('victory');
    g.banner.show('擊潰弓箭手部隊！', [`獲得 ${c.rewardGold} 金幣、${c.rewardXp} XP`]);
    g.saveNow();
  }

  /** 倒下醒來時清掉部隊（spawner.clear 已經回收成員） */
  reset() {
    this.current = null;
    this.cooldown = config.archerSquad.cooldown;
  }
}
