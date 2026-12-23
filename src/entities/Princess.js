import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { AnimatedModel } from './AnimatedModel.js';
import { characterModelOptions } from '../game/characterAssets.js';
import { VehicleParts } from '../game/wagonAsset.js';

const _p = new THREE.Vector3();
const BLACK = new THREE.Color(0, 0, 0);

/**
 * 「王國之心」任務護送的公主：使用者以 Prisma Render 製作的 Q 版公主（自帶王冠；手腳由 VehicleParts 在頂點 shader 擺動，
 * 1 個 draw call，受擊閃紅用 emissive）＋腳下的粉紅光圈。模型載入失敗時用 KayKit Adventurers 的模型（粉紅色調）＋金色王冠。
 * 介面與商隊（Caravan）相同：位置由 QuestSystem 沿路線推進，這裡只負責外觀與插值；
 * 對怪物來說是攻擊目標（isCaravan＝會轉給 quests.hurtCaravan，bodyRadius 小）。玩家與同伴的攻擊打不到她。
 */
export class Princess {
  /**
   * @param {object|null} model KayKit 模型（備用）
   * @param {THREE.BufferGeometry|null} geometry loadVehicleAsset(config.quests.royal.princessModel)
   */
  constructor(scene, model, geometry = null) {
    const c = config.quests.royal.princess;
    this.isCaravan = true;
    this.isPrincess = true;
    this.alive = false;
    this.bodyRadius = c.bodyRadius;
    this.position = new THREE.Vector3();
    this.prevPosition = new THREE.Vector3();
    this.yaw = 0;
    this.prevYaw = 0;
    this.pitch = 0;
    this.moving = false;
    this.hp = 1;
    this.maxHp = 1;
    this.flashTimer = 0;
    this.tint = new THREE.Color(c.tint);
    this.flashColor = new THREE.Color(config.quests.escort.flashColor);

    this.object = new THREE.Group();
    this.object.name = 'princess';
    this.anim = null;
    this.parts = null;
    this.crown = null;
    if (geometry) {
      this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: this.flashColor, emissiveIntensity: 0 });
      this.body = new THREE.Mesh(geometry, this.mat);
      this.body.castShadow = true;
      this.object.add(this.body);
      this.parts = new VehicleParts(this.body, this.mat, config.quests.royal.princessModel.animation);
      this._lastPos = new THREE.Vector3();
      this._bob = 0;
    } else if (model) {
      this.anim = new AnimatedModel(model, characterModelOptions(model, c));
      this.anim.setLook(this.tint, BLACK, 0);
      this.anim.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      this.object.add(this.anim.root);
      this.anim.play('Idle');
    } else {
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.5, 8), new THREE.MeshLambertMaterial({ color: c.tint }));
      body.position.y = 0.75;
      this.object.add(body);
    }
    // 王冠（備用模型才需要；Q 版公主自帶王冠）：金色的環＋五個尖角
    if (!geometry) this._addCrown(c);
    // 腳下的光圈（遠遠也看得出公主在哪）
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.8, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: c.ringColor, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.position.y = 0.06;
    this.ring = ring;
    this.object.add(ring);
    this.object.visible = false;
    this._time = 0;
    scene.add(this.object);
  }

  _addCrown(c) {
    const gold = new THREE.MeshLambertMaterial({ color: c.crownColor, emissive: c.crownColor, emissiveIntensity: 0.35 });
    const crown = new THREE.Group();
    crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.1, 10, 1, true), gold));
    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.13, 4), gold);
      const a = (i / 5) * Math.PI * 2;
      spike.position.set(Math.sin(a) * 0.16, 0.1, Math.cos(a) * 0.16);
      crown.add(spike);
    }
    crown.position.y = c.height + 0.05;
    this.crown = crown;
    this.object.add(crown);
  }

  start(x, z, yaw, hp) {
    this.position.set(x, heightAt(x, z), z);
    this.prevPosition.copy(this.position);
    this.yaw = this.prevYaw = yaw;
    this.hp = this.maxHp = hp;
    this.alive = true;
    this.boarded = false; // 搭上飛天船（QuestSystem 依船的座位擺放；地面的怪物打不到）
    this.flashTimer = 0;
    this.object.visible = true;
    this._lastPos?.copy(this.position);
    this.parts?.reset();
  }

  hide() {
    this.alive = false;
    this.object.visible = false;
  }

  flash() {
    this.flashTimer = 0.18;
  }

  render(alpha, frameDt) {
    if (!this.object.visible) return;
    this._time += frameDt;
    _p.lerpVectors(this.prevPosition, this.position, alpha);
    this.object.position.copy(_p);
    const dy = this.yaw - this.prevYaw;
    this.object.rotation.y = this.prevYaw + Math.atan2(Math.sin(dy), Math.cos(dy)) * alpha;
    this.flashTimer = Math.max(0, this.flashTimer - frameDt);
    if (this.crown) this.crown.rotation.y += frameDt * 0.8;
    if (this.parts) {
      const step = Math.hypot(_p.x - this._lastPos.x, _p.z - this._lastPos.z);
      this._lastPos.copy(_p);
      this.parts.update(step, this.moving, frameDt);
      // 走路時身體上下起伏（每一步一次）
      const m = config.quests.royal.princessModel;
      this.body.position.y = Math.abs(Math.sin((this.parts.travel / m.animation.stride) * Math.PI * 2)) * m.bob * this.parts.swing;
      this.mat.emissiveIntensity = this.flashTimer > 0 ? 0.6 : 0;
    }
    this.ring.material.opacity = 0.55 + Math.sin(this._time * 4) * 0.2;
    if (this.anim) {
      const want = this.moving ? 'Walk' : 'Idle';
      if (this._clip !== want && this.anim.has(want)) {
        this.anim.play(want);
        this._clip = want;
      }
      this.anim.update(frameDt);
      if (this.flashTimer > 0) this.anim.setLook(this.tint, this.flashColor, 0.5);
      else if (this._flashing) this.anim.setLook(this.tint, BLACK, 0);
      this._flashing = this.flashTimer > 0;
    }
  }
}
