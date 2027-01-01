import * as THREE from 'three';
import { config } from '../config.js';
import { terrainHeight, flatMask, heightAt } from '../game/terrain.js';
import { riverAt } from '../game/waterways.js';
import { addCrater } from '../game/craters.js';
import { StoneFallFx, SWORD_TIMES } from './StoneFallFx.js';

const _v = new THREE.Vector3();
const _p = new THREE.Vector4();

/**
 * 蒼石墜落（戒指）：完成「王國之心」得到一枚，可以累積；一枚只能用一次（config.stoneFall）。
 * 使用：按戒指（或 F）進入選落點狀態，再點畫面決定巨劍落下的位置（離玩家太遠拉回 aimRange；再按一次取消）。
 * 巨劍落在那裡（特效 StoneFallFx），爆開時：
 * - 施放當下「畫面 × viewScale」範圍內（離玩家 maxDistance 內）或隕坑內的
 *   怪物（含中央大魔王；照樣給經驗金幣）、樹、石頭、城牆段、房屋全部消失（公會、商店、教堂不受影響；房屋、牆段之後照樣自動修好）
 * - 地面砸出隕坑（game/craters.js；坑會碰到村莊、商店、教堂就不凹陷；巢穴與大魔王戰場可以）；坑緣 waterReach 內有河時挖一條水道，河水沿水道流進坑裡、水位慢慢升到河的水位
 * 範圍用施放當下的鏡頭判斷（之後鏡頭跟著玩家移動也不影響）。
 */
export class StoneFall {
  constructor(game) {
    this.game = game;
    this.rings = 0; // 持有的戒指數（存檔選填欄位 rings）
    this.fx = new StoneFallFx(game.scene);
    this.cast = null; // 進行中的施放 { center, viewProj, view, player, t, landed, detonated }
    this.pools = []; // 有積水的隕坑 { crater, disk, channel, t }
    this.aiming = false; // 選落點中（下一次點畫面決定落點）
  }

  get busy() {
    return this.cast !== null;
  }

  /** 得到戒指 */
  add(n = 1) {
    this.rings += n;
  }

  /** 進入選落點狀態：回傳是否成功 */
  beginAim() {
    if (this.rings <= 0 || this.cast) return false;
    this.aiming = true;
    return true;
  }

  cancelAim() {
    this.aiming = false;
  }

