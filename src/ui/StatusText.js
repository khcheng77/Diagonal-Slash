/** 暫時的狀態文字（血量、擊殺數）。階段 3 會換成正式的血條／經驗條 HUD。 */
export class StatusText {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'status';
    document.body.appendChild(this.el);
    this._last = '';
  }

  update({ hp, maxHp, kills, hurt }) {
    const text = `HP ${Math.ceil(hp)}/${maxHp}  擊殺 ${kills}`;
    if (text !== this._last) {
      this.el.textContent = text;
      this._last = text;
    }
    this.el.classList.toggle('hurt', hurt);
  }
}
