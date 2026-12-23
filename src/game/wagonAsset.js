import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';

/**
 * 載入商隊的貨車模型，把所有零件（各自的材質顏色）合併成一個有頂點色的幾何體（non-indexed，position／normal／color），
 * 讓 Caravan 跟內建的馬一起合併成 1 個 draw call。材質顏色已經是線性色彩空間，直接當頂點色。
 * @returns {Promise<THREE.BufferGeometry>}
 */
export async function loadWagonAsset() {
  const c = config.quests.escort.wagonModel;
  const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + c.file);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    const color = o.material?.color ?? new THREE.Color(1, 1, 1);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) color.toArray(arr, i);
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', g.attributes.position);
    out.setAttribute('normal', g.attributes.normal);
    out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(out);
  });
  if (!parts.length) throw new Error('貨車模型裡沒有 mesh');
  const geo = mergeColored(parts);
  geo.translate(0, 0, c.offsetZ);
  return geo;
}

/** 合併 non-indexed 的 position／normal／color 幾何體 */
export function mergeColored(geos) {
  const total = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}
