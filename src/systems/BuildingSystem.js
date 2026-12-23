import * as THREE from 'three';
import { config } from '../config.js';
import { buildingTemplates, WINDOW_COLOR } from '../game/buildingTemplates.js';
import { addCameraFade } from '../utils/cameraFade.js';

const _up = new THREE.Vector3(0, 1, 0);
const _g = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * 村莊建築：所有方塊共用一個 InstancedMesh（每塊自己的顏色），全村 1 個 draw call。
 *
 * 方塊分成「群組」，每個群組對應一個 Rapier 剛體：
 * - 固定群組：還站著的建築（或被切過剩下的廢墟），一個 fixed body 帶多個方塊碰撞體
 * - 動態群組：被切下來的部分，一個 dynamic body 帶多個方塊碰撞體（複合剛體），整塊滑落、翻倒；
 *   靜止後方塊依序縮小消失（不用下沉：下沉會穿過底下的廢墟）
 *
 * Rapier 是非同步載入的：載入前建築照常顯示、能擋路，只是還不能切。
 */
export class BuildingSystem {
  constructor(scene, dust) {
    this.scene = scene;
    this.dust = dust;
    this.physics = null;
    this.blocks = [];
    this.groups = [];
    this.debris = []; // 動態群組，依建立順序
    /** @type {(() => void) | null} 碎塊落地時呼叫（音效用） */
    this.onImpact = null;

    this._buildVillage();

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = addCameraFade(new THREE.MeshLambertMaterial(), 'buildings');
    this.mesh = new THREE.InstancedMesh(geo, mat, this.blocks.length);
    this.mesh.name = 'village-blocks';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // 碎塊會飛出原本的包圍球
    const size = config.village.blockSize;
    _s.setScalar(size);
    for (const b of this.blocks) {
      _m.compose(b.pos, _q.identity(), _s);
      this.mesh.setMatrixAt(b.index, _m);
      this.mesh.setColorAt(b.index, b.color);
    }
    scene.add(this.mesh);
  }

  get ready() {
    return this.physics !== null;
  }

  /** 依 VILLAGES 的配置（config.villageModels.villages，種類用 config.village.blockTypes 換成方塊樣板）產生所有方塊，每棟一個固定群組 */
  _buildVillage() {
    const v = config.village;
    const palette = { ...v.colors, window: WINDOW_COLOR };
    const shops = config.shop.locations.map((s) => ({ ...s, type: 'shed', indestructible: true }));
    const chapels = config.chapel.locations.map((c) => ({ ...c, rot: 0, type: 'tower', indestructible: true })); // 方塊版：以塔樓代替
    const houses = config.villageModels.villages.flatMap((vil) =>
      vil.layout.map((p) => ({
        ...p,
        type: v.blockTypes[p.type] ?? v.blockDefault,
        rot: ((p.rot ?? 0) % 180 + 180) % 180, // 方塊樣板左右對稱，只分 0／90
        indestructible: !!(p.indestructible || p.guild),
      })),
    );
    for (const place of [...houses, ...shops, ...chapels]) {
      const template = buildingTemplates[place.type];
      if (!template) throw new Error(`未知的建築類型：${place.type}`);
      const group = this._newGroup(false);
      group.indestructible = !!place.indestructible;
      group.repairTimer = 0;
      const rot = place.rot === 90;
      for (const raw of template()) {
        const x = rot ? raw.z : raw.x;
        const z = rot ? -raw.x : raw.z;
        const color = new THREE.Color(palette[raw.color]);
        color.offsetHSL(0, 0, (Math.random() * 2 - 1) * v.colorJitter);
        const block = {
          index: this.blocks.length,
          pos: new THREE.Vector3(place.x + x, raw.y, place.z + z), // 固定群組時為世界座標
          local: new THREE.Vector3(), // 動態群組時為相對剛體的位置
          color,
          collider: null,
          group,
          hidden: false,
        };
        this.blocks.push(block);
        group.blocks.push(block);
      }
      group.original = [...group.blocks]; // 自動修復用
      this._refreshFixedBounds(group);
    }
  }

