import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

const _z = new THREE.Vector3(0, 0, 1);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * 弓手射出的箭：直線飛行（不受重力，方便玩家預判與斬落）。
 * 全部箭用一個 InstancedMesh（1 個 draw call）。
 */
export class Projectiles {
  constructor(scene) {
    const p = config.projectile;
    this.items = [];
    for (let i = 0; i < p.maxActive; i++) {
      this.items.push({ alive: false, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0 });
    }
    this.mesh = new THREE.InstancedMesh(createArrowGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), p.maxActive);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'arrows';
    for (let i = 0; i < p.maxActive; i++) this.mesh.setMatrixAt(i, ZERO);
    scene.add(this.mesh);
  }

  /** 從 from 射向 target（目標的胸口高度） */
  fire(from, target, damage) {
    const p = config.projectile;
    const it = this.items.find((x) => !x.alive);
    if (!it) return;
    it.alive = true;
    it.age = 0;
    it.damage = damage;
    it.pos.copy(from);
    it.prev.copy(from);
    it.vel.copy(target).sub(from).normalize().multiplyScalar(p.speed);
  }

  /** 移除（被斬落或打中）；回傳位置供特效使用 */
  kill(it) {
    it.alive = false;
    return it.pos;
  }

  get active() {
    return this.items.filter((x) => x.alive);
  }

  /**
   * @param {number} dt
   * @param {{position: THREE.Vector3}[]} targets 可以被箭打中的對象（玩家與還站著的同伴）
   * @param {(target: object, damage:number, from:THREE.Vector3) => void} onHit
   */
  fixedUpdate(dt, targets, onHit) {
    const p = config.projectile;
    for (const it of this.items) {
      if (!it.alive) continue;
      it.prev.copy(it.pos);
      it.age += dt;
      it.pos.addScaledVector(it.vel, dt);
      // 撞到地面，或被村莊的牆擋下（blocked 由 Game 注入）
      if (it.age > p.lifetime || it.pos.y < heightAt(it.pos.x, it.pos.z) || this.blocked?.(it.prev, it.pos)) {
        it.alive = false;
        continue;
      }
      // 飛天船的魔法護盾（shield 由 Game 注入）
      if (this.shield?.(it.pos)) {
        it.alive = false;
        continue;
      }
      for (const target of targets) {
        const dx = it.pos.x - target.position.x;
        const dz = it.pos.z - target.position.z;
        const dy = it.pos.y - target.position.y;
        if (dx * dx + dz * dz < p.hitRadius * p.hitRadius && dy > 0 && dy < 2) {
          it.alive = false;
          onHit(target, it.damage, it.pos.clone().sub(it.vel));
          break;
        }
      }
    }
  }

  render(alpha) {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (!it.alive) {
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      _dir.copy(it.vel).normalize();
      _q.setFromUnitVectors(_z, _dir);
      _m.compose(_dir.lerpVectors(it.prev, it.pos, alpha), _q, _one);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function createArrowGeometry() {
  const p = config.projectile;
  const paint = (g, hex) => {
    const c = new THREE.Color(hex);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) c.toArray(arr, i);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };
  const shaft = paint(new THREE.BoxGeometry(0.05, 0.05, 0.8), p.color);
  const tip = paint(new THREE.BoxGeometry(0.1, 0.1, 0.16).translate(0, 0, 0.46), p.tipColor);
  const fletch = paint(new THREE.BoxGeometry(0.16, 0.02, 0.16).translate(0, 0, -0.34), '#e8e2d0');
  return mergeGeometries([shaft, tip, fletch]);
}
