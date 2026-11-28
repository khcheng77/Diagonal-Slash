import { config } from '../config.js';

/** 金幣：殺怪入帳、商店花費。 */
export class Economy {
  constructor() {
    this.gold = 0;
    /** @type {((gold:number) => void) | null} */
    this.onChange = null;
  }

  /** 某隻怪物值多少金幣 */
  goldFor(monster, playerLevel) {
    const e = config.economy;
    if (monster.isBoss) return e.bossGoldBase + e.bossGoldPerLevel * playerLevel;
    const base = e.goldPerEnemy[monster.type] ?? 0;
    return Math.round(base * (monster.elite ? e.eliteMultiplier : 1));
  }

  add(amount) {
    if (amount <= 0) return;
    this.gold += amount;
    this.onChange?.(this.gold);
  }

  /** 扣款；金幣不足時回傳 false 且不扣 */
  spend(amount) {
    if (amount > this.gold) return false;
    this.gold -= amount;
    this.onChange?.(this.gold);
    return true;
  }
}
