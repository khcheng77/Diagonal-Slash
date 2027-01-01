// 所有可調數值集中在這裡。程式碼中不要寫魔術數字。

// 三個村莊排成三角形（畫面上方 = 世界 -z = 北）：晨風村在南（出生點），松林村在東北、河谷村在西北
const PINE = { x: 190, z: -250 }; // 松林村中心
const VALE = { x: -210, z: -230 }; // 河谷村中心

// 商店小屋位置（不可破壞）。地形會在這些位置自動整平（見 terrain.flatZones）
const SHOP_LOCATIONS = [
  { x: 14, z: -32, rot: 0 }, // 晨風村北側
  { x: PINE.x + 8, z: PINE.z + 17, rot: 0 }, // 松林村南側（讓出南門的通道）
  { x: VALE.x - 8, z: VALE.z + 20, rot: 0 }, // 河谷村南側（門前與南方視線不被房子擋住）
];

/** 冒險者公會（每個村莊一間，不可破壞；樣板 villageTemplates.guild，6×8 兩層，門朝 +z） */
const guildAt = (x, z, rot = 0) => ({ type: 'guild', x, z, rot, guild: true, indestructible: true });

/** 把相對於村莊中心的配置換成世界座標：[種類, x, z, 旋轉] */
const around = (cx, cz, list) => list.map(([type, x, z, rot]) => ({ type, x: cx + x, z: cz + z, rot }));

// 村莊：中心、半徑（地形在半徑內整平）、房子配置（房子之間至少留 3 公尺巷道）
// 遠方的村莊以「投影圖」顯示（見 villageModels.lod），走近才換成完整模型
const VILLAGES = [
  {
    name: '晨風村',
    x: -2,
    z: -24,
    radius: 36,
    walls: 'stone', // 主要的大村莊：石造城牆（其他村莊是木圍欄）
    areaBoss: { type: 'skullWarlord', x: -58, z: 26 }, // 村西南的巢穴（避開四個城門與道路）
    layout: [
        { type: 'cottage', x: -8, z: -15, rot: 0 },
        guildAt(7, -18), // 冒險者公會（不可破壞）
        { type: 'tower', x: -1, z: -29, rot: 0 },
        { type: 'shed', x: -14, z: -26, rot: 90 },
        { type: 'cottage', x: 15, z: -6, rot: 90 },
        { type: 'townhouse', x: -20, z: -14, rot: 90 },
        { type: 'smallCottage', x: -19, z: -37, rot: 0 },
        { type: 'brickHouse', x: 26, z: -32, rot: 90 }, // 讓出東門的通道
        { type: 'townhouse', x: -8, z: -41, rot: 0 },
        { type: 'cottage', x: 5, z: -41, rot: 0 },
        { type: 'longhouse', x: -30, z: -38, rot: 90 }, // 讓出西門的通道
        { type: 'smallCottage', x: 24, z: -10, rot: 0 },
        { type: 'brickHouse', x: 21, z: -41, rot: 0 },
    ],
  },
  {
    name: '松林村',
    ...PINE,
    radius: 28,
    walls: 'fence',
    areaBoss: { type: 'frostDemon', x: PINE.x + 42, z: PINE.z - 44 }, // 村東北的巢穴
    layout: around(PINE.x, PINE.z, [
      ['townhouse', 0, -6, 0],
      ['cottage', -11, -4, 90],
      ['smallCottage', 10, -8, 0],
      ['brickHouse', -6, 8, 90],
      ['longhouse', 8, 9, 90],
      ['tower', -14, -16, 0],
      ['shed', 14, -18, 0],
    ]).concat(guildAt(PINE.x + 20, PINE.z + 9)), // 冒險者公會：村東側

  },
  {
    name: '河谷村',
    ...VALE,
    radius: 28,
    walls: 'fence',
    areaBoss: { type: 'mushroomKing', x: VALE.x - 48, z: VALE.z - 54 }, // 村西北的巢穴
    layout: around(VALE.x, VALE.z, [
      ['longhouse', -8, -4, 0],
      ['cottage', 4, -8, 0],
      ['townhouse', 15, -9, 90], // 讓出東門的通道
      ['smallCottage', -2, 8, 0],
      ['brickHouse', -16, 10, 90],
      ['shed', 9, 12, 90],
    ]).concat(guildAt(VALE.x - 20, VALE.z - 9)), // 冒險者公會：村西側

  },
];

// 教堂（不可破壞，周邊會持續回血）：每個村莊一間，野外另外四間。
// 村莊裡的位置與野外的四個位置由固定種子隨機挑選（避開村莊、巢穴、商店、河流、道路、橋與山脊，彼此至少 260 公尺，
// 而且附近地形接近平地），挑好後寫在這裡，地圖每次都一樣。
// rot：門的方向（0 = 朝南 +z，90 = 朝東，180 = 朝北，270 = 朝西）。地標建築（教堂、商店、冒險者公會）一律朝南（rot 0），
// 鏡頭在南方，門口的招牌才不會被建築本身擋住
const CHAPEL_LOCATIONS = [
  { x: -10, z: 3, rot: 0, village: '晨風村' },
  { x: PINE.x - 19, z: PINE.z + 13, rot: 0, village: '松林村' },
  { x: VALE.x + 19, z: VALE.z + 12, rot: 0, village: '河谷村' },
  { x: 186, z: 432, rot: 0 },
  { x: 483, z: 269, rot: 0 },
  { x: -414, z: 31, rot: 0 },
  { x: 408, z: -455, rot: 0 },
];

// 區域魔王的巢穴：每個村莊外圍一個
const LAIRS = VILLAGES.map((v) => ({ ...v.areaBoss, village: v.name }));

const LAIR_MODELS = { skullWarlord: 'lair_skull_camp', frostDemon: 'lair_frost_altar', mushroomKing: 'lair_mushroom_grove' };

// 村莊小物 [種類（素材組的 prop_*）, x, z, 旋轉]：相對村莊中心；位置檢查過不擋門口、城門通道與巷道
const VILLAGE_PROPS = {
  晨風村: [
    ['well', 0.1, 0.9],
    ['stall_fruit', 5.1, -3.5],
    ['stall_cloth', 6.1, -0.1],
    ['notice_board', 12.6, 13.4],
    ['bench_flowers', -2.5, 1.7],
    ['lamp', 5.6, 12.5],
    ['lamp', -4.6, 33.3],
    ['lamp', 12.3, -1.9],
    ['lamp', 33.6, 4.2],
    ['lamp', 4.4, 33.3],
    ['lamp', -33.6, 5],
    ['lamp', 4, -33.5],
    ['barrels', -14.8, 14.3, 90],
    ['crates', -11.4, 23.5, 90],
    ['haystack', 18.7, 21.4, 200],
    ['hand_cart', 11.9, 0.4],
    ['barrels', -30.5, -9.7, 90],
    ['crates', -4.6, 20.7, 180],
    ['haystack', 29.4, 14.3],
    ['hand_cart', 18.9, -11.8],
  ],
  松林村: [
    ['well', 0.6, 1.3],
    ['stall_fruit', 2.7, 4.3],
    ['stall_cloth', 4.2, 0.7],
    ['notice_board', 16.4, 16.2],
    ['bench_flowers', -0.3, 3.9],
    ['lamp', 16.2, 13.8],
    ['lamp', -15.1, 19],
    ['lamp', 11.3, 22.8],
    ['lamp', 25.7, 3.5],
    ['lamp', 3.9, 25.5],
    ['lamp', -25.5, 4.9],
    ['lamp', 3.8, -25.6],
    ['barrels', 11.8, 15.2, 270],
    ['crates', -22.4, 6.5, 90],
    ['haystack', -17.5, -17.4],
    ['hand_cart', -10.4, -18.1, 270],
  ],
  河谷村: [
    ['well', 0.1, 0.1],
    ['stall_fruit', -1.1, 4],
    ['stall_cloth', -4.8, 4.1],
    ['notice_board', -15.2, -5.1],
    ['bench_flowers', 2.4, -1.1],
    ['lamp', -23.3, -4],
    ['lamp', 15.1, 18.1],
    ['lamp', -3.7, 25.4],
    ['lamp', 25.4, 4.1],
    ['lamp', 4.3, 25.6],
    ['lamp', -25.6, 4.1],
    ['lamp', 4.1, -25.6],
    ['barrels', 8.9, 8.7, 180],
    ['crates', 14.7, -4.6],
    ['haystack', -18.4, -14.4, 60],
    ['hand_cart', 5.4, 10.6, 270],
  ],
};

// 中央大魔王的戰場：三個村莊之間（離河、道路、橋、山脊、村莊與巢穴都夠遠，附近接近平地；固定位置，地形自動整平）
const KING_SITE = { x: -87, z: -180 };

