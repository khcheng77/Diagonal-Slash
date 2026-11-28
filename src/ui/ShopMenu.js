import { config } from '../config.js';

/**
 * 商店選單：列出所有同伴職業，顯示目前等級、能力、價格；雇用或升級。
 * 開著時遊戲暫停（由 Game 控制），選單蓋住整個畫面並攔下指標事件。
 */
export class ShopMenu {
  /**
   * @param {object} handlers
   * @param {(kind: string) => void} handlers.onBuy
   * @param {() => void} handlers.onClose
   * @param {(kind: string, level: number) => string} handlers.describe 某職業在某等級的能力說明
   */
  constructor({ onBuy, onClose, describe }) {
    this.handlers = { onBuy, onClose, describe };
    this.isOpen = false;

    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay shop-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel shop-panel" role="dialog" aria-modal="true" aria-labelledby="shop-title">
        <h2 id="shop-title">冒險者公會</h2>
        <div class="shop-gold"><i class="coin"></i><b></b></div>
        <div class="shop-list"></div>
        <button type="button" class="pause-primary" data-action="close">離開商店</button>
        <p class="pause-note">同伴會自動跟著你戰鬥；攻擊力隨你的斬擊傷害成長。</p>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.list = this.overlay.querySelector('.shop-list');
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /**
   * @param {{gold:number, items:{kind:string, level:number, price:number|null, downed:boolean, revivePrice:number}[]}} state
   */
  render(state) {
    this.goldEl.textContent = String(state.gold);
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
        row.appendChild(btn);
        return row;
      }),
    );
  }

  open(state) {
    this.isOpen = true;
    this.render(state);
    this.overlay.classList.add('open');
  }

  close() {
    this.isOpen = false;
    this.overlay.classList.remove('open');
  }
}
