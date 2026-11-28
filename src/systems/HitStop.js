import { config } from '../config.js';

/** 命中停頓：短時間內暫停遊戲邏輯，讓打擊感更紮實。 */
export class HitStop {
  constructor() {
    this.remaining = 0;
  }

  trigger(duration = config.feedback.hitStop) {
    this.remaining = Math.min(this.remaining + duration, config.feedback.hitStopMax);
  }

  /** 每個邏輯步呼叫；回傳 true 表示這一步要跳過（停頓中）。 */
  consume(dt) {
    if (this.remaining <= 0) return false;
    this.remaining -= dt;
    return true;
  }
}
