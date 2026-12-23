import { config } from '../config.js';
import { loadVehicleAsset } from './wagonAsset.js';

/**
 * 載入使用者以 Prisma Render 做的 Q 版角色（scripts/prepare-chibi-assets.mjs 整理過，節點分成
 * body／legRight／legLeft／armRight／armLeft）。每個合併成一個頂點色幾何體（1 個 draw call），
 * 手腳是 aPart 2～5（右腿、左腿、右手、左手），由 RigidCharacter 在頂點 shader 擺動。
 * @returns {Promise<Map<string, THREE.BufferGeometry>>} 檔名（knight、hero…）→ 幾何體
 */
export async function loadChibiAssets() {
  const c = config.characterModels.chibi;
  const files = [...new Set(Object.values(c.roles))];
  const named = ['legRight', 'legLeft', 'armRight', 'armLeft'].map((g) => ({ nodes: [g], pivot: c.pivots[g] }));
  const geos = await Promise.all(
    files.map((f) => loadVehicleAsset({ parts: [{ file: `${c.path}${f}.glb`, scale: c.scale, named }], animation: { enabled: true } })),
  );
  return new Map(files.map((f, i) => [f, geos[i]]));
}
