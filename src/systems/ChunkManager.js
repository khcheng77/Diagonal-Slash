import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { terrainHeight, terrainNormalAt, normalAt, flatMask, forestAt } from '../game/terrain.js';
import { riverAt, roadDistance, bridgeDeckAt } from '../game/waterways.js';
import { importedItems, importedWeight } from '../game/importedTerrain.js';
import { hash2, mulberry32 } from '../utils/noise.js';
import { addCameraFade } from '../utils/cameraFade.js';
import { createPineAssets, createRockPropGeometry, watercolorLambert } from '../game/propAssets.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _n = { x: 0, y: 1, z: 0 };

/**
 * 大地圖的分塊載入：玩家周圍 (2R+1)² 個地形區塊，走遠就卸載。
 * - 每個區塊一個地形 mesh（頂點色：草地／泥土／岩石）
 * - 樹木與石頭：全地圖共用 InstancedMesh（松樹、闊葉樹、石頭），
 *   區塊載入／卸載時重新整理實例清單（只有「目前載入的」實例會被畫，不浪費頂點）
 * - 松樹分兩級：玩家附近（config.props.pine.nearRadius 內、最多 maxNear 棵）用 00GameDevs 的筆刷松樹
 *   （pinesNear，植被 shader），其他用低多邊形松樹；玩家每走 lodStep 公尺重新分配一次
 * - 石頭是 00GameDevs 的稜角岩（水彩 Lambert）
 * - 每個區塊記錄樹幹與石頭的碰撞圓，玩家與怪物用 resolveCircle 推出
 * - 樹可以被砍倒：從清單與碰撞移除，並記住 id（區塊重新載入時不會再長出來；重新整理頁面才恢復）
 */
export class ChunkManager {
  /** @param {Map<string, THREE.BufferGeometry>|null} models 素材組（有就用裡面的闊葉樹，兩種樣子） */
  constructor(scene, models = null) {
    this.scene = scene;
    this.chunks = new Map(); // "cx,cz" -> chunk
    this.queue = [];
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this._instancesDirty = false;
    this.cutTrees = new Set(); // 被砍倒的樹的 id

    const t = config.terrain;
    this.colors = Object.fromEntries(Object.entries(t.colors).map(([k, v]) => [k, new THREE.Color(v)]));
    const rc = config.waterways.river;
    this.colors.riverBed = new THREE.Color(rc.bedColor);
    this.colors.riverBank = new THREE.Color(rc.bankColor);

    const maxLoaded = (2 * t.unloadRadius + 1) ** 2;
    const sc = config.scatter;
    this.pines = this._createInstanced(createPineGeometry(), maxLoaded * sc.pineAttempts, true, 'pines');
    const oaks = models ? config.setModels.oaks.map((n) => this._treeModel(models.get(n))) : [createOakGeometry()];
    this.oaks = oaks.map((g, i) => this._createInstanced(g, maxLoaded * sc.oakAttempts, true, `oaks${i}`));
    this.rocks = this._createInstanced(createRockPropGeometry(), maxLoaded * sc.rockAttempts, false, 'rocks', addCameraFade(watercolorLambert(), 'rocks'));
    // 附近的松樹：筆刷模型（砍樹的切片也用這個幾何體）
    const pc = config.props.pine;
    this.pineAssets = createPineAssets();
    this.pinesNear = this._createInstanced(this.pineAssets.geometry, pc.maxNear, true, 'pinesNear', this.pineAssets.material);
    this._lodX = Infinity;
    this._lodZ = Infinity;
    this._pineSlicePool = [];
  }

  /** 素材組的樹：拿掉用不到的發光屬性（和其他植被共用材質） */
  _treeModel(geo) {
    const g = geo.clone();
    g.deleteAttribute('aGlow');
    g.computeBoundingBox();
    return g;
  }

  /** 闊葉樹用哪一種樣子（依位置固定） */
  _oakVariant(item) {
    return (hash2(Math.round(item.x * 10), Math.round(item.z * 10), 5) >>> 0) % this.oaks.length;
  }

  _createInstanced(geometry, capacity, castShadow, name, material = null) {
    const mat = material ?? addCameraFade(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'scatter');
    const mesh = new THREE.InstancedMesh(geometry, mat, capacity);
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // 實例散布整個載入範圍
    mesh.name = name;
    this.scene.add(mesh);
    return mesh;
  }

