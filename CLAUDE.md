# Diagonal Slash — 專案約定

中世紀風格的網頁 3D 動作遊戲：玩家在地圖上移動，用滑鼠拖曳／手指滑動做出「一刀兩段」的斬擊。
擊殺獲得經驗值，等級越高斬擊越強（更長、更粗、更高傷害），後期可以把建築物切成兩半。
**桌機與手機瀏覽器都要能玩。**

## 技術約定（所有階段都要遵守）

- **Vite + Three.js（npm 安裝）**，純 JavaScript（ES modules）。不用 TypeScript，不用大型遊戲框架。
- **物理**：Rapier（`@dimforge/rapier3d-compat`），**階段 3 之後才引入**。
- **依功能拆檔**，不要寫成單一大檔：
  - `src/main.js`：進入點，只負責啟動
  - `src/config.js`：**所有可調數值**集中在這裡
  - `src/game/`：遊戲主體、迴圈、場景／世界
  - `src/entities/`：玩家、怪物、建築等實體
  - `src/systems/`：鏡頭、戰鬥、成長、特效等系統
  - `src/input/`：鍵盤、搖桿、斬擊輸入
  - `src/ui/`：HUD、FPS、提示、刀光疊層
  - `src/utils/`：與遊戲無關的小工具（螢幕空間幾何、角度插值等）
- **數值集中**：移動速度、斬擊半徑、經驗曲線、怪物血量等一律放在 `src/config.js`，程式碼中不要寫魔術數字。
- **美術**：CC0 低多邊形素材（Quaternius）。建築用 Medieval Village MegaKit、怪物用 Ultimate Monsters、主角與同伴用 RPG Characters。外部模型載入失敗時一律退回內建的基本幾何體版本。
- **手機效能優先**：
  - 限制 draw call（共用材質與幾何體、能合併就合併）
  - 陰影只開在必要處（只有主要角色投影、地面接收），陰影貼圖解析度保守
  - `renderer.setPixelRatio(Math.min(devicePixelRatio, config.render.maxPixelRatio))`，上限 2
- **遊戲迴圈**：固定時間步長（fixed timestep）更新邏輯，渲染時插值；邏輯不要依賴幀率。
- **輸入**：一律使用 Pointer Events，以 `pointerId` 區分多點觸控。
  手機上搖桿固定在左下角，只有按在搖桿周圍（`config.input.joystick.activationScale`）才是移動，其他地方都是斬擊／輕點，兩者不可互相干擾。
- **git**：每完成一個階段就 commit 一次，訊息清楚描述內容。
- **發布**：使用者已授權直接發布，不需開 PR。在開發分支 commit 後，同時推送到開發分支與 `main`（`git push origin HEAD:main`）；推送到 `main` 時，GitHub Actions 會自動 build 並部署到 GitHub Pages：https://khcheng77.github.io/Diagonal-Slash/

## 分階段計畫（一次只做一階段，完成後停下等確認）

1. **基礎**：專案初始化、平地＋光源＋天空、第三人稱方塊人＋鏡頭跟隨、WASD／虛擬搖桿、固定步長迴圈、FPS 顯示
2. **怪物與斬擊**：怪物生成與追擊、碰撞扣血；拖曳／滑動畫出發光刀光（約 0.3 秒淡出）；螢幕空間線段與怪物投影包圍盒相交判定；clipping plane 切成兩半並飛開淡出；hit-stop 與畫面震動；左右半螢幕多點觸控分流
3. **成長系統**：經驗值、等級、血條、經驗條 HUD；等級影響斬擊長度、粗細、傷害、可連砍目標數；升級特效
4. **村莊與建築**：模組化方塊建築；引入 Rapier；高等級斬擊平面把建築方塊分成兩群，上半部滑開倒下＋煙塵粒子
5. **地圖與打磨**（拆成三個子階段）
   - 5a 地圖：大地圖分塊載入、地形起伏、樹木石頭與碰撞
   - 5b 戰鬥內容：合成音效、敵人種類、Boss
   - 5c 存檔與打磨：localStorage 存檔、暫停選單、音量設定

## 每階段完成標準

- `npm run dev` 可直接執行，無 console 錯誤
- 桌機與手機（瀏覽器開發者工具模擬觸控）都能操作
- 簡短說明如何測試該階段，以及做了哪些取捨

## 常用指令

```bash
npm install
npm run dev      # 開發伺服器（--host 已開啟，可用手機連同網段測試）
npm run build    # 產出 dist/
```

開發模式下 console 可用 `__game`（遊戲實例）與 `__config`（即時調整數值，例如 `__config.slash.minSpeed = 200`）。

## 實作備忘

