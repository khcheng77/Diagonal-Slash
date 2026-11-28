import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';

/**
 * 同伴的方塊模型：身體一個合併幾何體（頂點色），武器另一個（攻擊時繞肩膀揮動）。
 * 每位同伴 2 個 draw call。正面朝 +z、腳底在 y=0，身高約 1.9m。
 * 每個零件：[形狀, 寬/半徑, 高, 深, x, y, z, 顏色]，形狀為 'box' 或 'cone'
 */

const SKIN = '#e8c39e';
const LEGS = '#3a2e24';

function humanoid(c) {
  return [
    ['box', 0.66, 0.72, 0.38, 0, 1.12, 0, c.body],
    ['box', 0.42, 0.42, 0.42, 0, 1.72, 0, SKIN],
    ['box', 0.3, 0.07, 0.05, 0, 1.75, 0.22, '#2a2018'],
    ['box', 0.19, 0.66, 0.2, -0.44, 1.12, 0, c.arms ?? c.body],
    ['box', 0.19, 0.66, 0.2, 0.44, 1.12, 0, c.arms ?? c.body],
    ['box', 0.24, 0.76, 0.26, -0.16, 0.38, 0, c.legs ?? LEGS],
    ['box', 0.24, 0.76, 0.26, 0.16, 0.38, 0, c.legs ?? LEGS],
  ];
}

const BODIES = {
  warrior: () => [
    ...humanoid({ body: '#7a7f88', arms: '#8a5a3a' }),
    ['box', 0.48, 0.2, 0.48, 0, 1.97, 0, '#8d9299'], // 頭盔
    ['box', 0.86, 0.16, 0.44, 0, 1.46, 0, '#5c6168'], // 肩甲
  ],
  rogue: () => [
    ...humanoid({ body: '#2f3038', arms: '#3d3d4a', legs: '#24242c' }),
    ['box', 0.5, 0.34, 0.5, 0, 1.86, -0.03, '#1f2026'], // 兜帽
    ['box', 0.44, 0.12, 0.08, 0, 1.62, 0.22, '#6b1f24'], // 面巾
  ],
  wizard: () => [
    ...humanoid({ body: '#4a3a9a', arms: '#4a3a9a', legs: '#3a2d7a' }),
    ['box', 0.72, 0.5, 0.42, 0, 0.62, 0, '#3a2d7a'], // 長袍下擺
    ['cone', 0.38, 0.62, 0, 0, 2.2, 0, '#3a2d7a'], // 尖帽
    ['box', 0.12, 0.22, 0.06, 0, 1.56, 0.22, '#e8e8e8'], // 鬍子
  ],
  priest: () => [
    ...humanoid({ body: '#ece6d2', arms: '#ece6d2', legs: '#d8d0b8' }),
    ['box', 0.7, 0.56, 0.42, 0, 0.6, 0, '#d8d0b8'], // 長袍
    ['box', 0.12, 0.5, 0.04, 0, 1.15, 0.2, '#d4a62a'], // 金色十字（直）
    ['box', 0.34, 0.1, 0.04, 0, 1.25, 0.2, '#d4a62a'], // 金色十字（橫）
  ],
  hero: () => [
    ...humanoid({ body: '#d9b23a', arms: '#c9c2b0', legs: '#2f4a8a' }),
    ['box', 0.46, 0.14, 0.46, 0, 1.98, 0, '#d9b23a'], // 金冠
    ['box', 0.7, 1.1, 0.06, 0, 1.05, -0.24, '#b02a2a'], // 披風
    ['box', 0.9, 0.16, 0.44, 0, 1.46, 0, '#c9c2b0'], // 肩甲
  ],
};

// 武器：以右肩（武器支點）為原點；手臂往下，所以武器沿 -y 延伸後再往前
const WEAPONS = {
  warrior: () => [
    ['box', 0.12, 0.2, 0.12, 0, -0.62, 0.1, '#5a3d26'], // 握柄
    ['box', 0.38, 0.08, 0.1, 0, -0.52, 0.1, '#8d9299'], // 護手
    ['box', 0.16, 1.5, 0.05, 0, 0.3, 0.1, '#d8dde3'], // 大劍劍身（往上）
  ],
  rogue: () => [
    ['box', 0.06, 0.5, 0.04, 0, -0.75, 0.22, '#c9ced6'], // 匕首
  ],
  wizard: () => [
    ['box', 0.07, 1.7, 0.07, 0, -0.2, 0.12, '#6b4a2b'], // 法杖
    ['box', 0.2, 0.2, 0.2, 0, 0.72, 0.12, '#7fd6ff'], // 寶珠
  ],
  priest: () => [
    ['box', 0.06, 0.6, 0.06, 0, -0.65, 0.18, '#8a6a3a'], // 權杖
    ['box', 0.18, 0.18, 0.18, 0, -0.32, 0.18, '#e8c04a'],
  ],
  hero: () => [
    ['box', 0.1, 0.18, 0.1, 0, -0.62, 0.12, '#3a2a1a'],
    ['box', 0.32, 0.07, 0.1, 0, -0.52, 0.12, '#d9b23a'],
    ['box', 0.12, 1.1, 0.05, 0, 0.1, 0.12, '#f0f4f8'], // 長劍
  ],
};

function build(parts) {
  const color = new THREE.Color();
  const geos = parts.map(([shape, w, h, d, x, y, z, hex]) => {
    let g;
    if (shape === 'cone') g = new THREE.ConeGeometry(w, h, 8);
    else g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    color.set(hex);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g.index ? g.toNonIndexed() : g;
  });
  return mergeGeometries(geos);
}

const cache = new Map();
const material = new THREE.MeshLambertMaterial({ vertexColors: true });

/** 建立一位同伴的模型：{ root, body, weaponPivot } */
export function createCompanionModel(kind) {
  if (!cache.has(kind)) cache.set(kind, { body: build(BODIES[kind]()), weapon: build(WEAPONS[kind]()) });
  const g = cache.get(kind);
  const root = new THREE.Group();
  root.name = `companion-${kind}`;
  const body = new THREE.Mesh(g.body, material);
  body.castShadow = false;
  root.add(body);
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.44, 1.42, 0); // 右肩
  weaponPivot.add(new THREE.Mesh(g.weapon, material));
  root.add(weaponPivot);
  return { root, body, weaponPivot };
}

export const COMPANION_KINDS = Object.keys(config.companions.types);
