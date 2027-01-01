import { config } from '../config.js';

/**
 * 畫質自動降級：預設數值以中高階手機為準；開始 warmup 秒後（避開載入與著色器預熱的卡頓），
 * 每秒算一次平均幀率，連續 sustain 秒不到 minFps 就套用 config.render.quality.low（只降一次）。
 * 暫停或切到背景時遊戲迴圈停住、不會呼叫 update；單幀超過 0.5 秒（剛恢復）不算。
 * 降級改的是 config 裡的即時數值（各系統每次都重新讀）與幾個已建立物件的狀態（陰影貼圖、解析度、特效池上限）。
 */
export class QualityManager {
  constructor(game) {
    this.game = game;
    this.level = 'high';
    this._elapsed = 0;
    this._windowTime = 0;
    this._windowFrames = 0;
    this._slowSeconds = 0;
  }

  update(frameDt) {
    const a = config.render.quality.autoDowngrade;
    if (!a.enabled || this.level !== 'high' || !(frameDt > 0) || frameDt > 0.5) return;
    this._elapsed += frameDt;
    if (this._elapsed < a.warmup) return;
    this._windowTime += frameDt;
    this._windowFrames++;
    if (this._windowTime < 1) return;
    const fps = this._windowFrames / this._windowTime;
    this._windowTime = 0;
    this._windowFrames = 0;
    this._slowSeconds = fps < a.minFps ? this._slowSeconds + 1 : 0;
    if (this._slowSeconds >= a.sustain) this.downgrade();
  }

  /** 換成 low 畫質（也可以在 console 手動呼叫 __game.quality.downgrade()） */
  downgrade() {
    if (this.level === 'low') return;
    this.level = 'low';
    const g = this.game;
    const L = config.render.quality.low;
    const r = config.render;
    r.maxPixelRatio = L.maxPixelRatio;
    g.onResize();
    r.shadowMapSize = L.shadowMapSize;
    r.shadowArea = L.shadowArea;
    const sun = g.world.sun;
    sun.shadow.mapSize.set(L.shadowMapSize, L.shadowMapSize);
    sun.shadow.map?.dispose();
    sun.shadow.map = null; // 下一幀依新的大小重建
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -L.shadowArea;
    cam.right = cam.top = L.shadowArea;
    cam.updateProjectionMatrix();
    config.props.pine.maxNear = L.pineMaxNear;
    g.chunks._instancesDirty = true; // 下一步重新分配精細松樹
    config.villageModels.lod.fullDetailDistance = L.fullDetailDistance;
    config.monster.maxAliveCap = L.monsterCap;
    g.abilities.waterBolts.limit = Math.min(g.abilities.waterBolts.limit, L.waterBolts);
    g.abilities.rain.bolts.limit = Math.min(g.abilities.rain.bolts.limit, L.lightBolts);
    g.chapels.healFx.limit = Math.min(g.chapels.healFx.limit, L.healFx);
    g.waterways.setFine(L.riverFine);
    console.info('畫質自動降級：幀率偏低，改用 config.render.quality.low');
  }
}
