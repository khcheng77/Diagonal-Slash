import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { rivers, roads, bridges, bridgeDeckAt, deckHeight } from '../game/waterways.js';
import { heightAt, terrainHeight } from '../game/terrain.js';
import { addSeeThrough, updateSeeCenter } from '../utils/seeThrough.js';
import { addCameraFade } from '../utils/cameraFade.js';
import { createRiverMaterial } from './riverMaterial.js';

const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * 河流、道路、橋的畫面（資料與查詢在 game/waterways.js）。
 * 全地圖各一個合併 mesh（共 3 個 draw call）：
 * - 水面：沿河的帶狀網格，水面 shader 在 riverMaterial.js（river.surface.enabled 關掉就用舊的捲動貼圖）
 * - 道路：貼地的帶狀網格（中央較亮、兩側較暗），遇到橋就斷開
 * - 橋：使用者提供的模型（每座 1 個 draw call）；載入失敗時是方塊木橋（合併成一個 mesh）
 */
export class WaterwaySystem {
  /** @param {Map<string, THREE.BufferGeometry>|null} bridgeModels 橋的模型（config.waterways.bridge.models 的名稱 → 幾何體） */
  constructor(scene, bridgeModels = null) {
    this.water = this._createWater();
    this.roads = this._createRoads();
    this.bridges = bridgeModels ? this._createModelBridges(bridgeModels) : this._createBridges();
    for (const m of [this.water, this.roads, this.bridges]) if (m) scene.add(m);
  }

