// 所有可調數值集中在這裡。程式碼中不要寫魔術數字。

export const config = {
  render: {
    maxPixelRatio: 2, // 手機效能：devicePixelRatio 上限
    antialias: true,
    fov: 55,
    near: 0.1,
    far: 400,
    shadowMapSize: 1024, // 只有主角投影，解析度保守
    shadowArea: 14, // 陰影相機涵蓋範圍（半邊長，公尺），會跟著玩家移動
  },

  loop: {
    fixedStep: 1 / 60, // 固定邏輯步長（秒）
    maxFrameTime: 0.25, // 單幀最多補多少時間，避免分頁切回後的「死亡螺旋」
    maxSubSteps: 8,
  },

  world: {
    groundSize: 600, // 平地邊長（公尺）；比活動範圍大，讓邊緣隱沒在霧裡
    groundTileSize: 4, // 地面格紋一格的大小（公尺）
    groundColorA: '#6f8f4e',
    groundColorB: '#67854a',
    playBounds: 95, // 玩家可活動範圍（半邊長）
    skyTopColor: '#5b8fd6',
    skyHorizonColor: '#cfe3f2',
    fogColor: '#cfe3f2',
    fogNear: 40,
    fogFar: 160,
  },

  lights: {
    hemiSkyColor: '#dfefff',
    hemiGroundColor: '#5a4a32',
    hemiIntensity: 1.4,
    sunColor: '#fff1d6',
    sunIntensity: 2.2,
    sunOffset: [18, 30, 12], // 太陽相對玩家的位置
  },

  player: {
    moveSpeed: 6, // 公尺／秒
    acceleration: 40, // 公尺／秒²（起步）
    deceleration: 30, // 公尺／秒²（放開輸入後）
    turnSpeed: 14, // 轉向平滑係數（越大越快）
    bodyColor: '#3a5ba0',
    skinColor: '#e8c39e',
    legColor: '#4a3b2a',
    walkCycleSpeed: 1.6, // 每公尺擺動幾個相位（弧度倍率）
    walkSwing: 0.7, // 手腳擺動最大角度（弧度）
  },

  camera: {
    // 固定方位的第三人稱鏡頭（相對玩家的位移）。
    // 俯角約 22°，畫面上緣可看到一點天空。
    offset: [0, 6.5, 12],
    lookAtHeight: 1.5,
    followSharpness: 8, // 越大跟得越緊
  },

  input: {
    joystick: {
      radius: 56, // 底座半徑（CSS px）
      knobRadius: 26,
      deadZone: 0.12, // 0..1
      restMargin: 36, // 靜止時距左下角的距離（CSS px）
      activeArea: 0.5, // 螢幕左側多少比例的寬度可以啟動搖桿
    },
  },

  ui: {
    fpsUpdateInterval: 0.5, // 秒
  },
};
