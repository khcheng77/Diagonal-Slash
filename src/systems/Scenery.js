import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { createSetMaterial, footprintCells } from '../game/setAssets.js';
import { mergeSimple } from '../game/villageAssets.js';
import { updateSeeCenter } from '../utils/seeThrough.js';

/**
 * 場景擺設（使用者提供的素材組）：魔王巢穴、邊境城門、村莊小物。只是擺設：不能切，
 * 玩家與同伴會被擋住，怪物與公主直接穿過（避免魔王卡在自己的巢穴裡）。
 * - 每個地點（一個村莊、一個巢穴）合併成一個 mesh＝1 個 draw call，離玩家超過 viewDistance 不畫
 * - 碰撞：啟動時把模型腰部高度的輪廓轉成小格子，每格一個小圓
 * - 蒼石墜落會讓範圍內的擺設消失；村莊小物過一陣子由村民補上，巢穴要重新整理才恢復
 */
export class Scenery {
  /** @param {Map<string, THREE.BufferGeometry>} models loadSetAssets() 的結果 */
  constructor(scene, models) {
    this.scene = scene;
    this.models = models;
    this.seeCenter = { value: new THREE.Vector3(0, 0, -1e6) };
    this.material = createSetMaterial('scenery', this.seeCenter);
    this.sites = [];
    this.grid = new Map(); // 碰撞格子 "ix,iz" → { x, z, item }
    const c = config.setModels;
    for (const s of c.scenery) this._addSite(s.name, s.x, s.z, [{ model: s.model, x: s.x, z: s.z, rot: s.rot ?? 0 }], false);
    for (const v of config.villageModels.villages) {
      const list = (c.villageProps[v.name] ?? []).map(([model, x, z, rot = 0]) => ({ model: `prop_${model}`, x: v.x + x, z: v.z + z, rot }));
      if (list.length) this._addSite(v.name, v.x, v.z, list, true);
    }
  }

  _addSite(name, x, z, list, repairable) {
    const C = config.setModels.collision;
    const site = { name, x, z, repairable, items: [], mesh: null, cells: [] };
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    for (const p of list) {
      const geo = this.models.get(p.model);
      if (!geo) throw new Error(`素材組裡沒有 ${p.model}`);
      m.makeRotationY(THREE.MathUtils.degToRad(p.rot)).setPosition(p.x, heightAt(p.x, p.z), p.z);
      const item = { x: p.x, z: p.z, geo: geo.clone().applyMatrix4(m), hidden: false, timer: 0 };
      site.items.push(item);
      for (const [cx, cz] of footprintCells(geo, C.cell, C.yMin, C.yMax)) {
        v.set(cx, 0, cz).applyMatrix4(m);
        this.grid.set(this._key(v.x, v.z), { x: v.x, z: v.z, item });
      }
    }
    this._rebuild(site);
    this.sites.push(site);
  }

  _key(x, z) {
    const c = config.setModels.collision.cell;
    return `${Math.floor(x / c)},${Math.floor(z / c)}`;
  }

  _rebuild(site) {
    if (site.mesh) {
      this.scene.remove(site.mesh);
      site.mesh.geometry.dispose();
      site.mesh = null;
    }
    const geos = site.items.filter((i) => !i.hidden).map((i) => i.geo);
    if (!geos.length) return;
    const mesh = new THREE.Mesh(mergeSimple(geos), this.material);
    mesh.geometry.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `scenery-${site.name}`;
    this.scene.add(mesh);
    site.mesh = mesh;
  }

  _near(x, z, r, fn) {
    const c = config.setModels.collision.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const o = this.grid.get(`${i},${j}`);
        if (o && !o.item.hidden) fn(o);
      }
    }
  }

  /** 把圓推出擺設（寫回 pos）：先推最深的那格，再做幾次 */
  resolveCircle(pos, radius) {
    const C = config.setModels.collision;
    const min = radius + C.cell * 0.5;
    for (let k = 0; k < C.iterations; k++) {
      let best = null;
      let bd = min;
      this._near(pos.x, pos.z, min, (o) => {
        const d = Math.hypot(pos.x - o.x, pos.z - o.z);
        if (d < bd) [best, bd] = [o, d];
      });
      if (!best) return;
      const d = bd || 1e-4;
      pos.x = best.x + ((pos.x - best.x) / d) * min;
      pos.z = best.z + ((pos.z - best.z) / d) * min;
    }
  }

  isBlocked(x, z, margin = 0.8) {
    let hit = false;
    this._near(x, z, margin, () => (hit = true));
    return hit;
  }

  /** 蒼石墜落：符合 pred(item) 的擺設消失；回傳消失的位置（煙塵用） */
  vanishWhere(pred) {
    const gone = [];
    for (const site of this.sites) {
      const hit = site.items.filter((i) => !i.hidden && pred(i));
      if (!hit.length) continue;
      for (const i of hit) {
        i.hidden = true;
        i.timer = config.setModels.repairTime;
        gone.push(i);
      }
      this._rebuild(site);
    }
    return gone;
  }

  /** 村莊小物過 repairTime 秒補上 */
  fixedUpdate(dt) {
    for (const site of this.sites) {
      if (!site.repairable) continue;
      let changed = false;
      for (const i of site.items) {
        if (!i.hidden || (i.timer -= dt) > 0) continue;
        i.hidden = false;
        changed = true;
      }
      if (changed) this._rebuild(site);
    }
  }

  /** 每幀（鏡頭更新後） */
  render(playerPos, camera) {
    updateSeeCenter(this.seeCenter, playerPos, config.setModels.seeThrough.height, camera);
    for (const s of this.sites) if (s.mesh) s.mesh.visible = Math.hypot(playerPos.x - s.x, playerPos.z - s.z) < config.setModels.viewDistance;
  }
}
