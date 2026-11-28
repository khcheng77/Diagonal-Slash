import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';

/**
 * 載入 Quaternius Ultimate Monsters（CC0）的動畫怪物模型。
 * 所有模型共用同一張貼圖（Atlas），這裡統一換成 Lambert 材質（手機友善）。
 *
 * 回傳 Map<敵人種類, { scene, clips: Map<名稱, AnimationClip>, scale, box, material }>：
 * - scale：把模型縮放到 config.monsterModels.types[type].height
 * - box：以待機動作第一格的實際姿勢計算的包圍盒（已含 scale），斬擊判定用
 *   （模型綁定姿勢是 T-pose，直接用會讓判定框寬得離譜）
 */
export async function loadMonsterAssets() {
  const m = config.monsterModels;
  const base = `${import.meta.env.BASE_URL}${m.path}`;
  const loader = new GLTFLoader();
  const out = new Map();
  let sharedMap = null;

  await Promise.all(
    Object.entries(m.types).map(async ([type, def]) => {
      const gltf = await loader.loadAsync(`${base}${def.file}.glb`);
      const scene = gltf.scene;
      const clips = new Map(gltf.animations.map((c) => [c.name, c]));

      // 換成 Lambert（保留貼圖）
      let material = null;
      scene.traverse((o) => {
        if (!o.isMesh) return;
        const src = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!material) {
          sharedMap ??= src.map ?? null;
          if (sharedMap) sharedMap.colorSpace = THREE.SRGBColorSpace;
          material = new THREE.MeshLambertMaterial({ map: sharedMap });
        }
        o.material = material;
        o.castShadow = false;
        o.receiveShadow = false;
      });

      // 以待機姿勢量尺寸
      const idle = clips.get(m.clips.idle);
      const mixer = new THREE.AnimationMixer(scene);
      if (idle) mixer.clipAction(idle).play();
      mixer.update(0);
      scene.updateMatrixWorld(true);
      const raw = new THREE.Box3();
      scene.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.computeBoundingBox();
          raw.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
        }
      });
      mixer.stopAllAction();
      const height = raw.max.y - Math.min(raw.min.y, 0);
      const scale = def.height / height;
      const box = raw.clone();
      box.min.multiplyScalar(scale);
      box.max.multiplyScalar(scale);
      out.set(type, { type, scene, clips, scale, box, material });
    }),
  );
  return out;
}
