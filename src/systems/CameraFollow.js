import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { shortestAngle } from '../utils/screenMath.js';

const UP = new THREE.Vector3(0, 1, 0);
/**
 * 第三人稱跟隨鏡頭，可以手動旋轉視角（繞玩家水平轉動）。
 * yaw 0＝預設方位（鏡頭在玩家南方、畫面上方＝世界 -z）；yaw 是目標角度，viewYaw 平滑追上。
 * forward／right（鏡頭在水平面上的前方與右方）每幀依 viewYaw 重算，
 * 移動輸入、小地圖、指引箭頭都用它們換算螢幕方向。
 */
export class CameraFollow {
  constructor(camera) {
    this.camera = camera;
    this.baseOffset = new THREE.Vector3(...config.camera.offset);
    this.offset = this.baseOffset.clone();
    this._desired = new THREE.Vector3();
    this._lookAt = new THREE.Vector3();
    this._base = new THREE.Vector3(); // 不含震動的鏡頭位置
    this.trauma = 0; // 0..1，畫面震動量
    this.zoom = 1; // 鏡頭距離倍率（目標；飛天船上拉遠）
    this._zoom = 1;
    this.yaw = 0; // 目標角度（弧度）
    this.viewYaw = 0; // 目前畫面使用的角度

    // 鏡頭在水平面上的「前方」（從鏡頭看向目標）與右方
    this.forward = new THREE.Vector2();
    this.right = new THREE.Vector2();
    this._applyYaw();
  }

  /** 轉動視角（弧度；正值＝畫面內容順時針轉＝鏡頭往右繞） */
  rotateBy(delta) {
    this.yaw += delta;
  }

  /** 回到預設方位（朝北），走最短的方向 */
  resetYaw() {
    this.yaw = this.viewYaw + shortestAngle(this.viewYaw, 0);
  }

  _applyYaw() {
    this.offset.copy(this.baseOffset).multiplyScalar(this._zoom).applyAxisAngle(UP, this.viewYaw);
    this.forward.set(-this.offset.x, -this.offset.z).normalize();
    this.right.set(-this.forward.y, this.forward.x);
  }

  snap(target) {
    this.viewYaw = this.yaw;
    this._applyYaw();
    this._base.copy(target).add(this.offset);
    this.camera.position.copy(this._base);
    this._look(target);
  }

  /** 加入畫面震動（多次疊加，上限 1）。 */
  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(target, frameDt) {
    // 視角旋轉：角度平滑追上（直接轉到位置，不經過 lerp，鏡頭繞玩家轉而不是穿過去）
    const diff = this.yaw - this.viewYaw;
    if (diff !== 0) {
      const kr = 1 - Math.exp(-config.camera.rotate.sharpness * frameDt);
      this.viewYaw = Math.abs(diff) < 1e-4 ? this.yaw : this.viewYaw + diff * kr;
      this._applyYaw();
      // 繞玩家轉：保持和目標的距離，直接放到新的方位
      this._base.copy(target).add(this.offset);
    }
    if (this._zoom !== this.zoom) {
      const kz = 1 - Math.exp(-config.camera.zoomSharpness * frameDt);
      this._zoom = Math.abs(this.zoom - this._zoom) < 1e-3 ? this.zoom : this._zoom + (this.zoom - this._zoom) * kz;
      this._applyYaw();
    }
    this._desired.copy(target).add(this.offset);
    const k = 1 - Math.exp(-config.camera.followSharpness * frameDt);
    this._base.lerp(this._desired, k);
    // 不要鑽進鏡頭後方的山坡
    const ground = heightAt(this._base.x, this._base.z) + config.terrain.cameraClearance;
    if (this._base.y < ground) this._base.y = ground;
    this.camera.position.copy(this._base);
    this._look(target);

    // 震動：位移量與 trauma² 成正比，在 lookAt 之後平移，不改變鏡頭方向
    if (this.trauma > 0) {
      const f = config.feedback;
      const amp = f.shakeMaxOffset * this.trauma * this.trauma;
      this.camera.position.x += (Math.random() * 2 - 1) * amp;
      this.camera.position.y += (Math.random() * 2 - 1) * amp;
      this.camera.position.z += (Math.random() * 2 - 1) * amp * 0.5;
      this.trauma = Math.max(0, this.trauma - f.shakeDecay * frameDt);
    }
  }

  _look(target) {
    this._lookAt.copy(target);
    this._lookAt.y += config.camera.lookAtHeight;
    this.camera.lookAt(this._lookAt);
  }

  /**
   * 把螢幕方向輸入（x 右、y 上）轉成世界 XZ 方向。
   * @returns {{x:number, z:number}}
   */
  screenToWorldDir(input, out = { x: 0, z: 0 }) {
    out.x = this.right.x * input.x + this.forward.x * input.y;
    out.z = this.right.y * input.x + this.forward.y * input.y;
    return out;
  }

  /**
   * 世界 XZ 方向 → 螢幕方向（x 右、y 下；CSS 旋轉角度用 atan2(y, x)）。
   * @returns {[number, number]}
   */
  worldToScreenDir(dx, dz) {
    return [dx * this.right.x + dz * this.right.y, -(dx * this.forward.x + dz * this.forward.y)];
  }
}
