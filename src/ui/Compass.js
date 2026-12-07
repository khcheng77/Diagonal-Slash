import { config } from '../config.js';

/**
 * 右上角的指引箭頭（可以有多行）：每行一個目標，顯示方向與距離。
 * 世界方向依目前的視角（view.worldToScreenDir）換算成螢幕上的角度。
 */
export class Compass {
  /**
   * @param {{key:string, color:string}[]} rows 每一行的識別鍵與顏色
   * @param {{worldToScreenDir:(dx:number, dz:number)=>[number, number]}} [view] 鏡頭（CameraFollow）
   */
  constructor(rows, view = null) {
    this.view = view;
    this.el = document.createElement('div');
    this.el.className = 'compass';
    document.body.appendChild(this.el);
    this.rows = new Map();
    for (const { key, color } of rows) {
      const row = document.createElement('div');
      row.className = 'compass-row';
      row.style.color = color;
      row.innerHTML = '<span class="compass-arrow">➤</span><span class="compass-label"></span>';
      this.el.appendChild(row);
      this.rows.set(key, { row, arrow: row.querySelector('.compass-arrow'), label: row.querySelector('.compass-label'), text: '' });
    }
  }

  /**
   * @param {string} key
   * @param {{label:string, dx:number, dz:number, distance:number}|null} target null 或太近時隱藏該行
   */
  update(key, target) {
    const r = this.rows.get(key);
    const show = !!target && target.distance > config.shop.compassHideDistance;
    r.row.classList.toggle('visible', show);
    if (!show) return;
    // 箭頭字元朝右（螢幕 +x），螢幕 y 向下
    const [sx, sy] = this.view ? this.view.worldToScreenDir(target.dx, target.dz) : [target.dx, target.dz];
    r.arrow.style.transform = `rotate(${Math.atan2(sy, sx)}rad)`;
    const text = `${target.label} ${Math.round(target.distance)}m`;
    if (text !== r.text) {
      r.label.textContent = text;
      r.text = text;
    }
  }
}
