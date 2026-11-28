import { carvedHeight, bridgeDeckAt, riverAt } from './waterways.js';
import { config } from '../config.js';

export { flatMask, forestAt } from './baseTerrain.js';

/**
 * 地形高度函式：純函式、決定性，任何模組都可以直接查詢某點的地面高度。
 * 地形網格、角色、怪物、切片、植被都用它，不需要對網格做射線檢測。
 * - terrainHeight：地面本身（丘陵＋平地區＋河道），地形網格用
 * - heightAt：可以站立的高度（在橋上時是橋面），角色、怪物等用
 */

export const terrainHeight = carvedHeight;

export function heightAt(x, z) {
  return bridgeDeckAt(x, z) ?? carvedHeight(x, z);
}

/** 某點的水深（在橋上或不在河裡是 0） */
export function waterDepthAt(x, z) {
  const r = riverAt(x, z);
  if (!r || r.d > r.halfWidth + 1) return 0;
  return Math.max(0, r.level - heightAt(x, z));
}

/** 涉水時的移動速度倍率 */
export function wadeFactor(x, z) {
  const rc = config.waterways.river;
  return waterDepthAt(x, z) > rc.wadeDepth ? rc.slowdown : 1;
}

function normalOf(fn, x, z, out) {
  const e = 0.5;
  const dx = fn(x + e, z) - fn(x - e, z);
  const dz = fn(x, z + e) - fn(x, z - e);
  const nx = -dx;
  const ny = 2 * e;
  const nz = -dz;
  const len = Math.hypot(nx, ny, nz);
  out.x = nx / len;
  out.y = ny / len;
  out.z = nz / len;
  return out;
}

/** 可站立表面的法線（有限差分），寫入 out = {x, y, z} */
export function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
  return normalOf(heightAt, x, z, out);
}

/** 地面本身的法線（地形網格用） */
export function terrainNormalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
  return normalOf(terrainHeight, x, z, out);
}
