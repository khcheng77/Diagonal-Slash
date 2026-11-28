import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { addCameraFade } from '../utils/cameraFade.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const _x = new THREE.Vector3();
const _z = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** 角度差，結果在 [0, 2π) */
const wrap = (a) => ((a % TAU) + TAU) % TAU;

/**
 * 村莊的圍欄／城牆（VILLAGES[].walls：'stone' 城牆、'fence' 木圍欄）。
 * 一圈是一個圓，切成許多段（segment），東南西北各一道門（gate）。
 *
 * 規則（who）：
 * - 'ally'（玩家、同伴）：門可以通過；完好的牆段擋住
 * - 'monster'：門與完好的牆段都擋住，只能從缺口（被砍斷的牆段）進出
 * - 'attack'（箭、重踏、近戰、同伴的攻擊）：門與完好的牆段都擋住
 *
 * 畫面：牆段各種類一個 InstancedMesh（砍斷就把該實例縮成 0）、門框／塔樓合併成一個 mesh、門板一個 InstancedMesh。
 * 砍斷的牆段用 SliceEffects.sliceTree 的鉸鏈倒下動畫，過 repairTime 秒由村民修好。
 */
export class WallSystem {
  constructor(scene, { slices, dust } = {}) {
    this.scene = scene;
    this.slices = slices;
    this.dust = dust;
    const W = config.walls;
    this.rings = config.villageModels.villages
      .filter((v) => v.walls)
      .map((v) => this._buildRing(v, v.walls, W[v.walls]));

    this.geometries = { fence: createFenceGeometry(W.fence), stone: createStoneGeometry(W.stone) };
    this.materials = {};
    this.segmentMeshes = {};
    for (const kind of ['fence', 'stone']) {
      const segs = this.rings.filter((r) => r.kind === kind).flatMap((r) => r.segments.filter((s) => !s.gate));
      if (segs.length === 0) continue;
      const mat = addCameraFade(new THREE.MeshLambertMaterial({ vertexColors: true }), `walls-${kind}`);
      const mesh = new THREE.InstancedMesh(this.geometries[kind], mat, segs.length);
      segs.forEach((seg, i) => {
        seg.instance = i;
        seg.mesh = mesh;
        mesh.setMatrixAt(i, seg.matrix);
      });
      mesh.receiveShadow = true;
      mesh.name = `walls-${kind}`;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      this.segmentMeshes[kind] = mesh;
      this.materials[kind] = mat;
    }
    this.gateMesh = this._createGateFrames();
    this.doors = this._createDoors();
    this._repairs = [];
  }

  // ---------- 建構 ----------

  _buildRing(v, kind, cfg) {
    const R = v.radius + config.walls.offset;
    const ring = { village: v.name, cx: v.x, cz: v.z, R, kind, cfg, segments: [], gates: [], half: cfg.thickness / 2 };
    const gateSpan = cfg.gateWidth / R; // 門佔的角度
    // 門在東、南、西、北（世界 +x、+z、-x、-z；畫面上方是 -z）
    const gateAngles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    for (const g of gateAngles) {
      const gate = this._segment(ring, g - gateSpan / 2, gateSpan, true);
      ring.gates.push(gate);
      // 這道門到下一道門之間的牆
      const start = g + gateSpan / 2;
      const arc = Math.PI / 2 - gateSpan;
      const n = Math.max(1, Math.round((arc * R) / cfg.segmentLength));
      for (let i = 0; i < n; i++) this._segment(ring, start + (arc * i) / n, arc / n, false);
    }
    return ring;
  }

  _segment(ring, a0, span, gate) {
    const { cx, cz, R } = ring;
    const am = a0 + span / 2;
    const x0 = cx + Math.cos(a0) * R;
    const z0 = cz + Math.sin(a0) * R;
    const x1 = cx + Math.cos(a0 + span) * R;
    const z1 = cz + Math.sin(a0 + span) * R;
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const len = Math.hypot(x1 - x0, z1 - z0);
    // 區域座標：x 沿著牆（切線方向）、y 朝上、z 朝村莊內側
    _x.set(x1 - x0, 0, z1 - z0).normalize();
    _z.set(cx - mx, 0, cz - mz).normalize();
    const y = Math.min(heightAt(x0, z0), heightAt(x1, z1), heightAt(mx, mz)) - 0.25; // 稍微埋進地面，坡地上不會懸空
    const matrix = new THREE.Matrix4().makeBasis(_x, UP, _z).setPosition(mx, y, mz);
    if (!gate) matrix.scale(_s.set(len / ring.cfg.segmentLength, 1, 1));
    const seg = {
      ring,
      a0: wrap(a0),
      span,
      am,
      gate,
      broken: false,
      repairTimer: 0,
      x: mx,
      z: mz,
      y,
      len,
      matrix,
      open: 0, // 門：0 關、1 開
      openTarget: 0,
      pieces: null,
    };
    ring.segments.push(seg);
    return seg;
  }

