import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { AnimatedModel } from './AnimatedModel.js';
import { characterModelOptions } from '../game/characterAssets.js';

const _p = new THREE.Vector3();
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * 護送任務的商隊：一輛馬車（馬＋車廂＋帆布篷＋車輪，合併成一個有頂點色的 mesh）與走在旁邊的商人。
 * - 沿著 QuestSystem 給的路線（折線）前進；位置由 QuestSystem 推進（distance），這裡只負責外觀與插值
 * - 對怪物來說它是一個攻擊目標：position（馬車中心）、bodyRadius、alive、isCaravan
 * - 玩家與同伴的攻擊不會打到它（它不在怪物清單裡）
 * 本地座標：+z 是前進方向（馬在前面）。
 */
export class Caravan {
  /**
   * @param {THREE.Scene} scene
   * @param {object|null} merchantModel characterAssets 的模型；沒有就用方塊人
   */
  constructor(scene, merchantModel) {
    const c = config.quests.escort;
    this.isCaravan = true;
    this.alive = true;
    this.bodyRadius = c.bodyRadius;
    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.pitch = 0;
    this.moving = false;
    this.hp = 1;
    this.maxHp = 1;
    this.flashTimer = 0;
    this._bob = 0;

    this.object = new THREE.Group();
    this.object.name = 'caravan';
    this.wagonMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: c.flashColor, emissiveIntensity: 0 });
    this.wagon = new THREE.Mesh(buildWagon(c.colors), this.wagonMat);
    this.wagon.castShadow = true;
    this.object.add(this.wagon);

    // 商人：走在馬車旁邊（有動畫模型就用模型）
    this.merchant = new THREE.Group();
    this.merchant.position.set(c.merchant.side, 0, c.merchant.forward);
    this.object.add(this.merchant);
    this.anim = null;
    if (merchantModel) {
      this.anim = new AnimatedModel(merchantModel, characterModelOptions(merchantModel, c.merchant));
      this.anim.setLook(new THREE.Color(c.merchant.tint), new THREE.Color(0, 0, 0), 0);
      this.anim.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      this.merchant.add(this.anim.root);
      this.anim.play('Idle');
    } else {
      const body = new THREE.Mesh(UNIT_BOX, new THREE.MeshLambertMaterial({ color: c.merchant.tint }));
      body.scale.set(0.55, 1.5, 0.4);
      body.position.y = 0.75;
      this.merchant.add(body);
    }
    this.object.visible = false;
    scene.add(this.object);
  }

  /** 出發：放在路線起點、補滿血 */
  start(x, z, yaw, hp) {
    this.position.set(x, heightAt(x, z), z);
    this.prevPosition.copy(this.position);
    this.yaw = this.prevYaw = yaw;
    this.hp = this.maxHp = hp;
    this.alive = true;
    this.flashTimer = 0;
    this.object.visible = true;
  }

  hide() {
    this.alive = false;
    this.object.visible = false;
  }

  /** 被怪物打中（傷害由 QuestSystem 扣） */
  flash() {
    this.flashTimer = 0.18;
  }

  render(alpha, frameDt) {
    if (!this.object.visible) return;
    _p.lerpVectors(this.prevPosition, this.position, alpha);
    this._bob += frameDt * (this.moving ? 9 : 0);
    this.object.position.copy(_p);
    const dy = this.yaw - this.prevYaw;
    const wrapped = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.object.rotation.set(0, this.prevYaw + wrapped * alpha, 0, 'YXZ');
    this.wagon.rotation.x = -this.pitch;
    this.wagon.position.y = this.moving ? Math.abs(Math.sin(this._bob)) * 0.04 : 0;
    this.flashTimer = Math.max(0, this.flashTimer - frameDt);
    this.wagonMat.emissiveIntensity = this.flashTimer > 0 ? 0.6 : 0;
    // 商人站在地面上（地形起伏時不要浮空或陷進去）
    const s = Math.sin(this.object.rotation.y);
    const co = Math.cos(this.object.rotation.y);
    const mx = _p.x + this.merchant.position.x * co + this.merchant.position.z * s;
    const mz = _p.z - this.merchant.position.x * s + this.merchant.position.z * co;
    this.merchant.position.y = heightAt(mx, mz) - _p.y;
    if (this.anim) {
      const want = this.moving ? 'Walk' : 'Idle';
      if (this._clip !== want && this.anim.has(want)) {
        this.anim.play(want);
        this._clip = want;
      }
      this.anim.update(frameDt);
      if (this.flashTimer > 0) this.anim.setLook(new THREE.Color(config.quests.escort.merchant.tint), new THREE.Color(config.quests.escort.flashColor), 0.5);
      else if (this._flashing) this.anim.setLook(new THREE.Color(config.quests.escort.merchant.tint), new THREE.Color(0, 0, 0), 0);
      this._flashing = this.flashTimer > 0;
    }
  }
}

