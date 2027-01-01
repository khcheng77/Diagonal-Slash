import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { PortalGateFx } from './PortalGateFx.js';

const _p = new THREE.Vector3();

/**
 * 區域魔王被擊敗後，巢穴旁邊出現一個短暫的傳送門（config.portal）：
 * - 通往「還活著、最近的另一個區域魔王」附近；其他兩個都被打倒、中央大魔王已解封時，通往大魔王的戰場
 * - 落點在目的地的開戰範圍外（aggroRadius + arriveMargin），不會一傳送過去就開戰
 * - 走進去就傳送（同伴一起過去），用過或時間到就消失
 * 外觀：面向鏡頭的星紋之門（PortalGateFx；關掉或池子用完時用旋轉光環）＋漩渦光盤＋地上光圈＋目的地招牌。
 */
export class PortalSystem {
  constructor(game) {
    this.game = game;
    this.portals = [];
    const c = config.portal;
    // 所有傳送門共用的幾何體
    this.ringGeo = new THREE.TorusGeometry(c.radius, c.radius * 0.09, 8, 40);
    this.coreGeo = new THREE.CircleGeometry(c.radius * 0.92, 40);
    this.baseGeo = new THREE.RingGeometry(c.radius * 0.6, c.radius * 1.25, 40).rotateX(-Math.PI / 2);
    this.gates = new PortalGateFx(game.scene);
    this.coreTex = swirlTexture(c.color, c.coreColor);
  }