  /** 依玩家位置載入／卸載區塊；sync=true 時一次全部產生（開場用） */
  update(x, z, sync = false) {
    const t = config.terrain;
    const cx = Math.floor(x / t.chunkSize);
    const cz = Math.floor(z / t.chunkSize);

    // 卸載太遠的
    for (const [key, chunk] of this.chunks) {
      if (Math.abs(chunk.cx - cx) > t.unloadRadius || Math.abs(chunk.cz - cz) > t.unloadRadius) {
        this.scene.remove(chunk.mesh);
        chunk.mesh.geometry.dispose();
        this.chunks.delete(key);
        this._instancesDirty = true;
      }
    }

    // 需要的區塊，由近到遠排入佇列
    this.queue.length = 0;
    for (let dz = -t.loadRadius; dz <= t.loadRadius; dz++) {
      for (let dx = -t.loadRadius; dx <= t.loadRadius; dx++) {
        const key = `${cx + dx},${cz + dz}`;
        if (!this.chunks.has(key)) this.queue.push([cx + dx, cz + dz, dx * dx + dz * dz]);
      }
    }
    this.queue.sort((a, b) => a[2] - b[2]);
    const budget = sync ? Infinity : t.maxBuildsPerFrame;
    for (let i = 0; i < this.queue.length && i < budget; i++) this._build(this.queue[i][0], this.queue[i][1]);

    // 玩家走了 lodStep 公尺：重新分配哪些松樹用精細模型
    const pc = config.props.pine;
    if (Math.hypot(x - this._lodX, z - this._lodZ) > pc.lodStep) this._instancesDirty = true;
    if (this._instancesDirty) this._rebuildInstances(x, z);
    this.pineAssets.time.value = performance.now() / 1000; // 風與飄落的針葉（純外觀）
  }

