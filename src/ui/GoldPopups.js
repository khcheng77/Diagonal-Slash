import * as THREE from 'three';
import { config } from '../config.js';

const _v = new THREE.Vector3();
const POOL_SIZE = 16;

/** 殺怪時在怪物位置浮出「+N」金幣字樣；付修繕費時是紅色的「-N」（DOM 物件池）。 */
export class GoldPopups {
  constructor() {
    this.items = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const el = document.createElement('div');
      el.className = 'gold-popup';
      document.body.appendChild(el);
      this.items.push({ el, age: Infinity, pos: new THREE.Vector3() });
    }
    this.next = 0;
  }

  show(worldPos, amount) {
    const it = this.items[this.next];
    this.next = (this.next + 1) % POOL_SIZE;
    it.pos.copy(worldPos);
    it.age = 0;
    it.el.textContent = amount < 0 ? `${amount}` : `+${amount}`;
    it.el.classList.toggle('cost', amount < 0);
    it.el.style.display = 'block';
  }

  update(dt, camera) {
    const dur = config.economy.popupDuration;
    for (const it of this.items) {
      if (it.age >= dur) continue;
      it.age += dt;
      if (it.age >= dur) {
        it.el.style.display = 'none';
        continue;
      }
      const t = it.age / dur;
      _v.copy(it.pos).project(camera);
      if (_v.z > 1) continue;
      const x = ((_v.x + 1) / 2) * window.innerWidth;
      const y = ((1 - _v.y) / 2) * window.innerHeight - t * 40;
      it.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      it.el.style.opacity = String(1 - t * t);
    }
  }
}
