import { config } from '../config.js';

/**
 * 指引箭頭：指向最近的商店並顯示距離。鏡頭方位固定（畫面上方 = 世界 -z），
 * 所以世界方向可以直接換算成螢幕上的角度。
 */
export class Compass {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'compass';
    this.el.innerHTML = '<span class="compass-arrow">➤</span><span class="compass-label"></span>';
    document.body.appendChild(this.el);
    this.arrow = this.el.querySelector('.compass-arrow');
    this.label = this.el.querySelector('.compass-label');
    this._last = '';
  }

  /** @param {{dx:number, dz:number, distance:number}|null} target */
  update(target) {
    const show = !!target && target.distance > config.shop.compassHideDistance;
    this.el.classList.toggle('visible', show);
    if (!show) return;
    // 箭頭字元朝右（螢幕 +x）；螢幕 y 向下對應世界 +z
    const angle = Math.atan2(target.dz, target.dx);
    this.arrow.style.transform = `rotate(${angle}rad)`;
    const text = `商店 ${Math.round(target.distance)}m`;
    if (text !== this._last) {
      this.label.textContent = text;
      this._last = text;
    }
  }
}
