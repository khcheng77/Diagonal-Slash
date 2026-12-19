import { config } from '../config.js';
import { rivers, roads } from '../game/waterways.js';
import { ridges } from '../game/baseTerrain.js';

/**
 * 小地圖：山脊（褐色帶）、河流（藍）、道路（土黃）、村莊（圓點＋名稱）、區域魔王巢穴（紅色菱形；開戰中閃爍、擊敗後變灰）與玩家（朝向箭頭）。
 * 跟著視角旋轉：畫面上方＝鏡頭前方（CameraFollow 的 forward／right）；N 標記指著北方（世界 -z）。
 * 河流、道路、山脊、村莊圓點與牆是靜態的，畫在比地圖大 √2 倍的離屏 canvas（轉到任何角度都蓋得滿），
 * 每次重畫時旋轉貼上；文字（村名）、教堂、巢穴、任務、玩家每 updateInterval 秒（旋轉中每幀）重畫，不跟著轉。
 * 拖曳小地圖＝轉動視角（onRotate，地圖內容跟著手指轉），點一下 N＝回到朝北（onReset）。
 * 指標事件只在小地圖自己身上，不會傳到遊戲畫面（斬擊、搖桿）。
 */
export class Minimap {
  /**
   * @param {{forward:{x:number,y:number}, right:{x:number,y:number}, viewYaw:number}} view 鏡頭（CameraFollow）
   * @param {{onRotate:(delta:number)=>void, onReset:()=>void}} handlers
   */
  constructor(view, { onRotate, onReset } = {}) {
    this.view = view;
    this.handlers = { onRotate, onReset };
    const m = config.minimap;
    this.villages = config.villageModels.villages;
    // 涵蓋所有村莊的正方形世界範圍
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const v of this.villages) {
      minX = Math.min(minX, v.x - v.radius);
      maxX = Math.max(maxX, v.x + v.radius);
      minZ = Math.min(minZ, v.z - v.radius);
      maxZ = Math.max(maxZ, v.z + v.radius);
    }
    const span = Math.max(maxX - minX, maxZ - minZ) + m.margin * 2;
    this.cx = (minX + maxX) / 2;
    this.cz = (minZ + maxZ) / 2;
    this.span = span;

