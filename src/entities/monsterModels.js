import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * 各種敵人的方塊模型：多個方塊合併成一個帶頂點色的幾何體。
 * 一隻 = 1 個 mesh = 1 個 draw call，切開時也只需處理一個 mesh。
 * 正面朝 +z，腳底在 y=0。每種幾何體只建立一次並共用。
 *
 * 每個方塊：[寬, 高, 深, x, y, z, 顏色]
 */

const GOBLIN = { body: '#5d8a3a', head: '#79a84a', eyes: '#ffe14d', legs: '#3d2f22' };

function goblinParts(c) {
  return [
    [0.8, 0.8, 0.6, 0, 0.78, 0, c.body], // 軀幹
    [0.62, 0.55, 0.55, 0, 1.45, 0.02, c.head], // 頭
    [0.12, 0.28, 0.08, -0.38, 1.55, 0, c.head], // 耳
    [0.12, 0.28, 0.08, 0.38, 1.55, 0, c.head],
    [0.13, 0.1, 0.05, -0.14, 1.5, 0.3, c.eyes], // 眼
    [0.13, 0.1, 0.05, 0.14, 1.5, 0.3, c.eyes],
    [0.2, 0.62, 0.22, -0.52, 0.82, 0.06, c.body], // 手
    [0.2, 0.62, 0.22, 0.52, 0.82, 0.06, c.body],
    [0.26, 0.4, 0.3, -0.2, 0.2, 0, c.legs], // 腳
    [0.26, 0.4, 0.3, 0.2, 0.2, 0, c.legs],
  ];
}

const MODELS = {
  goblin: () => goblinParts(GOBLIN),

  // 斥候：灰藍色、紅眼、長耳
  runner: () => {
    const c = { body: '#4e6b7a', head: '#6d8c99', eyes: '#ff5b5b', legs: '#2b2b33' };
    return [
      ...goblinParts(c),
      [0.1, 0.36, 0.06, -0.44, 1.62, -0.04, c.head],
      [0.1, 0.36, 0.06, 0.44, 1.62, -0.04, c.head],
    ];
  },

  // 弓手：深綠斗篷與兜帽、背後箭袋、手持長弓
  archer: () => {
    const c = { body: '#35512a', head: '#79a84a', eyes: '#ffe14d', legs: '#3d2f22' };
    return [
      ...goblinParts(c),
      [0.7, 0.26, 0.62, 0, 1.78, -0.02, '#2a3f20'], // 兜帽
      [0.06, 1.15, 0.06, -0.64, 0.95, 0.22, '#7a5230'], // 弓
      [0.22, 0.6, 0.2, 0.18, 1.0, -0.38, '#6b4a2b'], // 箭袋
    ];
  },

  // 食人魔：寬大的紫灰色身軀、獠牙、粗壯手臂
  brute: () => {
    const c = { body: '#6f5a80', head: '#8a73a0', eyes: '#ff3b2a', legs: '#3a2d22', tusk: '#efe6cf' };
    return [
      [1.2, 1.0, 0.9, 0, 1.05, 0, c.body],
      [0.62, 0.52, 0.58, 0, 1.82, 0.12, c.head],
      [0.14, 0.09, 0.05, -0.15, 1.88, 0.42, c.eyes],
      [0.14, 0.09, 0.05, 0.15, 1.88, 0.42, c.eyes],
      [0.07, 0.16, 0.07, -0.16, 1.62, 0.43, c.tusk],
      [0.07, 0.16, 0.07, 0.16, 1.62, 0.43, c.tusk],
      [0.38, 0.95, 0.4, -0.8, 1.0, 0.08, c.body],
      [0.38, 0.95, 0.4, 0.8, 1.0, 0.08, c.body],
      [0.4, 0.56, 0.42, -0.3, 0.28, 0, c.legs],
      [0.4, 0.56, 0.42, 0.3, 0.28, 0, c.legs],
      [1.25, 0.18, 0.95, 0, 0.62, 0, '#4a3a2a'], // 腰帶
    ];
  },

  // Boss：哥布林督軍，金色王冠、肩甲、巨大木棒
  boss: () => {
    const c = { body: '#3f6b2c', head: '#6f9a46', eyes: '#ff3b2a', legs: '#2e2418', gold: '#e0b12e', armor: '#8b8f96' };
    return [
      [1.1, 1.0, 0.8, 0, 1.0, 0, c.body],
      [0.78, 0.62, 0.68, 0, 1.82, 0.04, c.head],
      [0.15, 0.1, 0.05, -0.18, 1.86, 0.39, c.eyes],
      [0.15, 0.1, 0.05, 0.18, 1.86, 0.39, c.eyes],
      [0.14, 0.34, 0.1, -0.46, 1.95, 0, c.head], // 耳
      [0.14, 0.34, 0.1, 0.46, 1.95, 0, c.head],
      [0.82, 0.16, 0.72, 0, 2.2, 0.04, c.gold], // 王冠
      [0.12, 0.2, 0.12, -0.28, 2.37, 0.3, c.gold],
      [0.12, 0.26, 0.12, 0, 2.4, 0.3, c.gold],
      [0.12, 0.2, 0.12, 0.28, 2.37, 0.3, c.gold],
      [0.45, 0.25, 0.6, -0.68, 1.45, 0, c.armor], // 肩甲
      [0.45, 0.25, 0.6, 0.68, 1.45, 0, c.armor],
      [0.3, 0.9, 0.32, -0.7, 0.95, 0.06, c.body], // 手
      [0.3, 0.9, 0.32, 0.7, 0.95, 0.06, c.body],
      [0.26, 1.5, 0.26, 0.82, 1.1, 0.45, '#6b4a2b'], // 木棒
      [0.4, 0.5, 0.4, 0.82, 1.85, 0.45, '#5a3d26'],
      [0.36, 0.52, 0.4, -0.27, 0.26, 0, c.legs],
      [0.36, 0.52, 0.4, 0.27, 0.26, 0, c.legs],
      [1.15, 0.16, 0.85, 0, 0.6, 0, c.gold], // 腰帶
    ];
  },
};

const cache = new Map();

/** 取得某種敵人的共用幾何體（已計算包圍盒） */
export function getMonsterGeometry(type = 'goblin') {
  if (cache.has(type)) return cache.get(type);
  const build = MODELS[type];
  if (!build) throw new Error(`未知的敵人模型：${type}`);
  const color = new THREE.Color();
  const geos = build().map(([w, h, d, x, y, z, hex]) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    color.set(hex);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  });
  const merged = mergeGeometries(geos);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  geos.forEach((g) => g.dispose());
  cache.set(type, merged);
  return merged;
}

export const MONSTER_TYPES = Object.keys(MODELS);
