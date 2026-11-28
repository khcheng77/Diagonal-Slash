import { config } from '../config.js';

/**
 * 經驗值、等級，以及「等級 → 斬擊數值／難度」的換算。
 * 其他系統只透過這裡取得與等級有關的數值。
 */
export class Progression {
  constructor() {
    this.level = 1;
    this.xp = 0; // 目前等級內累積的經驗
    this.totalXp = 0;
  }

  get isMaxLevel() {
    return this.level >= config.progression.maxLevel;
  }

  /** 升到下一級所需經驗 */
  xpToNext(level = this.level) {
    const p = config.progression;
    return Math.round(p.xpBase * Math.pow(level, p.xpGrowth));
  }

  /**
   * 增加經驗值。
   * @returns {number} 升了幾級（可能一次升多級）
   */
  addXp(amount) {
    this.totalXp += amount;
    if (this.isMaxLevel) return 0;
    this.xp += amount;
    let gained = 0;
    while (!this.isMaxLevel && this.xp >= this.xpToNext()) {
      this.xp -= this.xpToNext();
      this.level++;
      gained++;
    }
    if (this.isMaxLevel) this.xp = 0;
    return gained;
  }

  /**
   * 某等級的斬擊數值。
   * maxLength 為螢幕短邊比例（呼叫端換算成 px）。
   */
  slashStats(level = this.level) {
    const s = config.slash;
    const g = config.slashGrowth;
    const n = level - 1;
    return {
      maxLength: Math.min(s.maxLength + g.lengthPerLevel * n, g.lengthMax),
      padding: Math.min(s.hitPadding + g.paddingPerLevel * n, g.paddingMax),
      damage: s.damage + g.damagePerLevel * n,
      maxTargets: Math.min(s.maxTargets + Math.floor(n / g.targetsEveryLevels), g.targetsMax),
      minSpeed: s.minSpeed,
    };
  }

  /** 生成怪物用的難度參數 */
  difficulty(level = this.level) {
    const m = config.monster;
    const e = config.elite;
    const n = level - 1;
    return {
      maxAlive: Math.min(Math.round(m.maxAlive + m.maxAlivePerLevel * n), m.maxAliveCap),
      spawnInterval: Math.max(m.spawnInterval + m.spawnIntervalPerLevel * n, m.spawnIntervalMin),
      monsterHp: m.hp + m.hpPerLevel * n,
      eliteChance: level < e.minLevel ? 0 : Math.min(e.chancePerLevel * (level - e.minLevel + 1), e.chanceMax),
    };
  }
}
