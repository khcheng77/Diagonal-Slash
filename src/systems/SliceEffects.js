import * as THREE from 'three';
import { config } from '../config.js';
import { SlicedPiece } from '../entities/SlicedPiece.js';
import { TreePiece } from '../entities/TreePiece.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { addCameraFade } from '../utils/cameraFade.js';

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
    this.texturedPool = []; // 動畫怪物用（帶貼圖）
    this.capColor = new THREE.Color(config.slice.capColor);
    this.woodColor = new THREE.Color(config.trees.capColor);
  }

  _createMaterial(map = null) {
    const mat = new THREE.MeshLambertMaterial({
      map,
      vertexColors: !map,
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
    // 倒下的樹或飛開的半邊靠近鏡頭時網點淡出，不擋住畫面
    return addCameraFade(mat, 'slice');
  }

  _acquireMaterial(tint, capColor = this.capColor) {
    const mat = this.materialPool.pop() ?? this._createMaterial();
    mat.opacity = 1;
    mat.color.copy(tint);
    mat.userData.capColor.copy(capColor);
    return mat;
  }

  _acquireTextured(map, tint) {
    const mat = this.texturedPool.pop() ?? this._createMaterial(map);
    mat.map = map;
    mat.opacity = 1;
    mat.color.copy(tint);
    mat.userData.capColor.copy(this.capColor);
    return mat;
  }

  /** 啟動時預編譯「帶貼圖＋骨架」的切片 shader（動畫怪物第一次被砍時不卡） */
  createAnimatedWarmup(anim) {
    const mat = this._createMaterial(anim.material.map);
    const obj = cloneSkinned(anim.root);
    obj.traverse((o) => o.isMesh && (o.material = mat));
    obj.position.set(0, -50, 0);
    this.texturedPool.push(mat);
    return obj;
  }

  /**
   * 切開動畫怪物：把目前姿勢定格（複製骨架，不再播放動作），再像一般怪物一樣切成兩半飛開
   * @param {import('../entities/AnimatedModel.js').AnimatedModel} anim
   * @param {THREE.Color|null} tint 精英色調
   */
  sliceAnimated(anim, baseVelocity, plane, tint) {
    const s = config.slice;
    anim.root.updateMatrixWorld(true);
    const color = tint ?? new THREE.Color(1, 1, 1);
    for (const sign of [1, -1]) {
      const p = plane.clone();
      if (sign < 0) p.negate();
      _v.copy(p.normal).multiplyScalar(s.pushSpeed);
      _v.y = Math.max(_v.y, 0) + s.upSpeed * (0.8 + Math.random() * 0.4);
      _v.add(baseVelocity);
      _axis.crossVectors(_up, p.normal);
      if (_axis.lengthSq() < 1e-4) _axis.set(1, 0, 0);
      _axis.normalize();

      const mat = this._acquireTextured(anim.material.map, color);
      const frozen = cloneSkinned(anim.root);
      frozen.traverse((o) => {
        if (o.isMesh) {
          o.material = mat;
          o.frustumCulled = false;
        }
      });
      this._add(new SlicedPiece(anim.root, mat, p, _v, _axis, frozen));
    }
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
   * @param {THREE.Color} [capColor] 切口顏色
   * @param {{acquire: (cap: THREE.Color) => THREE.Material}|null} [materials] 自訂切片材質（松樹的植被 shader）；沒有就用 Lambert
   */
  sliceTree(geometry, treeMatrix, plane, playerPos, onLand, capColor = this.woodColor, materials = null) {
    const white = new THREE.Color(1, 1, 1);
    const acquire = () => (materials ? materials.acquire(capColor) : this._acquireMaterial(white, capColor));
    _base.setFromMatrixPosition(treeMatrix);
    const vertical = Math.abs(plane.normal.y) < config.trees.splitThreshold;

    if (vertical) {
      for (const sign of [1, -1]) {
        const p = plane.clone();
        if (sign < 0) p.negate();
        _away.set(p.normal.x, 0, p.normal.z).normalize();
        const axis = new THREE.Vector3().crossVectors(_up, _away).normalize();
        this._add(new TreePiece(geometry, treeMatrix, acquire(), p, { mode: 'hinge', pivot: _base.clone(), axis, onLand }));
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

    this._add(new TreePiece(geometry, treeMatrix, acquire(), stumpPlane, { mode: 'static' }));
    this._add(new TreePiece(geometry, treeMatrix, acquire(), topPlane, { mode: 'hinge', pivot, axis, onLand }));
  }

  fixedUpdate(dt) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const piece = this.pieces[i];
      piece.fixedUpdate(dt);
      if (piece.dead) {
        this.scene.remove(piece.object);
        if (piece.material.userData.release) piece.material.userData.release(piece.material);
        else (piece.material.map ? this.texturedPool : this.materialPool).push(piece.material);
        this.pieces.splice(i, 1);
      }
    }
  }

  render(alpha) {
    for (const piece of this.pieces) piece.render(alpha);
  }
}
