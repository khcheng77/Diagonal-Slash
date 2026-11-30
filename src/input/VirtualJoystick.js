import { config } from '../config.js';

/**
 * 手機虛擬搖桿。
 * - 只接受觸控／觸控筆（滑鼠留給之後的斬擊）
 * - 固定在左下角，只有按在搖桿周圍（底座半徑 × activationScale 內）才會啟動，
 *   其他地方（包括左半螢幕）留給斬擊與輕點
 * - 以 pointerId 追蹤，只回應「抓住搖桿的那根手指」，其他手指不受影響
 */
export class VirtualJoystick {
  constructor(surface) {
    this.surface = surface;
    this.cfg = config.input.joystick;
    this.pointerId = null;
    this.origin = { x: 0, y: 0 };
    this.value = { x: 0, y: 0 }; // 螢幕方向（x 右、y 上），長度 0..1

    this._buildDom();
    this._placeAtRest();

    // 觸控裝置一開始就顯示；桌機在第一次觸控時才顯示
    if (window.matchMedia('(pointer: coarse)').matches) this.show();

    surface.addEventListener('pointerdown', (e) => this._onDown(e));
    surface.addEventListener('pointermove', (e) => this._onMove(e));
    surface.addEventListener('pointerup', (e) => this._onUp(e));
    surface.addEventListener('pointercancel', (e) => this._onUp(e));
    window.addEventListener('resize', () => {
      if (this.pointerId === null) this._placeAtRest();
    });
  }

  get active() {
    return this.pointerId !== null;
  }

  /** 這個螢幕位置是不是搖桿的觸控範圍 */
  inZone(x, y) {
    if (!window.matchMedia('(pointer: coarse)').matches && !this.base.classList.contains('visible')) return false;
    const { radius, activationScale } = this.cfg;
    return Math.hypot(x - this.rest.x, y - this.rest.y) <= radius * activationScale;
  }

  _buildDom() {
    const { radius, knobRadius } = this.cfg;
    this.base = document.createElement('div');
    this.base.className = 'joystick';
    this.base.style.width = this.base.style.height = `${radius * 2}px`;
    this.knob = document.createElement('div');
    this.knob.className = 'joystick-knob';
    this.knob.style.width = this.knob.style.height = `${knobRadius * 2}px`;
    this.knob.style.margin = `${-knobRadius}px 0 0 ${-knobRadius}px`;
    this.base.appendChild(this.knob);
    document.body.appendChild(this.base);
    // 讀取安全區（env(safe-area-inset-*)）用的隱形元素
    this.safeProbe = document.createElement('div');
    this.safeProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left);padding-bottom:env(safe-area-inset-bottom)';
    document.body.appendChild(this.safeProbe);
  }

  show() {
    this.base.classList.add('visible');
  }

  _setBase(x, y) {
    this.origin.x = x;
    this.origin.y = y;
    const r = this.cfg.radius;
    this.base.style.transform = `translate(${x - r}px, ${y - r}px)`;
  }

  _setKnob(dx, dy) {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  _placeAtRest() {
    const { radius, restMargin } = this.cfg;
    // 避開瀏海（橫向時在左右）與 Home 指示條
    const cs = getComputedStyle(this.safeProbe);
    const left = parseFloat(cs.paddingLeft) || 0;
    const bottom = parseFloat(cs.paddingBottom) || 0;
    this.rest = { x: restMargin + left + radius, y: window.innerHeight - restMargin - bottom - radius };
    this._setBase(this.rest.x, this.rest.y);
    this._setKnob(0, 0);
  }

  _onDown(e) {
    if (e.pointerType === 'mouse') return;
    if (this.pointerId !== null) return; // 已有手指在控制
    this.show();
    if (!this.inZone(e.clientX, e.clientY)) return; // 只有按在搖桿周圍才算

    this.pointerId = e.pointerId;
    this.surface.setPointerCapture?.(e.pointerId);
    this.base.classList.add('active');
    this._update(e.clientX, e.clientY);
    e.preventDefault();
  }

  _onMove(e) {
    if (e.pointerId !== this.pointerId) return;
    this._update(e.clientX, e.clientY);
    e.preventDefault();
  }

  _onUp(e) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.value.x = this.value.y = 0;
    this.base.classList.remove('active');
    this._placeAtRest();
  }

  _update(cx, cy) {
    const { radius, deadZone } = this.cfg;
    const dx = cx - this.origin.x;
    const dy = cy - this.origin.y;
    const dist = Math.hypot(dx, dy);
    const dirX = dist ? dx / dist : 0;
    const dirY = dist ? dy / dist : 0;
    const knobDist = Math.min(dist, radius);
    this._setKnob(dirX * knobDist, dirY * knobDist);

    // 死區之後重新映射到 0..1，讓推桿量是線性的
    const mag = knobDist / radius;
    if (mag < deadZone) {
      this.value.x = this.value.y = 0;
      return;
    }
    const scaled = (mag - deadZone) / (1 - deadZone);
    this.value.x = dirX * scaled;
    this.value.y = -dirY * scaled; // 螢幕 y 向下，轉成向上為正
  }
}
