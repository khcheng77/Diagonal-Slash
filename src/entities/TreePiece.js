import * as THREE from 'three';
import { config } from '../config.js';

const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _tip = new THREE.Vector3();

/**
 * 被砍的樹的一部分：共用樹的幾何體，用 clipping plane 只顯示平面的一側（同 SlicedPiece）。
 * 不做物理模擬，而是繞「鉸鏈」倒下：
 * - mode 'static'：樹樁，留在原地
 * - mode 'hinge'：以 pivot 為支點、繞水平軸 axis 加速倒下，倒地後小幅反彈
 * 這種「伐木」動畫穩定、便宜，也不需要樹的碰撞體。
 */
export class TreePiece {
  /**
   * @param {THREE.BufferGeometry} geometry 樹的幾何體
   * @param {THREE.Matrix4} treeMatrix 樹的世界變換
   * @param {THREE.Material} material 此部分專用的材質（clippingPlanes 已設定）
   * @param {THREE.Plane} worldPlane 保留平面正側
   * @param {object} opts
   * @param {'static'|'hinge'} opts.mode
   * @param {THREE.Vector3} [opts.pivot] 鉸鏈支點（世界座標）
   * @param {THREE.Vector3} [opts.axis] 倒下的旋轉軸（世界座標、單位向量）
   * @param {(tip: THREE.Vector3) => void} [opts.onLand] 倒地時呼叫（傳入樹梢落地點）
   */
  constructor(geometry, treeMatrix, material, worldPlane, { mode, pivot, axis, onLand }) {
    this.mode = mode;
    this.material = material;
    this.axis = axis ? axis.clone() : new THREE.Vector3(1, 0, 0);
    this.onLand = onLand;

    // root 放在支點；mesh 是 root 的子物件，保持樹原本的世界變換
    this.object = new THREE.Group();
    const pv = pivot ?? new THREE.Vector3().setFromMatrixPosition(treeMatrix);
    this.object.position.copy(pv);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrix.copy(_m.makeTranslation(-pv.x, -pv.y, -pv.z).multiply(treeMatrix));
    this.object.add(this.mesh);
    this.object.updateMatrixWorld(true);

    // 平面存成 mesh 區域座標，之後每幀依變換轉回世界座標
    this.localPlane = worldPlane.clone().applyMatrix4(_inv.copy(this.mesh.matrixWorld).invert());
    this.worldPlane = material.clippingPlanes[0];
    this.worldPlane.copy(worldPlane);

    // 樹梢（區域座標）：用來找倒地點
    geometry.boundingBox ?? geometry.computeBoundingBox();
    this.localTip = new THREE.Vector3(0, geometry.boundingBox.max.y, 0);

    this.angle = 0;
    this.prevAngle = 0;
    this.omega = 0;
    this.landed = false;
    this.age = 0;
    this.lifetime = config.trees.lifetime * (mode === 'static' ? 1.1 : 1);
  }

  get dead() {
    return this.age >= this.lifetime;
  }

  fixedUpdate(dt) {
    const t = config.trees;
    this.age += dt;
    this.prevAngle = this.angle;
    if (this.mode !== 'hinge') return;
    this.omega += t.fallAccel * dt;
    this.angle += this.omega * dt;
    if (this.angle >= t.maxFallAngle) {
      this.angle = t.maxFallAngle;
      if (!this.landed) {
        this.landed = true;
        this.onLand?.(_tip.copy(this.localTip).applyMatrix4(this.mesh.matrixWorld).clone());
      }
      this.omega = Math.abs(this.omega) > 0.4 ? -this.omega * t.fallBounce : 0;
    }
  }

  render(alpha) {
    const t = config.trees;
    const a = this.prevAngle + (this.angle - this.prevAngle) * alpha;
    this.object.quaternion.setFromAxisAngle(this.axis, a);
    this.object.updateMatrixWorld(true);
    this.worldPlane.copy(this.localPlane).applyMatrix4(this.mesh.matrixWorld);
    const fadeStart = this.lifetime - t.fadeTime;
    this.material.opacity = this.age < fadeStart ? 1 : Math.max(0, 1 - (this.age - fadeStart) / t.fadeTime);
  }
}
