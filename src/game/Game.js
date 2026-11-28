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
import { InputManager } from '../input/InputManager.js';
import { SlashInput } from '../input/SlashInput.js';
import { FpsCounter } from '../ui/FpsCounter.js';
import { SlashTrail } from '../ui/SlashTrail.js';
import { StatusText } from '../ui/StatusText.js';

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
    this.player = new Player();
    this.scene.add(this.player.object);

    this.cameraFollow = new CameraFollow(this.camera);
    this.hitStop = new HitStop();
    this.spawner = new MonsterSpawner(this.scene);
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
      onHit: (killed) => this.onSlashHit(killed),
    });

    this.fps = new FpsCounter();
    this.status = new StatusText();
    this.trail = new SlashTrail(this.slashInput);

    this._moveWorld = { x: 0, z: 0 };
    this._focus = new THREE.Vector3();

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha, frameDt) => this.render(alpha, frameDt),
    });

    window.addEventListener('resize', () => this.onResize());
  }

  start() {
    this.player.render(1);
    this.cameraFollow.snap(this.player.object.position);
    this._warmupShaders();
    this.spawner.spawnInitial(this.player);
    this.loop.start();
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

    const move = this.cameraFollow.screenToWorldDir(this.input.getMove(), this._moveWorld);
    this.player.fixedUpdate(dt, move);

    const attackers = this.spawner.fixedUpdate(dt, this.player);
    for (const m of attackers) {
      if (this.player.takeDamage(config.monster.attackDamage, m.position.x, m.position.z)) {
        this.cameraFollow.addTrauma(config.feedback.hurtTrauma);
      }
    }
    if (this.player.hp <= 0) this.onPlayerDeath();

    this.slices.fixedUpdate(dt);
  }

  onSlashHit(killed) {
    this.hitStop.trigger();
    if (killed) this.cameraFollow.addTrauma(config.feedback.killTrauma);
  }

  /** 暫時的死亡處理：回滿血、清掉怪物重來。階段 3 之後再做正式的死亡畫面。 */
  onPlayerDeath() {
    this.player.reset();
    this.spawner.clear();
    this.spawner.spawnInitial(this.player);
  }

  /** 每幀渲染（含插值）。 */
  render(alpha, frameDt) {
    this.player.render(alpha);
    this.spawner.render(alpha);
    this.slices.render(alpha);
    this._focus.copy(this.player.object.position);
    this.cameraFollow.update(this._focus, frameDt);
    this.world.follow(this.camera, this._focus);

    this.renderer.render(this.scene, this.camera);

    // 判定使用這一幀已更新的矩陣；擊殺產生的切片下一幀出現
    this.combat.update();
    this.trail.render();

    this.fps.tick(frameDt, this.renderer);
    this.status.update({
      hp: this.player.hp,
      maxHp: this.player.maxHp,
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
  }
}
