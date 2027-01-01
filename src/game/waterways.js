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
 * - 橋：道路與河流相交處自動產生；橋頭和路面一樣高，兩端的地形修成引道（填高或挖低）接上去，
 *   橋面曲線量自模型（config.waterways.bridge.models）。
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

/** 挖過河道、還沒修橋頭引道的地形高度 */
function riverHeight(x, z) {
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
 * 橋：中心 (x, z)、沿道路方向的單位向量 (ux, uz)、半長 half、可走半寬 halfWidth、外側半寬 outer、
 * 橋頭高度 end（＝路面）、河床高度 bed、水位 level、橋面曲線 deck（[離中心, 高度]，由外往內）、模型設定 def
 */
export const bridges = [];
const BC = W.bridge;
for (const road of roads) {
  const found = [];
  for (let i = 0; i < road.pts.length - 1; i++) {
    for (const river of rivers) {
      for (let j = 0; j < river.pts.length - 1; j++) {
        const a = road.pts[i];
        const b = road.pts[i + 1];
        const hit = intersect(a, b, river.pts[j], river.pts[j + 1]);
        if (hit) found.push({ river, j, u: hit[1], x: a.x + (b.x - a.x) * hit[0], z: a.z + (b.z - a.z) * hit[0], i });
      }
    }
  }
  for (const f of found) bridges.push(makeBridge(road, f));
}

function makeBridge(road, { river, j, u, x, z, i }) {
  const model = BC.use[road.name] ?? BC.use.default;
  const def = BC.models[model];
  const half = def.half * def.scale;
  // 橋的方向：交點前後各半座橋那麼遠的路上兩點連線
  const n = Math.round(half / W.road.sampleStep);
  const p = road.pts[Math.max(0, i - n)];
  const q = road.pts[Math.min(road.pts.length - 1, i + 1 + n)];
  const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
  const ux = (q.x - p.x) / len;
  const uz = (q.z - p.z) / len;
  const level = river.level[j] + (river.level[j + 1] - river.level[j]) * u;
  const out = half + BC.levelProbe;
  const natural = (riverHeight(x - ux * out, z - uz * out) + riverHeight(x + ux * out, z + uz * out)) / 2;
  const end = Math.min(Math.max(natural, level + BC.minAbove), level + BC.maxAbove);
  const y0 = def.deck[0][1];
  const b = {
    x, z, ux, uz, half, level, end, model, def,
    halfWidth: def.walk * def.scale,
    outer: def.outer * def.scale,
    gate: def.gate ? def.gate.map((v) => v * def.scale) : null,
    bed: level - RC.lip - RC.depth,
    deck: def.deck.map(([d, h]) => [d * def.scale, (h - y0) * def.scale]),
    river: river.name,
    road: road.name,
    approaches: [],
  };
  straightenRoad(road, b);
  return b;
}

/** 橋與橋頭附近的路拉直到橋的中心線上（再外面慢慢轉回原本的彎），並在兩個橋頭各加一個點 */
function straightenRoad(road, b) {
  const near = b.half + BC.straight;
  for (const p of road.pts) {
    const along = (p.x - b.x) * b.ux + (p.z - b.z) * b.uz;
    const w = 1 - smoothstep(near, near + BC.straightFade, Math.hypot(p.x - b.x, p.z - b.z));
    p.x += (b.x + b.ux * along - p.x) * w;
    p.z += (b.z + b.uz * along - p.z) * w;
  }
  const at = (p) => (Math.hypot(p.x - b.x, p.z - b.z) < near + 4 ? (p.x - b.x) * b.ux + (p.z - b.z) * b.uz : null);
  for (const s of [-b.half, b.half]) {
    // 太靠近橋頭的取樣點拿掉，換成正好在橋頭的點
    for (let i = road.pts.length - 2; i > 0; i--) if (at(road.pts[i]) !== null && Math.abs(at(road.pts[i]) - s) < 0.6) road.pts.splice(i, 1);
    const i = road.pts.findIndex((p, k) => k > 0 && at(p) !== null && at(p) > s);
    road.pts.splice(i, 0, { x: b.x + b.ux * s, z: b.z + b.uz * s });
  }
}

// 引道：每個橋頭往外 approach 公尺的道路折線，記下離橋頭的路程 s 與原本的地面高度 h
for (const b of bridges) {
  const { pts } = roads.find((r) => r.name === b.road);
  for (const dir of [-1, 1]) {
    const e = { x: b.x + b.ux * b.half * dir, z: b.z + b.uz * b.half * dir };
    let i = pts.findIndex((p) => Math.hypot(p.x - e.x, p.z - e.z) < 1e-6);
    const list = [{ ...e, s: 0, h: riverHeight(e.x, e.z) }];
    for (i += dir; i >= 0 && i < pts.length; i += dir) {
      const last = list[list.length - 1];
      const s = last.s + Math.hypot(pts[i].x - last.x, pts[i].z - last.z);
      list.push({ x: pts[i].x, z: pts[i].z, s, h: riverHeight(pts[i].x, pts[i].z) });
      if (s > BC.approach) break;
    }
    b.approaches.push(list);
  }
  b.reach = b.half + BC.approach + BC.approachHalf + BC.approachFade;
}

/**
 * 地形高度（含河道與橋頭引道，不含橋）。引道：道路兩側 approachHalf 內和路面同高，
 * 從橋頭的高度漸變到原本的地面；橋台下面也填土，再往河的方向退回原本的河岸。
 */
export function carvedHeight(x, z) {
  const h = riverHeight(x, z);
  for (const b of bridges) {
    const dx = x - b.x;
    const dz = z - b.z;
    if (Math.abs(dx) > b.reach || Math.abs(dz) > b.reach) continue;
    const along = Math.abs(dx * b.ux + dz * b.uz);
    const across = Math.abs(-dx * b.uz + dz * b.ux);
    if (along < b.half) {
      const side = 1 - smoothstep(BC.approachHalf, BC.approachHalf + BC.approachFade, across);
      const w = side * smoothstep(b.half - b.def.abutment * b.def.scale, b.half - 0.2, along);
      return h + (b.end - BC.underDeck - h) * w;
    }
    const list = b.approaches[dx * b.ux + dz * b.uz < 0 ? 0 : 1];
    let best = Infinity;
    let s = 0;
    let ground = 0;
    for (let i = 0; i < list.length - 1; i++) {
      const p = list[i];
      const q = list[i + 1];
      const d2 = segDist2({ ax: p.x, az: p.z, bx: q.x, bz: q.z }, x, z, _q);
      if (d2 < best) {
        best = d2;
        s = p.s + (q.s - p.s) * _q.t;
        ground = p.h + (q.h - p.h) * _q.t;
      }
    }
    const far = s / BC.approach;
    const w = (1 - smoothstep(BC.approachHalf, BC.approachHalf + BC.approachFade, Math.sqrt(best))) * (1 - smoothstep(0.55, 1, far));
    if (w <= 0) return h;
    const target = b.end + (ground - b.end) * smoothstep(0, 1, far) - BC.underDeck * (1 - smoothstep(0, 1.5, s));
    return h + (target - h) * w;
  }
  return h;
}

const roadGrid = new SegmentGrid();
const ROAD_PAD = W.road.width / 2 + W.road.treeClearance + 2;
for (const road of roads) {
  for (let i = 0; i < road.pts.length - 1; i++) {
    const a = road.pts[i];
    const b = road.pts[i + 1];
    roadGrid.add({ road, i, ax: a.x, az: a.z, bx: b.x, bz: b.z }, ROAD_PAD);
  }
}

/** 橋面在某點的高度（t：0 = A 端，1 = B 端） */
export function deckHeight(b, t) {
  const d = Math.min(Math.abs(t * 2 - 1), 1) * b.half;
  const k = b.deck;
  for (let i = 1; i < k.length; i++) {
    if (d >= k[i][0]) {
      const f = (d - k[i][0]) / (k[i - 1][0] - k[i][0]);
      return b.end + k[i][1] + (k[i - 1][1] - k[i][1]) * f;
    }
  }
  return b.end + k[k.length - 1][1];
}

/** 離橋中心 along 公尺的地方，可走的半寬（門樓的門口比較窄） */
const walkHalf = (b, along) => (b.gate && Math.abs(along) > b.gate[0] ? b.gate[1] : b.halfWidth);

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
 * 橋側有欄杆、橋面又高：在橋上的不能從側面跨出去，在橋外的不能從側面穿進來（只能走兩端），寫回 pos。
 * 回傳 true＝人在橋面上（不用再檢查河水）
 */
function resolveBridge(pos, prev, radius) {
  for (const b of bridges) {
    const dx = pos.x - b.x;
    const dz = pos.z - b.z;
    let along = dx * b.ux + dz * b.uz;
    let across = -dx * b.uz + dz * b.ux;
    if (Math.abs(along) >= b.half || Math.abs(across) >= b.outer + radius) continue;
    const pa = (prev.x - b.x) * b.ux + (prev.z - b.z) * b.uz;
    const pc = -(prev.x - b.x) * b.uz + (prev.z - b.z) * b.ux;
    const lim = Math.max(walkHalf(b, along) - radius, 0.2);
    let onDeck = true;
    const fromEnd = Math.abs(pa) >= b.half - 0.02; // 剛好貼在橋頭外也算橋頭（浮點誤差）
    if (!fromEnd && Math.abs(pc) <= b.halfWidth) across = Math.min(Math.max(across, -lim), lim);
    else if (fromEnd) {
      // 從橋頭進來：對準門口就進去，差一點的滑進去，撞到兩側的就停在橋頭外
      if (Math.abs(across) <= lim + 0.5) across = Math.min(Math.max(across, -lim), lim);
      else {
        along = Math.sign(pa) * b.half;
        onDeck = false;
      }
    } else {
      across = (Math.sign(pc) || 1) * (b.outer + radius);
      onDeck = false;
    }
    pos.x = b.x + b.ux * along - b.uz * across;
    pos.z = b.z + b.uz * along + b.ux * across;
    return onDeck;
  }
  return false;
}

/** 一個在橋面上、另一個在橋外面的側邊（橋台、河岸）：中間隔著欄杆，直線走不到 */
export function bridgeSplit(ax, az, bx, bz) {
  const ba = bridgeAt(ax, az);
  const bb = bridgeAt(bx, bz);
  if (ba === bb) return false;
  const b = ba ?? bb;
  const [x, z] = ba ? [bx, bz] : [ax, az];
  return Math.abs((x - b.x) * b.ux + (z - b.z) * b.uz) < b.half;
}

/**
 * 河水不能走：把圓推回岸上（寫回 pos）。
 * 在橋上的只能沿著橋走、橋外的不能從側面上橋（resolveBridge）。回傳是否有推。
 */
export function resolveWater(pos, prev, radius) {
  if (resolveBridge(pos, prev, radius)) return false; // 在橋上
  const r = riverAt(pos.x, pos.z);
  const limit = r ? r.halfWidth + radius : 0;
  if (!r || r.d >= limit) return resolvePool(pos);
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
