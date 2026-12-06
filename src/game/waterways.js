import * as THREE from 'three';
import { config } from '../config.js';
import { baseHeight, smoothstep } from './baseTerrain.js';
import { samplePath, segDist2, SegmentGrid } from '../utils/polyline.js';
import { applyCraters, poolLevelAt } from './craters.js';

/**
 * 河流、道路與橋（純資料＋查詢，決定性）：
 * - 河流：控制點 → Catmull-Rom 取樣成折線；水位沿河取地形移動平均、往下游只降不升，
 *   支流在匯流處接上主流的水位，
 *   地形在河道內挖成河床、兩側接成河岸斜坡（carvedHeight）。
 * - 道路：同樣取樣成折線；只畫在地面上（WaterwaySystem），植被避開。
 * - 橋：道路與河流相交處自動產生；橋面高度由兩端橋頭地面決定，中央不夠高就拱起來。
 * 查詢用 32 公尺的格子索引，只檢查附近的線段。
 */

const W = config.waterways;
const RC = W.river;

// ---------- 河流 ----------

/**
 * 河流：控制點從源頭寫到下游。支流（joins: 另一條河的名字）要寫在主流之後，
 * 最後一點落在主流上；主流在匯流點之後的水位會降到不高於支流，支流末段再降到主流水位。
 * @type {{name:string, halfWidth:number, pts:{x:number,z:number}[], level:number[], joins:object|null, wetTo:number}[]}
 */
export const rivers = W.rivers.map((def) => {
  const pts = samplePath(def.points, RC.sampleStep);
  const raw = pts.map((p) => baseHeight(p.x, p.z));
  const k = Math.max(1, Math.round(RC.levelSmoothing / RC.sampleStep / 2));
  const smooth = raw.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(raw.length - 1, i + k); j++) {
      sum += raw[j];
      n++;
    }
    return sum / n;
  });
  const level = [];
  let cur = Infinity;
  for (const h of smooth) {
    cur = Math.min(cur, h); // 往下游只降不升
    level.push(cur - RC.levelDrop);
  }
  return { name: def.name, halfWidth: def.width / 2, pts, level, joinsName: def.joins ?? null, joins: null, wetTo: pts.length };
});

// 匯流：從最上游的支流開始處理（設定裡越後面的越上游），水位一路往下游傳
for (const trib of [...rivers].reverse()) {
  if (!trib.joinsName) continue;
  const main = rivers.find((r) => r.name === trib.joinsName);
  trib.joins = main;
  const { pts, level } = trib;
  // 主流在匯流點之後的水位不能高於支流（水往低處流），支流最後一段再平順降到主流的水位
  const end = pts[pts.length - 1];
  let best = Infinity;
  let ji = 0;
  main.pts.forEach((p, i) => {
    const d = Math.hypot(p.x - end.x, p.z - end.z);
    if (d < best) {
      best = d;
      ji = i;
    }
  });
  const tribEnd = level[level.length - 1];
  for (let i = ji; i < main.level.length; i++) main.level[i] = Math.min(main.level[i], tribEnd);
  const lj = main.level[ji];
  const ramp = Math.min(level.length, Math.round(RC.joinRamp / RC.sampleStep));
  for (let i = level.length - ramp; i < level.length; i++) {
    const t = (i - (level.length - ramp) + 1) / ramp;
    level[i] = Math.min(level[i], level[i] + (lj - level[i]) * t);
  }
  // 水面只畫到主流的岸邊為止（避免兩層半透明水面重疊）
  while (trib.wetTo > 1) {
    const p = pts[trib.wetTo - 1];
    if (!main.pts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < main.halfWidth * 0.8)) break;
    trib.wetTo--;
  }
}

const riverGrid = new SegmentGrid();
for (const river of rivers) {
  const pad = river.halfWidth + RC.bankMax;
  for (let i = 0; i < river.pts.length - 1; i++) {
    const a = river.pts[i];
    const b = river.pts[i + 1];
    riverGrid.add({ river, i, ax: a.x, az: a.z, bx: b.x, bz: b.z }, pad);
  }
}

const _q = { t: 0 };
const _hit = { d: 0, level: 0, halfWidth: 0, river: null, px: 0, pz: 0 };

