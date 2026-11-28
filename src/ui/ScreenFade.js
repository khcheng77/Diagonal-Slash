import { config } from '../config.js';

/**
 * 全畫面淡入淡出（玩家倒下時）。蓋在遊戲畫面與 HUD 上、暫停選單之下；
 * 有顏色時攔下指標事件，避免黑畫面中誤觸斬擊或搖桿。
 */
export class ScreenFade {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'screen-fade';
    this.el.style.background = config.respawn.fadeColor;
    this.el.innerHTML = '<div class="screen-fade-text"></div>';
    this.textEl = this.el.querySelector('.screen-fade-text');
    document.body.appendChild(this.el);
    this._alpha = -1;
  }

  /** @param {number} alpha 0..1 */
  set(alpha, text = '') {
    if (alpha !== this._alpha) {
      this._alpha = alpha;
      this.el.style.opacity = String(alpha);
      this.el.classList.toggle('active', alpha > 0);
    }
    if (this.textEl.textContent !== text) this.textEl.textContent = text;
  }
}
