import { config } from '../config.js';
import { rivers, roads } from '../game/waterways.js';
import { ridges } from '../game/baseTerrain.js';

/**
 * 小地圖：山脊（褐色帶）、河流（藍）、道路（土黃）、村莊（圓點＋名稱）、區域魔王巢穴（紅色菱形；開戰中閃爍、擊敗後變灰）與玩家（朝向箭頭）。
 * 鏡頭方位固定（畫面上方 = 世界 -z），所以地圖不用旋轉：世界 x → 右、世界 z → 下。
 * 村莊是靜態的，先畫在離屏 canvas；每 updateInterval 秒只重畫巢穴與玩家標記。
 * 不攔截指標事件（手機上蓋在斬擊區也不影響操作）。
 */
export class Minimap {
  constructor() {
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
    this.resize();
    window.addEventListener('resize', () => this.resize());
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
    for (const c of [this.el, this.base]) {
      c.width = Math.round(css * dpr);
      c.height = Math.round(css * dpr);
    }
    this._drawBase(this._current ?? null);
    this._px = -1; // 下次 update 立即重畫
  }

  /** 世界座標 → 地圖 CSS px（超出範圍時貼在邊緣） */
  _toMap(x, z, inset = 0) {
    const s = this.css;
    const u = ((x - this.cx) / this.span + 0.5) * s;
    const v = ((z - this.cz) / this.span + 0.5) * s;
    return [Math.min(Math.max(u, inset), s - inset), Math.min(Math.max(v, inset), s - inset)];
  }

  _drawBase(currentVillage) {
    const m = config.minimap;
    const ctx = this.base.getContext('2d');
    const s = this.css;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = m.background;
    ctx.beginPath();
    ctx.roundRect(1, 1, s - 2, s - 2, 10);
    ctx.fill();
    ctx.strokeStyle = m.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 河流與道路（裁在圓角框內）
    ctx.save();
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const line = (pts, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const u = ((p.x - this.cx) / this.span + 0.5) * s;
        const v = ((p.z - this.cz) / this.span + 0.5) * s;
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

    const font = Math.max(10, Math.round(s / 14));
    ctx.font = `bold ${font}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    // 教堂：小十字；地圖範圍外的貼在邊緣、半透明（看得出方向）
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
    // 村莊的城牆／圍欄（圓圈）
    for (const v of this.villages) {
      if (!v.walls) continue;
      const [x, y] = this._toMap(v.x, v.z);
      ctx.strokeStyle = v.walls === 'stone' ? m.stoneWallColor : m.fenceColor;
      ctx.lineWidth = Math.max(1.5, s / (v.walls === 'stone' ? 60 : 80));
      ctx.beginPath();
      ctx.arc(x, y, Math.max(m.villageMinRadius + 2, ((v.radius + config.walls.offset) / this.span) * s), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const v of this.villages) {
      const [x, y] = this._toMap(v.x, v.z);
      const r = Math.max(m.villageMinRadius, ((v.radius * 0.65) / this.span) * s); // 比牆小一圈，牆的圓圈才看得到
      const current = v.name === currentVillage;
      ctx.fillStyle = current ? m.currentVillageColor : m.villageColor;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillStyle = m.labelColor;
      // 名稱放在圓點下方；太靠近底部就放上方
      const below = y + r + 2 + font < s - 3;
      const ty = below ? y + r + 2 : y - r - 2 - font;
      const tx = Math.min(Math.max(x, font * 1.6), s - font * 1.6);
      ctx.strokeText(v.name, tx, ty);
      ctx.fillText(v.name, tx, ty);
    }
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
   * @param {number} yaw 玩家朝向（atan2(dx, dz)）
   * @param {string|null} currentVillage 目前所在的村莊名稱
   * @param {{x:number, z:number, monster: object|null, respawnTimer: number}[]} lairs 區域魔王巢穴狀態
   * @param {{x:number, z:number, kind:'caravan'|'goal'|'enemy'}[]} quest 進行中任務的標記（商隊、目的地、大軍）
   */
  update(dt, pos, yaw, currentVillage, lairs = [], quest = [], king = null) {
    if (currentVillage !== this._current) {
      this._current = currentVillage;
      this._drawBase(currentVillage);
      this._px = -1;
    }
    this._timer -= dt;
    if (this._timer > 0 && this._px >= 0) return;
    this._timer = config.minimap.updateInterval;
    this._blink = !this._blink;
    const [x, y] = this._toMap(pos.x, pos.z, 5);
    const lairState = lairs.map((l) => (l.respawnTimer > 0 ? 'd' : l.monster?.engaged ? (this._blink ? 'E' : 'e') : 'a')).join('');
    const questKey = quest.map((q) => this._toMap(q.x, q.z, 3).map(Math.round).join(':')).join(';');
    const kingState = !king?.unlocked ? '' : king.monster?.engaged ? (this._blink ? 'E' : 'e') : 'a';
    const key = `${Math.round(x * 4)},${Math.round(y * 4)},${Math.round(yaw * 8)},${lairState},${questKey},${kingState}`;
    if (key === this._px) return;
    this._px = key;

    const ctx = this.ctx;
    const s = this.css;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.el.width, this.el.height);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._drawLairs(lairs, lairState);
    this._drawQuest(quest);
    if (kingState) this._drawKing(king, kingState);
    // 玩家：朝向箭頭（世界方向 (sin yaw, cos yaw) → 地圖 (x 右, z 下)）
    const size = Math.max(7, s / 14);
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(Math.cos(yaw), Math.sin(yaw)));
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
