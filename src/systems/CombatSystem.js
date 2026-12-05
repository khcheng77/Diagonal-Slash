import * as THREE from 'three';
import { config } from '../config.js';
import { segmentIntersectsRect, projectBoxToScreen } from '../utils/screenMath.js';

const _corner = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();
const _center = new THREE.Vector3();

// 切割平面離怪物中心最多多遠（公尺）：確保一定把怪物切成兩塊
const MAX_CUT_OFFSET = 0.2;
const _base = new THREE.Vector3();
const _pt = new THREE.Vector3();

/**
 * 斬擊判定與擊殺處理。
 * - 把滑動軌跡視為螢幕空間線段，與怪物投影後的包圍盒（再外擴 hitPadding）做相交
 * - 每一筆劃有長度上限、命中目標數上限，同一隻怪一筆劃只會被砍一次
 * - 擊殺時用「鏡頭位置 + 螢幕上的斬擊線」決定切割平面，切面看起來就和刀光重合
 * - 建築：等級足夠時，斬擊線碰到建築的投影範圍就用同樣的平面把它切開（不佔連砍數）
 * - 樹木：斬擊線碰到附近樹木的投影範圍就砍倒（另有每筆劃上限，不佔怪物連砍數）
 * - 斬擊只打得到玩家周圍 reach 公尺內的目標（隨等級變大，見 Progression.slashStats）
 * - 村莊的圍欄／城牆：斬擊線碰到附近牆段的投影範圍就砍斷，出現缺口（城牆要等級夠）
 */
export class CombatSystem {
  constructor({
    camera,
    slashInput,
    spawner,
    slices,
    player,
    progression,
    buildings,
    projectiles,
    chunks,
    walls,
    onTreeCut,
    onWallCut,
    onSwing,
    onHit,
    onKill,
    onDeflect,
    onBuildingCut,
    onBuildingTooLow,
  }) {
    this.camera = camera;
    this.slashInput = slashInput;
    this.spawner = spawner;
    this.slices = slices;
    this.player = player;
    this.progression = progression;
    this.projectiles = projectiles;
    this.chunks = chunks;
    this.walls = walls;
    this.onWallCut = onWallCut; // (segment) => void
    this.onTreeCut = onTreeCut; // (entry, plane, matrix) => void
    this._trees = null; // 這一幀的樹木候選（有斬擊時才計算）
    this.onSwing = onSwing; // () => void：一筆劃第一次有效揮動
    this.onSlashFx = null; // (x0, y0, x1, y1) => void：射出斬擊特效（Game 注入）
    this.onDeflect = onDeflect; // (pos) => void：斬落箭矢
    this.onHit = onHit; // (killed: boolean, monster) => void
    this.onKill = onKill; // (monster) => void
    this.buildings = buildings;
    this.onBuildingCut = onBuildingCut;
    this.onBuildingTooLow = onBuildingTooLow;
    this.strokes = new Map(); // strokeId -> { length, targets, hit:Set }
    this.kills = 0;
    this._rects = new Map();
  }

  /** 目前等級的斬擊數值，長度換算成 CSS px。 */
  getSlashStats() {
    const stats = this.progression.slashStats();
    stats.maxLength *= Math.min(window.innerWidth, window.innerHeight);
    stats.damage *= this.damageMultiplier(); // 同伴（勇者）光環等加成
    return stats;
  }

  /** 玩家斬擊傷害的額外倍率（由 Game 注入，例如勇者光環） */
  damageMultiplier() {
    return 1;
  }

