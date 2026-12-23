import { config } from '../config.js';

/**
 * 合成音效：全部用 Web Audio 即時產生（噪聲＋振盪器），不需要任何音檔。
 * 背景音樂是唯一的音檔（config.audio.music.tracks：平常與 Boss 戰），用 <audio> 串流播放、接進同一個 AudioContext，
 * 有自己的音量（手機 Safari 不理會 audio.volume，所以一律用 GainNode 控制）。
 * AudioContext 在第一次觸控／按鍵時才建立，避免瀏覽器自動播放政策的警告；
 * 在那之前 play() 不會有任何動作，音樂也從那時才開始。
 */
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this._last = new Map();
    this.volume = 1; // 玩家設定的音量 0..1（乘上 config.audio.masterVolume）
    this.musicVolume = 1; // 玩家設定的音樂音量 0..1（再乘上 volume 與 config.audio.music.volume）
    this.muted = false;
    this.ducked = false; // 暫停選單開著時把音樂壓低
    this.musicGain = null; // 所有曲目的總音量
    /** @type {Map<string, {el: HTMLAudioElement, gain: GainNode, stopTimer?: number}>} */
    this.tracks = new Map();
    this.trackName = 'main'; // 目前的曲目（config.audio.music.tracks 的 key）
    // 切到背景時停掉音樂（遊戲本身也會暫停），回來再繼續
    document.addEventListener('visibilitychange', () => {
      if (!this.musicEl) return;
      if (document.hidden) this.musicEl.pause();
      else this._playMusic();
    });
    const unlock = () => {
      this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  unlock() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this._applyVolume();
    this.master.connect(this.ctx.destination);
    // 1 秒白噪聲，所有噪聲類音效共用
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._startMusic();
  }

  /**
   * 建立背景音樂：每首曲子一個 <audio>（循環）＋自己的 GainNode（交叉淡入淡出用），
   * 全部接到 musicGain（玩家音量、靜音、暫停壓低）。載入失敗就安靜地沒有音樂。
   */
  _startMusic() {
    const m = config.audio.music;
    if (!m.enabled || this.musicGain) return;
    try {
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.ctx.destination);
      for (const [name, url] of Object.entries(m.tracks)) {
        const el = new Audio();
        el.src = url;
        el.loop = true;
        el.preload = name === this.trackName ? 'auto' : 'metadata';
        el.crossOrigin = 'anonymous';
        el.addEventListener('error', () => console.warn('背景音樂載入失敗：', url));
        const gain = this.ctx.createGain();
        gain.gain.value = name === this.trackName ? 1 : 0;
        this.ctx.createMediaElementSource(el).connect(gain);
        gain.connect(this.musicGain);
        this.tracks.set(name, { el, gain });
        // 手機 Safari 只允許在使用者操作中開始播放：每首都在這裡先播一下再停，之後才能隨時切換
        if (name !== this.trackName) {
          el.play()
            .then(() => this.trackName !== name && el.pause())
            .catch(() => {});
        }
      }
      this._applyVolume(m.fadeIn);
      if (!document.hidden) this._playMusic();
    } catch (err) {
      console.warn('背景音樂無法播放：', err);
    }
  }

  get musicEl() {
    return this.tracks.get(this.trackName)?.el ?? null;
  }

  _playMusic() {
    this.ctx?.resume();
    this.musicEl?.play().catch(() => {
      /* 尚未允許播放（例如還沒有使用者操作）：下次操作時再試 */
    });
  }

  /**
   * 切換曲目（例如 'boss'／'main'），交叉淡入淡出。
   * 新曲目從頭播放；淡出的曲目在淡出後暫停（下次回來從停下的地方繼續）。
   * AudioContext 尚未建立時只記下來。
   */
  setMusic(name) {
    if (name === this.trackName) return;
    const prev = this.tracks.get(this.trackName);
    this.trackName = name;
    const next = this.tracks.get(name);
    if (!next) return;
    const fade = config.audio.music.crossfade;
    const now = this.ctx.currentTime;
    const ramp = (g, to) => {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(to, now + fade);
    };
    if (prev) {
      ramp(prev.gain, 0);
      clearTimeout(prev.stopTimer);
      prev.stopTimer = setTimeout(() => {
        if (this.trackName !== name) return;
        prev.el.pause();
      }, fade * 1000 + 50);
    }
    clearTimeout(next.stopTimer);
    // Boss 曲每場從頭開始（還在淡出中就被切回來的話接著播）
    if (next.el.paused && config.audio.music.restartOnEnter.includes(name)) next.el.currentTime = 0;
    ramp(next.gain, 1);
    if (!document.hidden) this._playMusic();
  }

  /** 設定音量（0..1）、音樂音量與靜音；AudioContext 尚未建立時先記下，建立時套用 */
  setVolume(volume, muted = this.muted, musicVolume = this.musicVolume) {
    this.volume = volume;
    this.muted = muted;
    this.musicVolume = musicVolume;
    this._applyVolume();
  }

  /** 暫停選單開著時壓低音樂 */
  setDucked(ducked) {
    this.ducked = ducked;
    this._applyVolume(config.audio.music.duckFade);
  }

  _applyVolume(fade = 0.15) {
    if (this.master) this.master.gain.value = this.muted ? 0 : config.audio.masterVolume * this.volume;
    if (this.musicGain) {
      const m = config.audio.music;
      const target = this.muted ? 0 : m.volume * this.volume * this.musicVolume * (this.ducked ? m.duckFactor : 1);
      const g = this.musicGain.gain;
      const now = this.ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(target, now + fade);
    }
  }

  /** 播放音效；同名音效在 minInterval 內不重複播放 */
  play(name) {
    if (this.muted || this.volume <= 0) return;
    if (!this.ctx || this.ctx.state !== 'running') {
      this.ctx?.resume();
      if (!this.ctx) return;
    }
    const now = this.ctx.currentTime;
    if (now - (this._last.get(name) ?? -1) < config.audio.minInterval) return;
    this._last.set(name, now);
    SOUNDS[name]?.(this, now);
  }

  // ---------- 基本音源 ----------

  /** 振盪器：頻率可從 f0 滑到 f1，快速起音、指數衰減 */
  tone(t, { type = 'sine', f0, f1 = f0, dur, gain, attack = 0.005, filter }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const g = this._env(t, dur, gain, attack);
    let node = osc;
    if (filter) node = this._filter(node, t, dur, filter);
    node.connect(g);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** 濾波噪聲：濾波頻率可從 f0 滑到 f1 */
  hiss(t, { type = 'bandpass', f0, f1 = f0, q = 1, dur, gain, attack = 0.005 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const node = this._filter(src, t, dur, { type, f0, f1, q });
    node.connect(this._env(t, dur, gain, attack));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  _filter(input, t, dur, { type, f0, f1 = f0, q = 1 }) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    input.connect(f);
    return f;
  }

  _env(t, dur, gain, attack) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    return g;
  }
}

