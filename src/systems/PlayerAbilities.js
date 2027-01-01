import * as THREE from 'three';
import { config } from '../config.js';
import { projectBoxToScreen } from '../utils/screenMath.js';
import { heightAt } from '../game/terrain.js';
import { PlayerShots } from './PlayerShots.js';
import { LightningEffects } from './LightningEffects.js';
import { LightRain } from './LightRain.js';
import { FlameSheetFx } from './FlameSheetFx.js';
import { RageRendFx } from './RageRendFx.js';
import { WaterBoltFx } from './WaterBoltFx.js';

const _corner = new THREE.Vector3();
const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _n = new THREE.Vector3();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _ndc = new THREE.Vector2();
const _ray = new THREE.Raycaster();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * 攻擊方式（斬擊／魔法／弓箭三選一，mode）與斬擊以外的攻擊：
 * - 斬擊：由 CombatSystem 處理（只有 mode 為 'slash' 時才判定）
 * - 雷電（mode 'magic'）：點畫面上的怪物劈出閃電（雷電、火、水、光箭都要先在商店買戒指，能力依戒指等級：ringStats）
 * - 火（'fire'）：往點的方向噴出火焰，射程內、扇形（fireStats().arc）裡的敵人都受傷；越遠越晚燒到
 * - 水（'water'）：按住畫面時身邊有水球繞圈；附近有敵人就一顆顆自動追蹤射出（waterStats）
 * - 自動（'auto'）：不用碰螢幕——水球一直繞圈、遇敵追蹤射出；弓箭、雷電、火、光箭冷卻一好就往面向（前進）方向自動施放（config.autoFire）
 * - 光箭：點畫面（地面或怪物），天上降下一陣光箭落在那裡（LightRain，lightRainStats）
 * - 弓箭：點畫面就連發 bowStats().arrows 支（依序射出），連發結束後冷卻；點到的怪物先射，牠倒了射附近的敵人；點地面就往那個方向射
 * - 爆氣（按鈕／R 鍵）：玩家造成的傷害累積成怒氣，滿了才能用；
 *   畫面上的每個敵人受到 power × refDistance ÷ max(距離, minDistance) 的傷害
 * 另外畫出斬擊範圍的光圈（斬擊中才顯示）與爆氣的衝擊波。
 * 與等級有關的數值一律由 Progression 換算。
 */