  _createWater() {
    const rc = config.waterways.river;
    const positions = [];
    const uvs = [];
    const coords = []; // aRiver：橫向、沿河距離與半寬（公尺）
    const index = [];
    for (const river of rivers) {
      const { pts, level } = river;
      const w = river.halfWidth + 0.8; // 稍微伸進河岸，邊緣不會露縫
      let along = 0;
      const base = positions.length / 3;
      for (let i = 0; i < river.wetTo; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = -(b.z - a.z) / len;
        const nz = (b.x - a.x) / len;
        if (i > 0) along += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        const y = level[i] - 0.04;
        positions.push(pts[i].x + nx * w, y, pts[i].z + nz * w, pts[i].x - nx * w, y, pts[i].z - nz * w);
        coords.push(w, along, river.halfWidth, -w, along, river.halfWidth);
        uvs.push(0, along / rc.rippleScale, 1, along / rc.rippleScale);
        if (i > 0) {
          const k = base + (i - 1) * 2;
          index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('aRiver', new THREE.Float32BufferAttribute(coords, 3));
    geo.setIndex(index);
    geo.computeBoundingSphere();
    const mat = rc.surface.enabled ? createRiverMaterial() : new THREE.MeshLambertMaterial({
      color: rc.color,
      map: rippleTexture(),
      transparent: true,
      opacity: rc.opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'rivers';
    mesh.renderOrder = 1;
    return mesh;
  }

  _createRoads() {
    const rd = config.waterways.road;
    const positions = [];
    const colors = [];
    const index = [];
    const center = new THREE.Color(rd.color);
    const edge = new THREE.Color(rd.edgeColor);
    const half = rd.width / 2;
    for (const road of roads) {
      const { pts } = road;
      let prevBase = -1;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        // 橋上不畫路面（橋自己有橋面）
        if (bridgeDeckAt(p.x, p.z, -0.05) !== null) {
          prevBase = -1;
          continue;
        }
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = -(b.z - a.z) / len;
        const nz = (b.x - a.x) / len;
        const base = positions.length / 3;
        // 左、中、右三個頂點，各自貼合地面
        for (const [o, col] of [[half, edge], [0, center], [-half, edge]]) {
          const x = p.x + nx * o;
          const z = p.z + nz * o;
          positions.push(x, heightAt(x, z) + rd.lift, z);
          // 一點點明暗變化，看起來不會太平
          _c.copy(col).offsetHSL(0, 0, (((i * 37) % 11) / 11 - 0.5) * 0.04);
          colors.push(_c.r, _c.g, _c.b);
        }
        if (prevBase >= 0) {
          const k = prevBase;
          index.push(k, base, k + 1, k + 1, base, base + 1, k + 1, base + 1, k + 2, k + 2, base + 1, base + 2);
        }
        prevBase = base;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'roads';
    return mesh;
  }

  /** 模型橋：橋頭對到路面高度，橋墩底部往下拉到河床 */
  _createModelBridges(models) {
    const bc = config.waterways.bridge;
    this.seeCenter = { value: new THREE.Vector3(0, 0, -1e6) };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    addSeeThrough(mat, this.seeCenter, bc.seeThrough, 'bridge');
    addCameraFade(mat, 'bridge');
    const group = new THREE.Group();
    group.name = 'bridges';
    for (const b of bridges) {
      const { def } = b;
      const geo = models.get(b.model).clone();
      const base = b.end - def.deck[0][1] * def.scale; // 模型 y=0 的世界高度
      const drop = Math.max(0, base - (b.bed - 0.3));
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        pos.setXYZ(i, pos.getX(i) * def.scale, y * def.scale - (y < def.legTop ? drop : 0), pos.getZ(i) * def.scale);
      }
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(b.x, base, b.z);
      mesh.rotation.y = Math.atan2(-b.uz, b.ux);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  /** 鏡頭更新後：橋的塔樓、屋頂擋到玩家時透明 */
  updateSeeThrough(pos, camera) {
    if (this.seeCenter) updateSeeCenter(this.seeCenter, pos, config.waterways.bridge.seeThrough.height, camera);
  }

  _createBridges() {
    if (bridges.length === 0) return null;
    const bc = config.waterways.bridge;
    const plank = new THREE.Color(bc.plankColor);
    const beam = new THREE.Color(bc.beamColor);
    const parts = [];
    const box = (x, y, z, sx, sy, sz, yaw, pitch, color) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      _q.setFromAxisAngle(Y_AXIS, yaw);
      _qp.setFromAxisAngle(X_AXIS, pitch);
      _q.multiply(_qp);
      _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1));
      g.applyMatrix4(_m);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      parts.push(g);
    };

    for (const b of bridges) {
      const yaw = Math.atan2(b.ux, b.uz);
      const len = b.half * 2;
      const vx = -b.uz; // 橫向單位向量
      const vz = b.ux;
      const at = (t, side) => {
        const along = -b.half + len * t;
        return [b.x + b.ux * along + vx * side, deckHeight(b, t), b.z + b.uz * along + vz * side];
      };
      const slope = (t) => {
        const e = 0.01;
        return Math.atan2(deckHeight(b, Math.min(1, t + e)) - deckHeight(b, Math.max(0, t - e)), len * (Math.min(1, t + e) - Math.max(0, t - e)));
      };
      // 木板：每 0.5 公尺一片，深淺交錯
      const nPlanks = Math.max(4, Math.round(len / 0.5));
      for (let k = 0; k < nPlanks; k++) {
        const t = (k + 0.5) / nPlanks;
        const [x, y, z] = at(t, 0);
        _c.copy(plank).offsetHSL(0, 0, k % 2 ? -0.03 : 0.02);
        box(x, y - 0.07, z, b.halfWidth * 2, 0.14, (len / nPlanks) * 0.94, yaw, -slope(t), _c.clone());
      }
      // 側樑、欄杆：分段跟著橋面曲線
      const nSeg = Math.max(2, Math.round(len / bc.postSpacing));
      for (const side of [-b.halfWidth, b.halfWidth]) {
        for (let k = 0; k <= nSeg; k++) {
          const t = k / nSeg;
          const [x, y, z] = at(t, side);
          box(x, y + 0.45, z, 0.16, 1.0, 0.16, yaw, 0, beam); // 欄杆柱
          // 水中的橋墩（橋頭不需要）
          if (k > 0 && k < nSeg) {
            const ground = terrainHeight(x, z);
            const h = y - ground;
            if (h > 0.4) box(x, ground + h / 2 - 0.1, z, 0.3, h, 0.3, yaw, 0, beam);
          }
          if (k === nSeg) continue;
          const tm = (k + 0.5) / nSeg;
          const [mx, my, mz] = at(tm, side);
          const segLen = (len / nSeg) * 1.02 / Math.cos(slope(tm));
          box(mx, my - 0.2, mz, 0.22, 0.26, segLen, yaw, -slope(tm), beam); // 側樑
          box(mx, my + 0.9, mz, 0.1, 0.1, segLen, yaw, -slope(tm), beam); // 扶手
        }
      }
    }
    const geo = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.receiveShadow = true;
    mesh.name = 'bridges';
    return mesh;
  }

  /** 地形改變了（隕坑）：道路重新貼地 */
  rebuildRoads() {
    const fresh = this._createRoads();
    fresh.material.dispose();
    this.roads.geometry.dispose();
    this.roads.geometry = fresh.geometry;
  }

  /** 水紋往下游流動 */
  update(dt) {
    const mat = this.water.material;
    if (mat.map) mat.map.offset.y -= config.waterways.river.flowSpeed * dt;
    else mat.userData.uniforms.uTime.value += dt;
  }

  /** 降級：少算一層細波紋 */
  setFine(on) {
    const u = this.water.material.userData.uniforms;
    if (u) u.uFine.value = on ? 1 : 0;
  }
}

/** 水紋貼圖：淡淡的橫向亮紋（沿河方向重複） */
function rippleTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c8d8e0';
  ctx.fillRect(0, 0, 64, 128);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineCap = 'round';
  // 固定的「隨機」紋路（決定性）
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 22; i++) {
    const x = rnd() * 64;
    const y = rnd() * 128;
    const w = 6 + rnd() * 16;
    ctx.lineWidth = 1 + rnd() * 1.5;
    ctx.globalAlpha = 0.35 + rnd() * 0.5;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.quadraticCurveTo(x, y - 2, x + w / 2, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
