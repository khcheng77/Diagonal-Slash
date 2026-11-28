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
    maxHp: 100,
    invulnTime: 0.6, // 受傷後無敵時間（秒）
    hurtKnockback: 7, // 受傷時被推開的速度（公尺／秒）
    hurtFlashTime: 0.25,
    hurtFlashColor: '#ff3030',
  },

  monster: {
    maxAlive: 6, // 同時存在的最大數量
    spawnInterval: 2.2, // 秒
    initialCount: 2, // 開場先生成幾隻
    spawnDistanceMin: 10, // 距玩家多遠生成（公尺）
    spawnDistanceMax: 15,
    despawnDistance: 40, // 離玩家太遠就回收
    spawnRiseTime: 0.45, // 從地面升起的時間（秒）
    moveSpeed: 2.4, // 公尺／秒
    turnSpeed: 8,
    hp: 1,
    radius: 0.5, // 碰撞半徑（彼此推擠用）
    contactDistance: 1.1, // 與玩家中心距離小於此值即可攻擊
    attackDamage: 8,
    attackCooldown: 1.2, // 秒
    separationStrength: 5,
    hitKnockback: 6, // 被砍但沒死時往後退的速度
    hitFlashTime: 0.12,
    bobHeight: 0.08, // 走路上下彈跳
    bobSpeed: 9,
    colors: {
      body: '#5d8a3a',
      head: '#79a84a',
      eyes: '#ffe14d',
      legs: '#3d2f22',
    },
    blobShadowRadius: 0.55,
    blobShadowOpacity: 0.35,
  },

  slash: {
    // 以下為等級 1 的基礎值；階段 3 會依等級放大
    maxLength: 0.9, // 一筆劃的有效長度，佔螢幕短邊的比例
    minSpeed: 350, // 低於此速度（CSS px／秒）的滑動不算斬擊
    hitPadding: 10, // 判定粗細：包圍盒向外擴張多少 CSS px
    damage: 1,
    maxTargets: 3, // 一筆劃最多砍中幾隻
  },

  trail: {
    fadeTime: 0.3, // 刀光淡出時間（秒）
    coreWidth: 5, // CSS px
    glowWidth: 18,
    coreColor: '#ffffff',
    glowColor: '255, 196, 92', // rgb，供 rgba() 使用
    glowAlpha: 0.55,
  },

  slice: {
    lifetime: 1.3, // 兩半存在多久（秒）
    fadeTime: 0.5, // 最後多久開始淡出
    pushSpeed: 3.5, // 沿切面法線推開的速度
    upSpeed: 3.5,
    spinSpeed: 7, // 弧度／秒
    gravity: 20,
    bounce: 0.3,
    groundFriction: 0.6,
    capColor: '#8c1c1c', // 切口顏色
  },

  feedback: {
    hitStop: 0.07, // 命中停頓（秒）
    hitStopMax: 0.14, // 連砍時停頓累加的上限
    killTrauma: 0.35, // 擊殺造成的畫面震動量（0..1）
    hurtTrauma: 0.5,
    shakeMaxOffset: 0.35, // trauma=1 時的最大位移（公尺）
    shakeDecay: 2.2, // 每秒衰減的 trauma
  },

  camera: {
    // 固定方位的第三人稱鏡頭（相對玩家的位移）。
    // 俯角約 22°，畫面上緣可看到一點天空。
    offset: [0, 6.5, 12],
    lookAtHeight: 1.5,
    followSharpness: 8, // 越大跟得越緊
  },

  input: {
    // 觸控分區：螢幕左側這個比例為搖桿區，右側為斬擊區（滑鼠斬擊不受限）
    touchSplit: 0.5,
    joystick: {
      radius: 56, // 底座半徑（CSS px）
      knobRadius: 26,
      deadZone: 0.12, // 0..1
      restMargin: 36, // 靜止時距左下角的距離（CSS px）
    },
  },

  ui: {
    fpsUpdateInterval: 0.5, // 秒
  },
};
