import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';
import { addCameraFade } from '../utils/cameraFade.js';
import { addSeeThrough } from '../utils/seeThrough.js';

/**
 * 使用者提供的中世紀素材組（城牆、城門、巢穴、地標、村莊小物、闊葉樹、邊境城門），
 * 由 scripts/prepare-set-assets.mjs 打包成一個檔案。
 * @returns {Promise<Map<string, THREE.BufferGeometry>>} 名稱 → 幾何體（non-indexed；position／normal／color（線性）／aGlow（1＝發光材質））
 */
export async function loadSetAssets() {
  const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + config.setModels.file);
  gltf.scene.updateMatrixWorld(true);
  const out = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const n = src.attributes.position.count;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const glow = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = src.attributes.position.getComponent(i, k);
        nor[i * 3 + k] = src.attributes.normal.getComponent(i, k);
        col[i * 3 + k] = src.attributes.color.getComponent(i, k);
      }
      glow[i] = src.attributes.color.getComponent(i, 3) < 0.5 ? 1 : 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    geo.applyMatrix4(o.matrixWorld); // 還原量化的縮放與位移
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    out.set(o.name, geo);
  });
  return out;
}

/**
 * 素材組共用的材質：頂點色＋發光的部分（aGlow）自發光。
 * @param {string} key shader 快取的名稱
 * @param {{ value: THREE.Vector3 }|null} seeCenter 有給就加上「擋住玩家時透明」（utils/seeThrough.js）
 */
export function createSetMaterial(key, seeCenter = null) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = key;
  if (seeCenter) addSeeThrough(mat, seeCenter, config.setModels.seeThrough, 'set');
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aGlow;\nvarying float vGlow;\nvoid main() {\n  vGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vGlow;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * vGlow * ${config.setModels.glow.toFixed(2)};`);
  };
  mat.customProgramCacheKey = () => `${seeCenter ? prevKey() : ''}|set-glow`;
  return addCameraFade(mat, 'set');
}

/**
 * 碰撞用的格子：把幾何體在 yMin～yMax 之間的三角形灑點，記下佔到的格子（區域座標）。
 * 回傳 [x, z][]（格子中心）。
 */
export function footprintCells(geo, cell, yMin, yMax) {
  const p = geo.attributes.position;
  const found = new Map();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < p.count; t += 3) {
    a.fromBufferAttribute(p, t);
    b.fromBufferAttribute(p, t + 1).sub(a);
    c.fromBufferAttribute(p, t + 2).sub(a);
    if (Math.max(a.y, a.y + b.y, a.y + c.y) < yMin || Math.min(a.y, a.y + b.y, a.y + c.y) > yMax) continue;
    const n = Math.ceil((Math.max(b.length(), c.length(), b.distanceTo(c)) / cell) * 1.5) + 1;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const y = a.y + (b.y * i + c.y * j) / n;
        if (y < yMin || y > yMax) continue;
        const ix = Math.round((a.x + (b.x * i + c.x * j) / n) / cell);
        const iz = Math.round((a.z + (b.z * i + c.z * j) / n) / cell);
        found.set(`${ix},${iz}`, [ix * cell, iz * cell]);
      }
    }
  }
  return [...found.values()];
}
