import { config } from '../config.js';

/**
 * 弓箭與爆氣按鈕（右下角）。按鈕攔下自己的指標事件，不會被當成斬擊或搖桿。
 * - 弓箭：冷卻中顯示遮罩，角落顯示一次幾支箭
 * - 爆氣：怒氣以填滿的圓環顯示，滿了發光、可以按
 * 桌機另有快捷鍵（config.bow.key／config.rage.key）。
 */
export class ActionButtons {
  /** @param {{onBow: () => void, onRage: () => void}} handlers */
  constructor({ onBow, onRage }) {
    this.el = document.createElement('div');
    this.el.className = 'action-buttons';
    const keyHint = (code) => code.replace('Key', '');
    this.el.innerHTML = `
      <button type="button" class="action-btn rage" aria-label="爆氣">
        <span class="action-fill"></span><span class="action-icon">💥</span><span class="action-label">爆氣</span><kbd>${keyHint(config.rage.key)}</kbd>
      </button>
      <button type="button" class="action-btn bow" aria-label="射箭">
        <span class="action-cool"></span><span class="action-icon">🏹</span><span class="action-count"></span><kbd>${keyHint(config.bow.key)}</kbd>
      </button>
    `;
    document.body.appendChild(this.el);
    this.bowBtn = this.el.querySelector('.bow');
    this.rageBtn = this.el.querySelector('.rage');
    this.bowCool = this.el.querySelector('.action-cool');
    this.rageFill = this.el.querySelector('.action-fill');
    this.countEl = this.el.querySelector('.action-count');
    for (const [btn, fn] of [
      [this.bowBtn, onBow],
      [this.rageBtn, onRage],
    ]) {
      // pointerdown 就觸發（手機上比 click 反應快），並擋下事件不讓斬擊／搖桿收到
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    }
    this._cache = {};
  }

  _set(key, value, apply) {
    if (this._cache[key] === value) return;
    this._cache[key] = value;
    apply(value);
  }

  /** @param {{bowCooldown:number, bowMax:number, arrows:number, rage:number, rageRequired:number}} s */
  update(s) {
    const cool = s.bowMax > 0 ? Math.round((s.bowCooldown / s.bowMax) * 100) : 0;
    this._set('cool', cool, (v) => (this.bowCool.style.height = `${v}%`));
    this._set('arrows', s.arrows, (v) => (this.countEl.textContent = `×${v}`));
    const pct = Math.round((s.rage / s.rageRequired) * 100);
    this._set('rage', pct, (v) => this.rageFill.style.setProperty('--p', `${v}%`));
    this._set('ready', pct >= 100, (v) => this.rageBtn.classList.toggle('ready', v));
  }

  setVisible(v) {
    this.el.style.display = v ? '' : 'none';
  }
}