  _createGateFrames() {
    const parts = [];
    for (const ring of this.rings) {
      const geo = ring.kind === 'stone' ? createStoneGateGeometry(ring.cfg) : createFenceGateGeometry(ring.cfg);
      for (const gate of ring.gates) parts.push(geo.clone().applyMatrix4(gate.matrix));
      geo.dispose();
    }
    if (parts.length === 0) return null;
    const merged = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    merged.computeBoundingSphere();
    const mat = addCameraFade(new THREE.MeshLambertMaterial({ vertexColors: true }), 'walls-gates');
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    mesh.name = 'wall-gates';
    this.scene.add(mesh);
    return mesh;
  }

  /** 門板：每道門兩片，鉸鏈在門框兩側，往村內打開 */
  _createDoors() {
    const gates = this.rings.flatMap((r) => r.gates);
    const W = config.walls;
    const leaf = new THREE.BoxGeometry(1, 1, 0.14);
    leaf.translate(0.5, 0.5, 0); // 原點在鉸鏈下緣
    paint(leaf, new THREE.Color(W.stone.woodColor));
    // 木板紋：頂點色依 x 交錯明暗
    const pos = leaf.attributes.position;
    const col = leaf.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const k = Math.floor(pos.getX(i) * 4) % 2 ? 0.86 : 1;
      col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
    }
    const mat = addCameraFade(new THREE.MeshLambertMaterial({ vertexColors: true }), 'walls-doors');
    const mesh = new THREE.InstancedMesh(leaf, mat, Math.max(1, gates.length * 2));
    mesh.name = 'wall-doors';
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this._doorGates = gates;
    gates.forEach((g) => this._writeDoors(mesh, g));
    return mesh;
  }

  _writeDoors(mesh, gate) {
    const i = this._doorGates.indexOf(gate);
    const cfg = gate.ring.cfg;
    const w = cfg.gateWidth / 2 - (gate.ring.kind === 'stone' ? 0.1 : 0.2);
    const h = gate.ring.kind === 'stone' ? cfg.height * 0.95 : cfg.height * 0.9;
    const angle = gate.open * 1.45;
    for (const side of [-1, 1]) {
      // 左片鉸鏈在 -gateWidth/2，往 +z（村內）轉開；右片鏡像
      _m.makeTranslation(side * (cfg.gateWidth / 2), 0.05, 0);
      _q.setFromAxisAngle(UP, side < 0 ? -angle : Math.PI + angle);
      _m2.compose(_p.set(0, 0, 0), _q, _s.set(w, h, 1));
      _m.multiply(_m2);
      mesh.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), _m2.multiplyMatrices(gate.matrix, _m));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- 規則 ----------

  _segAt(ring, a) {
    const t = wrap(a);
    for (const seg of ring.segments) if (wrap(t - seg.a0) < seg.span) return seg;
    return ring.segments[0];
  }

  _solid(seg, who) {
    if (seg.broken) return false;
    if (seg.gate) return who !== 'ally';
    return true;
  }

  /** 是否在某個村莊的牆內（回傳那一圈，或 null） */
  inside(x, z) {
    for (const ring of this.rings) if (Math.hypot(x - ring.cx, z - ring.cz) < ring.R) return ring;
    return null;
  }

  /** 把圓推出牆（寫回 pos）；以上一步在牆內或牆外決定推到哪一側。回傳是否有推 */
  resolve(pos, prev, radius, who) {
    let pushed = false;
    for (const ring of this.rings) {
      const dx = pos.x - ring.cx;
      const dz = pos.z - ring.cz;
      const d = Math.hypot(dx, dz);
      const half = ring.half + radius;
      if (Math.abs(d - ring.R) >= half || d < 1e-6) continue;
      if (!this._solid(this._segAt(ring, Math.atan2(dz, dx)), who)) continue;
      const wasInside = Math.hypot(prev.x - ring.cx, prev.z - ring.cz) < ring.R;
      const target = wasInside ? ring.R - half : ring.R + half;
      pos.x = ring.cx + (dx / d) * target;
      pos.z = ring.cz + (dz / d) * target;
      pushed = true;
    }
    return pushed;
  }

  /** 線段 A→B 是否被某一圈擋住（回傳那一圈或 null） */
  _blockingRing(ax, az, bx, bz, who) {
    for (const ring of this.rings) {
      const fx = ax - ring.cx;
      const fz = az - ring.cz;
      const dx = bx - ax;
      const dz = bz - az;
      const a = dx * dx + dz * dz;
      if (a < 1e-9) continue;
      const b = 2 * (fx * dx + fz * dz);
      const c = fx * fx + fz * fz - ring.R * ring.R;
      const disc = b * b - 4 * a * c;
      if (disc <= 0) continue;
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t < 0 || t > 1) continue;
        const px = fx + dx * t;
        const pz = fz + dz * t;
        if (this._solid(this._segAt(ring, Math.atan2(pz, px)), who)) return ring;
      }
    }
    return null;
  }

  /** 線段 A→B 是否被牆擋住 */
  blocks(ax, az, bx, bz, who) {
    return this._blockingRing(ax, az, bx, bz, who) !== null;
  }

  /**
   * 怪物要去打的目標在牆的另一側時：有缺口就繞去缺口（先到牆外的缺口前，再穿過去），
   * 沒有缺口就在原地等（回傳自己的位置）。不需要繞路回傳 null。
   */
  waypoint(mx, mz, tx, tz) {
    const ring = this._blockingRing(mx, mz, tx, tz, 'monster');
    if (!ring) return null;
    const am = Math.atan2(mz - ring.cz, mx - ring.cx);
    let best = null;
    let bestD = Infinity;
    for (const seg of ring.segments) {
      if (!seg.broken) continue;
      const d = Math.min(wrap(seg.am - am), wrap(am - seg.am));
      if (d < bestD) {
        bestD = d;
        best = seg;
      }
    }
    if (!best) return { x: mx, z: mz };
    const ux = Math.cos(best.am);
    const uz = Math.sin(best.am);
    const monsterInside = Math.hypot(mx - ring.cx, mz - ring.cz) < ring.R;
    const near = monsterInside ? -1 : 1; // 怪物這一側
    const fx = ring.cx + ux * (ring.R + near * 2.5);
    const fz = ring.cz + uz * (ring.R + near * 2.5);
    if (Math.hypot(mx - fx, mz - fz) > 2) return { x: fx, z: fz };
    return { x: ring.cx + ux * (ring.R - near * 3), z: ring.cz + uz * (ring.R - near * 3) };
  }

  // ---------- 砍斷 ----------

  /** 玩家附近、還完好的牆段（斬擊判定用） */
  segmentsNear(x, z, range) {
    const out = [];
    for (const ring of this.rings) {
      if (Math.abs(Math.hypot(x - ring.cx, z - ring.cz) - ring.R) > range) continue;
      for (const seg of ring.segments) {
        if (seg.gate || seg.broken) continue;
        if (Math.hypot(seg.x - x, seg.z - z) < range) out.push(seg);
      }
    }
    return out;
  }

  geometryOf(seg) {
    return this.geometries[seg.ring.kind];
  }

  cutMinLevel(seg) {
    return seg.ring.cfg.cutMinLevel;
  }

  /** 砍斷一段：從畫面移除、播放倒下動畫，過一段時間修好 */
  cut(seg, plane, playerPos) {
    if (seg.broken || seg.gate) return false;
    seg.broken = true;
    seg.repairTimer = config.walls.repairTime;
    seg.mesh.setMatrixAt(seg.instance, ZERO);
    seg.mesh.instanceMatrix.needsUpdate = true;
    const cap = new THREE.Color(seg.ring.cfg.capColor);
    this.slices?.sliceTree(this.geometryOf(seg), seg.matrix, plane, playerPos, (tip) => this.dust?.burst(tip.x, tip.y + 0.2, tip.z, 1.2, 18, 0.9), cap);
    this.dust?.burst(seg.x, seg.y + 1, seg.z, seg.len * 0.4, 16, 0.6);
    return true;
  }

  // ---------- 更新 ----------

  /** 修補缺口（固定步長） */
  fixedUpdate(dt) {
    if (config.walls.repairTime <= 0) return;
    for (const ring of this.rings) {
      for (const seg of ring.segments) {
        if (!seg.broken) continue;
        seg.repairTimer -= dt;
        if (seg.repairTimer > 0) continue;
        seg.broken = false;
        seg.mesh.setMatrixAt(seg.instance, seg.matrix);
        seg.mesh.instanceMatrix.needsUpdate = true;
        this.dust?.burst(seg.x, seg.y + 0.8, seg.z, seg.len * 0.5, 14, 0.5);
        this.onRepair?.(seg);
      }
    }
  }

  /** 開關門：玩家或同伴走近就開 */
  update(dt, allies) {
    const W = config.walls;
    for (const gate of this._doorGates) {
      const near = allies.some((a) => Math.hypot(a.position.x - gate.x, a.position.z - gate.z) < W.doorOpenDistance);
      const target = near ? 1 : 0;
      if (gate.open === target) continue;
      gate.open = target > gate.open ? Math.min(1, gate.open + W.doorSpeed * dt) : Math.max(0, gate.open - W.doorSpeed * dt);
      this._writeDoors(this.doors, gate);
    }
  }

  /** 啟動時預編譯 shader 用 */
  get allMaterials() {
    return Object.values(this.materials);
  }
}

