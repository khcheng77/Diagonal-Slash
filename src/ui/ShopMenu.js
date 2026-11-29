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
   * @param {(id: string) => void} handlers.onBuyFood 買食物
   * @param {(kind: string) => void} handlers.onRelease 解散同伴
   */
  constructor({ onBuy, onClose, describe, onBuyFood, onRelease }) {
    this.handlers = { onBuy, onClose, describe, onBuyFood, onRelease };
    this._confirmRelease = null; // 等待第二次確認的職業
    this._confirmTimer = null;
    this.isOpen = false;

    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay shop-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel shop-panel" role="dialog" aria-modal="true" aria-labelledby="shop-title">
        <h2 id="shop-title">冒險者公會</h2>
        <div class="shop-gold"><i class="coin"></i><b></b></div>
        <h3 class="shop-section">食物</h3>
        <div class="shop-food-status"></div>
        <div class="shop-list shop-food"></div>
        <h3 class="shop-section">同伴</h3>
        <div class="shop-list shop-companions"></div>
        <button type="button" class="pause-primary" data-action="close">離開商店</button>
        <p class="pause-note">同伴會自動跟著你戰鬥；攻擊力隨你的斬擊傷害成長。解散的同伴不退費，再雇用要從 Lv1 開始。</p>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.list = this.overlay.querySelector('.shop-companions');
    this.foodList = this.overlay.querySelector('.shop-food');
    this.foodStatus = this.overlay.querySelector('.shop-food-status');
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /**
   * @param {{gold:number, items:{kind:string, level:number, price:number|null, downed:boolean, revivePrice:number}[]}} state
   */
  render(state) {
    this._lastState = state;
    this.goldEl.textContent = String(state.gold);
    this._renderFood(state);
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

  /** 解散要按兩次：第一次變成「確定？」，3 秒內再按一次才解散 */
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
      if (this.isOpen) this.render(this._lastState);
    }, config.companions.releaseConfirmTime * 1000);
  }

  /** 食物：糧袋存量、每秒消耗、各種食物 */
  _renderFood(state) {
    const f = state.food;
    const pct = Math.round((f.food / f.max) * 100);
    this.foodStatus.innerHTML = `
      <div class="bar food"><div class="bar-fill" style="width:${pct}%"></div><div class="bar-text">糧食 ${Math.floor(f.food)} / ${f.max}</div></div>
      <div class="shop-food-note">隊伍 ${f.partySize} 人，每秒消耗 ${f.drain.toFixed(2)}（約 ${f.drain > 0 ? Math.floor(f.food / f.drain / 60) : '∞'} 分鐘後吃完）</div>`;
    this.foodList.replaceChildren(
      ...config.food.items.map((item) => {
        const row = document.createElement('div');
        row.className = 'shop-item';
        row.innerHTML = `
          <div class="shop-swatch food-icon">${item.icon}</div>
          <div class="shop-info">
            <div class="shop-name">${item.name}<span class="shop-level">能量 +${item.energy}</span></div>
            <div class="shop-role">${item.note}</div>
          </div>
        `;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shop-buy';
        const full = f.food >= f.max - 0.5;
        btn.innerHTML = full ? '糧袋已滿' : `購買<br><i class="coin"></i> ${item.price}`;
        btn.disabled = full || state.gold < item.price;
        btn.addEventListener('click', () => this.handlers.onBuyFood(item.id));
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
    this._confirmRelease = null;
    clearTimeout(this._confirmTimer);
    this.overlay.classList.remove('open');
  }
}
