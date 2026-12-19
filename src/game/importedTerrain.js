import { config } from '../config.js';
import { samplePath, segDist2, SegmentGrid } from '../utils/polyline.js';
import { visionValley } from './data/visionValley.js';

/**
 * 匯入的地形區塊（Vision PCG 匯出的山谷，資料由 scripts/import-visionpcg.mjs 產生，設定在 config.terrain.imported）。
 * - importedOffset(x, z)：疊在原本丘陵上的相對高度（邊緣、河流、道路附近淡出成 0，接回原本的地形）
 *   baseHeight 再乘上山脊與平地區的遮罩，所以大魔王戰場、村莊照樣是平的。
 * - importedWeight(x, z)：0..1，區塊內有多「匯入」（植被用：權重高的地方不撒隨機的樹，改種匯入的位置）
 * - importedItems()：匯入的樹與石頭（世界座標、遊戲的縮放與種類）
 * 純函式、決定性，和 heightAt 一樣可以在任何地方查詢。
 */

const cfg = config.terrain.imported;
const data = visionValley;
const N = data.size;
const G = N + 1;
const half = cfg.footprint / 2;
const toSrc = N / cfg.footprint; // 遊戲公尺 → 來源公尺

// 高度（公尺，以邊緣平均高度為 0）
const raw = Uint8Array.from(atob(data.heights), (c) => c.charCodeAt(0));
const cm = new Int16Array(raw.buffer);
const rel = new Float32Array(cm.length);
for (let i = 0; i < cm.length; i++) rel[i] = cm[i] / 100 - data.edgeHeight;

// 附近的河流與道路（只收區塊周圍的線段）
const minX = cfg.center.x - half;
const maxX = cfg.center.x + half;
const minZ = cfg.center.z - half;
const maxZ = cfg.center.z + half;
const reach = Math.max(cfg.riverClear[1], cfg.roadClear[1]) + 20;
const lines = new SegmentGrid();
const ww = config.waterways;
const addLines = (points, halfWidth, clear) => {
  const pts = samplePath(points, 4);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (Math.max(a.x, b.x) < minX - reach || Math.min(a.x, b.x) > maxX + reach) continue;
    if (Math.max(a.z, b.z) < minZ - reach || Math.min(a.z, b.z) > maxZ + reach) continue;
    lines.add({ ax: a.x, az: a.z, bx: b.x, bz: b.z, halfWidth, clear }, halfWidth + clear[1]);
  }
};
for (const r of ww.rivers) addLines(r.points, r.width / 2, cfg.riverClear);
for (const r of ww.roads) addLines(r.points, ww.road.width / 2, cfg.roadClear);

const _q = { t: 0 };
const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** 0..1：區塊內多「匯入」（邊緣、河流、道路附近淡出） */
export function importedWeight(x, z) {
  if (!cfg.enabled) return 0;
  // 圓角的方形（超橢圓 |u|^p + |v|^p = 1）：邊界不會是一眼看得出的正方形
  const u = Math.abs(x - cfg.center.x) / half;
  const v = Math.abs(z - cfg.center.z) / half;
  if (u >= 1 || v >= 1) return 0;
  const r = (u ** cfg.edgePower + v ** cfg.edgePower) ** (1 / cfg.edgePower);
  if (r >= 1) return 0;
  const w = smooth(0, cfg.edgeFade, (1 - r) * half);
  // 河流、道路附近淡出（取最近的那一段）
  let near = 1;
  for (const s of lines.query(x, z)) {
    const d = Math.sqrt(segDist2(s, x, z, _q)) - s.halfWidth;
    near = Math.min(near, smooth(s.clear[0], s.clear[1], d));
    if (near === 0) return 0;
  }
  return w * near;
}

/** 來源格網的雙線性取樣（來源公尺） */
function sample(u, v) {
  const x = Math.min(Math.max(u, 0), N - 1e-4);
  const z = Math.min(Math.max(v, 0), N - 1e-4);
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const i = iz * G + ix;
  const a = rel[i] + (rel[i + 1] - rel[i]) * fx;
  const b = rel[i + G] + (rel[i + G + 1] - rel[i + G]) * fx;
  return a + (b - a) * fz;
}

/** 世界座標 → 來源座標 */
const srcU = (x) => (x - minX) * toSrc;
const srcV = (z) => (z - minZ) * toSrc;

/** 疊在原本地形上的高度（公尺；區塊外是 0） */
export function importedOffset(x, z) {
  const w = importedWeight(x, z);
  if (w === 0) return 0;
  return w * cfg.heightScale * sample(srcU(x), srcV(z));
}

let _items = null;
/**
 * 匯入的樹與石頭（只算一次）：{kind: 'pines'|'oaks'|'rocks', i, x, z, scale, rot}
 * 縮放換算到遊戲的範圍（config.scatter.treeScale／rockScale）。
 */
export function importedItems() {
  if (_items) return _items;
  _items = [];
  if (!cfg.enabled) return _items;
  const sc = config.scatter;
  const t = cfg.trees;
  const lerp = (r, k) => r[0] + (r[1] - r[0]) * Math.min(Math.max(k, 0), 1);
  const place = (sx, sz) => ({ x: minX + sx / toSrc, z: minZ + sz / toSrc });
  data.trees.forEach(([sx, sz, s, yaw, k], i) => {
    const kind = t.pineKinds.includes(k) ? 'pines' : 'oaks';
    const scale = lerp(sc.treeScale, (s - t.sourceScale[0]) / (t.sourceScale[1] - t.sourceScale[0]));
    _items.push({ kind, i, ...place(sx, sz), scale, rot: yaw });
  });
  data.rocks.forEach(([sx, sz, s, yaw], i) => {
    const scale = Math.min(Math.max(s * cfg.rocks.scale, sc.rockScale[0]), sc.rockScale[1]);
    _items.push({ kind: 'rocks', i, ...place(sx, sz), scale, rot: yaw });
  });
  return _items;
}