  _build(cx, cz) {
    const t = config.terrain;
    const size = t.chunkSize;
    const seg = t.segments;
    const ox = cx * size;
    const oz = cz * size;

    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // 用世界座標查詢高度與法線：相鄰區塊邊界的高度與光照完全一致，不會有接縫
      const wx = ox + size / 2 + pos.getX(i);
      const wz = oz + size / 2 + pos.getZ(i);
      const h = terrainHeight(wx, wz); // 地面本身（橋另外畫）
      pos.setY(i, h);
      terrainNormalAt(wx, wz, _n);
      nor.setXYZ(i, _n.x, _n.y, _n.z);
      this._groundColor(h, _n.y, wx, wz).toArray(colors, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(ox + size / 2, 0, oz + size / 2);
    mesh.receiveShadow = true;
    mesh.name = `chunk ${cx},${cz}`;
    this.scene.add(mesh);

    const chunk = { cx, cz, mesh, pines: [], oaks: [], rocks: [], obstacles: [] };
    this._scatter(chunk);
    this.chunks.set(`${cx},${cz}`, chunk);
    this._instancesDirty = true;
  }

  _groundColor(h, ny, x, z) {
    const c = this.colors;
    const t = config.terrain;
    // 高度越高草越黃；坡度越陡越偏泥土、岩石；再加一點噪聲般的明暗
    const k = Math.min(Math.max((h + 2) / (t.hillHeight * 0.8), 0), 1);
    _c.copy(c.grassLow).lerp(c.grassHigh, k);
    const slope = 1 - ny;
    if (slope > 0.12) _c.lerp(c.dirt, Math.min((slope - 0.12) / 0.15, 1));
    if (slope > 0.3) _c.lerp(c.rock, Math.min((slope - 0.3) / 0.15, 1));
    // 河床（水面下）與河岸：泥沙色
    const r = riverAt(x, z);
    if (r) {
      const w = r.halfWidth;
      if (r.d < w + 0.5) _c.copy(c.riverBed);
      else if (r.d < w + 3.5) _c.lerp(c.riverBank, 1 - (r.d - w - 0.5) / 3);
    }
    const jitter = ((hash2(Math.floor(x), Math.floor(z), 7) & 255) / 255 - 0.5) * 0.05;
    _c.offsetHSL(0, 0, jitter);
    return _c;
  }

  /** 在區塊內決定性地放置樹木與石頭 */
  _scatter(chunk) {
    const t = config.terrain;
    const sc = config.scatter;
    const rand = mulberry32(hash2(chunk.cx, chunk.cz, t.seed));
    const size = t.chunkSize;
    const ox = chunk.cx * size;
    const oz = chunk.cz * size;
    const range = (r) => r[0] + rand() * (r[1] - r[0]);

    const tryPlace = (attempts, list, needForest, radius, scaleRange, kind) => {
      for (let i = 0; i < attempts; i++) {
        const x = ox + rand() * size;
        const z = oz + rand() * size;
        const scale = range(scaleRange);
        const rot = rand() * Math.PI * 2;
        const tilt = rand();
        // 平地區（加上 clearMargin）內不放
        const margin = sc.clearMargin;
        const clear = config.terrain.flatZones.some((f) => Math.hypot(x - f.x, z - f.z) < f.radius + margin);
        if (clear || flatMask(x, z) < 0.05) continue;
        if (importedWeight(x, z) > config.terrain.imported.clearWeight) continue; // 匯入的山谷：改用匯出的分布
        if (needForest && forestAt(x, z) < sc.forestThreshold) continue;
        // 河道、河岸、道路、橋上不放
        if (this._onWaterway(x, z, radius * scale)) continue;
        normalAt(x, z, _n);
        if (needForest && 1 - _n.y > sc.maxSlope * 0.5) continue;
        // id 由區塊座標＋種類＋嘗試序號組成：同一棵樹每次產生都一樣
        // （先跑完所有亂數再判斷是否被砍過，才不會影響其他樹的位置）
        const id = `${chunk.cx},${chunk.cz},${kind},${i}`;
        if (this.cutTrees.has(id)) continue;
        const obstacle = { x, z, r: radius * scale };
        list.push({ id, x, y: terrainHeight(x, z), z, scale, rot, tilt, obstacle });
        chunk.obstacles.push(obstacle);
      }
    };
    tryPlace(sc.pineAttempts, chunk.pines, true, sc.trunkRadius, sc.treeScale, 'pines');
    tryPlace(sc.oakAttempts, chunk.oaks, true, sc.trunkRadius, sc.treeScale, 'oaks');
    tryPlace(sc.rockAttempts, chunk.rocks, false, sc.rockRadius, sc.rockScale, 'rocks');
    this._placeImported(chunk);
  }

  /** 匯入的山谷（Vision PCG）：照匯出的位置種我們自己的樹與石頭（id 以 vpcg 開頭，砍掉的照樣記在 cutTrees） */
  _placeImported(chunk) {
    const sc = config.scatter;
    const size = config.terrain.chunkSize;
    const ox = chunk.cx * size;
    const oz = chunk.cz * size;
    const maxSlope = config.terrain.imported.trees.maxSlope;
    for (const it of importedItems()) {
      if (it.x < ox || it.x >= ox + size || it.z < oz || it.z >= oz + size) continue;
      const rock = it.kind === 'rocks';
      const radius = (rock ? sc.rockRadius : sc.trunkRadius) * it.scale;
      if (config.terrain.flatZones.some((f) => Math.hypot(it.x - f.x, it.z - f.z) < f.radius + sc.clearMargin)) continue;
      if (flatMask(it.x, it.z) < 0.05 || this._onWaterway(it.x, it.z, radius)) continue;
      if (!rock && 1 - normalAt(it.x, it.z, _n).y > maxSlope) continue;
      const id = `vpcg,${it.kind},${it.i}`;
      if (this.cutTrees.has(id)) continue;
      const obstacle = { x: it.x, z: it.z, r: radius };
      const tilt = (hash2(it.i, it.kind.length, 11) & 1023) / 1023;
      chunk[it.kind].push({ id, x: it.x, y: terrainHeight(it.x, it.z), z: it.z, scale: it.scale, rot: it.rot, tilt, obstacle });
      chunk.obstacles.push(obstacle);
    }
  }

  /** 這個位置是否在河道（含河岸）、道路或橋上 */
  _onWaterway(x, z, radius) {
    const ww = config.waterways;
    const r = riverAt(x, z);
    if (r && r.d < r.halfWidth + 3 + radius) return true;
    if (roadDistance(x, z) < ww.road.width / 2 + ww.road.treeClearance + radius) return true;
    return bridgeDeckAt(x, z, 3) !== null;
  }

  /** 某個植被實例的世界變換（樹的原點在樹根） */
  instanceMatrix(it, isRock, out = new THREE.Matrix4()) {
    if (isRock) {
      _e.set((it.tilt - 0.5) * 0.3, it.rot, (it.tilt - 0.5) * 0.2); // 原點在石頭底部：只微微傾斜
      _s.set(it.scale * 1.2, it.scale * (0.6 + it.tilt * 0.5), it.scale);
    } else {
      _e.set((it.tilt - 0.5) * 0.08, it.rot, 0);
      _s.setScalar(it.scale);
    }
    _q.setFromEuler(_e);
    _p.set(it.x, it.y - (isRock ? 0.15 * it.scale : 0.05), it.z);
    return out.compose(_p, _q, _s);
  }

  /** 樹的共用幾何體（kind：'pines' | 'oaks'）；松樹用精細模型（砍得到的都在附近） */
  treeGeometry(kind, item) {
    return kind === 'pines' ? this.pineAssets.geometry : this.oaks[this._oakVariant(item)].geometry;
  }

  /**
   * 砍樹切片的材質來源：松樹用植被 shader 的切片版（物件池），其他樹回傳 null（用 SliceEffects 的 Lambert）
   * @returns {{acquire: (capColor: THREE.Color) => THREE.Material, release: (m: THREE.Material) => void}|null}
   */
  treeSliceMaterials(kind) {
    if (kind !== 'pines') return null;
    return (this._pineSliceSource ??= {
      acquire: (capColor) => {
        const mat = this._pineSlicePool.pop() ?? this.pineAssets.createSliceMaterial();
        mat.opacity = 1;
        mat.userData.capColor.copy(capColor);
        mat.userData.release = this._pineSliceSource.release;
        return mat;
      },
      release: (mat) => this._pineSlicePool.push(mat),
    });
  }

  /** 啟動時預編譯松樹切片的 shader（第一次砍松樹不卡） */
  createWarmupObjects() {
    const mat = this.treeSliceMaterials('pines').acquire(new THREE.Color(config.trees.capColor));
    const mesh = new THREE.Mesh(this.pineAssets.geometry, mat);
    mesh.position.set(0, -50, 0);
    mesh.frustumCulled = false;
    mesh.userData.materials = []; // 材質放回物件池，不要被 Game 釋放
    this._pineSliceSource.release(mat);
    return [mesh];
  }

  /**
   * 玩家附近的樹（砍樹判定用）
   * @returns {{chunk: object, kind: 'pines'|'oaks', item: object}[]}
   */
  treesNear(x, z, radius) {
    const size = config.terrain.chunkSize;
    const out = [];
    const r2 = radius * radius;
    const cx0 = Math.floor((x - radius) / size);
    const cx1 = Math.floor((x + radius) / size);
    const cz0 = Math.floor((z - radius) / size);
    const cz1 = Math.floor((z + radius) / size);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const chunk = this.chunks.get(`${cx},${cz}`);
        if (!chunk) continue;
        for (const kind of ['pines', 'oaks']) {
          for (const item of chunk[kind]) {
            const dx = item.x - x;
            const dz = item.z - z;
            if (dx * dx + dz * dz <= r2) out.push({ chunk, kind, item });
          }
        }
      }
    }
    return out;
  }

  /** 砍倒一棵樹：從實例清單與碰撞移除，並記住不要再長出來 */
  removeTree({ chunk, kind, item }) {
    const list = chunk[kind];
    const i = list.indexOf(item);
    if (i < 0) return false;
    list.splice(i, 1);
    const oi = chunk.obstacles.indexOf(item.obstacle);
    if (oi >= 0) chunk.obstacles.splice(oi, 1);
    this.cutTrees.add(item.id);
    this._rebuildInstances(this._lodX, this._lodZ); // 立刻更新，避免同一幀同時看到原樹與切片
    return true;
  }

  /**
   * 蒼石墜落：讓符合 pred(item, kind) 的樹與石頭直接消失（不倒下、不切片），記住不要再長出來。
   * @returns {{x:number,y:number,z:number}[]} 消失的位置（給煙塵用）
   */
  vanishWhere(pred) {
    const gone = [];
    for (const chunk of this.chunks.values()) {
      for (const kind of ['pines', 'oaks', 'rocks']) {
        const list = chunk[kind];
        for (let i = list.length - 1; i >= 0; i--) {
          const item = list[i];
          if (!pred(item, kind)) continue;
          list.splice(i, 1);
          const oi = chunk.obstacles.indexOf(item.obstacle);
          if (oi >= 0) chunk.obstacles.splice(oi, 1);
          this.cutTrees.add(item.id);
          gone.push(item);
        }
      }
    }
    if (gone.length) this._rebuildInstances(this._lodX, this._lodZ);
    return gone;
  }

  /** 地形改變了（隕坑）：重建 (x, z) 半徑 r 內的區塊網格，並讓剩下的植被貼回地面 */
  refreshTerrain(x, z, r) {
    const size = config.terrain.chunkSize;
    for (const chunk of [...this.chunks.values()]) {
      const cx = Math.max(chunk.cx * size, Math.min(x, (chunk.cx + 1) * size));
      const cz = Math.max(chunk.cz * size, Math.min(z, (chunk.cz + 1) * size));
      if (Math.hypot(cx - x, cz - z) > r) continue;
      const old = chunk.mesh;
      this.scene.remove(old);
      old.geometry.dispose();
      this.chunks.delete(`${chunk.cx},${chunk.cz}`);
      this._build(chunk.cx, chunk.cz); // 種子固定：同樣的樹石，被砍過、消失的不會長回來
    }
    this._rebuildInstances(this._lodX, this._lodZ);
  }

  /** 把所有已載入區塊的植被寫成連續的實例清單 */
  _rebuildInstances(x, z) {
    this._instancesDirty = false;
    const write = (mesh, key, isRock, skip = null, only = null) => {
      let n = 0;
      for (const chunk of this.chunks.values()) {
        for (const it of chunk[key]) {
          if (n >= mesh.instanceMatrix.count) break;
          if (skip?.has(it) || (only && !only(it))) continue;
          mesh.setMatrixAt(n++, this.instanceMatrix(it, isRock, _m));
        }
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    };
    // 附近的松樹（最近的 maxNear 棵）用精細模型
    const pc = config.props.pine;
    this._lodX = x;
    this._lodZ = z;
    const near = [];
    const r2 = pc.nearRadius * pc.nearRadius;
    for (const chunk of this.chunks.values()) {
      for (const it of chunk.pines) {
        const d2 = (it.x - x) ** 2 + (it.z - z) ** 2;
        if (d2 < r2) near.push([d2, it]);
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    near.length = Math.min(near.length, pc.maxNear, this.pinesNear.instanceMatrix.count); // maxNear：QualityManager 降級時調低
    const nearSet = new Set();
    near.forEach(([, it], i) => {
      nearSet.add(it);
      this.pinesNear.setMatrixAt(i, this.instanceMatrix(it, false, _m));
    });
    this.pinesNear.count = near.length;
    this.pinesNear.instanceMatrix.needsUpdate = true;
    write(this.pines, 'pines', false, nearSet);
    this.oaks.forEach((mesh, v) => write(mesh, 'oaks', false, null, (it) => this._oakVariant(it) === v));
    write(this.rocks, 'rocks', true);
  }

  /** 圓形（人物）與樹幹、石頭的碰撞：查詢所在區塊與相鄰區塊 */
  resolveCircle(pos, radius) {
    const size = config.terrain.chunkSize;
    const cx = Math.floor(pos.x / size);
    const cz = Math.floor(pos.z / size);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const chunk = this.chunks.get(`${cx + dx},${cz + dz}`);
        if (!chunk) continue;
        for (const o of chunk.obstacles) {
          const ox = pos.x - o.x;
          const oz = pos.z - o.z;
          const min = radius + o.r;
          const d2 = ox * ox + oz * oz;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2) || 1e-4;
          pos.x = o.x + (ox / d) * min;
          pos.z = o.z + (oz / d) * min;
        }
      }
    }
  }

  /** 某點附近是否有障礙（生成怪物用） */
  isBlocked(x, z, margin = 0.8) {
    const size = config.terrain.chunkSize;
    const chunk = this.chunks.get(`${Math.floor(x / size)},${Math.floor(z / size)}`);
    if (!chunk) return false;
    return chunk.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + margin);
  }
}

