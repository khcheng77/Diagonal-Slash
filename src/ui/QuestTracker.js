/**
 * 進行中任務的小面板：任務名稱、目前狀態、商隊血條或倒數計時、指向目標的箭頭（依目前的視角換算螢幕方向）。
 * 不攔截指標事件。
 */
export class QuestTracker {
  /** @param {{worldToScreenDir:(dx:number, dz:number)=>[number, number]}} [view] 鏡頭（CameraFollow） */
  constructor(view = null) {
    this.view = view;
    this.el = document.createElement('div');
    this.el.className = 'quest-tracker';
    this.el.innerHTML = `
      <div class="quest-head"><span class="quest-arrow">➤</span><b class="quest-name"></b><span class="quest-timer"></span></div>
      <div class="quest-line"></div>
      <div class="quest-bar"><i></i><span></span></div>`;
    document.body.appendChild(this.el);
    this.nameEl = this.el.querySelector('.quest-name');
    this.lineEl = this.el.querySelector('.quest-line');
    this.timerEl = this.el.querySelector('.quest-timer');
    this.arrow = this.el.querySelector('.quest-arrow');
    this.bar = this.el.querySelector('.quest-bar');
    this.barFill = this.bar.querySelector('i');
    this.barText = this.bar.querySelector('span');
    this._last = '';
  }

  /** @param {ReturnType<import('../systems/QuestSystem.js').QuestSystem['status']>} s */
  update(s) {
    this.el.classList.toggle('visible', !!s);
    if (!s) return;
    const key = `${s.title}|${s.line}|${s.timer ?? ''}|${s.bar != null ? Math.round(s.bar * 100) : ''}|${s.urgent}`;
    if (key !== this._last) {
      this._last = key;
      this.nameEl.textContent = s.title;
      this.lineEl.textContent = s.line;
      this.timerEl.textContent = s.timer ?? '';
      this.timerEl.classList.toggle('urgent', !!s.urgent);
      this.bar.style.display = s.bar != null ? '' : 'none';
      if (s.bar != null) {
        const pct = Math.round(s.bar * 100);
        this.barFill.style.width = `${pct}%`;
        this.barFill.classList.toggle('low', s.bar < 0.3);
        this.barText.textContent = `${s.barLabel} ${pct}%`;
      }
    }
    const t = s.target;
    const show = t && t.distance > 6;
    this.arrow.style.visibility = show ? 'visible' : 'hidden';
    if (show) {
      const [sx, sy] = this.view ? this.view.worldToScreenDir(t.dx, t.dz) : [t.dx, t.dz];
      this.arrow.style.transform = `rotate(${Math.atan2(sy, sx)}rad)`;
    }
  }
}
