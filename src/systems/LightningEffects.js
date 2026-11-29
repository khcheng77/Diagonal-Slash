import * as THREE from 'three';
import { config } from '../config.js';

const MAX_VERTS = 6144;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _side = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * 閃電特效（魔法）：每道閃電是一條鋸齒折線，加上幾條分岔；命中點有放射狀的電光火花。
 * - 每 flickerInterval 秒重新產生鋸齒形狀（閃爍），亮度隨時間衰減
 * - 畫成面向鏡頭的帶狀三角形：外層較寬的藍色光暈＋內層細的白色核心，加法混色
 * 所有閃電共用一個動態 BufferGeometry（1 個 draw call）。
 */
export class LightningEffects {
  constructor(scene, camera) {
    this.camera = camera;
    this.bolts = [];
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
    this.mesh.name = 'lightning';
    scene.add(this.mesh);
    this.glow = new THREE.Color(config.magic.color);
    this.core = new THREE.Color(config.magic.coreColor);
  }

  /** 新增一道閃電（from → to，世界座標）；strength 0..1 影響粗細 */
  strike(from, to, strength = 1) {
    const bolt = { from: from.clone(), to: to.clone(), age: 0, flicker: 0, strength, points: [], branches: [] };
    this._shape(bolt);
    this.bolts.push(bolt);
  }

  /** 產生鋸齒折線（中點位移法）與分岔 */
  _shape(bolt) {
    const m = config.magic.lightning;
    const len = bolt.from.distanceTo(bolt.to);
    bolt.points = jagged(bolt.from, bolt.to, m.segments, len * m.jitter);
    bolt.branches = [];
    for (let i = 0; i < m.branches; i++) {
      const k = 1 + Math.floor(Math.random() * (bolt.points.length - 2));
      const start = bolt.points[k];
      const dir = _d.subVectors(bolt.to, bolt.from).normalize();
      const end = start
        .clone()
        .addScaledVector(dir, len * (0.15 + Math.random() * 0.2))
        .add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.2) * 1.5, (Math.random() - 0.5) * 2).multiplyScalar(len * 0.18));
      bolt.branches.push(jagged(start, end, 4, len * m.jitter * 0.6));
    }
  }

  update(dt) {
    const m = config.magic.lightning;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      if (b.age >= m.life) {
        this.bolts.splice(i, 1);
        continue;
      }
      b.flicker -= dt;
      if (b.flicker <= 0) {
        b.flicker = m.flickerInterval;
        this._shape(b);
      }
    }
    this._build();
  }

  _build() {
    const m = config.magic.lightning;
    let v = 0;
    const cam = this.camera.position;
    const push = (p, color) => {
      if (v >= MAX_VERTS) return;
      this.positions[v * 3] = p.x;
      this.positions[v * 3 + 1] = p.y;
      this.positions[v * 3 + 2] = p.z;
      this.colors[v * 3] = color.r;
      this.colors[v * 3 + 1] = color.g;
      this.colors[v * 3 + 2] = color.b;
      v++;
    };
    // 面向鏡頭的帶狀線段
    const ribbon = (pts, width, color) => {
      for (let i = 0; i < pts.length - 1; i++) {
        _a.copy(pts[i]);
        _b.copy(pts[i + 1]);
        _d.subVectors(_b, _a);
        _toCam.copy(cam).sub(_a);
        _side.crossVectors(_d, _toCam).normalize().multiplyScalar(width / 2);
        const a0 = _a.clone().sub(_side);
        const a1 = _a.clone().add(_side);
        const b0 = _b.clone().sub(_side);
        const b1 = _b.clone().add(_side);
        push(a0, color);
        push(b0, color);
        push(a1, color);
        push(a1, color);
        push(b0, color);
        push(b1, color);
      }
    };
    this.camera.matrixWorld.extractBasis(_right, _up, _d);
    for (const b of this.bolts) {
      // 一開始最亮，之後閃爍衰減
      const t = b.age / m.life;
      const flick = 0.65 + Math.random() * 0.35;
      const k = (1 - t) * (1 - t) * flick;
      const glow = _c.copy(this.glow).multiplyScalar(k * 0.9).clone();
      const core = this.core.clone().multiplyScalar(k);
      const w = b.strength;
      ribbon(b.points, m.glowWidth * w, glow);
      ribbon(b.points, m.coreWidth * w, core);
      for (const br of b.branches) {
        ribbon(br, m.glowWidth * 0.55 * w, glow.clone().multiplyScalar(0.7));
        ribbon(br, m.coreWidth * 0.5 * w, core.clone().multiplyScalar(0.8));
      }
      // 命中點：放射狀的電光火花（面向鏡頭）
      const n = m.sparks;
      const r = m.sparkSize * w * (0.8 + Math.random() * 0.5);
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4;
        const len = r * (0.5 + Math.random() * 0.7);
        const dir = _right.clone().multiplyScalar(Math.cos(ang)).addScaledVector(_up, Math.sin(ang));
        const perp = _right.clone().multiplyScalar(-Math.sin(ang)).addScaledVector(_up, Math.cos(ang)).multiplyScalar(len * 0.12);
        push(b.to.clone().add(perp), core);
        push(b.to.clone().sub(perp), core);
        push(b.to.clone().addScaledVector(dir, len), glow);
      }
    }
    const geo = this.mesh.geometry;
    geo.setDrawRange(0, v);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    this.mesh.visible = v > 0;
  }
}

/** 中點位移法：from → to 的鋸齒折線，2^n 段以內 */
function jagged(from, to, segments, amp) {
  let pts = [from.clone(), to.clone()];
  let a = amp;
  while (pts.length - 1 < segments) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const mid = pts[i].clone().lerp(pts[i + 1], 0.5);
      mid.x += (Math.random() - 0.5) * 2 * a;
      mid.y += (Math.random() - 0.5) * 2 * a;
      mid.z += (Math.random() - 0.5) * 2 * a;
      next.push(mid, pts[i + 1]);
    }
    pts = next;
    a *= 0.55;
  }
  return pts;
}
