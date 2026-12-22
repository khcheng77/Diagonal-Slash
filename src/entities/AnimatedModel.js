import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { config } from '../config.js';

/**
 * 一個動畫模型實例（怪物、主角、同伴共用）：複製共用模型（含骨架）、自己的材質（色調、受擊閃光、蓄力紅光）
 * 與動作混合器。root 是放進場景（或角色物件底下）的物件；模型本身的縮放在 root 底下。
 *
 * entry 來自 monsterAssets／characterAssets：
 * - entry.material 有值：整個模型換成這個材質（怪物：共用 Atlas 貼圖）
 * - 沒有：保留每個 mesh 自己的材質（角色：身體與武器貼圖不同），各自複製一份
 */
const EQUIP_SLOT_PARENTS = new Set(['handslotl', 'handslotr', 'handslot.l', 'handslot.r', 'head', 'chest']);

export class AnimatedModel {
  /**
   * @param {{type:string, scene:THREE.Object3D, clips:Map, scale?:number, material?:THREE.Material}} entry
   * @param {object} [opts]
   * @param {number} [opts.scale] 覆寫縮放（依角色身高）
   * @param {string[]} [opts.equip] 顯示的裝備節點名稱（handslot / head / chest 底下的剛體配件，未列出的隱藏）
   * @param {string} [opts.weapon] 要放大的武器 mesh 名稱
   * @param {number} [opts.weaponScale]
   */
  constructor(entry, opts = {}) {
    this.type = entry.type;
    this.entry = entry;
    this.root = new THREE.Group();
    this.root.name = `anim-${entry.type}`;
    this.model = cloneSkinned(entry.scene);
    this.model.scale.setScalar(opts.scale ?? entry.scale);
    this.root.add(this.model);

    this.materials = [];
    const shared = entry.material ? entry.material.clone() : null;
    if (shared) this.materials.push(shared);
    const cloned = new Map();
    const equipSet = opts.equip ? new Set(opts.equip) : null;
    this.model.traverse((o) => {
      if (equipSet && !o.isSkinnedMesh && !o.isBone && EQUIP_SLOT_PARENTS.has(o.parent?.name)) {
        o.visible = equipSet.has(o.name);
      }
      if (!o.isMesh) return;
      o.frustumCulled = false; // 骨架動畫會讓頂點超出綁定姿勢的包圍球
      if (shared) {
        o.material = shared;
        return;
      }
      if (!cloned.has(o.material)) {
        const m = o.material.clone();
        cloned.set(o.material, m);
        this.materials.push(m);
      }
      o.material = cloned.get(o.material);
      if (opts.weapon && o.name === opts.weapon) o.scale.multiplyScalar(opts.weaponScale ?? 1);
    });
    /** 相容舊程式：第一個材質 */
    this.material = this.materials[0];

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    for (const [name, clip] of entry.clips) this.actions.set(name, this.mixer.clipAction(clip));
    this.current = null;
    this.play(config.monsterModels.clips.idle);
  }

  /**
   * 切換到某個動作（已在播放就只調整速度）
   * @param {boolean} [once] 只播一次並停在最後一格（倒下）
   */
  play(name, timeScale = 1, once = false) {
    const action = this.actions.get(name);
    if (!action) return;
    action.timeScale = timeScale;
    if (this.current === action) return;
    const fade = config.monsterModels.fadeTime;
    action.reset().setEffectiveWeight(1);
    if (once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    action.fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = action;
  }

  has(name) {
    return this.actions.has(name);
  }

  update(dt) {
    this.mixer.update(dt);
  }

  /** 色調（精英、職業配色）與發光（受擊、蓄力） */
  setLook(tint, emissive, intensity) {
    for (const m of this.materials) {
      m.color.copy(tint);
      m.emissive.copy(emissive);
      m.emissiveIntensity = intensity;
    }
  }

  /** 角色淡出（同伴倒下後） */
  setOpacity(alpha) {
    for (const m of this.materials) {
      m.transparent = alpha < 1;
      m.opacity = alpha;
    }
  }
}
