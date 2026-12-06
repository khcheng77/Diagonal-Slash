import { config } from '../config.js';

/**
 * 教堂的復活選單：有同伴倒下時走到教堂門口打開（遊戲暫停，由 Game 控制）。
 * 列出倒下的同伴，價格依同伴等級（config.chapel.revive.costPerLevel × 等級）。
 * 樣式沿用商店選單（pause-overlay／shop-item）。
 */
export class ChapelMenu {
  /**
   * @param {object} handlers
   * @param {() => void} handlers.onClose
   * @param {(kind: string) => void} handlers.onRevive
   */
  constructor({ onClose, onRevive }) {
    this.handlers = { onClose, onRevive };
    this.isOpen = false;
    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay shop-overlay chapel-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel shop-panel" role="dialog" aria-modal="true" aria-labelledby="chapel-title">
        <h2 id="chapel-title">✚ 教堂</h2>
        <div class="shop-gold"><i class="coin"></i><b></b></div>
        <h3 class="shop-section">復活同伴</h3>
        <div class="shop-list chapel-list"></div>
        <button type="button" class="pause-primary" data-action="close">離開教堂</button>
        <p class="pause-note">復活的價格依同伴等級：每級 ${config.chapel.revive.costPerLevel} 金幣。</p>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.list = this.overlay.querySelector('.chapel-list');
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /** @param {{gold:number, items:{kind:string, level:number, price:number}[]}} state 倒下的同伴 */
  render(state) {
    this.goldEl.textContent = String(state.gold);
    if (state.items.length === 0) {
      this.list.innerHTML = '<div class="shop-food-note">沒有倒下的同伴。</div>';
      return;
    }
    this.list.replaceChildren(
      ...state.items.map(({ kind, level, price }) => {
        const def = config.companions.types[kind];
        const row = document.createElement('div');
        row.className = 'shop-item';
        row.innerHTML = `
          <div class="shop-swatch" style="background:${def.color}"></div>
          <div class="shop-info">
            <div class="shop-name">${def.name}<span class="shop-level">Lv ${level}</span><span class="shop-downed">倒下</span></div>
            <div class="shop-role">復活後回滿血，回到你身邊</div>
          </div>
        `;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shop-buy revive';
        btn.innerHTML = `復活<br><i class="coin"></i> ${price}`;
        btn.disabled = state.gold < price;
        btn.addEventListener('click', () => this.handlers.onRevive(kind));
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