/** 最近的河：{ d 到河中心線的距離, level 水位, halfWidth }；附近沒有河回傳 null（回傳的物件會被重用） */
export function riverAt(x, z) {
  let best = Infinity;
  let bestSeg = null;
  let bestT = 0;
  for (const seg of riverGrid.query(x, z)) {
    const d2 = segDist2(seg, x, z, _q);
    if (d2 < best) {
      best = d2;
      bestSeg = seg;
      bestT = _q.t;
    }
  }
  if (!bestSeg) return null;
  const { river, i } = bestSeg;
  _hit.d = Math.sqrt(best);
  _hit.level = river.level[i] + (river.level[i + 1] - river.level[i]) * bestT;
  _hit.halfWidth = river.halfWidth;
  _hit.river = river;
  // 河中心線上最近的點
  _hit.px = bestSeg.ax + (bestSeg.bx - bestSeg.ax) * bestT;
  _hit.pz = bestSeg.az + (bestSeg.bz - bestSeg.az) * bestT;
  return _hit;
}

/** 挖過河道的地形高度（不含橋） */
export function carvedHeight(x, z) {
  const h = baseHeight(x, z);
  const r = riverAt(x, z);
  if (!r) return h;
  const w = r.halfWidth;
  const bank = Math.min(RC.bankMax, RC.bankBase + Math.abs(h - r.level) * RC.bankSlope);
  if (r.d >= w + bank) return h;
  if (r.d < w) {
    const u = r.d / w;
    return r.level - RC.lip - RC.depth * (1 - u * u);
  }
  return THREE.MathUtils.lerp(r.level + RC.lip, h, smoothstep(w, w + bank, r.d));
}

// ---------- 道路 ----------

/** @type {{name:string, pts:{x:number,z:number}[]}[]} */
export const roads = W.roads.map((def) => ({ name: def.name, pts: samplePath(def.points, W.road.sampleStep) }));

const roadGrid = new SegmentGrid();
const ROAD_PAD = W.road.width / 2 + W.road.treeClearance + 2;
for (const road of roads) {
  for (let i = 0; i < road.pts.length - 1; i++) {
    const a = road.pts[i];
    const b = road.pts[i + 1];
    roadGrid.add({ road, i, ax: a.x, az: a.z, bx: b.x, bz: b.z }, ROAD_PAD);
  }
}

/** 到最近道路中心線的距離（附近沒有道路時是 Infinity） */
export function roadDistance(x, z) {
  let best = Infinity;
  for (const seg of roadGrid.query(x, z)) best = Math.min(best, segDist2(seg, x, z, _q));
  return Math.sqrt(best);
}

// ---------- 橋 ----------

/** 兩線段交點：回傳 [t, u] 或 null */
function intersect(a, b, c, d) {
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const sx = d.x - c.x;
  const sz = d.z - c.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}

/**
 * @type {{x:number, z:number, ux:number, uz:number, half:number, halfWidth:number,
 *   hA:number, hB:number, arch:number, level:number, river:string, road:string}[]}
 * 橋：中心 (x, z)、沿道路方向的單位向量 (ux, uz)、半長、半寬、兩端橋面高度與拱高
 */
export const bridges = [];
for (const road of roads) {
  for (let i = 0; i < road.pts.length - 1; i++) {
    const a = road.pts[i];
    const b = road.pts[i + 1];
    for (const river of rivers) {
      for (let j = 0; j < river.pts.length - 1; j++) {
        const hit = intersect(a, b, river.pts[j], river.pts[j + 1]);
        if (!hit) continue;
        const x = a.x + (b.x - a.x) * hit[0];
        const z = a.z + (b.z - a.z) * hit[0];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const ux = (b.x - a.x) / len;
        const uz = (b.z - a.z) / len;
        const r0 = river.pts[j];
        const r1 = river.pts[j + 1];
        const rl = Math.hypot(r1.x - r0.x, r1.z - r0.z) || 1;
        const sin = Math.max(0.35, Math.abs(ux * ((r1.z - r0.z) / rl) - uz * ((r1.x - r0.x) / rl)));
        const half = (river.halfWidth + W.bridge.extra) / sin;
        const hA = carvedHeight(x - ux * half, z - uz * half) + W.bridge.deckLift;
        const hB = carvedHeight(x + ux * half, z + uz * half) + W.bridge.deckLift;
        const level = river.level[j] + (river.level[j + 1] - river.level[j]) * hit[1];
        const arch = Math.max(0, level + W.bridge.clearance - (hA + hB) / 2);
        bridges.push({ x, z, ux, uz, half, halfWidth: W.bridge.width / 2, hA, hB, arch, level, river: river.name, road: road.name });
      }
    }
  }
}

