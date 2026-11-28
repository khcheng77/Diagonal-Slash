import * as THREE from 'three';
import { config } from '../config.js';
import { baseHeight, smoothstep } from './baseTerrain.js';

/**
 * 河流、道路與橋（純資料＋查詢，決定性）：
 * - 河流：控制點 → Catmull-Rom 取樣成折線；水位沿河取地形移動平均、往下游只降不升，
 *   支流在匯流處接上主流的水位，
 *   地形在河道內挖成河床、兩側接成河岸斜坡（carvedHeight）。
 * - 道路：同樣取樣成折線；只畫在地面上（WaterwaySystem），植被避開。
 * - 橋：道路與河流相交處自動產生；橋面高度由兩端橋頭地面決定，中央不夠高就拱起來。
 * 查詢用 32 公尺的格子索引，只檢查附近的線段。
 */

const CELL = 32;
const EMPTY = [];

function samplePath(points, step) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  const n = Math.max(2, Math.ceil(curve.getLength() / step));
  return curve.getSpacedPoints(n).map((p) => ({ x: p.x, z: p.z }));
}

/** 線段的格子索引：每格記下「影響範圍（pad）碰得到這格」的線段 */
class SegmentGrid {
  constructor() {
    this.cells = new Map();
  }

  add(seg, pad) {
    const x0 = Math.floor((Math.min(seg.ax, seg.bx) - pad) / CELL);
    const x1 = Math.floor((Math.max(seg.ax, seg.bx) + pad) / CELL);
    const z0 = Math.floor((Math.min(seg.az, seg.bz) - pad) / CELL);
    const z1 = Math.floor((Math.max(seg.az, seg.bz) + pad) / CELL);
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const key = i * 100003 + j;
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(seg);
      }
    }
  }

  query(x, z) {
    return this.cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) ?? EMPTY;
  }
}

/** 點到線段：回傳距離平方，參數 t 寫入 out.t */
function segDist2(seg, x, z, out) {
  const dx = seg.bx - seg.ax;
  const dz = seg.bz - seg.az;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((x - seg.ax) * dx + (z - seg.az) * dz) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = seg.ax + dx * t - x;
  const pz = seg.az + dz * t - z;
  out.t = t;
  return px * px + pz * pz;
}

const W = config.waterways;
const RC = W.river;

// ---------- 河流 ----------

/**
 * 河流：控制點從源頭寫到下游。支流（joins: 另一條河的名字）要寫在主流之後，
 * 最後一點落在主流上；主流在匯流點之後的水位會降到不高於支流，支流末段再降到主流水位。
 * @type {{name:string, halfWidth:number, pts:{x:number,z:number}[], level:number[], joins:object|null, wetTo:number}[]}
 */
export const rivers = [];
for (const def of W.rivers) {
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
  const joins = def.joins ? rivers.find((r) => r.name === def.joins) : null;
  let wetTo = pts.length;
  if (joins) {
    // 匯流處：主流從匯流點往下游的水位不能高於支流的水位（水往低處流），
    // 支流最後一段再平順降到主流的水位，兩邊水面接得起來
    const end = pts[pts.length - 1];
    let best = Infinity;
    let ji = 0;
    joins.pts.forEach((p, i) => {
      const d = Math.hypot(p.x - end.x, p.z - end.z);
      if (d < best) {
        best = d;
        ji = i;
      }
    });
    const tribEnd = level[level.length - 1];
    for (let i = ji; i < joins.level.length; i++) joins.level[i] = Math.min(joins.level[i], tribEnd);
    const lj = joins.level[ji];
    const ramp = Math.min(level.length, Math.round(RC.joinRamp / RC.sampleStep));
    for (let i = level.length - ramp; i < level.length; i++) {
      const t = (i - (level.length - ramp) + 1) / ramp;
      level[i] = Math.min(level[i], level[i] + (lj - level[i]) * t);
    }
    // 水面只畫到主流的岸邊為止（避免兩層半透明水面重疊）
    while (wetTo > 1) {
      const p = pts[wetTo - 1];
      const near = joins.pts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < joins.halfWidth * 0.8);
      if (!near) break;
      wetTo--;
    }
  }
  rivers.push({ name: def.name, halfWidth: def.width / 2, pts, level, joins, wetTo });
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
const _hit = { d: 0, level: 0, halfWidth: 0, river: null };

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

/** 某點在橋上時回傳橋面高度，否則 null */
export function bridgeDeckAt(x, z, margin = 0) {
  for (const b of bridges) {
    const dx = x - b.x;
    const dz = z - b.z;
    const along = dx * b.ux + dz * b.uz;
    if (Math.abs(along) > b.half + margin) continue;
    const across = -dx * b.uz + dz * b.ux;
    if (Math.abs(across) > b.halfWidth + margin) continue;
    return deckHeight(b, Math.min(Math.max((along + b.half) / (2 * b.half), 0), 1));
  }
  return null;
}
