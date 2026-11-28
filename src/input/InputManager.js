import { Keyboard } from './Keyboard.js';
import { VirtualJoystick } from './VirtualJoystick.js';

/** 彙整各種輸入來源，提供遊戲邏輯使用的統一介面。 */
export class InputManager {
  constructor(surface) {
    this.keyboard = new Keyboard();
    this.joystick = new VirtualJoystick(surface);
    this._move = { x: 0, y: 0 };

    // 長按不跳出選單（手機與右鍵）
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** 螢幕方向的移動輸入（x 右、y 上），長度 0..1。搖桿優先。 */
  getMove() {
    if (this.joystick.active) {
      this._move.x = this.joystick.value.x;
      this._move.y = this.joystick.value.y;
      return this._move;
    }
    return this.keyboard.getMoveVector(this._move);
  }
}