- iOS Safari：不理會 viewport 的 `user-scalable=no`，所以 `input/preventZoom.js`（main.js 啟動時呼叫 `installMobileGuards()`）擋掉捏合手勢（gesture* 事件、`touchmove` 的 `e.scale ≠ 1`）與雙擊放大（快速第二下的 `touchend` preventDefault，若是按鈕就自己補送 click；指標事件不受影響）；萬一被放大（`visualViewport.scale > 1`）就改一下 viewport meta 再改回來讓它縮回 1 倍；轉向後補發幾次 resize（`config.input.mobileGuard`）。
- 版面三種：桌機、直向手機（`max-width: 640px`；矮的直向手機 `max-height: 700px` 再把攻擊按鈕放到右下角、同伴血條移到左邊搖桿上方）、橫向手機（`(orientation: landscape) and (max-height: 500px)`，在 style.css 最後一段覆蓋前兩者：左上任務欄、左邊同伴（兩欄精簡）、左下搖桿、搖桿右邊小地圖、右上指引箭頭、右下攻擊按鈕、HUD 與 Boss 血條置中）。小地圖大小用同一組 media query 判斷；搖桿位置加上安全區（瀏海、Home 指示條）。新增 HUD 元素時三種版面都要檢查（Playwright 的 'iPhone 13 landscape'、'iPhone SE landscape'）。
- 斬擊速度用 pointer 事件自身的 `timeStamp` 計算，不要用處理當下的 `performance.now()`（事件會對齊幀派送，低幀率時速度會被低估）。
- 斬擊判定在 `renderer.render` 之後執行，使用這一幀的矩陣；擊殺產生的切片下一幀才出現。斬擊只打得到玩家周圍 `slashStats().reach` 公尺內的目標（怪物、建築外框、樹、牆段、箭），斬擊中腳下顯示範圍光圈。
- 攻擊方式七選一（`config.weapons`：斬擊／雷電／火／水／光箭／弓箭／自動，一次只用一種；`PlayerAbilities.mode`（'slash'｜'magic'（雷電，沿用舊 id 與 `config.magic`）｜'fire'｜'water'｜'light'｜'bow'｜'auto'），按鈕或 1～7 鍵切換；手機與橫向版面按鈕排成兩排（4＋3），寬度 ≤ 360px 每排三個）。自動（`config.autoFire`）：不看畫面輸入（`handlePointer` 直接返回），`_updateWater` 把自動模式當成一直按住（水球一直繞圈、遇敵追蹤射出）；`_updateAuto()` 在玩家 `engageRange` 內有敵人時，冷卻一好就往面向（前進方向，`player.yaw`）施放：弓箭射前方 `bowAimDistance` 的點、雷電打前方（`coneDeg`）`lightningRange` 內最近的敵人（施放後還原 yaw）、火在前方射程內有敵人才噴、光箭落在前方 `lightDistance`（落點附近有敵人才放）。非斬擊模式時 `SlashInput.slashEnabled = false`：不產生斬擊線段與刀光；魔法／弓箭用 `consumePresses()`（這一幀按下的位置：按下就射）與 `held()`（按住中的位置：冷卻一好就再射＝連發），由 `PlayerAbilities.handlePointer()` 處理。冷卻隨等級縮短（`bowStats／magicStats().cooldown` = max(cooldownMin, cooldown − cooldownPerLevel × (等級−1))）。`systems/PlayerAbilities.js`（數值在 `config.bow`／`magic`／`rage`，等級換算在 `Progression.bowStats／magicStats／rageStats`）。雷電：點到怪物（投影框外擴 `tapPadding`，沒點中就選 `tapAssist` px 內最近的）瞬間劈出閃電。火（`config.fire`、`Progression.fireStats()`）：往點的方向（`_groundPoint`）噴火，射程＝斬擊 reach × `rangeFactor`、扇形 `arc` 度，範圍內（沒被牆擋住）的敵人依距離 ÷ `flameSpeed` 排進 `_fireHits` 陸續受傷；特效是 `ShotEffects.fan()`（地上往外擴張的扇形，頂點貼地形，標出範圍）＋火柱 `systems/FlameJetFx.js`（00GameDevs Anime Flame Flow，`src/vendor/animeFlameFlow.js` 原封不動，數值 `config.fire.flow`）：模組的噴嘴與示範圓球位置是寫死的區域座標，所以用整組的位移／旋轉／縮放對齊——打中時把（隱藏的）圓球對到最近的敵人身上（`hitScale` 再放大：圓球不動、噴嘴往後退；`sustain` 要夠長火焰才會整團包住）、沒打中時往旁邊 `missAngle` 度瞄準避開圓球再整組轉回來；噴 `sustain` 秒後 `stop()`；`hiddenLayers` 藏掉示範道具（4）、圓球上的受熱與焦痕（5、14）和冷卻後包在圓球上的濃煙（11，看起來像灰色石頭）；物件池 `poolSize`（觸控 `poolSizeTouch`），`_warmupShaders` 預熱。水（`config.water`、`Progression.waterStats()`）：`handlePointer` 每幀記下有沒有按住（`_waterHeld`；倒下中 Game 會呼叫 `handlePointer([], [])` 放開），按住時每 `orbInterval` 補一顆水球（`orbs`，固定 slot 繞圈，`vfx.trail`（`waterOrbTrail`）＋`glow` 畫，顆數多時依 `glowDimCount` 調暗），`seekRange` 內有敵人就每 `fireInterval` 射出一顆（PlayerShots 'water'，追蹤；命中 `waterHit` 水花）；放開就散掉。按鈕角落的小字：弓箭 ×支數、水與自動 目前／最多水球。光箭（獨立的攻擊方式 'light'；`systems/LightRain.js`，數值 `config.magic.lightRain`，等級換算 `Progression.lightRainStats()`，冷卻 `rainCooldown`）：點在怪物身上就落在牠周圍，否則落在點到的地面，地面落點由 `_groundPoint` 求（先和玩家高度的水平面求交，再用交點的 `heightAt` 重新求交 `groundIterations` 次），太遠拉回 `range`；落點周圍 `radius` 內在 `spreadTime` 內陸續斜斜落下 `arrows` 支，落地時 `impactRadius`（＋怪物體型）內的敵人都受傷（走 `combat.damageMonster`、累積怒氣）；特效全畫在 ShotEffects（`lightArrowTrail`／`lightArrowGlow`／`lightImpact`／`lightMark`），鏡頭低往下看，`height` 太高會在畫面外。閃電（`systems/LightningEffects.js`：中點位移法的鋸齒折線＋分岔＋命中火花，面向鏡頭的帶狀三角形、加法混色、每 `flickerInterval` 秒重新產生形狀閃爍，全部閃電共用一個動態 geometry），等級高了連鎖跳到 `chainRange` 內的敵人（`magicStats().chains`，每跳傷害 × `chainFalloff`）；被牆擋住就施放失敗。弓箭：點一下開始連發 `bowStats().arrows` 支（`_burst`，每 `burstInterval` 秒一支，依序射出），連發結束後才開始冷卻；每支箭射點到的怪物，牠倒了就射點的位置 `targetRadius` 內最近的敵人，都沒有就往點的方向射。箭與魔彈在 `systems/PlayerShots.js`（物件池、追蹤、各一個 InstancedMesh、被牆擋住），命中走 `combat.damageMonster()`。飛行道具特效在 `systems/ShotEffects.js`（`config.vfx`；加法混色、全部共用一個動態 geometry）：`trail(key, pos, style)` 每幀記位置畫成漸細漸暗的帶子、`glow()` 畫這一幀的圓形漸層（三角扇，邊緣黑＝透明）、`burst(kind, pos, scale)` 閃光／衝擊環／放射火花＋火星粒子。箭：金色拖尾、發射閃光、命中火花；同伴巫師的火球：外觀是 00GameDevs 熾焰火球（`systems/FireballFx.js`，`src/vendor/fireball.js` 原封不動；物件池 `config.vfx.wizardFireball.poolSize`，飛行時跟著 `b.pos` 的插值位置、命中 `hit(pos)` 爆開後自己收尾，`_warmupShaders` 呼叫 `prewarm`；原模組的全畫面光暈後處理 `fx.render()` 太重不用）＋ShotEffects 的閃爍光暈（`fireGlow`）、爆炸（閃光＋地上衝擊環＋火星，大小乘爆炸半徑）。神官：大量治療時 `burst('healBeam', 神官, 1, 目標)` 光束＋被治療者腳下的療光法陣（`systems/HealSigilFx.js`：00GameDevs Healing Sigil，`src/vendor/healingField.js` 原封不動，物件池 `config.vfx.healSigil.poolSize`、跟著目標走、`holdTime` 秒後 `stop()` 收尾，每個 3 個 draw call，`_warmupShaders` 預熱），持續回血時 `mote(pos, 'healMote')`。光帶 `strip()` 兩側邊緣漸層成黑（加法混色下＝透明）。新增特效樣式加在 `config.vfx`。爆氣：玩家造成的傷害（`combat.onDamage`、箭與魔彈命中）累積怒氣，滿了按鈕或 R 鍵，畫面上的敵人受到 `power × refDistance ÷ max(距離, minDistance)` 的傷害；圍欄段、城牆段、房屋也受到同樣公式的震力，超過 `config.rage.topple` 的門檻就從下半部斷開、上半部往外倒（`walls.cut`／`buildings.cut`，照樣收修繕費、之後自動修復）。按鈕在 `ui/ActionButtons.js`（攻擊方式選擇按鈕七個＋爆氣；pointerdown 觸發並擋下事件，不會變成斬擊或搖桿；手機放在同伴血條上方）。
- 切片材質共用一個 shader program（`customProgramCacheKey`），並在啟動時 `renderer.compile` 預熱，避免第一次擊殺卡頓。
- 與等級有關的數值（斬擊長度／粗細／傷害／連砍數、怪物數量／生成間隔／血量／精英機率）一律由 `systems/Progression.js` 換算，其他模組不要自己套成長公式。
- 精英怪用同一個幾何體，靠 `mesh.scale` 與材質 `color`（乘在頂點色上）區分；切片會沿用原材質顏色。
- 建築：全村方塊共用一個 InstancedMesh（per-instance color）。Rapier 在 `systems/Physics.js` 動態載入（約 4.3 MB 的獨立 chunk），載入前建築仍會顯示與擋路，只是不能切。
- 建築切下的部分是一個複合剛體；切下後 `slideTime` 內用低摩擦（CombineRule.Min）讓它沿切面滑落。消失用「方塊依序縮小」，不要用下沉（會穿過底下的廢墟）。
- 建築自動修復：被切過的建築 `config.building.repairTime` 秒後修好（每切一次重新計時）。模型版存一份原本的碰撞體（`group.original`，切開時碰撞體物件會被搬到碎塊上），修好時重建碰撞體、清掉切割平面、併回聚落共用 mesh、標記遠景投影重拍；方塊版等切下的碎塊都消失了才把方塊放回原位。修好時呼叫 `onRepair(pos)`（Game 在玩家附近時播放 'repair' 音效；牆段修好也用它）。
- 玩家／怪物與建築的碰撞是簡單的 XZ 矩形推出（`BuildingSystem.resolveCircle`），不經過 Rapier。
- 測試物理或動畫時，可以 `__game.loop.stop()` 後手動呼叫 `__game.update(1/60)`／`__game.render(1, 1/60)` 逐步推進再截圖，避免軟體渲染太慢拍不到。
- 地形高度一律用 `game/terrain.js` 的 `heightAt(x, z)`（純函式、決定性；在橋上回傳橋面高度）；地形網格用 `terrainHeight`／`terrainNormalAt`（地面本身，不含橋）。不要對地形網格做射線檢測。原始丘陵噪聲、山脊與平地區在 `game/baseTerrain.js`。山脊（`config.terrain.ridges`）沿指定道路隆起：稜線高度 `peak·sin(πs)^profilePower`（兩端村莊為 0、中間最高），往兩側 `halfWidth` 以餘弦降為 0，並壓低原本的丘陵起伏讓道路走在稜線上；河流不要穿過山脊。折線工具（Catmull-Rom 取樣、格子索引）在 `utils/polyline.js`。平地區（出生點、村莊）在 `config.terrain.flatZones`，Rapier 地面仍是 y=0 的平面，所以建築只能放在平地區內。
- 河流、道路、橋：`config.waterways`（控制點 → Catmull-Rom）。`game/waterways.js` 是純資料＋查詢：控制點從源頭寫到下游，水位沿河取地形移動平均、往下游只降不升；支流用 `joins` 指向它匯入的河（寫在那條河之後、最後一點落在那條河上；北溪 → 東溪 → 長河），匯流從最上游的支流開始處理：下游在匯流點之後降到不高於支流、支流末段再降到下游水位，支流水面畫到主流岸邊為止；`carvedHeight` 把河道挖進地形（河床＋依高差變寬的河岸斜坡）；道路與河流相交處自動產生橋（橋面依兩端地面，中央不夠高就拱起）。查詢用 32m 格子索引。`systems/WaterwaySystem.js` 畫水面（水紋捲動）、道路（貼地帶狀網格＋polygonOffset，橋上斷開）、橋（方塊合併），全地圖共 3 個 draw call。河水過不去、只能走橋：`resolveWater(pos, prev, r)` 把玩家、怪物、同伴推回岸上，上一步在橋上的話只能沿橋走（不能跨欄杆進水）；生成點不能在河裡也不能與參考點隔著河（`crossesWater`）；同伴被河隔開時傳回玩家身邊，也不會鎖定隔著河的敵人；植被避開河岸、道路與橋。改控制點後用小地圖或俯視圖確認：河流離村莊、商店、巢穴夠遠，道路不穿過房子、離巢穴 aggroRadius 以外。
- 地圖分塊：`systems/ChunkManager.js`。植被（松樹、闊葉樹、石頭）各一個全域 InstancedMesh，區塊變動時重寫連續的實例清單；種子固定，同一位置永遠長出同樣的樹。
- 00GameDevs 程序化模型（MIT，原始碼放在 `src/vendor/`，檔頭授權聲明不可刪；我們只加了 `detail` 選項：< 1 時去掉小細節，改動處有標註）：松樹 `pineTree.js`、木柵欄 `woodenFence.js`、稜角岩 `angularRock.js`。`game/propAssets.js` 轉成遊戲資源：圍欄與石頭把所有零件合併成一個幾何體（材質色烘進頂點色）＋`watercolorLambert()`（原模組的水彩 shader 補丁掛在 Lambert 上）；松樹沿用筆刷幾何體，植被 ShaderMaterial 改成支援 InstancedMesh、霧、鏡頭網點淡出（`vFadeDist`），切片版（`VEG_SLICE`）另外支援 clipping plane、樹皮切口色、`opacity`（轉給 uniform）。松樹分兩級：玩家 `props.pine.nearRadius` 內最近的 `maxNear`（觸控裝置 `maxNearTouch`）棵用精細模型（`chunks.pinesNear`），其他用低模；走 `lodStep` 公尺重新分配。砍松樹的切片用 `chunks.treeSliceMaterials('pines')`（物件池，`material.userData.release` 歸還），啟動時 `chunks.createWarmupObjects()` 預熱。圍欄的長高自動貼合 `walls.fence.segmentLength／height`。數值在 `config.props`。換其他 00GameDevs 模型時先量三角形數（`asset.stats.triangles`）與 draw call：水彩樹（watercolor-tree）一棵 15 個 draw call、多層透明，不適合大量種在森林裡。
- 00GameDevs VFX（MIT，同樣放 `src/vendor/`）：`healingField.js`（療光法陣，神官大量治療）、`fireball.js`（熾焰火球，同伴巫師）、`animeFlameFlow.js`（烈焰繞流，玩家火魔法）、`verdantRestoration.js`（森光治癒，教堂回血；這款是另一套 support VFX runtime：`prepareRender(camera)`＋`update(dt)`，`fx.render()` 是全畫面光暈，不用）。VFX 模組的介面：`createVFX(options)` 回傳 `{group, update(dt), stop(), reset(), finished, dispose()}`；非 burst 的效果要自己 `stop()`。整合前先量 draw call（斬擊特效換成 energy-blade／azure-sweep 都被使用者退回，刀光維持原本的 `ui/SlashTrail.js`）。
- 樹木、石頭、建築的材質掛了 `utils/cameraFade.js`：離鏡頭太近時網點淡出，避免擋住玩家。新增會擋視線的材質時也要掛上。
- 敵人：種類定義在 `config.enemies`（行為 chase／zigzag／ranged／windup），模型在 `entities/monsterModels.js`。`Monster.fixedUpdate` 只回傳「事件」，由 `game/EncounterDirector.js` 處理傷害、射箭、Boss 重踏與召喚、音效；新增攻擊方式時沿用這個模式。
- 弓箭手部隊：`game/ArcherSquads.js`，數值在 `config.archerSquad`。玩家站在山脊上（`ridgeAt().p ≥ triggerRidge`）、冷卻結束時，沿山脊道路（`ridges[0].pts`）往前或往後 `spawnAhead` 公尺排兩排出現 `size` 名一般弓手（`monster.squad` 指向這一隊；被擋住的位置往路中央／往後挪）；一次只有一隊，不佔一般怪物名額、回收距離用 `despawnDistance`。整隊打倒（`Game.onKill` → `squads.onKill`）給金幣與經驗；被甩開（成員都被回收）沒有獎勵；冷卻只在玩家在山上時倒數；倒下醒來時 `reset()`。
- Boss 也是 `Monster`（type 'boss'），每 `config.boss.everyLevels` 級由 EncounterDirector 排程出現。
- 區域魔王：每個村莊在 `VILLAGES[].areaBoss` 有一個巢穴（村外，地形自動整平），數值在 `config.areaBoss`（以 `config.boss` 為基準：血量、重踏傷害、經驗、金幣各 ×2）。也是 `Monster`（`isBoss` 為真、`lair` 指向巢穴，`spawner.boss` 只指排程出現的 Boss）。`MonsterSpawner._updateLairs` 在玩家走近（activateDistance）才生成、沒開戰且走遠就收起來；被擊敗後 `respawnTime` 秒重生（不存檔；三隻同時在倒數中會引出中央大魔王，見下面）。`Monster._lairBehavior`：目標進入 aggroRadius 或被砍到才開戰（`engage` 事件），目標離巢穴超過 leashRadius 就脫戰（`disengage`）回巢回血。模型 Orc_Skull／BlueDemon／MushroomKing（`config.monsterModels.types`）；方塊版沿用 Boss 外型。開戰中的區域魔王會顯示 Boss 血條、切換 Boss 戰音樂。
- 傳送門：`systems/PortalSystem.js`，數值 `config.portal`。區域魔王被擊敗時 `MonsterSpawner.onLairDefeated(lair)`（在大魔王解封判斷之後呼叫）→ Game 排進 `_portalQueue`，下一個邏輯步才 `portals.open(lair)`（讓「擊敗區域魔王」橫幅先播）。門開在巢穴往村莊方向 `offset` 公尺（擋住就換方向），目的地＝還活著、最近的另一個巢穴；其他都倒了且大魔王已解封就去大魔王的戰場。玩家走進 `triggerRadius`（出現 `armTime` 秒後才生效）就傳送：落在目的地的開戰範圍外（aggroRadius＋`arriveMargin`，從傳送門來的那一側）、同伴 `regroup`、區塊強制更新、鏡頭 snap；用過或 `life` 秒後關閉。外觀是面向鏡頭的旋轉光環＋漩渦貼圖光盤＋地上光圈＋目的地招牌（Sprite），特效 `vfx.portalOpen`／`portalMote`，音效 'portal'。
- 王國之心：`config.quests.royal`。擊倒中央大魔王時 `Game.onKill` → `quests.onKingDefeated()`（`kingKills`，存檔選填欄位），到 `unlockKingKills` 解鎖；每間公會都列出（未解鎖時 `locked`，選單按鈕顯示「未解鎖」）。任務 kind 'royal'，`_updateRoyal()`：公主（`entities/Princess.js`，與商隊同介面、`isCaravan` 讓傷害轉給 `hurtCaravan`）從 `start`（中央大魔王的戰場）出發，走到南方邊境的 `goal`（金色光柱 `beacon`，不受霧影響；中途一定要渡長河＝走西橋或東橋）。路線由玩家決定：玩家在 `followRange` 內才跟上（太遠就等，`q.waiting`）；中間沒有河（`crossesWater`）也沒有擋路的牆（`walls.blocks(...,'ally')`）就直接走向玩家（保持 `keepDistance`），否則沿著玩家每 `crumbSpacing` 公尺記下的腳印走（所以會走同一座橋、同一道門）；離終點 `goalAttract` 內自己走進光柱；碰撞用 buildings／chunks 的 resolveCircle、`resolveWater`（只能走橋）、`walls.resolve(...,'ally')`。被包圍不會停。救出後 `_updatePursuers`：區域魔王級的怪物分兩種（`monster.royalRole`）——追兵 'chase'（`pursuers.total`，約 1/3）每 `interval` 秒在公主身後（從終點看過去的那一側）`behind` 公尺補一隻，場上最多 `maxActive`；埋伏 'ambush'（`pursuers.ambush.total`，約 2/3）在公主一過河（`crossesWater(公主, start)` 變成 true，也就是走上橋過了河中線）時觸發，在她前方（往終點方向）`ahead` 公尺冒出來，每步最多 `spawnPerStep` 隻、場上最多 `ambush.maxActive`，陸續補到總數。兩種都由 `_spawnRoyal()` 生成（`MonsterSpawner.spawnPursuer`：區域魔王級血量與重踏、重踏冷卻／蓄力較短、範圍較大，區域魔王模型、`speed` 比公主快、不召喚，`monster.goldFactor`／xp 乘 `rewardFactor`；生成點不能隔著河），一律先打公主；被河或牆甩在 `recycleDistance` 外的收回（對應的生成數減一）之後重來。公主進入 `goalRadius` → `_royalVictory()`：追兵全部消失（紫色閃光）、`Fireworks.start()`（`systems/Fireworks.js`：玩家前方天空每秒 `perSecond` 發七彩煙火，`ShotEffects.firework()`；火星上限 `vfx.maxEmbers`、ShotEffects 的 MAX_VERTS 32768）、報酬＋`rewardXp`。`MonsterSpawner.remove()` 對已經不在清單裡的怪物直接返回（重複移除會把同一隻放回物件池兩次）。
- 中央大魔王：`config.demonKing`（戰場位置 `KING_SITE` 寫在 config.js 開頭，三個村莊之間、避開河道路橋山脊，地形自動整平）。`MonsterSpawner.king` 是一個特別的巢穴（`isKing`，自己的 aggro／leash／regen 範圍，`Monster._lairBehavior` 會讀巢穴上的值）：區域魔王被擊敗時（`remove` 且 hp ≤ 0）若三個巢穴都在重生倒數中，就 `king.unlocked = true` 並呼叫 `onKingUnlocked`（Game 下一步才播橫幅，讓「擊敗區域魔王」先播）。解封後玩家進入 `activateDistance` 才 `_spawnKing()`（數值＝區域魔王 × hpFactor／damageFactor／xpFactor，金幣在 `Economy.goldFor` 再乘 goldFactor；模型 `monsterModels.types.demonKing`，`def.tint` 偏紅）；沒開戰走遠就收起來（護衛一起收），下次走近滿血重來。護衛大軍 `horde`：總數 `total`、場上最多 `maxActive`（手機效能），每步補 `spawnPerStep` 隻到 `ringMin`～`ringMax` 的圓環（`monster.horde` 指向戰場、`guardSpot` 崗位）；大魔王沒開戰時護衛的 waypoint 固定在崗位（只站崗不攻擊），打到任一護衛就讓大魔王 `provoked` → 全軍開戰。護衛不佔一般名額、不被距離回收。大魔王被擊敗：`unlocked = false`、護衛清掉標記變一般怪物。Boss 血條與音樂以開戰中的大魔王優先，名稱後面顯示「護衛 N」（`hordeRemaining()`）；小地圖紫色大菱形（`minimap.kingColor`，開戰中閃爍）。圓形陰影 InstancedMesh 的容量有加上 `horde.maxActive`。區域魔王 `respawnTime` 是 300 秒（要在這段時間內打倒三隻）。
- 玩家倒下：`Game.onPlayerDeath` 開始演出（`config.respawn`）並選好離倒下位置最近的村莊（`_nearestRespawn`）：倒地動作＋`ui/ScreenFade` 漸暗 → 全黑時 `_respawnAt` 回滿血、移到那個村莊的醒來地點、清場、同伴 `regroup`、存檔 → 漸亮。醒來地點在啟動時算好（`_findRespawnPoints`）：每個村莊都在自己的冒險者公會門口（`guild.byVillage`）；沒有公會的村莊才從村中心一圈圈往外找空地（不在房子上、在牆內、離商店門口夠遠）。倒下中不能移動與斬擊（黑幕攔下指標事件）、音樂壓低；倒下中存檔會存醒來地點的位置。
- 村莊的牆：`systems/WallSystem.js`，`VILLAGES[].walls`（'stone' 城牆＝晨風村、'fence' 木圍欄）、數值在 `config.walls`。一圈是半徑 `村莊半徑 + offset` 的圓，切成牆段＋東南西北四道門。規則（who）：'ally'（玩家、同伴）可以過門、'monster' 只能從缺口（被砍斷的牆段）進出、'attack'（箭、重踏、近戰、同伴的攻擊）門與完好牆段都擋。`resolve(pos, prev, r, who)` 推出牆；`blocks(a, b, who)` 線段與圓求交後查那一段；`EncounterDirector.hurt` 與 `Projectiles.blocked` 用它讓牆內安全；生成點不能在牆內或隔著牆（找不到就不生成，Boss 延後 `boss.retryDelay` 再試）；`MonsterSpawner.route` 每 `waypointInterval` 秒算繞路點（有缺口就先到缺口外再穿過去，沒有就在牆外等），`Monster` 有 waypoint 時往那裡走、不攻擊。牆段用 InstancedMesh（砍斷縮成 0）＋`SliceEffects.sliceTree`（切口色參數）倒下，`repairTime` 秒後修好；城牆要 `stone.cutMinLevel` 才砍得斷（不夠時提示砍不動）。門框／塔樓合併一個 mesh、門板一個 InstancedMesh，玩家或同伴靠近就開。道路要接到門口；房子不要擋住門往村中心的通道、巢穴離門與道路遠一點。
- 教堂：位置在 `config.js` 開頭的 `CHAPEL_LOCATIONS`（每個村莊一間＋野外四間；野外的位置是用固定種子隨機挑、檢查過限制後寫死的，野外教堂自動加平地區）。建築系統把它們建成不可破壞的 'chapel'（`villageTemplates.chapel`：正殿 4×6＋後方兩層鐘樓，區域座標 z ∈ [-7.2, 3]；方塊版用塔樓代替）。`systems/ChapelSystem.js`：教堂中心 `healRadius` 內玩家與同伴每秒回血（怪物照樣能攻擊），正在回血的人身上掛 00GameDevs 森光治癒（`systems/ChapelHealFx.js`，`src/vendor/verdantRestoration.js` 原封不動；每個約 14 個 draw call，同時最多 `chapel.healFx.maxActive`（觸控 `maxActiveTouch`），玩家優先；每幀 `prepareRender(camera)`；模組播放中會新增粒子 mesh、位置可能是 NaN，所以 traverse 關掉視錐剔除並預設包圍球；滿血或離開範圍 `stop()` 淡出；這套 runtime 不檢查 dt，負數或 NaN 會讓計時卡住，所以只傳有限正數，淡出超過 `fadeTimeout` 秒就強制收起來），地面光圈與屋頂上方十字各一個 InstancedMesh，`nearest()` 給第三行指引箭頭；HUD 回血中血條發綠光；小地圖畫十字（範圍外的貼邊、半透明）。改村莊配置時注意教堂不要擋住門口通道。
- 冒險者公會：每個村莊一間，在 layout 裡用 `guildAt(x, z)` 寫（`type: 'guild'`、`guild: true`、不可破壞；樣板 `villageTemplates.guild`＝全石造兩層 6×8，村裡唯一這個尺寸的兩層建築）。`systems/GuildSystem.js` 算出每間門口的醒來位置（`byVillage`）、屋頂上方旋轉的交叉雙劍（一個 InstancedMesh，`config.guild`）。
- 公會任務：`systems/QuestSystem.js`，數值在 `config.quests`，報酬／商隊血量／伏兵數／大軍倍率由 `Progression.questStats()` 換算。走到公會門口（`GuildSystem.fixedUpdate`，觸發半徑 `quests.triggerRadius`；在門口醒來時 `suppressAt` 先不觸發）打開 `ui/QuestMenu.js`（暫停遊戲；任務＋同伴兩個區塊）；一次只能接一個任務。每個村莊都接「商隊護送」（`quests.escort.list`，到另外兩個村莊；松林村↔河谷村走山脊路、報酬較高）：路線＝起點的門內 `gateInset` → 門 → `waterways.roads` 的取樣點（`reverse: true` 反向走）→ 目的地的門 → 門內（直接用道路取樣點，才會走在橋上）；`entities/Caravan.js` 是馬車（合併成一個頂點色 mesh）＋走在旁邊的商人（RPG Characters 模型）。玩家在 `followRange` 內才前進、怪物貼著馬車（`blockedRange`）時停下；走到 `ambushAt` 的路程比例時路邊出現伏兵（`monster.questTarget = 商隊`，一定先打商隊）。商隊是怪物的目標之一：Game 把 `quests.targets` 加進 spawner 的 allies、箭的目標、重踏的範圍；`EncounterDirector.hurt` 遇到 `target.isCaravan` 轉給 `quests.hurtCaravan`；`Monster` 對有 `bodyRadius` 的目標從外緣算距離。商隊不在怪物清單裡，所以玩家與同伴的任何攻擊都打不到商人與馬車。松林村、河谷村另外接「擊退怪物大軍」（`quests.defense.list`）：從 `from`（山路上）分波出現（`waves`，`eliteBrute` 表示精英食人魔），前一波剩 `nextWaveAlive` 隻以下才叫下一波；全滅＝成功，超過 `timeLimit` 或玩家離村 `leaveDistance` 以上＝失敗。任務怪物 `monster.quest` 指向任務：不佔一般名額、不會被距離回收；結束時清掉標記變回一般怪物。成功 `economy.add(reward)`；失敗（商隊被打倒、玩家倒下、放棄、時間到）`economy.charge(reward × failPenalty)`（不夠就記欠款）。HUD 左上（手機在 HUD 下方左側）是 `ui/QuestTracker.js`（狀態、商隊血條或倒數、指向目標的箭頭）；小地圖畫商隊（金色方塊）、目的地（金色圓圈）、大軍（紅點）。存檔選填欄位 `quest`（進行中任務的賠償額）：重新載入＝任務中斷，`settleInterrupted` 照樣賠償。大軍統領（`config.quests.leader`）：`MonsterSpawner.spawnLeader(x, z)` 生成 Boss 行為的怪物（`Monster.spawn` 的 `boss: true`；type 'hordeLeader'、模型 Orc_Skull 偏橘；數值＝區域魔王 × hpFactor／damageFactor／xpFactor，`monster.isLeader`，`spawn()` 會清掉這個旗標——物件池重用的怪物不能帶著它）。「擊退怪物大軍」最後一波多一隻（算在 total 裡），報復一開始就出現（不算在 240 隻、不佔 60 隻名額；`revenge.leaderKilled` 記錄、存檔，離開後回來沒打倒就重新出現）；兩者都要打倒統領才算完成。離玩家 `barRange` 內時 Boss 血條顯示統領（優先順序：開戰中的大魔王 > 排程 Boss > 統領 > 區域魔王）。怪物大軍的報復（`config.quests.revenge`）：「擊退怪物大軍」成功時 `defenseWins++`，到 `triggerWins` 就減掉並 `startRevenge()`（離玩家最近的村莊）；`warnTime` 秒後開始，玩家在村莊 `activeDistance` 內時每步從牆外圓環（`ringMin`～`ringMax`）補怪到場上 `maxActive` 隻、總數 `total`（`monster.quest` 指向 `revenge`：不佔名額、不被距離回收；擊倒數在 `onKill` 累計，場上數直接數 spawner，所以被清場或玩家離開時收起來的會自動回到後備）；全部打倒得到擊退大軍報酬 × `rewardFactor`。沒接任務時任務欄與小地圖顯示報復的狀態。存檔選填欄位 `defenseWins`、`revenge`（村莊名稱＋已擊倒數，`restore()` 讀回）。
- 地標建築的統一識別（`config.landmarks`）：冒險者公會、商店、教堂在每個村莊都用同一個樣板、門一律朝南（rot 0；鏡頭在南方，門口招牌才不會被建築擋住），門口上方掛同一款招牌（`systems/LandmarkSigns.js` 的 `addLandmarkSign(scene, kind, place)`：每種一張共用貼圖，公會棕底金字 ⚔、商店綠底 ◉、教堂白底藍字 ✚，受霧影響），屋頂上方各有自己的旋轉標記（雙劍／金幣／十字，不受霧影響）。新增地標時位置要讓門前與南方 10m 的視線不被房子擋住、讓出門口通道。
- 音效全部在 `systems/Audio.js` 用 Web Audio 合成；AudioContext 在第一次觸控／按鍵時才建立（避免自動播放警告）。新增音效：在 SOUNDS 加一個配方，呼叫 `game.sfx.play(name)`。
- 背景音樂：`public/assets/music/`（使用者提供，已重新編碼成 128 kbps）：平常 `steel_against_the_sky.mp3`、Boss 戰 `crown_of_broken_blades.mp3`（`config.audio.music.tracks`）。`Game.render` 依 `spawner.boss` 呼叫 `sfx.setMusic('boss'|'main')` 交叉淡入淡出；Boss 曲每次從頭播，主曲從停下處接著播。新增曲目時加進 tracks 再呼叫 `setMusic`。`Sfx` 在解鎖 AudioContext 時為每首曲子建一個 `<audio>`（loop）＋`createMediaElementSource`＋自己的 GainNode（手機 Safari 要在使用者操作中先播過一次才能之後切換，所以解鎖時每首都先播一下再停），音量一律走 GainNode（手機 Safari 不理會 `audio.volume`）；暫停時壓低（`setDucked`），切到背景時停播。數值在 `config.audio.music`，玩家設定多一個 `musicVolume`（選填欄位）。
- 小地圖（`ui/Minimap.js`）：範圍自動涵蓋所有村莊（`config.minimap.margin`），玩家走出範圍時貼邊。鏡頭方位固定（畫面上方 = 世界 -z），地圖不旋轉。河流、道路、村莊畫在離屏 canvas（只在進出村莊時重畫），每 `updateInterval` 秒重畫區域魔王巢穴（紅色菱形；開戰中閃爍、擊敗後灰色打叉，讀 `spawner.lairs`）與玩家箭頭。桌機在左下、手機在右側指引箭頭下方，不攔截觸控。
- 橫幅（`ui/Banner.js`）會排隊，連續觸發時依序播放。
- 存檔：`systems/SaveSystem.js`，進度與設定分兩個 localStorage key（「重新開始」只清進度）。所有讀寫包 try/catch；讀取時驗證欄位，格式或 `config.save.version` 不符就當作沒有存檔。改存檔格式時遞增 version。
- 自動存檔：每 `config.save.autosaveInterval` 秒、升級、擊敗 Boss、暫停、切到背景（visibilitychange）、關閉頁面（pagehide）。地圖與建築狀態不存（重新載入會恢復原狀）。
- 測試存檔時注意：頁面在 reload／pagehide 時會把目前進度寫回去，直接改 localStorage 再 reload 會被蓋掉；要測讀檔邏輯就直接呼叫 `loadProgress()`。
- 暫停（`ui/PauseMenu.js`）：停掉 GameLoop；選單蓋住整個畫面，攔下指標事件，暫停時不會誤觸斬擊。
- 砍樹：CombatSystem 只在有斬擊的幀，取玩家周圍 `config.trees.cutRange` 內的樹做投影判定。被砍的樹由 `ChunkManager.removeTree` 移出實例清單與碰撞，id 記在 `cutTrees`（區塊重新載入不會長回來，但不存檔）。倒下動畫是 `entities/TreePiece.js` 的鉸鏈旋轉，不經過 Rapier。
- 切片材質的切口顏色是各材質自己的 uniform（`userData.capColor`）：怪物是血紅、樹是木頭色。
- 模型建築（Quaternius Medieval Village MegaKit，CC0 免費版）：`scripts/prepare-village-assets.mjs <MegaKit glTF 資料夾>` 挑出用到的零件、移除貼圖參照、底色貼圖縮成 512px JPG，輸出到 `public/assets/village/`（已 commit）。新增零件時改腳本的 PIECES 與 `config.villageModels.pieces` 後重跑。
- 執行時 `game/villageAssets.js` 依材質名稱建立全村共用的 Lambert 材質；`game/villageTemplates.js` 用 2m 格子組出建築（牆外側朝 +z、屋頂 Roof_RoundTiles_AxB 的 A 是 x 跨度）。
- 村莊在 `config.js` 開頭的 `VILLAGES`（三角形配置：晨風村在南、松林村 `PINE` 在東北、河谷村 `VALE` 在西北；晨風村 13 棟、松林村 7 棟、河谷村 6 棟；新村莊用 `around(cx, cz, [...])` 寫相對座標，商店與巢穴也相對村莊中心）。地形會在每個村莊的半徑內自動整平；房子之間至少留 3 公尺巷道、全部要落在半徑內。屋頂可用的尺寸只有 4x4、4x6、6x6、6x8（有對應的 Roof_RoundTiles 零件）。材質可設 `castShadow: false`（窗框、玻璃已關閉，省陰影的三角形）。
- 遠景投影（impostor）：每個村莊（與村外的商店）是一個聚落，啟動時用遊戲鏡頭的固定方向拍一張透明背景的投影圖（`_capture`）。離聚落中心超過 `villageModels.lod.fullDetailDistance` 只畫投影圖（1 個 draw call，依距離混入天空色），走近才換回完整模型；只有完整顯示的聚落在 `standing` 裡（遠方的村莊砍不到）。被切過的聚落在切換成投影圖時重拍。
- `systems/ModelBuildingSystem.js`：完整建築依材質合併成全村共用 mesh；切開時改用 clipping plane（平整切口、背面塗切口色），每零件一個 Rapier 方塊碰撞體，切下的一側依碰撞體中心分群成複合剛體。模型載入失敗時（`main.js`）自動改用方塊版 `BuildingSystem`，兩者介面相同。
- 動畫怪物（Quaternius Ultimate Monsters，CC0）：原始 .gltf 放在 `assets-src/ultimate-monsters/`（不部署）；`node scripts/prepare-monster-assets.mjs` 只轉用到的模型（腳本的 MODELS）與動作成 `.glb` 到 `public/assets/monsters/`。種類↔模型對應與身高在 `config.monsterModels`。
- `game/monsterAssets.js` 載入並換成共用 Lambert（共用 Atlas 貼圖），包圍盒用「待機動作第一格」量（綁定姿勢是 T-pose，太寬）。每隻怪物一個 `entities/AnimatedModel.js`（SkeletonUtils.clone＋自己的材質與 AnimationMixer）；`Monster.animate(dt)` 依狀態選動作。
- 砍死動畫怪物：`SliceEffects.sliceAnimated` 複製目前姿勢（定格，不再播放動作）再用 clipping plane 切成兩半。怪物用 `monster.mesh`（根物件）＋`monster.localBox` 做判定，不要再讀 `mesh.geometry`。
- 金幣：`systems/Economy.js`（殺怪入帳，數值在 `config.economy`）；「+N」浮字 `ui/GoldPopups.js`（負數是紅色的「-N」）。
- 修繕費：砍開房屋（`Game.onBuildingCut(group)`）或砍斷牆段（`onWallCut(seg)`）時 `Game._chargeRepair(kind, pos)` 依 `config.economy.repairCosts` 當場扣金幣；不夠的部分記在 `economy.debt`，之後 `economy.add()` 先還欠款。HUD 顯示「欠 N」；存檔多一個選填欄位 `debt`。商店只能用手上的金幣。
- 食物：`systems/FoodSystem.js`，數值在 `config.food`。糧袋 0..max，每秒消耗 `drainBase + drainPerCompanion × 站著的同伴數`；歸零後玩家與所有站著的同伴每秒扣血（`companions.starve()`，不擊退、扣到 0 會倒下），倒下演出中不消耗。在商店買（`config.food.items`，能量直接加進糧袋、滿了不能買）；倒下醒來時補到 `respawnFood`（避免一醒來就餓死的循環）。`onLow`／`onEmpty` 只在跨過門檻時觸發橫幅。HUD 第三條（橘色）糧食條，快吃完時閃爍、吃完時血條外框發紅；存檔選填欄位 `food`。
- 商店小屋：位置在 `config.js` 開頭的 `SHOP_LOCATIONS`（地形自動在那裡整平）。建築系統把它們建成 `indestructible` 群組：會畫、會擋路，但不在 `standing` 清單裡、`cut()` 也會拒絕。`systems/ShopSystem.js` 管門口觸發（要先走出觸發區才會再開）、屋頂金幣標記（fog: false）。三間商店分別在三個村莊裡。`ui/Compass.js` 是多行指引箭頭：商店（最近的一間）、村莊（最近的、不含目前所在的村莊）、教堂（最近的，在回血範圍內時隱藏）。
- 組隊在冒險者公會：雇用、升級、復活、解散都在公會選單的「同伴」區塊（`ui/PartyRoster.js`，由 `QuestMenu` 使用；Game 的 `buyCompanion`／`releaseCompanion` 之後重畫 `questMenu`）。商店（`ui/ShopMenu.js`）只賣食物。
- 同伴：`systems/CompanionSystem.js`（AI、巫師火球、神官治療、勇者光環），模型 `entities/companionModels.js`（身體＋武器各一個 mesh）。攻擊力 = 玩家斬擊傷害 × damageRatio × 等級加成；擊殺走 `combat.damageMonster()`（一樣切成兩半、經驗金幣歸玩家，但不觸發命中停頓）。勇者光環透過 `combat.damageMultiplier` 注入。
- 同伴血量：`MonsterSpawner._chooseTarget` 讓怪物在同伴明顯比玩家近時改打同伴（`config.monster.targetCompanionFactor`）；事件帶 `target`，由 `EncounterDirector.hurt()` 分派給玩家或 `companions.hurt()`。箭與 Boss 重踏也會打到同伴。血量歸零就倒下（等級保留），只能在冒險者公會付費復活（`config.companions.reviveCostFactor`）。也可以在公會解散（`companions.release(kind)`；「解散」按鈕要在 `releaseConfirmTime` 秒內按兩次，不退費、等級不保留，倒下中的也能解散）；`PartyPanel` 會移除解散的同伴那一列。神官的回血對同伴也有效；玩家升級時同伴回滿血。
- 存檔裡的 `gold`、`debt`（欠下的修繕費）、`food`（糧食）、`companions`、`downed`（倒下中的職業）是選填欄位：舊存檔沒有就用預設值，所以沒有升 `save.version`。
- 主角與同伴模型（Quaternius RPG Characters，CC0，原檔只有 FBX）：`node scripts/prepare-character-assets.mjs <「RPG Characters - Nov 2020」資料夾>` 在無頭 Chromium 裡用 three.js 的 FBXLoader 讀、GLTFExporter 匯出，依材質名稱補上貼圖（縮成 512px JPG 內嵌），只留用到的動作，再用 gltf-transform 精簡（resample／dedup／量化），輸出到 `public/assets/characters/`。需要 Playwright。
- 角色↔模型對應在 `config.characterModels`（主角 Warrior；大劍戰士 Warrior＋鋼灰色調＋劍放大；盜賊 Rogue；巫師 Wizard；神官 Cleric；勇者 Monk＋金色調）。`AnimatedModel` 在 entry 沒有共用材質時保留每個 mesh 自己的材質（各複製一份），可依角色身高縮放、放大指定的武器 mesh。主角與同伴依速度切換待機／走／跑，攻擊、受擊、倒下各有動作；模型載入失敗時退回方塊人。
- headless 軟體渲染（SwiftShader）約 5–15 FPS，合成的滑動事件速度會被幀率限制；自動測試時把 `__config.slash.minSpeed` 調低。
