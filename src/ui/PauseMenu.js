import { config } from '../config.js';

/**
 * 暫停按鈕（右上角）與暫停選單：繼續、音量／音樂音量／靜音、顯示 FPS、操作說明、重新開始。
 * 選單蓋在畫面上方並攔下所有指標事件，暫停時不會誤觸斬擊或搖桿。
 * 最下面有一個不起眼的小符號（config.cheats.symbol）：點了出現輸入框，輸入密技（handlers.onCheat）。
 */

export class PauseMenu {
  /**
   * @param {object} handlers
   * @param {() => void} handlers.onPause
   * @param {() => void} handlers.onResume
   * @param {(settings: object) => void} handlers.onSettingsChange
   * @param {() => void} handlers.onRestart
   * @param {(code: string) => string|null} handlers.onCheat 輸入密技：成功回傳說明文字，否則 null
   */
  constructor({ onPause, onResume, onSettingsChange, onRestart, onCheat }) {
    this.handlers = { onPause, onResume, onSettingsChange, onRestart, onCheat };
    this.isOpen = false;
    this.settings = null;
    this._confirmTimer = null;

    this.button = document.createElement('button');
    this.button.className = 'pause-btn';
    this.button.type = 'button';
    this.button.setAttribute('aria-label', '暫停');
    this.button.innerHTML = '<span></span><span></span>';
    this.button.addEventListener('click', () => this.handlers.onPause());
    document.body.appendChild(this.button);

    this.overlay = document.createElement('div');
    this.overlay.className = 'pause-overlay';
    this.overlay.innerHTML = `
      <div class="pause-panel" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <h2 id="pause-title">暫停</h2>
        <div class="pause-stats"></div>
        <button type="button" class="pause-primary" data-action="resume">繼續遊戲</button>

        <div class="pause-section">
          <label class="pause-row">
            <span>音量</span>
            <input type="range" min="0" max="100" step="1" data-setting="volume" />
            <span class="pause-value" data-value="volume"></span>
          </label>
          <label class="pause-row">
            <span>音樂</span>
            <input type="range" min="0" max="100" step="1" data-setting="musicVolume" />
            <span class="pause-value" data-value="musicVolume"></span>
          </label>
          <label class="pause-row pause-check">
            <input type="checkbox" data-setting="muted" /><span>靜音</span>
          </label>
          <label class="pause-row pause-check">
            <input type="checkbox" data-setting="showFps" /><span>顯示 FPS</span>
          </label>
        </div>

        <details class="pause-section pause-help">
          <summary>操作說明</summary>
          <p><b>攻擊方式</b>（右下角選一種，桌機 1～7）：斬擊＝快速拖過身邊的敵人；雷電＝點一下怪物；火＝往要噴火的方向點，燒到前方扇形裡的敵人；水＝按住畫面，水球繞著你轉、遇到敵人自動射出；光箭＝點地面或怪物，從天降下光箭；弓箭＝點怪物或地面，一次射出多支箭；自動＝不用碰螢幕，移動時水、弓箭、雷電、火、光箭自動往前進方向攻擊。雷電、火、水、光箭要先在商店的「魔戒」買戒指才能用，寶石可以升級，也可以賣回。</p>
          <p><b>桌機</b>：WASD／方向鍵移動；Q／E 旋轉視角；R 爆氣；Esc 或 P 暫停。</p>
          <p><b>手機</b>：按住左下角的搖桿移動；畫面其他地方斬擊或輕點（魔法、弓箭）；右側按鈕切換攻擊方式與爆氣。</p>
          <p><b>旋轉視角</b>：在小地圖上拖曳（繞著地圖轉），畫面跟著轉；點小地圖的紅色 N 轉回朝北。</p>
          <p>滑太慢不算斬擊；弓手的箭可以在空中斬落；Lv5 起可以斬斷建築。</p>
        </details>

        <button type="button" class="pause-danger" data-action="restart">重新開始（清除進度）</button>
        <p class="pause-note">進度會自動存在這台裝置的瀏覽器裡。</p>
        <button type="button" class="pause-secret" aria-label="?">${config.cheats.symbol}</button>
        <form class="pause-secret-form" hidden>
          <input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" />
          <button type="submit">確定</button>
        </form>
        <div class="pause-secret-msg"></div>
      </div>
    `;
    document.body.appendChild(this.overlay);

    this.statsEl = this.overlay.querySelector('.pause-stats');
    this.restartBtn = this.overlay.querySelector('[data-action="restart"]');
    this.overlay.querySelector('[data-action="resume"]').addEventListener('click', () => this.handlers.onResume());
    this.restartBtn.addEventListener('click', () => this._restartClicked());
    // 隱藏符號：點了出現輸入框
    this.secretForm = this.overlay.querySelector('.pause-secret-form');
    this.secretInput = this.secretForm.querySelector('input');
    this.secretMsg = this.overlay.querySelector('.pause-secret-msg');
    this.overlay.querySelector('.pause-secret').addEventListener('click', () => {
      this.secretForm.hidden = !this.secretForm.hidden;
      this.secretMsg.textContent = '';
      if (!this.secretForm.hidden) this.secretInput.focus({ preventScroll: true });
    });
    this.secretForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const result = this.handlers.onCheat?.(this.secretInput.value);
      this.secretMsg.textContent = result ?? '';
      this.secretInput.value = '';
    });
    // 輸入框裡的按鍵不要變成遊戲快捷鍵（Esc 照樣關閉選單）
    this.secretInput.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
    // 點選單外的暗色區域也可以繼續
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.handlers.onResume();
    });

    for (const key of ['volume', 'musicVolume']) {
      const slider = this.overlay.querySelector(`[data-setting="${key}"]`);
      slider.addEventListener('input', () => this._change({ [key]: Number(slider.value) / 100 }));
    }
    for (const key of ['muted', 'showFps']) {
      const box = this.overlay.querySelector(`[data-setting="${key}"]`);
      box.addEventListener('change', () => this._change({ [key]: box.checked }));
    }
  }

  /** 套用設定到控制項（不觸發 onSettingsChange） */
  setSettings(settings) {
    this.settings = { ...settings };
    const q = (s) => this.overlay.querySelector(s);
    for (const key of ['volume', 'musicVolume']) {
      q(`[data-setting="${key}"]`).value = String(Math.round(settings[key] * 100));
      q(`[data-value="${key}"]`).textContent = `${Math.round(settings[key] * 100)}%`;
    }
    q('[data-setting="muted"]').checked = settings.muted;
    q('[data-setting="showFps"]').checked = settings.showFps;
  }

  _change(patch) {
    this.setSettings({ ...this.settings, ...patch });
    this.handlers.onSettingsChange(this.settings);
  }

  /** 重新開始需要按兩次，避免誤觸 */
  _restartClicked() {
    if (this._confirmTimer) {
      clearTimeout(this._confirmTimer);
      this._confirmTimer = null;
      this._resetRestartButton();
      this.handlers.onRestart();
      return;
    }
    this.restartBtn.classList.add('confirm');
    this.restartBtn.textContent = '確定要清除進度嗎？再按一次';
    this._confirmTimer = setTimeout(() => {
      this._confirmTimer = null;
      this._resetRestartButton();
    }, 3000);
  }

  _resetRestartButton() {
    this.restartBtn.classList.remove('confirm');
    this.restartBtn.textContent = '重新開始（清除進度）';
  }

  /** @param {{level:number, kills:number, playTime:number}} stats */
  open(stats) {
    this.isOpen = true;
    const min = Math.floor(stats.playTime / 60);
    const sec = Math.floor(stats.playTime % 60);
    this.statsEl.textContent = `Lv ${stats.level} ・ 擊殺 ${stats.kills} ・ 遊玩 ${min} 分 ${String(sec).padStart(2, '0')} 秒`;
    this.overlay.classList.add('open');
    this.button.classList.add('hidden');
    this.overlay.querySelector('[data-action="resume"]').focus({ preventScroll: true });
  }

  close() {
    this.isOpen = false;
    this.secretForm.hidden = true;
    this.secretMsg.textContent = '';
    this.secretInput.blur();
    this.overlay.classList.remove('open');
    this.button.classList.remove('hidden');
    if (this._confirmTimer) {
      clearTimeout(this._confirmTimer);
      this._confirmTimer = null;
      this._resetRestartButton();
    }
  }
}
