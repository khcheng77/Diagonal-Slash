import { config } from '../config.js';
import { MenuTabs } from './MenuTabs.js';

/**
 * 商店選單，兩個分頁：
 * - 食物：糧袋存量、各種食物
 * - 魔戒：雷電／火／水／光箭的戒指（買了才能用該魔法＝Lv1）、寶石（升一級，價格每級翻倍）、賣回（總花費 × sellRatio）
 * 同伴的雇用、升級、解散在冒險者公會（QuestMenu／PartyRoster），復活在教堂（ChapelMenu）。
 * 開著時遊戲暫停（由 Game 控制），選單蓋住整個畫面並攔下指標事件。
 */
export class ShopMenu {
  /**
   * @param {object} handlers
   * @param {() => void} handlers.onClose
   * @param {(id: string) => void} handlers.onBuyFood 買食物
   * @param {(id: string) => void} handlers.onBuyRing 買戒指或寶石
   * @param {(id: string) => void} handlers.onSellRing 賣回戒指
   */
  constructor({ onClose, onBuyFood, onBuyRing, onSellRing }) {
    this.handlers = { onClose, onBuyFood, onBuyRing, onSellRing };
    this.isOpen = false;
    this._confirmSell = null;
    this._confirmTimer = null;

    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay shop-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel shop-panel" role="dialog" aria-modal="true" aria-labelledby="shop-title">
        <h2 id="shop-title">商店</h2>
        <div class="shop-gold"><i class="coin"></i><b></b></div>
        <div class="menu-tabs"></div>
        <div data-pane="food">
          <div class="shop-food-status"></div>
          <div class="shop-list shop-food"></div>
          <p class="pause-note">隊伍越多人吃得越快。</p>
        </div>
        <div data-pane="rings">
          <div class="shop-list shop-rings"></div>
          <p class="pause-note">雷電、火、水、光箭要戴上戒指才能用；寶石讓魔法升一級，每升一級下一顆價格翻倍。<br>賣回拿回這個魔法總花費的 ${Math.round(config.magicRings.sellRatio * 100)}%，等級歸零。</p>
        </div>
        <button type="button" class="pause-primary" data-action="close">離開商店</button>
        <p class="pause-note">雇用、升級、解散同伴請到冒險者公會；復活同伴請到教堂。</p>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.tabs = new MenuTabs(this.overlay.querySelector('.shop-panel'), [
      { id: 'food', label: '🍞 食物' },
      { id: 'rings', label: '💍 魔戒' },
    ]);
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.foodList = this.overlay.querySelector('.shop-food');
    this.foodStatus = this.overlay.querySelector('.shop-food-status');
    this.ringList = this.overlay.querySelector('.shop-rings');
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /** @param {{gold:number, food:object, rings:object[]}} state */
  render(state) {
    this._state = state;
    this.goldEl.textContent = String(state.gold);
    this._renderFood(state);
    this._renderRings(state);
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

  /** 魔戒：每個魔法一列；沒有戒指時賣戒指，有了賣寶石＋可以賣回 */
  _renderRings(state) {
    this.ringList.replaceChildren(
      ...state.rings.map((r) => {
        const { def, level } = r;
        const owned = level > 0;
        const row = document.createElement('div');
        row.className = 'shop-item';
        row.innerHTML = `
          <div class="shop-swatch food-icon">${def.icon}</div>
          <div class="shop-info">
            <div class="shop-name">${owned ? def.gemName : def.ringName}<span class="shop-level">${owned ? `Lv ${level}${r.price == null ? '（滿級）' : ''}` : '未擁有'}</span></div>
            <div class="shop-role">${owned ? `${def.ringName}升一級` : def.note}</div>
            <div class="shop-stat">${owned ? '目前' : 'Lv 1'}：${describe(def.id, r.stats)}${r.next ? `<br>升級後：${describe(def.id, r.next)}` : ''}</div>
          </div>
        `;
        const buy = document.createElement('button');
        buy.type = 'button';
        buy.className = 'shop-buy';
        if (r.price == null) {
          buy.textContent = '滿級';
          buy.disabled = true;
        } else {
          buy.innerHTML = `${owned ? '升級' : '購買'}<br><i class="coin"></i> ${r.price}`;
          buy.disabled = state.gold < r.price;
          buy.addEventListener('click', () => this.handlers.onBuyRing(def.id));
        }
        if (!owned) {
          row.appendChild(buy);
          return row;
        }
        // 有戒指：可以賣回（按兩次才算，避免誤觸）
        const col = document.createElement('div');
        col.className = 'shop-actions';
        col.appendChild(buy);
        const sell = document.createElement('button');
        sell.type = 'button';
        sell.className = 'shop-release';
        const confirming = this._confirmSell === def.id;
        sell.classList.toggle('confirm', confirming);
        sell.innerHTML = confirming ? '確定？' : `賣回 ${r.sell}`;
        sell.addEventListener('click', () => this._sellClicked(def.id));
        col.appendChild(sell);
        row.appendChild(col);
        return row;
      }),
    );
  }

  _sellClicked(id) {
    clearTimeout(this._confirmTimer);
    if (this._confirmSell === id) {
      this._confirmSell = null;
      this.handlers.onSellRing(id);
      return;
    }
    this._confirmSell = id;
    this.render(this._state);
    this._confirmTimer = setTimeout(() => {
      this._confirmSell = null;
      if (this.isOpen) this.render(this._state);
    }, config.companions.releaseConfirmTime * 1000);
  }

  open(state) {
    this.isOpen = true;
    this.render(state);
    this.overlay.classList.add('open');
  }

  close() {
    this.isOpen = false;
    this._confirmSell = null;
    clearTimeout(this._confirmTimer);
    this.overlay.classList.remove('open');
  }
}

/** 魔法能力的一行說明 */
function describe(id, s) {
  const cd = s.cooldown != null ? `，冷卻 ${s.cooldown.toFixed(2)} 秒` : '';
  if (id === 'magic') return `傷害 ${s.damage.toFixed(1)}${cd}${s.chains > 0 ? `，連鎖 ${s.chains} 隻` : ''}`;
  if (id === 'fire') return `傷害 ${s.damage.toFixed(1)}${cd}`;
  if (id === 'water') return `水球 ${s.orbs} 顆，每顆傷害 ${s.damage.toFixed(1)}`;
  return `光箭 ${s.arrows} 支，每支傷害 ${s.damage.toFixed(1)}${cd}`;
}
