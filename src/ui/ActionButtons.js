import { config } from '../config.js';

/**
 * 右下角的操作按鈕。按鈕攔下自己的指標事件，不會被當成斬擊或搖桿。
 * - 攻擊方式選擇（斬擊／魔法／光箭／弓箭，一次只用一種）：目前的方式亮起；魔法、光箭、弓箭冷卻中顯示遮罩，弓箭角落顯示一次幾支
 * - 爆氣：怒氣以填滿的圓環顯示，滿了發光、可以按
 * 桌機另有快捷鍵（config.weapons.list[].key、config.rage.key）。
 */
export class ActionButtons {
  /** @param {{onMode: (id: string) => void, onRage: () => void}} handlers */
  constructor({ onMode, onRage }) {
    this.el = document.createElement('div');
    this.el.className = 'action-buttons';
    const keyHint = (code) => code.replace('Key', '').replace('Digit', '');
    this.el.innerHTML = `
      <button type="button" class="action-btn rage" aria-label="爆氣">
        <span class="action-fill"></span><span class="action-icon">💥</span><span class="action-label">爆氣</span><kbd>${keyHint(config.rage.key)}</kbd>
      </button>
      <div class="weapon-row">
        ${config.weapons.list
          .map(
            (w) => `<button type="button" class="weapon-btn" data-mode="${w.id}" aria-label="${w.name}">
              <span class="action-cool"></span><span class="weapon-icon">${w.icon}</span><span class="weapon-name">${w.name}</span>
              ${w.id === 'bow' ? '<span class="action-count"></span>' : ''}<kbd>${keyHint(w.key)}</kbd>
            </button>`,
          )
          .join('')}
      </div>
    `;
    document.body.appendChild(this.el);
    this.rageBtn = this.el.querySelector('.rage');
    this.rageFill = this.el.querySelector('.action-fill');
    this.countEl = this.el.querySelector('.action-count');
    this.modeBtns = new Map([...this.el.querySelectorAll('.weapon-btn')].map((b) => [b.dataset.mode, b]));
    // pointerdown 就觸發（手機上比 click 反應快），並擋下事件不讓斬擊／搖桿收到
    const press = (btn, fn) =>
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    press(this.rageBtn, onRage);
    for (const [id, btn] of this.modeBtns) press(btn, () => onMode(id));
    this._cache = {};
  }

  _set(key, value, apply) {
    if (this._cache[key] === value) return;
    this._cache[key] = value;
    apply(value);
  }

  /**
   * @param {{mode:string, cooldowns:{magic:number, light:number, bow:number}, arrows:number, rage:number, rageRequired:number}} s
   * cooldowns 是剩餘比例（0..1）
   */
  update(s) {
    this._set('mode', s.mode, (v) => {
      for (const [id, btn] of this.modeBtns) btn.classList.toggle('active', id === v);
    });
    for (const id of ['magic', 'light', 'bow']) {
      const pct = Math.round((s.cooldowns[id] ?? 0) * 100);
      this._set(`cool-${id}`, pct, (v) => (this.modeBtns.get(id).querySelector('.action-cool').style.height = `${v}%`));
    }
    this._set('arrows', s.arrows, (v) => (this.countEl.textContent = `×${v}`));
    const pct = Math.round((s.rage / s.rageRequired) * 100);
    this._set('rage', pct, (v) => this.rageFill.style.setProperty('--p', `${v}%`));
    this._set('ready', pct >= 100, (v) => this.rageBtn.classList.toggle('ready', v));
  }
}
