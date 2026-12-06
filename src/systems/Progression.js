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
    const t = growth(level, g.fullLevel); // 0（Lv1）..1（fullLevel 起）
    return {
      maxLength: s.maxLength + (g.lengthMax - s.maxLength) * t,
      padding: s.hitPadding + (g.paddingMax - s.hitPadding) * t,
      damage: s.damage + (g.damageMax - s.damage) * t,
      maxTargets: s.maxTargets + Math.floor((g.targetsMax - s.maxTargets) * t + 1e-9),
      minSpeed: s.minSpeed,
      reach: s.reach + (g.reachMax - s.reach) * t, // 斬擊範圍（公尺）
    };
  }

  /** 弓箭：一次射幾支、每支傷害（跟著斬擊傷害成長）、冷卻；連發數與冷卻在 fullLevel 到頂 */
  bowStats(level = this.level) {
    const b = config.bow;
    const t = growth(level, b.fullLevel);
    return {
      arrows: b.arrows + Math.floor((b.arrowsMax - b.arrows) * t + 1e-9),
      damage: this.slashStats(level).damage * b.damageRatio,
      cooldown: b.cooldown - (b.cooldown - b.cooldownMin) * t, // 等級越高越快
      range: b.range,
    };
  }

  /** 魔法：魔彈傷害 */
  magicStats(level = this.level) {
    const m = config.magic;
    return {
      damage: m.damage + m.damagePerLevel * (level - 1),
      cooldown: Math.max(m.cooldownMin, m.cooldown - m.cooldownPerLevel * (level - 1)), // 等級越高越快
      chains: Math.min(Math.floor((level - 1) / m.chainsEveryLevels), m.chainsMax), // 連鎖跳幾隻
    };
  }

  /** 魔戒（config.magicRings）：某個魔法在某個等級的能力（雷電／火／水／光箭的 stats） */
  ringStats(id, level) {
    const lv = Math.max(1, level);
    if (id === 'magic') return this.magicStats(lv);
    if (id === 'fire') return this.fireStats(lv);
    if (id === 'water') return this.waterStats(lv);
    return this.lightRainStats(lv);
  }

  /** 寶石的價格（從 level 升到下一級）：gemPrice × 2^(level − 1)；還沒有戒指或滿級回傳 null */
  ringGemPrice(id, level) {
    const r = config.magicRings;
    const def = r.list.find((d) => d.id === id);
    if (level < 1 || level >= r.maxLevel) return null;
    return def.gemPrice * 2 ** (level - 1);
  }

  /** 下一次購買的價格：還沒有戒指＝戒指價，有了＝寶石價（滿級 null） */
  ringBuyPrice(id, level) {
    return level < 1 ? config.magicRings.list.find((d) => d.id === id).ringPrice : this.ringGemPrice(id, level);
  }

  /** 賣回的價格：這個魔法總共花的錢（戒指＋寶石）× sellRatio */
  ringSellPrice(id, level) {
    if (level < 1) return 0;
    const def = config.magicRings.list.find((d) => d.id === id);
    const spent = def.ringPrice + def.gemPrice * (2 ** (level - 1) - 1);
    return Math.floor(spent * config.magicRings.sellRatio);
  }

  /** 光箭（等級＝光箭戒指的等級）：一次落下幾支、散佈半徑、每支傷害、冷卻 */
  lightRainStats(level = this.level) {
    const r = config.magic.lightRain;
    const n = level - 1;
    return {
      arrows: Math.min(r.arrows + Math.floor(n / r.arrowsEveryLevels), r.arrowsMax),
      radius: Math.min(r.radius + r.radiusPerLevel * n, r.radiusMax),
      damage: this.magicStats(level).damage * r.damageFactor,
      cooldown: Math.max(r.cooldownMin, r.cooldown - r.cooldownPerLevel * n),
    };
  }

  /** 火魔法：射程（斬擊範圍 × rangeFactor）、扇形角度、傷害、冷卻 */
  fireStats(level = this.level) {
    const f = config.fire;
    const n = level - 1;
    return {
      range: this.slashStats().reach * f.rangeFactor, // 射程看玩家等級（斬擊範圍），其他看火的等級
      arc: (f.arc * Math.PI) / 180,
      damage: f.damage + f.damagePerLevel * n,
      cooldown: Math.max(f.cooldownMin, f.cooldown - f.cooldownPerLevel * n),
    };
  }

  /** 水魔法：最多幾顆水球、每顆傷害 */
  waterStats(level = this.level) {
    const w = config.water;
    const n = level - 1;
    return {
      orbs: Math.min(w.orbs + Math.floor(n / w.orbsEveryLevels), w.orbsMax),
      damage: w.damage + w.damagePerLevel * n,
    };
  }

  /** 爆氣：需要累積多少傷害、威力 */
  rageStats(level = this.level) {
    const r = config.rage;
    const n = level - 1;
    return { required: r.required + r.requiredPerLevel * n, power: r.power + r.powerPerLevel * n };
  }

  /** 公會任務：報酬、商隊血量、伏兵數、大軍數量倍率 */
  questStats(level = this.level) {
    const e = config.quests.escort;
    const d = config.quests.defense;
    const n = level - 1;
    return {
      escortReward: Math.round(e.reward + e.rewardPerLevel * n),
      caravanHp: e.hp + e.hpPerLevel * n,
      ambushCount: Math.min(e.ambushMax, Math.round(e.ambushCount + e.ambushPerLevel * n)),
      defenseReward: Math.round(d.reward + d.rewardPerLevel * n),
      armyScale: Math.min(d.scaleMax, 1 + d.scalePerLevel * n),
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

/**
 * 等級成長的比例：Lv1 = 0，fullLevel 起 = 1。
 * (1 − milestoneShare) 每級平均成長；milestoneShare 平分給 milestones（Lv20、50、80），到那一級一次跳上去
 */
function growth(level, fullLevel) {
  const p = config.progression;
  const smooth = Math.min(Math.max((level - 1) / Math.max(1, fullLevel - 1), 0), 1);
  const passed = p.milestones.filter((m) => level >= m).length;
  const jumps = level >= fullLevel ? 1 : passed / p.milestones.length;
  return smooth * (1 - p.milestoneShare) + jumps * p.milestoneShare;
}
