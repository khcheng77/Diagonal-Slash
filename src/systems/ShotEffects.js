import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';

const MAX_VERTS = 32768; // 煙火時火花很多
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _d = new THREE.Vector3();
const _side = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const BLACK = new THREE.Color(0, 0, 0);

/**
 * 飛行道具的特效（加法混色，全部共用一個動態 geometry，1 個 draw call）：
 * - 拖尾（trail）：每幀把擁有者的位置記下來，畫成面向鏡頭、越舊越細越暗的帶子
 * - 光暈（glow）：面向鏡頭的圓形漸層（三角扇，中心亮、邊緣黑＝透明），只畫這一幀
 * - 爆發（burst）：命中火花、發射閃光、火球爆炸（閃光＋擴散的衝擊環＋往外飛的火星）、
 *   治療（光束 beam：from → to 的柔和光帶；光柱 pillar：往上的光；往上飄的光點）
 * - 火星（ember）：小光點粒子，有速度、重力，隨時間變暗
 * 樣式數值在 config.vfx。
 */
export class ShotEffects {
  constructor(scene, camera) {
    this.camera = camera;
    this.trails = new Map(); // key -> { points: [{p, t}], style, touched }
    this.glows = []; // 這一幀要畫的光暈
    this.bursts = []; // { kind, pos, age, life, size }
    this.embers = []; // { pos, vel, age, life, size, color }
    this.fans = []; // 地上往外擴張的扇形火光 { x, z, yaw, half, radius, age, life }
    this.time = 0;
    this.positions = new Float32Array(MAX_VERTS * 3);
    this.colors = new Float32Array(MAX_VERTS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'shot-effects';
    scene.add(this.mesh);
  }

  // ---------- 對外 ----------

  /** 記錄拖尾（每幀呼叫，key 是飛行道具本身）；style：config.vfx 裡的拖尾樣式名稱 */
  trail(key, pos, style) {
    let t = this.trails.get(key);
    if (!t) {
      t = { points: [], style };
      this.trails.set(key, t);
    }
    t.touched = true;
    const last = t.points[t.points.length - 1];
    if (!last || last.p.distanceToSquared(pos) > 0.0004) t.points.push({ p: pos.clone(), t: this.time });
    // 火球拖尾：沿途噴火星
    const s = config.vfx[style];
    if (s.embersPerSecond && Math.random() < s.embersPerSecond * this._dt) {
      this._ember(pos, s.emberSpeed, s.emberLife, s.emberSize, s.emberColor);
    }
  }

  /** 這一幀畫一個光暈 */
  glow(pos, size, color, intensity = 1) {
    this.glows.push({ pos: pos.clone(), size, color, intensity });
  }

  /**
   * 爆發特效（config.vfx 的樣式名稱）；scale 放大（爆炸用爆炸半徑）；
   * to：有 beam 的樣式（治療光束）從 pos 畫到 to
   */
  burst(kind, pos, scale = 1, to = null) {
    const s = config.vfx[kind];
    this.bursts.push({ kind, pos: pos.clone(), to: to?.clone() ?? null, age: 0, life: s.life, scale });
    const spread = s.emberSpread ?? 0;
    for (let i = 0; i < (s.embers ?? 0); i++) {
      const p = spread ? pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * spread, (Math.random() - 0.5) * spread)) : pos;
      this._ember(p, s.emberSpeed * scale, s.emberLife, s.emberSize, s.emberColor, true, s.emberGravity ?? 1);
    }
  }

  /**
   * 地上往外擴張的扇形光（火魔法）：中心在 (x, z)、朝 yaw、半角 half、最後擴到 radius
   * 顏色與壽命用 config.fire 的 fan*
   */
  fan(x, z, yaw, half, radius) {
    this.fans.push({ x, z, yaw, half, radius, age: 0, life: config.fire.fanLife });
  }

  /**
   * 往某個方向（yaw ± half 的扇形內）噴出火星，飛到大約 range 遠；gravity < 0 會往上飄（火焰）
   */
  jet(pos, yaw, half, count, range, life, size, color) {
    for (let i = 0; i < count && this.embers.length < config.vfx.maxEmbers; i++) {
      const a = yaw + (Math.random() * 2 - 1) * half;
      const speed = (range / life) * (0.6 + Math.random() * 0.7);
      const vel = new THREE.Vector3(Math.sin(a) * speed, 0.4 + Math.random() * 1.2, Math.cos(a) * speed);
      this.embers.push({ pos: pos.clone(), vel, age: 0, life: life * (0.7 + Math.random() * 0.5), size: size * (0.7 + Math.random() * 0.6), color, gravity: -0.3 });
    }
  }

  /**
   * 煙火：一團往四面八方炸開的彩色火花（慢慢往下掉）＋中心閃光
   * @param {THREE.Vector3} pos
   * @param {string} color
   */
  firework(pos, color) {
    const f = config.quests.royal.fireworks;
    this.burst('fireworkFlash', pos);
    for (let i = 0; i < f.sparks && this.embers.length < config.vfx.maxEmbers; i++) {
      // 球面上平均分布的方向
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const speed = f.speed * (0.75 + Math.random() * 0.35);
      const vel = new THREE.Vector3(r * Math.cos(a) * speed, u * speed, r * Math.sin(a) * speed);
      this.embers.push({ pos: pos.clone(), vel, age: 0, life: f.life * (0.7 + Math.random() * 0.5), size: f.size * (0.7 + Math.random() * 0.6), color, gravity: 0.6 });
    }
  }

  /** 一顆往上飄的小光點（樣式 config.vfx[kind]），例如持續回血時身邊冒出的綠光 */
  mote(pos, kind) {
    const s = config.vfx[kind];
    const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * s.spread, Math.random() * s.spread, (Math.random() - 0.5) * s.spread));
    this._ember(p, s.speed, s.life, s.size, s.color, false, s.gravity);
  }

  _ember(pos, speed, life, size, color, burst = false, gravity = 1) {
    if (this.embers.length > config.vfx.maxEmbers) return;
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * (burst ? 0.9 : 0.4) + (burst ? 0.1 : 0.2), Math.random() - 0.5)
      .normalize()
      .multiplyScalar(speed * (0.4 + Math.random() * 0.8));
    this.embers.push({ pos: pos.clone(), vel: v, age: 0, life: life * (0.6 + Math.random() * 0.6), size, color, gravity });
  }

  // ---------- 更新與繪製 ----------

  update(dt) {
    this._dt = dt;
    this.time += dt;
    // 拖尾：去掉太舊的點；沒有人更新、而且點都消失了就刪掉
    for (const [key, t] of this.trails) {
      const life = config.vfx[t.style].life;
      while (t.points.length && this.time - t.points[0].t > life) t.points.shift();
      if (!t.touched && t.points.length === 0) this.trails.delete(key);
      t.touched = false;
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      if (b.age >= b.life) this.bursts.splice(i, 1);
    }
    for (let i = this.fans.length - 1; i >= 0; i--) {
      this.fans[i].age += dt;
      if (this.fans[i].age >= this.fans[i].life) this.fans.splice(i, 1);
    }
    const g = config.vfx.emberGravity;
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.age += dt;
      if (e.age >= e.life) {
        this.embers.splice(i, 1);
        continue;
      }
      e.vel.y -= g * e.gravity * dt; // gravity < 0：往上飄
      e.vel.multiplyScalar(1 - 1.5 * dt);
      e.pos.addScaledVector(e.vel, dt);
    }
    this._build();
    this.glows.length = 0;
  }

  _build() {
    let v = 0;
    const P = this.positions;
    const C = this.colors;
    const push = (x, y, z, c) => {
      if (v >= MAX_VERTS) return;
      P[v * 3] = x;
      P[v * 3 + 1] = y;
      P[v * 3 + 2] = z;
      C[v * 3] = c.r;
      C[v * 3 + 1] = c.g;
      C[v * 3 + 2] = c.b;
      v++;
    };
    this.camera.matrixWorld.extractBasis(_right, _up, _fwd);
    const cam = this.camera.position;

    // 圓形漸層（三角扇）：中心 color、邊緣黑（加法混色下等於透明）
    const disc = (pos, r, color, segs = 10, edge = BLACK) => {
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        push(pos.x, pos.y, pos.z, color);
        push(
          pos.x + (_right.x * Math.cos(a0) + _up.x * Math.sin(a0)) * r,
          pos.y + (_right.y * Math.cos(a0) + _up.y * Math.sin(a0)) * r,
          pos.z + (_right.z * Math.cos(a0) + _up.z * Math.sin(a0)) * r,
          edge,
        );
        push(
          pos.x + (_right.x * Math.cos(a1) + _up.x * Math.sin(a1)) * r,
          pos.y + (_right.y * Math.cos(a1) + _up.y * Math.sin(a1)) * r,
          pos.z + (_right.z * Math.cos(a1) + _up.z * Math.sin(a1)) * r,
          edge,
        );
      }
    };
    // 面向鏡頭的圓環（衝擊波）
    const ring = (pos, r, width, color, segs = 32) => {
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        // 平放在地上的環比較像衝擊波：用水平面（x、z）
        const p = (a, rr) => [pos.x + Math.cos(a) * rr, pos.y, pos.z + Math.sin(a) * rr];
        const o0 = p(a0, r);
        const o1 = p(a1, r);
        const i0 = p(a0, r - width);
        const i1 = p(a1, r - width);
        push(...i0, BLACK);
        push(...o0, color);
        push(...o1, color);
        push(...i0, BLACK);
        push(...o1, color);
        push(...i1, BLACK);
      }
    };

    // 面向鏡頭的直線光帶（治療光束、光柱）：中線是 color（b 端是 colorB），兩側邊緣漸層成黑（＝透明），看起來是柔和的光
    const strip = (a, b, width, color, colorB = color) => {
      _d.subVectors(b, a);
      _toCam.copy(cam).sub(a);
      _side.crossVectors(_d, _toCam).normalize().multiplyScalar(width / 2);
      for (const sgn of [-1, 1]) {
        const sx = _side.x * sgn;
        const sy = _side.y * sgn;
        const sz = _side.z * sgn;
        push(a.x, a.y, a.z, color);
        push(b.x, b.y, b.z, colorB);
        push(a.x + sx, a.y + sy, a.z + sz, BLACK);
        push(a.x + sx, a.y + sy, a.z + sz, BLACK);
        push(b.x, b.y, b.z, colorB);
        push(b.x + sx, b.y + sy, b.z + sz, BLACK);
      }
    };

    // 拖尾
    for (const t of this.trails.values()) {
      const s = config.vfx[t.style];
      const pts = t.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const ka = 1 - (this.time - a.t) / s.life; // 越新越接近 1
        const kb = 1 - (this.time - b.t) / s.life;
        if (kb <= 0) continue;
        _d.subVectors(b.p, a.p);
        _toCam.copy(cam).sub(a.p);
        _side.crossVectors(_d, _toCam).normalize();
        const wa = (s.width / 2) * Math.max(ka, 0);
        const wb = (s.width / 2) * kb;
        const ca = _c.set(s.color).lerp(_c2.set(s.endColor ?? s.color), 1 - Math.max(ka, 0)).multiplyScalar(Math.max(ka, 0) * s.intensity).clone();
        const cb = _c.set(s.color).lerp(_c2.set(s.endColor ?? s.color), 1 - kb).multiplyScalar(kb * s.intensity).clone();
        push(a.p.x - _side.x * wa, a.p.y - _side.y * wa, a.p.z - _side.z * wa, ca);
        push(b.p.x - _side.x * wb, b.p.y - _side.y * wb, b.p.z - _side.z * wb, cb);
        push(a.p.x + _side.x * wa, a.p.y + _side.y * wa, a.p.z + _side.z * wa, ca);
        push(a.p.x + _side.x * wa, a.p.y + _side.y * wa, a.p.z + _side.z * wa, ca);
        push(b.p.x - _side.x * wb, b.p.y - _side.y * wb, b.p.z - _side.z * wb, cb);
        push(b.p.x + _side.x * wb, b.p.y + _side.y * wb, b.p.z + _side.z * wb, cb);
      }
    }
    // 光暈
    for (const g of this.glows) disc(g.pos, g.size, _c.set(g.color).multiplyScalar(g.intensity).clone(), 12);
    // 爆發
    for (const b of this.bursts) {
      const s = config.vfx[b.kind];
      const t = b.age / b.life;
      const k = 1 - t;
      if (s.flashSize) disc(b.pos, s.flashSize * b.scale * (0.6 + t * 0.6), _c.set(s.flashColor).multiplyScalar(k * k * s.intensity).clone(), 14);
      // 治療光束：柔和、微微波動的光帶（外層寬而淡、內層細而亮）
      if (s.beamWidth && b.to) {
        const wob = 1 + Math.sin(b.age * 30) * 0.15;
        strip(b.pos, b.to, s.beamWidth * wob * k, _c.set(s.beamColor).multiplyScalar(k * s.intensity * 0.6).clone());
        strip(b.pos, b.to, s.beamWidth * 0.3 * k, _c.set(s.beamCoreColor ?? s.beamColor).multiplyScalar(k * s.intensity).clone());
      }
      // 光柱：從腳下往上（先長高再淡出）
      if (s.pillar) {
        const top = b.pos.clone().setY(b.pos.y + s.pillar * Math.min(1, t * 4));
        // 下面亮、往上漸漸淡掉
        strip(b.pos, top, s.pillarWidth * (0.6 + 0.4 * k), _c.set(s.pillarColor).multiplyScalar(k * s.intensity * 0.8).clone(), BLACK);
        strip(b.pos, top, s.pillarWidth * 0.3, _c.set(s.pillarColor).multiplyScalar(k * s.intensity).clone(), BLACK);
      }
      if (s.ringSize) ring(b.pos.clone().setY(b.pos.y - 0.3), s.ringSize * b.scale * (0.2 + t), 0.5 * b.scale, _c.set(s.ringColor).multiplyScalar(k).clone());
      if (s.sparks) {
        // 放射狀的火花（面向鏡頭的細三角形）
        const r = s.sparkSize * b.scale * (0.5 + t);
        const col = _c.set(s.sparkColor).multiplyScalar(k * s.intensity).clone();
        for (let i = 0; i < s.sparks; i++) {
          const ang = (i / s.sparks) * Math.PI * 2 + b.pos.x * 7;
          const dx = _right.clone().multiplyScalar(Math.cos(ang)).addScaledVector(_up, Math.sin(ang));
          const px = _right.clone().multiplyScalar(-Math.sin(ang)).addScaledVector(_up, Math.cos(ang)).multiplyScalar(r * 0.08);
          const tip = b.pos.clone().addScaledVector(dx, r);
          const base = b.pos.clone().addScaledVector(dx, r * 0.3 * t);
          push(base.x + px.x, base.y + px.y, base.z + px.z, col);
          push(base.x - px.x, base.y - px.y, base.z - px.z, col);
          push(tip.x, tip.y, tip.z, BLACK);
        }
      }
    }
    // 扇形火光：貼在地上（每個頂點取地形高度），從中心往外擴張；前緣最亮、外側漸層成黑
    if (this.fans.length) {
      const f = config.fire;
      const segs = 16;
      const front = 1.2; // 前緣光帶寬度（公尺）
      for (const fn of this.fans) {
        const t = fn.age / fn.life;
        const k = (1 - t) * (1 - t) * f.fanIntensity;
        const r = fn.radius * (0.25 + 0.75 * Math.min(1, t * 2.2));
        const core = _c.set(f.fanCoreColor).multiplyScalar(k * 0.55).clone();
        const edge = _c2.set(f.fanColor).multiplyScalar(k).clone();
        const pt = (a, rr) => {
          const x = fn.x + Math.sin(a) * rr;
          const z = fn.z + Math.cos(a) * rr;
          return [x, heightAt(x, z) + 0.15, z];
        };
        const c0 = pt(0, 0);
        for (let i = 0; i < segs; i++) {
          const a0 = fn.yaw - fn.half + (i / segs) * fn.half * 2;
          const a1 = fn.yaw - fn.half + ((i + 1) / segs) * fn.half * 2;
          const p0 = pt(a0, r);
          const p1 = pt(a1, r);
          const q0 = pt(a0, r + front);
          const q1 = pt(a1, r + front);
          push(...c0, core);
          push(...p0, edge);
          push(...p1, edge);
          push(...p0, edge);
          push(...q0, BLACK);
          push(...p1, edge);
          push(...p1, edge);
          push(...q0, BLACK);
          push(...q1, BLACK);
        }
      }
    }
    // 火星
    for (const e of this.embers) {
      const k = 1 - e.age / e.life;
      disc(e.pos, e.size * (0.5 + k * 0.5), _c.set(e.color).multiplyScalar(k).clone(), 5);
    }

    const geo = this.mesh.geometry;
    geo.setDrawRange(0, v);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    this.mesh.visible = v > 0;
  }
}