    this.el = document.createElement('canvas');
    this.el.className = 'minimap';
    document.body.appendChild(this.el);
    this.ctx = this.el.getContext('2d');
    this.base = document.createElement('canvas');
    this._timer = 0;
    this._current = undefined;
    this._px = -1;
    this._drawnYaw = NaN;
    this._drag = null;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this._bindPointer();
  }

  /** 拖曳轉動視角：手指繞地圖中心轉多少角度，地圖（視角）就轉多少；點 N 回正 */
  _bindPointer() {
    const el = this.el;
    const local = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this._drag) return;
      el.setPointerCapture?.(e.pointerId);
      const [x, y] = local(e);
      const c = this.css / 2;
      this._drag = { id: e.pointerId, x0: x, y0: y, angle: Math.atan2(y - c, x - c), moved: false };
    });
    el.addEventListener('pointermove', (e) => {
      const d = this._drag;
      if (!d || d.id !== e.pointerId) return;
      e.preventDefault();
      const [x, y] = local(e);
      const m = config.minimap;
      if (Math.hypot(x - d.x0, y - d.y0) > m.tapMove) d.moved = true;
      const c = this.css / 2;
      if (Math.hypot(x - c, y - c) < m.dragDeadZone) return;
      const a = Math.atan2(y - c, x - c);
      let delta = a - d.angle;
      delta -= Math.PI * 2 * Math.round(delta / (Math.PI * 2));
      d.angle = a;
      if (d.moved && delta) this.handlers.onRotate?.(delta);
    });
    const end = (e) => {
      const d = this._drag;
      if (!d || d.id !== e.pointerId) return;
      this._drag = null;
      if (d.moved || e.type === 'pointercancel') return;
      const [nx, ny] = this._northPos();
      if (Math.hypot(d.x0 - nx, d.y0 - ny) <= config.minimap.northTapRadius) this.handlers.onReset?.();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /** 旋轉矩陣：世界 (dx, dz) → 地圖 (u 右, v 下) */
  _basis() {
    const f = this.view?.forward ?? { x: 0, y: -1 };
    const r = this.view?.right ?? { x: 1, y: 0 };
    return [r.x, -f.x, r.y, -f.y]; // canvas transform 的 a, b, c, d
  }

  /** N 標記的位置（地圖邊緣、北方的方向） */
  _northPos() {
    const [, , c, d] = this._basis();
    const s = this.css;
    const k = s / 2 - this._northR() - 3;
    // 北方＝世界 (0, -1)：地圖方向 (-c, -d)；貼在正方形邊緣內
    const ux = -c;
    const uy = -d;
    const t = k / Math.max(Math.abs(ux), Math.abs(uy), 1e-6);
    return [s / 2 + ux * t, s / 2 + uy * t];
  }

  _northR() {
    const m = config.minimap;
    return Math.max(6, m.northRadius * (this.css / m.size));
  }

  /** 依螢幕寬度決定大小，重畫靜態圖層 */
  resize() {
    const m = config.minimap;
    const small = window.matchMedia('(max-width: 640px), (orientation: landscape) and (max-height: 500px)').matches; // 與 style.css 的手機版面一致
    const css = small ? m.mobileSize : m.size;
    const dpr = Math.min(window.devicePixelRatio || 1, config.render.maxPixelRatio);
    this.css = css;
    this.dpr = dpr;
    this.el.style.width = `${css}px`;
    this.el.style.height = `${css}px`;
    this.el.width = Math.round(css * dpr);
    this.el.height = Math.round(css * dpr);
    // 靜態圖層比地圖大 √2 倍：旋轉到任何角度都蓋滿地圖
    this.baseCss = Math.ceil(css * Math.SQRT2) + 4;
    this.base.width = Math.round(this.baseCss * dpr);
    this.base.height = Math.round(this.baseCss * dpr);
    this._drawBase(this._current ?? null);
    this._px = -1; // 下次 update 立即重畫
  }

  /** 世界座標 → 地圖 CSS px（依視角旋轉；超出範圍時貼在邊緣） */
  _toMap(x, z, inset = 0) {
    const s = this.css;
    const [a, b, c, d] = this._basis();
    const dx = ((x - this.cx) / this.span) * s;
    const dz = ((z - this.cz) / this.span) * s;
    const u = s / 2 + a * dx + c * dz;
    const v = s / 2 + b * dx + d * dz;
    return [Math.min(Math.max(u, inset), s - inset), Math.min(Math.max(v, inset), s - inset)];
  }

  /** 靜態圖層（不含文字，旋轉後貼上）：世界 → 離屏 canvas 的 CSS px（中心對齊地圖中心，比例與地圖相同） */
  _drawBase(currentVillage) {
    const m = config.minimap;
    const ctx = this.base.getContext('2d');
    const s = this.css;
    const B = this.baseCss;
    const toBase = (x, z) => [((x - this.cx) / this.span) * s + B / 2, ((z - this.cz) / this.span) * s + B / 2];
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, B, B);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const line = (pts, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const [u, v] = toBase(p.x, p.z);
        if (i === 0) ctx.moveTo(u, v);
        else ctx.lineTo(u, v);
      });
      ctx.stroke();
    };
    // 山脊：沿稜線的半透明褐色帶（中間最寬＝最高）
    for (const r of ridges) {
      for (let i = 0; i < r.pts.length - 1; i += 2) {
        const h = Math.sin(Math.PI * r.s[i]) ** r.profilePower;
        line([r.pts[i], r.pts[Math.min(i + 3, r.pts.length - 1)]], Math.max(2, ((r.halfWidth * 1.1 * h) / this.span) * s), m.ridgeColor);
      }
    }
    for (const r of rivers) line(r.pts, Math.max(2, ((r.halfWidth * 2) / this.span) * s * 1.4), m.riverColor);
    for (const r of roads) line(r.pts, Math.max(1.2, s / 110), m.roadColor);
    ctx.restore();

    // 匯入的山谷（Vision PCG）：圓角區塊＋虛線外框
    const imp = config.terrain.imported;
    if (imp.enabled) {
      ctx.beginPath();
      this._valleyPath(ctx, toBase);
      ctx.fillStyle = m.valleyColor;
      ctx.fill();
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = m.valleyBorder;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // 村莊的城牆／圍欄（圓圈）
    for (const v of this.villages) {
      if (!v.walls) continue;
      const [x, y] = toBase(v.x, v.z);
      ctx.strokeStyle = v.walls === 'stone' ? m.stoneWallColor : m.fenceColor;
      ctx.lineWidth = Math.max(1.5, s / (v.walls === 'stone' ? 60 : 80));
      ctx.beginPath();
      ctx.arc(x, y, Math.max(m.villageMinRadius + 2, ((v.radius + config.walls.offset) / this.span) * s), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const v of this.villages) {
      const [x, y] = toBase(v.x, v.z);
      const r = this._villageR(v); // 比牆小一圈，牆的圓圈才看得到
      ctx.fillStyle = v.name === currentVillage ? m.currentVillageColor : m.villageColor;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /** 山谷的外形（和 importedTerrain 一樣的超橢圓）：toMap 把世界座標換成畫布座標 */
  _valleyPath(ctx, toMap) {
    const imp = config.terrain.imported;
    const a = (imp.footprint / 2) * config.minimap.valleyExtent;
    const e = 2 / imp.edgePower;
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const [u, v] = toMap(imp.center.x + Math.sign(c) * Math.abs(c) ** e * a, imp.center.z + Math.sign(s) * Math.abs(s) ** e * a);
      if (i === 0) ctx.moveTo(u, v);
      else ctx.lineTo(u, v);
    }
    ctx.closePath();
  }

  _villageR(v) {
    return Math.max(config.minimap.villageMinRadius, ((v.radius * 0.65) / this.span) * this.css);
  }

  /** 底圖（背景框＋旋轉後的靜態圖層），之後裁在圓角框內畫其他標記 */
  _drawFrame() {
    const m = config.minimap;
    const ctx = this.ctx;
    const s = this.css;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.el.width, this.el.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = m.background;
    ctx.beginPath();
    ctx.roundRect(1, 1, s - 2, s - 2, 10);
    ctx.fill();
    ctx.save();
    ctx.clip();
    const [a, b, c, d] = this._basis();
    ctx.translate(s / 2, s / 2);
    ctx.transform(a, b, c, d, 0, 0);
    ctx.drawImage(this.base, -this.baseCss / 2, -this.baseCss / 2, this.baseCss, this.baseCss);
    ctx.restore();
    ctx.strokeStyle = m.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(1, 1, s - 2, s - 2, 10);
    ctx.stroke();
  }

  /** 教堂（小十字；範圍外的貼邊、半透明）與村名（不跟著轉） */
  _drawLabels() {
    const m = config.minimap;
    const ctx = this.ctx;
    const s = this.css;
    ctx.fillStyle = m.chapelColor;
    for (const c of config.chapel.locations) {
      const k = Math.max(2.5, s / 50);
      const [u, v] = this._toMap(c.x, c.z, k + 2);
      const [ru, rv] = this._toMap(c.x, c.z, -1e6);
      ctx.globalAlpha = ru === u && rv === v ? 1 : 0.55;
      ctx.fillRect(u - k * 0.25, v - k, k * 0.5, k * 2);
      ctx.fillRect(u - k * 0.7, v - k * 0.45, k * 1.4, k * 0.5);
    }
    ctx.globalAlpha = 1;
    const font = Math.max(10, Math.round(s / 14));
    ctx.font = `bold ${font}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillStyle = m.labelColor;
    // 山谷的名稱（區塊中央，字小一點、淡綠色）
    const imp = config.terrain.imported;
    if (imp.enabled) {
      const [x, y] = this._toMap(imp.center.x, imp.center.z, -1e6);
      if (x > 0 && x < s && y > 0 && y < s) {
        ctx.save();
        ctx.font = `bold ${Math.max(9, Math.round(font * 0.85))}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = m.valleyBorder;
        ctx.strokeText(imp.name, x, y);
        ctx.fillText(imp.name, x, y);
        ctx.restore();
      }
    }
    for (const v of this.villages) {
      const [x, y] = this._toMap(v.x, v.z, -1e6);
      if (x < -font || x > s + font || y < -font || y > s + font) continue;
      const r = this._villageR(v);
      // 名稱放在圓點下方；太靠近底部就放上方
      const below = y + r + 2 + font < s - 3;
      const ty = below ? y + r + 2 : y - r - 2 - font;
      const tx = Math.min(Math.max(x, font * 1.6), s - font * 1.6);
      ctx.strokeText(v.name, tx, ty);
      ctx.fillText(v.name, tx, ty);
    }
  }

  /** N 標記：指著北方（點一下回到朝北） */
  _drawNorth() {
    const m = config.minimap;
    const ctx = this.ctx;
    const [x, y] = this._northPos();
    const r = this._northR();
    ctx.fillStyle = 'rgba(20, 16, 12, 0.85)';
    ctx.strokeStyle = m.northColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = m.northColor;
    ctx.font = `bold ${Math.round(r * 1.3)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', x, y + 0.5);
  }

  /** 巢穴：紅色菱形；開戰中閃爍放大、已擊敗（等待重生）變灰 */
  _drawLairs(lairs, state) {
    const m = config.minimap;
    const ctx = this.ctx;
    const base = Math.max(5, m.lairSize * (this.css / m.size));
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(20, 0, 0, 0.85)';
    lairs.forEach((l, i) => {
      const st = state[i];
      const [x, y] = this._toMap(l.x, l.z, 4);
      const r = st === 'E' ? base * 1.45 : base;
      ctx.fillStyle = st === 'd' ? m.lairDefeatedColor : st === 'E' || st === 'e' ? m.lairEngagedColor : m.lairColor;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (st === 'd') {
        // 打叉：已擊敗
        ctx.beginPath();
        ctx.moveTo(x - r * 0.45, y - r * 0.45);
        ctx.lineTo(x + r * 0.45, y + r * 0.45);
        ctx.moveTo(x + r * 0.45, y - r * 0.45);
        ctx.lineTo(x - r * 0.45, y + r * 0.45);
        ctx.stroke();
      }
    });
  }

  /** 中央大魔王：大的紫色菱形＋外框；開戰中閃爍放大 */
  _drawKing(king, state) {
    const m = config.minimap;
    const ctx = this.ctx;
    const base = Math.max(7, m.lairSize * 1.6 * (this.css / m.size));
    const r = state === 'E' ? base * 1.35 : base;
    const [x, y] = this._toMap(king.x, king.z, 6);
    ctx.fillStyle = m.kingColor;
    ctx.strokeStyle = 'rgba(255, 240, 255, 0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  /** 任務標記：目的地＝金色圓圈、商隊＝金色方塊、大軍＝紅點 */
  _drawQuest(quest) {
    const m = config.minimap;
    const ctx = this.ctx;
    const k = this.css / m.size;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(20, 10, 0, 0.9)';
    for (const q of quest) {
      const [x, y] = this._toMap(q.x, q.z, 3);
      if (q.kind === 'enemy') {
        ctx.fillStyle = m.questEnemyColor;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.8, 2.2 * k), 0, Math.PI * 2);
        ctx.fill();
      } else if (q.kind === 'goal') {
        ctx.strokeStyle = m.questColor;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(5, 7 * k), 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(20, 10, 0, 0.9)';
        ctx.lineWidth = 1.5;
      } else {
        const r = Math.max(3, 4.5 * k);
        ctx.fillStyle = m.questColor;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      }
    }
  }

  /**
   * @param {number} dt 實際經過秒數
   * @param {{x:number, z:number}} pos 玩家位置
   * @param {number} heading 玩家朝向（atan2(dx, dz)）
   * @param {string|null} currentVillage 目前所在的村莊名稱
   * @param {{x:number, z:number, monster: object|null, respawnTimer: number}[]} lairs 區域魔王巢穴狀態
   * @param {{x:number, z:number, kind:'caravan'|'goal'|'enemy'}[]} quest 進行中任務的標記（商隊、目的地、大軍）
   */
  update(dt, pos, heading, currentVillage, lairs = [], quest = [], king = null) {
    if (currentVillage !== this._current) {
      this._current = currentVillage;
      this._drawBase(currentVillage);
      this._px = -1;
    }
    this._timer -= dt;
    const yaw = this.view?.viewYaw ?? 0;
    const turning = Math.abs(yaw - this._drawnYaw) > 1e-3 || this._drawnYaw !== this._drawnYaw;
    if (this._timer > 0 && this._px !== -1 && !turning) return; // 旋轉中每幀重畫
    this._timer = config.minimap.updateInterval;
    this._blink = !this._blink;
    const [x, y] = this._toMap(pos.x, pos.z, 5);
    const lairState = lairs.map((l) => (l.respawnTimer > 0 ? 'd' : l.monster?.engaged ? (this._blink ? 'E' : 'e') : 'a')).join('');
    const questKey = quest.map((q) => this._toMap(q.x, q.z, 3).map(Math.round).join(':')).join(';');
    const kingState = !king?.unlocked ? '' : king.monster?.engaged ? (this._blink ? 'E' : 'e') : 'a';
    const key = `${Math.round(x * 4)},${Math.round(y * 4)},${Math.round(heading * 8)},${Math.round(yaw * 500)},${lairState},${questKey},${kingState}`;
    if (key === this._px) return;
    this._px = key;
    this._drawnYaw = yaw;

    const ctx = this.ctx;
    const s = this.css;
    this._drawFrame();
    this._drawLabels();
    this._drawLairs(lairs, lairState);
    this._drawQuest(quest);
    if (kingState) this._drawKing(king, kingState);
    this._drawNorth();
    // 玩家：朝向箭頭（世界方向 (sin heading, cos heading) → 依視角旋轉到地圖）
    const size = Math.max(7, s / 14);
    const [a, b, c, d] = this._basis();
    const hx = Math.sin(heading);
    const hz = Math.cos(heading);
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(b * hx + d * hz, a * hx + c * hz));
    ctx.fillStyle = config.minimap.playerColor;
    ctx.strokeStyle = 'rgba(10, 20, 30, 0.9)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.7, size * 0.65);
    ctx.lineTo(-size * 0.35, 0);
    ctx.lineTo(-size * 0.7, -size * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
