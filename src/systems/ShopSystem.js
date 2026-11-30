import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { addLandmarkSign } from './LandmarkSigns.js';

const _door = new THREE.Vector3();

/**
 * 商店小屋：
 * - 屋頂上方旋轉的金幣標記（不受霧影響，遠遠就看得到）＋門口上方的招牌（LandmarkSigns）
 * - 門口觸發區：玩家走進去就開商店；必須先離開觸發區才會再觸發
 * - 提供「最近商店的方向與距離」給指引箭頭
 * 小屋本體由建築系統產生（標記為不可破壞）。
 */
export class ShopSystem {
  /** @param {(shop: object) => void} onEnter */
  constructor(scene, onEnter) {
    const s = config.shop;
    this.onEnter = onEnter;
    this.inside = null; // 目前站在哪間商店的觸發區內
    this.shops = s.locations.map((loc, i) => {
      const rot = THREE.MathUtils.degToRad(loc.rot ?? 0);
      // 小屋正面朝建築區域的 +z；觸發點在門前
      const door = new THREE.Vector3(Math.sin(rot), 0, Math.cos(rot)).multiplyScalar(s.doorOffset).add(new THREE.Vector3(loc.x, 0, loc.z));
      door.y = heightAt(door.x, door.z);
      addLandmarkSign(scene, 'shop', loc);
      return { id: i, x: loc.x, z: loc.z, door };
    });

    // 金幣標記：所有商店共用一個 InstancedMesh
    const geo = new THREE.CylinderGeometry(s.markerSize, s.markerSize, s.markerSize * 0.25, 24);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: s.markerColor, fog: false });
    this.markers = new THREE.InstancedMesh(geo, mat, this.shops.length);
    this.markers.frustumCulled = false;
    this.markers.name = 'shop-markers';
    scene.add(this.markers);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._time = 0;
  }

  /** 每個邏輯步檢查玩家是否走進某間商店的門口 */
  fixedUpdate(dt, player) {
    const r = config.shop.triggerRadius;
    let current = null;
    for (const shop of this.shops) {
      const d = Math.hypot(player.position.x - shop.door.x, player.position.z - shop.door.z);
      if (d < r) current = shop;
    }
    if (current && current !== this.inside) this.onEnter(current);
    this.inside = current;
  }

  /** 最近的商店（給指引箭頭）：{ dx, dz, distance } */
  nearest(pos) {
    let best = null;
    for (const shop of this.shops) {
      const dx = shop.door.x - pos.x;
      const dz = shop.door.z - pos.z;
      const distance = Math.hypot(dx, dz);
      if (!best || distance < best.distance) best = { dx, dz, distance };
    }
    return best;
  }

  render(frameDt) {
    const s = config.shop;
    this._time += frameDt;
    this.shops.forEach((shop, i) => {
      this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this._time * 2 + i);
      _door.set(shop.x, heightAt(shop.x, shop.z) + s.markerHeight + Math.sin(this._time * 2 + i) * 0.3, shop.z);
      this._m.compose(_door, this._q, new THREE.Vector3(1, 1, 1));
      this.markers.setMatrixAt(i, this._m);
    });
    this.markers.instanceMatrix.needsUpdate = true;
  }
}
