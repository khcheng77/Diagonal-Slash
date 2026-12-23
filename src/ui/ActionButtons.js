import { config } from '../config.js';

/**
 * 右下角的操作按鈕。按鈕攔下自己的指標事件，不會被當成斬擊或搖桿。
 * - 攻擊方式選擇（斬擊／雷電／火／水／光箭／弓箭，一次只用一種）：目前的方式亮起；冷卻中顯示遮罩；
 *   弓箭角落顯示一次幾支、水顯示目前的水球數
 * - 爆氣：怒氣以填滿的圓環顯示，滿了發光、可以按
 * - 蒼石墜落（戒指）：有戒指時才出現在爆氣左邊，角落顯示持有數；選落點中發亮並在畫面上方顯示提示；施放中變暗
 * 桌機另有快捷鍵（config.weapons.list[].key、config.rage.key）。
 */
/** 按鈕角落有小字的攻擊方式（弓箭：一次幾支；水、自動：水球數） */
const COUNT_IDS = ['bow', 'water', 'auto'];

export class ActionButtons {
  /** @param {{onMode: (id: string) => void, onRage: () => void, onRing: () => void}} handlers */
  constructor({ onMode, onRage, onRing, onShip, onCannonMode }) {
    this.el = document.createElement('div');
    this.el.className = 'action-buttons';
    const keyHint = (code) => code.replace('Key', '').replace('Digit', '');
    const sf = config.stoneFall;
    this.el.innerHTML = `
      <div class="special-row">
        <button type="button" class="action-btn ship" aria-label="降落" hidden>
          <span class="action-icon">${config.airship.icon}</span><span class="action-label">降落</span>
        </button>
        <button type="button" class="action-btn cannon" aria-label="艦炮" hidden>
          <span class="action-fill"></span><span class="action-icon">💣</span><span class="action-label">自動</span>
        </button>
        <button type="button" class="action-btn ring" aria-label="${sf.name}" hidden>
          <span class="action-icon">${sf.icon}</span><span class="action-label">${sf.name}</span><span class="action-count"></span><kbd>${keyHint(sf.key)}</kbd>
        </button>
        <button type="button" class="action-btn rage" aria-label="爆氣">
          <span class="action-fill"></span><span class="action-icon">💥</span><span class="action-label">爆氣</span><kbd>${keyHint(config.rage.key)}</kbd>
        </button>
      </div>
      <div class="weapon-row">
        ${config.weapons.list
          .map(
            (w) => `<button type="button" class="weapon-btn" data-mode="${w.id}" aria-label="${w.name}">
              <span class="action-cool"></span><span class="weapon-icon">${w.icon}</span><span class="weapon-name">${w.name}</span>
              ${COUNT_IDS.includes(w.id) ? '<span class="action-count"></span>' : ''}<kbd>${keyHint(w.key)}</kbd>
            </button>`,
          )
          .join('')}
      </div>
    `;
    document.body.appendChild(this.el);
    // 選落點的提示（不攔截觸控）
    this.aimHint = document.createElement('div');
    this.aimHint.className = 'ring-aim-hint';
    this.aimHint.hidden = true;
    this.aimHint.textContent = `${sf.icon} 點畫面選擇${sf.name}的落點（再按一次戒指取消）`;
    document.body.appendChild(this.aimHint);
    this.rageBtn = this.el.querySelector('.rage');
    this.rageFill = this.el.querySelector('.action-fill');
    this.ringBtn = this.el.querySelector('.ring');
    this.ringCount = this.ringBtn.querySelector('.action-count');
    this.shipBtn = this.el.querySelector('.ship');
    this.shipIcon = this.shipBtn.querySelector('.action-icon');
    this.cannonBtn = this.el.querySelector('.cannon');
    this.cannonLabel = this.cannonBtn.querySelector('.action-label');
    this.cannonFill = this.cannonBtn.querySelector('.action-fill');
    this.countEls = new Map([...this.el.querySelectorAll('.weapon-btn')].filter((b) => b.querySelector('.action-count')).map((b) => [b.dataset.mode, b.querySelector('.action-count')]));
    this.modeBtns = new Map([...this.el.querySelectorAll('.weapon-btn')].map((b) => [b.dataset.mode, b]));
    // pointerdown 就觸發（手機上比 click 反應快），並擋下事件不讓斬擊／搖桿收到
    const press = (btn, fn) =>
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    press(this.rageBtn, onRage);
    press(this.ringBtn, onRing);
    if (onShip) press(this.shipBtn, onShip);
    if (onCannonMode) press(this.cannonBtn, onCannonMode);
    for (const [id, btn] of this.modeBtns) press(btn, () => onMode(id));
    this._cache = {};
  }