  /** 在 renderer.render 之後呼叫：此時鏡頭與怪物的矩陣都是這一幀的。 */
  update() {
    const segments = this.slashInput.consumeSegments();
    if (segments.length === 0) return;
    const stats = this.getSlashStats();
    this._rects.clear();
    this._trees = null;

    for (const seg of segments) {
      if (seg.ended) {
        const done = this.strokes.get(seg.strokeId);
        // 很短的有效斬擊：放開時才射出斬擊特效
        if (done?.swung && !done.launched) this.onSlashFx?.(done.sx, done.sy, done.ex, done.ey);
        this.strokes.delete(seg.strokeId);
        continue;
      }
      let stroke = this.strokes.get(seg.strokeId);
      if (!stroke) {
        stroke = { length: 0, valid: 0, targets: 0, trees: 0, walls: 0, hit: new Set(), warned: false, swung: false, launched: false };
        this.strokes.set(seg.strokeId, stroke);
      }
      if (stroke.length >= stats.maxLength || seg.speed < stats.minSpeed) {
        seg.point.weak = true; // 超過有效長度或太慢：不算數
        if (stroke.length < stats.maxLength) stroke.length += seg.length;
        continue;
      }
      stroke.length += seg.length;
      if (!stroke.swung) {
        stroke.swung = true;
        stroke.sx = seg.x0;
        stroke.sy = seg.y0;
        this.onSwing?.();
      }
      // 斬擊特效：有效揮動 launchPx 之後沿筆劃方向射出（一筆劃一次）
      stroke.valid += seg.length;
      stroke.ex = seg.x1;
      stroke.ey = seg.y1;
      if (!stroke.launched && stroke.valid >= config.slashFx.launchPx) {
        stroke.launched = true;
        this.onSlashFx?.(stroke.sx, stroke.sy, stroke.ex, stroke.ey);
      }

      this._slashProjectiles(seg, stats.reach);

      const p0 = this.player.position;
      for (const monster of [...this.spawner.monsters]) {
        if (stroke.targets >= stats.maxTargets) break;
        if (stroke.hit.has(monster)) continue;
        // 斬擊範圍：只砍得到身邊的怪物
        const reach = stats.reach + config.monster.radius * monster.size;
        if (Math.hypot(monster.position.x - p0.x, monster.position.z - p0.z) > reach) continue;
        const r = this._screenRect(monster);
        if (!r) continue;
        const p = stats.padding;
        if (!segmentIntersectsRect(seg.x0, seg.y0, seg.x1, seg.y1, r[0] - p, r[1] - p, r[2] + p, r[3] + p)) continue;

        stroke.hit.add(monster);
        stroke.targets++;
        this._strike(monster, seg, stats.damage);
      }

      this._slashBuildings(stroke, seg, stats);
      this._slashTrees(stroke, seg, stats.reach);
      this._slashWalls(stroke, seg, stats.reach);
    }
  }

  /** 砍村莊的圍欄／城牆：每段一筆劃只算一次，城牆等級不夠時提示砍不動 */
  _slashWalls(stroke, seg, reach = this.progression.slashStats().reach) {
    if (!this.walls) return;
    const cfg = config.walls;
    const p = this.player.position;
    for (const ws of this.walls.segmentsNear(p.x, p.z, Math.min(cfg.cutRange, reach + 2))) {
      if (stroke.walls >= cfg.maxPerStroke) return;
      if (stroke.hit.has(ws)) continue;
      const box = this.walls.geometryOf(ws).boundingBox;
      const r = projectBoxToScreen(box, ws.matrix, this.camera, _corner);
      if (!r || !segmentIntersectsRect(seg.x0, seg.y0, seg.x1, seg.y1, r[0], r[1], r[2], r[3])) continue;
      stroke.hit.add(ws);
      if (this.progression.level < this.walls.cutMinLevel(ws)) {
        if (!stroke.warned) this.onBuildingTooLow?.();
        stroke.warned = true;
        continue;
      }
      const plane = this._wallCutPlane(seg, ws, box);
      if (!plane) continue;
      stroke.walls++;
      if (this.walls.cut(ws, plane, p)) this.onWallCut?.(ws);
    }
  }

  /** 牆段的切割平面：同樹，橫砍時把切口壓在牆的下半部（斷口要低，看得出缺口） */
  _wallCutPlane(seg, ws, box) {
    const plane = this._screenLinePlane(seg);
    if (!plane) return null;
    const height = box.max.y;
    _base.setFromMatrixPosition(ws.matrix);
    const n = plane.normal;
    if (Math.abs(n.y) >= config.trees.splitThreshold) {
      const h = THREE.MathUtils.clamp(-plane.distanceToPoint(_base) / n.y, height * 0.12, height * 0.4);
      _pt.copy(_base).y += h;
      plane.constant = -n.dot(_pt);
    } else {
      _pt.copy(_base).y += height * 0.5;
      const d = plane.distanceToPoint(_pt);
      plane.constant -= d - THREE.MathUtils.clamp(d, -0.3, 0.3);
    }
    return plane;
  }

