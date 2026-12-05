import * as THREE from 'three';
import { config } from '../config.js';
import createAzureSweep from '../vendor/azureSweep.js';

const _ndc = new THREE.Vector3();

/**
 * 斬擊特效：00GameDevs 的「蒼刃迴斬」（src/vendor/azureSweep.js，MIT）。
 * 一筆有效斬擊揮出 slashFx.launchPx 之後（或放開時），在玩家周圍掃出一圈藍白刀光：
 * - 半徑＝斬擊範圍 slashStats().reach（等級越高圈越大），高度 slashFx.height
 * - 從筆劃起點的方向開始掃，旋轉方向跟著筆劃（繞玩家順時針或逆時針；逆時針用鏡像）
 * - 演出中跟著玩家移動；物件池 maxActive 個，用完就重播最舊的
 * 只是外觀：傷害仍由 CombatSystem 的螢幕空間判定決定。數值在 config.slashFx。
 * 原模型：半徑 3、高度 1（×size），刀頭從角度 −2.35 rad 掃到約 +2.89 rad（x = cos、z = sin，角度增加＝俯視順時針）。
 */
const MODEL_RADIUS = 3;
const MODEL_HEIGHT = 1;
const MODEL_START = -2.35;

export class SlashSweepFx {
  constructor(scene, camera, player, progression) {
    Object.assign(this, { scene, camera, player, progression });
    const c = config.slashFx;
    this.pool = [];
    for (let i = 0; i < c.maxActive; i++) {
      const fx = createAzureSweep({ color: c.color, speed: c.speed, detail: c.detail });
      fx.group.visible = false;
      scene.add(fx.group);
      this.pool.push({ fx, active: false, startedAt: 0 });
    }
    this._clock = 0;
  }

  /**
   * 掃出一圈刀光
   * @param {number} x0 筆劃起點（CSS px）
   * @param {number} y0
   * @param {number} x1 目前位置（CSS px）
   * @param {number} y1
   */
  launch(x0, y0, x1, y1) {
    const c = config.slashFx;
    const pos = this.player.object.position;
    // 玩家在螢幕上的位置：筆劃起點相對玩家的角度＝開始掃的方向
    _ndc.copy(pos).project(this.camera);
    const px = (_ndc.x * 0.5 + 0.5) * window.innerWidth;
    const py = (-_ndc.y * 0.5 + 0.5) * window.innerHeight;
    // 螢幕上的角度近似世界俯視角度（鏡頭在南方往北看：螢幕右＝+x、螢幕下＝+z）
    const a0 = Math.atan2(y0 - py, x0 - px);
    // 繞玩家的旋轉方向：起點→終點的外積（螢幕座標 y 朝下，正值＝順時針）
    const cross = (x0 - px) * (y1 - py) - (y0 - py) * (x1 - px);
    const clockwise = cross >= 0;

    const slot = this.pool.find((s) => !s.active) ?? this.pool.reduce((o, s) => (s.startedAt < o.startedAt ? s : o));
    slot.active = true;
    slot.startedAt = this._clock;
    const g = slot.fx.group;
    const { reach } = this.progression.slashStats();
    const r = (reach * c.radiusFactor) / MODEL_RADIUS;
    // 順時針：原模型的方向；逆時針：z 鏡像（材質是雙面的）
    g.scale.set(r, c.height / MODEL_HEIGHT, clockwise ? r : -r);
    // 讓刀頭的起始角度對準筆劃起點的方向（鏡像時角度也要反過來）
    g.rotation.set(0, clockwise ? MODEL_START - a0 : -MODEL_START - a0, 0);
    g.position.set(pos.x, pos.y, pos.z);
    g.visible = true;
    slot.fx.reset();
  }

  /** 每幀（渲染）推進並跟著玩家；hit-stop 時傳 0 讓刀光定格 */
  update(dt) {
    this._clock += dt;
    const pos = this.player.object.position;
    for (const s of this.pool) {
      if (!s.active) continue;
      s.fx.group.position.set(pos.x, pos.y, pos.z);
      if (dt > 0) s.fx.update(dt);
      if (s.fx.finished || s.fx.elapsed >= config.slashFx.lifetime) {
        s.active = false;
        s.fx.group.visible = false;
      }
    }
  }

  /** 啟動預熱：設成可見、停在中段，讓 renderer.compile 編譯 shader；之後呼叫 endWarmup() */
  beginWarmup() {
    for (const s of this.pool) {
      s.fx.reset();
      s.fx.update(0.3);
      s.fx.group.position.set(0, -50, 0);
      s.fx.group.visible = true;
    }
  }

  endWarmup() {
    for (const s of this.pool) {
      s.active = false;
      s.fx.group.visible = false;
    }
  }
}
