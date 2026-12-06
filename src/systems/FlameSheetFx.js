import * as THREE from 'three';
import { config } from '../config.js';

/**
 * 玩家火魔法的火焰：一整片扇形火海（自製 shader，每次施放 1 個 draw call）。
 * - 幾何：地面扇形（燒紅的地面＋往外推進的火線）＋沿扇形的幾道同心弧形火幕（垂直帶子），
 *   頂點每次施放依射程、扇形角度、地形高度重新擺放，形狀就是攻擊範圍
 * - shader：雜訊往上捲動畫出火舌；火線以 flameSpeed 從玩家往外推進（與傷害同步），
 *   燒到的地方火焰在 riseTime 內竄起；施放後 life 秒全部收掉（最後 fadeTime 秒火舌往下縮）
 * - 加法混色、不寫深度；物件池 poolSize（沒空位時搶最舊的）。數值在 config.fire.sheet。
 */
const VERT = /* glsl */ `
attribute vec4 aFlame; // x: 角度比例 -1..1, y: 半徑比例 0..1, z: 高度比例 0..1, w: 種類（0 地面、1 火幕）
uniform float uRange, uHalf;
varying vec4 vFlame;
varying vec2 vS;
void main() {
  vFlame = aFlame;
  // 雜訊座標（公尺）：沿弧長、沿半徑
  vS = vec2(aFlame.x * uHalf * aFlame.y * uRange, aFlame.y * uRange);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime, uRange, uSpeed, uLife, uFade, uRise, uSeed, uFrontWidth, uInner;
uniform float uFloorI, uFlameI, uScroll;
uniform vec2 uNoise;
uniform vec3 uDeep, uMid, uHot, uCore;
varying vec4 vFlame;
varying vec2 vS;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
vec3 ramp(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c = mix(uDeep, uMid, smoothstep(0.0, 0.4, t));
  c = mix(c, uHot, smoothstep(0.35, 0.75, t));
  return mix(c, uCore, smoothstep(0.75, 1.0, t));
}
void main() {
  float r = vFlame.y;
  float dist = r * uRange;
  float burn = uTime - dist / uSpeed;              // 這裡被火線燒到之後過了幾秒
  if (burn < -0.05) discard;
  float rise = smoothstep(0.0, uRise, burn);
  float fade = smoothstep(0.0, uFade, uLife - uTime); // 最後 fadeTime 秒往下縮
  float edge = smoothstep(1.0, 0.86, abs(vFlame.x)) * smoothstep(uInner, uInner + 0.08, r);
  float front = uFrontWidth > 0.0 ? exp(-pow((dist - uTime * uSpeed) / uFrontWidth, 2.0)) : 0.0;
  float k;
  if (vFlame.w < 0.5) {
    // 地面：燒紅的斑駁地面＋推進中的火線
    float n = fbm(vS * uNoise.x * 0.6 + vec2(uSeed, -uTime * uScroll * 0.4));
    k = (0.35 + 0.65 * n) * rise * fade * uFloorI + front * 0.9 * step(uTime * uSpeed, uRange);
    k *= edge;
  } else {
    // 火幕：雜訊往上捲動成火舌，頂端隨時間竄起／縮下
    float h = vFlame.z;
    float top = max(rise * fade, 1e-3);
    vec2 p = vec2(vS.x * uNoise.x + uSeed + r * 7.0, h * uNoise.y - uTime * uScroll);
    float n = fbm(p);
    float tongue = n * 1.6 - 0.05 - h / top;     // 越高越難成為火焰
    k = smoothstep(0.0, 0.3, tongue) * smoothstep(0.0, 0.18, h) * (1.0 - 0.5 * h) * uFlameI * edge * min(rise, fade) * (0.55 + 0.45 * n);
    k += front * 0.3 * (1.0 - h) * edge;
  }
  if (k <= 0.002) discard;
  vec3 col = ramp(k * 1.4);
  gl_FragColor = vec4(col * min(k, 1.0), 1.0);
}`;