  _newGroup(dynamic) {
    const group = {
      dynamic,
      blocks: [],
      body: null,
      bounds: new THREE.Box3(), // 固定群組的世界包圍盒（斬擊判定用）
      obstacle: null, // 固定群組擋路用的 XZ 矩形
      // 動態群組
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      prevPos: new THREE.Vector3(),
      prevQuat: new THREE.Quaternion(),
      age: 0,
      settled: 0,
      vanishing: -1, // >= 0 表示正在消失（經過秒數）
      sliding: true, // 低摩擦的滑落階段
      lastVy: 0,
      impactCooldown: 0,
      extent: 1,
    };
    if (!dynamic) this.groups.push(group);
    return group;
  }

  /** 重算固定群組的包圍盒與擋路矩形（只算人物高度範圍內的方塊） */
  _refreshFixedBounds(group) {
    const half = config.village.blockSize / 2;
    group.bounds.makeEmpty();
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const b of group.blocks) {
      group.bounds.expandByPoint(_v.copy(b.pos).subScalar(half));
      group.bounds.expandByPoint(_v.copy(b.pos).addScalar(half));
      if (b.pos.y < 1.8) {
        minX = Math.min(minX, b.pos.x - half);
        maxX = Math.max(maxX, b.pos.x + half);
        minZ = Math.min(minZ, b.pos.z - half);
        maxZ = Math.max(maxZ, b.pos.z + half);
      }
    }
    group.obstacle = minX < maxX ? { minX, maxX, minZ, maxZ } : null;
  }

  /** Rapier 載入完成後呼叫：為每個固定群組建立剛體與碰撞體 */
  attachPhysics(physics) {
    this.physics = physics;
    for (const group of this.groups) {
      group.body = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
      for (const b of group.blocks) b.collider = this._createCollider(b.pos, group.body);
    }
  }

  _createCollider(localPos, body, sliding = false) {
    const { RAPIER, world } = this.physics;
    const h = config.village.blockSize / 2;
    const desc = RAPIER.ColliderDesc.cuboid(h, h, h)
      .setTranslation(localPos.x, localPos.y, localPos.z)
      .setFriction(sliding ? config.building.slideFriction : config.physics.blockFriction)
      .setFrictionCombineRule(sliding ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average)
      .setRestitution(config.physics.blockRestitution);
    return world.createCollider(desc, body);
  }

  /** 滑落階段結束：恢復正常摩擦力，避免在地上一直滑 */
  _endSlide(group) {
    if (!group.sliding) return;
    group.sliding = false;
    const rule = this.physics.RAPIER.CoefficientCombineRule.Average;
    for (const b of group.blocks) {
      b.collider.setFriction(config.physics.blockFriction);
      b.collider.setFrictionCombineRule(rule);
    }
  }

  /** 可以被斬擊的群組（還站著的建築／廢墟） */
  get standing() {
    return this.groups.filter((g) => g.blocks.length > 0 && !g.indestructible);
  }

  /**
   * 用平面切開固定群組。
   * 方塊依中心點在平面哪一側分成兩群：較高（或較小）的一群變成動態剛體滑落。
   * @returns {boolean} 是否真的切開
   */
  cut(group, plane) {
    if (!this.ready || group.dynamic || group.indestructible) return false;
    const cfg = config.building;
    const front = [];
    const back = [];
    for (const b of group.blocks) (plane.distanceToPoint(b.pos) >= 0 ? front : back).push(b);
    if (front.length < cfg.minMovingBlocks || back.length < cfg.minMovingBlocks) return false;

    // 決定哪一側掉下來：重心明顯較高的一側；差不多高時取較小的一側
    const cf = centroid(front, new THREE.Vector3());
    const cb = centroid(back, new THREE.Vector3());
    let movingFront;
    if (Math.abs(cf.y - cb.y) > 0.4) movingFront = cf.y > cb.y;
    else movingFront = front.length < back.length;
    const moving = movingFront ? front : back;
    const staying = movingFront ? back : front;
    const center = movingFront ? cf : cb;
    const outward = plane.normal.clone();
    if (!movingFront) outward.negate();

    this._emitCutDust(group.blocks, plane);

    // 從固定剛體移除，固定群組只留下另一側
    const { RAPIER, world } = this.physics;
    for (const b of moving) {
      world.removeCollider(b.collider, false);
      b.collider = null;
    }
    group.blocks = staying;
    group.repairTimer = cfg.repairTime; // 每切一次重新計時
    this._refreshFixedBounds(group);

    // 初速度：沿切面往下滑 + 沿法線離開；角速度：往外翻倒
    _g.set(0, -1, 0);
    _v.copy(_g).addScaledVector(outward, -_g.dot(outward)); // 重力在切面上的分量
    const slide = _v.lengthSq() > 1e-4 ? _v.normalize().clone() : new THREE.Vector3();
    const vel = slide.multiplyScalar(cfg.slidePush).addScaledVector(outward, cfg.outwardPush);
    const tipAxis = new THREE.Vector3(outward.x, 0, outward.z);
    if (tipAxis.lengthSq() > 1e-4) tipAxis.normalize().crossVectors(_up, tipAxis.clone()).normalize();
    const angvel = tipAxis.multiplyScalar(cfg.tipSpin);

    const debris = this._newGroup(true);
    debris.pos.copy(center);
    debris.prevPos.copy(center);
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(center.x, center.y, center.z)
      .setLinvel(vel.x, vel.y, vel.z)
      .setAngvel({ x: angvel.x, y: angvel.y, z: angvel.z })
      .setCanSleep(true);
    debris.body = world.createRigidBody(desc);
    let extent = 0;
    for (const b of moving) {
      b.local.copy(b.pos).sub(center);
      extent = Math.max(extent, Math.hypot(b.local.x, b.local.z));
      b.collider = this._createCollider(b.local, debris.body, true);
      b.vanishDelay = Math.random() * 0.5;
      b.group = debris;
      debris.blocks.push(b);
    }
    debris.extent = Math.max(extent, 0.5);
    this.debris.push(debris);

    // 碎塊太多時，最舊的提早消失
    const live = this.debris.filter((d) => d.vanishing < 0);
    if (live.length > cfg.maxDebris) this._startVanish(live[0]);
    return true;
  }

  _emitCutDust(blocks, plane) {
    const d = config.dust;
    const size = config.village.blockSize;
    let n = 0;
    for (const b of blocks) {
      if (Math.abs(plane.distanceToPoint(b.pos)) > size) continue;
      for (let k = 0; k < d.cutParticlesPerBlock && n < d.maxCutParticles; k++, n++) {
        this.dust.emit(b.pos.x, b.pos.y, b.pos.z, 0.6);
      }
    }
  }

  _startVanish(group) {
    if (group.vanishing >= 0) return;
    group.vanishing = 0;
    // 移除剛體（連同碰撞體），之後只做視覺上的縮小消失
    this.physics.world.removeRigidBody(group.body);
    group.body = null;
    for (const b of group.blocks) b.collider = null;
    group.prevPos.copy(group.pos);
    group.prevQuat.copy(group.quat);
    this.dust.burst(group.pos.x, Math.max(group.pos.y - 0.5, 0.2), group.pos.z, group.extent, 14, 0.5);
  }

  /** 被切過的建築倒數修復（等切下來的碎塊都消失了才修） */
  _updateRepairs(dt) {
    if (config.building.repairTime <= 0) return;
    for (const group of this.groups) {
      if (group.dynamic || !group.original || group.blocks.length === group.original.length) continue;
      group.repairTimer -= dt;
      if (group.repairTimer > 0) continue;
      if (group.original.some((b) => b.group !== group && !b.hidden)) {
        group.repairTimer = 1; // 碎塊還在：等一下再試
        continue;
      }
      const size = config.village.blockSize;
      _s.setScalar(size);
      for (const b of group.original) {
        if (b.group === group) continue;
        b.group = group;
        b.hidden = false;
        b.collider = this._createCollider(b.pos, group.body);
        _m.compose(b.pos, _q.identity(), _s);
        this.mesh.setMatrixAt(b.index, _m);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
      group.blocks = [...group.original];
      this._refreshFixedBounds(group);
      const c = group.bounds.getCenter(_v).clone();
      this.dust.burst(c.x, 0.4, c.z, 3, 40, 0.7);
      this.onRepair?.(c);
    }
  }

  fixedUpdate(dt) {
    if (!this.ready) return;
    this._updateRepairs(dt);
    if (this.debris.length === 0) return;
    const cfg = config.building;

    for (const g of this.debris) {
      g.prevPos.copy(g.pos);
      g.prevQuat.copy(g.quat);
    }
    this.physics.world.step();

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const g = this.debris[i];
      g.age += dt;
      if (g.vanishing >= 0) {
        g.vanishing += dt;
        if (g.vanishing >= cfg.vanishTime) {
          for (const b of g.blocks) {
            b.hidden = true;
            this.mesh.setMatrixAt(b.index, ZERO_MATRIX);
          }
          this.mesh.instanceMatrix.needsUpdate = true;
          this.debris.splice(i, 1);
        }
        continue;
      }

      const t = g.body.translation();
      const r = g.body.rotation();
      g.pos.set(t.x, t.y, t.z);
      g.quat.set(r.x, r.y, r.z, r.w);

      // 落地衝擊：往下的速度突然被擋住 → 揚起煙塵
      const vy = g.body.linvel().y;
      g.impactCooldown = Math.max(0, g.impactCooldown - dt);
      if (g.lastVy < -3 && vy - g.lastVy > 2.5 && g.impactCooldown === 0) {
        const n = Math.round(config.dust.impactParticles * Math.min(1, -g.lastVy / 8));
        this.dust.burst(g.pos.x, 0.3, g.pos.z, g.extent, n, 1.2);
        g.impactCooldown = 0.4;
        this.onImpact?.();
        if (g.pos.y < 1.5) this._endSlide(g); // 落到地面附近（不是撞到底下的廢墟）
      }
      g.lastVy = vy;
      if (g.age > cfg.slideTime) this._endSlide(g);

      // 靜止一段時間或存在太久就下沉
      const v = g.body.linvel();
      const still = g.body.isSleeping() || Math.hypot(v.x, v.y, v.z) < 0.15;
      g.settled = still ? g.settled + dt : 0;
      if (g.settled > cfg.settleTime || g.age > cfg.maxLifetime) this._startVanish(g);
    }
  }

  /** 每幀把動態群組的（插值後）變換寫入方塊的 instance matrix */
  render(alpha) {
    if (this.debris.length === 0) return;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const size = config.village.blockSize;
    const vanishSpan = config.building.vanishTime * 0.5;
    _s.setScalar(size);
    for (const g of this.debris) {
      p.lerpVectors(g.prevPos, g.pos, alpha);
      q.slerpQuaternions(g.prevQuat, g.quat, alpha);
      for (const b of g.blocks) {
        _v.copy(b.local).applyQuaternion(q).add(p);
        if (g.vanishing >= 0) {
          // 每塊錯開時間縮小，看起來像崩解
          const k = 1 - THREE.MathUtils.clamp((g.vanishing - b.vanishDelay) / vanishSpan, 0, 1);
          _s.setScalar(size * k);
        }
        _m.compose(_v, q, _s);
        this.mesh.setMatrixAt(b.index, _m);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 圓形（人物）與建築的碰撞：把圓推出擋路矩形 */
  resolveCircle(pos, radius) {
    for (const g of this.groups) {
      const o = g.obstacle;
      if (!o) continue;
      const cx = Math.max(o.minX, Math.min(pos.x, o.maxX));
      const cz = Math.max(o.minZ, Math.min(pos.z, o.maxZ));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = cx + (dx / d) * radius;
        pos.z = cz + (dz / d) * radius;
      } else {
        // 圓心在矩形內：從最近的一邊推出去
        const pushes = [
          [o.minX - radius - pos.x, 0],
          [o.maxX + radius - pos.x, 0],
          [0, o.minZ - radius - pos.z],
          [0, o.maxZ + radius - pos.z],
        ];
        pushes.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        pos.x += pushes[0][0];
        pos.z += pushes[0][1];
      }
    }
  }

  /** 某點是否在（外擴 margin 的）建築範圍內，生成怪物時用 */
  isBlocked(x, z, margin = 1) {
    return this.groups.some((g) => {
      const o = g.obstacle;
      return o && x > o.minX - margin && x < o.maxX + margin && z > o.minZ - margin && z < o.maxZ + margin;
    });
  }
}

function centroid(blocks, out) {
  out.set(0, 0, 0);
  for (const b of blocks) out.add(b.pos);
  return out.divideScalar(blocks.length);
}