  /** 玩家附近樹木的螢幕投影（每幀最多算一次） */
  _treeCandidates(reach = this.progression.slashStats().reach) {
    if (this._trees) return this._trees;
    const p = this.player.position;
    this._trees = this.chunks.treesNear(p.x, p.z, Math.min(config.trees.cutRange, reach + 1)).map((entry) => {
      const matrix = this.chunks.instanceMatrix(entry.item, false);
      const box = this.chunks.treeGeometry(entry.kind).boundingBox;
      return { entry, matrix, rect: projectBoxToScreen(box, matrix, this.camera, _corner) };
    });
    return this._trees;
  }

  _slashTrees(stroke, seg, reach = this.progression.slashStats().reach) {
    if (!this.chunks || this.progression.level < config.trees.cutMinLevel) return;
    for (const t of this._treeCandidates(reach)) {
      if (stroke.trees >= config.trees.maxPerStroke) return;
      if (t.cut || !t.rect || stroke.hit.has(t.entry.item)) continue;
      const r = t.rect;
      if (!segmentIntersectsRect(seg.x0, seg.y0, seg.x1, seg.y1, r[0], r[1], r[2], r[3])) continue;
      const plane = this._treeCutPlane(seg, t);
      if (!plane) continue;
      stroke.hit.add(t.entry.item);
      stroke.trees++;
      t.cut = true;
      this.onTreeCut?.(t.entry, plane, t.matrix);
    }
  }

  /**
   * 樹的切割平面：以斬擊線平面為準，再修正到一定切得到樹幹。
   * - 橫砍：讓平面與樹幹中心線的交點落在樹高的合理範圍內
   * - 直劈：讓平面離樹幹中心線不超過 maxCutOffset
   */
  _treeCutPlane(seg, t) {
    const plane = this._screenLinePlane(seg);
    if (!plane) return null;
    const cfg = config.trees;
    const box = this.chunks.treeGeometry(t.entry.kind).boundingBox;
    const height = box.max.y * t.entry.item.scale;
    _base.setFromMatrixPosition(t.matrix);
    const n = plane.normal;
    if (Math.abs(n.y) >= cfg.splitThreshold) {
      const h = THREE.MathUtils.clamp(-plane.distanceToPoint(_base) / n.y, height * 0.12, height * 0.8);
      _pt.copy(_base).y += h;
      plane.constant = -n.dot(_pt);
    } else {
      _pt.copy(_base).y += height * 0.5;
      const d = plane.distanceToPoint(_pt);
      plane.constant -= d - THREE.MathUtils.clamp(d, -cfg.maxCutOffset, cfg.maxCutOffset);
    }
    return plane;
  }

  /** 斬落飛行中的箭（不佔連砍數） */
  _slashProjectiles(seg, reach = this.progression.slashStats().reach) {
    if (!this.projectiles) return;
    const pad = config.projectile.slashPadding;
    const p = this.player.position;
    for (const it of this.projectiles.active) {
      if (Math.hypot(it.pos.x - p.x, it.pos.z - p.z) > reach + 1) continue; // 只斬得落身邊的箭
      _corner.copy(it.pos).project(this.camera);
      if (_corner.z > 1) continue;
      const x = ((_corner.x + 1) / 2) * window.innerWidth;
      const y = ((1 - _corner.y) / 2) * window.innerHeight;
      if (segmentIntersectsRect(seg.x0, seg.y0, seg.x1, seg.y1, x - pad, y - pad, x + pad, y + pad)) {
        this.onDeflect?.(this.projectiles.kill(it).clone());
      }
    }
  }

