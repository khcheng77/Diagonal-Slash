import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { addLandmarkSign } from './LandmarkSigns.js';
import { ChapelHealFx } from './ChapelHealFx.js';

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** 教堂在區域座標的中心（正殿＋鐘樓的外框中心，見 villageTemplates.chapel） */
const LOCAL_CENTER_Z = -2.1;
/** 正殿正面（門）在區域座標的 z */
const FRONT_Z = 3;

/**
 * 教堂：建築本身由建築系統產生（不可破壞），這裡負責
 * - 回血：玩家與同伴站在教堂周邊（中心 healRadius 內）每秒回血；怪物照樣可以攻擊
 * - 正在回血的人身上的森光治癒特效（ChapelHealFx）
 * - 地面上的回血範圍光圈（全部教堂共用一個 InstancedMesh），玩家在範圍內時變亮
 * - 屋頂上方旋轉的十字（共用一個 InstancedMesh，不受霧影響，遠遠看得到）＋門口上方的招牌（LandmarkSigns）
 * - 門口觸發：有同伴倒下時走到門口打開復活選單（onDoor；要先離開觸發區才會再觸發）
 * - 最近的教堂（給指引箭頭與小地圖）
 */
export class ChapelSystem {
  /** @param {(chapel: object) => void} [onDoor] 走到某間教堂門口 */
  constructor(scene, onDoor = null) {
    this.onDoor = onDoor;
    this.atDoor = null; // 目前站在哪間教堂的門口觸發區
    const c = config.chapel;
    this.chapels = c.locations.map((loc, i) => {
      const rot = THREE.MathUtils.degToRad(loc.rot ?? 0);
      // 區域座標 (0, LOCAL_CENTER_Z) 依建築旋轉換到世界座標（與 makeRotationY 一致）
      const x = loc.x + Math.sin(rot) * LOCAL_CENTER_Z;
      const z = loc.z + Math.cos(rot) * LOCAL_CENTER_Z;
      addLandmarkSign(scene, 'chapel', loc);
      // 門口：正殿正面（區域座標 z = FRONT_Z）往前 doorOffset
      const f = FRONT_Z + c.revive.doorOffset;
      const door = { x: loc.x + Math.sin(rot) * f, z: loc.z + Math.cos(rot) * f };
      return { id: i, x, z, village: loc.village ?? null, y: heightAt(x, z), door };
    });
    this.playerInside = null; // 玩家所在的教堂範圍（或 null）
    this.healing = false; // 這一步玩家有沒有被回血
    this.healTargets = []; // 這一步正在被回血的人（玩家在前面，給特效用）
    this.healFx = new ChapelHealFx(scene);

    // 回血範圍光圈
    const ringGeo = new THREE.RingGeometry(c.healRadius - 0.35, c.healRadius, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: c.ringColor,
      transparent: true,
      opacity: c.ringOpacity,
      depthWrite: false,
    });
    this.rings = new THREE.InstancedMesh(ringGeo, this.ringMat, this.chapels.length);
    this.rings.name = 'chapel-rings';
    this.rings.renderOrder = 1;
    this.chapels.forEach((ch, i) => {
      _m.makeTranslation(ch.x, ch.y + 0.08, ch.z);
      this.rings.setMatrixAt(i, _m);
    });
    this.rings.computeBoundingSphere();
    scene.add(this.rings);

    // 十字標記
    const s = c.markerSize;
    const vertical = new THREE.BoxGeometry(s * 0.28, s * 1.6, s * 0.28);
    const horizontal = new THREE.BoxGeometry(s * 1.0, s * 0.28, s * 0.28).translate(0, s * 0.3, 0);
    const cross = mergeTwo(vertical, horizontal);
    this.markers = new THREE.InstancedMesh(cross, new THREE.MeshBasicMaterial({ color: c.markerColor, fog: false }), this.chapels.length);
    this.markers.frustumCulled = false;
    this.markers.name = 'chapel-markers';
    scene.add(this.markers);
    this._time = 0;
  }

  /** 玩家或同伴在不在某間教堂的回血範圍內 */
  _zoneAt(pos) {
    const r = config.chapel.healRadius;
    for (const ch of this.chapels) if (Math.hypot(pos.x - ch.x, pos.z - ch.z) < r) return ch;
    return null;
  }

  /**
   * 回血（固定步長）
   * @param {import('../entities/Player.js').Player} player
   * @param {object[]} companions 還站著的同伴
   */
  fixedUpdate(dt, player, companions) {
    const c = config.chapel;
    this.playerInside = player.dead ? null : this._zoneAt(player.position);
    // 門口觸發（復活選單）
    let door = null;
    if (!player.dead) {
      for (const ch of this.chapels) {
        if (Math.hypot(player.position.x - ch.door.x, player.position.z - ch.door.z) < c.revive.triggerRadius) door = ch;
      }
    }
    if (door && door !== this.atDoor) this.onDoor?.(door);
    this.atDoor = door;
    this.healing = false;
    this.healTargets.length = 0;
    if (this.playerInside && player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + c.healPerSecond * dt);
      this.healing = true;
      this.healTargets.push(player);
    }
    for (const m of companions) {
      if (m.hp < m.maxHp && this._zoneAt(m.position)) {
        m.hp = Math.min(m.maxHp, m.hp + c.companionHealPerSecond * dt);
        this.healTargets.push(m);
      }
    }
  }

  /** 最近的教堂（給指引箭頭）：{ dx, dz, distance } */
  nearest(pos) {
    let best = null;
    for (const ch of this.chapels) {
      const dx = ch.x - pos.x;
      const dz = ch.z - pos.z;
      const distance = Math.hypot(dx, dz);
      if (!best || distance < best.distance) best = { dx, dz, distance, chapel: ch };
    }
    return best;
  }

  render(frameDt, camera) {
    const c = config.chapel;
    this._time += frameDt;
    this.healFx.render(frameDt, this.healTargets, camera);
    // 玩家在範圍內時光圈變亮（並隨時間微微呼吸）
    const target = this.playerInside ? c.ringActiveOpacity * (0.85 + 0.15 * Math.sin(this._time * 4)) : c.ringOpacity;
    this.ringMat.opacity += (target - this.ringMat.opacity) * Math.min(1, frameDt * 6);
    this.chapels.forEach((ch, i) => {
      _q.setFromAxisAngle(UP, this._time * 0.8 + i);
      _p.set(ch.x, ch.y + c.markerHeight + Math.sin(this._time * 1.5 + i) * 0.25, ch.z);
      this.markers.setMatrixAt(i, _m.compose(_p, _q, _s.set(1, 1, 1)));
    });
    this.markers.instanceMatrix.needsUpdate = true;
  }
}

/** 兩個 BoxGeometry 合併成一個（十字），不需要額外的工具函式 */
function mergeTwo(a, b) {
  const pos = [...a.toNonIndexed().attributes.position.array, ...b.toNonIndexed().attributes.position.array];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
