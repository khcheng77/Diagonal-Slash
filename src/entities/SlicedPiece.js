import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

const _q = new THREE.Quaternion();
const _inv = new THREE.Matrix4();

/**
 * 被切下的半邊：共用原本的幾何體，用 clipping plane 只顯示平面的一側。
 * 切口（看得到背面的地方）由材質的 onBeforeCompile 塗成 capColor，看起來像實心。
 */
export class SlicedPiece {
  /**
   * @param {THREE.Mesh} source 被切的 mesh（取其幾何體與世界變換）
   * @param {THREE.Material} material 此半邊專用的材質（clippingPlanes 已設定）
   * @param {THREE.Plane} worldPlane 保留平面正側
   * @param {THREE.Vector3} velocity 初速度
   * @param {THREE.Vector3} spinAxis 旋轉軸（單位向量）
   */
  constructor(source, material, worldPlane, velocity, spinAxis, prebuilt = null) {
    // prebuilt：已經建好的物件（動畫怪物定格姿勢的複製品），材質已指定
    this._material = material;
    this.mesh = prebuilt ?? new THREE.Mesh(source.geometry, material);
    source.matrixWorld.decompose(this.mesh.position, this.mesh.quaternion, this.mesh.scale);
    this.mesh.updateMatrixWorld(true);

    // 平面存成物體區域座標，之後每幀依物體變換轉回世界座標
    this.localPlane = worldPlane.clone().applyMatrix4(_inv.copy(this.mesh.matrixWorld).invert());
    this.worldPlane = material.clippingPlanes[0];
    this.worldPlane.copy(worldPlane);

    this.position = this.mesh.position.clone();
    this.prevPosition = this.position.clone();
    this.quaternion = this.mesh.quaternion.clone();
    this.prevQuaternion = this.quaternion.clone();
    this.velocity = velocity.clone();
    this.spinAxis = spinAxis.clone();
    this.spin = config.slice.spinSpeed * (0.7 + Math.random() * 0.6);
    this.age = 0;
  }

  /** 加入場景的物件（與 TreePiece 一致的介面） */
  get object() {
    return this.mesh;
  }

  get material() {
    return this._material;
  }

  get dead() {
    return this.age >= config.slice.lifetime;
  }

  fixedUpdate(dt) {
    const s = config.slice;
    this.prevPosition.copy(this.position);
    this.prevQuaternion.copy(this.quaternion);
    this.age += dt;

    this.velocity.y -= s.gravity * dt;
    this.position.addScaledVector(this.velocity, dt);
    _q.setFromAxisAngle(this.spinAxis, this.spin * dt);
    this.quaternion.premultiply(_q);

    // 簡單的地面反彈（地形高度）
    const ground = heightAt(this.position.x, this.position.z);
    if (this.position.y < ground) {
      this.position.y = ground;
      if (this.velocity.y < 0) this.velocity.y *= -s.bounce;
      this.velocity.x *= s.groundFriction;
      this.velocity.z *= s.groundFriction;
      this.spin *= s.groundFriction;
    }
  }

  render(alpha) {
    const s = config.slice;
    this.mesh.position.lerpVectors(this.prevPosition, this.position, alpha);
    this.mesh.quaternion.slerpQuaternions(this.prevQuaternion, this.quaternion, alpha);
    this.mesh.updateMatrixWorld(true);
    this.worldPlane.copy(this.localPlane).applyMatrix4(this.mesh.matrixWorld);

    const fadeStart = s.lifetime - s.fadeTime;
    this._material.opacity = this.age < fadeStart ? 1 : Math.max(0, 1 - (this.age - fadeStart) / s.fadeTime);
  }
}
