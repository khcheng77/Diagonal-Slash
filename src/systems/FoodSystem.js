import { config } from '../config.js';

/**
 * 食物（隊伍的糧食能量）：
 * - 每秒消耗 drainBase ＋ drainPerCompanion × 站著的同伴數（人越多吃越快）
 * - 吃完（0）之後，玩家與所有站著的同伴每秒扣血，直到買了食物
 * - 在商店買：能量直接加進糧袋（最多 max）
 * 狀態改變時呼叫 onLow／onEmpty（只在跨過門檻的那一刻）讓 Game 顯示提示
 */
export class FoodSystem {
  constructor() {
    this.food = config.food.start;
    this.starving = false;
    /** @type {(() => void) | null} */
    this.onLow = null;
    /** @type {(() => void) | null} */
    this.onEmpty = null;
    this._wasLow = false;
  }

  get max() {
    return config.food.max;
  }

  /** 目前每秒消耗多少（給 HUD／商店說明用） */
  drainRate(companionCount) {
    const f = config.food;
    return f.drainBase + f.drainPerCompanion * companionCount;
  }

  /** 買食物：加能量，回傳實際加了多少（滿了就不加） */
  add(energy) {
    const before = this.food;
    this.food = Math.min(this.max, this.food + energy);
    if (this.food > 0) this.starving = false;
    if (this.food > this.max * config.food.lowFraction) this._wasLow = false;
    return this.food - before;
  }

  /**
   * @param {number} dt
   * @param {import('../entities/Player.js').Player} player
   * @param {import('./CompanionSystem.js').CompanionSystem} companions
   */
  fixedUpdate(dt, player, companions) {
    if (player.dead) return; // 倒下演出中不消耗、不扣血
    const f = config.food;
    const alive = companions.alive;
    this.food = Math.max(0, this.food - this.drainRate(alive.length) * dt);

    const low = this.food <= this.max * f.lowFraction;
    if (low && !this._wasLow && this.food > 0) this.onLow?.();
    this._wasLow = low;

    const starving = this.food <= 0;
    if (starving && !this.starving) this.onEmpty?.();
    this.starving = starving;
    if (!starving) return;
    // 餓肚子：所有人慢慢扣血（不擊退、不閃紅，避免一直打斷操作）
    player.hp = Math.max(0, player.hp - f.starveDamage * dt);
    for (const m of alive) companions.starve(m, f.companionStarveDamage * dt);
  }
}