export class PlayerAbilities {
  constructor({ scene, camera, player, spawner, combat, progression, sfx, dust, cameraFollow, hitStop, banner, slashInput }) {
    Object.assign(this, { scene, camera, player, spawner, combat, progression, sfx, dust, cameraFollow, hitStop, banner, slashInput });
    this.shots = new PlayerShots(scene);
    this.lightning = new LightningEffects(scene, camera);
    this.flames = new FlameSheetFx(scene); // 火魔法：一整片扇形火海
    this.rend = new RageRendFx(scene); // 爆氣的斬痕（試作）
    this.waterBolts = new WaterBoltFx(scene); // 水魔法射出的水彈（00GameDevs Flame Magic Bolt，改成水的顏色）
    /** @type {import('./ShotEffects.js').ShotEffects | null} 箭的特效（Game 注入） */
    this.vfx = null;
    /** @type {(ax:number, az:number, bx:number, bz:number) => boolean} 攻擊是否被牆擋住（Game 注入） */
    this.attackBlocked = () => false;
    this.mode = config.weapons.default; // 'slash' | 'magic' | 'fire' | 'water' | 'light' | 'bow' | 'auto'
    this.bowCooldown = 0;
    this.magicCooldown = 0;
    // 魔戒等級（config.magicRings）：0 = 還沒買戒指（不能用），寶石一次升一級；存檔選填欄位 magicRings
    this.ringLevels = Object.fromEntries(config.magicRings.list.map((d) => [d.id, 0]));
    this.rainCooldown = 0; // 光箭的冷卻
    this.fireCooldown = 0;
    this._fireHits = []; // 火焰推進中、還沒燒到的敵人 { m, t, damage, from }
    this.orbs = []; // 水球（繞圈中） { slot, born }
    this._orbAngle = 0;
    this._orbTimer = 0;
    this._waterFireTimer = 0;
    this._waterHeld = false; // 這一幀有沒有按住畫面（水魔法）
    this.rage = 0;
    this.rain = new LightRain({
      scene,
      monsters: () => this.spawner.monsters,
      hit: (m, damage, from, normal) => {
        this.addRage(Math.min(damage, Math.max(m.hp, 0)));
        this.combat.damageMonster(m, damage, from, normal);
      },
      sfx,
      dust,
      cameraFollow,
    });
    this._rageAnnounced = false;
    /** 傷害（斬擊、弓箭、魔法）造成時呼叫，用來累積怒氣 */
    this.onDamage = (amount) => this.addRage(amount);

    // 斬擊範圍光圈（半徑 1，依 reach 縮放）
    const ring = new THREE.RingGeometry(0.96, 1, 64);
    ring.rotateX(-Math.PI / 2);
    this.reachRing = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ color: config.slash.reachRingColor, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.reachRing.renderOrder = 1;
    this.reachRing.visible = false;
    scene.add(this.reachRing);
    this._ringAlpha = 0;

    // 爆氣衝擊波
    const wave = new THREE.RingGeometry(0.85, 1, 64);
    wave.rotateX(-Math.PI / 2);
    this.wave = new THREE.Mesh(
      wave,
      new THREE.MeshBasicMaterial({ color: config.rage.ringColor, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.wave.visible = false;
    this.wave.renderOrder = 2;
    scene.add(this.wave);
    this._waveR = -1;
  }

  // ---------- 怒氣 ----------

  get rageRequired() {
    return this.progression.rageStats().required;
  }

  get rageReady() {
    return this.rage >= this.rageRequired;
  }

  addRage(amount) {
    if (!(amount > 0)) return;
    const wasReady = this.rageReady;
    this.rage = Math.min(this.rageRequired, this.rage + amount);
    if (!wasReady && this.rageReady && !this._rageAnnounced) {
      this._rageAnnounced = true;
      this.banner.show('怒氣已滿！', [`按下「爆氣」${matchMedia('(pointer: fine)').matches ? '（R 鍵）' : ''}，周圍的敵人越近傷害越大`]);
    }
  }

  /** 爆氣的範圍：和火魔法的射程一樣（斬擊範圍 × config.fire.rangeFactor，看玩家等級） */
  get rageRange() {
    return this.progression.fireStats().range;
  }

  /** 爆氣：範圍（rageRange）內的敵人依距離成反比受到傷害 */
  burst() {
    if (!this.rageReady || this.player.dead || this.suspended) return false;
    const r = config.rage;
    const power = this.progression.rageStats().power;
    const range = this.rageRange;
    const p = this.player.position;
    let hits = 0;
    for (const m of [...this.spawner.monsters]) {
      if (!m.alive) continue;
      const d = Math.hypot(m.position.x - p.x, m.position.z - p.z);
      if (d > range + m.size * 0.4) continue;
      const dmg = (power * r.refDistance) / Math.max(d, r.minDistance);
      // 從玩家往外的方向，切面是直立、垂直於這個方向的平面（像被衝擊波由內往外劈開）
      _n.set(m.position.x - p.x, 0, m.position.z - p.z);
      if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
      _n.normalize().cross(UP).normalize();
      this.combat.damageMonster(m, dmg, p, _n.clone());
      hits++;
    }
    this._toppleStructures(power, range);
    this.rage = 0;
    this.hitStop.trigger(r.hitStop);
    this.cameraFollow.addTrauma(r.trauma);
    this.dust.burst(p.x, p.y + 0.3, p.z, 3, 50, 1.6);
    this.sfx.play('slam');
    this.sfx.play('roar');
    this._waveR = 0.5;
    this._waveMax = range;
    this.rend.play(p, range);
    this.onBurst?.(hits);
    return true;
  }

  /**
   * 爆氣震倒建築：圍欄、城牆段、房屋各自受到 power × refDistance ÷ 距離 的震力，
   * 超過門檻（config.rage.topple）就從下半部斷開、上半部往遠離玩家的方向倒下。
   * 修繕費與音效由 onWallToppled／onBuildingToppled（Game）處理。
   */
  _toppleStructures(power, range) {
    const r = config.rage;
    const t = r.topple;
    const p = this.player.position;
    // 超出爆氣範圍的不受力
    const force = (d) => (d > range ? 0 : (power * r.refDistance) / Math.max(d, r.minDistance));
    // 牆段（圍欄、城牆）
    if (this.walls) {
      const segs = [];
      for (const ring of this.walls.rings) {
        const maxD = Math.min(range, (power * r.refDistance) / t[ring.kind]);
        if (Math.abs(Math.hypot(p.x - ring.cx, p.z - ring.cz) - ring.R) > maxD) continue;
        for (const seg of ring.segments) {
          if (seg.gate || seg.broken) continue;
          const d = Math.hypot(seg.x - p.x, seg.z - p.z);
          if (force(d) >= t[ring.kind]) segs.push({ seg, d });
        }
      }
      segs.sort((a, b) => a.d - b.d);
      for (const { seg } of segs.slice(0, t.maxSegments)) {
        const h = seg.ring.cfg.height;
        const plane = this._topplePlane(seg.x, seg.y + h * t.height, seg.z);
        if (this.walls.cut(seg, plane, p)) this.onWallToppled?.(seg);
      }
    }
    // 房屋
    if (this.buildings?.ready) {
      const list = [];
      for (const g of this.buildings.standing) {
        const b = g.bounds;
        const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x);
        const dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
        const d = Math.hypot(dx, dz);
        if (force(d) >= t.building) list.push({ g, d });
      }
      list.sort((a, b) => a.d - b.d);
      for (const { g } of list.slice(0, t.maxBuildings)) {
        const b = g.bounds;
        const c = b.getCenter(new THREE.Vector3());
        const plane = this._topplePlane(c.x, b.min.y + (b.max.y - b.min.y) * t.height, c.z);
        if (this.buildings.cut(g, plane)) this.onBuildingToppled?.(g);
      }
    }
  }

  /** 震倒用的切面：通過 (x, y, z)，法線朝上並往遠離玩家的方向傾斜（上半部往外滑倒） */
  _topplePlane(x, y, z) {
    const p = this.player.position;
    _n.set(x - p.x, 0, z - p.z);
    if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
    _n.normalize().multiplyScalar(config.rage.topple.tilt).add(UP).normalize();
    return new THREE.Plane().setFromNormalAndCoplanarPoint(_n.clone(), new THREE.Vector3(x, y, z));
  }

  _onScreen(m) {
    m.mesh.updateMatrixWorld(true);
    m.localBox.getCenter(_v).applyMatrix4(m.mesh.matrixWorld).project(this.camera);
    return _v.z < 1 && Math.abs(_v.x) <= 1 && Math.abs(_v.y) <= 1;
  }

  // ---------- 攻擊方式 ----------

  /** 有沒有這個魔法的戒指（不是魔戒的攻擊方式一律 true） */
  owns(id) {
    return !(id in this.ringLevels) || this.ringLevels[id] > 0;
  }

  /** 計算能力用的等級（還沒有戒指也當 Lv1，給介面顯示） */
  ringLevel(id) {
    return Math.max(1, this.ringLevels[id] ?? 1);
  }

  /** 這個魔法的能力（依戒指等級） */
  ringStats(id) {
    return this.progression.ringStats(id, this.ringLevel(id));
  }

  setMode(mode) {
    if (!config.weapons.list.some((w) => w.id === mode) || mode === this.mode) return false;
    if (!this.owns(mode)) return false; // 魔法要先在商店買戒指
    this.mode = mode;
    this.slashInput.slashEnabled = mode === 'slash';
    return true;
  }

  /**
   * 魔法／弓箭的輸入（斬擊模式下不處理）：
   * presses 是這一幀剛按下的位置（按下就射，快速輕點也不會漏掉），
   * held 是按住中的位置（冷卻一好就再射一次＝連發）
   */
  handlePointer(presses, held) {
    // 水：按住畫面時水球繞圈、遇敵自動射出；自動模式不看畫面輸入
    this._waterHeld = this.mode === 'water' && (presses.length > 0 || held.length > 0);
    if (this.mode === 'slash' || this.mode === 'water' || this.mode === 'auto') return;
    this.handleTaps(presses);
    if (presses.length === 0) this.handleTaps(held);
  }

  /** 在某些螢幕位置施放魔法或射箭（冷卻中就跳過） */
  handleTaps(taps) {
    for (const tap of taps) {
      if (this.mode === 'magic') {
        if (this.magicCooldown > 0) return;
        const m = this._monsterAt(tap.x, tap.y) ?? this._nearestOnScreen(tap.x, tap.y, config.magic.tapAssist);
        if (m) this.castMagic(m);
      } else if (this.mode === 'fire') {
        if (this.fireCooldown > 0) return;
        this.castFire(this._groundPoint(tap.x, tap.y));
      } else if (this.mode === 'light') {
        // 光箭：點在怪物身上就落在牠周圍，否則落在點到的地面
        if (this.rainCooldown > 0) return;
        const m = this._monsterAt(tap.x, tap.y);
        const point = m ? m.position.clone() : this._groundPoint(tap.x, tap.y);
        if (point) this.castLightRain(point);
      } else if (this.mode === 'bow') {
        if (this.bowCooldown > 0) return;
        const m = this._monsterAt(tap.x, tap.y) ?? this._nearestOnScreen(tap.x, tap.y, config.magic.tapAssist);
        this.fireBow(m ? { monster: m } : { point: this._groundPoint(tap.x, tap.y) });
      }
    }
  }

  // ---------- 弓箭 ----------

  /**
   * 弓箭連發：一次按下會依序射出 bowStats().arrows 支箭（每支間隔 burstInterval 秒），
   * 連發結束後才開始冷卻 bowStats().cooldown。
   * @param {{monster?: object, point?: THREE.Vector3|null}} aim 點到的怪物（先射牠，牠倒了就射附近的敵人），或點到的地面位置
   */
  fireBow(aim = {}) {
    if (this.bowCooldown > 0 || this._burst || this.player.dead) return false;
    const stats = this.progression.bowStats();
    const p = this.player.position;
    if (!aim.monster && aim.point) this.player.yaw = Math.atan2(aim.point.x - p.x, aim.point.z - p.z);
    this._burst = {
      left: stats.arrows,
      index: 0,
      timer: 0, // 第一支馬上射
      monster: aim.monster ?? null,
      center: (aim.monster?.position ?? aim.point ?? null)?.clone() ?? null,
      yaw: this.player.yaw,
    };
    this.bowCooldown = stats.cooldown; // 連發中按鈕顯示冷卻中、也不能再開新的一輪
    this.player.playAttack();
    return true;
  }

  /** 連發中：時間到就射下一支（固定步長） */
  _updateBurst(dt) {
    const b = this._burst;
    if (!b) return;
    if (this.suspended) {
      this._burst = null; // 上了海盜船：剩下的連發取消
      return;
    }
    b.timer -= dt;
    if (b.timer > 0) return;
    if (this.player.dead) {
      this._burst = null;
      return;
    }
    const stats = this.progression.bowStats();
    const p = this.player.position;
    // 目標：點到的怪物還活著就射牠；不然射點的位置附近、範圍內最近的敵人；都沒有就往原本的方向射
    let target = b.monster?.alive ? b.monster : null;
    if (!target && b.center) {
      let best = config.bow.targetRadius;
      for (const m of this.spawner.monsters) {
        if (!m.alive || m.rising || Math.hypot(m.position.x - p.x, m.position.z - p.z) > stats.range) continue;
        const d = Math.hypot(m.position.x - b.center.x, m.position.z - b.center.z);
        if (d < best) {
          best = d;
          target = m;
        }
      }
    }
    _from.set(p.x, p.y + 1.35, p.z);
    if (target) {
      _dir.set(target.position.x - p.x, target.position.y + target.size - _from.y + 0.2, target.position.z - p.z);
      this._face(target);
    } else {
      // 沒有目標：往原本的方向射，左右輕微交錯
      _dir.set(Math.sin(b.yaw), 0.05, Math.cos(b.yaw)).applyAxisAngle(UP, (b.index % 2 ? 1 : -1) * Math.ceil(b.index / 2) * config.bow.fanSpread * 0.5);
    }
    this.shots.fire('arrow', _from, _dir, target, stats.damage);
    this.vfx?.burst('arrowLaunch', _from); // 每支箭拉弓的閃光
    this.sfx.play('bow');
    b.index++;
    b.left--;
    b.timer = config.bow.burstInterval;
    if (b.left <= 0) {
      this._burst = null;
      this.bowCooldown = stats.cooldown; // 連發結束後才開始冷卻
    }
  }

  // ---------- 魔法 ----------

  /** 點到的怪物：投影框外擴 tapPadding，取離點最近的 */
  _monsterAt(x, y) {
    const pad = config.magic.tapPadding;
    let best = null;
    let bestD = Infinity;
    for (const m of this.spawner.monsters) {
      if (!m.alive) continue;
      m.mesh.updateMatrixWorld(true);
      const r = projectBoxToScreen(m.localBox, m.mesh.matrixWorld, this.camera, _corner);
      if (!r || x < r[0] - pad || x > r[2] + pad || y < r[1] - pad || y > r[3] + pad) continue;
      const d = Math.hypot(x - (r[0] + r[2]) / 2, y - (r[1] + r[3]) / 2);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  /** 沒點中時的輔助瞄準：離點擊位置 maxPx 內、畫面上最近的怪物 */
  _nearestOnScreen(x, y, maxPx) {
    let best = null;
    let bestD = maxPx;
    for (const m of this.spawner.monsters) {
      if (!m.alive || m.rising) continue;
      m.mesh.updateMatrixWorld(true);
      m.localBox.getCenter(_v).applyMatrix4(m.mesh.matrixWorld).project(this.camera);
      if (_v.z > 1) continue;
      const sx = ((_v.x + 1) / 2) * window.innerWidth;
      const sy = ((1 - _v.y) / 2) * window.innerHeight;
      const d = Math.hypot(sx - x, sy - y);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  /**
   * 螢幕座標 → 地面上的點：先和玩家腳下高度的水平面求交，再用交點的地形高度重新求交幾次
   * （不對地形網格做射線檢測；起伏不大的地形幾次就收斂）
   */
  _groundPoint(x, y) {
    _ndc.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    _ray.setFromCamera(_ndc, this.camera);
    _plane.constant = -this.player.position.y;
    const out = new THREE.Vector3();
    if (!_ray.ray.intersectPlane(_plane, out)) return null;
    for (let i = 0; i < config.magic.groundIterations; i++) {
      _plane.constant = -heightAt(out.x, out.z);
      if (!_ray.ray.intersectPlane(_plane, out)) return null;
    }
    out.y = heightAt(out.x, out.z);
    return out;
  }

  /**
   * 魔法：從手上瞬間劈出閃電打中目標；等級高了再連鎖跳到附近的敵人（每跳傷害打折）。
   * 被村莊的牆擋住就施放失敗。
   */
  castMagic(target) {
    if (this.magicCooldown > 0 || this.player.dead || !this.owns('magic')) return false;
    const m = config.magic;
    const stats = this.ringStats('magic');
    const p = this.player.position;
    if (this.attackBlocked(p.x, p.z, target.position.x, target.position.z)) {
      this.sfx.play('denied');
      return false;
    }
    this._face(target);
    _from.set(p.x + Math.sin(this.player.yaw) * 0.4, p.y + 1.5, p.z + Math.cos(this.player.yaw) * 0.4);
    // 連鎖：從目前打中的敵人跳到 chainRange 內最近、還沒被打中的敵人
    const chain = [target];
    for (let i = 0; i < stats.chains; i++) {
      const last = chain[chain.length - 1];
      let next = null;
      let best = m.chainRange;
      for (const o of this.spawner.monsters) {
        if (!o.alive || o.rising || chain.includes(o)) continue;
        const d = Math.hypot(o.position.x - last.position.x, o.position.z - last.position.z);
        if (d < best && !this.attackBlocked(last.position.x, last.position.z, o.position.x, o.position.z)) {
          best = d;
          next = o;
        }
      }
      if (!next) break;
      chain.push(next);
    }
    let from = _from.clone();
    let damage = stats.damage;
    chain.forEach((mon, i) => {
      const to = this._bodyCenter(mon);
      this.lightning.strike(from, to, i === 0 ? 1 : 0.75);
      this.dust.burst(to.x, to.y, to.z, 0.5, 8, 0.8);
      this.addRage(Math.min(damage, Math.max(mon.hp, 0)));
      _n.set(to.x - from.x, 0, to.z - from.z);
      if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
      _n.normalize().cross(UP).normalize();
      this.combat.damageMonster(mon, damage, from, _n.clone());
      from = to;
      damage *= m.chainFalloff;
    });
    this.magicCooldown = stats.cooldown;
    this.cameraFollow.addTrauma(m.trauma);
    this.sfx.play('zap');
    this.player.playAttack();
    return true;
  }

  /**
   * 光箭：從天上降下一陣光箭到地面上的點（太遠就拉回 range 內）；被村莊的牆擋住就施放失敗
   * @param {THREE.Vector3} point
   */
  castLightRain(point) {
    if (this.rainCooldown > 0 || this.player.dead || !this.owns('light')) return false;
    const r = config.magic.lightRain;
    const p = this.player.position;
    const dx = point.x - p.x;
    const dz = point.z - p.z;
    const d = Math.hypot(dx, dz);
    const target = d > r.range ? new THREE.Vector3(p.x + (dx / d) * r.range, 0, p.z + (dz / d) * r.range) : point.clone();
    if (this.attackBlocked(p.x, p.z, target.x, target.z)) {
      this.sfx.play('denied');
      return false;
    }
    if (d > 0.5) this.player.yaw = Math.atan2(dx, dz);
    const stats = this.ringStats('light');
    this.rain.cast(target, stats, this.player.yaw);
    this.rainCooldown = stats.cooldown;
    this.player.playAttack();
    return true;
  }

  // ---------- 火 ----------

  /**
   * 火魔法：往 point 的方向噴出火焰（射程 fireStats().range、扇形 arc），範圍內的敵人依距離陸續受傷。
   * 被村莊的牆擋住的敵人不受傷。
   * @param {THREE.Vector3|null} point 點到的地面（沒有就往面向的方向）
   */
  castFire(point) {
    if (this.fireCooldown > 0 || this.player.dead || !this.owns('fire')) return false;
    const f = config.fire;
    const stats = this.ringStats('fire');
    const p = this.player.position;
    if (point && Math.hypot(point.x - p.x, point.z - p.z) > 0.3) this.player.yaw = Math.atan2(point.x - p.x, point.z - p.z);
    const yaw = this.player.yaw;
    const half = stats.arc / 2;
    _from.set(p.x, p.y + 1.1, p.z);
    for (const m of this.spawner.monsters) {
      if (!m.alive || m.rising) continue;
      const dx = m.position.x - p.x;
      const dz = m.position.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > stats.range + config.monster.radius * m.size) continue;
      const diff = Math.atan2(Math.sin(Math.atan2(dx, dz) - yaw), Math.cos(Math.atan2(dx, dz) - yaw));
      // 貼身的敵人角度很敏感：1 公尺內只要在前方半圓就算
      if (Math.abs(diff) > (d < 1 ? Math.PI / 2 : half)) continue;
      if (this.attackBlocked(p.x, p.z, m.position.x, m.position.z)) continue;
      this._fireHits.push({ m, t: d / f.flameSpeed, damage: stats.damage, from: _from.clone(), yaw });
    }
    // 扇形範圍中間翻起一大團火焰；燒到的敵人身上再各冒一團（_updateFire）
    this.flames.cast(p, yaw, stats.range, stats.arc, heightAt);
    this.vfx?.burst('fireCast', _from.clone().add(_v.set(Math.sin(yaw) * 0.6, 0, Math.cos(yaw) * 0.6)));
    this.fireCooldown = stats.cooldown;
    this.cameraFollow.addTrauma(f.trauma);
    this.sfx.play('fire');
    this.player.playAttack();
    return true;
  }

  /** 火焰推進：時間到就燒到那隻敵人（固定步長） */
  _updateFire(dt) {
    for (const h of this._fireHits) {
      h.t -= dt;
      if (h.t > 0 || !h.m.alive) continue;
      const m = h.m;
      this.addRage(Math.min(h.damage, Math.max(m.hp, 0)));
      _n.set(m.position.x - h.from.x, 0, m.position.z - h.from.z);
      if (_n.lengthSq() < 1e-4) _n.set(0, 0, 1);
      _n.normalize().cross(UP).normalize();
      this.combat.damageMonster(m, h.damage, h.from, _n.clone());
      this.vfx?.burst('explosion', this._bodyCenter(m), 0.35);
    }
    this._fireHits = this._fireHits.filter((h) => h.t > 0 && h.m.alive);
  }

  // ---------- 水 ----------

  /** 水球繞圈的位置（世界座標）；center 是玩家位置（render 時用插值後的位置） */
  _orbPos(orb, center, out) {
    const w = config.water;
    const max = this.ringStats('water').orbs;
    const a = this._orbAngle + (orb.slot / max) * Math.PI * 2;
    return out.set(center.x + Math.sin(a) * w.orbitRadius, center.y + w.orbitHeight + Math.sin(a * 2 + orb.slot) * 0.12, center.z + Math.cos(a) * w.orbitRadius);
  }

  /**
   * 水魔法（固定步長）：按住畫面時補水球、繞圈；附近有敵人就一顆顆追蹤射出；放開畫面水球就散掉
   */
  _updateWater(dt) {
    const w = config.water;
    const stats = this.ringStats('water');
    this._orbAngle += w.orbitSpeed * dt;
    this._waterFireTimer = Math.max(0, this._waterFireTimer - dt);
    const holding = ((this.mode === 'water' && this._waterHeld) || this.mode === 'auto') && !this.player.dead && !this.suspended && this.owns('water');
    if (!holding) {
      // 放開：水球化成水花散掉
      for (const orb of this.orbs) this.vfx?.burst('waterHit', this._orbPos(orb, this.player.position, _v), 0.5);
      this.orbs.length = 0;
      this._orbTimer = 0;
      return;
    }
    this._orbTimer -= dt;
    if (this.orbs.length < stats.orbs && this._orbTimer <= 0) {
      const used = new Set(this.orbs.map((o) => o.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      this.orbs.push({ slot });
      this._orbTimer = w.orbInterval;
    }
    if (!this.orbs.length || this._waterFireTimer > 0) return;
    // 最近的敵人（射程內、沒被牆擋住）
    const p = this.player.position;
    let target = null;
    let best = w.seekRange;
    for (const m of this.spawner.monsters) {
      if (!m.alive || m.rising) continue;
      const d = Math.hypot(m.position.x - p.x, m.position.z - p.z);
      if (d < best && !this.attackBlocked(p.x, p.z, m.position.x, m.position.z)) {
        best = d;
        target = m;
      }
    }
    if (!target) return;
    const orb = this.orbs.shift();
    const from = this._orbPos(orb, p, new THREE.Vector3());
    const to = this._bodyCenter(target);
    const shot = this.shots.fire('water', from, to.sub(from), target, stats.damage);
    if (shot) this.waterBolts.attach(shot); // 池子滿了就用原本的水球外觀
    this._waterFireTimer = w.fireInterval;
    this._face(target);
    this.sfx.play('splash');
  }

  // ---------- 自動 ----------

  /**
   * 自動模式（固定步長）：附近有敵人時，弓箭、雷電、火、光箭冷卻一好就往面向（前進）方向施放；
   * 水球由 _updateWater 處理（自動模式一直當作按住）
   */
  _updateAuto() {
    const a = config.autoFire;
    const p = this.player.position;
    const yaw = this.player.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const half = (a.coneDeg * Math.PI) / 360;
    let nearby = false;
    let front = null; // 前方最近的敵人
    let frontD = Infinity;
    const inFront = [];
    for (const m of this.spawner.monsters) {
      if (!m.alive || m.rising) continue;
      const dx = m.position.x - p.x;
      const dz = m.position.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > a.engageRange) continue;
      nearby = true;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / (d || 1))));
      if (ang > half && d > 1) continue;
      inFront.push({ m, d });
      if (d < frontD) {
        frontD = d;
        front = m;
      }
    }
    if (!nearby) return;
    // 弓箭：往前方的點射（點的附近有敵人會自動追蹤）
    if (this.bowCooldown <= 0 && !this._burst) {
      this.fireBow({ point: new THREE.Vector3(p.x + fx * a.bowAimDistance, p.y, p.z + fz * a.bowAimDistance) });
    }
    // 雷電：前方最近的敵人
    if (this.owns('magic') && this.magicCooldown <= 0 && front && frontD <= a.lightningRange) {
      const keep = this.player.yaw;
      this.castMagic(front);
      this.player.yaw = keep; // 不要讓施法改變前進的面向
    }
    // 火：前方射程內有敵人才噴
    if (this.owns('fire') && this.fireCooldown <= 0) {
      const range = this.ringStats('fire').range;
      if (inFront.some((e) => e.d <= range)) this.castFire(new THREE.Vector3(p.x + fx * 3, p.y, p.z + fz * 3));
    }
    // 光箭：落在前方，落點附近有敵人才放
    if (this.owns('light') && this.rainCooldown <= 0) {
      const at = new THREE.Vector3(p.x + fx * a.lightDistance, p.y, p.z + fz * a.lightDistance);
      const reach = this.ringStats('light').radius + a.lightEnemyMargin;
      if (inFront.some((e) => Math.hypot(e.m.position.x - at.x, e.m.position.z - at.z) <= reach)) this.castLightRain(at);
    }
  }

  /** 怪物身體中心（世界座標） */
  _bodyCenter(m) {
    m.mesh.updateMatrixWorld(true);
    return m.localBox.getCenter(new THREE.Vector3()).applyMatrix4(m.mesh.matrixWorld);
  }

  _face(target) {
    const p = this.player.position;
    this.player.yaw = Math.atan2(target.position.x - p.x, target.position.z - p.z);
  }

  // ---------- 更新 ----------

  fixedUpdate(dt) {
    this._updateBurst(dt);
    if (!this._burst) this.bowCooldown = Math.max(0, this.bowCooldown - dt); // 連發中不倒數
    this.magicCooldown = Math.max(0, this.magicCooldown - dt);
    this.rainCooldown = Math.max(0, this.rainCooldown - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this._updateFire(dt);
    if (this.mode === 'auto' && !this.player.dead && !this.suspended) this._updateAuto(); // suspended：在海盜船上（改用艦炮）
    this._updateWater(dt);
    this.rain.fixedUpdate(dt);
    this.shots.fixedUpdate(dt, this.spawner.monsters, (m, shot) => {
      if (shot.kind === 'arrow') this.vfx?.burst('arrowHit', shot.pos); // 命中火花
      if (shot.kind === 'water' && !shot.fx) this.vfx?.burst('waterHit', shot.pos); // 命中水花（水彈特效自己會爆開）
      // 命中：傷害、切片、經驗金幣都走 combat.damageMonster；箭與魔彈都會累積怒氣
      this.addRage(Math.min(shot.damage, Math.max(m.hp, 0)));
      _n.copy(shot.vel).setY(0);
      if (_n.lengthSq() < 1e-4) _n.set(1, 0, 0);
      _n.normalize().cross(UP).normalize();
      this.combat.damageMonster(m, shot.damage, shot.prev, _n.clone());
      if (shot.kind === 'magic') this.dust.burst(shot.pos.x, shot.pos.y, shot.pos.z, 0.4, 10, 0.6);
    });
  }

  render(alpha, frameDt) {
    this.shots.render(alpha);
    const animDt = this.hitStop.remaining > 0 ? 0 : frameDt;
    this.flames.update(animDt);
    this.waterBolts.render(animDt, this.camera, (s, out) => out.lerpVectors(s.prev, s.pos, alpha));
    // 箭的光之拖尾
    if (this.vfx) {
      for (const s of this.shots.items) {
        if (s.alive && s.kind === 'arrow') this.vfx.trail(s, _v.lerpVectors(s.prev, s.pos, alpha), 'arrowTrail');
        if (s.alive && s.kind === 'water' && !s.fx) this.vfx.trail(s, _v.lerpVectors(s.prev, s.pos, alpha), 'waterTrail');
      }
      // 繞圈中的水球：水藍色拖尾＋光暈（外層藍、中心亮）
      const w = config.water;
      // 水球多的時候光暈會疊在一起變白：依數量調暗每一顆
      const dim = Math.min(1, Math.sqrt(w.glowDimCount / Math.max(1, this.orbs.length)));
      for (const orb of this.orbs) {
        const pos = this._orbPos(orb, this.player.object.position, _v);
        this.vfx.trail(orb, pos, 'waterOrbTrail');
        this.vfx.glow(pos, w.glowSize, w.glowColor, 0.9 * dim);
        this.vfx.glow(pos, w.size * 1.1, '#e8fbff', 0.8 * dim);
      }
    }
    this.lightning.update(frameDt);
    this.rain.vfx = this.vfx;
    this.rain.render(alpha, animDt);
    // 斬擊範圍光圈：選斬擊、有手指／滑鼠在斬擊時淡入
    const want = this.mode === 'slash' && this.slashInput.active.size > 0 ? config.slash.reachRingOpacity : 0;
    this._ringAlpha += (want - this._ringAlpha) * Math.min(1, frameDt * 10);
    this.reachRing.visible = this._ringAlpha > 0.01;
    if (this.reachRing.visible) {
      const o = this.player.object.position;
      this.reachRing.position.set(o.x, o.y + 0.06, o.z);
      this.reachRing.scale.setScalar(this.progression.slashStats().reach);
      this.reachRing.material.opacity = this._ringAlpha;
    }
    this.rend.update(frameDt);
    // 爆氣衝擊波往外擴散
    if (this._waveR >= 0) {
      const r = config.rage;
      this._waveR += r.ringSpeed * frameDt;
      const t = this._waveR / (this._waveMax || this.rageRange);
      if (t >= 1) {
        this._waveR = -1;
        this.wave.visible = false;
      } else {
        const o = this.player.object.position;
        this.wave.visible = true;
        this.wave.position.set(o.x, o.y + 0.3, o.z);
        this.wave.scale.setScalar(this._waveR);
        this.wave.material.opacity = 0.85 * (1 - t);
      }
    }
  }

  /** 換新遊戲／倒下時清空 */
  reset() {
    this.shots.items.forEach((it) => (it.alive = false));
    this.waterBolts.clear();
    this._burst = null;
    this.rain.reset();
    this._fireHits.length = 0;
    this.flames.clear();
    this.rend.clear();
    this.orbs.length = 0;
  }
}
