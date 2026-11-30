import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

/** 每種招牌只畫一次 canvas，所有村莊共用同一張貼圖與材質 */
const materials = new Map();

function signMaterial(kind) {
  if (materials.has(kind)) return materials.get(kind);
  const s = config.landmarks[kind];
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = s.bg;
  ctx.strokeStyle = s.border;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 112, 24);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = s.fg;
  ctx.font = 'bold 60px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.text, 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthWrite: false }) // 受霧影響：遠方村莊的招牌不會浮在霧上;
  materials.set(kind, mat);
  return mat;
}

/**
 * 地標建築（'guild'|'shop'|'chapel'）門口上方的招牌：同樣的形狀、大小、高度，只有顏色與文字依種類不同。
 * @param {THREE.Scene} scene
 * @param {'guild'|'shop'|'chapel'} kind
 * @param {{x: number, z: number, rot?: number}} place 建築中心與門的方向（度，門朝區域 +z）
 */
export function addLandmarkSign(scene, kind, place) {
  const g = config.landmarks.sign;
  const rot = THREE.MathUtils.degToRad(place.rot ?? 0);
  const off = config.landmarks[kind].signOffset;
  const sprite = new THREE.Sprite(signMaterial(kind));
  sprite.scale.set(g.width, g.height, 1);
  const x = place.x + Math.sin(rot) * off;
  const z = place.z + Math.cos(rot) * off;
  sprite.position.set(x, heightAt(place.x, place.z) + g.height3d, z);
  sprite.name = `${kind}-sign`;
  scene.add(sprite);
  return sprite;
}
