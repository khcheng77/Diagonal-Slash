import * as THREE from 'three';
import { config } from '../config.js';
import { SlicedPiece } from '../entities/SlicedPiece.js';

const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _axis = new THREE.Vector3();

/**
 * 「一刀兩段」特效：把 mesh 沿平面切成兩個 SlicedPiece，飛開後淡出。
 * 材質用物件池重複使用；所有切片材質共用同一個 shader program。
 */
export class SliceEffects {
  constructor(scene) {
    this.scene = scene;
    this.pieces = [];
    this.materialPool = [];
    this.capColor = new THREE.Color(config.slice.capColor);
  }

  _createMaterial() {
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      clippingPlanes: [new THREE.Plane()],
    });
    const capColor = this.capColor;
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

  _acquireMaterial(tint) {
    const mat = this.materialPool.pop() ?? this._createMaterial();
    mat.opacity = 1;
    mat.color.copy(tint);
    return mat;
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

      const piece = new SlicedPiece(mesh, this._acquireMaterial(tint), p, _v, _axis);
      this.pieces.push(piece);
      this.scene.add(piece.mesh);
    }
  }

  fixedUpdate(dt) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const piece = this.pieces[i];
      piece.fixedUpdate(dt);
      if (piece.dead) {
        this.scene.remove(piece.mesh);
        this.materialPool.push(piece.mesh.material);
        this.pieces.splice(i, 1);
      }
    }
  }

  render(alpha) {
    for (const piece of this.pieces) piece.render(alpha);
  }
}