export const config = {
  render: {
    maxPixelRatio: 2, // 手機效能：devicePixelRatio 上限
    antialias: true,
    // 色調映射：none｜neutral（保留鮮豔顏色、壓住過亮）｜aces（對比強、顏色偏灰）。
    // 霧與天空不經過色調映射，遠處才會接得起來
    toneMapping: { mode: 'neutral', exposure: 1.1 },
    fov: 55,
    near: 0.1,
    far: 400,
    shadowMapSize: 2048, // 以中高階手機為準（降級時 quality.low）
    shadowArea: 20, // 陰影相機涵蓋範圍（半邊長，公尺），會跟著玩家移動
    // 畫質：預設以中高階手機為準（上面與各系統的數值）。autoDowngrade：開始 warmup 秒後，連續 sustain 秒每秒不到 minFps 幀，
    // 就換成 low（只降一次，不會再升回去；systems/QualityManager.js）
    quality: {
      autoDowngrade: { enabled: true, minFps: 40, sustain: 6, warmup: 10 },
      low: {
        maxPixelRatio: 1.5,
        shadowMapSize: 1024,
        shadowArea: 14,
        pineMaxNear: 20, // props.pine.maxNear
        fullDetailDistance: 100, // villageModels.lod.fullDetailDistance
        monsterCap: 14, // monster.maxAliveCap
        waterBolts: 4, // 水魔法彈完整特效同時幾顆
        lightBolts: 6, // 光箭完整特效同時幾支
        healFx: 2, // 教堂回血特效同時幾人
        riverFine: false, // 河水的細波紋
      },
    },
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
    // 匯入的地形：Vision PCG 匯出的山谷（資料 src/game/data/visionValley.js，由 scripts/import-visionpcg.mjs 產生）。
    // 疊在原本的丘陵上（以匯出地形邊緣的平均高度為 0），邊緣、河流、道路附近淡出，平地區與山脊照樣蓋過它。
    // 樹與石頭沿用匯出的分布，但種我們自己的松樹／闊葉樹／稜角岩（匯出的模型一棵 5000～7700 個三角形，手機跑不動）
    imported: {
      enabled: true,
      name: '山谷', // 小地圖上的名稱
      center: { x: -20, z: -215 }, // 中央大魔王戰場（KING_SITE）的東北邊，夾在長河與北方山脊之間
      footprint: 100, // 在遊戲裡的邊長（公尺）：匯出是 128 公尺，縮成 100 才放得進河與山脊之間
      heightScale: 0.6, // 高度倍率（匯出的起伏約 -16～+28 公尺）
      edgeFade: 24, // 從邊緣往內多寬淡入（公尺）
      edgePower: 3, // 外形：圓角方形（超橢圓的次方，2＝圓、越大越方）
      riverClear: [6, 26], // 離河岸這個距離（公尺）內不疊加：[完全沒有, 完全疊加]
      roadClear: [3, 20], // 離路邊
      trees: {
        pineKinds: [1, 3, 5, 7], // 匯出的 trees/N 裡哪些種成松樹（其他種闊葉樹）
        sourceScale: [0.38, 1.7], // 匯出的樹縮放範圍：對應到 scatter.treeScale
        maxSlope: 0.5, // 坡度（法線水平分量）超過就不種（陡坡縮放後還是太陡的地方）
      },
      rocks: { scale: 1.3 }, // 匯出的石頭縮放 × 這個值（再夾在 scatter.rockScale 內）
      clearWeight: 0.35, // 匯入權重超過這個值的地方不撒隨機的樹與石頭（改用匯出的分布）
    },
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
      ...VILLAGES.map((v) => ({ x: v.x, z: v.z, radius: v.radius, falloff: 24 })),
      ...SHOP_LOCATIONS.map((s) => ({ x: s.x, z: s.z, radius: 7, falloff: 14 })),
      ...CHAPEL_LOCATIONS.filter((c) => !c.village).map((c) => ({ x: c.x, z: c.z, radius: 12, falloff: 16 })), // 野外教堂
      ...LAIRS.map((l) => ({ x: l.x, z: l.z, radius: 11, falloff: 16, craterable: true })), // 區域魔王的戰場
      { ...KING_SITE, radius: 18, falloff: 22, craterable: true }, // 中央大魔王的戰場
      // craterable：沒有建築的平地區，蒼石墜落可以砸出隕坑（村莊、商店、教堂不行）
    ],
    colors: {
      grassLow: '#5f8a42',
      grassHigh: '#8fa356',
      dirt: '#8a7350',
      rock: '#8c8a83',
    },
    cameraClearance: 1.5, // 鏡頭至少比地面高多少（避免鑽進山坡）
    // 山脊：沿著道路隆起的山，道路走在稜線上。高度從道路一端（村莊）慢慢長高到中間的 peak，再慢慢降到另一端
    ridges: [
      {
        road: '河谷村 → 松林村', // 對應 waterways.roads 的 name
        peak: 46, // 中間最高點比周圍高多少（公尺）
        profilePower: 1.4, // 沿稜線的高度曲線 sin(πs)^power：越大越尖
        halfWidth: 64, // 山從稜線往兩側延伸多寬
        crestHalfWidth: 6, // 稜線上平坦的寬度（道路走在這裡）
        flatten: 0.85, // 山上原本丘陵起伏保留多少（1 = 完全壓平）
      },
    ],
  },

  // 河流與道路（game/waterways.js）。控制點用 Catmull-Rom 曲線平滑；
  // 道路與河流相交的地方自動架橋。河水可以涉水而過（變慢），橋上照常行走。
  waterways: {
    // 河流從右上（東北）的支流匯合（北溪 → 東溪 → 長河），再彎彎曲曲地往左（西）流出地圖。
    // 控制點從源頭寫到下游；支流用 joins 指向主流（寫在主流之後，最後一點落在主流上）。
    rivers: [
      {
        name: '長河', // 主流：從匯流處往西，穿過三個村莊之間，經過河谷村南邊流出地圖
        width: 12,
        points: [[175, -150], [128, -128], [80, -150], [36, -142], [-8, -158], [-50, -140], [-96, -122], [-140, -136], [-180, -158], [-230, -150], [-272, -196], [-322, -194], [-352, -146], [-404, -124], [-446, -172], [-500, -214], [-548, -176], [-596, -150], [-660, -178]],
      },
      {
        name: '東溪', // 從地圖右邊流進來，接住北溪後繞過松林村東南側
        width: 8,
        joins: '長河',
        points: [[660, -470], [586, -432], [520, -470], [458, -420], [400, -380], [348, -398], [300, -350], [276, -292], [262, -224], [222, -176], [175, -150]],
      },
      {
        name: '北溪', // 從地圖上方流下來，在松林村東北邊匯入東溪（不會穿過山脊）
        width: 8,
        joins: '東溪',
        points: [[318, -660], [290, -592], [330, -522], [304, -462], [334, -424], [348, -398]],
      },
    ],
    roads: [
      // 道路從村莊的城門／圍欄門出發（四個門在東南西北，見 walls）
      {
        name: '晨風村 → 河谷村', // 晨風村西門 → 過長河 → 河谷村南門
        points: [[-46, -24], [-76, -36], [-106, -62], [-136, -94], [-162, -118], [-176, -140], [-180, -164], [-192, -184], [-208, -196]],
      },
      {
        name: '晨風村 → 松林村', // 晨風村北門 → 過長河 → 松林村西門
        points: [[-2, -68], [10, -94], [30, -116], [44, -140], [50, -160], [66, -182], [100, -204], [128, -224], [146, -244], [156, -250]],
      },
      {
        name: '河谷村 → 松林村', // 河谷村北門 → 山脊稜線 → 松林村北門
        points: [[-210, -264], [-198, -290], [-172, -312], [-140, -330], [-100, -352], [-50, -340], [0, -318], [46, -324], [86, -306], [124, -298], [160, -294], [188, -286]],
      },
      {
        name: '松林村東小徑', // 松林村東門 → 過東溪
        points: [[224, -250], [248, -262], [270, -286], [302, -300], [334, -296], [362, -312]],
      },
    ],
    river: {
      sampleStep: 4, // 曲線取樣間距（公尺）
      depth: 0.55, // 河道中央比水面低多少（加上 lip，中央水深約 0.85 公尺：大約到腰）
      lip: 0.3, // 河岸高出水面（河道邊緣低於水面）的落差
      bankBase: 5, // 河岸斜坡寬度（公尺）
      bankSlope: 0.9, // 地形比水面高越多，斜坡越寬（每公尺高差）
      bankMax: 26,
      levelSmoothing: 80, // 水位：沿河取地形高度的移動平均視窗（公尺）
      levelDrop: 0.8, // 水面比平均地形低多少
      joinRamp: 40, // 支流最後幾公尺平順接上主流水位
      color: '#3f86b8',
      opacity: 0.84,
      flowSpeed: 0.35, // 水紋流動速度（每秒）
      rippleScale: 10, // 水紋貼圖沿河重複間距（公尺）
      // 水面 shader（systems/riverMaterial.js）；關掉就用上面的捲動貼圖
      surface: {
        enabled: true,
        deepColor: '#1f6f9e',
        shallowColor: '#58b5b8',
        skyColor: '#cfe6f5', // 斜看時反射的天空色
        foamColor: '#f2fbff',
        flowSpeed: 1.6, // 水流速度（公尺／秒）
        waveScale: 0.5, // 波紋密度（每公尺幾個起伏）
        waveStrength: 0.22, // 波紋傾斜程度（反光的碎度）
        glint: 0.7, // 太陽閃光強度
        reflect: 0.45, // 天空反射強度
        shoreWidth: 2.4, // 岸邊多寬是淺水（公尺）
        foamWidth: 0.55, // 岸邊白沫寬度（公尺）
        edgeOpacity: 0.55,
        centerOpacity: 0.9,
      },
      // 河水過不去，只能走橋（waterways.resolveWater）
      bedColor: '#6f6a4c',
      bankColor: '#9c8e62',
    },
    road: {
      width: 3.6,
      sampleStep: 2,
      lift: 0.07, // 貼地抬高（再加 polygonOffset），避免與地形互相遮擋
      color: '#a38a5f',
      edgeColor: '#8a7350',
      treeClearance: 2.5, // 道路兩側多寬不長樹
    },
    bridge: {
      // 橋頭高度＝兩端 levelProbe 公尺外路面的平均（最多高出水面 maxAbove），兩端的路用 approach 公尺的緩坡接上去
      levelProbe: 8,
      maxAbove: 5.6,
      minAbove: 2.6,
      approach: 26, // 引道長度（公尺）
      approachHalf: 4.2, // 引道平坦部分的半寬
      approachFade: 9, // 引道兩側斜坡寬度（公尺）
      underDeck: 0.18, // 橋頭下面的土比橋面低多少（不會從橋面穿出來）
      straight: 6, // 橋頭外多少公尺的路和橋成一直線
      straightFade: 24, // 再外面多少公尺慢慢轉回原本的彎
      // 每條路用哪一座橋（models 的名稱；沒寫的用 default）
      use: { '晨風村 → 河谷村': 'royal', '晨風村 → 松林村': 'stone', 松林村東小徑: 'covered', default: 'stone' },
      // 橋的模型（使用者提供；長沿 x、底部 y=0）。數值都是原檔座標、乘 scale 前：
      // half 半長、walk 可走半寬、gate [離中心多遠之後, 門口半寬]、outer 外側半寬（從側面擋住）、abutment 橋台長度、
      // legTop：低於這個高度的頂點是橋墩底部，往下拉到河床；
      // deck：[離中心的距離, 橋面高度]（由外往內，量自模型；角色站的高度）
      models: {
        royal: {
          file: 'assets/props/bridges/01_royal_bridge.glb',
          scale: 1.12, half: 12.75, walk: 2.45, gate: [10.3, 1.75], outer: 4.0, abutment: 2.6, legTop: 0.75,
          deck: [[12.75, 4.73], [12.25, 4.75], [11.8, 5.3], [11.05, 5.43], [9.75, 5.5], [8.75, 5.66], [7.25, 5.88], [5.75, 6.06], [3.75, 6.2], [0, 6.38]],
        },
        stone: {
          file: 'assets/props/bridges/03_stone_arch_bridge.glb',
          scale: 1.2, half: 10.5, walk: 2.0, gate: null, outer: 2.6, abutment: 2.4, legTop: 0.75,
          deck: [[10.5, 3.8], [10.2, 3.95], [9.6, 4.62], [8.8, 4.66], [7.5, 4.87], [6.5, 5.02], [5, 5.21], [3.5, 5.34], [1.5, 5.45], [0, 5.47]],
        },
        covered: {
          file: 'assets/props/bridges/04_covered_bridge.glb',
          scale: 1.25, half: 9.6, walk: 1.85, gate: [8.3, 1.6], outer: 2.6, abutment: 2.0, legTop: 0.75,
          deck: [[9.6, 2.7], [0, 2.7]],
        },
      },
      // 塔樓、屋頂擋在玩家前面時網點透明（utils/seeThrough.js）
      seeThrough: { height: 1.0, radius: 3.4, inner: 0.6, minAlpha: 0.12, depthMargin: 0.9, below: 0.5 },
      // 模型載入失敗時的方塊木橋
      plankColor: '#8b6a43',
      beamColor: '#5e4329',
      postSpacing: 2.2,
    },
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
    rockRadius: 0.6, // 稜角岩的半寬約 0.6 公尺（乘上縮放）
    colors: {
      trunk: '#5a3d26',
      pine: '#335f3f', // 遠方的低模松樹（顏色接近 props.pine 的精細松樹）
      pineTop: '#3f7048',
      oak: '#4f8a38',
      rock: '#85837c',
    },
  },

  // 00GameDevs 的程序化模型（MIT，src/vendor/；轉換在 game/propAssets.js）
  props: {
    watercolor: { wash: 0.65, paper: 0.5, pigment: 0.55 }, // 水彩 shader 的強度（圍欄、石頭）
    pine: {
      colors: { primary: '#3f7350', secondary: '#7a5a3e', accent: '#a9b25e' }, // 針葉、樹皮、新芽
      scale: 1.17, // 放大到與遠方的低模松樹一樣高（約 4.4 公尺，再乘每棵的 treeScale）
      nearRadius: 42, // 玩家這個距離內的松樹用精細模型（要大於 trees.cutRange）
      maxNear: 34, // 最多幾棵用精細模型（每棵約 6000 個三角形，含陰影再算一次）
      lodStep: 3, // 玩家每走幾公尺重新分配一次
    },
    rock: {
      colors: { primary: '#8a8f8c', secondary: '#a6a596', accent: '#7c8a7f' },
      scale: 0.72, // 原模型約 1.75 公尺高
    },
    fence: {
      colors: { primary: '#9b7651', secondary: '#7d5f42', accent: '#5f6a6a' }, // 木板、樁與橫木、金屬
      depthScale: 1.6, // 厚度方向的縮放（長度與高度自動貼合 walls.fence.segmentLength／height）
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
    // 以下為所有種類共用；各種類的速度、傷害等見 enemies
    turnSpeed: 8,
    hp: 1, // 等級 1 時的基礎血量（乘上各種類的 hpMultiplier）
    hpPerLevel: 0.3, // 玩家每升一級，新生成的怪物血量 +此值（傷害成長比這快）
    xp: 10, // 基礎經驗值（乘上各種類的 xpMultiplier）
    radius: 0.5, // 碰撞半徑（彼此推擠用，乘上體型）
    separationStrength: 5,
    // 怪物的攻擊目標：同伴比玩家近到「玩家距離 × 此倍率」以內時，改打同伴
    targetCompanionFactor: 0.75,
    hitKnockback: 6, // 被砍但沒死時往後退的速度
    hitFlashTime: 0.12,
    bobHeight: 0.08, // 走路上下彈跳
    bobSpeed: 9,
    windupColor: '#ff2a1a', // 蓄力攻擊時的發光顏色
    blobShadowRadius: 0.55,
    blobShadowOpacity: 0.35,
    // 難度隨玩家等級上升
    maxAlivePerLevel: 0.5,
    maxAliveCap: 18, // 降級時 render.quality.low.monsterCap
    spawnIntervalPerLevel: -0.08,
    spawnIntervalMin: 0.8,
  },

  // 敵人種類。minLevel：玩家達到此等級才會出現；weight：生成權重
  // behavior：chase 直接追、zigzag 蛇行衝刺、ranged 保持距離射箭、windup 近身後蓄力重擊
  enemies: {
    goblin: {
      name: '哥布林',
      minLevel: 1,
      weight: 10,
      behavior: 'chase',
      scale: 1,
      hpMultiplier: 1,
      xpMultiplier: 1,
      speed: 2.4,
      damage: 8,
      contactDistance: 1.1,
      attackCooldown: 1.2,
    },
    runner: {
      name: '斥候',
      minLevel: 2,
      weight: 4,
      behavior: 'zigzag',
      scale: 0.8,
      hpMultiplier: 0.6,
      xpMultiplier: 1,
      speed: 4.6,
      damage: 5,
      contactDistance: 0.95,
      attackCooldown: 0.9,
      zigzagFrequency: 2.4, // 每秒擺動幾次（弧度倍率）
      zigzagAngle: 0.8, // 最大偏離角（弧度）
    },
    archer: {
      name: '弓手',
      minLevel: 3,
      weight: 3,
      behavior: 'ranged',
      scale: 1,
      hpMultiplier: 0.8,
      xpMultiplier: 1.5,
      speed: 2.2,
      damage: 10, // 箭的傷害
      contactDistance: 1.1,
      attackCooldown: 1.4,
      keepMin: 7, // 與玩家保持的距離範圍（公尺）
      keepMax: 11,
      shootRange: 14,
      drawTime: 0.6, // 拉弓時間（會發光，可預判）
      shootCooldown: 2.6,
    },
    brute: {
      name: '食人魔',
      minLevel: 4,
      weight: 2,
      behavior: 'windup',
      scale: 1.5,
      hpMultiplier: 3,
      xpMultiplier: 3,
      speed: 1.7,
      damage: 22,
      contactDistance: 1.0, // 乘上體型
      attackCooldown: 1.6,
      windupTime: 0.7, // 蓄力時間：發紅光，玩家可趁機退開或先砍死它
      reachMultiplier: 1.3, // 蓄力結束時，玩家在接觸距離 × 此倍率內才會被打中
    },
  },

  boss: {
    name: '惡魔領主',
    everyLevels: 3, // 每升到 3 的倍數級出現一次
    spawnDistance: 16,
    scale: 2.4,
    hpBase: 25, // 血量 = hpBase + hpPerLevel × 等級
    hpPerLevel: 6,
    xpBase: 150,
    xpPerLevel: 30,
    speed: 1.5,
    contactDistance: 1.0, // 乘上體型
    slamRange: 6, // 玩家在此距離內就會蓄力重踏
    slamRadius: 4, // 重踏範圍
    slamWindup: 0.9, // 地面警示圈顯示的時間
    slamDamage: 25,
    slamCooldown: 4.5,
    slamKnockback: 12,
    slamTrauma: 0.6,
    summonInterval: 10, // 每隔幾秒召喚小兵
    summonCount: 3,
    summonRadius: 3,
    spawnCapFactor: 0.5, // Boss 在場時，一般怪物上限乘以此倍率
    respawnDelay: 8, // 玩家倒下清場後，幾秒後 Boss 重新出現
    retryDelay: 3, // 附近找不到出現位置（玩家在村莊牆內）時，幾秒後再試
    telegraphColor: '#ff3b2a',
  },

  // 北邊山路（山脊稜線道路）的弓箭手部隊：玩家走上山（站在山脊上）時，在前方山路上出現 size 名弓箭手；
  // 一次只有一隊，整隊被消滅或被甩開後，冷卻 cooldown 秒才出下一隊
  // 冒險者公會的任務（systems/QuestSystem.js）：一次只能接一個；完成得到金幣，失敗（或放棄）賠償報酬的一半（不夠就記成欠款）
  // 報酬、商隊血量、伏兵與大軍數量隨等級成長（Progression.questStats）
  quests: {
    failPenalty: 0.5, // 失敗賠償 = 報酬 × 這個比例
    triggerRadius: 1.6, // 公會門口多近會打開任務選單
    abandonConfirmTime: 3, // 「放棄任務」要在幾秒內按第二次
    // 商隊護送：每個村莊的公會都接；從出發村莊的門內出發，沿道路走到另一個村莊
    escort: {
      list: [
        { id: 'escort-pine', title: '護送商隊到松林村', from: '晨風村', to: '松林村', road: '晨風村 → 松林村', startGate: 'north', endGate: 'west', rewardFactor: 1 },
        { id: 'escort-vale', title: '護送商隊到河谷村', from: '晨風村', to: '河谷村', road: '晨風村 → 河谷村', startGate: 'west', endGate: 'south', rewardFactor: 0.95 },
        // reverse：沿道路反方向走（道路的控制點是從另一頭寫的）
        { id: 'escort-pine-morning', title: '護送商隊到晨風村', from: '松林村', to: '晨風村', road: '晨風村 → 松林村', reverse: true, startGate: 'west', endGate: 'north', rewardFactor: 1 },
        { id: 'escort-pine-vale', title: '護送商隊翻山到河谷村', from: '松林村', to: '河谷村', road: '河谷村 → 松林村', reverse: true, startGate: 'north', endGate: 'north', rewardFactor: 1.35 }, // 山脊路較長，還有弓箭手部隊
        { id: 'escort-vale-morning', title: '護送商隊到晨風村', from: '河谷村', to: '晨風村', road: '晨風村 → 河谷村', reverse: true, startGate: 'south', endGate: 'west', rewardFactor: 0.95 },
        { id: 'escort-vale-pine', title: '護送商隊翻山到松林村', from: '河谷村', to: '松林村', road: '河谷村 → 松林村', startGate: 'north', endGate: 'north', rewardFactor: 1.35 },
      ],
      gateInset: 6, // 商隊在城門內多遠出發／抵達
      speed: 2.2, // 商隊速度（公尺／秒）：比哥布林慢，伏兵追得上
      blockedRange: 2.2, // 怪物貼在馬車外緣這個距離內時商隊停下來（被包圍就走不了）
      followRange: 16, // 玩家在這個距離內商隊才會前進（太遠就停下來等）
      hp: 420, // 商隊血量（商人與馬車共用；歸零＝任務失敗）
      hpPerLevel: 70,
      bodyRadius: 1.5, // 怪物攻擊、推擠用的半徑（馬車中心）
      reward: 140,
      rewardPerLevel: 22,
      ambushAt: [0.2, 0.45, 0.68, 0.88], // 走到路程的這些比例時，路邊出現伏兵（一定先打商隊）
      ambushCount: 4,
      ambushPerLevel: 0.35, // 每級多幾隻
      ambushMax: 10,
      ambushDistance: 24, // 從商隊前方側邊多遠的地方出現
      ambushTypes: ['goblin', 'goblin', 'runner', 'archer', 'brute'],
      warnFractions: [0.5, 0.25], // 商隊血量低於這些比例時跳出警告
      // 商人：有馬車模型時坐在車頭前板上（seat，馬車座標、跟著車身起伏；動作 sitClip），否則走在馬車左側（side／forward）
      merchant: {
        file: 'Rogue', height: 1.75, tint: '#e8cfa8', equip: ['Rogue_Cape'], side: -1.35, forward: 0.4,
        seat: { enabled: true, x: 0, y: 0.72, z: 1.0 },
        sitClip: 'Sit_Chair_Idle',
      },
      colors: { wood: '#8a5a32', darkWood: '#4a3020', canvas: '#efe3c4', horse: '#6b4a2e', mane: '#2e2016', crate: '#b08850' },
      // 馬車模型（使用者以 Prisma Render 製作，單位公尺、車頭 +z、地面 y=0）：載入後合併成一個頂點色 mesh（1 個 draw call）；
      // 模型沒有馬（includesHorse: false）時前面接內建的方塊馬；載入失敗就用內建的方塊貨車
      wagonModel: {
        enabled: true,
        // 模型檔：scale／rotY／offset 擺到車上（單位公尺、車頭 +z、地面 y=0）；legs：這個檔案裡的馬腿（材質名稱、前後分界的 z）
        parts: [{ file: 'assets/props/horse-wagon.glb', legs: { materials: ['horse_coat', 'horse_coatDark', 'horse_hoof'], splitZ: 2.5 } }],
        includesHorse: true, // 模型裡已經有馬
        offsetZ: -0.4, // 模型往後挪，讓商隊位置（馬車中心）和方塊版差不多
        horseOffsetZ: 0.2, // includesHorse 為 false 時：內建的馬往前挪，站在模型的車轅之間
        // 車輪轉動、馬腿擺動（模型是合併的一整塊：載入時依連通的零件分出車輪與馬腿，頂點 shader 旋轉，仍是 1 個 draw call）
        animation: {
          enabled: true,
          wheelMinSize: 0.5, // 輪框：高度與水平其中一邊都超過這個大小、另一邊很薄、
          wheelGround: 0.05, // 底部離地面不到這麼高的零件
          wheelJoin: 0.06, // 中心離輪框中心這麼近的零件（輻條、輪轂）跟著轉
          legMaxTop: 1.4, // 馬腿：零件頂端低於這個高度、
          legMinAbsX: 0.06, // 而且不在身體中線上
          hipDrop: 0.08, // 擺動的支點：腿最上緣往下這麼多
          stride: 1.9, // 走這麼多公尺，腿擺動一個循環
          legSwing: 0.42, // 腿擺動角度（弧度）
          swingSharpness: 6, // 起步／停下時擺幅漸變的快慢
        },
      },
      flashColor: '#ff3020',
    },
    // 擊退怪物大軍：山邊的村莊（松林村、河谷村）的公會接；大軍從山路那一側分波殺過來
    defense: {
      list: [
        { id: 'defend-pine', title: '擊退來襲的怪物大軍', village: '松林村', from: [134, -298] },
        { id: 'defend-vale', title: '擊退來襲的怪物大軍', village: '河谷村', from: [-176, -312] },
      ],
      // 每一波的組成（數量再乘上等級倍率）；最後一波有精英食人魔
      waves: [
        { goblin: 5, runner: 3 },
        { goblin: 4, archer: 3, runner: 2 },
        { goblin: 4, archer: 2, brute: 2, eliteBrute: 1 },
      ],
      scalePerLevel: 0.08, // 數量倍率 = 1 + scalePerLevel × (等級 − 1)
      scaleMax: 2.2,
      firstDelay: 6, // 接下任務後幾秒第一波出現
      nextWaveAlive: 2, // 這一波剩下幾隻以下就叫下一波
      waveDelay: 5,
      spread: 9, // 每一波在出發點周圍多大範圍出現
      timeLimit: 300, // 秒：時間到還沒打完＝村莊失守
      leaveDistance: 150, // 離開村莊這麼遠＝丟下村莊（失敗）
      reward: 180,
      rewardPerLevel: 26,
    },
    // 王國之心：擊倒中央大魔王累積 unlockKingKills 次後，每個冒險者公會都能接。
    // 到中央大魔王的戰場救出公主，帶她往南走到地圖南方邊境的 goal（中途一定要過河，只能走橋）。
    // 路線由玩家決定：公主沿著玩家走過的腳印（breadcrumbs）跟上來，所以會走同一座橋、同一道門；
    // 玩家在 followRange 內、中間沒有河或牆時直接走向玩家。路上有 pursuers.total 隻區域魔王級的怪物猛烈追來
    // （場上最多 maxActive 隻）。公主到達 goal 後怪物全部消失、滿天七彩煙火
    royal: {
      title: '王國之心',
      unlockKingKills: 3,
      start: [KING_SITE.x, KING_SITE.z], // 公主被關在中央大魔王的戰場
      goal: [0, 560], // 南方邊境（從戰場出發要渡過長河：西橋或東橋）
      goalRadius: 8, // 公主走到這麼近就算抵達
      goalAttract: 20, // 公主離終點這麼近（玩家也在旁邊）時自己走進光柱
      speed: 3.3, // 公主的步行速度（公尺／秒；玩家跑得比較快，要等她）
      followRange: 30, // 玩家在這個距離內公主才跟上（太遠就停下來等；被包圍也不會停下）
      keepDistance: 2.5, // 跟在玩家身後保持的距離
      crumbSpacing: 2, // 每隔幾公尺記一個玩家腳印
      radius: 0.45, // 公主與建築、樹、河岸、牆碰撞的半徑
      beacon: { radius: 2.4, height: 46, color: '#ffd34d' }, // 終點的金色光柱（不受霧影響，遠遠看得到）
      hp: 1500, // 公主血量（完全不保護的話，大約走到終點前會被追兵打倒）
      hpPerLevel: 100,
      reward: 3000,
      rewardPerLevel: 200,
      rewardXp: 2500, // 完成時額外的經驗
      warnFractions: [0.6, 0.3, 0.12],
      // 皇家馬車（使用者以 Prisma Render 製作）：接任務時停在終點光柱旁（goal＋park.offset，車頭朝 park.heading），
      // 公主抵達後上車（boardDelay 秒），往前加速奔馳 departDistance 公尺，最後 fadeTime 秒淡出。模型載入失敗就沒有這段演出。
      // 預設停在光柱西北邊、車頭朝東：鏡頭在南方時，馬車從畫面左邊往右邊跑出去（往南跑會直接衝到鏡頭後面看不到）
      carriage: {
        enabled: true,
        parts: [
          { file: 'assets/props/royal-carriage.glb', scale: 10, rotY: -Math.PI / 2 }, // 原檔很小、車頭朝 +x
          { file: 'assets/props/draft-horse.glb', offset: [0, 0, 2.6], legs: { materials: ['coat', 'coatDark', 'hoof'], splitZ: 0.05 } },
        ],
        animation: {
          enabled: true,
          wheelMinSize: 0.5,
          wheelGround: 0.08,
          wheelJoin: 0.08,
          legMaxTop: 1.4,
          legMinAbsX: 0.06,
          hipDrop: 0.08,
          stride: 2.8, // 奔馳的步幅比商隊大
          legSwing: 0.6,
          swingSharpness: 4,
        },
        park: { offset: [-8, -10], heading: Math.PI / 2 }, // heading：yaw，0＝朝 +z（南）、π/2＝朝 +x（東）
        door: { x: -0.9, y: 0, z: -0.25 }, // 車門（馬車座標：−x 是車頭朝東時的南側，朝向光柱），公主在這裡上車
        coachman: { file: 'Rogue', height: 1.75, tint: '#9fb0e8', equip: [], seat: { x: 0, y: 1.5, z: 1.04 }, sitClip: 'Sit_Chair_Idle' },
        boardDelay: 0.9,
        accel: 5, // 公尺／秒²
        speed: 12, // 最高速度（公尺／秒）
        departDistance: 45,
        fadeTime: 1.2,
        pitchSpan: 1.6, // 依前後這麼遠的地面高度差傾斜車身
      },
      // 公主模型（使用者以 Prisma Render 製作的 Q 版公主，靜態模型、自帶王冠）：合併成 1 個 draw call，
      // 走路時手腳依節點名稱繞肩膀／髖部擺動（named 第 0～3 組＝右腿、左腿、右手、左手；VehicleParts 讓右腿和左手同相位）。
      // 載入失敗就用下面 princess 的 KayKit 模型＋王冠
      princessModel: {
        enabled: true,
        parts: [
          {
            file: 'assets/props/chibi-princess.glb',
            scale: 1.05,
            named: [
              { nodes: ['legRight', 'sockRight', 'shoeRight', 'shoeToeRight'], pivot: [0.114, 0.306, 0] },
              { nodes: ['legLeft', 'sockLeft', 'shoeLeft', 'shoeToeLeft'], pivot: [-0.114, 0.306, 0] },
              { nodes: ['puffSleeveRight', 'sleeveRight', 'forearmRight', 'handRight'], pivot: [0.19, 0.58, 0] },
              { nodes: ['puffSleeveLeft', 'sleeveLeft', 'forearmLeft', 'handLeft'], pivot: [-0.19, 0.58, 0] },
            ],
          },
        ],
        animation: { enabled: true, stride: 1.1, legSwing: 0.55, swingScale: [1, 1, 0.6, 0.6], swingSharpness: 8 },
        bob: 0.03, // 走路時身體上下起伏（公尺）
      },
      princess: { file: 'Mage', height: 1.7, tint: '#ffc2e0', equip: ['Mage_Cape'], crownColor: '#ffd34d', ringColor: '#ff7ac8', bodyRadius: 0.7 },
      pursuers: {
        // 區域魔王級的怪物共 84 隻：1/3 從公主身後追來（chase），2/3 埋伏在河的南岸（ambush）：
        // 公主一過橋（不管走哪座）在她前方冒出一批，往終點的路上再分幾批，終點前還守著 10 隻
        total: 28, // 追兵（從身後追來）總數
        maxActive: 8, // 場上最多同時幾隻追兵（手機效能）
        interval: 1.7, // 每隔幾秒補一隻追兵
        startDelay: 4, // 公主出發後幾秒開始追
        behind: [16, 26], // 從公主後方多遠出現（公尺）
        spread: 14, // 左右散開
        speed: 4.2, // 比公主快很多：猛烈地一路追上來
        slamCooldown: 2.8, // 重踏冷卻（區域魔王是 4.5 秒；追兵攻勢比較猛）
        slamWindup: 0.4, // 蓄力時間短一點（區域魔王 0.9 秒），不然一直在走的公主都躲得掉
        slamRadius: 4.5,
        recycleDistance: 75, // 離公主這麼遠（例如被河或牆擋在另一邊）就收回，之後在公主附近重新出現
        // 埋伏（共 crossing + route.total + guard.count = 56 隻）：過河時一批、沿路分幾批、終點前守著一批
        ambush: {
          crossing: 6, // 公主一過河就在她前方冒出來的數量（少一點：橋頭不要擠成一團）
          route: {
            total: 40, // 之後沿路分批出現的總數
            at: [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2], // 公主離終點的距離剩下「過河時距離 × 這些比例」時各來一批（平均分配，每批 5 隻）
          },
          guard: {
            count: 10, // 守在終點前的數量
            triggerDistance: 75, // 公主離終點這麼近時在終點前出現（站崗）
            ring: [5, 15], // 離終點多遠（往公主那一側）
            spread: 16, // 左右散開
            engageDistance: 24, // 公主走到這麼近、或被打到，才離開崗位衝過來
          },
          maxActive: 8, // 場上最多同時幾隻埋伏（不含終點守衛；太多會把主角整個擋住）
          spawnPerStep: 1, // 每個邏輯步最多冒出幾隻
          ahead: [26, 40], // 在公主前方（往終點方向）多遠冒出來
          spread: 22, // 左右散開
        },
        scale: 2.2,
        types: ['skullWarlord', 'frostDemon', 'mushroomKing'], // 用區域魔王的模型
        rewardFactor: 0.25, // 每隻的經驗與金幣 = 區域魔王 × 這個比例（數量多）
      },
      fireworks: {
        duration: 10, // 秒
        perSecond: 9, // 每秒幾發
        colors: ['#ff3b3b', '#ff9a2e', '#ffe23b', '#4cff6a', '#3bd8ff', '#4b6bff', '#c45bff'],
        sparks: 70, // 每發的火花數
        speed: 9,
        life: 1.5,
        size: 0.24,
        distance: [12, 32], // 在玩家前方多遠
        width: 26, // 左右散開
        height: [3, 10], // 離玩家多高（鏡頭往下看，太高會在畫面外）
      },
    },
    // 大軍統領：「擊退怪物大軍」的最後一波、「大軍的報復」一開始，各有一隻領隊的怪物（Boss 行為：重踏＋召喚）。
    // 數值以區域魔王為基準；要打倒牠（和其他怪物）才算完成
    leader: {
      name: '大軍統領',
      hpFactor: 1.5, // 血量 = 區域魔王 × 1.5
      damageFactor: 1.5, // 重踏傷害 = 區域魔王 × 1.5
      xpFactor: 1.5, // 經驗 = 區域魔王 × 1.5（金幣與 Boss 相同）
      scale: 2.9,
      tint: '#ffb070', // 偏橘的色調（和區域魔王骷髏督軍區分）
      barRange: 45, // 離玩家這麼近時顯示 Boss 血條、切換 Boss 音樂
    },
    // 怪物大軍的報復：「擊退怪物大軍」累積完成 triggerWins 次，就在離玩家最近的村莊觸發
    // 總共 total 隻從村外四面八方殺過來，場上最多同時 maxActive 隻（被打倒就補上，直到補完）
    revenge: {
      triggerWins: 3,
      total: 240,
      maxActive: 60,
      spawnPerStep: 2, // 每個邏輯步最多補幾隻（避免一次生成太多卡頓）
      warnTime: 12, // 觸發後幾秒才開始進攻（先跳警告）
      ringMin: 8, // 從村莊的牆外多遠出現（公尺）
      ringMax: 30,
      activeDistance: 170, // 玩家離村莊這麼遠以內才進攻；離開就暫停（場上的怪物收起來，回來再繼續）
      types: ['goblin', 'goblin', 'goblin', 'runner', 'runner', 'archer', 'archer', 'brute'],
      eliteChance: 0.2,
      rewardFactor: 5, // 全部擊退的報酬 = 擊退大軍任務的報酬 × 這個倍數
    },
  },

  archerSquad: {
    size: 10,
    triggerRidge: 0.35, // 玩家所在位置的山脊程度（ridgeAt().p，0..1）超過這個值才會出現（＝在山上）
    spawnAhead: 38, // 沿山路離玩家多遠出現（公尺）
    minDistance: 26, // 出現位置至少離玩家這麼遠
    columns: 5, // 隊形：5 人一排，排成 2 排
    spacing: 2.2, // 同一排的間距（公尺）
    rowGap: 2.6, // 兩排之間的距離
    firstDelay: 3, // 第一次上山後幾秒出現
    cooldown: 70, // 下一隊出現前的冷卻（秒）
    despawnDistance: 110, // 隊伍離玩家超過這麼遠就撤退（不給獎勵）
    hpMultiplier: 1, // 相對一般弓手
    rewardGold: 150, // 整隊消滅的獎勵
    rewardXp: 120,
  },

  // 區域魔王：每個村莊外圍的巢穴各一隻，行為同 Boss（重踏＋召喚），數值以 boss 為基準放大。
  // 只在玩家走近巢穴時生成；玩家進入 aggroRadius（或砍牠）才開戰，離巢穴太遠就脫戰回巢並回血。
  areaBoss: {
    lairs: LAIRS,
    hpFactor: 2, // 血量 = Boss 血量 × 2
    damageFactor: 2, // 重踏傷害 = Boss × 2
    xpFactor: 2,
    goldFactor: 2,
    scale: 2.7,
    aggroRadius: 15, // 玩家離巢穴中心多近就開戰
    leashRadius: 36, // 開戰後玩家離巢穴超過此距離就脫戰
    regenPerSecond: 0.15, // 脫戰時每秒回復最大血量的比例
    activateDistance: 60, // 玩家離巢穴多近才生成（遠方不更新、不繪製）
    deactivateDistance: 80, // 沒開戰時，玩家離開多遠就收起來
    respawnTime: 300, // 被擊敗後幾秒（遊戲時間）重新出現；不存檔，重新載入就會回來（要在這段時間內打倒三隻才會引出中央大魔王）
    types: {
      skullWarlord: { name: '骷髏督軍' },
      frostDemon: { name: '霜角魔' },
      mushroomKing: { name: '蕈菇王' },
    },
  },

  // 傳送門：區域魔王被擊敗後，巢穴旁出現一個短暫的傳送門，通往還活著、最近的另一個區域魔王附近
  // （其他兩個都倒了、中央大魔王已解封時通往大魔王的戰場）。走進去就傳送，用過或時間到就消失
  portal: {
    life: 45, // 秒
    offset: 9, // 開在巢穴往村莊方向多遠（公尺）
    triggerRadius: 1.4, // 走到門前多近就傳送
    armTime: 1.2, // 出現後幾秒才能用（打完魔王時剛好站在那裡不會馬上被傳走）
    arriveMargin: 10, // 落點在目的地開戰範圍外再多幾公尺
    radius: 1.4, // 光環半徑
    height: 1.7, // 光環中心離地高度
    openTime: 0.6, // 張開的動畫時間
    fadeTime: 4, // 最後幾秒縮小淡出
    spinSpeed: 2.4, // 漩渦轉速（弧度／秒）
    motesPerSecond: 14, // 光環冒出的光點
    // 門框：00GameDevs 星紋之門（systems/PortalGateFx.js）；關掉就用原本的光環。poolSize＝同時最多幾個（其餘用光環）
    gate: { enabled: true, poolSize: 2, size: 1.3, color: '#b49cff', detail: 1, density: 0.5, speed: 1, lift: 0.4, closeTime: 0.8, coreScale: 1.05, coreLift: 0.45, signLift: 0.75 },
    color: '#7a5cff',
    coreColor: '#e6dcff',
  },

  // 中央大魔王：三個區域魔王「同時」處於被擊敗狀態（都還在重生倒數中）的瞬間，出現在地圖中央（KING_SITE），
  // 周圍有上百隻怪物的大軍。數值以區域魔王為基準（區域魔王本身是 Boss 的 2 倍）。被擊敗後要再次同時打倒三個區域魔王才會再出現。
  demonKing: {
    ...KING_SITE,
    name: '中央大魔王',
    hpFactor: 10, // 血量 = 區域魔王 × 10
    damageFactor: 5, // 重踏傷害 = 區域魔王 × 5
    xpFactor: 10, // 經驗、金幣 = 區域魔王 × 10
    goldFactor: 10,
    scale: 4.2,
    tint: '#ff6a6a', // 模型色調（偏紅）
    slamRange: 9, // 玩家在此距離內就會蓄力重踏（體型大，範圍也大）
    slamRadius: 6.5,
    aggroRadius: 30, // 玩家離戰場中心多近就開戰（大軍也一起動）
    leashRadius: 80, // 開戰後玩家離戰場超過此距離就脫戰（回去回血，大軍回到崗位）
    regenPerSecond: 0.05,
    activateDistance: 130, // 玩家離戰場多近才生成大魔王與大軍（遠方不更新、不繪製）
    deactivateDistance: 160,
    // 護衛大軍：總共 total 隻，場上最多同時 maxActive 隻（被打倒就從後方補上，直到補完）——手機效能考量
    horde: {
      total: 240,
      maxActive: 60,
      spawnPerStep: 2, // 每個邏輯步最多補幾隻（避免一次生成太多卡頓）
      ringMin: 7, // 圍在大魔王周圍的距離（公尺）
      ringMax: 24,
      types: ['goblin', 'goblin', 'goblin', 'runner', 'archer', 'archer', 'brute'],
      eliteChance: 0.15,
    },
  },

  // 小地圖：標出所有村莊與玩家位置。範圍自動涵蓋所有村莊（外加 margin），玩家走出範圍時貼在邊緣
  minimap: {
    kingColor: '#c040ff', // 中央大魔王（大的紫色菱形；開戰中閃爍）
    questColor: '#ffd34d', // 任務：商隊（方塊）與目的地（圓圈）
    questEnemyColor: '#ff4a3a', // 任務：怪物大軍（紅點）
    size: 168, // 桌機邊長（CSS px）
    mobileSize: 112, // 手機（寬度 ≤ 640px，或橫向且高度 ≤ 500px）
    margin: 70, // 村莊外再多涵蓋幾公尺
    updateInterval: 0.1, // 秒；玩家標記的重繪間隔
    background: 'rgba(30, 40, 28, 0.62)',
    border: 'rgba(232, 214, 170, 0.75)',
    villageColor: '#e8b65c',
    currentVillageColor: '#ffe39a', // 目前所在的村莊
    labelColor: '#f6ecd2',
    playerColor: '#7fd3ff',
    riverColor: '#4f9fd8',
    ridgeColor: 'rgba(120, 92, 60, 0.35)',
    stoneWallColor: 'rgba(225, 222, 214, 0.9)',
    fenceColor: 'rgba(170, 120, 70, 0.9)',
    chapelColor: '#c8ffd8',
    roadColor: 'rgba(214, 182, 128, 0.85)',
    villageMinRadius: 3.5, // 村莊圓點最小半徑（px）
    lairColor: '#e0443a', // 區域魔王巢穴（菱形）
    lairEngagedColor: '#ff7a5c', // 開戰中（閃爍）
    lairDefeatedColor: 'rgba(150, 150, 150, 0.6)', // 已擊敗、等待重生
    lairSize: 6.5, // 菱形半徑（px，桌機；手機依地圖大小縮放，最小 5）
    // 小地圖跟著視角旋轉（畫面上方＝鏡頭前方）；拖曳小地圖轉動視角，點 N 回到朝北
    northColor: '#ff6a5a',
    // 匯入的山谷（config.terrain.imported）：深綠色的圓角區塊＋虛線外框＋名稱
    valleyColor: 'rgba(38, 92, 52, 0.6)',
    valleyBorder: 'rgba(170, 220, 150, 0.85)',
    valleyExtent: 0.85, // 畫多大（佔匯入範圍半邊長的比例；外圍淡出的部分不畫）
    northRadius: 7, // N 標記半徑（px，桌機；手機依地圖大小縮放，最小 6）
    northTapRadius: 18, // 點在 N 周圍這個距離內（px）算點到
    tapMove: 6, // 移動不超過這個距離（px）才算點一下
    dragDeadZone: 8, // 離地圖中心太近時角度不穩，不轉
  },

  // 食物：隊伍的糧食（能量）會隨時間消耗，人越多吃越快；吃完了又沒買，所有人每秒扣血。
  // 在商店買（買了直接放進糧袋，能量加到 food 上，最多 max）
  food: {
    max: 200,
    start: 100, // 新遊戲／舊存檔沒有這個欄位時
    drainBase: 0.15, // 每秒消耗（只有玩家一個人時，200 能量約 22 分鐘）
    drainPerCompanion: 0.06, // 每多一位站著的同伴，每秒多消耗這麼多（五位同伴時約 0.45/秒）
    lowFraction: 0.2, // 低於這個比例時提醒「糧食快吃完了」
    starveDamage: 2, // 吃完後玩家每秒扣血
    companionStarveDamage: 2.5, // 吃完後每位同伴每秒扣血（可能會餓到倒下）
    respawnFood: 30, // 倒下醒來時村民給的應急口糧（糧袋少於這個數才補到這裡）
    items: [
      { id: 'bread', name: '麵包', icon: '🍞', energy: 20, price: 12, note: '便宜、能量少' },
      { id: 'cheese', name: '乳酪', icon: '🧀', energy: 45, price: 25, note: '份量適中' },
      { id: 'roast', name: '烤雞腿', icon: '🍗', energy: 80, price: 42, note: '飽足感高' },
      { id: 'ration', name: '旅行乾糧', icon: '🎒', energy: 140, price: 68, note: '最划算，適合遠行' },
    ],
  },

  // 教堂：不可破壞；周邊（以教堂為中心 healRadius 內）的玩家與同伴會持續回血，但怪物照樣可以攻擊
  chapel: {
    locations: CHAPEL_LOCATIONS,
    healRadius: 9, // 回血範圍（從教堂中心算，教堂本身約 4×10 公尺）
    healPerSecond: 6, // 每秒回多少血（玩家最大 100）
    companionHealPerSecond: 8,
    ringColor: '#9ff0c0', // 地面上的回血範圍光圈
    ringOpacity: 0.32,
    ringActiveOpacity: 0.55, // 玩家在範圍內時
    // 正在回血的人身上的森光治癒特效（00GameDevs Verdant Restoration，每個約 14 個 draw call）：
    // 同時最多幾個（玩家優先），觸控裝置較少；滿血或離開範圍就淡出
    healFx: { size: 1, speed: 1, maxActive: 4, lift: 0, fadeTimeout: 1.2 }, // fadeTimeout：淡出最多幾秒（原本約 0.85 秒），超過就強制收起來
    markerColor: '#ffe9a8', // 屋頂上方的十字（不受霧影響，遠遠看得到）
    markerHeight: 12,
    markerSize: 1.1,
    compassColor: '#b8f5c8', // 「最近的教堂」指引箭頭
    // 復活倒下的同伴：走到教堂門口（有同伴倒下時）打開復活選單；價格 = costPerLevel × 同伴等級
    revive: {
      costPerLevel: 40,
      doorOffset: 1.6, // 觸發點在正殿正面（區域座標 z = 3）前方多遠
      triggerRadius: 2.2,
    },
  },

  // 使用者提供的中世紀素材組（scripts/prepare-set-assets.mjs 打包；game/setAssets.js）：
  // 城牆與門（walls.*.models）、地標（landmarks.*.model）、闊葉樹、以及下面的擺設（systems/Scenery.js）
  setModels: {
    enabled: true,
    file: 'assets/props/medieval-set.glb',
    glow: 0.45, // 發光材質（窗、火、水晶）的自發光強度
    viewDistance: 190, // 擺設離玩家超過這個距離不畫（霧在 125 公尺已經完全遮住）
    repairTime: 180, // 被蒼石墜落清掉的村莊小物幾秒後補上
    seeThrough: { height: 1.0, radius: 3.2, inner: 0.6, minAlpha: 0.15, depthMargin: 1.2, below: 0.5 },
    // 碰撞：腰部高度（yMin～yMax）的輪廓切成 cell 公尺的格子
    collision: { cell: 0.4, yMin: 0.35, yMax: 1.7, iterations: 4 },
    oaks: ['tree_oak_a', 'tree_oak_b'],
    // 巢穴（高的東西在北半圈，鏡頭在南方時不會擋住）、王國之心終點北邊的邊境城門（公主穿過城門走到光柱；馬車在門的南邊）
    scenery: [
      ...LAIRS.map((l) => ({ name: `巢穴-${l.type}`, model: LAIR_MODELS[l.type], x: l.x, z: l.z })),
      { name: '大魔王戰場', model: 'lair_demon_throne', x: KING_SITE.x, z: KING_SITE.z },
      { name: '邊境城門', model: 'border_gate', x: 0, z: 543 },
    ],
    villageProps: VILLAGE_PROPS,
  },

  // 村莊的防護：主要的大村莊是石造城牆，其他是木圍欄（VILLAGES[].walls）。
  // 一圈分成許多段，每段可以被玩家砍斷（出現缺口，怪物可以從缺口進來）；東南西北各有一道門，
  // 玩家與同伴可以通過（門會自動打開），怪物不能。牆內不會被攻擊（箭、重踏、近戰都擋住）。
  walls: {
    offset: 4, // 牆的半徑 = 村莊半徑 + offset
    doorOpenDistance: 7, // 玩家或同伴離門多近時門會打開
    doorSpeed: 2.2, // 開關門的速度（每秒，0..1）
    repairTime: 150, // 缺口幾秒後由村民修好（0 = 不修，重新載入才恢復）
    waypointInterval: 0.25, // 怪物每隔幾秒重新判斷要不要繞去缺口
    cutRange: 18, // 只判定玩家周圍這個距離內的牆段
    maxPerStroke: 2, // 一筆劃最多砍斷幾段
    fence: {
      segmentLength: 3, // 每段長度（公尺）
      height: 2.3,
      thickness: 0.6, // 碰撞厚度
      gateWidth: 4.4,
      stakeColor: '#7a5634',
      railColor: '#5e4329',
      capColor: '#d9b47a', // 砍斷時切口顏色
      models: { gate: 'wall_fence_gate', door: 'wall_fence_door', doorLift: 0.2 }, // 素材組（setModels）的模型
      cutMinLevel: 1, // 幾級可以砍斷
    },
    stone: {
      segmentLength: 4,
      height: 3.6,
      thickness: 1.4,
      gateWidth: 5,
      towerSize: 3.2,
      towerHeight: 5.6,
      stoneColor: '#9a958c',
      stoneDarkColor: '#7d7870',
      capColor: '#c9c3b6',
      woodColor: '#6b4a2b', // 城門
      models: { segment: 'wall_stone_segment', gate: 'wall_stone_gate', door: 'wall_stone_door', doorLift: 0.1 },
      cutMinLevel: 5, // 跟建築一樣，等級夠才能打破城牆
    },
  },

  // 玩家倒下：畫面漸暗 → 在起始村莊的冒險者公會門口醒來 → 畫面漸亮
  // 地標建築（冒險者公會、商店、教堂）的統一識別：每種一個顏色，所有村莊都一樣
  // - 門口上方的招牌（Sprite，不受霧影響）：同樣的形狀與字型，只換顏色與圖示
  // - 屋頂上方旋轉的標記：公會＝交叉雙劍（銀）、商店＝金幣（金）、教堂＝十字（白金）
  // model：素材組的模型；boxes：擋路的牆面 [x0, x1, z0, z1, 高]（區域座標，門朝 +z）；eaves：屋簷高度（以上只算外框）
  landmarks: {
    eaves: 2.6,
    sign: { width: 3.2, height: 0.8, height3d: 3.35 }, // 招牌大小（公尺）與離地高度（一樓門上方）
    guild: { text: '⚔ 冒險者公會', bg: 'rgba(58, 30, 14, 0.9)', border: '#d9b25f', fg: '#f4dc9c', signOffset: 4.8, model: 'landmark_guild', boxes: [[-3, 3, -4, 4, 6]] }, // 6×8，正面在 +4
    shop: { text: '◉ 商店', bg: 'rgba(20, 58, 30, 0.9)', border: '#ffd34d', fg: '#fff1b8', signOffset: 3.0, model: 'landmark_shop', boxes: [[-2, 2, -2, 2.2, 3.5]] }, // 4×4，正面在 +2
    chapel: { text: '✚ 教堂', bg: 'rgba(235, 238, 245, 0.92)', border: '#c9a24a', fg: '#3a4a7a', signOffset: 3.8, model: 'landmark_chapel', boxes: [[-2, 2, -7.2, 3, 4]] }, // 正殿正面在 +3
  },

  guild: {
    markerHeight: 10, // 屋頂上方交叉雙劍的高度
    markerSize: 1.4,
    markerColor: '#dfe6f2',
    hiltColor: '#c9a24a', // 劍柄、護手
  },

  respawn: {
    fadeOut: 1.8, // 秒
    hold: 0.9, // 全黑停留
    fadeIn: 1.2,
    doorOffset: 4.6, // 公會正面（+z）前方多遠醒來（從建築中心算）
    safeTime: 5, // 醒來後幾秒內不生成新怪物
    fadeColor: '#000000',
    // 在離倒下位置最近的村莊醒來：有冒險者公會的村莊在公會門口，其他村莊在村中心附近找一塊空地
    searchStep: 3, // 找空地時每圈半徑增加多少（公尺）
    searchAngles: 16, // 每圈試幾個方向
    clearance: 2, // 離建築至少多遠
    shopClearance: 4, // 離商店門口的觸發區至少多遠（醒來時不要直接打開商店）
  },

  projectile: {
    speed: 14, // 公尺／秒
    lifetime: 3,
    hitRadius: 0.55, // 打中玩家的距離
    slashPadding: 16, // 斬擊判定箭矢時外擴的 CSS px（箭很細，給寬一點）
    maxActive: 24,
    color: '#6b4a2b',
    tipColor: '#c9ccd1',
  },

  // 金幣：殺怪直接入帳
  economy: {
    goldPerEnemy: { goblin: 5, runner: 4, archer: 6, brute: 15 },
    eliteMultiplier: 3,
    bossGoldBase: 120,
    bossGoldPerLevel: 20,
    popupDuration: 0.9, // 「+N」浮字顯示時間（秒）
    // 修繕費：砍壞村莊的房屋、城牆或圍欄要付錢讓村民修（當場扣；金幣不夠就記成欠款，之後賺的金幣先拿去還）
    repairCosts: {
      building: 30, // 每切開一次房屋
      buildingPerLevel: 6, // 每一級多收（等級越高越有錢）
      stone: 20, // 城牆一段
      fence: 6, // 圍欄一段
    },
    repairNoticeCooldown: 8, // 修繕費提示橫幅的最短間隔（秒）
  },

  shop: {
    locations: SHOP_LOCATIONS,
    triggerRadius: 1.8, // 走到門口這個距離內就進入商店
    doorOffset: 3.2, // 觸發點在小屋正面前方多遠（公尺）
    markerHeight: 7.5, // 屋頂上金幣標記的高度
    markerSize: 0.8,
    markerColor: '#ffd34d',
    compassHideDistance: 14, // 離商店這麼近時隱藏指引箭頭
    villageCompassColor: '#9fd8ff', // 「最近的村莊」箭頭顏色
  },

  // 同伴：每種職業雇用一位，之後可以升級（最高 maxLevel）
  // 攻擊力 = 玩家目前的斬擊傷害 × damageRatio × (1 + levelBonus × (等級 - 1))
  companions: {
    maxLevel: 5,
    upgradeCostFactor: 0.75, // 升級價格 = 雇用價格 × 此值 × 目前等級
    levelBonus: 0.25,
    followDistance: 2.6, // 待命時圍在玩家身邊的距離
    aggroRange: 11, // 以玩家為中心，這個範圍內的敵人才會被同伴攻擊
    leashDistance: 16, // 離玩家太遠就回來
    downedLingerTime: 2.5, // 倒下後躺在原地多久才消失（秒）
    hurtFlashTime: 0.2,
    teleportDistance: 40, // 卡住太遠直接傳回玩家身邊
    releaseConfirmTime: 3, // 商店裡「解散」要在幾秒內按第二次才算
    waterCheckInterval: 0.3, // 每隔幾秒檢查同伴與玩家之間是否隔著河（隔著就傳回玩家身邊）
    types: {
      warrior: {
        name: '大劍戰士',
        role: '衝向敵人，大劍橫掃前方，一次打中多隻',
        price: 120,
        maxHp: 120, // Lv1 的血量（乘上等級加成）
        color: '#8a5a3a',
        speed: 5,
        attackRange: 2.2,
        cooldown: 1.4,
        damageRatio: 1.2,
        cleaveRadius: 2.6, // 橫掃範圍
        cleaveAngle: 2.2, // 橫掃角度（弧度）
      },
      rogue: {
        name: '盜賊',
        role: '動作很快，連續刺擊單一目標，優先處理弓手',
        price: 100,
        maxHp: 70,
        color: '#3d3d4a',
        speed: 7,
        attackRange: 1.5,
        cooldown: 0.55,
        damageRatio: 0.5,
      },
      wizard: {
        name: '巫師',
        role: '待在你身邊，朝遠處的敵人丟火球，範圍爆炸',
        price: 200,
        maxHp: 60,
        color: '#4a3a9a',
        speed: 5,
        attackRange: 12,
        cooldown: 2.4,
        damageRatio: 1.0,
        fireballSpeed: 13,
        blastRadius: 2.4,
      },
      priest: {
        name: '神官',
        role: '持續幫你回血，每隔一段時間大量治療',
        price: 180,
        maxHp: 70,
        color: '#e8e2cf',
        speed: 5,
        regenPerSecond: 1.2, // 每秒回血（乘上等級加成）
        healInterval: 10,
        healFraction: 0.2, // 大量治療：最大血量的比例（乘上等級加成）
      },
      hero: {
        name: '勇者',
        role: '強力近戰，並讓你的斬擊傷害提高',
        price: 500,
        maxHp: 150,
        color: '#d9b23a',
        speed: 6,
        attackRange: 2.3,
        cooldown: 1.1,
        damageRatio: 1.5,
        auraDamage: 0.2, // 玩家斬擊傷害加成（乘上等級加成）
      },
    },
    fireball: {
      maxActive: 12, // 同時飛行的火球上限（外觀見 vfx.wizardFireball）
      lifetime: 2,
    },
  },

  // 暫停選單最下面的隱藏符號：點了出現輸入框（不分大小寫、忽略空白）
  cheats: {
    symbol: '✦',
    codes: {
      showmethemoney: { gold: 10000, text: '金幣 +10000' },
      iamtheringking: { rings: 1, text: '蒼石墜落戒指 +1' },
      allbankinmyhome: { gold: 1000000, text: '金幣 +1000000' },
      // 傳送到打倒魔王後傳送門通往的地點（落在開戰範圍外）：1～3 區域魔王的巢穴（晨風村、松林村、河谷村旁），4 中央大魔王的戰場
      myprecious: { rings: 10, text: '蒼石墜落戒指 +10' },
      wrapping1: { warp: 1 },
      wrapping2: { warp: 2 },
      wrapping3: { warp: 3 },
      wrapping4: { warp: 4 },
      crazyboat: { airship: 'ship' }, // 飛天船（config.airship）：再輸入一次＝降落
      voyage: { airship: 'pirate' }, // 飛行海盜船（config.pirateShip）：再輸入一次＝降落
    },
  },

  save: {
    progressKey: 'diagonal-slash:progress',
    settingsKey: 'diagonal-slash:settings',
    version: 1, // 存檔格式版本；格式改變時遞增，舊檔會被當成沒有存檔
    autosaveInterval: 10, // 秒
  },

  // 設定的預設值（玩家在暫停選單調整後會存起來）
  defaultSettings: {
    volume: 0.8, // 0..1，乘上 audio.masterVolume
    musicVolume: 0.7, // 0..1，背景音樂（再乘上 volume 與 audio.music.volume）
    muted: false,
    showFps: true,
  },

  audio: {
    masterVolume: 0.55,
    minInterval: 0.035, // 同一種音效的最短間隔（秒），避免疊太多
    // 背景音樂（循環播放）；音檔原本很大聲，壓在音效底下
    music: {
      enabled: true,
      tracks: {
        main: 'assets/music/steel_against_the_sky.mp3',
        boss: 'assets/music/crown_of_broken_blades.mp3', // Boss 在場時
      },
      crossfade: 1.6, // 切換曲目的交叉淡入淡出秒數
      restartOnEnter: ['boss'], // 這些曲目每次切進來都從頭播放
      volume: 0.32,
      fadeIn: 2.5, // 開始播放時的淡入秒數
      duckFactor: 0.35, // 暫停選單開著時的音量比例
      duckFade: 0.4,
    },
  },

  // 精英怪：可套用在任何一般種類上。體型大、血厚、經驗多，讓傷害成長有意義（需要多刀）
  elite: {
    minLevel: 3, // 玩家達到此等級後才會出現（Boss 不會是精英）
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
    maxLevel: 99,
    // 升到下一級所需經驗：round(xpBase * level ^ xpGrowth)
    xpBase: 30,
    xpGrowth: 1.45,
    // 能力躍升的等級：斬擊與弓箭的成長一部分（milestoneShare）在這些等級一次跳上去（每個關卡等比例分到一份），
    // 其餘部分每級平均成長；fullLevel 全部到頂
    milestones: [20, 50, 80],
    milestoneShare: 0.5,
    healOnLevelUp: 1, // 升級時回復最大血量的比例
    shockwaveRadius: 5, // 升級震波：把附近怪物推開
    shockwaveSpeed: 12,
    trauma: 0.3,
  },

  // 斬擊隨等級成長（以 slash 的基礎值為起點）：傷害、長度、粗細、連砍數、範圍從 Lv1 的基礎值
  // 長到 fullLevel 時的最大值（之後不再變）；一半每級平均成長、一半在 Lv20／50／80 跳上去（progression.milestones）
  slashGrowth: {
    fullLevel: 99, // 這一級全部到頂
    lengthMax: 2.4, // 有效長度（螢幕短邊比例）
    paddingMax: 60, // 判定粗細（CSS px）
    damageMax: 74.5, // 斬擊傷害（Lv99；和原本每級 +0.75 的終點相同）
    targetsMax: 12, // 一筆劃最多砍中幾隻
    reachMax: 9, // 斬擊範圍（公尺）
  },

  slash: {
    // 以下為等級 1 的基礎值；依 slashGrowth 隨等級放大
    maxLength: 0.9, // 一筆劃的有效長度，佔螢幕短邊的比例
    minSpeed: 350, // 低於此速度（CSS px／秒）的滑動不算斬擊
    hitPadding: 10, // 判定粗細：包圍盒向外擴張多少 CSS px
    damage: 1,
    maxTargets: 3, // 一筆劃最多砍中幾隻
    reach: 5.5, // 斬擊只打得到玩家周圍這個距離內的目標（公尺；怪物、樹、牆、建築、箭）
    reachRingColor: '#ffffff', // 斬擊時腳下顯示範圍的光圈
    reachRingOpacity: 0.35,
  },

  // 攻擊方式：斬擊、雷電、火、水、光箭、弓箭、自動七選一（右下角的選擇按鈕，桌機 1～7 鍵切換），一次只用一種
  weapons: {
    default: 'slash',
    list: [
      { id: 'slash', name: '斬擊', icon: '⚔️', key: 'Digit1' },
      { id: 'magic', name: '雷電', icon: '⚡', key: 'Digit2' }, // id 沿用 'magic'（數值在 config.magic）
      { id: 'fire', name: '火', icon: '🔥', key: 'Digit3' },
      { id: 'water', name: '水', icon: '💧', key: 'Digit4' },
      { id: 'light', name: '光箭', icon: '🌟', key: 'Digit5' },
      { id: 'bow', name: '弓箭', icon: '🏹', key: 'Digit6' },
      { id: 'auto', name: '自動', icon: '🔄', key: 'Digit7' }, // 全自動：不用碰螢幕，水、弓箭、雷電、火、光箭自動往前進方向攻擊（config.autoFire）
    ],
  },

  // 魔戒：雷電、火、水、光箭一開始都不能用，要在商店（魔戒分頁）買對應的戒指（＝該魔法 Lv1）；
  // 之後買寶石一次升一級（強度看魔法自己的等級，不看玩家等級），價格 = gemPrice × 2^(目前等級 − 1)。
  // 可以賣回：退還 這個魔法總共花的錢（戒指＋所有寶石）× sellRatio，等級歸零
  magicRings: {
    maxLevel: 15,
    sellRatio: 0.5,
    list: [
      { id: 'magic', ringName: '雷電戒指', gemName: '雷電寶石', icon: '⚡', ringPrice: 300, gemPrice: 150, note: '點怪物劈出閃電；高等級會連鎖' },
      { id: 'fire', ringName: '火焰戒指', gemName: '火焰寶石', icon: '🔥', ringPrice: 300, gemPrice: 150, note: '往點的方向噴出一整片扇形火海' },
      { id: 'water', ringName: '流水戒指', gemName: '流水寶石', icon: '💧', ringPrice: 300, gemPrice: 150, note: '按住畫面，水球繞身、遇敵自動追蹤' },
      { id: 'light', ringName: '光箭戒指', gemName: '光箭寶石', icon: '🌟', ringPrice: 300, gemPrice: 150, note: '點地面或怪物，天上降下一陣光箭' },
    ],
  },

  // 弓箭（選弓箭時點畫面）：按一下就連發好幾支箭（依序射出，連發數隨等級增加）——點到的怪物先射，
  // 牠倒了就射附近的敵人；點地面就往那個方向射。連發結束後才冷卻；按住不放就一輪接一輪
  bow: {
    // 連發數與冷卻從 Lv1 的值變化到 fullLevel 的值（一半每級平均、一半在 Lv20／50／80 跳上去）；按住可以連發
    fullLevel: 99,
    cooldown: 0.7, // 秒（等級 1）
    cooldownMin: 0.32, // fullLevel 時的冷卻（連發之間仍有一點停頓）
    range: 32, // 瞄準範圍（公尺）
    arrows: 1, // 等級 1 一次連發幾支
    arrowsMax: 7, // fullLevel 時一次連發幾支
    burstInterval: 0.09, // 連發時每支箭的間隔（秒）
    damageRatio: 0.6, // 每支箭的傷害 = 斬擊傷害 × 這個比例
    speed: 32, // 公尺／秒
    homing: 5, // 追蹤強度（越大轉向越快）
    lifetime: 1.6,
    fanSpread: 0.14, // 沒有目標時扇形散開的角度間隔（弧度）
    targetRadius: 14, // 點到的位置附近多遠內的敵人會分到其他箭（公尺）
    hitRadius: 0.7, // 打中判定（乘上怪物體型）
    shaftColor: '#8a6a43',
    tipColor: '#e8e3d8',
  },

  // 魔法（選魔法時點畫面上的怪物）：瞬間落下閃電（電光特效）；傷害隨等級增加，
  // 等級高了閃電會連鎖跳到附近的敵人
  magic: {
    // 冷卻隨等級縮短（同弓箭）；按住可以連發
    cooldown: 0.42,
    cooldownPerLevel: 0.03,
    cooldownMin: 0.12,
    damage: 1.4, // 等級 1
    damagePerLevel: 1.0,
    speed: 20,
    homing: 12,
    lifetime: 2.5,
    hitRadius: 0.8,
    tapMaxMove: 14, // 輕點：按下到放開移動不超過這麼多 CSS px
    tapMaxTime: 0.3, // 而且不超過這麼多秒（否則算拖曳／斬擊）
    tapPadding: 28, // 點擊判定：怪物投影框往外擴多少 CSS px
    groundIterations: 4, // 點地面：用地形高度重新求交的次數（光箭落點、弓箭方向）
    tapAssist: 180, // 魔法、弓箭：沒點中時，改選離點擊位置這麼多 CSS px 內最近的怪物（手機只有右半螢幕能點）
    color: '#3f8dff', // 閃電外層光暈（電光藍）
    coreColor: '#e6f4ff', // 閃電核心
    size: 0.32,
    chainsEveryLevels: 4, // 每幾級多連鎖一隻（Lv5 起 1 隻、Lv9 起 2 隻…）
    chainsMax: 3,
    chainRange: 7, // 連鎖跳到這麼近的敵人（公尺）
    chainFalloff: 0.7, // 每跳一次傷害乘上這個比例
    trauma: 0.18, // 畫面震動
    // 光箭（獨立的攻擊方式 'light'）：點畫面，天上降下一陣光箭落在點的位置周圍（點在怪物身上就落在牠周圍），
    // 每支落地時對附近的敵人造成範圍傷害；傷害以魔法傷害為基準
    lightRain: {
      cooldown: 1.8, // 秒（等級 1）
      cooldownPerLevel: 0.05,
      cooldownMin: 0.9,
      arrows: 5, // 等級 1 一次落下幾支
      arrowsEveryLevels: 2, // 每幾級多一支
      arrowsMax: 14,
      radius: 2.6, // 落點散佈半徑（公尺）
      radiusPerLevel: 0.06,
      radiusMax: 4,
      damageFactor: 0.5, // 每支的傷害 = 魔法傷害 × 這個比例
      impactRadius: 1.3, // 每支落地時的傷害半徑（再加上怪物體型）
      range: 24, // 離玩家最遠能點多遠（更遠就拉回這個距離）
      height: 9, // 從多高落下（鏡頭低、往下看，太高會在畫面外）
      fallSpeed: 30, // 公尺／秒
      slant: 0.3, // 斜著落下（水平位移 ÷ 高度）
      spreadTime: 0.55, // 所有光箭在這段時間內陸續落下
      markLife: 0.9, // 地上的落點光圈顯示多久
      trauma: 0.08, // 每支落地的畫面震動
      // 落下中的光箭外觀：00GameDevs Plasma Dart（systems/LightBoltFx.js），池子用完的照舊畫光帶
      // 每支飛行約 4 個 draw call、爆開約 7 個；ramp：暗 → 中 → 亮 → 最亮（線性 RGB，依亮度換色）
      bolt: {
        poolSize: 14,
        size: 1,
        speed: 1,
        detail: 2,
        density: 1,
        color: '#ffd870',
        ramp: [[0.45, 0.2, 0.02], [1.0, 0.58, 0.12], [1.15, 0.92, 0.42], [1.25, 1.2, 1.05]],
      },
    },
    lightning: {
      life: 0.32, // 每道閃電顯示多久（秒）
      flickerInterval: 0.05, // 每隔幾秒重新產生鋸齒形狀（閃爍）
      segments: 12, // 鋸齒段數
      jitter: 0.16, // 鋸齒幅度（佔閃電長度的比例）
      branches: 3, // 分岔數
      glowWidth: 0.55, // 外層光暈寬度（公尺）
      coreWidth: 0.12, // 內層核心寬度
      sparks: 10, // 命中點的放射狀火花數
      sparkSize: 1.1,
    },
  },

  // 飛行道具特效（systems/ShotEffects.js，加法混色）：玩家的箭、同伴巫師的火球
  vfx: {
    emberGravity: 3, // 火星往下掉的加速度
    maxEmbers: 1100, // 同時最多幾顆火星（煙火時會用到很多）
    fireworkFlash: { life: 0.35, flashSize: 2.6, flashColor: '#ffffff', intensity: 0.8 },
    // 箭的拖尾：一道淡金色的光
    arrowTrail: { life: 0.16, width: 0.16, color: '#fff1c2', endColor: '#ffb648', intensity: 1.1 },
    // 箭發射時的閃光、命中時的火花
    arrowLaunch: { life: 0.15, flashSize: 0.9, flashColor: '#ffe7a8', intensity: 0.9 },
    cannonFlash: { life: 0.22, flashSize: 1.6, flashColor: '#ffd890', sparks: 8, sparkSize: 1.1, sparkColor: '#ffb040', intensity: 1.3, embers: 6, emberSpeed: 5, emberLife: 0.3, emberSize: 0.1, emberColor: '#ffa030' },
    cannonTrail: { life: 0.2, width: 0.35, color: '#fff0c8', endColor: '#5a4a3a', intensity: 0.7 },
    shieldHit: { life: 0.3, flashSize: 1.4, flashColor: '#c8f0ff', sparks: 10, sparkSize: 1.0, sparkColor: '#7fd8ff', intensity: 1.2, embers: 6, emberSpeed: 4, emberLife: 0.35, emberSize: 0.08, emberColor: '#a8e6ff' },
    arrowHit: {
      life: 0.28,
      flashSize: 0.8,
      flashColor: '#fff0c0',
      sparks: 8,
      sparkSize: 0.9,
      sparkColor: '#ffd27a',
      intensity: 1.2,
      embers: 6,
      emberSpeed: 4,
      emberLife: 0.35,
      emberSize: 0.08,
      emberColor: '#ffc860',
    },
    // 巫師火球外觀（00GameDevs Blazing Fireball）：poolSize 要比 fireball.maxActive 多（命中後的爆炸還會播約 1.7 秒）
    wizardFireball: { poolSize: 16, size: 0.55, speed: 1, detail: 1, density: 0.5, color: '#ff823e' },
    // 巫師火球外圍閃爍的光暈
    fireGlow: { size: 0.95, color: '#c2500f', flicker: 0.3 },
    // 神官：大量治療時從神官連到每個人的光束（被治療者腳下的法陣見 healSigil）；
    // 持續回血時身邊偶爾冒出的綠色光點
    healBeam: { life: 0.7, beamWidth: 0.5, beamColor: '#6dff9a', beamCoreColor: '#e8ffe0', intensity: 1.0 },
    // 療光法陣（00GameDevs Healing Sigil）：大量治療時每個被治療者腳下一個，跟著人走；
    // holdTime 秒後開始收尾（約 1 秒淡出）。poolSize＝同時最多幾個（玩家＋同伴），每個 3 個 draw call
    healSigil: { poolSize: 6, size: 1.2, color: '#86e9b2', density: 0.5, speed: 1, detail: 1, holdTime: 1.6, lift: 0.03 },
    healMote: { spread: 0.7, speed: 0.6, life: 1.0, size: 0.08, color: '#8cff9e', gravity: -0.6, perSecond: 2.5 },
    // 火球爆炸：大閃光、地上擴散的衝擊環、往外飛的火星（大小乘上爆炸半徑）
    // 光箭：落下的白金色光帶、頭部光暈、落地的閃光＋衝擊環＋光點；施放時地上的落點光圈
    lightArrowTrail: { life: 0.16, width: 0.32, color: '#ffffff', endColor: '#ffc840', intensity: 1.5 },
    lightArrowGlow: { size: 0.38, color: '#ffd870', intensity: 0.75 },
    lightImpact: {
      life: 0.4,
      flashSize: 1.1,
      flashColor: '#fff4c8',
      ringSize: 1.1,
      ringColor: '#ffd860',
      sparks: 10,
      sparkSize: 1.1,
      sparkColor: '#fff0a0',
      intensity: 1.2,
      embers: 8,
      emberSpeed: 3,
      emberLife: 0.45,
      emberSize: 0.09,
      emberColor: '#ffe9a0',
    },
    // 水魔法：繞圈與射出時的水藍色拖尾、命中水花
    waterTrail: { life: 0.22, width: 0.26, color: '#a8ecff', endColor: '#1a7ad0', intensity: 1.0 },
    waterOrbTrail: { life: 0.12, width: 0.2, color: '#8fe4ff', endColor: '#1a6ac0', intensity: 0.6 }, // 繞圈中的水球（數量多，拖尾短一點）
    waterHit: {
      life: 0.35,
      flashSize: 0.8,
      flashColor: '#7fdcff',
      ringSize: 0.8,
      ringColor: '#30b8ff',
      intensity: 1.0,
      embers: 10,
      emberSpeed: 3,
      emberLife: 0.45,
      emberSize: 0.08,
      emberColor: '#bdf0ff',
    },
    fireCast: { life: 0.25, flashSize: 1.1, flashColor: '#ff9a30', intensity: 0.9 },
    // 傳送門：張開／傳送時的紫色閃光、光環冒出的光點
    portalOpen: {
      life: 0.6,
      flashSize: 2.2,
      flashColor: '#9a7cff',
      ringSize: 2.2,
      ringColor: '#7a5cff',
      sparks: 12,
      sparkSize: 2,
      sparkColor: '#d8ccff',
      intensity: 1.0,
      embers: 18,
      emberSpeed: 3,
      emberLife: 0.7,
      emberSize: 0.1,
      emberColor: '#c8b8ff',
      emberGravity: -0.6,
    },
    portalMote: { spread: 0.3, speed: 0.6, life: 0.9, size: 0.09, color: '#b9a4ff', gravity: -0.8 },
    lightMark: { life: 0.9, ringSize: 1, ringColor: '#ffe27a' }, // 大小乘落點散佈半徑
    explosion: {
      life: 0.6,
      flashSize: 1.0,
      flashColor: '#d2621a',
      ringSize: 1.25,
      ringColor: '#ff6a10',
      sparks: 14,
      sparkSize: 1.0,
      sparkColor: '#ff9a30',
      intensity: 1.0,
      embers: 26,
      emberSpeed: 3.2,
      emberLife: 0.7,
      emberSize: 0.14,
      emberColor: '#ff7a1a',
    },
  },

  // 全自動（攻擊方式 'auto'）：選了之後不用碰螢幕，只要移動。
  // 水球一直繞圈、遇敵自動追蹤射出；弓箭、雷電、火、光箭冷卻一好就往面向（前進）的方向自動施放。
  // 附近 engageRange 內沒有敵人時不施放（不會一直在空地上放特效）；雷電、火、光箭還要前方有敵人才放
  autoFire: {
    engageRange: 18, // 玩家周圍這個距離內有敵人才自動攻擊（公尺）
    coneDeg: 120, // 「前方」的範圍：面向左右各 60°
    lightningRange: 16, // 雷電：前方這個距離內最近的敵人
    bowAimDistance: 10, // 弓箭：往前方這麼遠的點射（附近有敵人就自動追蹤牠）
    lightDistance: 7, // 光箭：落在前方這麼遠的地方
    lightEnemyMargin: 2.5, // 光箭：落點散佈半徑再加這麼多的範圍內有敵人才放
  },

  // 火魔法：往點的方向噴出火焰，打中射程內、扇形（1/3 個圓）範圍裡的所有敵人
  fire: {
    rangeFactor: 1.5, // 射程 = 斬擊範圍 × 這個比例
    arc: 120, // 扇形角度（度）：1/3 個圓
    damage: 2.2, // 等級 1
    damagePerLevel: 1.1,
    cooldown: 0.9, // 秒（等級 1）
    cooldownPerLevel: 0.025,
    cooldownMin: 0.45,
    flameSpeed: 22, // 火焰往外推進的速度（公尺／秒）：越遠的敵人越晚被燒到
    trauma: 0.12,
    // 特效：一整片扇形火海（systems/FlameSheetFx.js，自製 shader，每次施放 1 個 draw call）
    sheet: {
      poolSize: 3, // 冷卻最短 0.45 秒、一片 0.7 秒：最多同時兩片
      life: 0.7, // 施放後幾秒全部消失
      fadeTime: 0.25, // 最後這段時間火舌往下縮
      riseTime: 0.15, // 火線燒到之後火舌竄起的時間
      angularSegments: 28,
      radialSegments: 8,
      innerRadius: 0.1, // 半徑比例：玩家腳下這一小圈不燒
      curtains: [0.22, 0.36, 0.5, 0.63, 0.76, 0.88, 0.98], // 弧形火幕所在的半徑比例
      wobble: 0.045, // 火幕沿弧線前後彎曲的幅度（半徑比例）
      wobbleFreq: 5,
      heightRows: 4,
      height: 1.5, // 火舌最高（公尺）
      heightTaper: 0.35, // 越外圈越矮（最外圈 × (1 − taper)）
      lift: 0.02,
      floorLift: 0.12,
      frontWidth: 0.9, // 推進中火線的寬度（公尺）
      floorIntensity: 0.32, // 加法混色，火幕與地面重疊會變亮：保守一點
      flameIntensity: 0.62,
      scrollSpeed: 3.2, // 火舌往上捲的速度
      noiseScale: [1.3, 1.6], // 雜訊頻率（沿弧長每公尺、沿高度）
      colors: { deep: '#6a0c00', mid: '#e8420c', hot: '#ffa628', core: '#fff1b8' },
    },
  },

  // 蒼石墜落（戒指）：完成「王國之心」得到一枚（可以累積），一枚只能用一次。
  // 一把巨劍從天而降（00GameDevs Fire God Sword Descent，systems/StoneFallFx.js），爆開時
  // 施放當下「畫面 × viewScale」範圍內（且離玩家 maxDistance 公尺內）的怪物（含中央大魔王）、樹、石頭、城牆、房屋全部消失
  // （公會、商店、教堂不受影響；房屋與牆段之後照樣自動修好；怪物照樣給經驗與金幣），地面砸出隕坑，旁邊有河時河水流進坑裡
  stoneFall: {
    name: '蒼石墜落',
    icon: '💍',
    key: 'KeyF',
    viewScale: 1.3, // 畫面範圍的倍數（投影座標 |x|、|y| ≤ 這個值）
    maxDistance: 110, // 鏡頭看得到地平線：最遠只到這裡（公尺；霧在 125 公尺全白）
    aimRange: 60, // 點畫面決定落點：離玩家超過這個距離就拉回（公尺）
    speed: 2, // 特效播放速度（原檔 6.25 秒落地、8.25 秒爆開；2 倍速約 3.1／4.1 秒）
    blastRadius: 34, // 特效爆炸的半徑（公尺）：原檔約 80，依此縮放
    areaRadius: 40, // 落點這個半徑內一定全部消失（不管在不在畫面上）：涵蓋一整個村莊連同圍欄（河谷村半徑 28＋牆 4）
    modelRadius: 80,
    // 顏色：原檔是火紅色，戒指叫「蒼石」改成蒼藍色（改回原色就刪掉 colors）
    colors: { coreColor: '#effbff', flameColor: '#3aa8ff', deepColor: '#1a2f8f', cloudColor: '#111827' },
    glowIntensity: 1,
    landTrauma: 0.6, // 落地時畫面震動
    blastTrauma: 1.0, // 爆開時
    crater: {
      radius: 20, // 隕坑半徑（公尺）
      depth: 4.5, // 坑底比中心原本的地面低多少
      flatFraction: 0.5, // 坑底平的部分（半徑比例）
      rim: 0.9, // 坑緣隆起
      rimWidth: 0.25, // 坑緣寬度（半徑比例）
      wobble: 0.14, // 坑緣不是正圓：半徑依角度起伏的比例
      flatMaskMin: 0.15, // 平地區（村莊等）內不凹陷：flatMask 低於這個值完全不凹、高於 max 完全凹
      flatMaskMax: 0.6,
      waterReach: 16, // 坑緣到河岸這麼近：挖一條水道，河水流進坑裡
      channelHalfWidth: 2.2,
      channelBelow: 0.7, // 水道底比河的水位低多少
      channelTime: 1.2, // 河水沿水道流到坑裡的時間（秒）
      fillTime: 7, // 坑裡的水升到河的水位要幾秒
      blockDepth: 0.3, // 積水比這個深就走不過去（和河一樣被推回岸上）
    },
  },

  // 水魔法：按住畫面時身邊有水球繞圈（沒有敵人時一直繞）；附近有敵人就一顆顆自動追蹤射出
  water: {
    orbs: 3, // 等級 1 最多幾顆
    orbsEveryLevels: 2, // 每幾級多一顆（Lv27 到 16 顆）
    orbsMax: 16,
    orbInterval: 0.4, // 按住時每隔幾秒補一顆
    fireInterval: 0.18, // 連續射出的間隔
    seekRange: 14, // 這個距離內有敵人就射出（公尺）
    damage: 1.65, // 等級 1，每顆
    damagePerLevel: 1.125,
    orbitRadius: 1.5, // 繞圈半徑（公尺；最多 16 顆，圈大一點才不會擠成一團）
    orbitHeight: 1.1,
    orbitSpeed: 3.2, // 每秒繞幾弧度
    // 射出的水球（PlayerShots 'water'）
    speed: 18,
    homing: 10,
    lifetime: 2.2,
    hitRadius: 0.8,
    size: 0.22,
    color: '#38c8ff',
    glowColor: '#1aa8ff',
    glowSize: 0.45,
    glowDimCount: 5, // 超過這麼多顆時每顆的光暈依 √(glowDimCount ÷ 顆數) 調暗
    // 射出的水球外觀：00GameDevs Flame Magic Bolt（systems/WaterBoltFx.js），顏色依亮度換成 ramp（線性 RGB：深 → 湛藍 → 青 → 白）。
    // 每顆約 11～13 個 draw call：同時最多 poolSize 顆，其他的用上面原本的水球外觀
    bolt: {
      poolSize: 8,
      scale: 0.7,
      castDuration: 0, // 原檔施法蓄力的時間（彈體停在原地、旁邊出現召喚法陣）：水球已經在身邊繞，直接飛出
      hiddenLayers: ['L05_DimensionalRiftRings', 'L17_HyperdimArcaneGlyphs'], // 召喚法陣、浮空符文（跟著水球移動時會留在旁邊）
      impactDuration: 0.9, // 命中後水花與水霧（原本 1.55 秒）
      darkFloor: 0.3, // 一般混色的部分（拖在後面的煙帶、暗色外殼）最低亮度：原本是黑的，換成色階裡的藍色
      turnRate: 14, // 追蹤轉彎時特效轉向的速度（每秒；越大越貼緊水球的方向）
      ramp: [
        [0.10, 0.32, 0.6],
        [0.06, 0.5, 1.0],
        [0.3, 0.88, 1.15],
        [0.95, 1.12, 1.25],
      ],
    },
  },

  // 爆氣：玩家造成的傷害（斬擊、弓箭、魔法）會累積成怒氣，滿了就能按（桌機 R 鍵）
  // 周圍（火魔法射程內）的敵人受到傷害，與距離成反比：傷害 = power × refDistance ÷ max(距離, minDistance)
  rage: {
    key: 'KeyR',
    required: 30, // 等級 1 時需要累積的傷害
    requiredPerLevel: 6, // 每升一級需要多累積（斬擊傷害也會變大）
    // 範圍＝火魔法的射程（斬擊範圍 × fire.rangeFactor），範圍外的敵人與建築不受影響
    power: 15, // 等級 1、距離 refDistance 時的傷害（範圍縮小後提高威力）
    powerPerLevel: 6,
    refDistance: 4,
    minDistance: 2, // 再近也只算這個距離（避免無限大）
    hitStop: 0.18,
    trauma: 0.9,
    ringColor: '#ffb04a',
    ringSpeed: 30, // 衝擊波擴散速度（公尺／秒）；擴散到爆氣範圍為止
    // 震倒建築：範圍內每個目標受到的「震力」也是 power × refDistance ÷ 距離，超過門檻就倒（照樣收修繕費、之後自動修復）
    topple: {
      fence: 3, // 圍欄一段
      building: 6, // 房屋（等級要能切建築的物理載入完成才會倒）
      stone: 8, // 城牆一段
      maxSegments: 30, // 一次最多震倒幾段牆（離得近的優先）
      maxBuildings: 6,
      height: 0.3, // 斷在多高（佔高度的比例）
      tilt: 0.35, // 切面往遠離玩家的方向傾斜（上半部往外倒）
    },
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
    // 方塊版（村莊模型載入失敗時）照 VILLAGES 的配置蓋房子：模型的建築種類 → game/buildingTemplates.js 的方塊樣板
    blockTypes: { cottage: 'cottage', townhouse: 'cottage', brickHouse: 'cottage', smallCottage: 'shed', longhouse: 'longhouse', guild: 'longhouse', shed: 'shed', tower: 'tower' },
    blockDefault: 'cottage',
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

  // KayKit Adventurers（CC0）：主角、同伴、商人與公主的動畫模型（載入失敗時改用方塊人）
  characterModels: {
    enabled: true,
    path: 'assets/characters/',
    // 角色 → 模型檔、身高（公尺）、色調（乘在貼圖上）、攻擊動作、顯示的裝備節點（equip）
    player: {
      file: 'Knight',
      height: 1.85,
      attack: '1H_Melee_Attack_Slice_Diagonal',
      equip: ['1H_Sword', 'Badge_Shield', 'Knight_Helmet', 'Knight_Cape'],
    },
    companions: {
      warrior: {
        file: 'Barbarian',
        height: 2.0,
        attack: '2H_Melee_Attack_Chop',
        equip: ['2H_Axe', 'Barbarian_Hat', 'Barbarian_Cape'],
        weapon: '2H_Axe',
        weaponScale: 1.2,
      },
      rogue: {
        file: 'Rogue_Hooded',
        height: 1.75,
        attack: 'Dualwield_Melee_Attack_Slice',
        equip: ['Knife', 'Knife_Offhand'],
      },
      wizard: {
        file: 'Mage',
        height: 1.9,
        attack: 'Spellcast_Shoot',
        equip: ['2H_Staff', 'Spellbook_open', 'Mage_Hat', 'Mage_Cape'],
      },
      priest: {
        file: 'Mage',
        height: 1.85,
        tint: '#f6f0dc',
        attack: 'Spellcast_Raise',
        equip: ['1H_Wand', 'Spellbook', 'Mage_Cape'],
      },
      hero: {
        file: 'Knight',
        height: 1.95,
        tint: '#ffe2a0',
        attack: '2H_Melee_Attack_Slice',
        equip: ['2H_Sword', 'Knight_Cape'],
        weapon: '2H_Sword',
        weaponScale: 1.35,
      },
    },
    clips: { idle: 'Idle', walk: 'Walk', run: 'Run', hit: 'Hit', death: 'Death' },
    // Q 版角色（使用者以 Prisma Render 製作；scripts/prepare-chibi-assets.mjs 整理成 public/assets/characters/chibi/）：
    // roles 列出的角色改用它，沒列的（大劍戰士）照用 KayKit；載入失敗也退回 KayKit
    // rig.enabled：用 scripts/bake-chibi-rig.mjs 加了骨架與動作的版本（AnimatedModel 播放）；關掉或載入失敗時用沒有骨架的版本（RigidCharacter，程式算的動作）
    chibi: {
      enabled: true,
      rig: {
        enabled: true,
        path: 'assets/characters/chibi-rigged/',
        chainAt: 0.4, // 這一招剩下的時間低於此比例，才接下一招
        // 每次出手輪流播的攻擊動作（輸出長度＝attackAnimTime × 播放速度 1.4）
        attacks: { knight: ['Attack', 'Attack2', 'Attack3'], hero: ['Attack', 'Attack2', 'Attack3'], thief: ['Attack', 'Attack2', 'Attack3'], mage: ['Attack'], cleric: ['Attack'], greatsword: ['Attack', 'Attack2', 'Attack3'] },
      },
      path: 'assets/characters/chibi/',
      scale: 1.1, // 原檔約 1.5 公尺高
      roles: { player: 'knight', hero: 'hero', rogue: 'thief', wizard: 'mage', priest: 'cleric', warrior: 'greatsword' },
      // 手腳的支點（原檔座標，公尺）：髖部、肩膀（prepare-chibi-assets.mjs 會印出來；五個角色一樣）
      pivots: { legRight: [0.114, 0.306, 0], legLeft: [-0.114, 0.306, 0], armRight: [0.178, 0.586, 0], armLeft: [-0.178, 0.586, 0] },
      anim: {
        walkCycle: 1.6, // 走路每秒幾步（乘上依速度算的播放速度）
        runCycle: 1.4,
        walkSwing: 0.5, // 腿擺動角度（弧度）
        runSwing: 0.8,
        armRatio: 0.7, // 手臂擺幅 ÷ 腿
        walkBob: 0.035, // 身體上下起伏（公尺）
        runBob: 0.07,
        runLean: 0.14, // 跑步前傾（弧度）
        idleCycle: 0.5,
        idleSwing: 0.05,
        idleBob: 0.012,
        attackRaise: 0.4, // 攻擊：前 40% 舉起、之後往前下劈
        attackHigh: 2.6, // 舉到多高（弧度，手往前上方）
        attackLow: 0.5, // 劈到哪裡
        attackOffhand: -0.4, // 另一隻手（盾、書）往前抬
        attackLean: 0.12,
        hitLean: 0.3,
        hitArms: 0.6,
        deathTime: 0.55,
        deathArms: 1.4,
        leanSharpness: 10,
      },
    },
    walkReferenceSpeed: 2.2, // 動作「正常速度」對應的移動速度（公尺／秒），用來調整播放速度
    runReferenceSpeed: 5.5,
    runThreshold: 3.4, // 移動速度超過此值改播跑步
    attackAnimTime: 0.45, // 攻擊動作播放多久
    hitAnimTime: 0.35,
  },

  // Quaternius Ultimate Monsters 動畫怪物（載入失敗時改用 entities/monsterModels.js 的方塊模型）
  monsterModels: {
    enabled: true,
    path: 'assets/monsters/',
    // 敵人種類 → 模型檔與基本身高（公尺，再乘上各種類／精英的體型倍率）
    types: {
      goblin: { file: 'Orc', height: 1.75 },
      runner: { file: 'Ninja', height: 1.55 },
      archer: { file: 'Tribal', height: 1.8 },
      brute: { file: 'Yeti', height: 1.9 },
      boss: { file: 'Demon', height: 2.1 },
      // 區域魔王
      skullWarlord: { file: 'Orc_Skull', height: 2.1 },
      frostDemon: { file: 'BlueDemon', height: 2.1 },
      mushroomKing: { file: 'MushroomKing', height: 2.1 },
      demonKing: { file: 'Demon', height: 2.1 }, // 中央大魔王：惡魔模型（放大、偏紅）
      hordeLeader: { file: 'Orc_Skull', height: 2.1 }, // 任務的大軍統領（偏橘）
    },
    // 動作：clip 名稱與「正常速度」對應的移動速度（公尺／秒），用來調整播放速度讓腳步不打滑
    clips: {
      idle: 'Idle',
      walk: 'Walk',
      run: 'Run',
      attack: 'Punch',
      aim: 'Weapon', // 弓手拉弓、Boss 蓄力
      hit: 'HitReact',
    },
    walkReferenceSpeed: 1.8,
    runReferenceSpeed: 4.2,
    runThreshold: 3.2, // 移動速度超過此值改播跑步
    fadeTime: 0.15, // 動作切換的淡入淡出（秒）
    attackAnimTime: 0.45, // 近戰攻擊動作播放多久
    hitAnimTime: 0.3,
    flashIntensity: 0.9,
    windupIntensity: 0.8,
  },

  // Quaternius Medieval Village MegaKit 模型建築（載入失敗時改用 village 的方塊建築）
  // 飛天船（秘技 crazyboat；entities/Airship.js）：玩家站在船尾樓上飛，地面的怪物打不到，照樣能用魔法與弓箭；
  // 王國之心任務中飛到公主旁邊 boardRange 內，公主就會上船（之後飛到光柱上方就算護送成功）
  airship: {
    name: '飛天船',
    icon: '⛵',
    // 使用者以 Prisma Render 做的中世紀帆船（原始 JSON 在 assets-src/prisma-render/medieval-ship.json；原檔船頭 +z，約 13.5 公尺長、10.4 公尺高）
    model: { parts: [{ file: 'assets/props/medieval-ship.glb', scale: 0.8 }], animation: { enabled: false } },
    fallbackColor: '#7a4a28', // 模型載入失敗時的方塊船
    fallbackSail: '#efe3c2',
    // 原檔座標（公尺，乘 scale 前）
    stand: [-0.45, 3.57, -3.5], // 玩家站的地方：船尾樓頂、後桅後面偏左舷
    princessSeat: [0.5, 3.57, -3.5], // 公主站在玩家右邊（主甲板會被船尾樓擋住）
    // 同伴站在主甲板（依 slot：大劍戰士、盜賊、巫師、神官、勇者），避開主桅（z 0.25）
    companionSeats: [[-0.75, 2.18, -1.1], [0.75, 2.18, -1.1], [-0.8, 2.18, 1.1], [0.8, 2.18, 1.1], [0, 2.18, 2.4]],
    altitude: 9, // 船底離地面至少幾公尺
    clearance: 2.5, // 起飛時依地圖上最高的建築抬高：船底比它高這麼多（不會穿過房子）
    groundSamples: [-4, 0, 4, 9], // 沿船頭方向取這些距離的地面，取最高的（翻山時提早爬升）
    climbSpeed: 8, // 起飛／降落的速度（公尺／秒）
    riseSharpness: 4, // 地面變高時跟上的速度
    sinkSharpness: 1.2, // 地面變低時慢慢下降
    speedFactor: 1.8, // 移動速度倍率
    bob: 0.22, // 上下浮動（公尺）
    bobSpeed: 0.35, // 每秒幾次
    pitch: 0.025, // 前後搖晃（弧度）
    bankPerTurn: 0.12, // 轉彎側傾：每（弧度／秒）的轉速傾斜多少
    maxBank: 0.22,
    bankSharpness: 4,
    cameraZoom: 2.1, // 鏡頭距離倍率
    // 擋在玩家前面的帆與桅杆網點透明（以玩家胸口為中心，在玩家的深度量半徑）
    seeThrough: { height: 1.0, radius: 3.2, inner: 0.55, minAlpha: 0.18, depthMargin: 0.6 },
    // 魔法護盾：包住整艘船的橢球（原檔座標的中心與半徑），擋下敵人的箭；被打中的地方泛起漣漪
    shield: {
      center: [0, 5.2, 0.6],
      radii: [4.4, 6.8, 8.6],
      color: '#7fd8ff',
      rimPower: 2.6, // 邊緣發光的集中程度（越大越只有邊緣亮）
      baseAlpha: 0.05, // 正面幾乎透明（不擋玩家）
      rimAlpha: 0.42,
      pulseSpeed: 0.6, // 整層微微呼吸
      hitLife: 0.6, // 漣漪持續秒數
      hitRadius: 2.6, // 漣漪擴散到多大（公尺）
      hitAlpha: 0.9,
      maxHits: 4, // 同時幾道漣漪（shader uniform 陣列大小）
    },
    boardRange: 7, // 王國之心：飛到公主這麼近就上船
    disembarkOffset: 2.2, // 降落後公主站在玩家旁邊多遠
    landSearch: { step: 1.5, rings: 16 }, // 降落點在河裡或房子上：一圈圈往外找空地
  },

  // 飛行海盜船（秘技 voyage）：其他設定沿用 airship（高度、護盾、浮動…），這裡只蓋掉不同的部分。
  // 在船上不能用原本的攻擊（斬擊、魔法、弓箭、爆氣），改用船舷的艦炮（systems/ShipCannons.js）
  pirateShip: {
    kind: 'pirate',
    name: '飛行海盜船',
    icon: '🏴‍☠️',
    // 使用者以 Prisma Render 做的海盜船（原始 JSON 在 assets-src/prisma-render/pirate-ship.json；船身尺寸和中世紀帆船相同，船尾樓上多一間船長室）
    model: { parts: [{ file: 'assets/props/pirate-ship.glb', scale: 0.8 }], animation: { enabled: false } },
    fallbackColor: '#3a2416',
    fallbackSail: '#1a1a20',
    // 原檔座標（公尺，乘 scale 前）
    stand: [-0.45, 4.53, -4.45], // 船長室屋頂（船尾樓上），偏左舷
    princessSeat: [0.45, 4.53, -4.45],
    // 同伴：船首樓頂兩個、主桅兩側兩個、貨艙蓋上一個（主甲板有大砲、木桶、寶箱）
    companionSeats: [[-0.5, 3.13, 4.2], [0.5, 3.13, 4.2], [-0.62, 2.18, -0.05], [0.62, 2.18, -0.05], [0, 2.36, 1.3]],
  },

  // 海盜船的艦炮：自動（附近有敵人就打最近的）或手動（點地面就往那裡打，按住連發）；兩邊船舷輪流開火
  cannon: {
    interval: 0.18, // 連續發射的間隔（和水魔法的 fireInterval 一樣）
    range: 34, // 射程（水平距離，公尺）；手動點太遠拉回
    autoRange: 30, // 自動模式：這個距離內有敵人才開火
    muzzles: { x: 2.07, y: 2.62, z: [2.25, 0.25, -1.75] }, // 砲口（原檔座標，左右對稱）
    speed: 38, // 砲彈平均水平速度（公尺／秒）→ 決定飛行時間
    minFlight: 0.35,
    maxFlight: 1.1,
    gravity: 22, // 拋物線（往下拉的加速度）
    lead: 1, // 自動瞄準：預判目標移動（乘飛行時間）
    radius: 4.5, // 爆炸範圍（公尺，加上怪物體型）
    bossFraction: 0.5, // Boss、區域魔王、大魔王、大軍統領：每發扣最大血量的一半
    normalFraction: 1.0, // 一般怪物：一發打倒
    ballSize: 0.32,
    ballColor: '#1d1f24',
    maxBalls: 24,
    trauma: 0.18, // 爆炸的畫面震動（離玩家越遠越小）
    traumaRange: 40,
    explosionScale: 2.4, // vfx.explosion 的大小倍率
    autoDefault: true, // 一上船就是自動開火
  },

  // 外部模型載入失敗時重試（手機網路不穩，單一檔案失敗就整批放棄改用方塊版太可惜）
  assets: {
    retries: 3, // 失敗後再試幾次
    retryDelay: 1.5, // 第 n 次重試前等 n × 這麼多秒
  },

  villageModels: {
    enabled: true,
    // 公用建築（公會、商店、教堂正殿）的屋頂：00GameDevs Roof module（game/propAssets.js createRoofModuleGeometry）
    roofModule: {
      colors: { primary: '#b47d70', secondary: '#8f7764', accent: '#c49f83' }, // 瓦片、木架、點綴
      pitch: 1.33, // 屋頂斜率（高 ÷ 水平），對齊 MegaKit 山牆 Roof_Front_Brick 的坡度
      overhang: 0.7, // 屋簷超出側牆（公尺）
      overhangZ: 0.8, // 超出山牆
      lift: 0.1, // 在牆線上高出牆頂（蓋住山牆磚的厚度）
      modelRise: 0.84, // 原模型：半跨 1 時屋脊高 0.84
      modelHalfLength: 0.87, // 原模型 z 方向半長
    },
    path: 'assets/village/',
    pieces: [
      'Wall_Plaster_Straight',
      'Wall_Plaster_Door_Round',
      'Wall_Plaster_Window_Wide_Round',
      'Wall_Plaster_WoodGrid',
      'Wall_UnevenBrick_Straight',
      'Wall_UnevenBrick_Door_Round',
      'Wall_UnevenBrick_Window_Wide_Round',
      'Corner_Exterior_Wood',
      'Floor_WoodDark',
      'Floor_UnevenBrick',
      'Door_1_Round',
      'Window_Wide_Round1',
      'Roof_RoundTiles_4x4',
      'Roof_RoundTiles_4x6',
      'Roof_RoundTiles_6x6',
      'Roof_RoundTiles_6x8',
      'Roof_Front_Brick4',
      'Roof_Front_Brick6',
      'Roof_Tower_RoundTiles',
      'Prop_Chimney',
    ],
    // 材質名稱 → 底色貼圖（public/assets/village/textures/*.jpg）與切口顏色
    materials: {
      MI_WoodTrim: { texture: 'woodtrim', cap: '#6e4a2c' },
      MI_WoodTrim_Wear: { texture: 'woodtrim', cap: '#6e4a2c', castShadow: false }, // 窗框：三角形多、陰影不明顯
      MI_Plaster: { texture: 'plaster', cap: '#d8c9a6' },
      MI_RockTrim: { texture: 'rocktrim', cap: '#8d8780' },
      MI_Brick: { texture: 'brick', cap: '#8d8780' },
      MI_UnevenBrick: { texture: 'unevenbrick', cap: '#8d8780' },
      MI_RedBrick: { color: '#9c5a44', cap: '#8a4a36' },
      MI_RoundTiles: { texture: 'roundtiles', cap: '#7a3524' },
      MI_MetalOrnaments: { texture: 'metal', cap: '#555a60' },
      MI_WindowGlass: { color: '#cfe3f2', opacity: 0.35, cap: '#cfe3f2', castShadow: false },
    },
    defaultCap: '#9c8f7a',
    gridSize: 2, // 牆面模組寬度（公尺）
    storyHeight: 3.12, // 一層樓高（牆面模組高度）
    // 建築擺放：type 對應 game/villageTemplates.js；rot 為 0 或 90（度）
    villages: VILLAGES,
    // 遠景投影（impostor）：離村莊中心超過 fullDetailDistance 就只畫一張預先拍好的投影圖（1 個 draw call）
    lod: {
      fullDetailDistance: 140, // 公尺（從村莊中心算；降級時 render.quality.low）
      hysteresis: 10, // 切換的緩衝，避免在邊界來回切換
      maxDistance: 380, // 超過這個距離連投影圖都不畫（鏡頭的 far 是 400）
      resolution: 1024, // 投影圖寬度（px），高度依村莊比例
      hazeNear: 0.25, // 投影圖混入天空色的比例：fullDetailDistance 時
      hazeFar: 0.8, // maxDistance 時（越遠越淡，像遠山）
      // 旋轉視角後重拍投影圖：鏡頭角度和拍攝時差超過 recaptureAngle 度、而且停止旋轉 recaptureSettle 秒後，
      // 看得到的投影圖每幀重拍一張（走近時看到完整模型的不用拍，切回投影圖時才拍）
      recaptureAngle: 12,
      recaptureSettle: 0.35,
    },
    maxCutsPerBuilding: 3, // 同一棟最多被切幾次（每次切都會多一個 clipping plane）
    minColliderHalf: 0.06, // 很薄的零件（地板）碰撞盒的最小半厚度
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
    repairTime: 180, // 被切過的建築幾秒後由村民修好（每切一次重新計時；0 = 不修，重新載入才恢復）
    repairSoundDistance: 40, // 修好時玩家在這個距離內才播放音效
    hitStop: 0.12,
    trauma: 0.6,
  },

  // 砍樹：松樹與闊葉樹可以一刀兩段（石頭不行）
  trees: {
    cutMinLevel: 1, // 達到此等級才能砍樹
    cutRange: 24, // 只判定玩家周圍這個距離內的樹（公尺）
    maxPerStroke: 3, // 一筆劃最多砍倒幾棵（不佔怪物的連砍數）
    capColor: '#d9b47a', // 切口的木頭顏色
    maxCutOffset: 0.4, // 切割平面離樹幹中心最多多遠（公尺），確保切得到
    splitThreshold: 0.5, // 切面法線的垂直分量小於此值視為「直劈」：整棵縱向剖開往兩側倒
    fallAccel: 6, // 倒下的角加速度（弧度／秒²）
    maxFallAngle: 1.45, // 倒到幾乎平躺（弧度）
    fallBounce: 0.25, // 倒地時的反彈
    lifetime: 4.5, // 倒下的樹（含樹樁）存在多久（秒）
    fadeTime: 0.8,
    chipParticles: 10, // 切口噴出的木屑（煙塵粒子）
    landParticles: 22, // 倒地時揚起的煙塵
    hitStop: 0.04,
    trauma: 0.15,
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
    zoomSharpness: 2.5, // 鏡頭拉遠／拉近（飛天船）的速度
    // 手動旋轉視角：拖曳小地圖（地圖跟著轉，畫面上方＝鏡頭前方）、Q／E 鍵；點小地圖的 N 回到朝北
    rotate: {
      keyLeft: 'KeyQ',
      keyRight: 'KeyE',
      keySpeed: 110, // Q／E 每秒轉幾度
      sharpness: 14, // 鏡頭角度追上目標角度的速度（越大越緊）
    },
  },

  input: {
    // 觸控：搖桿固定在左下角，只有按在搖桿周圍（activationScale × 底座半徑內）才會移動；
    // 其他地方（包括左半螢幕）都是斬擊／輕點的範圍
    joystick: {
      activationScale: 1.7,
      radius: 56, // 底座半徑（CSS px）
      knobRadius: 26,
      deadZone: 0.12, // 0..1
      restMargin: 36, // 靜止時距左下角的距離（CSS px，另外加上瀏海／Home 指示條的安全區）
    },
    // iOS Safari：防止點兩下放大、轉向後重新排版（input/preventZoom.js）
    mobileGuard: {
      doubleTapMs: 350, // 兩次 touchend 間隔小於這個就當成雙擊（擋掉第二下的預設行為）
      zoomTolerance: 1.01, // visualViewport.scale 超過這個就重設成 1 倍
      orientationRefreshMs: [120, 400, 900], // 轉向後在這些時間點補發 resize
    },
  },

  ui: {
    fpsUpdateInterval: 0.5, // 秒
  },
};
