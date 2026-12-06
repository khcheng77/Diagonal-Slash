import { config } from '../config.js';

/**
 * 商店選單：買食物、雷電戒指（解鎖雷電）與雷電寶石（雷電升一級，價格每級翻倍）。
 * 同伴的雇用、升級、解散在冒險者公會（QuestMenu／PartyRoster），復活在教堂（ChapelMenu）。
 * 開著時遊戲暫停（由 Game 控制），選單蓋住整個畫面並攔下指標事件。
 */
export class ShopMenu {
  /**
   * @param {object} handlers
   * @param {() => void} handlers.onClose
   * @param {(id: string) => void} handlers.onBuyFood 買食物
   * @param {() => void} handlers.onBuyLightning 買雷電戒指或雷電寶石
   */
  constructor({ onClose, onBuyFood, onBuyLightning }) {
    this.handlers = { onClose, onBuyFood, onBuyLightning };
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
        <h3 class="shop-section">魔法</h3>
        <div class="shop-list shop-magic"></div>
        <button type="button" class="pause-primary" data-action="close">離開商店</button>
        <p class="pause-note">隊伍越多人吃得越快。雇用、升級、解散同伴請到冒險者公會；復活同伴請到教堂。</p>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.foodList = this.overlay.querySelector('.shop-food');
    this.foodStatus = this.overlay.querySelector('.shop-food-status');
    this.magicList = this.overlay.querySelector('.shop-magic');
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /** @param {{gold:number, food:object, lightning:{level:number, maxLevel:number, price:number|null, damage:number, cooldown:number, chains:number, next:object|null}}} state */
  render(state) {
    this.goldEl.textContent = String(state.gold);
    this._renderFood(state);
    this._renderMagic(state);
  }

  /** 魔法：還沒有雷電戒指時賣戒指，有了之後賣雷電寶石（升一級，價格每級翻倍） */
  _renderMagic(state) {
    const L = state.lightning;
    const s = config.magic.shop;
    const owned = L.level > 0;
    const desc = (st) => `傷害 ${st.damage.toFixed(1)}，冷卻 ${st.cooldown.toFixed(2)} 秒${st.chains > 0 ? `，連鎖 ${st.chains} 隻` : ''}`;
    const row = document.createElement('div');
    row.className = 'shop-item';
    row.innerHTML = owned
      ? `<div class="shop-swatch food-icon">${s.gemIcon}</div>
         <div class="shop-info">
           <div class="shop-name">${s.gemName}<span class="shop-level">雷電 Lv ${L.level}${L.price == null ? '（滿級）' : ''}</span></div>
           <div class="shop-role">讓雷電魔法升一級；每升一級，下一顆的價格翻倍</div>
           <div class="shop-stat">目前：${desc(L)}${L.next ? `<br>升級後：${desc(L.next)}` : ''}</div>
         </div>`
      : `<div class="shop-swatch food-icon">${s.ringIcon}</div>
         <div class="shop-info">
           <div class="shop-name">${s.ringName}</div>
           <div class="shop-role">戴上就能使用雷電魔法（右下角 ⚡，點怪物劈出閃電）</div>
           <div class="shop-stat">Lv 1：${desc(L)}</div>
         </div>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shop-buy';
    if (L.price == null) {
      btn.textContent = '滿級';
      btn.disabled = true;
    } else {
      btn.innerHTML = `購買<br><i class="coin"></i> ${L.price}`;
      btn.disabled = state.gold < L.price;
      btn.addEventListener('click', () => this.handlers.onBuyLightning());
    }
    row.appendChild(btn);
    this.magicList.replaceChildren(row);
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
