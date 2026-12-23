import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';

/** 頂點的零件種類（aPart）：0 不動、1 車輪、2～5 馬腿（前 +x、前 −x、後 +x、後 −x） */
export const PART = { static: 0, wheel: 1, leg: 2 };

/**
 * 載入商隊的馬車模型，把所有零件（各自的材質顏色）合併成一個有頂點色的幾何體（non-indexed，position／normal／color），
 * 讓 Caravan 只用 1 個 draw call。材質顏色已經是線性色彩空間，直接當頂點色。
 * 模型是合併過的一整塊，所以依「連通的零件」分出車輪與馬腿：每個頂點多兩個屬性 aPart（零件種類）、aPivot（旋轉支點），
 * 由 Caravan 的頂點 shader 轉動（wagonModel.animation）。
 * @returns {Promise<THREE.BufferGeometry>} userData.wheelRadius：車輪半徑（沒有偵測到車輪時是 0）
 */
export async function loadWagonAsset() {
  const c = config.quests.escort.wagonModel;
  const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + c.file);
  gltf.scene.updateMatrixWorld(true);
  const meshes = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    meshes.push({ geo: g, material: o.material, comps: findComponents(g) });
  });
  if (!meshes.length) throw new Error('馬車模型裡沒有 mesh');
  const wheelRadius = c.animation.enabled ? classifyParts(meshes, c.animation) : 0;

  const parts = meshes.map(({ geo, material }) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const color = material?.color ?? new THREE.Color(1, 1, 1);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) color.toArray(arr, i);
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', g.attributes.position);
    out.setAttribute('normal', g.attributes.normal);
    out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    out.setAttribute('aPart', g.attributes.aPart);
    out.setAttribute('aPivot', g.attributes.aPivot);
    return out;
  });
  const geo = mergeColored(parts);
  geo.translate(0, 0, c.offsetZ);
  // 支點跟著模型一起挪
  const pivot = geo.attributes.aPivot;
  if (pivot) for (let i = 0; i < pivot.count; i++) pivot.setZ(i, pivot.getZ(i) + c.offsetZ);
  geo.userData.wheelRadius = wheelRadius;
  return geo;
}

/** 連通的零件：頂點位置相同就當成同一點（合併的模型沒有共用頂點），再沿三角形併在一起 */
function findComponents(geo) {
  const pos = geo.attributes.position;
  const n = pos.count;
  const idx = geo.index ? geo.index.array : Uint32Array.from({ length: n }, (_, i) => i);
  const par = new Int32Array(n).map((_, i) => i);
  const find = (i) => {
    while (par[i] !== i) i = par[i] = par[par[i]];
    return i;
  };
  const weld = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    if (weld.has(k)) par[find(i)] = find(weld.get(k));
    else weld.set(k, i);
  }
  for (let t = 0; t < idx.length; t += 3) {
    par[find(idx[t + 1])] = find(idx[t]);
    par[find(idx[t + 2])] = find(idx[t]);
  }
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, { verts: [], box: new THREE.Box3() });
    const g = groups.get(r);
    g.verts.push(i);
    g.box.expandByPoint(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  return [...groups.values()];
}

/** 標出車輪與馬腿的頂點（aPart／aPivot），回傳車輪半徑 */
function classifyParts(meshes, a) {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  // 輪框：yz 都夠大、x 很薄、底部貼地
  const wheels = [];
  for (const m of meshes) {
    for (const comp of m.comps) {
      comp.box.getSize(size);
      if (size.y > a.wheelMinSize && size.z > a.wheelMinSize && size.x < size.y * 0.3 && comp.box.min.y < 0.05) {
        const c = comp.box.getCenter(new THREE.Vector3());
        if (!wheels.some((w) => w.distanceTo(c) < a.wheelJoin)) wheels.push(c);
      }
    }
  }
  const radius = wheels.length ? wheels.reduce((s, w) => s + w.y, 0) / wheels.length : 0;
  // 馬腿：依前後、左右分成四隻，支點在那隻腿最上緣往下 hipDrop
  const legs = [[], [], [], []];
  for (const m of meshes) {
    const n = m.geo.attributes.position.count;
    const part = new Float32Array(n);
    const pivot = new Float32Array(n * 3);
    m.geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    m.geo.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3));
    const legMat = a.legMaterials.includes(m.material?.name);
    for (const comp of m.comps) {
      comp.box.getCenter(center);
      const wheel = wheels.find((w) => w.distanceTo(center) < a.wheelJoin);
      if (wheel) {
        for (const i of comp.verts) {
          part[i] = PART.wheel;
          wheel.toArray(pivot, i * 3);
        }
      } else if (legMat && comp.box.max.y < a.legMaxTop && Math.abs(center.x) > a.legMinAbsX) {
        legs[(center.z > a.legSplitZ ? 0 : 2) + (center.x > 0 ? 0 : 1)].push({ comp, part, pivot });
      }
    }
  }
  legs.forEach((list, leg) => {
    if (!list.length) return;
    const top = list.reduce((best, e) => (e.comp.box.max.y > best.comp.box.max.y ? e : best));
    const hip = top.comp.box.getCenter(new THREE.Vector3());
    hip.y = top.comp.box.max.y - a.hipDrop;
    for (const { comp, part, pivot } of list) {
      for (const i of comp.verts) {
        part[i] = PART.leg + leg;
        hip.toArray(pivot, i * 3);
      }
    }
  });
  return radius;
}

/** 合併 non-indexed 的 position／normal／color（＋選填的 aPart／aPivot）幾何體 */
export function mergeColored(geos) {
  const total = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const part = new Float32Array(total);
  const pivot = new Float32Array(total * 3);
  const animated = geos.some((g) => g.attributes.aPart);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    if (g.attributes.aPart) {
      part.set(g.attributes.aPart.array, o);
      pivot.set(g.attributes.aPivot.array, o * 3);
    }
    o += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (animated) {
    geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    geo.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3));
  }
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 讓材質支援 aPart／aPivot：車輪繞支點的 x 軸轉 uWheel、馬腿 i 轉 uLegs[i]（法線一起轉）。
 * 同一組 uniforms 可以給一般材質與陰影用的深度材質共用。
 */
export function patchWagonMaterial(material, uniforms) {
  material.customProgramCacheKey = () => 'caravanParts';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWheel = uniforms.uWheel;
    shader.uniforms.uLegs = uniforms.uLegs;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aPart;
attribute vec3 aPivot;
uniform float uWheel;
uniform vec4 uLegs;
mat3 caravanPartRot() {
  float ang = 0.0;
  if (aPart > 0.5 && aPart < 1.5) ang = uWheel;
  else if (aPart > 1.5) ang = uLegs[int(aPart + 0.5) - 2];
  float c = cos(ang), s = sin(ang);
  return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
}`,
      )
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = caravanPartRot() * objectNormal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = caravanPartRot() * (position - aPivot) + aPivot;');
  };
  return material;
}