  _set(key, value, apply) {
    if (this._cache[key] === value) return;
    this._cache[key] = value;
    apply(value);
  }

  /**
   * @param {{mode:string, locked?:string[], cooldowns:Object<string, number>, counts:Object<string, string>, rage:number, rageRequired:number, rings:number, ringBusy:boolean}} s
   * locked 是還不能用的攻擊方式（雷電、火、水、光箭要先買戒指）；cooldowns 是剩餘比例（0..1）；counts 是按鈕角落的小字；rings 是蒼石墜落戒指的持有數
   */
  update(s) {
    this._set('locked', (s.locked ?? []).join(','), () => {
      for (const [id, btn] of this.modeBtns) btn.classList.toggle('locked', !!s.locked?.includes(id));
    });
    this._set('mode', s.mode, (v) => {
      for (const [id, btn] of this.modeBtns) btn.classList.toggle('active', id === v);
    });
    for (const [id, value] of Object.entries(s.cooldowns)) {
      const btn = this.modeBtns.get(id);
      if (!btn) continue;
      const pct = Math.round(value * 100);
      this._set(`cool-${id}`, pct, (v) => (btn.querySelector('.action-cool').style.height = `${v}%`));
    }
    for (const [id, el] of this.countEls) this._set(`count-${id}`, s.counts?.[id] ?? '', (v) => (el.textContent = v));
    const pct = Math.round((s.rage / s.rageRequired) * 100);
    this._set('rage', pct, (v) => this.rageFill.style.setProperty('--p', `${v}%`));
    this._set('ready', pct >= 100, (v) => this.rageBtn.classList.toggle('ready', v));
    this._set('rings', s.rings ?? 0, (v) => {
      this.ringBtn.hidden = v <= 0;
      this.ringCount.textContent = `×${v}`;
    });
    // 飛天船：飛行中顯示「降落」按鈕（降落中變暗）
    this._set('ship', s.ship ?? null, (v) => {
      this.shipBtn.hidden = !v;
      this.shipBtn.classList.toggle('busy', v === 'landing');
    });
    this._set('shipIcon', s.shipIcon ?? '', (v) => v && (this.shipIcon.textContent = v));
    // 飛行海盜船：原本的攻擊按鈕與爆氣藏起來，換成艦炮（點一下切換自動／手動）
    this._set('pirate', !!s.pirate, (v) => {
      this.el.classList.toggle('pirate', v);
      this.cannonBtn.hidden = !v;
    });
    this._set('cannonAuto', !!s.cannonAuto, (v) => {
      this.cannonLabel.textContent = v ? '自動' : '手動';
      this.cannonBtn.classList.toggle('ready', v);
    });
    const cool = Math.round((1 - Math.min(1, s.cannonCooldown ?? 0)) * 100);
    this._set('cannonCool', cool, (v) => this.cannonFill.style.setProperty('--p', `${v}%`));
    this._set('ringBusy', !!s.ringBusy, (v) => this.ringBtn.classList.toggle('busy', v));
    this._set('ringAiming', !!s.ringAiming, (v) => {
      this.ringBtn.classList.toggle('aiming', v);
      this.aimHint.hidden = !v;
    });
  }
}
