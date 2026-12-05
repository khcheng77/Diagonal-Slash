import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

const _dir = new THREE.Vector3();
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const POOL = 48;

/**
 * 玩家射出的箭與魔彈（物件池）：
 * - 有目標時往目標的身體中心追蹤（homing），目標死掉就直線飛
 * - 碰到任何活著的怪物就命中（onHit 由呼叫端處理傷害與切片）
 * - 撞地、超過壽命、或被村莊的牆擋住（blocked 由 Game 注入）就消失
 * 箭、魔彈、水球各一個 InstancedMesh（共 3 個 draw call）。
 */
export class PlayerShots {
  constructor(scene) {
    this._serial = 0;
    this.items = Array.from({ length: POOL }, () => ({
      alive: false,
      kind: 'arrow',
      pos: new THREE.Vector3(),
      prev: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      target: null,
      damage: 0,
      age: 0,
      lifetime: 1,
      speed: 1,
      homing: 0,
      hitRadius: 0.7,
    }));
    /** @type {((a: THREE.Vector3, b: THREE.Vector3) => boolean) | null} */
    this.blocked = null;

    // 箭：細長的箭桿＋箭頭（沿 +z）
    const b = config.bow;
    const shaft = paint(new THREE.BoxGeometry(0.06, 0.06, 0.9), b.shaftColor);
    const tip = paint(new THREE.ConeGeometry(0.07, 0.2, 5).rotateX(Math.PI / 2).translate(0, 0, 0.55), b.tipColor);
    const arrowGeo = merge([shaft, tip]);
    this.arrows = new THREE.InstancedMesh(arrowGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), POOL);
    // 魔彈：發光的小球（加法混色）
    const m = config.magic;
    this.bolts = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(m.size, 1),
      new THREE.MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      POOL,
    );
    for (const mesh of [this.arrows, this.bolts]) {
      mesh.frustumCulled = false;
      for (let i = 0; i < POOL; i++) mesh.setMatrixAt(i, ZERO);
      scene.add(mesh);
    }
    this.arrows.name = 'player-arrows';
    this.bolts.name = 'player-bolts';
    // 水球（水魔法）：水藍色的發光小球（加法混色）
    const w = config.water;
    this.waterOrbs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(w.size, 1),
      new THREE.MeshBasicMaterial({ color: w.color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
      POOL,
    );
    this.waterOrbs.frustumCulled = false;
    for (let i = 0; i < POOL; i++) this.waterOrbs.setMatrixAt(i, ZERO);
    this.waterOrbs.name = 'player-water';
    scene.add(this.waterOrbs);
  }

  /**
   * @param {'arrow'|'magic'|'water'} kind
   * @param {THREE.Vector3} from
   * @param {THREE.Vector3} dir 初始方向（不必是單位向量）
   * @param {object|null} target 追蹤的怪物
   * @param {number} damage
   */
  fire(kind, from, dir, target, damage) {
    const it = this.items.find((x) => !x.alive);
    if (!it) return null;
    const c = { arrow: config.bow, magic: config.magic, water: config.water }[kind];
    it.alive = true;
    it.kind = kind;
    it.serial = ++this._serial; // 物件會重複使用：外部特效用它判斷是不是同一顆
    it.fx = false; // 有外部特效（WaterBoltFx）時不畫內建的水球
    it.pos.copy(from);
    it.prev.copy(from);
    it.vel.copy(dir).normalize().multiplyScalar(c.speed);
    it.speed = c.speed;
    it.homing = c.homing;
    it.lifetime = c.lifetime;
    it.hitRadius = c.hitRadius;
    it.target = target;
    it.damage = damage;
    it.age = 0;
    return it;
  }

  get active() {
    return this.items.filter((it) => it.alive);
  }

  /**
   * @param {number} dt
   * @param {object[]} monsters
   * @param {(monster: object, shot: object) => void} onHit
   */
  fixedUpdate(dt, monsters, onHit) {
    for (const it of this.items) {
      if (!it.alive) continue;
      it.prev.copy(it.pos);
      it.age += dt;
      // 追蹤：速度方向往目標身體中心轉
      const t = it.target;
      if (t?.alive) {
        _to.set(t.position.x, t.position.y + 0.9 * t.size, t.position.z).sub(it.pos).normalize();
        _dir.copy(it.vel).normalize().lerp(_to, Math.min(1, it.homing * dt)).normalize();
        it.vel.copy(_dir).multiplyScalar(it.speed);
      }
      it.pos.addScaledVector(it.vel, dt);
      if (it.age > it.lifetime || it.pos.y < heightAt(it.pos.x, it.pos.z) || this.blocked?.(it.prev, it.pos)) {
        it.alive = false;
        continue;
      }
      for (const m of monsters) {
        if (!m.alive || m.rising) continue;
        const r = it.hitRadius * m.size;
        const dx = it.pos.x - m.position.x;
        const dz = it.pos.z - m.position.z;
        const dy = it.pos.y - m.position.y;
        if (dx * dx + dz * dz < r * r && dy > -0.3 && dy < 2.2 * m.size) {
          it.alive = false;
          onHit(m, it);
          break;
        }
      }
    }
  }

  render(alpha) {
    let a = 0;
    let b = 0;
    let w = 0;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      this.arrows.setMatrixAt(i, ZERO);
      this.bolts.setMatrixAt(i, ZERO);
      this.waterOrbs.setMatrixAt(i, ZERO);
      if (!it.alive) continue;
      _p.lerpVectors(it.prev, it.pos, alpha);
      if (it.kind === 'arrow') {
        _q.setFromUnitVectors(FORWARD, _dir.copy(it.vel).normalize());
        this.arrows.setMatrixAt(i, _m.compose(_p, _q, _s.set(1, 1, 1)));
        a++;
      } else if (it.kind === 'water') {
        if (it.fx) continue;
        const wob = 1 + Math.sin(it.age * 24) * 0.12;
        this.waterOrbs.setMatrixAt(i, _m.compose(_p, _q.identity(), _s.setScalar(wob)));
        w++;
      } else {
        const pulse = 1 + Math.sin(it.age * 30) * 0.15;
        this.bolts.setMatrixAt(i, _m.compose(_p, _q.identity(), _s.setScalar(pulse)));
        b++;
      }
    }
    this.arrows.instanceMatrix.needsUpdate = true;
    this.bolts.instanceMatrix.needsUpdate = true;
    this.arrows.visible = a > 0;
    this.bolts.visible = b > 0;
    this.waterOrbs.instanceMatrix.needsUpdate = true;
    this.waterOrbs.visible = w > 0;
  }
}

function paint(geo, hex) {
  const g = geo.toNonIndexed();
  const c = new THREE.Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) c.toArray(arr, i);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function merge(geos) {
  const total = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}
