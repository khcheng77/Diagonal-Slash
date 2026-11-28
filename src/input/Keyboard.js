/** 鍵盤狀態（以 KeyboardEvent.code 追蹤，與鍵盤配置／輸入法無關）。 */
export class Keyboard {
  constructor(target = window) {
    this.down = new Set();
    target.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    // 失焦時清空，避免按鍵「卡住」
    window.addEventListener('blur', () => this.down.clear());
  }

  isDown(...codes) {
    return codes.some((c) => this.down.has(c));
  }

  /** WASD／方向鍵 → 螢幕方向向量（x 右、y 上），已正規化。 */
  getMoveVector(out = { x: 0, y: 0 }) {
    let x = 0;
    let y = 0;
    if (this.isDown('KeyW', 'ArrowUp')) y += 1;
    if (this.isDown('KeyS', 'ArrowDown')) y -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    const len = Math.hypot(x, y);
    out.x = len ? x / len : 0;
    out.y = len ? y / len : 0;
    return out;
  }
}
