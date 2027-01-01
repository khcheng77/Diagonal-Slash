import createDimensionalRend from '../vendor/dimensionalRend.js';
import { config } from '../config.js';

/**
 * 爆氣時四面八方劃過的斬痕：00GameDevs Rift-Shattering Slashes（裂空碎斬，MIT，src/vendor/dimensionalRend.js）。
 * 原檔的「空間碎片」用 three 的透射（transmission），畫面上有一片就會把整個場景多畫一遍，手機負擔太大，
 * 所以藏掉（移出鏡頭的圖層），只留斬痕：1～2 個 draw call、約 1500 個三角形。
 * 純視覺：傷害與時機仍由 PlayerAbilities.burst() 決定。同時只有一個，連續爆氣就從頭播。
 * 試作中，預設關閉（config.rage.rend.enabled；網址加 ?try=rend 開啟）。
 */
export class RageRendFx {
  constructor(scene) {
    const c = config.rage.rend;
    this.fx = null;
    this.playing = false;
    if (!c.enabled) return;
    this.fx = createDimensionalRend({ color: c.color, speed: c.speed, quantity: c.quantity, detail: c.detail, density: 0.125, panelCount: 0, size: 1, spread: c.spread });
    const g = this.fx.group;
    g.traverse((o) => {
      o.frustumCulled = false;
      const m = o.material;
      if (m && (m.transmission > 0 || m.fragmentShader?.includes('transmissionSamplerMap'))) o.layers.disableAll();
    });
    g.visible = false;
    scene.add(g);
  }

  /** 在 pos（玩家腳下）播放，斬痕的長度跟著爆氣範圍 range 放大 */
  play(pos, range) {
    if (!this.fx) return;
    const c = config.rage.rend;
    this.fx.reset();
    this.fx.group.position.set(pos.x, pos.y + c.lift, pos.z);
    this.fx.group.scale.setScalar(range * c.sizePerRange);
    this.fx.group.visible = true;
    this.playing = true;
  }

  update(dt) {
    if (!this.playing) return;
    this.fx.update(dt);
    if (this.fx.finished) this.clear();
  }

  clear() {
    if (!this.fx) return;
    this.playing = false;
    this.fx.group.visible = false;
  }

  beginWarmup(pos) {
    if (!this.fx) return;
    this.play(pos, 1);
    this.fx.update(0.4);
  }

  endWarmup() {
    this.clear();
  }
}