/** 馬車：車廂、帆布篷、四個車輪、車轅與一匹馬（全部合併成一個幾何體） */
function buildWagon(colors) {
  const parts = [];
  const box = (w, h, l, x, y, z, color, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    if (rx) g.rotateX(rx);
    parts.push(paint(g.translate(x, y, z), color));
  };
  // 車廂（中心在原點附近，往後一點）
  box(1.6, 0.3, 2.6, 0, 0.8, -0.4, colors.wood);
  box(0.08, 0.35, 2.6, 0.78, 1.1, -0.4, colors.darkWood);
  box(0.08, 0.35, 2.6, -0.78, 1.1, -0.4, colors.darkWood);
  box(1.6, 0.35, 0.08, 0, 1.1, -1.7, colors.darkWood);
  // 帆布篷：半圓柱，沿 z
  const cover = new THREE.CylinderGeometry(0.82, 0.82, 2.2, 10, 1, true, -Math.PI / 2, Math.PI);
  cover.rotateX(-Math.PI / 2); // 半圓朝上
  parts.push(paint(cover.translate(0, 1.2, -0.5), colors.canvas));
  // 篷的骨架
  for (const z of [-1.55, 0.55]) {
    const rib = new THREE.TorusGeometry(0.84, 0.04, 4, 10, Math.PI);
    parts.push(paint(rib.translate(0, 1.2, z), colors.darkWood));
  }
  // 車尾的貨箱
  box(0.55, 0.45, 0.5, 0.35, 1.18, -1.95, colors.crate);
  box(0.45, 0.4, 0.45, -0.3, 1.15, -2.0, colors.crate);
  // 車輪
  for (const [x, z] of [[0.9, 0.45], [-0.9, 0.45], [0.9, -1.25], [-0.9, -1.25]]) {
    const w = new THREE.CylinderGeometry(0.45, 0.45, 0.14, 12);
    w.rotateZ(Math.PI / 2);
    parts.push(paint(w.translate(x, 0.45, z), colors.darkWood));
  }
  box(2.0, 0.08, 0.08, 0, 0.45, 0.45, colors.darkWood);
  box(2.0, 0.08, 0.08, 0, 0.45, -1.25, colors.darkWood);
  // 車轅：從車廂前緣伸到馬的兩側
  box(0.07, 0.07, 1.6, 0.42, 0.85, 1.6, colors.darkWood);
  box(0.07, 0.07, 1.6, -0.42, 0.85, 1.6, colors.darkWood);
  // 馬：身體、脖子、頭、四條腿、尾巴、鬃毛
  box(0.55, 0.65, 1.35, 0, 1.25, 2.3, colors.horse);
  box(0.32, 0.75, 0.38, 0, 1.75, 2.95, colors.horse, -0.5);
  box(0.28, 0.3, 0.62, 0, 2.08, 3.25, colors.horse, 0.35);
  box(0.1, 0.42, 0.3, 0, 1.95, 2.8, colors.mane, -0.5);
  for (const [x, z] of [[0.18, 2.8], [-0.18, 2.8], [0.18, 1.8], [-0.18, 1.8]]) box(0.14, 0.95, 0.16, x, 0.48, z, colors.horse);
  box(0.1, 0.55, 0.1, 0, 1.15, 1.55, colors.mane, 0.4);
  return merge(parts);
}

function paint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) c.toArray(arr, i);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

function merge(geos) {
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
