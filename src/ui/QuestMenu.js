import { config } from '../config.js';
import { PartyRoster } from './PartyRoster.js';
import { MenuTabs } from './MenuTabs.js';

/**
 * 冒險者公會的選單，兩個分頁：
 * - 任務：這間公會可以接的任務（說明、報酬、失敗賠償）、進行中的任務與「放棄」
 * - 組隊：雇用、升級、解散（PartyRoster；復活在教堂）
 * 一次只能接一個任務。開著時遊戲暫停（由 Game 控制），選單蓋住整個畫面並攔下指標事件。
 */
export class QuestMenu {
  /**
   * @param {object} handlers
   * @param {(id: string) => void} handlers.onAccept
   * @param {() => void} handlers.onAbandon
   * @param {() => void} handlers.onClose
   * @param {(kind: string) => void} handlers.onBuyCompanion 雇用／升級同伴
   * @param {(kind: string) => void} handlers.onRelease 解散同伴
   * @param {(kind: string, level: number) => string} handlers.describe 同伴在某等級的能力說明
   */
  constructor({ onAccept, onAbandon, onClose, onBuyCompanion, onRelease, describe }) {
    this.handlers = { onAccept, onAbandon, onClose };
    this.isOpen = false;
    this._confirm = false;
    this._timer = null;
    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay shop-overlay quest-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel shop-panel" role="dialog" aria-modal="true" aria-labelledby="quest-title">
        <h2 id="quest-title">冒險者公會</h2>
        <div class="quest-village"></div>
        <div class="shop-gold"><i class="coin"></i><b></b></div>
        <div class="menu-tabs"></div>
        <div data-pane="quests">
          <div class="quest-active"></div>
          <div class="shop-list quest-list"></div>
          <p class="pause-note">一次只能接一個任務。完成得到報酬；失敗或放棄要賠償報酬的一半（金幣不夠就記成欠款）。</p>
        </div>
        <div data-pane="party">
          <div class="shop-list quest-party"></div>
          <p class="pause-note">同伴會自動跟著你戰鬥，攻擊力隨你的斬擊傷害成長；解散不退費，再雇用要從 Lv1 開始。倒下的同伴請到教堂復活。</p>
        </div>
        <button type="button" class="pause-primary" data-action="close">離開公會</button>
      </div>
    `;
    document.body.appendChild(this.overlay);
    this.tabs = new MenuTabs(this.overlay.querySelector('.shop-panel'), [
      { id: 'quests', label: '📜 任務' },
      { id: 'party', label: '🛡 組隊' },
    ]);
    this.villageEl = this.overlay.querySelector('.quest-village');
    this.goldEl = this.overlay.querySelector('.shop-gold b');
    this.activeEl = this.overlay.querySelector('.quest-active');
    this.list = this.overlay.querySelector('.quest-list');
    this.party = new PartyRoster(this.overlay.querySelector('.quest-party'), {
      onBuy: onBuyCompanion,
      onRelease,
      describe,
      isOpen: () => this.isOpen,
    });
    this.overlay.querySelector('[data-action="close"]').addEventListener('click', () => this.handlers.onClose());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onClose();
    });
  }

  /**
   * @param {{village:string, gold:number, active:{title:string, line:string, penalty:number}|null,
   *   offers:{id:string, kind:string, title:string, desc:string, detail:string, reward:number, penalty:number}[]}} state
   */
  render(state) {
    this._state = state;
    this.villageEl.textContent = state.village;
    this.goldEl.textContent = String(state.gold);
    this.party.render({ gold: state.gold, items: state.party });
    if (state.active) {
      this.activeEl.innerHTML = `
        <h3 class="shop-section">進行中</h3>
        <div class="shop-item quest-current">
          <div class="shop-swatch quest-icon">📜</div>
          <div class="shop-info">
            <div class="shop-name">${state.active.title}</div>
            <div class="shop-role">${state.active.line}</div>
          </div>
        </div>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shop-release quest-abandon';
      btn.classList.toggle('confirm', this._confirm);
      btn.innerHTML = this._confirm ? '確定？' : `放棄<br>賠 ${state.active.penalty}`;
      btn.addEventListener('click', () => this._abandonClicked());
      this.activeEl.querySelector('.quest-current').appendChild(btn);
    } else {
      this.activeEl.replaceChildren();
    }
    this.list.replaceChildren(
      ...(state.offers.length
        ? state.offers.map((o) => {
            const row = document.createElement('div');
            row.className = 'shop-item';
            row.innerHTML = `
              <div class="shop-swatch quest-icon">${o.kind === 'royal' ? '👑' : o.kind === 'escort' ? '🐎' : '⚔'}</div>
              <div class="shop-info">
                <div class="shop-name">${o.title}</div>
                <div class="shop-role">${o.desc}</div>
                <div class="shop-stat">${o.detail}<br>報酬 <i class="coin"></i> ${o.reward}・失敗賠償 ${o.penalty}</div>
              </div>`;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'shop-buy';
            btn.innerHTML = o.locked ? '未解鎖' : state.active ? '已有<br>任務' : `接受<br><i class="coin"></i> ${o.reward}`;
            btn.disabled = !!state.active || !!o.locked;
            if (o.locked) row.classList.add('locked');
            btn.addEventListener('click', () => this.handlers.onAccept(o.id));
            row.appendChild(btn);
            return row;
          })
        : [Object.assign(document.createElement('p'), { className: 'shop-food-note', textContent: '這間公會目前沒有任務。' })]),
    );
  }

  /** 放棄要按兩次（失敗要賠錢，避免誤觸） */
  _abandonClicked() {
    clearTimeout(this._timer);
    if (this._confirm) {
      this._confirm = false;
      this.handlers.onAbandon();
      return;
    }
    this._confirm = true;
    this.render(this._state);
    this._timer = setTimeout(() => {
      this._confirm = false;
      if (this.isOpen) this.render(this._state);
    }, config.quests.abandonConfirmTime * 1000);
  }

  open(state) {
    this.isOpen = true;
    this._confirm = false;
    this.render(state);
    this.overlay.classList.add('open');
  }

  close() {
    this.isOpen = false;
    this._confirm = false;
    clearTimeout(this._timer);
    this.party.reset();
    this.overlay.classList.remove('open');
  }
}
