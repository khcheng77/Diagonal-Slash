import { config } from '../config.js';

/**
 * 斬擊輸入：滑鼠左鍵拖曳（整個畫面）或手指滑動（搖桿周圍以外的地方）。
 * - 以 pointerId 追蹤，每根手指是獨立的一筆劃，不會和搖桿互相干擾
 * - 產出兩種資料：
 *   1. segments：自上次 consume 以來的新線段（給 CombatSystem 判定）
 *   2. trails：帶時間戳的點（給 SlashTrail 畫刀光）
 *   3. taps：輕點（按下到放開很快、幾乎沒移動）
 *   4. presses／held：選魔法或弓箭時，按下的位置與按住中的手指位置（按下就射、按住連發）
 */
export class SlashInput {
  constructor(surface) {
    this.surface = surface;
    this.active = new Map(); // pointerId -> stroke
    this.trails = []; // { points: [{x, y, t}], ended }
    this._segments = [];
    this._taps = [];
    this._presses = [];
    this._nextStrokeId = 1;
    /** 選斬擊以外的攻擊方式時為 false：還是會偵測輕點，但不產生斬擊線段與刀光 */
    this.slashEnabled = true;
    /** @type {(x:number, y:number) => boolean} 觸控時保留給搖桿的位置（Game 注入） */
    this.isReserved = () => false;
    /** @type {null | ((x:number, y:number) => boolean)} 回傳 true 就把這次按下整個吃掉（例如蒼石墜落選落點；Game 注入） */
    this.interceptPress = null;

    surface.addEventListener('pointerdown', (e) => this._onDown(e));
    surface.addEventListener('pointermove', (e) => this._onMove(e));
    surface.addEventListener('pointerup', (e) => this._onUp(e));
    surface.addEventListener('pointercancel', (e) => this._onUp(e));
  }

  _accepts(e) {
    if (e.pointerType === 'mouse') return e.button === 0;
    // 觸控／觸控筆：搖桿周圍以外的地方都可以斬擊、輕點
    return !this.isReserved(e.clientX, e.clientY);
  }

  _onDown(e) {
    if (!this._accepts(e) || this.active.has(e.pointerId)) return;
    if (this.interceptPress?.(e.clientX, e.clientY)) {
      e.preventDefault();
      return;
    }
    this.surface.setPointerCapture?.(e.pointerId);
    const t = e.timeStamp / 1000;
    const trail = { points: [{ x: e.clientX, y: e.clientY, t, weak: false }], ended: false };
    if (this.slashEnabled) this.trails.push(trail);
    else this._presses.push({ x: e.clientX, y: e.clientY });
    this.active.set(e.pointerId, {
      id: this._nextStrokeId++,
      x: e.clientX,
      y: e.clientY,
      t,
      trail,
      x0: e.clientX, // 輕點判定：起點、起始時間、最大位移
      y0: e.clientY,
      t0: t,
      moved: 0,
    });
    e.preventDefault();
  }

  _onMove(e) {
    const stroke = this.active.get(e.pointerId);
    if (!stroke) return;
    // 合併事件（coalesced）讓快速滑動的軌跡更平滑、判定不漏
    const events = e.getCoalescedEvents?.() ?? [];
    if (events.length === 0) events.push(e);
    for (const ev of events) this._addPoint(stroke, ev.clientX, ev.clientY, ev.timeStamp / 1000);
    e.preventDefault();
  }

  /**
   * @param {number} t 事件本身的時間戳（秒）。用事件時間而非處理當下的時間，
   *   速度才不會受幀率影響（瀏覽器會把 pointer 事件對齊到幀才派送）。
   */
  _addPoint(stroke, x, y, t) {
    const dx = x - stroke.x;
    const dy = y - stroke.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    // 時間差下限，避免時間戳相同時速度爆大
    const dt = Math.max(t - stroke.t, 1 / 240);
    const point = { x, y, t, weak: false };
    stroke.moved = Math.max(stroke.moved, Math.hypot(x - stroke.x0, y - stroke.y0));
    if (!this.slashEnabled) {
      stroke.x = x;
      stroke.y = y;
      stroke.t = t;
      return;
    }
    this._segments.push({
      strokeId: stroke.id,
      point, // CombatSystem 會把不算數的部分標成 weak，刀光畫得較暗
      x0: stroke.x,
      y0: stroke.y,
      x1: x,
      y1: y,
      length: len,
      speed: len / dt,
    });
    stroke.trail.points.push(point);
    stroke.x = x;
    stroke.y = y;
    stroke.t = t;
  }

  _onUp(e) {
    const stroke = this.active.get(e.pointerId);
    if (!stroke) return;
    stroke.trail.ended = true;
    this.active.delete(e.pointerId);
    this._segments.push({ strokeId: stroke.id, ended: true });
    const m = config.magic;
    if (e.type === 'pointerup' && stroke.moved <= m.tapMaxMove && e.timeStamp / 1000 - stroke.t0 <= m.tapMaxTime) {
      this._taps.push({ x: stroke.x0, y: stroke.y0 });
    }
  }

  /** 取出並清空這段期間按下的位置（魔法／弓箭：按下就射） */
  consumePresses() {
    const out = this._presses;
    this._presses = [];
    return out;
  }

  /** 按住中的手指／滑鼠目前的位置（魔法／弓箭：按住連發） */
  held() {
    return [...this.active.values()].map((s) => ({ x: s.x, y: s.y }));
  }

  /** 取出並清空累積的輕點 */
  consumeTaps() {
    const out = this._taps;
    this._taps = [];
    return out;
  }

  /** 取出並清空累積的線段。 */
  consumeSegments() {
    const out = this._segments;
    this._segments = [];
    return out;
  }
}