// ---------- 幾何體（區域座標：x 沿牆、y 朝上、z 朝村內；原點在底部中央） ----------

function paint(geo, color) {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function nonIndexed(geo) {
  return geo.index ? geo.toNonIndexed() : geo;
}

/** 木圍欄一段：尖頭木樁＋兩條橫木 */
function createFenceGeometry(cfg) {
  const L = cfg.segmentLength;
  const h = cfg.height;
  const stake = new THREE.Color(cfg.stakeColor);
  const rail = new THREE.Color(cfg.railColor);
  const parts = [];
  const n = Math.round(L / cfg.stakeSpacing);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * (L / n);
    const hh = h * (0.92 + ((i * 7) % 5) * 0.03); // 高低略有不同
    const c = stake.clone().offsetHSL(0, 0, ((i * 5) % 3) * 0.025 - 0.025);
    parts.push(paint(nonIndexed(new THREE.CylinderGeometry(0.15, 0.17, hh, 6).translate(x, hh / 2, 0)), c));
    parts.push(paint(nonIndexed(new THREE.ConeGeometry(0.15, 0.4, 6).translate(x, hh + 0.2, 0)), c));
  }
  for (const y of [h * 0.3, h * 0.72]) {
    parts.push(paint(nonIndexed(new THREE.BoxGeometry(L, 0.16, 0.12).translate(0, y, 0.2)), rail));
  }
  const geo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 石城牆一段：牆身＋底部較暗的石基＋城垛 */
function createStoneGeometry(cfg) {
  const L = cfg.segmentLength;
  const h = cfg.height;
  const t = cfg.thickness;
  const stone = new THREE.Color(cfg.stoneColor);
  const dark = new THREE.Color(cfg.stoneDarkColor);
  const parts = [
    paint(nonIndexed(new THREE.BoxGeometry(L, h, t).translate(0, h / 2, 0)), stone),
    paint(nonIndexed(new THREE.BoxGeometry(L, 0.7, t + 0.3).translate(0, 0.35, 0)), dark),
    // 城垛外沿（走道外側的矮牆上的凸塊）
  ];
  const n = Math.max(2, Math.round(L / 1));
  for (let i = 0; i < n; i += 2) {
    const x = -L / 2 + (i + 0.5) * (L / n);
    parts.push(paint(nonIndexed(new THREE.BoxGeometry(L / n, 0.6, t * 0.45).translate(x, h + 0.3, -t * 0.27)), stone));
  }
  const geo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 木圍欄的門框：兩根高柱＋橫樑 */
function createFenceGateGeometry(cfg) {
  const w = cfg.gateWidth;
  const h = cfg.height + 0.9;
  const post = new THREE.Color(cfg.railColor);
  const parts = [];
  for (const s of [-1, 1]) parts.push(paint(nonIndexed(new THREE.BoxGeometry(0.38, h, 0.38).translate((s * w) / 2, h / 2, 0)), post));
  parts.push(paint(nonIndexed(new THREE.BoxGeometry(w + 0.8, 0.3, 0.32).translate(0, h - 0.15, 0)), post));
  parts.push(paint(nonIndexed(new THREE.BoxGeometry(w * 0.5, 0.5, 0.08).translate(0, h - 0.6, -0.22)), new THREE.Color(cfg.stakeColor)));
  const geo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return geo;
}

/** 城門：兩座塔樓（有城垛）＋門洞上方的拱樑 */
function createStoneGateGeometry(cfg) {
  const w = cfg.gateWidth;
  const ts = cfg.towerSize;
  const th = cfg.towerHeight;
  const stone = new THREE.Color(cfg.stoneColor);
  const dark = new THREE.Color(cfg.stoneDarkColor);
  const parts = [];
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + ts / 2);
    parts.push(paint(nonIndexed(new THREE.BoxGeometry(ts, th, ts).translate(x, th / 2, 0)), stone));
    parts.push(paint(nonIndexed(new THREE.BoxGeometry(ts + 0.3, 0.8, ts + 0.3).translate(x, 0.4, 0)), dark));
    // 塔頂城垛（四角）
    for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      parts.push(paint(nonIndexed(new THREE.BoxGeometry(0.8, 0.7, 0.8).translate(x + (ox * (ts - 0.8)) / 2, th + 0.35, (oz * (ts - 0.8)) / 2)), stone));
    }
  }
  parts.push(paint(nonIndexed(new THREE.BoxGeometry(w + 0.2, 1.1, cfg.thickness + 0.2).translate(0, cfg.height + 0.55, 0)), dark));
  const geo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return geo;
}
