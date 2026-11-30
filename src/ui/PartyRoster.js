import { config } from '../config.js';

/**
 * 冒險者公會選單裡的「同伴」區塊：所有職業的目前等級、能力、價格；雇用、升級、復活、解散。
 * 解散要在 releaseConfirmTime 秒內按兩次（不退費、等級不保留）。
 */
export class PartyRoster {
  /**
   * @param {HTMLElement} container
   * @param {object} handlers
   * @param {(kind: string) => void} handlers.onBuy 雇用／升級／復活
   * @param {(kind: string) => void} handlers.onRelease 解散
   * @param {(kind: string, level: number) => string} handlers.describe 某職業在某等級的能力說明
   * @param {() => boolean} handlers.isOpen 選單是否還開著（確認逾時後重畫用）
   */
  constructor(container, handlers) {
    this.list = container;
    this.handlers = handlers;
    this._confirmRelease = null;
    this._confirmTimer = null;
  }

  /** @param {{gold:number, items:{kind:string, level:number, price:number|null, downed:boolean, revivePrice:number}[]}} state */
  render(state) {
    this._lastState = state;
    const max = config.companions.maxLevel;
    this.list.replaceChildren(
      ...state.items.map(({ kind, level, price, downed, revivePrice }) => {
        const def = config.companions.types[kind];
        const row = document.createElement('div');
        row.className = 'shop-item';
        const nextLevel = Math.min(level + 1, max);
        const info = level === 0 ? this.handlers.describe(kind, 1) : this.handlers.describe(kind, level);
        row.innerHTML = `
          <div class="shop-swatch" style="background:${def.color}"></div>
          <div class="shop-info">
            <div class="shop-name">${def.name}<span class="shop-level">${level === 0 ? '未雇用' : `Lv ${level}${level >= max ? '（滿級）' : ''}`}</span>${downed ? '<span class="shop-downed">倒下</span>' : ''}</div>
            <div class="shop-role">${def.role}</div>
            <div class="shop-stat">${info}${level > 0 && level < max ? `<br>升級後：${this.handlers.describe(kind, nextLevel)}` : ''}</div>
          </div>
        `;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shop-buy';
        if (downed) {
          // 倒下：只能復活（復活後才能再升級）
          btn.classList.add('revive');
          btn.innerHTML = `復活<br><i class="coin"></i> ${revivePrice}`;
          btn.disabled = state.gold < revivePrice;
          btn.addEventListener('click', () => this.handlers.onBuy(kind));
        } else if (price == null) {
          btn.textContent = '滿級';
          btn.disabled = true;
        } else {
          btn.innerHTML = `${level === 0 ? '雇用' : '升級'}<br><i class="coin"></i> ${price}`;
          btn.disabled = state.gold < price;
          btn.addEventListener('click', () => this.handlers.onBuy(kind));
        }
        // 已雇用（包括倒下的）：可以解散；按兩次才算，避免誤觸
        if (level > 0) {
          const col = document.createElement('div');
          col.className = 'shop-actions';
          col.appendChild(btn);
          const rel = document.createElement('button');
          rel.type = 'button';
          rel.className = 'shop-release';
          const confirming = this._confirmRelease === kind;
          rel.classList.toggle('confirm', confirming);
          rel.textContent = confirming ? '確定？' : '解散';
          rel.addEventListener('click', () => this._releaseClicked(kind, state));
          col.appendChild(rel);
          row.appendChild(col);
        } else {
          row.appendChild(btn);
        }
        return row;
      }),
    );
  }

  /** 解散要按兩次：第一次變成「確定？」，時間內再按一次才解散 */
  _releaseClicked(kind, state) {
    clearTimeout(this._confirmTimer);
    if (this._confirmRelease === kind) {
      this._confirmRelease = null;
      this.handlers.onRelease(kind);
      return;
    }
    this._confirmRelease = kind;
    this.render(state);
    this._confirmTimer = setTimeout(() => {
      this._confirmRelease = null;
      if (this.handlers.isOpen()) this.render(this._lastState);
    }, config.companions.releaseConfirmTime * 1000);
  }

  reset() {
    this._confirmRelease = null;
    clearTimeout(this._confirmTimer);
  }
}
