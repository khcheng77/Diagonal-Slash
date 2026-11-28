import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

/**
 * 固定方位的第三人稱跟隨鏡頭。
 * 方位固定讓「螢幕上方 = 前進方向」永遠成立，對之後的螢幕空間斬擊判定也較直覺。
 */
export class CameraFollow {
  constructor(camera) {
    this.camera = camera;
    this.offset = new THREE.Vector3(...config.camera.offset);
    this._desired = new THREE.Vector3();
    this._lookAt = new THREE.Vector3();
    this._base = new THREE.Vector3(); // 不含震動的鏡頭位置
    this.trauma = 0; // 0..1，畫面震動量

    // 鏡頭在水平面上的「前方」（從鏡頭看向目標）
    this.forward = new THREE.Vector2(-this.offset.x, -this.offset.z).normalize();
    this.right = new THREE.Vector2(-this.forward.y, this.forward.x);
  }

  snap(target) {
    this._base.copy(target).add(this.offset);
    this.camera.position.copy(this._base);
    this._look(target);
  }

  /** 加入畫面震動（多次疊加，上限 1）。 */
  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(target, frameDt) {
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
}
