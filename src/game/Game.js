import * as THREE from 'three';
import { config } from '../config.js';
import { GameLoop } from './GameLoop.js';
import { World } from './World.js';
import { Player } from '../entities/Player.js';
import { getMonsterGeometry } from '../entities/Monster.js';
import { CameraFollow } from '../systems/CameraFollow.js';
import { MonsterSpawner } from '../systems/MonsterSpawner.js';
import { SliceEffects } from '../systems/SliceEffects.js';
import { CombatSystem } from '../systems/CombatSystem.js';
import { HitStop } from '../systems/HitStop.js';
import { Progression } from '../systems/Progression.js';
import { LevelUpEffect } from '../systems/LevelUpEffect.js';
import { BuildingSystem } from '../systems/BuildingSystem.js';
import { DustParticles } from '../systems/DustParticles.js';
import { createPhysics } from '../systems/Physics.js';
import { ChunkManager } from '../systems/ChunkManager.js';
import { InputManager } from '../input/InputManager.js';
import { SlashInput } from '../input/SlashInput.js';
import { FpsCounter } from '../ui/FpsCounter.js';
import { SlashTrail } from '../ui/SlashTrail.js';
import { Hud } from '../ui/Hud.js';
import { Banner } from '../ui/Banner.js';

/** 遊戲主體：建立渲染器、場景、實體與系統，並串起遊戲迴圈。 */
export class Game {
  constructor(container) {
    const r = config.render;
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({ antialias: r.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, r.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.localClippingEnabled = true; // 切成兩半用
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(r.fov, window.innerWidth / window.innerHeight, r.near, r.far);

    this.world = new World(this.scene);
    this.chunks = new ChunkManager(this.scene);
    this.player = new Player();
    this.scene.add(this.player.object);

    this.cameraFollow = new CameraFollow(this.camera);
    this.hitStop = new HitStop();
    this.progression = new Progression();
    this.levelUpFx = new LevelUpEffect(this.scene);
    this.spawner = new MonsterSpawner(this.scene, this.progression);
    this.dust = new DustParticles(this.scene);
    this.buildings = new BuildingSystem(this.scene, this.dust);
    this.spawner.isBlocked = (x, z) => this.buildings.isBlocked(x, z) || this.chunks.isBlocked(x, z);
    this._tooLowTimer = 0;
    this.slices = new SliceEffects(this.scene);

    const surface = this.renderer.domElement;
    this.input = new InputManager(surface);
    this.slashInput = new SlashInput(surface);

    this.combat = new CombatSystem({
      camera: this.camera,
      slashInput: this.slashInput,
      spawner: this.spawner,
      slices: this.slices,
      player: this.player,
      progression: this.progression,
      buildings: this.buildings,
      onHit: (killed) => this.onSlashHit(killed),
      onKill: (monster) => this.onKill(monster),
      onBuildingCut: () => this.onBuildingCut(),
      onBuildingTooLow: () => this.onBuildingTooLow(),
    });

    this.fps = new FpsCounter();
    this.hud = new Hud();
    this.banner = new Banner();
    this.trail = new SlashTrail(this.slashInput, this.progression);

    this._moveWorld = { x: 0, z: 0 };
    this._focus = new THREE.Vector3();

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha, frameDt) => this.render(alpha, frameDt),
    });

