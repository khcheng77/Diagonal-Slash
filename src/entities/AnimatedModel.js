import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { config } from '../config.js';

/**
 * 一隻怪物的動畫模型實例：複製共用模型（含骨架）、自己的材質（顯示精英色調、受擊閃白、蓄力紅光）與動作混合器。
 * root 是放進場景、由 Monster 控制位置／朝向／體型的物件；模型本身的縮放在 root 底下。
 */
export class AnimatedModel {
  /** @param {{type:string, scene:THREE.Object3D, clips:Map, scale:number, material:THREE.Material}} entry */
  constructor(entry) {
    this.type = entry.type;
    this.entry = entry;
    this.root = new THREE.Group();
    this.root.name = `monster-${entry.type}`;
    this.model = cloneSkinned(entry.scene);
    this.model.scale.setScalar(entry.scale);
    this.root.add(this.model);

    this.material = entry.material.clone();
    this.model.traverse((o) => {
      if (o.isMesh) {
        o.material = this.material;
        o.frustumCulled = false; // 骨架動畫會讓頂點超出綁定姿勢的包圍球
      }
    });

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    for (const [name, clip] of entry.clips) this.actions.set(name, this.mixer.clipAction(clip));
    this.current = null;
    this.play(config.monsterModels.clips.idle);
  }

  /** 切換到某個動作（已在播放就只調整速度） */
  play(name, timeScale = 1) {
    const action = this.actions.get(name);
    if (!action) return;
    action.timeScale = timeScale;
    if (this.current === action) return;
    const fade = config.monsterModels.fadeTime;
    action.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = action;
  }

  update(dt) {
    this.mixer.update(dt);
  }

  /** 色調（精英）與發光（受擊、蓄力） */
  setLook(tint, emissive, intensity) {
    this.material.color.copy(tint);
    this.material.emissive.copy(emissive);
    this.material.emissiveIntensity = intensity;
  }
}
