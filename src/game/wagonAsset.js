import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { config } from '../config.js';

/** 頂點的零件種類（aPart）：0 不動、1 車輪、2～5 馬腿（前 +x、前 −x、後 +x、後 −x） */
export const PART = { static: 0, wheel: 1, leg: 2 };

const _loader = new GLTFLoader();
const ONES = [1, 1, 1, 1];

/**
 * 載入一台車（商隊馬車、王國之心的皇家馬車）：def.parts 每個是一個 glb 檔（scale、rotY、offset 擺好位置），
 * 所有零件（各自的材質顏色）合併成一個有頂點色的幾何體（non-indexed，position／normal／color），只用 1 個 draw call。
 * 材質顏色已經是線性色彩空間，直接當頂點色。
 * 模型是合併過的一整塊，所以每個檔案在自己的座標裡依「連通的零件」分出車輪與馬腿（part.legs），
 * 每個頂點多兩個屬性 aPart（零件種類）、aPivot（旋轉支點），由 VehicleParts 在頂點 shader 轉動。
 * 也可以用 part.named 直接指定會動的零件（依 glTF 節點名稱，例如公主的手腳）：[{ nodes: [...], pivot: [x, y, z] }]，
 * 第 i 組＝aPart 2＋i（和馬腿共用同一套 uniform），pivot 是原檔座標（乘 scale 前）。
 * @param {object} def config 的車輛設定：{ parts: [{ file, scale?, rotY?, offset?, legs?, named? }], offsetZ?, animation }
 * @returns {Promise<THREE.BufferGeometry>}
 */
export async function loadVehicleAsset(def) {
  const a = def.animation;
  const loaded = await Promise.all(def.parts.map((part) => _loader.loadAsync(import.meta.env.BASE_URL + part.file)));
  const geos = [];
  def.parts.forEach((part, k) => {
    const scene = loaded[k].scene;
    scene.updateMatrixWorld(true);
    const meshes = [];
    const scale = new THREE.Matrix4().makeScale(part.scale ?? 1, part.scale ?? 1, part.scale ?? 1);
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = deinterleave(o.geometry.clone());
      g.applyMatrix4(o.matrixWorld).applyMatrix4(scale);
      if (!g.attributes.normal) g.computeVertexNormals();
      // 多個 primitive 的節點：GLTFLoader 把 mesh 命名成「節點名_1、_2…」
      meshes.push({ geo: g, material: o.material, name: o.name.replace(/_\d+$/, ''), comps: part.named ? null : findComponents(g) });
    });
    if (!meshes.length) throw new Error(`${part.file} 裡沒有 mesh`);
    if (a.enabled && part.named) markNamedParts(meshes, part.named, part.scale ?? 1);
    else if (a.enabled) classifyParts(meshes, a, part.legs);
    // 擺到車上的位置：轉 rotY、平移 offset＋整台的 offsetZ（支點一起）
    const place = new THREE.Matrix4().makeRotationY(part.rotY ?? 0);
    const [ox, oy, oz] = part.offset ?? [0, 0, 0];
    place.setPosition(ox, oy, oz + (def.offsetZ ?? 0));
    for (const { geo, material } of meshes) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.applyMatrix4(place);
      const color = material?.color ?? new THREE.Color(1, 1, 1);
      const arr = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < arr.length; i += 3) color.toArray(arr, i);
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', g.attributes.position);
      out.setAttribute('normal', g.attributes.normal);
      out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      if (g.attributes.aPart) {
        const pivot = g.attributes.aPivot;
        const v = new THREE.Vector3();
        for (let i = 0; i < pivot.count; i++) v.fromBufferAttribute(pivot, i).applyMatrix4(place).toArray(pivot.array, i * 3);
        out.setAttribute('aPart', g.attributes.aPart);
        out.setAttribute('aPivot', pivot);
      }
      geos.push(out);
    }
  });
  return mergeColored(geos);
}

/** 橋（config.waterways.bridge）：載入有用到的模型，名稱 → 合併好的幾何體 */
export async function loadBridgeAssets() {
  const { use, models } = config.waterways.bridge;
  const names = [...new Set(Object.values(use))];
  const geos = await Promise.all(names.map((n) => loadVehicleAsset({ parts: [{ file: models[n].file }], animation: { enabled: false } })));
  return new Map(names.map((n, i) => [n, geos[i]]));
}

/** 商隊的馬車（config.quests.escort.wagonModel） */
export const loadWagonAsset = () => loadVehicleAsset(config.quests.escort.wagonModel);

/** 交錯排列（interleaved）的頂點屬性換成一般的陣列，後面才能直接合併 */
function deinterleave(geo) {
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (!attr.isInterleavedBufferAttribute) continue;
    const n = attr.count;
    const size = attr.itemSize;
    const arr = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) arr[i * size + k] = attr.getComponent(i, k);
    geo.setAttribute(name, new THREE.BufferAttribute(arr, size, attr.normalized));
  }
  return geo;
}

