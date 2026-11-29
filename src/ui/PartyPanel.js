import { config } from '../config.js';

/** 右上角的同伴血條；倒下的同伴變灰並標示「倒下」，解散的同伴移除。只在數值改變時更新 DOM。 */
export class PartyPanel {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'party';
    document.body.appendChild(this.el);
    this.rows = new Map();
  }

  /** @param {import('../entities/Companion.js').Companion[]} members */
  update(members) {
    // 解散的同伴：移除那一列
    for (const [kind, row] of this.rows) {
      if (members.some((m) => m.kind === kind)) continue;
      row.el.remove();
      this.rows.delete(kind);
    }
    for (const m of members) {
      let row = this.rows.get(m.kind);
      if (!row) {
        const def = config.companions.types[m.kind];
        const el = document.createElement('div');
        el.className = 'party-member';
        el.innerHTML = `<span class="party-swatch" style="background:${def.color}"></span><span class="party-name">${def.name}</span><span class="party-bar"><i></i></span>`;
        this.el.appendChild(el);
        row = { el, fill: el.querySelector('i'), pct: -1, down: null };
        this.rows.set(m.kind, row);
      }
      const pct = Math.round((m.hp / m.maxHp) * 100);
      if (pct !== row.pct) {
        row.fill.style.width = `${pct}%`;
        row.el.classList.toggle('hurt', pct < 40);
        row.pct = pct;
      }
      if (m.downed !== row.down) {
        row.el.classList.toggle('down', m.downed);
        row.down = m.downed;
      }
    }
  }
}
