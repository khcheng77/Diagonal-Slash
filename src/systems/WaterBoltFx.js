import * as THREE from 'three';
import { HyperdimensionalSoulFireballVFX } from '../vendor/flameMagicBolt.js';
import { config } from '../config.js';

const _v = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _dir = new THREE.Vector3();

/**
 * 玩家水魔法射出的水球：00GameDevs Flame Magic Bolt（MIT，src/vendor/flameMagicBolt.js，原封不動），
 * 執行時把每個 shader 的輸出顏色依亮度換成水的色階（config.water.bolt.ramp：深藍 → 湛藍 → 青 → 白）。
 * - 物件池 config.water.bolt.poolSize（觸控 poolSizeTouch），每顆約 11～13 個 draw call；池子滿了那顆就用原本的水球外觀
 * - 模組的彈道是直線：每幀把整組平移，讓特效的彈體對到遊戲裡（會追蹤轉彎）的水球位置
 * - 水球消失（命中或時間到）就 triggerImpact 在最後的位置爆開
 */
export class WaterBoltFx {
  constructor(scene) {
    const c = config.water.bolt;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.scene = scene;
    this.slots = [];
    for (let i = 0; i < (touch ? c.poolSizeTouch : c.poolSize); i++) {
      const fx = new HyperdimensionalSoulFireballVFX({ seed: 20261121 + i * 7919, quality: touch ? 'medium' : 'high' });
      fx.group.visible = false;
      fx.group.scale.setScalar(c.scale);
      recolor(fx, c.ramp);
      for (const id of c.hiddenLayers) fx.setLayerVisible(id, false);
      scene.add(fx.group);
      this.slots.push({ fx, shot: null, serial: -1, last: new THREE.Vector3() });
    }
  }

  /** 射出時呼叫：有空的就掛上（回傳 true），沒有就回傳 false（用原本的外觀） */
  attach(shot) {
    const c = config.water.bolt;
    const slot = this.slots.find((s) => !s.shot && (s.fx.state === 'done' || s.fx.state === 'idle'));
    if (!slot) return false;
    const fx = slot.fx;
    fx.group.position.copy(shot.pos);
    fx.group.updateMatrixWorld(true);
    const speed = shot.speed / c.scale; // 特效的區域座標被縮放過
    fx.launch(_v.set(0, 0, 0), _dir.copy(shot.vel).normalize(), {
      flightSpeed: speed,
      maxRange: speed * (shot.lifetime + 1), // 不讓它自己到終點，命中由遊戲決定
      castDuration: c.castDuration,
      impactDuration: c.impactDuration,
    });
    slot.shot = shot;
    slot.serial = shot.serial;
    slot.last.copy(shot.pos);
    shot.fx = true;
    return true;
  }

  /**
   * 每幀：跟著水球走、水球沒了就爆開、推進動畫
   * @param {(shot: object, out: THREE.Vector3) => THREE.Vector3} posOf 水球這一幀的（插值）位置
   */
  render(dt, camera, posOf) {
    const scale = config.water.bolt.scale;
    camera.getWorldPosition(_cam);
    for (const s of this.slots) {
      const fx = s.fx;
      if (s.shot) {
        const alive = s.shot.alive && s.shot.serial === s.serial;
        if (alive) {
          posOf(s.shot, s.last);
          // 整組平移：特效的彈體（區域座標 × 縮放）對到水球
          fx.getProjectilePosition(_v).multiplyScalar(scale);
          fx.group.position.copy(s.last).sub(_v);
        } else {
          // 命中或時間到：在最後的位置爆開
          fx.group.updateMatrixWorld(true);
          fx.triggerImpact(fx.group.worldToLocal(_v.copy(s.last)));
          s.shot = null;
        }
      }
      if (fx.state === 'done' || fx.state === 'idle') continue;
      fx.group.updateMatrixWorld(true);
      if (dt > 0) fx.step(dt, fx.group.worldToLocal(_v.copy(_cam)));
    }
  }

  /** 遊戲重置（倒下醒來等）：全部收起來 */
  clear() {
    for (const s of this.slots) {
      s.fx.cancel();
      s.shot = null;
    }
  }

  /** 預熱 shader：各階段都編譯一次 */
  prewarm(renderer, camera, pos) {
    const fx = this.slots[0].fx;
    fx.group.position.copy(pos);
    fx.group.visible = true;
    fx.group.updateMatrixWorld(true);
    for (const t of [0.08, 0.36, 0.55, 0.67]) {
      fx.setProgress(t, fx.group.worldToLocal(camera.getWorldPosition(_v)));
      renderer.compile(this.scene, camera);
    }
    fx.cancel();
  }
}

/** 把模組每個 shader 的最終顏色依亮度換成水的色階（保留亮度與透明度） */
function recolor(fx, ramp) {
  const [deep, mid, bright, white] = ramp;
  const v = (c) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;
  const patch = `
  {
    vec3 srcCol = gl_FragColor.rgb;
    float lum = dot(srcCol, vec3(0.30, 0.55, 0.15));
    vec3 water = mix(${v(deep)}, ${v(mid)}, smoothstep(0.0, 0.35, lum));
    water = mix(water, ${v(bright)}, smoothstep(0.35, 0.80, lum));
    water = mix(water, ${v(white)}, smoothstep(0.80, 1.30, lum));
    gl_FragColor.rgb = water * max(lum, 0.0) / max(dot(water, vec3(0.30, 0.55, 0.15)), 1e-3);
  }
}`;
  const seen = new Set();
  fx.group.traverse((o) => {
    const m = o.material;
    if (!m || seen.has(m) || !m.isShaderMaterial) return;
    seen.add(m);
    const i = m.fragmentShader.lastIndexOf('}');
    m.fragmentShader = m.fragmentShader.slice(0, i) + patch + m.fragmentShader.slice(i + 1);
    m.needsUpdate = true;
  });
}