  /**
   * 使用一枚，落在 point（點畫面得到的地面位置；離玩家超過 aimRange 拉回）。回傳是否成功
   * @param {THREE.Vector3} point
   */
  useAt(point) {
    const g = this.game;
    this.aiming = false;
    if (this.rings <= 0 || this.cast) return false;
    this.rings--;
    const c = config.stoneFall;
    const p = g.player.position;
    let cx = point.x;
    let cz = point.z;
    const d = Math.hypot(cx - p.x, cz - p.z);
    if (d > c.aimRange) {
      cx = p.x + ((cx - p.x) / d) * c.aimRange;
      cz = p.z + ((cz - p.z) / d) * c.aimRange;
    }
    const center = new THREE.Vector3(cx, terrainHeight(cx, cz), cz);
    g.camera.updateMatrixWorld();
    this.cast = {
      center,
      viewProj: new THREE.Matrix4().multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse),
      view: g.camera.matrixWorldInverse.clone(),
      player: p.clone(),
      t: 0,
      landed: false,
      detonated: false,
    };
    this.fx.start(center);
    g.sfx.play('stoneCall');
    g.banner.show(`${c.icon} ${c.name}`, ['巨劍從天而降——'], 'gold');
    g.saveNow();
    return true;
  }

  /** 施放當下的畫面範圍（× viewScale）內，或隕坑內 */
  _inArea(x, y, z) {
    const c = config.stoneFall;
    const k = this.cast;
    if (Math.hypot(x - k.center.x, z - k.center.z) < Math.max(c.areaRadius, c.crater.radius)) return true;
    if (Math.hypot(x - k.player.x, z - k.player.z) > c.maxDistance) return false;
    _v.set(x, y, z).applyMatrix4(k.view);
    if (_v.z > 0) return false; // 鏡頭後方
    _p.set(x, y, z, 1).applyMatrix4(k.viewProj);
    if (_p.w <= 0) return false;
    return Math.abs(_p.x / _p.w) <= c.viewScale && Math.abs(_p.y / _p.w) <= c.viewScale;
  }

  fixedUpdate(dt) {
    const k = this.cast;
    if (k) {
      k.t += dt;
      const g = this.game;
      const c = config.stoneFall;
      if (!k.landed && k.t >= StoneFallFx.gameTime(SWORD_TIMES.landing)) {
        k.landed = true;
        g.cameraFollow.addTrauma(c.landTrauma);
        g.sfx.play('impact');
      }
      if (!k.detonated && k.t >= StoneFallFx.gameTime(SWORD_TIMES.detonation)) {
        k.detonated = true;
        this._detonate();
      }
      if (k.t >= StoneFallFx.gameTime(SWORD_TIMES.duration)) this.cast = null;
    }
    this._updatePools(dt);
  }

  /** 爆開：範圍內的東西全部消失、砸出隕坑 */
  _detonate() {
    const g = this.game;
    const c = config.stoneFall;
    const k = this.cast;
    g.cameraFollow.addTrauma(c.blastTrauma);
    g.sfx.play('stoneImpact');
    // 怪物（含中央大魔王、區域魔王、任務怪物）
    let monsters = 0;
    for (const m of [...g.spawner.monsters]) {
      if (!m.alive || !this._inArea(m.position.x, m.position.y + 1, m.position.z)) continue;
      g.dust.burst(m.position.x, m.position.y + 0.5, m.position.z, 0.8 * m.size, 10, 0.8);
      g.combat.obliterate(m);
      monsters++;
    }
    // 樹、石頭
    const props = g.chunks.vanishWhere((it) => this._inArea(it.x, it.y + 1, it.z));
    for (const it of props) if (Math.random() < 0.35) g.dust.burst(it.x, it.y + 0.5, it.z, 1.2, 6, 0.6);
    for (const it of g.scenery?.vanishWhere((i) => this._inArea(i.x, heightAt(i.x, i.z) + 1, i.z)) ?? []) g.dust.burst(it.x, heightAt(it.x, it.z) + 0.5, it.z, 1.2, 8, 0.6);
    // 城牆段、房屋（公會、商店、教堂不受影響）
    for (const seg of g.walls.intactSegments) if (this._inArea(seg.x, seg.y + 1, seg.z)) g.walls.vanish(seg);
    for (const group of [...(g.buildings.standing ?? [])]) {
      group.bounds.getCenter(_v);
      if (this._inArea(_v.x, _v.y, _v.z)) g.buildings.vanish?.(group);
    }
    this._makeCrater(k.center);
    if (monsters > 0) g.banner.show(`${c.icon} ${c.name}`, [`${monsters} 隻怪物消失了`], 'gold');
  }

  /** 砸出隕坑；附近有河就挖水道、讓河水流進來 */
  _makeCrater(center) {
    const g = this.game;
    const C = config.stoneFall.crater;
    // 坑會碰到有建築的平地區（村莊、商店、教堂）就不凹陷（巢穴、大魔王戰場可以）：只凹一半會在村莊外圍挖出一圈怪溝
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i === 16 ? 0 : C.radius * (1 + C.wobble);
      if (flatMask(center.x + Math.sin(a) * rr, center.z + Math.cos(a) * rr, true) < C.flatMaskMax) return false;
    }
    const crater = addCrater(center.x, center.z, C.radius, center.y - C.depth, C.rim);
    // 找最近的河：在坑的周圍取樣
    let best = null;
    const reach = C.radius + C.waterReach;
    for (let ring = 0; ring <= 3; ring++) {
      const rr = (reach * ring) / 3;
      const n = ring === 0 ? 1 : 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const r = riverAt(center.x + Math.sin(a) * rr, center.z + Math.cos(a) * rr);
        if (!r) continue;
        const d = Math.hypot(r.px - center.x, r.pz - center.z) - r.halfWidth;
        if (d < reach && (!best || d < best.d)) best = { d, px: r.px, pz: r.pz, level: r.level, halfWidth: r.halfWidth };
      }
    }
    let extent = C.radius * (1 + C.rimWidth);
    if (best && best.level > crater.bottom + 0.3) {
      // 水道：從坑中心挖到河中心（坑裡那一段本來就比較深，不影響）
      crater.channel = { ax: center.x, az: center.z, bx: best.px, bz: best.pz, half: C.channelHalfWidth, bottom: best.level - C.channelBelow };
      crater.pool = { level: best.level - 0.04, now: -1e9, channelFull: false };
      extent = Math.max(extent, Math.hypot(best.px - center.x, best.pz - center.z) + C.channelHalfWidth * 2);
      this._addPool(crater, best.halfWidth);
    }
    g.chunks.refreshTerrain(center.x, center.z, extent + 2);
    g.waterways.rebuildRoads();
    return true;
  }

  /** 積水：坑裡一片圓形水面＋水道一條，材質沿用河水 */
  _addPool(crater, riverHalfWidth) {
    const g = this.game;
    const C = config.stoneFall.crater;
    const mat = g.waterways.water.material;
    const disk = new THREE.Mesh(new THREE.CircleGeometry(crater.r * (1 + C.rimWidth), 48).rotateX(-Math.PI / 2), mat);
    disk.position.set(crater.x, crater.bottom, crater.z);
    disk.visible = false;
    disk.renderOrder = 1;
    const ch = crater.channel;
    // 水面只畫在河岸到坑緣之間（和河水、坑裡的水面重疊會變成兩層半透明）
    const full = Math.hypot(ch.bx - ch.ax, ch.bz - ch.az);
    const start = riverHalfWidth + 0.8;
    const len = Math.max(0.5, full - start - crater.r);
    const ux = (ch.ax - ch.bx) / full;
    const uz = (ch.az - ch.bz) / full;
    const geo = new THREE.PlaneGeometry(ch.half * 4, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5); // 長度方向 -z，之後依流進來的進度縮放
    const channel = new THREE.Mesh(geo, mat);
    channel.position.set(ch.bx + ux * start, crater.pool.level, ch.bz + uz * start); // 從河岸長向坑
    channel.rotation.y = Math.atan2(-ux, -uz);
    channel.scale.set(1, 1, 0.001);
    channel.renderOrder = 1;
    g.scene.add(disk, channel);
    this.pools.push({ crater, disk, channel, len, t: 0 });
    g.sfx.play('flood');
  }

  _updatePools(dt) {
    const C = config.stoneFall.crater;
    for (const p of this.pools) {
      if (p.t >= C.channelTime + C.fillTime) continue;
      p.t += dt;
      const pool = p.crater.pool;
      // 先沿水道流過來，再把坑填滿
      const flow = Math.min(1, p.t / C.channelTime);
      p.channel.scale.z = Math.max(0.001, flow * p.len);
      if (flow >= 1) pool.channelFull = true;
      const fill = Math.min(1, Math.max(0, (p.t - C.channelTime) / C.fillTime));
      if (fill > 0) {
        const e = 1 - (1 - fill) * (1 - fill);
        pool.now = p.crater.bottom + (pool.level - p.crater.bottom) * e;
        p.disk.position.y = pool.now;
        p.disk.visible = true;
      }
    }
  }

  render(dt) {
    this.fx.update(dt, this.game.camera);
  }

  /** 倒下醒來、重新開始：放到一半的特效收起來（地形與積水保留） */
  reset() {
    this.cast = null;
    this.aiming = false;
    this.fx.stop();
  }
}
