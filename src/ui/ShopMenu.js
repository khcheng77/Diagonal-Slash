import { config } from '../config.js';

/**
 * 商店選單：買食物（同伴的雇用、升級、復活、解散在冒險者公會，見 QuestMenu／PartyRoster）。
 * 開著時遊戲暫停（由 Game 控制），選單蓋住整個畫面並攔下指標事件。
 */
export class ShopMenu {
  /**
   * @param {object} handlers
   * @param {() => void} handlers.onClose
   * @param {(id: string) => void} handlers.onBuyFood 買食物
   */
  constructor({ onClose, onBuyFood }) {
    this.handlers = { onClose, onBuyFood };
    this.isOpen = false;

    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay shop-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel shop-panel" role="dialog" aria-modal="true" aria-labelledby="shop-title">
        <h2 id="shop-title">商店</h2>
        <div class="shop-gold"><i class="coin"></i><b></b></div>
        <h3 class="shop-section">食物</h3>
        <div class="shop-food-status"></div>
        <div class="shop-list shop-food"></div>
        <button type="button" class="pause-primary" data-action="close">離開商店</button>
        <p class="pause-note">隊伍越多人吃得越快。想雇用、升級、復活或解散同伴，請到冒險者公會。</p>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.foodList = this.overlay.querySelector('.shop-food');
    this.foodStatus = this.overlay.querySelector('.shop-food-status');
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /** @param {{gold:number, food:object}} state */
  render(state) {
    this.goldEl.textContent = String(state.gold);
    this._renderFood(state);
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
    this.overlay.classList.remove('open');
  }
}
