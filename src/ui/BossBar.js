/** 畫面上方的 Boss 血條；沒有 Boss 時隱藏。 */
export class BossBar {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'boss-bar';
    this.el.innerHTML = '<div class="boss-name"></div><div class="bar boss"><div class="bar-fill"></div></div>';
    document.body.appendChild(this.el);
    this.nameEl = this.el.querySelector('.boss-name');
    this.fill = this.el.querySelector('.bar-fill');
    this._pct = -1;
  }

  /** @param {{name:string, hp:number, maxHp:number}|null} boss */
  update(boss) {
    this.el.classList.toggle('visible', !!boss);
    if (!boss) {
      this._pct = -1;
      return;
    }
    const pct = Math.max(0, (boss.hp / boss.maxHp) * 100);
    if (pct !== this._pct) {
      this._pct = pct;
      this.fill.style.width = `${pct}%`;
    }
    if (this.nameEl.textContent !== boss.name) this.nameEl.textContent = boss.name;
  }
}