// ---------- 低多邊形植被幾何（頂點色，合併成單一幾何體） ----------

const nonIndexed = (g) => (g.index ? g.toNonIndexed() : g);

function colored(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  // flatShading 不需要 uv；統一屬性才能合併
  geo.deleteAttribute('uv');
  return geo;
}

function createPineGeometry() {
  const c = config.scatter.colors;
  const trunk = colored(new THREE.CylinderGeometry(0.15, 0.22, 1.4, 6).translate(0, 0.7, 0), c.trunk);
  const low = colored(new THREE.ConeGeometry(1.35, 2.4, 7).translate(0, 2.2, 0), c.pine);
  const high = colored(new THREE.ConeGeometry(0.95, 2.0, 7).translate(0, 3.4, 0), c.pineTop);
  const geo = mergeGeometries([trunk, low, high].map(nonIndexed));
  geo.computeBoundingBox();
  return geo;
}

function createOakGeometry() {
  const c = config.scatter.colors;
  const trunk = colored(new THREE.CylinderGeometry(0.18, 0.26, 1.8, 6).translate(0, 0.9, 0), c.trunk);
  const crown = colored(new THREE.IcosahedronGeometry(1.5, 0).translate(0, 2.7, 0), c.oak);
  const side = colored(new THREE.IcosahedronGeometry(0.95, 0).translate(0.7, 2.2, 0.3), c.oak);
  const geo = mergeGeometries([trunk, crown, side].map(nonIndexed));
  geo.computeBoundingBox();
  return geo;
}

