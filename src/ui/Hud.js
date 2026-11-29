/**
 * 正式 HUD：等級徽章、血量條、經驗條、擊殺數。
 * 只在數值改變時才寫入 DOM。
 */
export class Hud {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    this.el.innerHTML = `
      <div class="hud-level"><span class="hud-level-label">Lv</span><span class="hud-level-num">1</span></div>
      <div class="bar hp"><div class="bar-fill"></div><div class="bar-text"></div></div>
      <div class="bar xp"><div class="bar-fill"></div><div class="bar-text"></div></div>
      <div class="bar food"><div class="bar-fill"></div><div class="bar-text"></div></div>
      <div class="hud-row"><span class="hud-gold"><i class="coin"></i><b></b><em class="hud-debt"></em></span><span class="hud-kills"></span></div>
    `;
    document.body.appendChild(this.el);
    this.levelEl = this.el.querySelector('.hud-level-num');
    this.hpFill = this.el.querySelector('.hp .bar-fill');
    this.hpText = this.el.querySelector('.hp .bar-text');
    this.xpFill = this.el.querySelector('.xp .bar-fill');
    this.xpText = this.el.querySelector('.xp .bar-text');
    this.foodFill = this.el.querySelector('.food .bar-fill');
    this.foodText = this.el.querySelector('.food .bar-text');
    this.killsEl = this.el.querySelector('.hud-kills');
    this.goldEl = this.el.querySelector('.hud-gold b');
    this.debtEl = this.el.querySelector('.hud-debt');
    this._cache = {};
  }

  _set(key, value, apply) {
    if (this._cache[key] === value) return;
    this._cache[key] = value;
    apply(value);
  }

  /**
   * @param {{hp:number, maxHp:number, level:number, xp:number, xpToNext:number, maxLevel:boolean, kills:number, hurt:boolean}} s
   */
  update(s) {
    const hp = Math.ceil(s.hp);
    this._set('level', s.level, (v) => (this.levelEl.textContent = v));
    this._set('hpPct', (hp / s.maxHp) * 100, (v) => (this.hpFill.style.width = `${v}%`));
    this._set('hpText', `${hp} / ${s.maxHp}`, (v) => (this.hpText.textContent = v));
    const xpPct = s.maxLevel ? 100 : (s.xp / s.xpToNext) * 100;
    this._set('xpPct', xpPct, (v) => (this.xpFill.style.width = `${v}%`));
    this._set('xpText', s.maxLevel ? 'MAX' : `${s.xp} / ${s.xpToNext} XP`, (v) => (this.xpText.textContent = v));
    this._set('kills', s.kills, (v) => (this.killsEl.textContent = `擊殺 ${v}`));
    this._set('gold', s.gold ?? 0, (v) => (this.goldEl.textContent = String(v)));
    this._set('debt', s.debt ?? 0, (v) => (this.debtEl.textContent = v > 0 ? `欠 ${v}` : ''));
    this._set('hurt', s.hurt, (v) => this.el.classList.toggle('hurt', v));
    if (s.foodMax) {
      this._set('foodPct', Math.round((s.food / s.foodMax) * 1000) / 10, (v) => (this.foodFill.style.width = `${v}%`));
      this._set('foodText', s.food <= 0 ? '糧食吃完了！快去商店' : `糧食 ${Math.ceil(s.food)}`, (v) => (this.foodText.textContent = v));
      this._set('foodLow', s.food <= s.foodMax * s.foodLowFraction, (v) => this.el.classList.toggle('food-low', v));
      this._set('starving', !!s.starving, (v) => this.el.classList.toggle('starving', v));
    }
    this._set('healing', !!s.healing, (v) => this.el.classList.toggle('healing', v)); // 在教堂周邊回血中
  }

  /** 升級時徽章跳一下 */
  pulseLevel() {
    this.el.classList.remove('level-up');
    void this.el.offsetWidth; // 重新觸發 CSS 動畫
    this.el.classList.add('level-up');
  }
}
