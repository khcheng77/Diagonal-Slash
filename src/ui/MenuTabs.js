/**
 * 選單裡的分頁（商店：食物／魔戒；冒險者公會：任務／組隊）。
 * root 裡放一個 `.menu-tabs` 容器與幾個 `[data-pane="id"]` 區塊；點分頁按鈕只顯示對應的區塊。
 * 記住上次選的分頁（重開選單時停在同一頁）。
 */
export class MenuTabs {
  /**
   * @param {HTMLElement} root 選單面板
   * @param {{id: string, label: string}[]} tabs
   */
  constructor(root, tabs) {
    this.root = root;
    this.bar = root.querySelector('.menu-tabs');
    this.bar.setAttribute('role', 'tablist');
    this.buttons = new Map(
      tabs.map((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-tab';
        b.setAttribute('role', 'tab');
        b.textContent = t.label;
        b.addEventListener('click', () => this.select(t.id));
        this.bar.appendChild(b);
        return [t.id, b];
      }),
    );
    this.select(tabs[0].id);
  }

  select(id) {
    this.current = id;
    for (const [tid, b] of this.buttons) {
      b.classList.toggle('active', tid === id);
      b.setAttribute('aria-selected', String(tid === id));
    }
    for (const pane of this.root.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== id;
  }
}
