import * as THREE from 'three';
import { config } from '../config.js';
import { Monster } from '../entities/Monster.js';

/**
 * 管理怪物的生成、更新、回收（物件池），以及所有怪物共用的圓形假影子。
 * 怪物不開即時陰影（手機效能）；假影子用一個 InstancedMesh，全部只要 1 個 draw call。
 */
export class MonsterSpawner {
  constructor(scene) {
    this.scene = scene;
    this.monsters = []; // 存活中
    this.pool = [];
    this.spawnTimer = 0;

    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.flashMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.9,
    });

    this.blobs = this._createBlobShadows();
    scene.add(this.blobs);
    this._m4 = new THREE.Matrix4();
  }

  _createBlobShadows() {
    const m = config.monster;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const geo = new THREE.PlaneGeometry(m.blobShadowRadius * 2, m.blobShadowRadius * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      opacity: m.blobShadowOpacity,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, m.maxAlive);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.name = 'monster-blob-shadows';
    return mesh;
  }

  _spawnNear(player) {
    const m = config.monster;
    const b = config.world.playBounds;
    const monster = this.pool.pop() ?? new Monster(this.material, this.flashMaterial);
    const angle = Math.random() * Math.PI * 2;
    const dist = m.spawnDistanceMin + Math.random() * (m.spawnDistanceMax - m.spawnDistanceMin);
    const x = THREE.MathUtils.clamp(player.position.x + Math.cos(angle) * dist, -b, b);
    const z = THREE.MathUtils.clamp(player.position.z + Math.sin(angle) * dist, -b, b);
    monster.spawn(x, z);
    this.monsters.push(monster);
    this.scene.add(monster.mesh);
    return monster;
  }

  /** 移除（被殺死或太遠），放回物件池。 */
  remove(monster) {
    const i = this.monsters.indexOf(monster);
    if (i >= 0) this.monsters.splice(i, 1);
    monster.alive = false;
    this.scene.remove(monster.mesh);
    this.pool.push(monster);
  }

  clear() {
    for (const m of [...this.monsters]) this.remove(m);
    this.spawnTimer = 0;
  }

  /** 開場先生成幾隻 */
  spawnInitial(player) {
    for (let i = 0; i < config.monster.initialCount; i++) this._spawnNear(player);
  }

  /**
   * @returns {import('../entities/Monster.js').Monster[]} 這一步攻擊到玩家的怪物
   */
  fixedUpdate(dt, player) {
    const m = config.monster;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = m.spawnInterval;
      if (this.monsters.length < m.maxAlive) this._spawnNear(player);
    }

    const attackers = [];
    for (const monster of [...this.monsters]) {
      if (monster.fixedUpdate(dt, player, this.monsters)) attackers.push(monster);
      const far = monster.position.distanceTo(player.position) > m.despawnDistance;
      if (far) this.remove(monster);
    }
    return attackers;
  }

  render(alpha) {
    const blobs = this.blobs;
    let n = 0;
    for (const monster of this.monsters) {
      monster.render(alpha);
      const p = monster.mesh.position;
      this._m4.makeTranslation(p.x, 0.02, p.z);
      blobs.setMatrixAt(n++, this._m4);
    }
    blobs.count = n;
    blobs.instanceMatrix.needsUpdate = true;
  }
}
