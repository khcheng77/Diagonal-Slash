import { config } from '../config.js';
import { flatMask, smoothstep } from './baseTerrain.js';

/**
 * 隕坑（蒼石墜落戒指砸出來的坑）：純資料＋查詢，地形高度函式（terrain.js / waterways.js）會套用。
 * - 坑底是平的（中心原本地面 − depth），往外在 [flatFraction·R, R] 之間平滑接回原地形，坑緣稍微隆起
 * - 有建築的平地區（村莊、商店、教堂）內不凹陷；巢穴與大魔王戰場（craterable）可以凹：依 flatMask 漸漸減弱（地基與牆不會懸空）
 * - 旁邊有河時多一條水道（從坑緣挖到河中心），水會流進來：池子的水位慢慢升到河的水位
 * 不存檔（重新整理頁面地形恢復原狀）。數值在 config.stoneFall.crater。
 * @type {{x:number,z:number,r:number,bottom:number,rim:number,
 *   channel:null|{ax:number,az:number,bx:number,bz:number,half:number,bottom:number},
 *   pool:null|{level:number, now:number}}[]}
 */
export const craters = [];

/** 加一個隕坑；回傳物件（StoneFall 之後設定 channel／pool） */
export function addCrater(x, z, r, bottom, rim) {
  const c = { x, z, r, bottom, rim, channel: null, pool: null, seed: Math.random() * 100 };
  craters.push(c);
  return c;
}

/** 平地區內不凹陷的比例（0 = 完全不凹） */
function craterMask(x, z) {
  const m = config.stoneFall.crater;
  return smoothstep(m.flatMaskMin, m.flatMaskMax, flatMask(x, z, true)); // 巢穴、大魔王戰場可以凹
}

/** 點到線段的距離 */
function segDist(x, z, s) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.min(Math.max(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0), 1);
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
}

/** 套用所有隕坑後的地形高度（h 是原本的地形高度） */
export function applyCraters(h, x, z) {
  if (craters.length === 0) return h;
  const C = config.stoneFall.crater;
  let out = h;
  let mask = -1;
  for (const c of craters) {
    const raw = Math.hypot(x - c.x, z - c.z);
    const reach = c.r * (1 + C.rimWidth);
    const ch = c.channel;
    const dc = ch ? segDist(x, z, ch) : Infinity;
    if (raw > reach * (1 + C.wobble) && (!ch || dc > ch.half * 2)) continue;
    // 坑緣不是正圓：依角度起伏（岸線比較自然）
    const a = Math.atan2(x - c.x, z - c.z);
    const d = raw / (1 + C.wobble * (0.5 * Math.sin(3 * a + c.seed) + 0.3 * Math.sin(5 * a + c.seed * 1.7) + 0.2 * Math.sin(9 * a + c.seed * 2.3)));
    if (mask < 0) mask = craterMask(x, z);
    if (mask <= 0) return h;
    // 坑：平底，往外平滑接回地面
    if (d < c.r) {
      const k = smoothstep(c.r * C.flatFraction, c.r, d);
      const target = c.bottom + (h - c.bottom) * k;
      out = Math.min(out, h + (target - h) * mask);
    }
    // 坑緣隆起
    const rim = Math.exp(-(((d - c.r) / (c.r * C.rimWidth * 0.5)) ** 2)) * c.rim * mask;
    out += rim * smoothstep(c.r * 0.8, c.r, d);
    // 水道：U 形溝
    if (ch && dc < ch.half * 2) {
      const k = smoothstep(ch.half * 0.5, ch.half * 2, dc);
      const target = ch.bottom + (h - ch.bottom) * k;
      out = Math.min(out, h + (target - h) * mask);
    }
  }
  return out;
}

/** 目前的池水水位（(x, z) 在某個有水的坑或水道範圍內）；沒有回傳 null */
export function poolLevelAt(x, z) {
  for (const c of craters) {
    if (!c.pool || c.pool.now <= -1e8) continue;
    if (Math.hypot(x - c.x, z - c.z) < c.r * (1 + config.stoneFall.crater.rimWidth)) return c.pool.now;
    if (c.channel && c.pool.channelFull && segDist(x, z, c.channel) < c.channel.half * 2) return c.pool.level;
  }
  return null;
}
