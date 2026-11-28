import { config } from '../config.js';
import { createNoise2D, fbm } from '../utils/noise.js';

/**
 * 地形高度函式：純函式、決定性，任何模組都可以直接查詢某點的地面高度。
 * 地形網格、角色、怪物、切片、植被都用它，不需要對網格做射線檢測。
 */

const noise = createNoise2D(config.terrain.seed);
const detailNoise = createNoise2D(config.terrain.seed + 1);

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** 0 = 平地區內（完全平坦），1 = 正常地形 */
export function flatMask(x, z) {
  let m = 1;
  for (const f of config.terrain.flatZones) {
    const d = Math.hypot(x - f.x, z - f.z);
    m = Math.min(m, smoothstep(f.radius, f.radius + f.falloff, d));
  }
  return m;
}

export function heightAt(x, z) {
  const t = config.terrain;
  const m = flatMask(x, z);
  if (m === 0) return 0;
  // 大起伏取 [0,1] 再偏移，讓地形以丘陵為主、不要太多深谷
  const hills = (fbm(noise, x * t.hillScale, z * t.hillScale, 4) * 0.5 + 0.5) * t.hillHeight - t.hillHeight * 0.3;
  const detail = fbm(detailNoise, x * t.detailScale, z * t.detailScale, 2) * t.detailHeight;
  return (hills + detail) * m;
}

/** 地形法線（有限差分），寫入 out = {x, y, z} */
export function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
  const e = 0.5;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -dx;
  const ny = 2 * e;
  const nz = -dz;
  const len = Math.hypot(nx, ny, nz);
  out.x = nx / len;
  out.y = ny / len;
  out.z = nz / len;
  return out;
}

/** 森林密度噪聲（-1..1），決定哪裡是森林、哪裡是空地 */
export function forestAt(x, z) {
  const s = config.scatter.forestScale;
  return fbm(noise, x * s + 100, z * s - 100, 2);
}
