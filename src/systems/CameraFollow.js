import * as THREE from 'three';
import { config } from '../config.js';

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

    // 鏡頭在水平面上的「前方」（從鏡頭看向目標）
    this.forward = new THREE.Vector2(-this.offset.x, -this.offset.z).normalize();
    this.right = new THREE.Vector2(-this.forward.y, this.forward.x);
  }

  snap(target) {
    this.camera.position.copy(target).add(this.offset);
    this._look(target);
  }

  update(target, frameDt) {
    this._desired.copy(target).add(this.offset);
    const k = 1 - Math.exp(-config.camera.followSharpness * frameDt);
    this.camera.position.lerp(this._desired, k);
    this._look(target);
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
