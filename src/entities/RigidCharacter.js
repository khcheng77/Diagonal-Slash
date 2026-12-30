import * as THREE from 'three';
import { config } from '../config.js';
import { patchWagonMaterial } from '../game/wagonAsset.js';
import { AnimatedModel } from './AnimatedModel.js';

/**
 * 沒有骨架的 Q 版角色（使用者以 Prisma Render 製作）：介面和 AnimatedModel 一樣（play／has／update／setLook／setOpacity／root／model），
 * 主角與同伴不用改呼叫方式。動作是程式算的：
 * - 手腳（aPart 2～5：右腿、左腿、右手、左手）在頂點 shader 繞髖部／肩膀的 x 軸轉（patchWagonMaterial，仍是 1 個 draw call）
 * - 走／跑：手腳交替擺動、身體上下起伏（跑步時往前傾）；待機：輕微呼吸
 * - 攻擊：右手（拿武器的手）往上舉再往前劈；受擊：往後仰；倒下：往後倒（只播一次）
 * 角色本身的配色已經畫在模型上，所以 setLook 的色調不用（同伴的 tint 是給 KayKit 模型的）。
 */
const STATE = { idle: 0, walk: 1, run: 2, attack: 3, hit: 4, death: 5 };

export class RigidCharacter {
  /** @param {THREE.BufferGeometry} geometry loadChibiAssets() 的幾何體 */
  constructor(geometry) {
    this.root = new THREE.Group();
    this.root.name = 'rigid-character';
    this.model = new THREE.Group(); // 身體傾斜（受擊、倒下、跑步前傾）轉這一層，支點在腳底
    this.root.add(this.model);
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 });
    this.materials = [this.material];
    this.uniforms = { uWheel: { value: 0 }, uLegs: { value: new THREE.Vector4() } };
    patchWagonMaterial(this.material, this.uniforms);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.customDepthMaterial = patchWagonMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), this.uniforms);
    this.model.add(this.mesh);
    this.state = STATE.idle;
    this.timeScale = 1;
    this.stateTime = 0;
    this.phase = 0; // 步伐相位（圈數）
    this.lean = 0;
  }

  /** 動作名稱對應到程式動作：idle／walk／run／hit／death 用 characterModels.clips，其他都當攻擊 */
  play(name, timeScale = 1) {
    const clips = config.characterModels.clips;
    const s =
      name === clips.idle ? STATE.idle
      : name === clips.walk ? STATE.walk
      : name === clips.run ? STATE.run
      : name === clips.hit ? STATE.hit
      : name === clips.death ? STATE.death
      : STATE.attack;
    this.timeScale = timeScale;
    if (s === this.state) return;
    this.state = s;
    this.stateTime = 0;
  }

  has() {
    return true;
  }

  update(dt) {
    const a = config.characterModels.chibi.anim;
    this.stateTime += dt;
    const t = this.stateTime;
    let legR = 0;
    let armR = 0;
    let armL = 0;
    let bob = 0;
    let lean = 0;
    let swing = 0;
    if (this.state === STATE.walk || this.state === STATE.run) {
      const run = this.state === STATE.run;
      this.phase += dt * (run ? a.runCycle : a.walkCycle) * this.timeScale;
      const s = Math.sin(this.phase * Math.PI * 2);
      swing = s * (run ? a.runSwing : a.walkSwing);
      legR = swing;
      armR = -swing * a.armRatio;
      armL = swing * a.armRatio;
      bob = Math.abs(Math.cos(this.phase * Math.PI * 2)) * (run ? a.runBob : a.walkBob);
      lean = run ? a.runLean : 0;
    } else if (this.state === STATE.idle) {
      const s = Math.sin(t * Math.PI * 2 * a.idleCycle);
      armR = s * a.idleSwing;
      armL = -s * a.idleSwing;
      bob = (s * 0.5 + 0.5) * a.idleBob;
    } else if (this.state === STATE.attack) {
      // 每 attackAnimTime 秒一刀：前 raise 比例舉起（手往前上方），之後往前下方劈，再收回
      const k = (t / config.characterModels.attackAnimTime) % 1;
      armR = k < a.attackRaise ? -a.attackHigh * smooth(k / a.attackRaise) : -a.attackHigh + (a.attackHigh - a.attackLow) * smooth((k - a.attackRaise) / (1 - a.attackRaise));
      armL = a.attackOffhand;
      lean = a.attackLean * Math.sin(k * Math.PI);
    } else if (this.state === STATE.hit) {
      const k = Math.min(1, t / config.characterModels.hitAnimTime);
      lean = -a.hitLean * Math.sin(k * Math.PI);
      armR = armL = -a.hitArms * Math.sin(k * Math.PI);
    } else if (this.state === STATE.death) {
      const k = smooth(Math.min(1, t / a.deathTime));
      lean = -Math.PI / 2 * k;
      armR = armL = -a.deathArms * k;
    }
    // 跑步前傾、受擊後仰等平滑過渡（倒下直接照算）
    this.lean = this.state === STATE.death || this.state === STATE.hit ? lean : this.lean + (lean - this.lean) * Math.min(1, dt * a.leanSharpness);
    this.uniforms.uLegs.value.set(legR, -legR, armR, armL);
    this.model.rotation.x = this.lean;
    this.model.position.y = bob;
  }

  setLook(_tint, emissive, intensity) {
    this.material.emissive.copy(emissive);
    this.material.emissiveIntensity = intensity;
  }

  setOpacity(alpha) {
    const m = this.material;
    if (m.transparent !== alpha < 1) {
      m.transparent = alpha < 1;
      m.needsUpdate = true;
    }
    m.opacity = alpha;
  }
}

/** Q 版角色：有骨架的版本（loadChibiRigs 的 entry）用 AnimatedModel，沒有骨架的（幾何體）用 RigidCharacter */
export function createChibi(asset) {
  return asset.isBufferGeometry ? new RigidCharacter(asset) : new AnimatedModel(asset);
}

function smooth(x) {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}
