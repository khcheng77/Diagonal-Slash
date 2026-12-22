import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';

/**
 * 載入 KayKit Adventurers（CC0）的主角、同伴、商人與公主模型（由 scripts/prepare-character-assets.mjs 精簡成 .glb）。
 * 每個 mesh 保留自己的貼圖，換成 Lambert（手機友善）。
 *
 * 回傳 Map<模型檔名, { type, scene, clips: Map, rawHeight }>；
 * rawHeight 以待機動作第一格量（綁定姿勢可能是 T-pose），使用端依角色身高換算縮放：height / rawHeight。
 */
export async function loadCharacterAssets() {
  const c = config.characterModels;
  const base = `${import.meta.env.BASE_URL}${c.path}`;
  const files = new Set([c.player.file, ...Object.values(c.companions).map((x) => x.file), config.quests.escort.merchant.file, config.quests.royal.princess.file]);
  const loader = new GLTFLoader();
  const out = new Map();

  await Promise.all(
    [...files].map(async (file) => {
      const gltf = await loader.loadAsync(`${base}${file}.glb`);
      const scene = gltf.scene;
      const clips = new Map(gltf.animations.map((a) => [a.name, a]));
      const converted = new Map();
      scene.traverse((o) => {
        if (!o.isMesh) return;
        const src = o.material;
        if (!converted.has(src)) {
          if (src.map) src.map.colorSpace = THREE.SRGBColorSpace;
          converted.set(src, new THREE.MeshLambertMaterial({ name: src.name, map: src.map ?? null }));
        }
        o.material = converted.get(src);
        o.castShadow = false;
        o.receiveShadow = false;
      });

      // 以待機姿勢量身高
      const mixer = new THREE.AnimationMixer(scene);
      const idle = clips.get(c.clips.idle);
      if (idle) mixer.clipAction(idle).play();
      mixer.update(0);
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3();
      scene.traverse((o) => {
        if (o.isSkinnedMesh) {
          o.computeBoundingBox();
          box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
        }
      });
      mixer.stopAllAction();
      out.set(file, { type: file, scene, clips, rawHeight: box.max.y - Math.min(box.min.y, 0) });
    }),
  );
  return out;
}

/** 依角色設定（身高、裝備、武器縮放）建立 AnimatedModel 的參數 */
export function characterModelOptions(entry, role) {
  return { scale: role.height / entry.rawHeight, equip: role.equip, weapon: role.weapon, weaponScale: role.weaponScale };
}