/** 橋面在某點的高度（t：0 = A 端，1 = B 端） */
export function deckHeight(b, t) {
  return b.hA + (b.hB - b.hA) * t + b.arch * Math.sin(Math.PI * t);
}

const _local = { along: 0, across: 0 };

/** 某點所在的橋（含 margin），寫入 _local；沒有回傳 null */
function bridgeAt(x, z, margin = 0) {
  for (const b of bridges) {
    const dx = x - b.x;
    const dz = z - b.z;
    const along = dx * b.ux + dz * b.uz;
    if (Math.abs(along) > b.half + margin) continue;
    const across = -dx * b.uz + dz * b.ux;
    if (Math.abs(across) > b.halfWidth + margin) continue;
    _local.along = along;
    _local.across = across;
    return b;
  }
  return null;
}

/** 某點在橋上時回傳橋面高度，否則 null */
export function bridgeDeckAt(x, z, margin = 0) {
  const b = bridgeAt(x, z, margin);
  if (!b) return null;
  return deckHeight(b, Math.min(Math.max((_local.along + b.half) / (2 * b.half), 0), 1));
}

/** 是否在水裡（河道內、不在橋上），radius 為身體半徑 */
export function inWater(x, z, radius = 0) {
  const r = riverAt(x, z);
  if (r && r.d < r.halfWidth + radius) return bridgeAt(x, z) === null;
  return poolDepth(x, z) > config.stoneFall.crater.blockDepth;
}

/** 隕坑積水的深度（沒有積水回傳 0） */
function poolDepth(x, z) {
  const level = poolLevelAt(x, z);
  return level === null ? 0 : level - applyCraters(carvedHeight(x, z), x, z);
}

/** 隕坑的池水：太深就往上坡推（一步 0.25 公尺，最多 40 步） */
function resolvePool(pos) {
  const limit = config.stoneFall.crater.blockDepth;
  if (poolDepth(pos.x, pos.z) <= limit) return false;
  for (let i = 0; i < 40 && poolDepth(pos.x, pos.z) > limit; i++) {
    const e = 0.5;
    const gx = applyCraters(carvedHeight(pos.x + e, pos.z), pos.x + e, pos.z) - applyCraters(carvedHeight(pos.x - e, pos.z), pos.x - e, pos.z);
    const gz = applyCraters(carvedHeight(pos.x, pos.z + e), pos.x, pos.z + e) - applyCraters(carvedHeight(pos.x, pos.z - e), pos.x, pos.z - e);
    const len = Math.hypot(gx, gz);
    if (len < 1e-5) break;
    pos.x += (gx / len) * 0.25;
    pos.z += (gz / len) * 0.25;
  }
  return true;
}

/**
 * 河水不能走：把圓推回岸上（寫回 pos）。
 * 上一步還在橋上的話，只能沿著橋走（不能從橋側跨過欄杆進水裡）。回傳是否有推。
 */
export function resolveWater(pos, prev, radius) {
  if (bridgeAt(pos.x, pos.z)) return false; // 在橋上
  const r = riverAt(pos.x, pos.z);
  const limit = r ? r.halfWidth + radius : 0;
  if (!r || r.d >= limit) return resolvePool(pos);
  const b = bridgeAt(prev.x, prev.z, radius);
  if (b) {
    // 從橋上要跨出去：留在橋面上
    const lim = b.halfWidth - radius;
    const dx = pos.x - b.x;
    const dz = pos.z - b.z;
    const along = Math.min(Math.max(dx * b.ux + dz * b.uz, -b.half), b.half);
    const across = Math.min(Math.max(-dx * b.uz + dz * b.ux, -lim), lim);
    pos.x = b.x + b.ux * along - b.uz * across;
    pos.z = b.z + b.uz * along + b.ux * across;
    return true;
  }
  // 推回較近的那一岸（以上一步所在的一側為準）
  let dx = prev.x - r.px;
  let dz = prev.z - r.pz;
  let len = Math.hypot(dx, dz);
  if (len < 1e-3) {
    dx = pos.x - r.px;
    dz = pos.z - r.pz;
    len = Math.hypot(dx, dz) || 1;
  }
  pos.x = r.px + (dx / len) * limit;
  pos.z = r.pz + (dz / len) * limit;
  return true;
}

/** 兩點之間的直線是否跨過河（橋上不算）；生成怪物、同伴判斷兩邊用 */
export function crossesWater(ax, az, bx, bz) {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.ceil(len / 2);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (inWater(ax + (bx - ax) * t, az + (bz - az) * t)) return true;
  }
  return false;
}