    window.addEventListener('resize', () => this.onResize());
  }

  start() {
    this.chunks.update(this.player.position.x, this.player.position.z, true);
    this.player.render(1);
    this.cameraFollow.snap(this.player.object.position);
    this._warmupShaders();
    this.dust.resize(this.renderer, this.camera);
    this.spawner.spawnInitial(this.player);
    this.loop.start();

    // 物理引擎非同步載入；載入前建築照常顯示與擋路，只是還不能切
    createPhysics()
      .then((physics) => {
        this.physics = physics;
        this.buildings.attachPhysics(physics);
      })
      .catch((err) => console.error('Rapier 載入失敗：', err));
  }

  /** 先編譯之後才會用到的 shader（切片、受擊閃白），避免第一次擊殺時卡頓。 */
  _warmupShaders() {
    const geo = getMonsterGeometry();
    const warm = [
      this.slices.createWarmupMesh(geo),
      new THREE.Mesh(geo, this.spawner.flashMaterial),
      new THREE.Mesh(geo, this.spawner.material),
    ];
    warm.forEach((m) => this.scene.add(m));
    this.renderer.compile(this.scene, this.camera);
    warm.forEach((m) => this.scene.remove(m));
    warm[0].material.dispose();
  }

  /** 固定步長邏輯更新。 */
  update(dt) {
    if (this.hitStop.consume(dt)) return;

    this._tooLowTimer = Math.max(0, this._tooLowTimer - dt);
    const move = this.cameraFollow.screenToWorldDir(this.input.getMove(), this._moveWorld);
    this.player.fixedUpdate(dt, move);
    this.buildings.resolveCircle(this.player.position, config.village.collisionRadius);
    this.chunks.resolveCircle(this.player.position, config.village.collisionRadius);

    const attackers = this.spawner.fixedUpdate(dt, this.player);
    for (const m of this.spawner.monsters) {
      this.buildings.resolveCircle(m.position, config.monster.radius * m.size);
      this.chunks.resolveCircle(m.position, config.monster.radius * m.size);
    }
    for (const m of attackers) {
      if (this.player.takeDamage(m.damage, m.position.x, m.position.z)) {
        this.cameraFollow.addTrauma(config.feedback.hurtTrauma);
      }
    }
    if (this.player.hp <= 0) this.onPlayerDeath();

    this.slices.fixedUpdate(dt);
    this.buildings.fixedUpdate(dt);
  }

  onSlashHit(killed) {
    this.hitStop.trigger();
    if (killed) this.cameraFollow.addTrauma(config.feedback.killTrauma);
  }

  onBuildingCut() {
    const b = config.building;
    this.hitStop.trigger(b.hitStop);
    this.cameraFollow.addTrauma(b.trauma);
  }

  onBuildingTooLow() {
    if (this._tooLowTimer > 0) return;
    this._tooLowTimer = config.building.tooLowCooldown;
    this.banner.show('砍不動！', [`Lv ${config.building.cutMinLevel} 才能斬斷建築`], 'red');
  }

  onKill(monster) {
    const gained = this.progression.addXp(monster.xp);
    if (gained > 0) this.onLevelUp(gained);
  }

  onLevelUp(gained) {
    const prog = this.progression;
    const p = config.progression;
    const player = this.player;
    player.hp = Math.min(player.maxHp, player.hp + player.maxHp * p.healOnLevelUp);
    this.spawner.shockwave(player.position.x, player.position.z, p.shockwaveRadius, p.shockwaveSpeed);
    this.levelUpFx.play();
    this.cameraFollow.addTrauma(p.trauma);
    this.hud.pulseLevel();

    // 列出這次升級帶來的斬擊成長
    const before = prog.slashStats(prog.level - gained);
    const after = prog.slashStats(prog.level);
    const lines = [];
    const lenPct = Math.round((after.maxLength / before.maxLength - 1) * 100);
    if (lenPct > 0) lines.push(`斬擊長度 +${lenPct}%`);
    if (after.padding > before.padding) lines.push(`判定粗細 +${after.padding - before.padding}px`);
    if (after.damage > before.damage) lines.push(`傷害 ${fmt(before.damage)} → ${fmt(after.damage)}`);
    if (after.maxTargets > before.maxTargets) lines.push(`連砍 ${before.maxTargets} → ${after.maxTargets} 隻`);
    const diff = prog.difficulty();
    if (prog.level === config.elite.minLevel) lines.push('⚠ 精英怪開始出現');
    else if (diff.eliteChance > 0) lines.push(`精英怪機率 ${Math.round(diff.eliteChance * 100)}%`);
    this.banner.show(`LEVEL UP!  Lv ${prog.level}`, lines);
  }

  /** 倒下：保留等級與經驗，回滿血、清掉怪物重來。 */
  onPlayerDeath() {
    this.player.reset();
    this.spawner.clear();
    this.spawner.spawnInitial(this.player);
    this.banner.show('倒下了…', ['等級保留，怪物重新出現'], 'red');
  }

  /** 每幀渲染（含插值）。 */
  render(alpha, frameDt) {
    this.player.render(alpha);
    this.spawner.render(alpha);
    this.slices.render(alpha);
    this.buildings.render(alpha);
    this._focus.copy(this.player.object.position);
    this.chunks.update(this._focus.x, this._focus.z);
    this.levelUpFx.update(frameDt, this._focus);
    this.dust.update(this.hitStop.remaining > 0 ? 0 : frameDt);
    this.cameraFollow.update(this._focus, frameDt);
    this.world.follow(this.camera, this._focus);

    this.renderer.render(this.scene, this.camera);

    // 判定使用這一幀已更新的矩陣；擊殺產生的切片下一幀出現
    this.combat.update();
    this.trail.render();

    this.fps.tick(frameDt, this.renderer);
    const prog = this.progression;
    this.hud.update({
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      level: prog.level,
      xp: prog.xp,
      xpToNext: prog.xpToNext(),
      maxLevel: prog.isMaxLevel,
      kills: this.combat.kills,
      hurt: this.player.flashTimer > 0,
    });
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, config.render.maxPixelRatio));
    this.renderer.setSize(w, h);
    this.dust.resize(this.renderer, this.camera);
  }
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '');
}
