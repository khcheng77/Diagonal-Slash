import { carvedHeight, bridgeDeckAt } from './waterways.js';
import { applyCraters } from './craters.js';

export { flatMask, forestAt } from './baseTerrain.js';

/**
 * 地形高度函式：純函式、決定性，任何模組都可以直接查詢某點的地面高度。
 * 地形網格、角色、怪物、切片、植被都用它，不需要對網格做射線檢測。
 * - terrainHeight：地面本身（丘陵＋平地區＋河道），地形網格用
 * - heightAt：可以站立的高度（在橋上時是橋面），角色、怪物等用
 */

/** 地面本身（含河道與蒼石墜落的隕坑） */
export const terrainHeight = (x, z) => applyCraters(carvedHeight(x, z), x, z);

export function heightAt(x, z) {
  return bridgeDeckAt(x, z) ?? terrainHeight(x, z);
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
