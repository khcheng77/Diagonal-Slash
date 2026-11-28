/** 畫面中央的提示橫幅（升級、倒下等）。再次呼叫會重新播放動畫。 */
export class Banner {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'banner';
    document.body.appendChild(this.el);
  }

  /**
   * @param {string} title
   * @param {string[]} [lines]
   * @param {'gold'|'red'} [tone]
   */
  show(title, lines = [], tone = 'gold') {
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
