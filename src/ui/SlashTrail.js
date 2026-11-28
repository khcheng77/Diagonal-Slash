import { config } from '../config.js';

/**
 * 刀光：畫在 2D canvas 疊層上。
 * 每個點有時間戳，依年齡淡出並變細；用 'lighter' 疊加出發光感（不用 shadowBlur，手機較省）。
 */
export class SlashTrail {
  constructor(slashInput) {
    this.input = slashInput;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'slash-trail';
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this._dirty = false;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, config.render.maxPixelRatio);
    this.canvas.width = Math.round(window.innerWidth * this.dpr);
    this.canvas.height = Math.round(window.innerHeight * this.dpr);
    this._dirty = true;
  }

  render() {
    const cfg = config.trail;
    const now = performance.now() / 1000;
    const trails = this.input.trails;

    // 移除過期的點與軌跡
    for (let i = trails.length - 1; i >= 0; i--) {
      const pts = trails[i].points;
      let firstAlive = 0;
      while (firstAlive < pts.length - 1 && now - pts[firstAlive + 1].t > cfg.fadeTime) firstAlive++;
      if (firstAlive > 0) pts.splice(0, firstAlive);
      const fullyFaded = pts.length === 0 || now - pts[pts.length - 1].t > cfg.fadeTime;
      if (trails[i].ended && fullyFaded) trails.splice(i, 1);
    }

    if (trails.length === 0 && !this._dirty) return;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this._dirty = trails.length > 0;
    if (trails.length === 0) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';

    for (const trail of trails) {
      const pts = trail.points;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const life = 1 - (now - b.t) / cfg.fadeTime;
        if (life <= 0) continue;
        // 越舊越細、越淡
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = `rgba(${cfg.glowColor}, ${cfg.glowAlpha * life})`;
        ctx.lineWidth = cfg.glowWidth * life;
        ctx.stroke();
        ctx.strokeStyle = cfg.coreColor;
        ctx.globalAlpha = life;
        ctx.lineWidth = Math.max(cfg.coreWidth * life, 0.5);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