/** 各音效的配方 */
const SOUNDS = {
  // 魔法閃電：劈啪的電流聲＋快速下滑的音
  zap: (s, t) => {
    s.hiss(t, { type: 'highpass', f0: 3000, dur: 0.18, gain: 0.32 });
    s.hiss(t + 0.03, { type: 'bandpass', f0: 1800, q: 3, dur: 0.1, gain: 0.2 });
    s.tone(t, { type: 'sawtooth', f0: 1400, f1: 120, dur: 0.22, gain: 0.08, filter: { type: 'lowpass', f0: 3000 } });
    s.tone(t + 0.05, { type: 'square', f0: 90, f1: 50, dur: 0.15, gain: 0.12 });
  },
  // 艦炮：低沉的砲聲＋爆裂的雜音
  cannon: (s, t) => {
    s.tone(t, { type: 'sine', f0: 140, f1: 38, dur: 0.38, gain: 0.32 });
    s.hiss(t, { type: 'lowpass', f0: 2600, f1: 200, dur: 0.3, gain: 0.26 });
    s.tone(t, { type: 'square', f0: 70, f1: 40, dur: 0.12, gain: 0.08 });
  },
  // 飛天船護盾擋下箭：清脆的玻璃聲＋短促的嗡鳴
  shield: (s, t) => {
    s.tone(t, { type: 'sine', f0: 1900, f1: 1500, dur: 0.25, gain: 0.07 });
    s.tone(t, { type: 'triangle', f0: 640, f1: 420, dur: 0.18, gain: 0.06 });
    s.hiss(t, { type: 'bandpass', f0: 4200, q: 4, dur: 0.08, gain: 0.08 });
  },
  // 傳送：往上掃的嗡鳴＋閃爍的高音
  portal: (s, t) => {
    s.tone(t, { type: 'sine', f0: 180, f1: 900, dur: 0.5, gain: 0.14 });
    s.tone(t + 0.08, { type: 'triangle', f0: 1200, f1: 2400, dur: 0.35, gain: 0.05 });
    s.hiss(t, { type: 'bandpass', f0: 800, f1: 3000, q: 2, dur: 0.45, gain: 0.08 });
  },
  // 水球射出：「啵」的水聲（往上滑的正弦＋帶通的水花聲）
  splash: (s, t) => {
    s.tone(t, { type: 'sine', f0: 420, f1: 1100, dur: 0.12, gain: 0.12 });
    s.hiss(t + 0.02, { type: 'bandpass', f0: 1200, f1: 600, q: 3, dur: 0.16, gain: 0.12 });
  },
  // 光箭：施放時往上的明亮鈴聲
  lightCast: (s, t) => {
    [1047, 1319, 1568, 2093].forEach((f, i) => s.tone(t + i * 0.035, { type: 'triangle', f0: f, dur: 0.35, gain: 0.07 }));
    s.hiss(t, { type: 'highpass', f0: 5000, dur: 0.3, gain: 0.08 });
  },
  // 光箭落地：清脆的「叮」＋短促的衝擊
  lightHit: (s, t) => {
    s.tone(t, { type: 'sine', f0: 2400, f1: 1800, dur: 0.12, gain: 0.06 });
    s.hiss(t, { type: 'bandpass', f0: 2600, q: 2, dur: 0.06, gain: 0.1 });
    s.tone(t, { f0: 160, f1: 70, dur: 0.1, gain: 0.12 });
  },
  // 村民修好建築／牆：木槌敲三下
  repair: (s, t) => {
    [0, 0.16, 0.32].forEach((d, i) => {
      s.tone(t + d, { type: 'triangle', f0: 420 - i * 30, f1: 260, dur: 0.09, gain: 0.16 });
      s.hiss(t + d, { type: 'bandpass', f0: 1600, q: 2, dur: 0.05, gain: 0.12 });
    });
  },
  // 揮刀破風
  swing: (s, t) => s.hiss(t, { f0: 700, f1: 3200, q: 1.4, dur: 0.18, gain: 0.35, attack: 0.02 }),
  // 砍中但沒死：悶響
  hit: (s, t) => {
    s.tone(t, { f0: 220, f1: 90, dur: 0.12, gain: 0.4 });
    s.hiss(t, { type: 'lowpass', f0: 1800, dur: 0.06, gain: 0.25 });
  },
  // 一刀兩段：金屬的「鏘」＋切肉的低頻
  slice: (s, t) => {
    s.hiss(t, { type: 'highpass', f0: 2500, dur: 0.1, gain: 0.3 });
    s.tone(t, { f0: 1500, f1: 1100, dur: 0.22, gain: 0.12 });
    s.tone(t, { f0: 2250, f1: 1700, dur: 0.16, gain: 0.07 });
    s.tone(t, { f0: 140, f1: 55, dur: 0.14, gain: 0.35 });
  },
  hurt: (s, t) => s.tone(t, { type: 'square', f0: 200, f1: 80, dur: 0.2, gain: 0.14, filter: { type: 'lowpass', f0: 1200 } }),
  levelup: (s, t) => {
    [523, 659, 784, 1047].forEach((f, i) => s.tone(t + i * 0.09, { type: 'triangle', f0: f, dur: 0.28, gain: 0.2 }));
  },
  // 建築被斬斷：崩塌的轟隆聲
  crumble: (s, t) => {
    s.hiss(t, { type: 'lowpass', f0: 1200, f1: 180, dur: 1.0, gain: 0.55, attack: 0.01 });
    s.tone(t, { f0: 80, f1: 35, dur: 0.8, gain: 0.45 });
  },
  impact: (s, t) => {
    s.hiss(t, { type: 'lowpass', f0: 600, f1: 150, dur: 0.35, gain: 0.45 });
    s.tone(t, { f0: 65, f1: 32, dur: 0.3, gain: 0.45 });
  },
  bow: (s, t) => {
    s.tone(t, { type: 'triangle', f0: 900, f1: 260, dur: 0.1, gain: 0.12 });
    s.hiss(t, { f0: 1500, q: 2, dur: 0.07, gain: 0.12 });
  },
  // 斬落箭矢：清脆的金屬聲
  deflect: (s, t) => {
    s.tone(t, { type: 'square', f0: 1900, dur: 0.14, gain: 0.07 });
    s.tone(t, { type: 'square', f0: 2850, dur: 0.1, gain: 0.05 });
    s.hiss(t, { type: 'highpass', f0: 4000, dur: 0.05, gain: 0.2 });
  },
  // 砍樹：木頭斷裂聲
  chop: (s, t) => {
    s.hiss(t, { f0: 900, f1: 500, q: 2.5, dur: 0.12, gain: 0.4 });
    s.tone(t, { type: 'triangle', f0: 260, f1: 150, dur: 0.12, gain: 0.25 });
  },
  // 樹倒地
  timber: (s, t) => {
    s.hiss(t, { type: 'lowpass', f0: 1400, f1: 250, dur: 0.45, gain: 0.4 });
    s.tone(t, { f0: 90, f1: 45, dur: 0.3, gain: 0.35 });
  },
  // 商店與同伴
  shop: (s, t) => {
    [880, 1320].forEach((f, i) => s.tone(t + i * 0.12, { type: 'triangle', f0: f, dur: 0.35, gain: 0.15 }));
  },
  buy: (s, t) => {
    [1047, 1319, 1568].forEach((f, i) => s.tone(t + i * 0.06, { type: 'square', f0: f, dur: 0.12, gain: 0.06 }));
  },
  denied: (s, t) => s.tone(t, { type: 'square', f0: 220, f1: 180, dur: 0.18, gain: 0.08 }),
  cleave: (s, t) => {
    s.hiss(t, { f0: 500, f1: 2200, q: 1.2, dur: 0.2, gain: 0.25, attack: 0.02 });
    s.tone(t, { f0: 160, f1: 70, dur: 0.12, gain: 0.2 });
  },
  stab: (s, t) => s.hiss(t, { type: 'highpass', f0: 2500, dur: 0.06, gain: 0.18 }),
  fire: (s, t) => s.hiss(t, { f0: 400, f1: 1400, q: 0.8, dur: 0.25, gain: 0.2, attack: 0.03 }),
  blast: (s, t) => {
    s.hiss(t, { type: 'lowpass', f0: 1800, f1: 300, dur: 0.35, gain: 0.3 });
    s.tone(t, { f0: 110, f1: 45, dur: 0.25, gain: 0.25 });
  },
  // 同伴倒下、復活
  down: (s, t) => {
    s.tone(t, { type: 'triangle', f0: 392, f1: 196, dur: 0.5, gain: 0.15 });
    s.hiss(t, { type: 'lowpass', f0: 600, dur: 0.25, gain: 0.2 });
  },
  revive: (s, t) => {
    [523, 784, 1047, 1319].forEach((f, i) => s.tone(t + i * 0.08, { type: 'triangle', f0: f, dur: 0.35, gain: 0.14 }));
  },
  heal: (s, t) => {
    [659, 880, 1175].forEach((f, i) => s.tone(t + i * 0.07, { f0: f, dur: 0.4, gain: 0.12 }));
  },
  // 等級不足砍不動
  dull: (s, t) => {
    s.tone(t, { f0: 320, f1: 260, dur: 0.1, gain: 0.25 });
    s.tone(t, { type: 'square', f0: 140, dur: 0.12, gain: 0.08, filter: { type: 'lowpass', f0: 800 } });
  },
  // 食人魔蓄力低吼
  growl: (s, t) =>
    s.tone(t, { type: 'sawtooth', f0: 95, f1: 70, dur: 0.55, gain: 0.16, attack: 0.08, filter: { type: 'lowpass', f0: 700 } }),
  // Boss 重踏預警與落下
  warn: (s, t) =>
    s.tone(t, { type: 'sawtooth', f0: 150, f1: 230, dur: 0.7, gain: 0.12, attack: 0.1, filter: { type: 'lowpass', f0: 900 } }),
  slam: (s, t) => {
    s.hiss(t, { type: 'lowpass', f0: 900, f1: 120, dur: 0.6, gain: 0.6 });
    s.tone(t, { f0: 70, f1: 28, dur: 0.55, gain: 0.6 });
  },
  // Boss 登場怒吼
  roar: (s, t) => {
    s.tone(t, { type: 'sawtooth', f0: 120, f1: 65, dur: 1.3, gain: 0.2, attack: 0.15, filter: { type: 'lowpass', f0: 900, f1: 400 } });
    s.tone(t, { type: 'sawtooth', f0: 126, f1: 68, dur: 1.3, gain: 0.16, attack: 0.15, filter: { type: 'lowpass', f0: 900, f1: 400 } });
    s.hiss(t, { type: 'lowpass', f0: 700, dur: 1.1, gain: 0.25, attack: 0.15 });
  },
  // 蒼石墜落：天空傳來的低沉嗡鳴（劍降下）
  stoneCall: (s, t) => {
    s.tone(t, { type: 'sine', f0: 70, f1: 140, dur: 2.6, gain: 0.22, attack: 0.6 });
    s.tone(t, { type: 'triangle', f0: 420, f1: 880, dur: 2.4, gain: 0.05, attack: 0.8 });
    s.hiss(t, { type: 'bandpass', f0: 300, f1: 2400, q: 1.2, dur: 2.6, gain: 0.12, attack: 1.2 });
  },
  // 蒼石墜落：落地與爆開（重低音＋長長的崩落聲）
  stoneImpact: (s, t) => {
    s.tone(t, { type: 'sine', f0: 90, f1: 28, dur: 1.6, gain: 0.5 });
    s.tone(t, { type: 'sawtooth', f0: 60, f1: 30, dur: 1.2, gain: 0.18, filter: { type: 'lowpass', f0: 500, f1: 120 } });
    s.hiss(t, { type: 'lowpass', f0: 1800, f1: 200, dur: 2.4, gain: 0.45 });
    s.hiss(t + 0.15, { type: 'bandpass', f0: 600, f1: 150, q: 0.7, dur: 2.0, gain: 0.25 });
  },
  // 河水流進隕坑
  flood: (s, t) => {
    s.hiss(t, { type: 'bandpass', f0: 500, f1: 900, q: 0.8, dur: 3.0, gain: 0.18, attack: 0.4 });
    s.hiss(t + 0.2, { type: 'lowpass', f0: 400, dur: 2.6, gain: 0.15, attack: 0.5 });
  },
  // 擊敗 Boss：號角般的上行和弦
  victory: (s, t) => {
    [392, 523, 659, 784].forEach((f, i) => s.tone(t + i * 0.12, { type: 'triangle', f0: f, dur: 0.5, gain: 0.18 }));
    s.tone(t + 0.48, { type: 'triangle', f0: 1047, dur: 0.9, gain: 0.2 });
  },
};

export const SOUND_NAMES = Object.keys(SOUNDS);
