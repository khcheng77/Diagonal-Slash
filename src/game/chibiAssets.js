import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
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

/**
 * 載入有骨架與動作的 Q 版角色（scripts/bake-chibi-rig.mjs 產生：動作來自 Quaternius Universal Animation Library，CC0）。
 * 每個角色 1 個蒙皮 mesh（頂點色）＝1 個 draw call，用 AnimatedModel 播放。
 * @returns {Promise<Map<string, object>>} 檔名（knight、hero…）→ AnimatedModel 的 entry（多一個 attacks：輪流播的攻擊動作）
 */
export async function loadChibiRigs() {
  const c = config.characterModels.chibi;
  const loader = new GLTFLoader();
  const files = [...new Set(Object.values(c.roles))];
  const entries = await Promise.all(
    files.map(async (file) => {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${c.rig.path}${file}.glb`);
      gltf.scene.traverse((o) => {
        if (o.isMesh) o.material = new THREE.MeshLambertMaterial({ name: file, vertexColors: true });
      });
      return { type: file, scene: gltf.scene, clips: new Map(gltf.animations.map((a) => [a.name, a])), scale: c.scale, attacks: c.rig.attacks[file] };
    }),
  );
  return new Map(files.map((f, i) => [f, entries[i]]));
}

/** Q 版角色：先試有骨架的版本，失敗（或關掉）才載入沒有骨架的版本 */
export async function loadChibiCharacters() {
  if (config.characterModels.chibi.rig.enabled) {
    try {
      return await loadChibiRigs();
    } catch (err) {
      console.warn('Q 版角色的骨架版載入失敗，改用沒有骨架的版本：', err);
    }
  }
  return loadChibiAssets();
}