  /** 區域魔王被擊敗（MonsterSpawner.onLairDefeated）：在巢穴旁開一個傳送門 */
  open(lair) {
    const c = config.portal;
    const dest = this._pickDestination(lair);
    if (!dest) return;
    // 位置：巢穴往村莊方向 offset 公尺（找不到空地就試其他方向）
    const village = config.villageModels.villages.find((v) => v.name === lair.village);
    const base = village ? Math.atan2(village.x - lair.x, village.z - lair.z) : 0;
    const spot = this._findSpot(lair.x, lair.z, c.offset, base);
    if (!spot) return;
    const [x, z] = spot;
    const y = heightAt(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mats = {
      ring: new THREE.MeshBasicMaterial({ color: c.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      core: new THREE.MeshBasicMaterial({ map: this.coreTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      base: new THREE.MeshBasicMaterial({ color: c.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6 }),
    };
    const ring = new THREE.Mesh(this.ringGeo, mats.ring);
    const core = new THREE.Mesh(this.coreGeo, mats.core);
    ring.position.y = core.position.y = c.height;
    const ground = new THREE.Mesh(this.baseGeo, mats.base);
    ground.position.y = 0.08;
    const sign = makeSign(`➜ ${dest.name}`);
    sign.position.y = c.height + c.radius + 0.9;
    group.add(ring, core, ground, sign);
    this.game.scene.add(group);
    const gate = this.gates.open(x, y, z);
    ring.visible = !gate;
    if (gate) {
      // 門框比較高：漩渦移到門中央、畫在門心之上；招牌往上讓開
      core.position.y += c.gate.coreLift;
      core.renderOrder = 10;
      sign.position.y += c.gate.signLift;
    }
    this.portals.push({ gate, x, z, y, dest, life: c.life, age: 0, group, ring, core, mats, sign });
    this.game.vfx.burst('portalOpen', new THREE.Vector3(x, y + c.height, z));
    this.game.banner.show('傳送門出現了！', [`通往${dest.name}附近`, `${c.life} 秒後消失`]);
  }

  /** 目的地：還活著、最近的另一個區域魔王；都倒了而且大魔王已解封就去大魔王的戰場 */
  _pickDestination(from) {
    const s = this.game.spawner;
    const a = config.areaBoss;
    const others = s.lairs.filter((l) => l !== from);
    const alive = others.filter((l) => l.respawnTimer <= 0);
    const near = (list) => list.reduce((best, l) => (!best || Math.hypot(l.x - from.x, l.z - from.z) < Math.hypot(best.x - from.x, best.z - from.z) ? l : best), null);
    if (alive.length) {
      const l = near(alive);
      return { x: l.x, z: l.z, keep: a.aggroRadius, name: `「${a.types[l.type].name}」的巢穴` };
    }
    if (s.king.unlocked) return { x: s.king.x, z: s.king.z, keep: s.king.aggroRadius, name: `${config.demonKing.name}的戰場` };
    const l = near(others);
    return l ? { x: l.x, z: l.z, keep: a.aggroRadius, name: `「${a.types[l.type].name}」的巢穴` } : null;
  }

  /** 從 (cx, cz) 往 angle 方向 dist 公尺找空地（擋住就換方向） */
  _findSpot(cx, cz, dist, angle) {
    const s = this.game.spawner;
    for (let i = 0; i < 16; i++) {
      const a = angle + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
      const x = cx + Math.sin(a) * dist;
      const z = cz + Math.cos(a) * dist;
      if (!s.isBlocked(x, z, x, z)) return [x, z];
    }
    return null;
  }

  fixedUpdate(dt, player) {
    const c = config.portal;
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const pt = this.portals[i];
      pt.life -= dt;
      pt.age += dt;
      if (pt.life <= 0) {
        this._close(i);
        continue;
      }
      if (!player.dead && pt.age > c.armTime && Math.hypot(player.position.x - pt.x, player.position.z - pt.z) < c.triggerRadius) {
        this._teleport(pt);
        this._close(i);
      }
    }
  }

  /** 傳送：落在目的地的開戰範圍外、面向目的地；同伴一起過去 */
  _teleport(pt) {
    const c = config.portal;
    this.game.vfx.burst('portalOpen', new THREE.Vector3(pt.x, pt.y + c.height, pt.z));
    this._arrive(pt.dest, pt.x, pt.z);
  }

  /**
   * 密技 wrapping1～4（config.cheats）：直接傳送到第 n 個傳送點（1～3 區域魔王的巢穴、4 中央大魔王的戰場），
   * 落點和傳送門一樣在開戰範圍外（從玩家現在的方向那一側）。回傳目的地名稱，沒有就 null
   */
  warpTo(n) {
    const s = this.game.spawner;
    const a = config.areaBoss;
    const l = s.lairs[n - 1];
    const dest = l
      ? { x: l.x, z: l.z, keep: a.aggroRadius, name: `「${a.types[l.type].name}」的巢穴` }
      : n === s.lairs.length + 1
        ? { x: s.king.x, z: s.king.z, keep: s.king.aggroRadius, name: `${config.demonKing.name}的戰場` }
        : null;
    if (!dest || this.game.player.dead) return null;
    const p = this.game.player.position;
    this._arrive(dest, p.x, p.z);
    return dest.name;
  }

  /** 落在目的地 d 的開戰範圍外（從 (fromX, fromZ) 那一側）、面向目的地；同伴一起過去 */
  _arrive(d, fromX, fromZ) {
    const c = config.portal;
    const g = this.game;
    const back = Math.atan2(fromX - d.x, fromZ - d.z);
    const spot = this._findSpot(d.x, d.z, d.keep + c.arriveMargin, back) ?? [d.x + Math.sin(back) * (d.keep + c.arriveMargin), d.z + Math.cos(back) * (d.keep + c.arriveMargin)];
    const p = g.player;
    p.placeAt(spot[0], spot[1], Math.atan2(d.x - spot[0], d.z - spot[1]));
    g.buildings.resolveCircle(p.position, config.village.collisionRadius);
    p.prevPosition.copy(p.position);
    p.velocity.set(0, 0, 0);
    g.companions.regroup();
    g.chunks.update(p.position.x, p.position.z, true);
    p.render(1);
    g.cameraFollow.snap(p.object.position);
    g.vfx.burst('portalOpen', _p.set(p.position.x, p.position.y + 1, p.position.z).clone());
    g.sfx.play('portal');
    g.banner.show(`傳送到${d.name}附近`);
  }

  _close(i) {
    const pt = this.portals[i];
    if (pt.gate && !pt.gateClosing) this.gates.close(pt.gate); // 門框自己收尾
    this.game.scene.remove(pt.group);
    for (const m of Object.values(pt.mats)) m.dispose();
    pt.sign.material.map.dispose();
    pt.sign.material.dispose();
    this.portals.splice(i, 1);
  }

  /** 旋轉、脈動；最後 fadeTime 秒縮小淡出 */
  render(frameDt) {
    const c = config.portal;
    const { offset } = this.game.cameraFollow;
    const yaw = Math.atan2(offset.x, offset.z); // 視角可以旋轉：光盤、光環面向鏡頭
    this.gates.update(frameDt, offset);
    for (const pt of this.portals) {
      const open = Math.min(1, pt.age / c.openTime);
      const fade = Math.min(1, pt.life / c.fadeTime);
      const k = open * fade;
      if (pt.gate && !pt.gateClosing && pt.life <= c.gate.closeTime) {
        pt.gateClosing = true;
        this.gates.close(pt.gate);
      }
      pt.ring.rotation.y = pt.core.rotation.y = yaw;
      pt.ring.rotation.z += frameDt * 1.2;
      pt.core.rotation.z -= frameDt * c.spinSpeed;
      const pulse = 1 + Math.sin(pt.age * 5) * 0.04;
      pt.ring.scale.setScalar(k * pulse);
      pt.core.scale.setScalar(k * pulse * (pt.gate ? c.gate.coreScale : 1));
      pt.mats.ring.opacity = k;
      pt.mats.core.opacity = k;
      pt.mats.base.opacity = 0.6 * k;
      pt.sign.material.opacity = k;
      if (Math.random() < frameDt * c.motesPerSecond) {
        const a = Math.random() * Math.PI * 2;
        this.game.vfx.mote(_p.set(pt.x + Math.cos(a) * c.radius, pt.y + c.height + Math.sin(a) * c.radius, pt.z), 'portalMote');
      }
    }
  }
}

/** 漩渦光盤的貼圖：中心亮、往外漸暗的螺旋 */
function swirlTexture(color, core) {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, core);
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  // 螺旋臂
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  for (let arm = 0; arm < 3; arm++) {
    ctx.beginPath();
    for (let t = 0; t < 1; t += 0.02) {
      const a = arm * ((Math.PI * 2) / 3) + t * Math.PI * 2.2;
      const r = t * size * 0.46;
      const x = size / 2 + Math.cos(a) * r;
      const y = size / 2 + Math.sin(a) * r;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 傳送門上方的目的地招牌 */
function makeSign(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(30, 20, 60, 0.82)';
  ctx.strokeStyle = config.portal.coreColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(6, 6, 500, 84, 22);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f0e8ff';
  ctx.font = 'bold 44px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(4.2, 0.79, 1);
  return sprite;
}
