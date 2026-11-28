import { config } from '../config.js';

/** 左上角 FPS／draw call 顯示。 */
export class FpsCounter {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'fps';
    this.el.textContent = 'FPS --';
    document.body.appendChild(this.el);
    this.frames = 0;
    this.elapsed = 0;
    this.fps = 0;
  }

  setVisible(visible) {
    this.el.classList.toggle('hidden', !visible);
  }

  /**
   * @param {number} frameDt 這一幀經過的秒數
   * @param {THREE.WebGLRenderer} renderer 用來讀取 draw call 數
   */
  tick(frameDt, renderer) {
    this.frames++;
    this.elapsed += frameDt;
    if (this.elapsed < config.ui.fpsUpdateInterval) return;
    this.fps = Math.round(this.frames / this.elapsed);
    const ms = ((this.elapsed / this.frames) * 1000).toFixed(1);
    const info = renderer.info.render;
    this.el.textContent = `FPS ${this.fps}  ${ms}ms\ndraw ${info.calls}  tri ${info.triangles}`;
    this.frames = 0;
    this.elapsed = 0;
  }
}
