import * as THREE from 'three';
import { config } from '../config.js';
import { villageTemplates } from '../game/villageTemplates.js';
import { mergeSimple } from '../game/villageAssets.js';
import { createRoofModuleGeometry, createRoofModuleMaterial } from '../game/propAssets.js';
import { createSetMaterial } from '../game/setAssets.js';
import { addCameraFade } from '../utils/cameraFade.js';
import { shortestAngle } from '../utils/screenMath.js';

const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * 模型建築（Quaternius Medieval Village MegaKit）：
 *
 * 顯示
 * - 完整的建築：全村依材質合併成少數幾個 mesh（約 8 個 draw call）
 * - 被切過的建築：同一份幾何體配上帶 clipping plane 的材質，只畫平面的一側，切口平整
 *   （背面塗成切口顏色，看起來是實心）。再切一次就再多一個平面（上限 maxCutsPerBuilding）
 *
 * 物理（Rapier）
 * - 每個零件一個方塊碰撞體（零件包圍盒）。完整／站著的部分是固定剛體
 * - 切下的那一側：依碰撞體中心點分群，變成一個複合動態剛體，沿切面滑落、翻倒；畫面跟著剛體移動
 *
 * 多個村莊（config.villageModels.villages）
 * - 每個村莊（以及村外的商店）是一個「聚落」，有自己的合併 mesh
 * - 遠景投影（impostor）：離聚落太遠時只畫一張預先拍好的投影圖（1 個 draw call），
 *   依距離混入天空色，像遠山的剪影；走近才換回完整模型。只有顯示完整模型的聚落可以被斬擊
 *
 * 對外介面與方塊版 BuildingSystem 相同（standing、cut、resolveCircle、isBlocked…），
 * 另外有 createImpostors()、updateView()、villageAt()。
 */