export class FlameSheetFx {
  constructor(scene) {
    const c = config.fire.sheet;
    this.slots = [];
    for (let i = 0; i < c.poolSize; i++) {
      const geometry = this._buildGeometry();
      const material = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uTime: { value: 0 },
          uRange: { value: 1 },
          uHalf: { value: 1 },
          uSpeed: { value: config.fire.flameSpeed },
          uLife: { value: c.life },
          uFade: { value: c.fadeTime },
          uRise: { value: c.riseTime },
          uSeed: { value: 0 },
          uFrontWidth: { value: c.frontWidth },
          uInner: { value: c.innerRadius },
          uFloorI: { value: c.floorIntensity },
          uFlameI: { value: c.flameIntensity },
          uScroll: { value: c.scrollSpeed },
          uNoise: { value: new THREE.Vector2(...c.noiseScale) },
          uDeep: { value: new THREE.Color(c.colors.deep) },
          uMid: { value: new THREE.Color(c.colors.mid) },
          uHot: { value: new THREE.Color(c.colors.hot) },
          uCore: { value: new THREE.Color(c.colors.core) },
        },
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.slots.push({ mesh, busy: false, age: 0 });
    }
  }

  /** 地面扇形＋同心弧形火幕，全部在一個幾何體（位置每次施放重新擺） */
  _buildGeometry() {
    const c = config.fire.sheet;
    const A = c.angularSegments;
    const flame = [];
    const index = [];
    const grid = (rows, cols, at) => {
      const base = flame.length / 4;
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) flame.push(...at(i / cols, j / rows));
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const a = base + j * (cols + 1) + i;
          const b = a + cols + 1;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
    };
    // 地面：角度 × 半徑
    grid(c.radialSegments, A, (u, v) => [u * 2 - 1, c.innerRadius + (1 - c.innerRadius) * v, 0, 0]);
    // 火幕：每一道是固定半徑的弧形帶子（角度 × 高度）
    for (const r of c.curtains) grid(c.heightRows, A, (u, v) => [u * 2 - 1, r, v, 1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('aFlame', new THREE.Float32BufferAttribute(flame, 4));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((flame.length / 4) * 3), 3));
    g.setIndex(index);
    return g;
  }

  /**
   * 施放：整片火海擺在攻擊扇形上
   * @param {THREE.Vector3} origin 玩家位置（腳下）
   * @param {number} yaw 施放方向（0 = +z）
   * @param {number} range 射程（公尺）
   * @param {number} arcRad 扇形角度（弧度）
   * @param {(x: number, z: number) => number} groundAt 地面高度
   */
  cast(origin, yaw, range, arcRad, groundAt) {
    const c = config.fire.sheet;
    const slot = this.slots.find((s) => !s.busy) ?? this.slots.reduce((a, b) => (b.age > a.age ? b : a));
    const half = Math.min(arcRad, Math.PI * 2) / 2;
    const geo = slot.mesh.geometry;
    const flame = geo.attributes.aFlame.array;
    const pos = geo.attributes.position;
    const seed = Math.random() * 100;
    for (let i = 0; i < pos.count; i++) {
      const a = yaw + flame[i * 4] * half;
      const curtain = flame[i * 4 + 3] > 0.5;
      // 火幕沿弧線前後彎曲（不要看起來像一圈圈整齊的條紋）
      const wob = curtain ? c.wobble * Math.sin(flame[i * 4] * c.wobbleFreq + flame[i * 4 + 1] * 37 + seed) : 0;
      const rr = (flame[i * 4 + 1] + wob) * range;
      const x = origin.x + Math.sin(a) * rr;
      const z = origin.z + Math.cos(a) * rr;
      // 火幕越外圈越矮一點（遠處不擋住敵人）
      const h = curtain ? flame[i * 4 + 2] * c.height * (1 - c.heightTaper * flame[i * 4 + 1]) : 0;
      pos.setXYZ(i, x, groundAt(x, z) + (curtain ? c.lift : c.floorLift) + h, z);
    }
    pos.needsUpdate = true;
    const u = slot.mesh.material.uniforms;
    u.uRange.value = range;
    u.uHalf.value = half;
    u.uSpeed.value = config.fire.flameSpeed;
    u.uSeed.value = seed;
    u.uTime.value = 0;
    slot.busy = true;
    slot.age = 0;
    slot.mesh.visible = true;
  }

  /** 每幀推進；命中停頓時 dt = 0 */
  update(dt) {
    const life = config.fire.sheet.life;
    for (const s of this.slots) {
      if (!s.busy) continue;
      s.age += dt;
      if (s.age >= life) {
        s.busy = false;
        s.mesh.visible = false;
        continue;
      }
      s.mesh.material.uniforms.uTime.value = s.age;
    }
  }

  /** 遊戲重置：全部收起來 */
  clear() {
    for (const s of this.slots) {
      s.busy = false;
      s.mesh.visible = false;
    }
  }

  /** 預熱 shader：第一個暫時顯示在 pos，renderer.compile 之後呼叫 endWarmup() */
  beginWarmup(pos) {
    this.cast(pos, 0, 4, Math.PI / 2, () => pos.y);
    this.slots.find((s) => s.busy).mesh.material.uniforms.uTime.value = 0.2;
  }

  endWarmup() {
    this.clear();
  }
}
