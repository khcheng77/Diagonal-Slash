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
    // 樹木、石頭、建築離鏡頭太近時網點淡出（鏡頭到玩家約 13.5 公尺）
    cameraFade: { near: 5, far: 9 },
  },

  loop: {
    fixedStep: 1 / 60, // 固定邏輯步長（秒）
    maxFrameTime: 0.25, // 單幀最多補多少時間，避免分頁切回後的「死亡螺旋」
    maxSubSteps: 8,
  },

  world: {
    playBounds: 600, // 玩家可活動範圍（半邊長，公尺）：地圖約 1.2 km 見方
    skyTopColor: '#5b8fd6',
    skyHorizonColor: '#cfe3f2',
    fogColor: '#cfe3f2',
    // 霧要在「已載入地形的最近邊緣」之前完全不透明，才看不到地形邊界
    fogNear: 35,
    fogFar: 125,
  },

  terrain: {
    seed: 1337,
    chunkSize: 64, // 一個區塊的邊長（公尺）
    segments: 32, // 每個區塊的網格分段（2 公尺一格）
    loadRadius: 2, // 載入玩家周圍幾圈區塊（5×5）
    unloadRadius: 3, // 超過幾圈才卸載（避免邊界來回載入）
    maxBuildsPerFrame: 1, // 每幀最多產生幾個新區塊，避免卡頓
    // 地形高度：大起伏 + 小起伏
    hillScale: 0.006, // 頻率（越小越平緩）
    hillHeight: 24,
    detailScale: 0.03,
    detailHeight: 1.6,
    // 平地區（出生點、村莊）：半徑內完全平坦，再往外 falloff 公尺內漸漸接回地形
    flatZones: [
      { x: 0, z: 0, radius: 14, falloff: 22 },
      { x: 0, z: -18, radius: 26, falloff: 24 },
    ],
    colors: {
      grassLow: '#5f8a42',
      grassHigh: '#8fa356',
      dirt: '#8a7350',
      rock: '#8c8a83',
    },
    cameraClearance: 1.5, // 鏡頭至少比地面高多少（避免鑽進山坡）
  },

  scatter: {
    // 每個區塊嘗試放置的數量；實際數量受森林密度噪聲、坡度、平地區影響
    pineAttempts: 34,
    oakAttempts: 16,
    rockAttempts: 12,
    forestScale: 0.012, // 森林分布噪聲的頻率
    forestThreshold: -0.15, // 噪聲高於此值才長樹（越低森林越多）
    maxSlope: 0.55, // 坡度（法線水平分量）超過此值不放樹
    clearMargin: 6, // 平地區外再留多寬的空地
    treeScale: [0.8, 1.5],
    rockScale: [0.5, 1.6],
    trunkRadius: 0.35, // 碰撞半徑（乘上縮放）
    rockRadius: 0.75,
    colors: {
      trunk: '#5a3d26',
      pine: '#2f5e34',
      pineTop: '#3b7040',
      oak: '#4f8a38',
      rock: '#85837c',
    },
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
    hp: 1, // 等級 1 時的血量
    hpPerLevel: 0.3, // 玩家每升一級，新生成的怪物血量 +此值（傷害成長比這快）
    xp: 10, // 擊殺獲得的經驗值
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
    // 難度隨玩家等級上升
    maxAlivePerLevel: 0.5,
    maxAliveCap: 14,
    spawnIntervalPerLevel: -0.08,
    spawnIntervalMin: 0.8,
  },

  // 精英怪：體型大、血厚、經驗多。讓傷害成長有意義（需要多刀）
  elite: {
    minLevel: 3, // 玩家達到此等級後才會出現
    chancePerLevel: 0.04, // 每級增加的出現機率（從 minLevel 起算）
    chanceMax: 0.35,
    scale: 1.4,
    hpMultiplier: 5,
    xpMultiplier: 4,
    damageMultiplier: 1.5,
    speedMultiplier: 0.8,
    tint: '#ff8a7a', // 乘在頂點色上
  },

  progression: {
    maxLevel: 30,
    // 升到下一級所需經驗：round(xpBase * level ^ xpGrowth)
    xpBase: 30,
    xpGrowth: 1.45,
    healOnLevelUp: 1, // 升級時回復最大血量的比例
    shockwaveRadius: 5, // 升級震波：把附近怪物推開
    shockwaveSpeed: 12,
    trauma: 0.3,
  },

  // 斬擊隨等級成長（以 slash 的基礎值為起點）
  slashGrowth: {
    lengthPerLevel: 0.08, // 有效長度（螢幕短邊比例）
    lengthMax: 2.4,
    paddingPerLevel: 3, // 判定粗細（CSS px）
    paddingMax: 60,
    damagePerLevel: 0.75,
    targetsEveryLevels: 2, // 每幾級可多砍一隻
    targetsMax: 12,
  },

  slash: {
    // 以下為等級 1 的基礎值；依 slashGrowth 隨等級放大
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
    glowAlpha: 0.55,
    weakAlpha: 0.25, // 太慢或超過有效長度的部分：較暗、無光暈
    // 依等級改變刀光顏色（rgb，供 rgba() 使用）；粗細隨判定粗細放大
    tiers: [
      { level: 1, glow: '255, 196, 92' },
      { level: 5, glow: '110, 215, 255' },
      { level: 10, glow: '190, 130, 255' },
      { level: 20, glow: '255, 80, 80' },
    ],
    widthScaleMax: 2.5,
  },

  physics: {
    gravity: -18, // 比真實重力強一點，倒塌比較俐落
    blockFriction: 0.8,
    blockRestitution: 0.05,
  },

  village: {
    blockSize: 0.5, // 建築方塊邊長（公尺）
    // 建築擺放：type 對應 game/buildingTemplates.js；rot 為 0 或 90（度）
    layout: [
      { type: 'cottage', x: -7, z: -16, rot: 0 },
      { type: 'longhouse', x: 6, z: -18, rot: 0 },
      { type: 'tower', x: 0, z: -27, rot: 0 },
      { type: 'shed', x: -12, z: -24, rot: 90 },
      { type: 'cottage', x: 13, z: -8, rot: 90 },
    ],
    colors: {
      stone: '#8f8b84',
      plaster: '#e4d5b0',
      timber: '#5b3a24',
      roof: '#9a3a28',
      door: '#4a2c18',
    },
    colorJitter: 0.06, // 每塊顏色的隨機明暗，讓牆面不死板
    collisionRadius: 0.35, // 玩家與建築碰撞時的半徑
  },

  building: {
    cutMinLevel: 5, // 達到此等級才能斬斷建築
    tooLowCooldown: 3, // 「等級不足」提示的間隔（秒）
    minMovingBlocks: 2, // 切下的部分少於此數就不算切開
    slidePush: 5, // 切下部分沿切面滑落的初速度
    outwardPush: 2.5, // 沿法線離開的初速度
    tipSpin: 1.2, // 往外翻倒的角速度（弧度／秒）
    // 刀切面很光滑：切下後一小段時間內摩擦力很低，讓上半部滑得下來；落地或時間到才恢復
    slideFriction: 0.08,
    slideTime: 2,
    settleTime: 2.5, // 碎塊靜止後多久開始消失
    maxLifetime: 10, // 碎塊最多存在多久
    vanishTime: 1.2, // 消失動畫：方塊依序縮小
    maxDebris: 6, // 同時存在的碎塊上限，超過時最舊的提早消失
    hitStop: 0.12,
    trauma: 0.6,
  },

  dust: {
    maxParticles: 500,
    color: '#cdbb9a',
    size: 0.9, // 公尺
    lifetime: 1.4,
    riseSpeed: 1.2,
    spread: 1.6,
    drag: 1.8,
    cutParticlesPerBlock: 1, // 沿切口每塊方塊噴出幾顆
    maxCutParticles: 140,
    impactParticles: 40,
  },

  levelUpFx: {
    duration: 1.0, // 秒
    ringColor: '#ffe27a',
    ringMaxRadius: 5,
    beamColor: '#fff2b0',
    beamHeight: 6,
    beamRadius: 0.9,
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
