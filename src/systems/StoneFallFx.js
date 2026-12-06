import * as THREE from 'three';
import createFireGodSword, { defaultOptions } from '../vendor/fireGodSword.js';
import { config } from '../config.js';

/** 只更新面向鏡頭的煙與火花，不真的畫（遊戲自己 render 一次就好） */
const NO_RENDER = { render() {} };
/** 原檔的時間軸（速度 1）：落地、爆開、結束 */
export const SWORD_TIMES = { landing: 6.25, detonation: 8.25, duration: 12.45 };

/**
 * 蒼石墜落的特效：00GameDevs 火神劍墜落（MIT，src/vendor/fireGodSword.js，原封不動）。
 * 原檔是約 80 公尺半徑的大場面：外面包一層 group 縮放到 config.stoneFall.blastRadius；
 * 顏色用模組自己的選項換成蒼藍色（config.stoneFall.colors）。
 * 原模組的 fx.render(renderer, scene, camera) 會把煙與火花轉向鏡頭再畫一次整個場景：
 * 這裡傳一個不畫圖的 renderer，只做轉向，畫面照樣由遊戲的 renderer.render 畫。
 * 只有一個（同時只能放一次），約 26 個 draw call；啟動時 prewarm 預熱 shader。
 */
export class StoneFallFx {
  constructor(scene) {
    const c = config.stoneFall;
    this.root = new THREE.Group();
    this.root.name = 'stone-fall';
    this.root.visible = false;
    this.root.scale.setScalar(c.blastRadius / c.modelRadius);
    this.fx = createFireGodSword({ ...defaultOptions, ...(c.colors ?? {}), speed: c.speed, glowIntensity: c.glowIntensity });
    this.root.add(this.fx.group);
    scene.add(this.root);
    this.active = false;
    this._traversed = false;
  }

  /** 原檔時間（秒）換成遊戲時間 */
  static gameTime(t) {
    return t / config.stoneFall.speed;
  }

  start(pos) {
    this.root.position.copy(pos);
    this.fx.reset();
    this.root.visible = true;
    this.active = true;
  }

  /** 每幀：推進動畫、把煙與火花轉向鏡頭 */
  update(dt, camera) {
    if (!this.active) return;
    if (dt > 0) this.fx.update(dt);
    // 模組在第一次播放時才建立內容：建好後關掉視錐剔除（粒子的包圍盒不可靠）
    if (!this._traversed && this.fx.elapsed > 0) {
      this.fx.group.traverse((o) => (o.frustumCulled = false));
      this._traversed = true;
    }
    this.root.updateMatrixWorld(true);
    this.fx.render(NO_RENDER, null, camera);
    if (this.fx.finished) this.stop();
  }

  stop() {
    this.active = false;
    this.root.visible = false;
  }

  /** 預熱：各階段各編譯一次 shader */
  prewarm(renderer, scene, camera, pos) {
    this.root.position.copy(pos);
    this.root.visible = true;
    for (const t of [1, 4, SWORD_TIMES.landing + 0.2, SWORD_TIMES.detonation + 0.4, 10]) {
      this.fx.seek(t);
      this.fx.group.traverse((o) => (o.frustumCulled = false));
      this.root.updateMatrixWorld(true);
      this.fx.render(NO_RENDER, null, camera);
      renderer.compile(scene, camera);
    }
    this._traversed = true;
    this.fx.reset();
    this.root.visible = false;
  }
}
