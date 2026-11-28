import * as THREE from 'three';
import { config } from '../config.js';

/**
 * 煙塵粒子：固定大小的粒子池，全部用一個 THREE.Points（1 個 draw call）。
 * 每顆有自己的大小與透明度；越老越大、越淡。
 */
export class DustParticles {
  constructor(scene) {
    const n = config.dust.maxParticles;
    this.count = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(Infinity);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    this.baseSize = new Float32Array(n);
    this.next = 0;
    this.active = 0;

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('alpha', this.alphaAttr);
    geo.setAttribute('size', this.sizeAttr);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        color: { value: new THREE.Color(config.dust.color) },
        scale: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float alpha;
        attribute float size;
        uniform float scale;
        varying float vAlpha;
        void main() {
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.2, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(color, a);
          #include <colorspace_fragment>
        }
      `,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
    scene.add(this.points);
  }

  /** 依畫面高度與 FOV 換算點大小，讓 size 的單位是公尺 */
  resize(renderer, camera) {
    const h = renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    this.material.uniforms.scale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }

  /**
   * 在某點噴出一顆
   * @param {number} spread 水平擴散速度倍率
   */
  emit(x, y, z, spread = 1) {
    const d = config.dust;
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    const a = Math.random() * Math.PI * 2;
    const s = d.spread * spread * (0.3 + Math.random() * 0.7);
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = Math.cos(a) * s;
    this.vel[i * 3 + 1] = d.riseSpeed * (0.4 + Math.random() * 0.8);
    this.vel[i * 3 + 2] = Math.sin(a) * s;
    this.age[i] = 0;
    this.baseSize[i] = d.size * (0.6 + Math.random() * 0.8);
  }

  /** 在半徑內隨機噴出 n 顆 */
  burst(x, y, z, radius, n, spread = 1) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      this.emit(x + Math.cos(a) * r, y, z + Math.sin(a) * r, spread);
    }
  }

  update(dt) {
    const d = config.dust;
    const drag = Math.exp(-d.drag * dt);
    let alive = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.age[i] >= d.lifetime) {
        if (this.alpha[i] !== 0) this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.age[i] += dt;
      const t = Math.min(this.age[i] / d.lifetime, 1);
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k] *= drag;
        this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      }
      this.alpha[i] = 0.55 * (1 - t) * Math.min(1, t * 8);
      this.size[i] = this.baseSize[i] * (1 + t * 1.8);
    }
    this.points.visible = alive > 0;
    if (alive > 0 || this.active > 0) {
      this.posAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
    }
    this.active = alive;
  }
}