  _slashBuildings(stroke, seg, stats) {
    if (!this.buildings) return;
    const canCut = this.progression.level >= config.building.cutMinLevel;
    const p = this.player.position;
    for (const group of this.buildings.standing) {
      if (stroke.hit.has(group)) continue;
      // 斬擊範圍：玩家到建築外框（XZ）的距離
      const b = group.bounds;
      const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x);
      const dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
      if (Math.hypot(dx, dz) > stats.reach) continue;
      const r = projectBoxToScreen(group.bounds, null, this.camera, _corner);
      if (!r) continue;
      if (!segmentIntersectsRect(seg.x0, seg.y0, seg.x1, seg.y1, r[0], r[1], r[2], r[3])) continue;
      stroke.hit.add(group);
      if (!canCut) {
        if (!stroke.warned) this.onBuildingTooLow?.();
        stroke.warned = true;
        continue;
      }
      if (!this.buildings.ready) continue; // 物理引擎還在載入
      const plane = this._screenLinePlane(seg);
      if (plane && this.buildings.cut(group, plane)) this.onBuildingCut?.(group);
    }
  }

  _strike(monster, seg, damage) {
    this.onDamage?.(Math.min(damage, Math.max(monster.hp, 0))); // 累積怒氣（不算溢出的傷害）
    const killed = monster.hit(damage, this.player.position.x, this.player.position.z);
    if (killed) this._kill(monster, this._cutPlane(seg, monster));
    this.onHit?.(killed, monster);
  }

  /** 怪物死亡：切成兩半、移除、計數、通知（玩家與同伴共用） */
  _kill(monster, plane) {
    if (plane) {
      if (monster.anim) this.slices.sliceAnimated(monster.anim, monster.velocity, plane, monster.elite ? monster.material.color : null);
      else this.slices.slice(monster.mesh, plane, monster.velocity, monster.material.color);
    }
    this.spawner.remove(monster);
    this.kills++;
    this.onKill?.(monster);
  }

  /**
   * 同伴造成的傷害（不觸發命中停頓）。死亡時沿給定法線、穿過怪物中心的平面切開。
   * @param {THREE.Vector3} from 攻擊來源（決定擊退方向）
   * @param {THREE.Vector3} cutNormal 切割平面法線（單位向量）
   * @returns {boolean} 是否殺死
   */
  damageMonster(monster, damage, from, cutNormal) {
    if (!monster.alive) return false;
    const killed = monster.hit(damage, from.x, from.z);
    if (killed) {
      monster.mesh.updateMatrixWorld(true);
      monster.localBox.getCenter(_center).applyMatrix4(monster.mesh.matrixWorld);
      this._kill(monster, new THREE.Plane().setFromNormalAndCoplanarPoint(cutNormal, _center));
    }
    this.onAllyHit?.(killed, monster);
    return killed;
  }

  /** 怪物包圍盒投影到螢幕的矩形 [minX, minY, maxX, maxY]（CSS px）；在鏡頭後方則回傳 null。 */
  _screenRect(monster) {
    if (this._rects.has(monster)) return this._rects.get(monster);
    const mesh = monster.mesh;
    const rect = projectBoxToScreen(monster.localBox, mesh.matrixWorld, this.camera, _corner);
    this._rects.set(monster, rect);
    return rect;
  }

  /** 怪物用的切割平面：斬擊線平面，並平移到靠近怪物中心確保切得開。 */
  _cutPlane(seg, monster) {
    const plane = this._screenLinePlane(seg);
    if (!plane) return null;
    // 斬擊線可能只擦過外擴的判定框而沒碰到模型：把平面平移到離中心不超過 MAX_CUT_OFFSET
    monster.localBox.getCenter(_center).applyMatrix4(monster.mesh.matrixWorld);
    const d = plane.distanceToPoint(_center);
    const target = THREE.MathUtils.clamp(d, -MAX_CUT_OFFSET, MAX_CUT_OFFSET);
    plane.constant -= d - target;
    return plane;
  }

  /** 由螢幕上的斬擊方向建立世界座標平面：通過鏡頭位置與斬擊線（與刀光重合）。 */
  _screenLinePlane(seg) {
    const dx = seg.x1 - seg.x0;
    const dy = seg.y1 - seg.y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return null;
    // 以線段中點為中心延伸成較長的線，避免數值誤差
    const cx = (seg.x0 + seg.x1) / 2;
    const cy = (seg.y0 + seg.y1) / 2;
    const ux = (dx / len) * 100;
    const uy = (dy / len) * 100;
    this._screenToWorld(cx - ux, cy - uy, _a);
    this._screenToWorld(cx + ux, cy + uy, _b);
    const eye = this.camera.position;
    _a.sub(eye);
    _b.sub(eye);
    _n.crossVectors(_a, _b).normalize();
    if (_n.lengthSq() < 0.5) return null;
    return new THREE.Plane().setFromNormalAndCoplanarPoint(_n, eye);
  }

  _screenToWorld(x, y, out) {
    out.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1, 0.5);
    return out.unproject(this.camera);
  }
}
