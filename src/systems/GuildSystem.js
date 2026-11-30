import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { addLandmarkSign } from './LandmarkSigns.js';

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 冒險者公會：每個村莊 layout 裡標記 guild: true 的建築（建築本體由建築系統產生，不可破壞）。
 * - 玩家在最近的村莊倒下後於該村公會門口醒來（`byVillage.get(name).respawn`）
 * - 門口上方的招牌（LandmarkSigns，與商店、教堂同一套樣式）
 * - 屋頂上方旋轉的交叉雙劍（全部公會共用一個 InstancedMesh，不受霧影響）
 * - 門口觸發：走到門口打開任務選單（QuestSystem）；要先離開觸發區才會再開（在門口醒來時不會馬上打開）
 */
export class GuildSystem {
  /** @param {(guild: object) => void} [onEnter] 走到公會門口（開任務選單） */
  constructor(scene, onEnter = null) {
    const r = config.respawn;
    this.onEnter = onEnter;
    this.inside = null; // 目前站在哪間公會的門口（要先離開才會再觸發）
    this.guilds = [];
    for (const village of config.villageModels.villages) {
      const place = village.layout.find((p) => p.guild);
      if (!place) continue;
      const rot = THREE.MathUtils.degToRad(place.rot ?? 0);
      // 建築正面朝 +z（依 rot 旋轉）；醒來的位置在門前、面向外
      const respawn = new THREE.Vector3(place.x + Math.sin(rot) * r.doorOffset, 0, place.z + Math.cos(rot) * r.doorOffset);
      respawn.y = heightAt(respawn.x, respawn.z);
      this.guilds.push({
        village: village.name,
        x: place.x,
        z: place.z,
        y: heightAt(place.x, place.z),
        facing: rot,
        respawn,
        sign: addLandmarkSign(scene, 'guild', place),
      });
    }
    /** @type {Map<string, object>} 村莊名稱 → 公會 */
    this.byVillage = new Map(this.guilds.map((g) => [g.village, g]));

    // 交叉雙劍標記
    const g = config.guild;
    const geo = crossedSwords(g.markerSize, g.markerColor, g.hiltColor);
    this.markers = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), Math.max(1, this.guilds.length));
    this.markers.count = this.guilds.length;
    this.markers.frustumCulled = false;
    this.markers.name = 'guild-markers';
    scene.add(this.markers);
    this._time = 0;
  }

  /** 每個邏輯步檢查玩家是否走到某間公會的門口 */
  fixedUpdate(player) {
    const r = config.quests.triggerRadius;
    let current = null;
    if (!player.dead) {
      for (const g of this.guilds) if (Math.hypot(player.position.x - g.respawn.x, player.position.z - g.respawn.z) < r) current = g;
    }
    if (current && current !== this.inside) this.onEnter?.(current);
    this.inside = current;
  }

  /** 在某間公會門口醒來：當作已經站在觸發區內（不會馬上打開選單） */
  suppressAt(villageName) {
    this.inside = this.byVillage.get(villageName) ?? null;
  }

  render(frameDt) {
    const g = config.guild;
    this._time += frameDt;
    this.guilds.forEach((gd, i) => {
      _q.setFromAxisAngle(UP, this._time * 0.9 + i);
      _p.set(gd.x, gd.y + g.markerHeight + Math.sin(this._time * 1.7 + i) * 0.25, gd.z);
      this.markers.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    this.markers.instanceMatrix.needsUpdate = true;
  }
}

/** 兩把交叉的劍（劍身＋護手＋劍柄），合併成一個有頂點色的幾何體 */
function crossedSwords(size, bladeHex, hiltHex) {
  const blade = new THREE.Color(bladeHex);
  const hilt = new THREE.Color(hiltHex);
  const parts = [];
  const add = (geo, color, tilt) => {
    geo.rotateZ(tilt);
    const g = geo.toNonIndexed();
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) color.toArray(col, i);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  for (const tilt of [Math.PI / 4, -Math.PI / 4]) {
    add(new THREE.BoxGeometry(size * 0.18, size * 1.5, size * 0.14).translate(0, size * 0.25, 0), blade, tilt); // 劍身
    add(new THREE.ConeGeometry(size * 0.115, size * 0.3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, size * 1.15, 0), blade, tilt); // 劍尖
    add(new THREE.BoxGeometry(size * 0.6, size * 0.1, size * 0.12).translate(0, -size * 0.5, 0), hilt, tilt); // 護手
    add(new THREE.BoxGeometry(size * 0.1, size * 0.4, size * 0.1).translate(0, -size * 0.75, 0), hilt, tilt); // 劍柄
  }
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
