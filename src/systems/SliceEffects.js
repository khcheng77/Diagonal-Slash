import * as THREE from 'three';
import { config } from '../config.js';
import { SlicedPiece } from '../entities/SlicedPiece.js';
import { TreePiece } from '../entities/TreePiece.js';

const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _base = new THREE.Vector3();
const _away = new THREE.Vector3();

/**
 * 「一刀兩段」特效：
 * - 怪物：沿平面切成兩個 SlicedPiece，飛開後淡出
 * - 樹木：切成樹樁＋倒下的上半截，或縱向剖開往兩側倒（TreePiece）
 * 材質用物件池重複使用；所有切片材質共用同一個 shader program（切口顏色是各材質自己的 uniform）。
 */
export class SliceEffects {
  constructor(scene) {
    this.scene = scene;
    this.pieces = [];
    this.materialPool = [];
    this.capColor = new THREE.Color(config.slice.capColor);
    this.woodColor = new THREE.Color(config.trees.capColor);
  }

  _createMaterial() {
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      flatShading: true, // 低多邊形風格（方塊怪物不受影響，樹木維持稜角）
      clippingPlanes: [new THREE.Plane()],
    });
    const capColor = new THREE.Color();
    mat.userData.capColor = capColor;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.capColor = { value: capColor };
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec3 capColor;\nvoid main() {')
        .replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n  if (!gl_FrontFacing) gl_FragColor.rgb = capColor;',
        );
    };
    mat.customProgramCacheKey = () => 'slice-cap';
    return mat;
  }

  _acquireMaterial(tint, capColor = this.capColor) {
    const mat = this.materialPool.pop() ?? this._createMaterial();
    mat.opacity = 1;
    mat.color.copy(tint);
    mat.userData.capColor.copy(capColor);
    return mat;
  }

  _add(piece) {
    this.pieces.push(piece);
    this.scene.add(piece.object);
  }

  /** 啟動時呼叫：先編譯切片材質的 shader，避免第一次擊殺時卡頓。 */
  createWarmupMesh(geometry) {
    const mesh = new THREE.Mesh(geometry, this._createMaterial());
    mesh.position.set(0, -50, 0);
    return mesh;
  }

  /**
   * @param {THREE.Mesh} mesh 要切的 mesh
   * @param {THREE.Plane} plane 世界座標下的切割平面
   * @param {THREE.Vector3} baseVelocity 原物體的速度
   * @param {THREE.Color} tint 原材質的顏色（精英怪的色調）
   */
  slice(mesh, plane, baseVelocity, tint) {
    const s = config.slice;
    mesh.updateMatrixWorld(true);
    for (const sign of [1, -1]) {
      const p = plane.clone();
      if (sign < 0) p.negate();

      // 沿法線往外推，加一點向上；水平分量太小時補一點
      _v.copy(p.normal).multiplyScalar(s.pushSpeed);
      _v.y = Math.max(_v.y, 0) + s.upSpeed * (0.8 + Math.random() * 0.4);
      _v.add(baseVelocity);
      // 往外倒的旋轉軸：與推開方向垂直的水平軸
      _axis.crossVectors(_up, p.normal);
      if (_axis.lengthSq() < 1e-4) _axis.set(1, 0, 0);
      _axis.normalize();

      this._add(new SlicedPiece(mesh, this._acquireMaterial(tint), p, _v, _axis));
    }
  }

  /**
   * 砍樹。
   * - 橫砍（切面法線偏垂直）：含樹根的一側是樹樁留在原地，另一側以切口為支點往遠離玩家的方向倒下
   * - 直劈（切面法線偏水平）：兩半各以樹根為支點，往各自的法線方向倒開
   * @param {THREE.BufferGeometry} geometry 樹的幾何體
   * @param {THREE.Matrix4} treeMatrix 樹的世界變換（原點在樹根）
   * @param {THREE.Plane} plane 切割平面
   * @param {THREE.Vector3} playerPos 玩家位置（決定倒下方向）
   * @param {(tip: THREE.Vector3) => void} onLand 倒地時呼叫
   */
  sliceTree(geometry, treeMatrix, plane, playerPos, onLand) {
    const white = new THREE.Color(1, 1, 1);
    _base.setFromMatrixPosition(treeMatrix);
    const vertical = Math.abs(plane.normal.y) < config.trees.splitThreshold;

    if (vertical) {
      for (const sign of [1, -1]) {
        const p = plane.clone();
        if (sign < 0) p.negate();
        _away.set(p.normal.x, 0, p.normal.z).normalize();
        const axis = new THREE.Vector3().crossVectors(_up, _away).normalize();
        const mat = this._acquireMaterial(white, this.woodColor);
        this._add(new TreePiece(geometry, treeMatrix, mat, p, { mode: 'hinge', pivot: _base.clone(), axis, onLand }));
      }
      return;
    }

    // 樹根所在的一側是樹樁
    const stumpPlane = plane.clone();
    if (stumpPlane.distanceToPoint(_base) < 0) stumpPlane.negate();
    const topPlane = stumpPlane.clone().negate();

    // 支點：切面與樹幹中心線的交點
    const t = -stumpPlane.distanceToPoint(_base) / stumpPlane.normal.y;
    const pivot = _base.clone().addScaledVector(_up, Math.max(t, 0.2));

    // 往遠離玩家的方向倒
    _away.set(_base.x - playerPos.x, 0, _base.z - playerPos.z);
    if (_away.lengthSq() < 1e-4) _away.set(0, 0, -1);
    _away.normalize();
    const axis = new THREE.Vector3().crossVectors(_up, _away).normalize();

    this._add(new TreePiece(geometry, treeMatrix, this._acquireMaterial(white, this.woodColor), stumpPlane, { mode: 'static' }));
    this._add(new TreePiece(geometry, treeMatrix, this._acquireMaterial(white, this.woodColor), topPlane, { mode: 'hinge', pivot, axis, onLand }));
  }

  fixedUpdate(dt) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const piece = this.pieces[i];
      piece.fixedUpdate(dt);
      if (piece.dead) {
        this.scene.remove(piece.object);
        this.materialPool.push(piece.material);
        this.pieces.splice(i, 1);
      }
    }
  }

  render(alpha) {
    for (const piece of this.pieces) piece.render(alpha);
  }
}
