import * as THREE from 'three';
import { config } from '../config.js';
import { GameLoop } from './GameLoop.js';
import { World } from './World.js';
import { Player } from '../entities/Player.js';
import { CameraFollow } from '../systems/CameraFollow.js';
import { InputManager } from '../input/InputManager.js';
import { FpsCounter } from '../ui/FpsCounter.js';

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
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(r.fov, window.innerWidth / window.innerHeight, r.near, r.far);

    this.world = new World(this.scene);
    this.player = new Player();
    this.scene.add(this.player.object);

    this.cameraFollow = new CameraFollow(this.camera);
    this.input = new InputManager(this.renderer.domElement);
    this.fps = new FpsCounter();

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
    this.loop.start();
  }

  /** 固定步長邏輯更新。 */
  update(dt) {
    const move = this.cameraFollow.screenToWorldDir(this.input.getMove(), this._moveWorld);
    this.player.fixedUpdate(dt, move);
  }

  /** 每幀渲染（含插值）。 */
  render(alpha, frameDt) {
    this.player.render(alpha);
    this._focus.copy(this.player.object.position);
    this.cameraFollow.update(this._focus, frameDt);
    this.world.follow(this.camera, this._focus);

    this.renderer.render(this.scene, this.camera);
    this.fps.tick(frameDt, this.renderer);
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
