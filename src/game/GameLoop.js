import { config } from '../config.js';

/**
 * 固定時間步長的遊戲迴圈。
 * - update(dt) 以固定的 dt 呼叫（可能一幀呼叫多次或零次）
 * - render(alpha, frameDt) 每幀呼叫一次，alpha 為 0..1 的插值係數
 */
export class GameLoop {
  constructor({ update, render }) {
    this.update = update;
    this.render = render;
    this.step = config.loop.fixedStep;
    this.accumulator = 0;
    this.lastTime = 0;
    this.running = false;
    this._frame = this._frame.bind(this);

    // 分頁切回時不要一次補一大段時間
    document.addEventListener('visibilitychange', () => {
      this.lastTime = performance.now();
      this.accumulator = 0;
    });
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    requestAnimationFrame(this._frame);
  }

  stop() {
    this.running = false;
  }

  _frame(now) {
    if (!this.running) return;
    requestAnimationFrame(this._frame);

    // 恢復（start）後第一幀的 rAF 時間戳可能比 start() 時的 performance.now() 早：不讓時間差變成負的
    const frameDt = Math.max(0, Math.min((now - this.lastTime) / 1000, config.loop.maxFrameTime));
    this.lastTime = now;
    this.accumulator += frameDt;

    let steps = 0;
    while (this.accumulator >= this.step && steps < config.loop.maxSubSteps) {
      this.update(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    // 子步數用完仍有剩餘：丟棄，避免越積越多
    if (steps >= config.loop.maxSubSteps) this.accumulator = 0;

    this.render(this.accumulator / this.step, frameDt);
  }
}
