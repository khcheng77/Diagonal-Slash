/** 播放一則橫幅的時間（秒），需與 CSS 的 banner 動畫長度一致 */
const SHOW_TIME = 2.2;
/** 正在播放時，後來的橫幅最多排隊幾則（多的丟掉，避免一直跳） */
const MAX_QUEUE = 2;

/**
 * 畫面中央的提示橫幅（升級、倒下、Boss 等）。
 * 正在播放時，新的橫幅會排隊，等上一則播完再顯示（例如擊敗 Boss 後緊接著升級）。
 */
export class Banner {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'banner';
    document.body.appendChild(this.el);
    this.queue = [];
    this.busyUntil = 0;
    this._timer = null;
  }

  /**
   * @param {string} title
   * @param {string[]} [lines]
   * @param {'gold'|'red'} [tone]
   */
  show(title, lines = [], tone = 'gold') {
    const now = performance.now() / 1000;
    if (now < this.busyUntil) {
      if (this.queue.length < MAX_QUEUE) this.queue.push([title, lines, tone]);
      if (!this._timer) this._timer = setTimeout(() => this._next(), (this.busyUntil - now) * 1000);
      return;
    }
    this._play(title, lines, tone);
  }

  _next() {
    this._timer = null;
    const item = this.queue.shift();
    if (!item) return;
    this._play(...item);
    if (this.queue.length) this._timer = setTimeout(() => this._next(), SHOW_TIME * 1000);
  }

  _play(title, lines, tone) {
    this.busyUntil = performance.now() / 1000 + SHOW_TIME * 0.8; // 最後淡出的部分可以被下一則接上
    this.el.replaceChildren();
    const h = document.createElement('div');
    h.className = 'banner-title';
    h.textContent = title;
    this.el.appendChild(h);
    for (const line of lines) {
      const d = document.createElement('div');
      d.className = 'banner-line';
      d.textContent = line;
      this.el.appendChild(d);
    }
    this.el.dataset.tone = tone;
    this.el.classList.remove('show');
    void this.el.offsetWidth;
    this.el.classList.add('show');
  }
}