/** 依節點名稱標出會動的零件：第 i 組 aPart＝2＋i，支點＝pivot × scale */
function markNamedParts(meshes, named, scale) {
  for (const m of meshes) {
    const n = m.geo.attributes.position.count;
    const part = new Float32Array(n);
    const pivot = new Float32Array(n * 3);
    const k = named.findIndex((g) => g.nodes.includes(m.name));
    if (k >= 0) {
      part.fill(PART.leg + k);
      for (let i = 0; i < n; i++) named[k].pivot.forEach((v, a) => (pivot[i * 3 + a] = v * scale));
    }
    m.geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    m.geo.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3));
  }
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

/**
 * 標出車輪與馬腿的頂點（aPart／aPivot）。
 * 車輪：一個水平方向很薄、另外兩個方向都超過 wheelMinSize、底部貼地的零件是輪框，中心靠近輪框中心的零件（輻條、輪轂）跟著轉；
 * 支點是輪軸中心，車輪半徑＝支點高度（shader 用它把走過的距離換成角度）。
 * 馬腿（legs 有設定時）：legs.materials 的零件、頂端低於 legMaxTop、不在中線上，依 legs.splitZ 分前後、x 正負分左右。
 */
function classifyParts(meshes, a, legsDef) {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  const wheels = [];
  for (const m of meshes) {
    for (const comp of m.comps) {
      comp.box.getSize(size);
      const thin = Math.min(size.x, size.z);
      const wide = Math.max(size.x, size.z);
      if (size.y > a.wheelMinSize && wide > a.wheelMinSize && thin < size.y * 0.3 && comp.box.min.y < a.wheelGround) {
        const c = comp.box.getCenter(new THREE.Vector3());
        if (!wheels.some((w) => w.distanceTo(c) < a.wheelJoin)) wheels.push(c);
      }
    }
  }
  const legs = [[], [], [], []];
  for (const m of meshes) {
    const n = m.geo.attributes.position.count;
    const part = new Float32Array(n);
    const pivot = new Float32Array(n * 3);
    m.geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    m.geo.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3));
    const legMat = !!legsDef?.materials.includes(m.material?.name);
    for (const comp of m.comps) {
      comp.box.getCenter(center);
      const wheel = wheels.find((w) => w.distanceTo(center) < a.wheelJoin);
      if (wheel) {
        for (const i of comp.verts) {
          part[i] = PART.wheel;
          wheel.toArray(pivot, i * 3);
        }
      } else if (legMat && comp.box.max.y < a.legMaxTop && Math.abs(center.x) > a.legMinAbsX) {
        legs[(center.z > legsDef.splitZ ? 0 : 2) + (center.x > 0 ? 0 : 1)].push({ comp, part, pivot });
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
 * 讓材質支援 aPart／aPivot：車輪繞支點的 x 軸轉 uWheel（走過的距離）÷ 支點高度（車輪半徑）、馬腿 i 轉 uLegs[i]（法線一起轉）。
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
  if (aPart > 0.5 && aPart < 1.5) ang = uWheel / max(aPivot.y, 0.05);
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

/**
 * 車輪與馬腿的動畫：update(走了多遠, 是否在走, frameDt) 更新 uniforms。
 * 給一般材質與陰影的深度材質都套上同一組 uniforms（仍是 1 個 draw call）。
 */
export class VehicleParts {
  constructor(mesh, material, animation) {
    this.animation = animation;
    this.uniforms = { uWheel: { value: 0 }, uLegs: { value: new THREE.Vector4() } };
    this.enabled = !!mesh.geometry.attributes.aPart;
    this.travel = 0;
    this.swing = 0;
    if (!this.enabled) return;
    patchWagonMaterial(material, this.uniforms);
    mesh.customDepthMaterial = patchWagonMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), this.uniforms);
  }

  /** 車輪依走過的距離轉；馬腿斜對角兩兩一組擺動（前 +x 與後 −x 一組），起步／停下時擺幅漸變 */
  update(step, moving, frameDt) {
    if (!this.enabled) return;
    const a = this.animation;
    if (step < 2) this.travel += step; // 傳送或重新出發時不要一口氣轉很多圈
    this.uniforms.uWheel.value = this.travel;
    this.swing += ((moving ? 1 : 0) - this.swing) * (1 - Math.exp(-a.swingSharpness * frameDt));
    const s = Math.sin((this.travel / a.stride) * Math.PI * 2) * a.legSwing * this.swing;
    const k = a.swingScale ?? ONES; // 每組的擺幅倍率（例如公主的手臂擺得比腿小）
    this.uniforms.uLegs.value.set(s * k[0], -s * k[1], -s * k[2], s * k[3]);
  }

  reset() {
    this.swing = 0;
  }
}
