import { config } from '../config.js';

/** 金幣：殺怪入帳、商店花費、砍壞村莊建築的修繕費（不夠付就記成欠款）。 */
export class Economy {
  constructor() {
    this.gold = 0;
    this.debt = 0; // 欠下的修繕費：之後入帳的金幣會先拿去還
    /** @type {((gold:number) => void) | null} */
    this.onChange = null;
  }

  /** 某隻怪物值多少金幣 */
  goldFor(monster, playerLevel) {
    const e = config.economy;
    if (monster.isBoss) {
      // 區域魔王加倍；中央大魔王再乘 demonKing.goldFactor
      const factor = monster.goldFactor ?? (monster.lair ? config.areaBoss.goldFactor * (monster.lair.isKing ? config.demonKing.goldFactor : 1) : 1);
      return Math.round((e.bossGoldBase + e.bossGoldPerLevel * playerLevel) * factor);
    }
    const base = e.goldPerEnemy[monster.type] ?? 0;
    return Math.round(base * (monster.elite ? e.eliteMultiplier : 1));
  }

  /** 入帳：有欠款時先還欠款，剩下的才進口袋 */
  add(amount) {
    if (amount <= 0) return;
    const repay = Math.min(this.debt, amount);
    this.debt -= repay;
    this.gold += amount - repay;
    this.onChange?.(this.gold);
  }

  /** 某種東西被砍壞的修繕費（kind：'building' | 'stone' | 'fence'） */
  repairCost(kind, playerLevel) {
    const c = config.economy.repairCosts;
    if (kind === 'building') return Math.round(c.building + c.buildingPerLevel * (playerLevel - 1));
    return c[kind] ?? 0;
  }

  /** 收修繕費：先從金幣扣，不夠的部分記成欠款。回傳 { paid, owed } */
  charge(amount) {
    if (amount <= 0) return { paid: 0, owed: 0 };
    const paid = Math.min(amount, this.gold);
    this.gold -= paid;
    this.debt += amount - paid;
    this.onChange?.(this.gold);
    return { paid, owed: amount - paid };
  }

  /** 扣款；金幣不足時回傳 false 且不扣 */
  spend(amount) {
    if (amount > this.gold) return false;
    this.gold -= amount;
    this.onChange?.(this.gold);
    return true;
  }
}
