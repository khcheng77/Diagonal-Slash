import { config } from '../config.js';
import { createNoise2D, fbm } from '../utils/noise.js';
import { samplePath, segDist2, SegmentGrid } from '../utils/polyline.js';
import { importedOffset } from './importedTerrain.js';

/**
 * 原始地形（丘陵噪聲＋山脊＋平地區），還沒有河道。
 * 河流的水位由它推算（game/waterways.js），最後的地面高度見 game/terrain.js。
 */

const noise = createNoise2D(config.terrain.seed);
const detailNoise = createNoise2D(config.terrain.seed + 1);

export const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * 0 = 平地區內（完全平坦），1 = 正常地形
 * @param {boolean} [buildingsOnly] 只算有建築的平地區（略過 craterable：巢穴、大魔王戰場），隕坑用
 */
export function flatMask(x, z, buildingsOnly = false) {
  let m = 1;
  for (const f of config.terrain.flatZones) {
    if (buildingsOnly && f.craterable) continue;
    const d = Math.hypot(x - f.x, z - f.z);
    m = Math.min(m, smoothstep(f.radius, f.radius + f.falloff, d));
  }
  return m;
}

// ---------- 山脊：沿著指定道路隆起的山，道路走在稜線上 ----------

const RIDGE_STEP = 4;
/** 山脊（小地圖也會用到）：稜線折線 pts 與累積弧長 s（0..1） */
export const ridges = config.terrain.ridges.map((def) => {
  const road = config.waterways.roads.find((r) => r.name === def.road);
  const pts = samplePath(road.points, RIDGE_STEP);
  // 累積弧長（0..1），用來算沿稜線的高度
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const total = acc[acc.length - 1] || 1;
  return { ...def, pts, s: acc.map((a) => a / total) };
});
const ridgeGrid = new SegmentGrid();
for (const ridge of ridges) {
  for (let i = 0; i < ridge.pts.length - 1; i++) {
    const a = ridge.pts[i];
    const b = ridge.pts[i + 1];
    ridgeGrid.add({ ridge, i, ax: a.x, az: a.z, bx: b.x, bz: b.z }, ridge.halfWidth);
  }
}
const _q = { t: 0 };
const _ridge = { p: 0, h: 0 };

/**
 * 某點受山脊影響的程度：p（0..1，稜線上是 1，往兩側到 halfWidth 降為 0）與稜線高度 h。
 * 稜線高度沿道路：兩端（村莊）是 0，往中間慢慢長高到 peak，再慢慢降下來。
 * 沒有山脊回傳 null（回傳的物件會被重用）
 */
export function ridgeAt(x, z) {
  let best = Infinity;
  let seg = null;
  let t = 0;
  for (const s of ridgeGrid.query(x, z)) {
    const d2 = segDist2(s, x, z, _q);
    if (d2 < best) {
      best = d2;
      seg = s;
      t = _q.t;
    }
  }
  if (!seg) return null;
  const r = seg.ridge;
  const d = Math.sqrt(best);
  if (d >= r.halfWidth) return null;
  const u = Math.max(0, d - r.crestHalfWidth) / (r.halfWidth - r.crestHalfWidth);
  _ridge.p = 0.5 + 0.5 * Math.cos(Math.PI * u);
  const s = r.s[seg.i] + (r.s[seg.i + 1] - r.s[seg.i]) * t;
  _ridge.h = r.peak * Math.sin(Math.PI * s) ** r.profilePower;
  _ridge.flatten = r.flatten;
  return _ridge;
}

export function baseHeight(x, z) {
  const t = config.terrain;
  const m = flatMask(x, z);
  if (m === 0) return 0;
  // 大起伏取 [0,1] 再偏移，讓地形以丘陵為主、不要太多深谷
  const hills = (fbm(noise, x * t.hillScale, z * t.hillScale, 4) * 0.5 + 0.5) * t.hillHeight - t.hillHeight * 0.3;
  const detail = fbm(detailNoise, x * t.detailScale, z * t.detailScale, 2) * t.detailHeight;
  let h = hills + detail;
  // 山脊：壓低原本的丘陵起伏（稜線才會乾淨），再疊上山的高度
  const rg = ridgeAt(x, z);
  // 匯入的山谷（Vision PCG）：疊在丘陵上，山脊上淡出
  h += importedOffset(x, z) * (rg ? 1 - rg.p : 1);
  if (rg) h = h * (1 - rg.flatten * rg.p) + rg.h * rg.p;
  return h * m;
}

/** 森林密度噪聲（-1..1），決定哪裡是森林、哪裡是空地 */
export function forestAt(x, z) {
  const s = config.scatter.forestScale;
  return fbm(noise, x * s + 100, z * s - 100, 2);
}
