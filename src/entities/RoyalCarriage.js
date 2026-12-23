import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { AnimatedModel } from './AnimatedModel.js';
import { characterModelOptions } from '../game/characterAssets.js';
import { VehicleParts } from '../game/wagonAsset.js';

const _fwd = new THREE.Vector3();

/**
 * 王國之心的皇家馬車（使用者以 Prisma Render 製作的華麗馬車＋拉車的馬，合併成 1 個 draw call）：
 * 接下任務時停在終點光柱旁邊等公主（車夫坐在駕駛座上），公主抵達後她上車，
 * 馬車往前奔馳 departDistance 公尺（車輪、馬腿跟著動），最後 fadeTime 秒淡出消失。
 * 不是攻擊目標，也不擋路（終點附近沒有別的東西，只是個演出）。
 */
export class RoyalCarriage {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.BufferGeometry} geometry loadVehicleAsset(config.quests.royal.carriage)
   * @param {object|null} coachmanModel characterAssets 的模型；沒有就不放車夫
   */
  constructor(scene, geometry, coachmanModel) {
    const c = config.quests.royal.carriage;
    this.object = new THREE.Group();
    this.object.name = 'royal-carriage';
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.castShadow = true;
    this.object.add(this.mesh);
    this.parts = new VehicleParts(this.mesh, this.material, c.animation);
    this.coachman = null;
    if (coachmanModel) {
      const cm = c.coachman;
      this.coachman = new AnimatedModel(coachmanModel, characterModelOptions(coachmanModel, cm));
      this.coachman.setLook(new THREE.Color(cm.tint), new THREE.Color(0, 0, 0), 0);
      this.coachman.root.position.set(cm.seat.x, cm.seat.y, cm.seat.z);
      this.coachman.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      this.mesh.add(this.coachman.root);
      this.coachman.play(this.coachman.has(cm.sitClip) ? cm.sitClip : 'Idle');
    }
    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.yaw = 0;
    this.state = 'hidden'; // hidden｜waiting｜boarding｜departing
    this.timer = 0;
    this.speed = 0;
    this.travelled = 0;
    this._bob = 0;
    this.object.visible = false;
    scene.add(this.object);
  }

  get departing() {
    return this.state === 'boarding' || this.state === 'departing';
  }

  /** 停在終點旁邊（goal＋park.offset，車頭朝 park.heading） */
  park(goalX, goalZ) {
    const p = config.quests.royal.carriage.park;
    const x = goalX + p.offset[0];
    const z = goalZ + p.offset[1];
    this.position.set(x, heightAt(x, z), z);
    this.prevPosition.copy(this.position);
    this.yaw = p.heading;
    this.state = 'waiting';
    this.speed = 0;
    this.travelled = 0;
    this.parts.reset();
    this._setOpacity(1);
    this.object.visible = true;
  }

  /** 車門的位置（世界座標）：公主上車的地方 */
  doorPosition(out = new THREE.Vector3()) {
    const d = config.quests.royal.carriage.door;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    // 馬車座標轉世界座標：本地 +z＝(sin, cos)、本地 +x＝(cos, −sin)
    return out.set(this.position.x + c * d.x + s * d.z, this.position.y + d.y, this.position.z - s * d.x + c * d.z);
  }

  /** 公主上車：boardDelay 秒後出發 */
  depart() {
    if (this.state !== 'waiting') return;
    this.state = 'boarding';
    this.timer = config.quests.royal.carriage.boardDelay;
  }

  hide() {
    this.state = 'hidden';
    this.object.visible = false;
  }

  fixedUpdate(dt) {
    if (this.state === 'boarding') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = 'departing';
        this.timer = 0;
      }
      return;
    }
    if (this.state !== 'departing') return;
    const c = config.quests.royal.carriage;
    this.prevPosition.copy(this.position);
    this.speed = Math.min(c.speed, this.speed + c.accel * dt);
    const step = this.speed * dt;
    this.position.x += Math.sin(this.yaw) * step;
    this.position.z += Math.cos(this.yaw) * step;
    this.position.y = heightAt(this.position.x, this.position.z);
    this.travelled += step;
    const fadeStart = c.departDistance - c.speed * c.fadeTime;
    if (this.travelled > fadeStart) this._setOpacity(Math.max(0, 1 - (this.travelled - fadeStart) / (c.speed * c.fadeTime)));
    if (this.travelled >= c.departDistance) this.hide();
  }

  render(alpha, frameDt) {
    if (!this.object.visible) return;
    const x = this.prevPosition.x + (this.position.x - this.prevPosition.x) * alpha;
    const z = this.prevPosition.z + (this.position.z - this.prevPosition.z) * alpha;
    const step = Math.hypot(x - this.object.position.x, z - this.object.position.z);
    this.object.position.set(x, this.prevPosition.y + (this.position.y - this.prevPosition.y) * alpha, z);
    this.object.rotation.set(0, this.yaw, 0);
    // 坡度：前後輪的地面高度差
    const L = config.quests.royal.carriage.pitchSpan;
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const ahead = heightAt(x + _fwd.x * L, z + _fwd.z * L);
    const behind = heightAt(x - _fwd.x * L, z - _fwd.z * L);
    this.mesh.rotation.x = -Math.atan2(ahead - behind, L * 2);
    const moving = this.state === 'departing';
    this._bob += frameDt * (moving ? 14 : 0);
    this.mesh.position.y = moving ? Math.abs(Math.sin(this._bob)) * 0.05 : 0;
    this.parts.update(step, moving, frameDt);
    this.coachman?.update(frameDt);
  }

  _setOpacity(o) {
    const fading = o < 1;
    const apply = (m) => {
      if (m.transparent !== fading) {
        m.transparent = fading;
        m.needsUpdate = true;
      }
      m.opacity = o;
    };
    apply(this.material);
    this.coachman?.root.traverse((n) => {
      if (n.isMesh) (Array.isArray(n.material) ? n.material : [n.material]).forEach(apply);
    });
    this.mesh.castShadow = !fading;
  }
}
