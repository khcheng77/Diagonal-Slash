import { config } from '../config.js';

/**
 * localStorage 存檔：遊戲進度與設定分開存，「重新開始」只清進度、保留設定。
 * 所有讀寫都包在 try/catch：無痕模式、儲存空間被封鎖或已滿時，遊戲照常運作，只是不存檔。
 * 讀取時會驗證每個欄位；格式不符或版本不同就當作沒有存檔。
 */

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * 讀取遊戲進度；無效時回傳 null
 * @returns {{gold:number, companions:Object<string, number>, level:number, xp:number, totalXp:number, kills:number, playTime:number, x:number, z:number} | null}
 */
/** 魔戒等級（舊存檔只有 lightning 欄位＝雷電等級） */
function readRings(d) {
  const out = {};
  const src = d.magicRings && typeof d.magicRings === 'object' ? d.magicRings : { magic: d.lightning };
  for (const def of config.magicRings.list) {
    const v = src[def.id];
    out[def.id] = isNum(v) ? Math.min(Math.max(0, Math.floor(v)), config.magicRings.maxLevel) : 0;
  }
  return out;
}

export function loadProgress() {
  const d = read(config.save.progressKey);
  if (!d || d.version !== config.save.version) return null;
  const fields = ['level', 'xp', 'totalXp', 'kills', 'playTime', 'x', 'z'];
  if (!fields.every((f) => isNum(d[f]))) return null;
  const b = config.world.playBounds;
  // 金幣與同伴是後來加的欄位：舊存檔沒有就用預設值（不需要升版本）
  const companions = {};
  if (d.companions && typeof d.companions === 'object') {
    for (const [k, lv] of Object.entries(d.companions)) {
      if (config.companions.types[k] && isNum(lv) && lv >= 1) companions[k] = Math.min(Math.floor(lv), config.companions.maxLevel);
    }
  }
  const downed = Array.isArray(d.downed) ? d.downed.filter((k) => companions[k]) : [];
  return {
    gold: isNum(d.gold) ? Math.max(0, Math.floor(d.gold)) : 0,
    debt: isNum(d.debt) ? Math.max(0, Math.floor(d.debt)) : 0, // 選填：欠下的修繕費
    // 選填：存檔時進行中的任務（重新載入＝中斷＝失敗，要賠償）
    quest: d.quest && typeof d.quest === 'object' && isNum(d.quest.penalty) && d.quest.penalty > 0 ? { title: String(d.quest.title ?? '任務'), penalty: Math.floor(d.quest.penalty) } : null,
    kingKills: isNum(d.kingKills) ? Math.max(0, Math.floor(d.kingKills)) : 0, // 選填：擊倒中央大魔王的次數
    rings: isNum(d.rings) ? Math.max(0, Math.floor(d.rings)) : 0, // 選填：蒼石墜落戒指的持有數
    magicRings: readRings(d), // 選填：魔戒等級 { magic, fire, water, light }（0 = 還沒買戒指）
    defenseWins: isNum(d.defenseWins) ? Math.max(0, Math.floor(d.defenseWins)) : 0, // 選填：擊退大軍的累積次數
    // 選填：進行中的大軍報復（村莊名稱、已擊倒數）
    revenge: d.revenge && typeof d.revenge === 'object' && typeof d.revenge.village === 'string' && isNum(d.revenge.killed) ? { village: d.revenge.village, killed: Math.max(0, Math.floor(d.revenge.killed)), leaderKilled: d.revenge.leaderKilled === true } : null,
    food: isNum(d.food) ? Math.min(Math.max(d.food, 0), config.food.max) : config.food.start, // 選填：糧食
    companions,
    downed,
    level: Math.min(Math.max(Math.floor(d.level), 1), config.progression.maxLevel),
    xp: Math.max(0, d.xp),
    totalXp: Math.max(0, d.totalXp),
    kills: Math.max(0, Math.floor(d.kills)),
    playTime: Math.max(0, d.playTime),
    x: Math.min(Math.max(d.x, -b), b),
    z: Math.min(Math.max(d.z, -b), b),
  };
}

export function saveProgress(p) {
  return write(config.save.progressKey, { version: config.save.version, savedAt: Date.now(), ...p });
}

export function clearProgress() {
  try {
    localStorage.removeItem(config.save.progressKey);
  } catch {
    /* 無法存取儲存空間：忽略 */
  }
}

/** 讀取設定（缺少或無效的欄位用預設值補上） */
export function loadSettings() {
  const d = read(config.save.settingsKey) ?? {};
  const def = config.defaultSettings;
  return {
    volume: isNum(d.volume) ? Math.min(Math.max(d.volume, 0), 1) : def.volume,
    musicVolume: isNum(d.musicVolume) ? Math.min(Math.max(d.musicVolume, 0), 1) : def.musicVolume,
    muted: typeof d.muted === 'boolean' ? d.muted : def.muted,
    showFps: typeof d.showFps === 'boolean' ? d.showFps : def.showFps,
  };
}

export function saveSettings(settings) {
  return write(config.save.settingsKey, settings);
}