export class ModelBuildingSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {import('./DustParticles.js').DustParticles} dust
   * @param {{pieces: Map, materials: Map}} assets loadVillageAssets() 的結果
   * @param {Map<string, THREE.BufferGeometry>|null} models 素材組：有就用裡面的公會、商店、教堂（config.landmarks[種類].model）
   */
  constructor(scene, dust, assets, models = null) {
    this.scene = scene;
    this.dust = dust;
    this.assets = assets;
    this.models = models;
    this.viewYaw = 0; // 目前的視角（投影圖依這個方向拍）
    this._yawStill = 0; // 視角停止轉動多久了（秒）
    this.physics = null;
    this.groups = []; // 站著的部分（每棟建築一個；被切後仍是同一個物件，只是變小）
    this.debris = [];
    this.onImpact = null;

    this.clusters = [];
    this.renderer = null;
    this._build();
    for (const c of this.clusters) this._rebuildIntact(c);
  }

  /** 所有聚落的完整 mesh（除錯與測試用） */
  get intactMeshes() {
    return this.clusters.flatMap((c) => c.intactMeshes);
  }

  get ready() {
    return this.physics !== null;
  }

  /** 可以被斬擊的部分：不含商店小屋，也不含正以投影圖顯示的遠方聚落 */
  get standing() {
    return this.groups.filter((g) => g.colliders.length > 0 && !g.indestructible && g.cluster.full);
  }

  // ---------- 建立 ----------

  _newCluster(name, x, z, radius) {
    const c = { name, x, z, radius, groups: [], intactMeshes: [], full: true, dirty: false, impostor: null, target: null };
    this.clusters.push(c);
    return c;
  }

  _build() {
    const v = config.villageModels;
    const places = [];
    for (const village of v.villages) {
      const cluster = this._newCluster(village.name, village.x, village.z, village.radius);
      for (const p of village.layout) places.push({ ...p, cluster });
    }
    // 商店：在村莊範圍內就併入該村，否則自成一個（沒有名字的）聚落
    for (const s of config.shop.locations) {
      const cluster =
        this.clusters.find((c) => c.name && Math.hypot(s.x - c.x, s.z - c.z) < c.radius) ?? this._newCluster(null, s.x, s.z, 6);
      places.push({ ...s, type: 'shop', indestructible: true, cluster });
    }
    // 教堂（不可破壞）：村莊裡的併入該村，野外的自成一個聚落
    for (const c of config.chapel.locations) {
      const cluster =
        this.clusters.find((k) => k.name && Math.hypot(c.x - k.x, c.z - k.z) < k.radius) ?? this._newCluster(null, c.x, c.z, 10);
      places.push({ ...c, type: 'chapel', indestructible: true, cluster });
    }
    for (const place of places) {
      const template = villageTemplates[place.type];
      if (!template) throw new Error(`未知的建築類型：${place.type}`);
      const buildingRot = THREE.MathUtils.degToRad(place.rot ?? 0);
      const geosByMat = new Map();
      const colliders = [];
      const landmark = this.models && config.landmarks[place.type]?.model;
      for (const it of landmark ? [{ piece: `Landmark_${place.type}`, x: 0, y: 0, z: 0, rot: 0 }] : template()) {
        const piece = this.assets.pieces.get(it.piece) ?? this._generatedPiece(it.piece);
        if (!piece) throw new Error(`缺少建築零件：${it.piece}`);
        // 零件世界變換：建築位置 × 建築旋轉 × 零件位置 × 零件旋轉
        _m.makeRotationY(buildingRot)
          .premultiply(new THREE.Matrix4().makeTranslation(place.x, 0, place.z))
          .multiply(new THREE.Matrix4().makeTranslation(it.x, it.y, it.z))
          .multiply(new THREE.Matrix4().makeRotationY(it.rot));
        for (const part of piece.parts) {
          const g = part.geometry.clone().applyMatrix4(_m);
          const list = geosByMat.get(part.material) ?? [];
          list.push(g);
          geosByMat.set(part.material, list);
        }
        // 碰撞體：零件包圍盒（旋轉都是 90° 的倍數，轉換後仍是軸對齊的方塊）
        for (const local of piece.boxes ?? [piece.box]) {
          const box = local.clone().applyMatrix4(_m);
          const center = box.getCenter(new THREE.Vector3());
          const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
          half.max(_v.setScalar(v.minColliderHalf));
          colliders.push({ center, half, collider: null });
        }
      }
      const geometries = new Map();
      for (const [mat, list] of geosByMat) geometries.set(mat, mergeSimple(list));

      const group = {
        type: place.type,
        cluster: place.cluster,
        indestructible: !!place.indestructible, // 商店小屋：不能被斬斷
        geometries, // 材質 → 世界座標合併幾何體（不論被切幾次都共用）
        colliders,
        planes: [], // 保留這些平面的正側
        cuts: 0,
        // 自動修復：原本的碰撞體（切開時碰撞體物件會被搬到碎塊上，所以另外存一份）
        original: colliders.map((c) => ({ center: c.center.clone(), half: c.half.clone() })),
        repairTimer: 0,
        intact: true,
        object: null, // 被切過後自己的 mesh 群組
        materials: [],
        body: null,
        bounds: new THREE.Box3(),
        obstacle: null,
        // 與方塊版相容（測試與除錯用）
        get blocks() {
          return this.colliders;
        },
      };
      this._refreshBounds(group);
      this.groups.push(group);
      place.cluster.groups.push(group);
    }
  }

  /** 程式產生的零件（不在 MegaKit 裡）：RoofModule_WxL＝00GameDevs 屋頂模組，產生一次後快取在 pieces */
  _generatedPiece(name) {
    const landmark = /^Landmark_(\w+)$/.exec(name)?.[1];
    if (landmark) {
      // 素材組的地標：一個幾何體＋設定裡的碰撞方塊；最後一塊（屋簷以上、模型的整個寬度）只用來算外框
      const def = config.landmarks[landmark];
      const geometry = this.models.get(def.model);
      this._landmarkMaterial ??= Object.assign(createSetMaterial('landmarks'), { userData: { castShadow: true, fadeAdded: true } });
      const box = geometry.boundingBox;
      const boxes = def.boxes.map(([x0, x1, z0, z1, h]) => new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, h, z1)));
      boxes.push(new THREE.Box3(new THREE.Vector3(box.min.x, config.landmarks.eaves, box.min.z), box.max.clone()));
      const piece = { parts: [{ geometry, material: this._landmarkMaterial }], box, boxes };
      this.assets.pieces.set(name, piece);
      return piece;
    }
    const m = /^RoofModule_(\d+)x(\d+)$/.exec(name);
    if (!m) return null;
    this._roofMaterial ??= createRoofModuleMaterial();
    const geometry = createRoofModuleGeometry(Number(m[1]), Number(m[2]));
    const piece = { parts: [{ geometry, material: this._roofMaterial }], box: geometry.boundingBox.clone() };
    this.assets.pieces.set(name, piece);
    return piece;
  }

  /** 聚落裡完整的建築依材質合併成共用 mesh；有建築被切開時重建（不含該棟） */
  _rebuildIntact(cluster) {
    for (const m of cluster.intactMeshes) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    cluster.intactMeshes = [];
    const byMat = new Map();
    for (const g of cluster.groups) {
      if (!g.intact) continue;
      for (const [mat, geo] of g.geometries) {
        const list = byMat.get(mat) ?? [];
        list.push(geo);
        byMat.set(mat, list);
      }
    }
    for (const [mat, list] of byMat) {
      if (!mat.userData.fadeAdded) {
        addCameraFade(mat, 'village');
        mat.userData.fadeAdded = true;
      }
      const mesh = new THREE.Mesh(mergeSimple(list), mat);
      mesh.castShadow = mat.userData.castShadow;
      mesh.receiveShadow = true;
      mesh.name = `village-${mat.name}`;
      mesh.visible = cluster.full;
      this.scene.add(mesh);
      cluster.intactMeshes.push(mesh);
    }
  }

  // ---------- 遠景投影（impostor） ----------

  /** 啟動時呼叫：為每個聚落拍一張投影圖 */
  createImpostors(renderer) {
    this.renderer = renderer;
    for (const c of this.clusters) this._capture(c);
  }

  /**
   * 用遊戲鏡頭目前的方向（視角可以旋轉：cluster.captureYaw 記下拍攝時的角度）把聚落目前的樣子拍成透明背景的圖，
   * 貼在一張面向鏡頭的平面上。平面往鏡頭方向挪，讓底邊剛好在地面上，不會被地形吃掉。
   */
  _capture(cluster) {
    const lod = config.villageModels.lod;
    const renderer = this.renderer;
    const temp = new THREE.Scene();
    for (const m of cluster.intactMeshes) temp.add(m.clone());
    for (const g of cluster.groups) if (g.object) temp.add(g.object.clone());
    const l = config.lights;
    temp.add(new THREE.HemisphereLight(l.hemiSkyColor, l.hemiGroundColor, l.hemiIntensity));
    const sun = new THREE.DirectionalLight(l.sunColor, l.sunIntensity);
    sun.position.set(...l.sunOffset);
    temp.add(sun);

    const box = new THREE.Box3();
    for (const g of cluster.groups) if (g.colliders.length) box.union(g.bounds);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const dir = new THREE.Vector3(...config.camera.offset).applyAxisAngle(_up, this.viewYaw).normalize(); // 從村莊指向鏡頭
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
    cam.position.copy(center).addScaledVector(dir, 500);
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse);
      minX = Math.min(minX, _v.x);
      maxX = Math.max(maxX, _v.x);
      minY = Math.min(minY, _v.y);
      maxY = Math.max(maxY, _v.y);
    }
    const w = maxX - minX;
    const h = maxY - minY;
    Object.assign(cam, { left: minX, right: maxX, top: maxY, bottom: minY });
    cam.updateProjectionMatrix();

    const pxW = lod.resolution;
    const pxH = Math.min(2048, Math.max(64, Math.round((pxW * h) / w)));
    cluster.target?.dispose();
    const target = new THREE.WebGLRenderTarget(pxW, pxH, { samples: 4 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const prevTarget = renderer.getRenderTarget();
    const prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(temp, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    cluster.target = target;

    // 投影平面：位置在村莊中心的深度，必要時往鏡頭方向挪到底邊貼地
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const pos = cam.position.clone().addScaledVector(dir, -500);
    pos.addScaledVector(right, (minX + maxX) / 2).addScaledVector(up, (minY + maxY) / 2);
    const bottomY = pos.y - (up.y * h) / 2;
    if (bottomY < 0) pos.addScaledVector(dir, -bottomY / dir.y);

    if (!cluster.impostor) {
      const haze = { value: 0 };
      const fogColor = new THREE.Color(config.world.fogColor);
      const mat = new THREE.MeshBasicMaterial({ transparent: true, fog: false, depthWrite: false });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.haze = haze;
        shader.uniforms.hazeColor = { value: fogColor };
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', 'uniform float haze;\nuniform vec3 hazeColor;\nvoid main() {')
          .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, haze);');
      };
      mat.customProgramCacheKey = () => 'village-impostor';
      cluster.impostor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      cluster.impostor.userData.haze = haze;
      cluster.impostor.name = `impostor-${cluster.name ?? 'shop'}`;
      cluster.impostor.visible = false;
      cluster.impostor.renderOrder = -0.5; // 在天空之後、其他透明物之前
      this.scene.add(cluster.impostor);
    }
    const imp = cluster.impostor;
    imp.material.map = target.texture;
    imp.material.needsUpdate = true;
    imp.position.copy(pos);
    imp.quaternion.copy(cam.quaternion);
    imp.scale.set(w, h, 1);
    cluster.dirty = false;
    cluster.captureYaw = this.viewYaw;
  }

  _setFull(cluster, full) {
    cluster.full = full;
    for (const m of cluster.intactMeshes) m.visible = full;
    for (const g of cluster.groups) if (g.object) g.object.visible = full;
  }

  /**
   * 每幀呼叫：依玩家距離切換完整模型／投影圖，並更新投影圖的霧化程度。
   * 視角轉動後（和拍攝時差超過 recaptureAngle、停止轉動 recaptureSettle 秒）看得到的投影圖每幀重拍一張。
   */
  updateView(playerPos, viewYaw = 0, dt = 0) {
    if (!this.renderer) return;
    const lod = config.villageModels.lod;
    if (Math.abs(viewYaw - this.viewYaw) > 1e-4) this._yawStill = 0;
    else this._yawStill += dt;
    this.viewYaw = viewYaw;
    const maxOff = THREE.MathUtils.degToRad(lod.recaptureAngle);
    const stale = (c) => Math.abs(shortestAngle(c.captureYaw, viewYaw)) > maxOff;
    let recaptured = this._yawStill < lod.recaptureSettle; // 轉動中先不拍
    for (const c of this.clusters) {
      const d = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
      if (c.full && d > lod.fullDetailDistance + lod.hysteresis) {
        if (c.dirty || stale(c)) this._capture(c); // 被切過或視角轉過：重拍，遠景也顯示切過的樣子
        this._setFull(c, false);
      } else if (!c.full && d < lod.fullDetailDistance - lod.hysteresis) {
        this._setFull(c, true);
      }
      if (!c.impostor) continue;
      c.impostor.visible = !c.full && d < lod.maxDistance;
      if (c.impostor.visible && !recaptured && stale(c)) {
        this._capture(c); // 一幀最多重拍一張，分散負擔
        recaptured = true;
      }
      const t = THREE.MathUtils.clamp((d - lod.fullDetailDistance) / (lod.maxDistance - lod.fullDetailDistance), 0, 1);
      c.impostor.userData.haze.value = THREE.MathUtils.lerp(lod.hazeNear, lod.hazeFar, t);
    }
  }

  /** 玩家所在的村莊名稱（不在任何村莊內則為 null） */
  villageAt(pos) {
    const c = this.clusters.find((k) => k.name && Math.hypot(pos.x - k.x, pos.z - k.z) < k.radius);
    return c ? c.name : null;
  }

  /** 站著的部分：包圍盒（斬擊判定）與擋路矩形（人物高度內的碰撞體） */
  _refreshBounds(group) {
    group.bounds.makeEmpty();
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of group.colliders) {
      group.bounds.expandByPoint(_v.copy(c.center).sub(c.half));
      group.bounds.expandByPoint(_v.copy(c.center).add(c.half));
      if (c.center.y - c.half.y < 1.8 && c.half.y > config.villageModels.minColliderHalf * 2) {
        minX = Math.min(minX, c.center.x - c.half.x);
        maxX = Math.max(maxX, c.center.x + c.half.x);
        minZ = Math.min(minZ, c.center.z - c.half.z);
        maxZ = Math.max(maxZ, c.center.z + c.half.z);
      }
    }
    group.obstacle = minX < maxX ? { minX, maxX, minZ, maxZ } : null;
  }

  // ---------- 物理 ----------

  attachPhysics(physics) {
    this.physics = physics;
    for (const group of this.groups) {
      group.body = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
      for (const c of group.colliders) c.collider = this._createCollider(c.center, c.half, group.body);
    }
  }

  _createCollider(pos, half, body, sliding = false) {
    const { RAPIER, world } = this.physics;
    const desc = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setTranslation(pos.x, pos.y, pos.z)
      .setFriction(sliding ? config.building.slideFriction : config.physics.blockFriction)
      .setFrictionCombineRule(sliding ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average)
      .setRestitution(config.physics.blockRestitution);
    return world.createCollider(desc, body);
  }

  // ---------- 切割 ----------

  /** 依 base 材質建立帶 clipping plane 與切口顏色的材質 */
  _clipMaterial(base, planes, fading) {
    const mat = new THREE.MeshLambertMaterial({
      map: base.map,
      color: base.color,
      side: THREE.DoubleSide,
      transparent: base.transparent || fading,
      opacity: base.opacity,
      depthWrite: !base.transparent,
      clippingPlanes: planes,
      clipShadows: true,
    });
    mat.userData.baseOpacity = base.opacity;
    const cap = base.userData.capColor;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.capColor = { value: cap };
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec3 capColor;\nvoid main() {')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (!gl_FrontFacing) gl_FragColor.rgb = capColor;');
    };
    mat.customProgramCacheKey = () => 'building-cap';
    return addCameraFade(mat, 'building-cap');
  }

  /** 用目前的平面清單建立一組 mesh（每種材質一個） */
  _makeObject(group, planes, fading) {
    const object = new THREE.Group();
    const materials = [];
    for (const [base, geo] of group.geometries) {
      const mat = this._clipMaterial(base, planes, fading);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = base.userData.castShadow;
      mesh.receiveShadow = true;
      object.add(mesh);
      materials.push(mat);
    }
    return { object, materials };
  }

  /** 啟動時預編譯切開後會用到的 shader（1..maxCuts 個平面） */
  createWarmupObjects() {
    const out = [];
    const group = this.groups[0];
    for (let n = 1; n <= config.villageModels.maxCutsPerBuilding; n++) {
      const planes = Array.from({ length: n }, () => new THREE.Plane(new THREE.Vector3(0, 1, 0), 1000));
      for (const fading of [false, true]) {
        const { object, materials } = this._makeObject(group, planes, fading);
        object.userData.materials = materials;
        out.push(object);
      }
    }
    return out;
  }

  /**
   * 用平面切開站著的部分。
   * @returns {boolean} 是否真的切開
   */
  cut(group, plane) {
    if (!this.ready || group.indestructible || group.cuts >= config.villageModels.maxCutsPerBuilding) return false;
    const cfg = config.building;
    const front = [];
    const back = [];
    for (const c of group.colliders) (plane.distanceToPoint(c.center) >= 0 ? front : back).push(c);
    if (front.length === 0 || back.length === 0) return false;

    // 掉下來的一側：重心明顯較高的一側；差不多高時取較小的一側（以碰撞體體積加權）
    const cf = weightedCentroid(front);
    const cb = weightedCentroid(back);
    const movingFront = Math.abs(cf.y - cb.y) > 0.4 ? cf.y > cb.y : volume(front) < volume(back);
    const moving = movingFront ? front : back;
    const staying = movingFront ? back : front;
    const center = movingFront ? cf : cb;
    const outward = plane.normal.clone();
    if (!movingFront) outward.negate();

    const stayPlane = new THREE.Plane().copy(plane);
    if (movingFront) stayPlane.negate(); // 保留站著那一側（法線指向站著的一側）
    const movePlane = stayPlane.clone().negate();

    this._emitCutDust(group, plane);

    // 物理：移出固定剛體
    const { RAPIER, world } = this.physics;
    for (const c of moving) {
      world.removeCollider(c.collider, false);
      c.collider = null;
    }
    group.colliders = staying;
    this._refreshBounds(group);

    // 掉下來的部分：沿用舊平面＋新的反向平面（這些平面記在「切下當時」的座標，之後跟著剛體移動）
    const debrisLocalPlanes = [...group.planes.map((p) => p.clone()), movePlane];
    const debris = this._createDebris(group, moving, center, outward, debrisLocalPlanes);

    // 站著的部分：多一個平面
    group.planes = [...group.planes, stayPlane];
    group.cuts++;
    group.repairTimer = cfg.repairTime; // 每切一次重新計時
    group.cluster.dirty = true;
    if (group.intact) {
      group.intact = false;
      this._rebuildIntact(group.cluster);
    } else {
      this.scene.remove(group.object);
      group.materials.forEach((m) => m.dispose());
    }
    const made = this._makeObject(group, group.planes, false);
    group.object = made.object;
    group.materials = made.materials;
    this.scene.add(group.object);

    this.debris.push(debris);
    const live = this.debris.filter((d) => d.vanishing < 0);
    if (live.length > cfg.maxDebris) this._startVanish(live[0]);
    return true;
  }

  /**
   * 蒼石墜落：整棟消失（不倒下），之後照樣 repairTime 秒後修好。
   * 不可破壞的建築（公會、商店、教堂）會拒絕。
   */
  vanish(group) {
    if (!this.ready || group.indestructible || group.colliders.length === 0) return false;
    group.bounds.getCenter(_v);
    const size = group.bounds.getSize(new THREE.Vector3());
    this.dust.burst(_v.x, 0.6, _v.z, Math.max(size.x, size.z) * 0.6, 30, 1.0);
    const world = this.physics.world;
    for (const c of group.colliders) if (c.collider) world.removeCollider(c.collider, false);
    group.colliders = [];
    group.cuts = config.villageModels.maxCutsPerBuilding;
    group.repairTimer = config.building.repairTime;
    group.cluster.dirty = true;
    if (group.intact) {
      group.intact = false;
      this._rebuildIntact(group.cluster);
    } else if (group.object) {
      this.scene.remove(group.object);
      group.materials.forEach((m) => m.dispose());
      group.object = null;
      group.materials = [];
    }
    this._refreshBounds(group);
    return true;
  }

  _createDebris(group, moving, center, outward, localPlanes) {
    const cfg = config.building;
    const { RAPIER, world } = this.physics;

    // 初速度：沿切面往下滑 + 沿法線離開；角速度：往外翻倒
    _v.set(0, -1, 0).addScaledVector(outward, outward.y); // 重力在切面上的分量
    const slide = _v.lengthSq() > 1e-4 ? _v.clone().normalize() : new THREE.Vector3();
    const vel = slide.multiplyScalar(cfg.slidePush).addScaledVector(outward, cfg.outwardPush);
    const tipAxis = new THREE.Vector3(outward.x, 0, outward.z);
    if (tipAxis.lengthSq() > 1e-4) tipAxis.normalize().crossVectors(_up, tipAxis.clone()).normalize();
    const angvel = tipAxis.multiplyScalar(cfg.tipSpin);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(center.x, center.y, center.z)
        .setLinvel(vel.x, vel.y, vel.z)
        .setAngvel({ x: angvel.x, y: angvel.y, z: angvel.z })
        .setCanSleep(true),
    );
    let extent = 0.5;
    for (const c of moving) {
      const local = c.center.clone().sub(center);
      extent = Math.max(extent, Math.hypot(local.x, local.z));
      c.collider = this._createCollider(local, c.half, body, true);
    }

    // 畫面：object 跟著剛體；inner 往回平移切下當時的重心，讓世界座標幾何體對齊
    const worldPlanes = localPlanes.map((p) => p.clone());
    const made = this._makeObject(group, worldPlanes, true);
    const object = new THREE.Group();
    const inner = made.object;
    inner.position.copy(center).negate();
    object.add(inner);
    object.position.copy(center);
    this.scene.add(object);

    return {
      body,
      colliders: moving,
      object,
      inner,
      materials: made.materials,
      localPlanes,
      worldPlanes,
      pos: center.clone(),
      prevPos: center.clone(),
      quat: new THREE.Quaternion(),
      prevQuat: new THREE.Quaternion(),
      age: 0,
      settled: 0,
      vanishing: -1,
      sliding: true,
      lastVy: 0,
      impactCooldown: 0,
      extent,
      get blocks() {
        return this.colliders;
      },
    };
  }

  _emitCutDust(group, plane) {
    const d = config.dust;
    let n = 0;
    for (const c of group.colliders) {
      if (Math.abs(plane.distanceToPoint(c.center)) > Math.max(c.half.x, c.half.y, c.half.z) + 0.5) continue;
      // 噴在零件與切面最接近的位置
      plane.projectPoint(c.center, _v);
      for (let k = 0; k < 3 && n < d.maxCutParticles; k++, n++) this.dust.emit(_v.x, _v.y, _v.z, 0.6);
    }
  }

  _endSlide(d) {
    if (!d.sliding || !d.body) return;
    d.sliding = false;
    const rule = this.physics.RAPIER.CoefficientCombineRule.Average;
    for (const c of d.colliders) {
      c.collider.setFriction(config.physics.blockFriction);
      c.collider.setFrictionCombineRule(rule);
    }
  }

  _startVanish(d) {
    if (d.vanishing >= 0) return;
    d.vanishing = 0;
    this.dust.burst(d.pos.x, Math.max(d.pos.y - 0.5, 0.2), d.pos.z, d.extent, 14, 0.5);
  }

  _removeDebris(i) {
    const d = this.debris[i];
    if (d.body) this.physics.world.removeRigidBody(d.body);
    this.scene.remove(d.object);
    d.materials.forEach((m) => m.dispose());
    this.debris.splice(i, 1);
  }

  // ---------- 自動修復 ----------

  /** 被切過的建築倒數修復 */
  _updateRepairs(dt) {
    if (config.building.repairTime <= 0) return;
    for (const group of this.groups) {
      if (group.intact) continue;
      group.repairTimer -= dt;
      if (group.repairTimer <= 0) this._repair(group);
    }
  }

  /** 修好：恢復原本的碰撞體與完整外觀（併回聚落共用的 mesh） */
  _repair(group) {
    const world = this.physics.world;
    for (const c of group.colliders) if (c.collider) world.removeCollider(c.collider, false);
    group.colliders = group.original.map((o) => ({
      center: o.center.clone(),
      half: o.half.clone(),
      collider: this._createCollider(o.center, o.half, group.body),
    }));
    group.planes = [];
    group.cuts = 0;
    group.intact = true;
    if (group.object) {
      this.scene.remove(group.object);
      group.materials.forEach((m) => m.dispose());
      group.object = null;
      group.materials = [];
    }
    group.cluster.dirty = true; // 遠景投影圖要重拍
    this._rebuildIntact(group.cluster);
    this._refreshBounds(group);
    const c = group.bounds.getCenter(_v);
    const size = group.bounds.getSize(new THREE.Vector3());
    this.dust.burst(c.x, 0.4, c.z, Math.max(size.x, size.z) * 0.6, 40, 0.7);
    this.onRepair?.(c.clone());
  }

  // ---------- 更新 ----------

  fixedUpdate(dt) {
    if (!this.ready) return;
    this._updateRepairs(dt);
    if (this.debris.length === 0) return;
    const cfg = config.building;
    for (const d of this.debris) {
      d.prevPos.copy(d.pos);
      d.prevQuat.copy(d.quat);
    }
    this.physics.world.step();

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      const t = d.body.translation();
      const r = d.body.rotation();
      d.pos.set(t.x, t.y, t.z);
      d.quat.set(r.x, r.y, r.z, r.w);

      if (d.vanishing >= 0) {
        d.vanishing += dt;
        if (d.vanishing >= cfg.vanishTime) this._removeDebris(i);
        continue;
      }

      // 落地衝擊：往下的速度突然被擋住 → 揚起煙塵
      const lv = d.body.linvel();
      d.impactCooldown = Math.max(0, d.impactCooldown - dt);
      if (d.lastVy < -3 && lv.y - d.lastVy > 2.5 && d.impactCooldown === 0) {
        const n = Math.round(config.dust.impactParticles * Math.min(1, -d.lastVy / 8));
        this.dust.burst(d.pos.x, 0.3, d.pos.z, d.extent, n, 1.2);
        d.impactCooldown = 0.4;
        this.onImpact?.();
        if (d.pos.y < 2) this._endSlide(d);
      }
      d.lastVy = lv.y;
      if (d.age > cfg.slideTime) this._endSlide(d);

      const still = d.body.isSleeping() || Math.hypot(lv.x, lv.y, lv.z) < 0.15;
      d.settled = still ? d.settled + dt : 0;
      if (d.settled > cfg.settleTime || d.age > cfg.maxLifetime) this._startVanish(d);
    }
  }

  render(alpha) {
    const cfg = config.building;
    for (const d of this.debris) {
      d.object.position.lerpVectors(d.prevPos, d.pos, alpha);
      d.object.quaternion.slerpQuaternions(d.prevQuat, d.quat, alpha);
      d.object.updateMatrixWorld(true);
      for (let k = 0; k < d.localPlanes.length; k++) {
        d.worldPlanes[k].copy(d.localPlanes[k]).applyMatrix4(d.inner.matrixWorld);
      }
      if (d.vanishing >= 0) {
        const k = 1 - Math.min(d.vanishing / cfg.vanishTime, 1);
        for (const m of d.materials) m.opacity = m.userData.baseOpacity * k;
      }
    }
  }

  // ---------- 碰撞查詢 ----------

  resolveCircle(pos, radius) {
    for (const g of this.groups) {
      const o = g.obstacle;
      if (!o) continue;
      const cx = Math.max(o.minX, Math.min(pos.x, o.maxX));
      const cz = Math.max(o.minZ, Math.min(pos.z, o.maxZ));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = cx + (dx / d) * radius;
        pos.z = cz + (dz / d) * radius;
      } else {
        const pushes = [
          [o.minX - radius - pos.x, 0],
          [o.maxX + radius - pos.x, 0],
          [0, o.minZ - radius - pos.z],
          [0, o.maxZ + radius - pos.z],
        ];
        pushes.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        pos.x += pushes[0][0];
        pos.z += pushes[0][1];
      }
    }
  }

  isBlocked(x, z, margin = 1) {
    return this.groups.some((g) => {
      const o = g.obstacle;
      return o && x > o.minX - margin && x < o.maxX + margin && z > o.minZ - margin && z < o.maxZ + margin;
    });
  }
}

function volume(cs) {
  return cs.reduce((s, c) => s + c.half.x * c.half.y * c.half.z, 0);
}

/** 以碰撞體體積加權的重心 */
function weightedCentroid(cs) {
  const out = new THREE.Vector3();
  let w = 0;
  for (const c of cs) {
    const v = c.half.x * c.half.y * c.half.z;
    out.addScaledVector(c.center, v);
    w += v;
  }
  return out.divideScalar(w || 1);
}

