import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';

/**
 * 載入 Quaternius Medieval Village MegaKit（CC0）的模組化建築零件。
 * 資產由 scripts/prepare-village-assets.mjs 整理過：glTF 不含貼圖，材質只留名稱；
 * 這裡依材質名稱建立「全村共用」的 Lambert 材質（只用底色貼圖，手機友善）。
 *
 * 回傳 { pieces: Map<零件名, {parts: {geometry, material}[], box: Box3}>, materials: Map<材質名, Material> }
 * 任何一個檔案載入失敗就整個 reject，呼叫端改用方塊建築。
 */
export async function loadVillageAssets() {
  const v = config.villageModels;
  const base = `${import.meta.env.BASE_URL}${v.path}`;
  const loader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();

  // 共用材質
  const materials = new Map();
  const textureCache = new Map();
  const loadTexture = (name) => {
    if (!textureCache.has(name)) {
      textureCache.set(
        name,
        new Promise((resolve, reject) =>
          texLoader.load(
            `${base}textures/${name}.jpg`,
            (t) => {
              t.colorSpace = THREE.SRGBColorSpace;
              t.wrapS = t.wrapT = THREE.RepeatWrapping;
              t.anisotropy = 4;
              resolve(t);
            },
            undefined,
            reject,
          ),
        ),
      );
    }
    return textureCache.get(name);
  };
  // 快取「建立中」的 Promise：零件是平行載入的，避免同名材質被建立好幾份
  const pending = new Map();
  const materialFor = (name, source) => {
    if (!pending.has(name)) pending.set(name, createMaterial(name, source));
    return pending.get(name);
  };
  const createMaterial = async (name, source) => {
    const def = v.materials[name] ?? {};
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.name = name;
    if (def.texture) mat.map = await loadTexture(def.texture);
    if (def.color) mat.color.set(def.color);
    else if (!def.texture && source?.color) mat.color.copy(source.color);
    if (def.opacity != null) {
      mat.transparent = true;
      mat.opacity = def.opacity;
      mat.depthWrite = false;
    }
    mat.userData.capColor = new THREE.Color(def.cap ?? v.defaultCap);
    mat.userData.castShadow = def.castShadow ?? !mat.transparent;
    materials.set(name, mat);
    return mat;
  };

  const pieces = new Map();
  await Promise.all(
    v.pieces.map(async (pieceName) => {
      const gltf = await loader.loadAsync(`${base}${pieceName}.gltf`);
      gltf.scene.updateMatrixWorld(true);
      const byMat = new Map();
      const meshes = [];
      gltf.scene.traverse((o) => o.isMesh && meshes.push(o));
      for (const mesh of meshes) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const geo = mesh.geometry;
        const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.index ? geo.index.count : geo.attributes.position.count, materialIndex: 0 }];
        for (const g of groups) {
          const src = mats[g.materialIndex ?? 0];
          // 只保留用得到的屬性，烘進節點變換，轉成非索引方便之後合併
          let part = new THREE.BufferGeometry();
          for (const attr of ['position', 'normal', 'uv']) if (geo.attributes[attr]) part.setAttribute(attr, geo.attributes[attr]);
          if (geo.index) part.setIndex(geo.index);
          part.setDrawRange(g.start, g.count);
          part = extractRange(part, g.start, g.count);
          part.applyMatrix4(mesh.matrixWorld);
          const list = byMat.get(src.name) ?? [];
          list.push(part);
          byMat.set(src.name, list);
        }
      }
      const parts = [];
      for (const [matName, geos] of byMat) {
        parts.push({ geometry: geos.length === 1 ? geos[0] : mergeSimple(geos), material: await materialFor(matName, null) });
      }
      const box = new THREE.Box3().setFromObject(gltf.scene);
      pieces.set(pieceName, { parts, box });
    }),
  );
  return { pieces, materials };
}

/** 取出 [start, start+count) 範圍的三角形成為新的非索引幾何體 */
function extractRange(geo, start, count) {
  const out = new THREE.BufferGeometry();
  const index = geo.index;
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const size = attr.itemSize;
    const arr = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      const src = index ? index.getX(start + i) : start + i;
      for (let k = 0; k < size; k++) arr[i * size + k] = attr.getComponent(src, k);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

/** 合併多個（屬性相同的）非索引幾何體 */
export function mergeSimple(geos) {
  const out = new THREE.BufferGeometry();
  const total = geos.reduce((s, g) => s + g.attributes.position.count, 0);
  for (const name of Object.keys(geos[0].attributes)) {
    if (!geos.every((g) => g.attributes[name])) continue;
    const size = geos[0].attributes[name].itemSize;
    const arr = new Float32Array(total * size);
    let offset = 0;
    for (const g of geos) {
      arr.set(g.attributes[name].array, offset);
      offset += g.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
