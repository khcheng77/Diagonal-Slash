import * as THREE from 'three';
import { config } from '../config.js';
import { GameLoop } from './GameLoop.js';
import { World } from './World.js';
import { Player } from '../entities/Player.js';
import { getMonsterGeometry } from '../entities/Monster.js';
import { MONSTER_TYPES } from '../entities/monsterModels.js';
import { AnimatedModel } from '../entities/AnimatedModel.js';
import { EncounterDirector } from './EncounterDirector.js';
import { CameraFollow } from '../systems/CameraFollow.js';
import { MonsterSpawner } from '../systems/MonsterSpawner.js';
import { SliceEffects } from '../systems/SliceEffects.js';
import { CombatSystem } from '../systems/CombatSystem.js';
import { HitStop } from '../systems/HitStop.js';
import { Progression } from '../systems/Progression.js';
import { LevelUpEffect } from '../systems/LevelUpEffect.js';
import { BuildingSystem } from '../systems/BuildingSystem.js';
import { ModelBuildingSystem } from '../systems/ModelBuildingSystem.js';
import { DustParticles } from '../systems/DustParticles.js';
import { createPhysics } from '../systems/Physics.js';
import { ChunkManager } from '../systems/ChunkManager.js';
import { Projectiles } from '../systems/Projectiles.js';
import { Sfx } from '../systems/Audio.js';
import { InputManager } from '../input/InputManager.js';
import { SlashInput } from '../input/SlashInput.js';
import { FpsCounter } from '../ui/FpsCounter.js';
import { QualityManager } from '../systems/QualityManager.js';
import { Airship } from '../entities/Airship.js';
import { ShipCannons } from '../systems/ShipCannons.js';
import { SlashTrail } from '../ui/SlashTrail.js';
import { Hud } from '../ui/Hud.js';
import { Banner } from '../ui/Banner.js';
import { BossBar } from '../ui/BossBar.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { ChapelMenu } from '../ui/ChapelMenu.js';
import { ShopMenu } from '../ui/ShopMenu.js';
import { GoldPopups } from '../ui/GoldPopups.js';
import { Compass } from '../ui/Compass.js';
import { PartyPanel } from '../ui/PartyPanel.js';
import { Economy } from '../systems/Economy.js';
import { ShopSystem } from '../systems/ShopSystem.js';
import { CompanionSystem } from '../systems/CompanionSystem.js';
import { GuildSystem } from '../systems/GuildSystem.js';
import { QuestSystem } from '../systems/QuestSystem.js';
import { PortalSystem } from '../systems/PortalSystem.js';
import { Fireworks } from '../systems/Fireworks.js';
import { QuestMenu } from '../ui/QuestMenu.js';
import { QuestTracker } from '../ui/QuestTracker.js';
import { ChapelSystem } from '../systems/ChapelSystem.js';
import { FoodSystem } from '../systems/FoodSystem.js';
import { PlayerAbilities } from '../systems/PlayerAbilities.js';
import { ActionButtons } from '../ui/ActionButtons.js';
import { ShotEffects } from '../systems/ShotEffects.js';
import { HealSigilFx } from '../systems/HealSigilFx.js';
import { ArcherSquads } from './ArcherSquads.js';
import { ScreenFade } from '../ui/ScreenFade.js';
import { Minimap } from '../ui/Minimap.js';
import { WaterwaySystem } from '../systems/WaterwaySystem.js';
import { resolveWater, inWater, crossesWater } from './waterways.js';
import { heightAt } from './terrain.js';
import { Scenery } from '../systems/Scenery.js';
import { WallSystem } from '../systems/WallSystem.js';
import { StoneFall } from '../systems/StoneFall.js';
import { loadProgress, saveProgress, clearProgress, loadSettings, saveSettings } from '../systems/SaveSystem.js';

const NO_MOVE = { x: 0, z: 0 };

/** 遊戲主體：建立渲染器、場景、實體與系統，並串起遊戲迴圈。 */
export class Game {
  /**
   * @param {HTMLElement} container
   * @param {{village?: object|null, monsters?: Map|null, characters?: Map|null, wagon?: THREE.BufferGeometry|null}} [assets] 預先載入的模型資產；缺少時改用內建方塊模型
   */
  constructor(container, assets = {}) {
    const r = config.render;
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({ antialias: r.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, r.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = { none: THREE.NoToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping }[r.toneMapping.mode];
    this.renderer.toneMappingExposure = r.toneMapping.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.localClippingEnabled = true; // 切成兩半用
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(r.fov, window.innerWidth / window.innerHeight, r.near, r.far);

    this.world = new World(this.scene);
    this.chunks = new ChunkManager(this.scene, assets.set ?? null);
    this.waterways = new WaterwaySystem(this.scene, assets.bridges ?? null); // 河流、道路、橋
    this.player = new Player();
    const chibi = config.characterModels.chibi;
    const playerChibi = assets.chibi?.get(chibi.roles.player);
    const playerModel = assets.characters?.get(config.characterModels.player.file);
    if (playerChibi) this.player.useChibi(playerChibi); // Q 版騎士
    else if (playerModel) this.player.useModel(playerModel);
    this.scene.add(this.player.object);

    this.cameraFollow = new CameraFollow(this.camera);
    this.hitStop = new HitStop();
    this.progression = new Progression();
    this.levelUpFx = new LevelUpEffect(this.scene);
    this.spawner = new MonsterSpawner(this.scene, this.progression, assets.monsters ?? null);
    this.dust = new DustParticles(this.scene);
    this.buildings = assets.village
      ? new ModelBuildingSystem(this.scene, this.dust, assets.village, assets.set ?? null)
      : new BuildingSystem(this.scene, this.dust);
    this.scenery = assets.set ? new Scenery(this.scene, assets.set) : null; // 巢穴、村莊小物、邊境城門
    // 生成點：不在建築、樹、河裡，也不能隔著河（cx, cz 是參考點：玩家或 Boss）
    this.spawner.isBlocked = (x, z, cx, cz) =>
      this.buildings.isBlocked(x, z) ||
      this.chunks.isBlocked(x, z) ||
      this.scenery?.isBlocked(x, z) ||
      inWater(x, z, 1) ||
      this.walls.inside(x, z) !== null || // 不在村莊牆內生成
      (cx !== undefined && (crossesWater(cx, cz, x, z) || this.walls.blocks(cx, cz, x, z, 'monster')));
    this._tooLowTimer = 0;
    this.slices = new SliceEffects(this.scene);
    // 村莊的圍欄／城牆：牆內安全，砍出缺口後怪物才進得來
    this.walls = new WallSystem(this.scene, { slices: this.slices, dust: this.dust, models: assets.set ?? null });
    this.walls.onRepair = (seg) => this.buildings.onRepair?.(seg);
    this.spawner.route = (monster, target) =>
      this.walls.waypoint(monster.position.x, monster.position.z, target.position.x, target.position.z);
    this.projectiles = new Projectiles(this.scene);
    this.sfx = new Sfx();
    this.director = new EncounterDirector(this);
    this.squads = new ArcherSquads(this); // 北邊山路的弓箭手部隊
    // 三個區域魔王同時被打倒：中央大魔王出現在地圖中央
    // （下一個邏輯步才宣布，讓「擊敗區域魔王」的橫幅先播）
    this.spawner.onKingUnlocked = () => (this._kingAnnounce = true);
    this.buildings.onImpact = () => this.sfx.play('impact');
    // 建築被村民修好：玩家在附近才播放音效
    this.buildings.onRepair = (pos) => {
      if (Math.hypot(pos.x - this.player.position.x, pos.z - this.player.position.z) < config.building.repairSoundDistance) this.sfx.play('repair');
    };

    const surface = this.renderer.domElement;
    this.input = new InputManager(surface);
    this.slashInput = new SlashInput(surface);

    this.combat = new CombatSystem({
      camera: this.camera,
      slashInput: this.slashInput,
      spawner: this.spawner,
      slices: this.slices,
      player: this.player,
      progression: this.progression,
      buildings: this.buildings,
      projectiles: this.projectiles,
      chunks: this.chunks,
      walls: this.walls,
      onWallCut: (seg) => this.onWallCut(seg),
      onTreeCut: (entry, plane, matrix) => this.onTreeCut(entry, plane, matrix),
      onSwing: () => {
        this.sfx.play('swing');
        this.player.playAttack();
      },
      onHit: (killed, monster) => this.onSlashHit(killed, monster),
      onKill: (monster) => this.onKill(monster),
      onDeflect: (pos) => this.onDeflect(pos),
      onBuildingCut: (group) => this.onBuildingCut(group),
      onBuildingTooLow: () => this.onBuildingTooLow(),
    });

    this.fps = new FpsCounter();
    this.quality = new QualityManager(this); // 幀率偏低時自動降級畫質
    this.hud = new Hud();
    this.banner = new Banner();
    this.bossBar = new BossBar();

    // 金幣、商店、同伴
    this.economy = new Economy();
    // 食物：人越多吃越快，吃完了所有人扣血
    this.food = new FoodSystem();
    this.food.onLow = () => this.banner.show('糧食快吃完了', ['到商店買食物（人越多吃越快）'], 'red');
    this.food.onEmpty = () => {
      this.banner.show('糧食吃完了！', ['所有人開始餓肚子扣血，快去商店買食物'], 'red');
      this.sfx.play('denied');
    };
    this.goldPopups = new GoldPopups();
    this.compass = new Compass([
      { key: 'shop', color: config.shop.markerColor },
      { key: 'village', color: config.shop.villageCompassColor },
      { key: 'chapel', color: config.chapel.compassColor },
    ], this.cameraFollow);
    this.companions = new CompanionSystem({
      scene: this.scene,
      player: this.player,
      spawner: this.spawner,
      combat: this.combat,
      progression: this.progression,
      dust: this.dust,
      sfx: this.sfx,
      onDowned: (m) => this.banner.show(`${m.def.name} 倒下了！`, ['到教堂可以付費復活'], 'red'),
      models: assets.characters ?? null,
      chibi: assets.chibi ?? null,
    });
    this.companions.wallBlocks = (ax, az, bx, bz, who) => this.walls.blocks(ax, az, bx, bz, who);
    this.projectiles.blocked = (a, b) => this.walls.blocks(a.x, a.z, b.x, b.z, 'attack'); // 箭射不進牆內
    // 弓箭、魔法（輕點怪物）、爆氣
    this.abilities = new PlayerAbilities({
      scene: this.scene,
      camera: this.camera,
      player: this.player,
      spawner: this.spawner,
      combat: this.combat,
      progression: this.progression,
      sfx: this.sfx,
      dust: this.dust,
      cameraFollow: this.cameraFollow,
      hitStop: this.hitStop,
      banner: this.banner,
      slashInput: this.slashInput,
    });
    this.abilities.shots.blocked = (a, b) => this.walls.blocks(a.x, a.z, b.x, b.z, 'attack');
    // 箭與火球的特效（拖尾、光暈、火花、爆炸）
    this.vfx = new ShotEffects(this.scene, this.camera);
    // 區域魔王被擊敗後的傳送門
    this.portals = new PortalSystem(this);
    this._portalQueue = []; // 下一個邏輯步才開（讓「擊敗區域魔王」的橫幅先播）
    this.spawner.onLairDefeated = (lair) => this._portalQueue.push(lair);
    this.abilities.vfx = this.vfx;
    // 爆氣震倒建築：圍欄、城牆、房屋（照樣收修繕費）
    this.abilities.walls = this.walls;
    this.abilities.buildings = this.buildings;
    this.abilities.onWallToppled = (seg) => this.onWallCut(seg);
    this.abilities.onBuildingToppled = (group) => this.onBuildingCut(group);
    this.companions.vfx = this.vfx;
    this.healSigils = new HealSigilFx(this.scene); // 神官大量治療的地面法陣
    this.companions.sigils = this.healSigils;
    this.abilities.attackBlocked = (ax, az, bx, bz) => this.walls.blocks(ax, az, bx, bz, 'attack');
    // 觸控：只有按在搖桿周圍才是移動，其他地方都能斬擊／輕點
    this.slashInput.isReserved = (x, y) => this.input.joystick.inZone(x, y);
    this.slashInput.interceptPress = (x, y) => this._ringTap(x, y); // 蒼石墜落選落點
    this.combat.onDamage = (amount) => this.abilities.addRage(amount);
    this.actionButtons = new ActionButtons({
      onMode: (id) => this.setWeapon(id),
      onRage: () => {
        if (this.paused || this.death) return;
        if (!this.abilities.burst()) this.sfx.play('denied');
      },
      onRing: () => this.useRing(),
      onShip: () => {
        if (!this.paused && !this.death) this.toggleAirship(this.airship.kind);
      },
      onCannonMode: () => {
        if (this.paused || this.death) return;
        const auto = this.cannons.toggleAuto();
        this.sfx.play('buy');
        this.banner.show(auto ? '艦炮：自動開火' : '艦炮：手動（點地面開砲）');
      },
    });
    this.party = new PartyPanel();
    // 小地圖跟著視角轉；拖曳小地圖轉動視角、點 N 回到朝北
    this.minimap = new Minimap(this.cameraFollow, {
      onRotate: (d) => this.cameraFollow.rotateBy(d),
      onReset: () => this.cameraFollow.resetYaw(),
    });
    this.combat.damageMultiplier = () => this.companions.playerDamageMultiplier();
    this.combat.onAllyHit = (killed) => this.sfx.play(killed ? 'slice' : 'hit');
    this.shops = new ShopSystem(this.scene, () => this.openShop());
    this.chapels = new ChapelSystem(this.scene, () => this.openChapel()); // 教堂周邊回血；有同伴倒下時門口打開復活選單
    // 冒險者公會：倒下後在最近村莊的公會門口醒來；走到門口打開任務選單
    this.guild = new GuildSystem(this.scene, (guild) => this.openGuild(guild));
    this.quests = new QuestSystem(this, assets.characters?.get(config.quests.escort.merchant.file) ?? null, assets.characters?.get(config.quests.royal.princess.file) ?? null, assets.wagon ?? null, assets.royalCarriage ?? null, assets.characters?.get(config.quests.royal.carriage.coachman.file) ?? null, assets.princess ?? null);
    this.fireworks = new Fireworks(this); // 王國之心完成時的滿天煙火
    this.stoneFall = new StoneFall(this); // 蒼石墜落（戒指，王國之心的獎勵）
    // 飛天船（秘技 crazyboat）與飛行海盜船（秘技 voyage）；this.airship＝目前（或最後）搭的那一艘
    this.ships = {
      ship: new Airship(this.scene, assets.airship ?? null, config.airship),
      pirate: new Airship(this.scene, assets.pirateShip ?? null, { ...config.airship, ...config.pirateShip }),
    };
    this.airship = this.ships.ship;
    this.companions.ship = this.airship; // 玩家搭船時同伴也上船
    this.cannons = new ShipCannons({
      scene: this.scene,
      spawner: this.spawner,
      combat: this.combat,
      vfx: this.vfx,
      sfx: this.sfx,
      dust: this.dust,
      cameraFollow: this.cameraFollow,
      groundPoint: (x, y) => this.abilities._groundPoint(x, y),
    });
    this.projectiles.shield = (pos) => {
      if (!this.airship.shieldBlocks(pos, this.player)) return false;
      this.vfx.burst('shieldHit', pos);
      this.sfx.play('shield');
      return true;
    };
    this.questMenu = new QuestMenu({
      onAccept: (id) => this.acceptQuest(id),
      onAbandon: () => this.abandonQuest(),
      onClose: () => this.closeGuild(),
      onBuyCompanion: (kind) => this.buyCompanion(kind),
      onRelease: (kind) => this.releaseCompanion(kind),
      describe: (kind, level) => this.describeCompanion(kind, level),
    });
    this.questTracker = new QuestTracker(this.cameraFollow);
    this.respawnPoints = this._findRespawnPoints(); // 每個村莊一個醒來的地方
    this.fade = new ScreenFade();
    /** @type {{phase: 'out'|'hold'|'in', t: number, hadBoss: boolean}|null} 倒下的演出 */
    this.death = null;
    this.shopMenu = new ShopMenu({
      onClose: () => this.closeShop(),
      onBuyFood: (id) => this.buyFood(id),
      onBuyRing: (id) => this.buyRing(id),
      onSellRing: (id) => this.sellRing(id),
    });
    this.chapelMenu = new ChapelMenu({
      onClose: () => this.closeChapel(),
      onRevive: (kind) => this.reviveCompanion(kind),
    });

    // 存檔與暫停
    this.playTime = 0;
    this._autosaveTimer = config.save.autosaveInterval;
    this.paused = false;
    this.settings = loadSettings();
    this.pauseMenu = new PauseMenu({
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onSettingsChange: (settings) => this.applySettings(settings, true),
      onRestart: () => this.restart(),
      onCheat: (code) => this.applyCheat(code),
    });
    this.applySettings(this.settings, false);
    this._bindPauseEvents();
    this.trail = new SlashTrail(this.slashInput, this.progression);

    this._moveWorld = { x: 0, z: 0 };
    this._focus = new THREE.Vector3();

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha, frameDt) => this.render(alpha, frameDt),
    });

    window.addEventListener('resize', () => this.onResize());
  }

  start() {
    const loaded = this._loadProgress();
    this.chunks.update(this.player.position.x, this.player.position.z, true);
    if (loaded) {
      // 讀檔位置可能剛好在樹或建築裡：推出來
      this.chunks.resolveCircle(this.player.position, config.village.collisionRadius);
      this.buildings.resolveCircle(this.player.position, config.village.collisionRadius);
      resolveWater(this.player.position, this.player.position.clone(), config.village.collisionRadius); // 舊存檔可能在河裡
      this.player.prevPosition.copy(this.player.position);
    }
    this.player.render(1);
    this.cameraFollow.snap(this.player.object.position);
    this._warmupShaders();
    // 遠景投影：為每個村莊拍一張投影圖（方塊建築版沒有這個功能）
    this.buildings.createImpostors?.(this.renderer);
    this._village = this.buildings.villageAt?.(this.player.position) ?? null;
    this.dust.resize(this.renderer, this.camera);
    this.spawner.spawnInitial(this.player);
    this.loop.start();

    // 物理引擎非同步載入；載入前建築照常顯示與擋路，只是還不能切
    createPhysics()
      .then((physics) => {
        this.physics = physics;
        this.buildings.attachPhysics(physics);
      })
      .catch((err) => console.error('Rapier 載入失敗：', err));

    if (loaded) this.banner.show('歡迎回來', [`Lv ${this.progression.level} ・ 擊殺 ${this.combat.kills}`]);
  }

  // ---------- 存檔 ----------

  /** 讀取進度並套用；回傳是否有存檔 */
  _loadProgress() {
    const p = loadProgress();
    if (!p) return false;
    const prog = this.progression;
    prog.level = p.level;
    prog.xp = prog.isMaxLevel ? 0 : Math.min(p.xp, prog.xpToNext() - 1);
    prog.totalXp = p.totalXp;
    this.combat.kills = p.kills;
    this.playTime = p.playTime;
    this.player.position.set(p.x, 0, p.z);
    this.player.prevPosition.copy(this.player.position);
    this.economy.gold = p.gold;
    this.economy.debt = p.debt ?? 0;
    this.food.food = p.food ?? config.food.start;
    this.companions.restore(p.companions, p.downed);
    this.quests.settleInterrupted(p.quest); // 上次進行中的任務在重新載入時中斷＝失敗
    this.quests.restore(p.defenseWins, p.revenge); // 擊退大軍的累積次數、進行中的大軍報復
    this.quests.kingKills = p.kingKills ?? 0; // 擊倒中央大魔王的次數（王國之心解鎖）
    this.stoneFall.rings = p.rings ?? 0; // 蒼石墜落戒指的持有數
    Object.assign(this.abilities.ringLevels, p.magicRings ?? {}); // 魔戒等級（0 = 還沒買戒指）
    return true;
  }

  saveNow() {
    if (this._skipSaveOnExit) return; // 重新開始時：清除進度後不要再被存回去
    const prog = this.progression;
    // 倒下中（還沒在公會醒來）就存公會門口，重新載入時不會停在戰場上
    const pos = this.player.dead && this.death ? this.death.respawn : this.player.position;
    saveProgress({
      level: prog.level,
      xp: prog.xp,
      totalXp: prog.totalXp,
      kills: this.combat.kills,
      playTime: this.playTime,
      gold: this.economy.gold,
      debt: this.economy.debt,
      food: this.food.food,
      companions: this.companions.levels,
      downed: this.companions.downedKinds,
      quest: this.quests.pendingPenalty,
      defenseWins: this.quests.defenseWins,
      kingKills: this.quests.kingKills,
      rings: this.stoneFall.rings,
      magicRings: { ...this.abilities.ringLevels },
      revenge: this.quests.revengeSave,
      x: pos.x,
      z: pos.z,
    });
    this._autosaveTimer = config.save.autosaveInterval;
  }

  /** 清除進度後重新載入頁面（地圖、建築、怪物全部回到初始狀態） */
  restart() {
    clearProgress();
    this._skipSaveOnExit = true;
    window.location.reload();
  }

  // ---------- 設定與暫停 ----------

  applySettings(settings, persist) {
    this.settings = { ...settings };
    this.sfx.setVolume(settings.volume, settings.muted, settings.musicVolume);
    this.fps.setVisible(settings.showFps);
    this.pauseMenu.setSettings(settings);
    if (persist) saveSettings(this.settings);
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.loop.stop();
    this.saveNow();
    this.sfx.setDucked(true);
    this.pauseMenu.open({ level: this.progression.level, kills: this.combat.kills, playTime: this.playTime });
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.pauseMenu.close();
    this.sfx.setDucked(!!this.death); // 倒下演出中保持壓低
    this.input.keyboard.down.clear(); // 暫停期間放開的按鍵不要卡住
    this.loop.start();
  }

  /** 最近的村莊（不含目前所在的村莊）：給指引箭頭 */
  _nearestVillage() {
    const p = this.player.position;
    let best = null;
    for (const v of config.villageModels.villages) {
      const dx = v.x - p.x;
      const dz = v.z - p.z;
      const distance = Math.hypot(dx, dz);
      if (distance < v.radius) continue; // 已經在這個村莊裡
      if (!best || distance < best.distance) best = { label: v.name, dx, dz, distance };
    }
    return best;
  }

  // ---------- 商店 ----------

  openShop() {
    if (this.paused) return;
    this.paused = true;
    this.loop.stop();
    this.saveNow();
    this.sfx.play('shop');
    this.shopMenu.open(this._shopState());
  }

  /** 走到冒險者公會門口：打開任務選單（遊戲暫停） */
  openGuild(guild) {
    if (this.paused || this.death) return;
    this.paused = true;
    this.loop.stop();
    this.saveNow();
    this.sfx.play('shop');
    this._guildOpen = guild;
    this.questMenu.open(this._questState());
  }

  closeGuild() {
    if (!this.questMenu.isOpen) return;
    this.questMenu.close();
    this._guildOpen = null;
    this.paused = false;
    this.input.keyboard.down.clear();
    this.loop.start();
  }

  _questState() {
    const village = this._guildOpen?.village ?? '';
    const s = this.quests.status();
    return {
      village,
      gold: this.economy.gold,
      active: s ? { title: s.title, line: s.line, penalty: this.quests.active.penalty } : null,
      offers: this.quests.offersAt(village),
      party: this._partyItems(),
    };
  }

  acceptQuest(id) {
    if (!this.quests.accept(id, this._guildOpen?.village)) {
      this.sfx.play('denied');
      return;
    }
    this.closeGuild();
  }

  abandonQuest() {
    this.quests.abandon();
    this.questMenu.render(this._questState());
  }

  closeShop() {
    if (!this.shopMenu.isOpen) return;
    this.shopMenu.close();
    this.paused = false;
    this.input.keyboard.down.clear();
    this.loop.start();
  }

  _shopState() {
    const alive = this.companions.alive.length;
    const prog = this.progression;
    const max = config.magicRings.maxLevel;
    return {
      gold: this.economy.gold,
      food: { food: this.food.food, max: this.food.max, partySize: alive + 1, drain: this.food.drainRate(alive) },
      rings: config.magicRings.list.map((def) => {
        const lv = this.abilities.ringLevels[def.id];
        return {
          def,
          level: lv,
          maxLevel: max,
          price: prog.ringBuyPrice(def.id, lv),
          sell: prog.ringSellPrice(def.id, lv),
          stats: prog.ringStats(def.id, lv),
          next: lv >= 1 && lv < max ? prog.ringStats(def.id, lv + 1) : null,
        };
      }),
    };
  }

  /** 商店（魔戒）：沒有戒指就買戒指（解鎖該魔法 Lv1），有了就買寶石（升一級，價格每級翻倍） */
  buyRing(id) {
    const def = config.magicRings.list.find((d) => d.id === id);
    const lv = this.abilities.ringLevels[id];
    const price = this.progression.ringBuyPrice(id, lv);
    if (!def || price == null || !this.economy.spend(price)) return this.sfx.play('denied');
    this.abilities.ringLevels[id] = lv + 1;
    this.sfx.play('buy');
    this.saveNow();
    this.shopMenu.render(this._shopState());
    if (lv < 1) this.banner.show(`${def.icon} 得到${def.ringName}！`, [`右下角 ${def.icon} 可以使用了`], 'gold');
    else this.banner.show(`${def.icon} ${def.gemName}：升到 Lv ${lv + 1}`, [], 'gold');
  }

  /** 商店（魔戒）：賣回戒指，退還總花費 × sellRatio，等級歸零（正在用的話換回斬擊） */
  sellRing(id) {
    const def = config.magicRings.list.find((d) => d.id === id);
    const lv = this.abilities.ringLevels[id];
    if (!def || lv < 1) return this.sfx.play('denied');
    const refund = this.progression.ringSellPrice(id, lv);
    this.abilities.ringLevels[id] = 0;
    if (this.abilities.mode === id) this.abilities.setMode('slash');
    this.economy.add(refund);
    this.sfx.play('buy');
    this.saveNow();
    this.shopMenu.render(this._shopState());
    this.banner.show(`${def.icon} 賣掉${def.ringName}`, [`拿回 ${refund} 金幣`]);
  }

  // ---------- 教堂（復活同伴） ----------

  /** 走到教堂門口：有同伴倒下才打開復活選單（遊戲暫停） */
  openChapel() {
    if (this.paused || this.death || this.companions.downedKinds.length === 0) return;
    this.paused = true;
    this.loop.stop();
    this.saveNow();
    this.sfx.play('shop');
    this.chapelMenu.open(this._chapelState());
  }

  closeChapel() {
    if (!this.chapelMenu.isOpen) return;
    this.chapelMenu.close();
    this.paused = false;
    this.input.keyboard.down.clear();
    this.loop.start();
  }

  _chapelState() {
    return {
      gold: this.economy.gold,
      items: this.companions.downedKinds.map((kind) => ({ kind, level: this.companions.levelOf(kind), price: this.companions.revivePriceOf(kind) })),
    };
  }

  /** 在教堂付費復活（價格依同伴等級） */
  reviveCompanion(kind) {
    if (!this.companions.isDowned(kind) || !this.economy.spend(this.companions.revivePriceOf(kind))) return this.sfx.play('denied');
    this.companions.revive(kind);
    this.sfx.play('revive');
    this.saveNow();
    this.chapelMenu.render(this._chapelState());
    this.banner.show(`${config.companions.types[kind].name} 復活了！`);
  }

  /** 暫停選單的隱藏輸入框（config.cheats.codes）：成功回傳說明文字 */
  applyCheat(input) {
    const code = String(input ?? '').toLowerCase().replace(/\s+/g, '');
    const c = config.cheats.codes[code];
    if (!c) {
      this.sfx.play('denied');
      return null;
    }
    let text = c.text;
    if (c.warp) {
      const name = this.portals.warpTo(c.warp);
      if (!name) {
        this.sfx.play('denied');
        return null;
      }
      text = `傳送到${name}附近（繼續遊戲後就在那裡）`;
    }
    if (c.airship) {
      text = this.toggleAirship(c.airship);
      if (!text) {
        this.sfx.play('denied');
        return null;
      }
    }
    if (c.gold) this.economy.add(c.gold);
    if (c.rings) this.stoneFall.add(c.rings);
    if (!c.warp) this.sfx.play('buy');
    this.saveNow();
    return text;
  }

  /** 地圖上最高的建築離地多高（飛天船的飛行高度要高過它） */
  _tallestBuilding() {
    let top = config.walls.stone?.towerHeight ?? 0;
    for (const g of this.buildings.groups ?? []) {
      const b = g.bounds;
      if (!b || b.isEmpty()) continue;
      top = Math.max(top, b.max.y - heightAt((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2));
    }
    return top;
  }

  /** 正在海盜船上（原本的攻擊停用，改用艦炮） */
  get onPirateShip() {
    return this.airship.active && this.airship.kind === 'pirate';
  }

  /**
   * 飛天船／飛行海盜船：起飛或降落（秘技 crazyboat／voyage、降落按鈕）；回傳說明文字，不能用時回傳 null。
   * 正在飛的是哪一艘，輸入哪一個秘技都是降落（換船要先降落）。
   * @param {'ship'|'pirate'} kind
   */
  toggleAirship(kind = 'ship') {
    if (this.player.dead || this.death) return null;
    const cur = this.airship;
    if (cur.active && cur.state !== 'landing') {
      cur.land();
      return `${cur.def.name}降落`;
    }
    if (cur.active && cur.kind !== kind) return null; // 另一艘還在降落
    const ship = this.ships[kind] ?? this.ships.ship;
    const a = ship.def;
    this.airship = ship;
    this.companions.ship = ship;
    if (!ship.active) ship.setCeiling(this._tallestBuilding());
    ship.start(this.player);
    this.sfx.play('portal');
    this.vfx.burst('portalOpen', this.player.position, 1.4);
    const lines =
      kind === 'pirate'
        ? ['船上改用艦炮：自動開火，或點地面開砲（按住連發）', '同伴一起上船，魔法護盾擋下弓箭', '按「降落」或再輸入一次秘技回到地面']
        : ['照樣可以用魔法與弓箭', '同伴一起上船，魔法護盾擋下弓箭', '按「降落」或再輸入一次秘技回到地面'];
    this.banner.show(`${a.icon} ${a.name}起飛！`, lines);
    return `${a.icon} ${a.name}！（繼續遊戲後起飛）`;
  }

  /** 飛天船降落：在河裡就一圈圈往外找岸上，公主一起下船 */
  _landFromAirship() {
    const p = this.player.position;
    const r = config.village.collisionRadius;
    const { step, rings } = this.airship.def.landSearch;
    const ok = (x, z) => !inWater(x, z, r); // 房子與樹石之後用 resolveCircle 推出去
    if (!ok(p.x, p.z)) {
      search: for (let k = 1; k <= rings; k++) {
        const n = 6 * k;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2;
          const x = p.x + Math.sin(ang) * k * step;
          const z = p.z + Math.cos(ang) * k * step;
          if (ok(x, z)) {
            p.x = x;
            p.z = z;
            break search;
          }
        }
      }
    }
    this.buildings.resolveCircle(p, r);
    this.chunks.resolveCircle(p, r);
    this.scenery?.resolveCircle(p, r);
    p.y = heightAt(p.x, p.z);
    this.player.prevPosition.copy(p);
    this.player.velocity.set(0, 0, 0);
    this.dust.burst(p.x, p.y + 0.2, p.z, 1.2, 24, 0.8);
    this.quests.onAirshipLanded();
  }

  /** 公會選單的同伴清單 */
  _partyItems() {
    return Object.keys(config.companions.types).map((kind) => ({
      kind,
      level: this.companions.levelOf(kind),
      price: this.companions.priceOf(kind),
      downed: this.companions.isDowned(kind),
      revivePrice: this.companions.revivePriceOf(kind),
    }));
  }

  buyCompanion(kind) {
    const name = config.companions.types[kind].name;
    if (this.companions.isDowned(kind)) return this.sfx.play('denied'); // 倒下的同伴要到教堂復活
    const price = this.companions.priceOf(kind);
    if (price == null || !this.economy.spend(price)) {
      this.sfx.play('denied');
      return;
    }
    const level = this.companions.hireOrUpgrade(kind);
    this.sfx.play('buy');
    this.saveNow();
    this.questMenu.render(this._questState());
    this.banner.show(level === 1 ? `${name} 加入隊伍！` : `${name} 升到 Lv ${level}`);
  }

  /** 在冒險者公會解散同伴：離開隊伍（不退費），存檔 */
  releaseCompanion(kind) {
    if (!this.companions.release(kind)) return;
    this.sfx.play('down');
    this.saveNow();
    this.questMenu.render(this._questState());
    this.banner.show(`${config.companions.types[kind].name} 離開了隊伍`, ['再雇用要從 Lv1 開始']);
  }

  /** 買食物：能量直接加進糧袋 */
  buyFood(id) {
    const item = config.food.items.find((i) => i.id === id);
    if (!item || this.food.food >= this.food.max - 0.5 || !this.economy.spend(item.price)) {
      this.sfx.play('denied');
      return;
    }
    this.food.add(item.energy);
    this.sfx.play('buy');
    this.saveNow();
    this.shopMenu.render(this._shopState());
  }

  /** 公會選單裡顯示的同伴能力說明（某職業在某等級） */
  describeCompanion(kind, level) {
    const c = config.companions;
    const def = c.types[kind];
    const mult = 1 + c.levelBonus * (level - 1);
    const dmg = (this.progression.slashStats().damage * (def.damageRatio ?? 0) * mult).toFixed(1);
    switch (kind) {
      case 'wizard':
        return `生命 ${Math.round(def.maxHp * mult)}，火球傷害 ${dmg}（爆炸範圍 ${def.blastRadius}m）`;
      case 'priest':
        return `生命 ${Math.round(def.maxHp * mult)}，你與同伴每秒回血 ${(def.regenPerSecond * mult).toFixed(1)}，每 ${def.healInterval} 秒治療 ${Math.round(def.healFraction * mult * 100)}%`;
      case 'hero':
        return `生命 ${Math.round(def.maxHp * mult)}，攻擊力 ${dmg}，你的斬擊傷害 +${Math.round(def.auraDamage * mult * 100)}%`;
      default:
        return `生命 ${Math.round(def.maxHp * mult)}，攻擊力 ${dmg}`;
    }
  }

  /** 蒼石墜落戒指：進入選落點狀態（再按一次取消）；接著點畫面決定落點（slashInput.interceptPress） */
  useRing() {
    if (this.paused || this.death) return;
    if (this.stoneFall.aiming) this.stoneFall.cancelAim();
    else if (!this.stoneFall.beginAim()) this.sfx.play('denied');
  }

  /** 選落點中點了畫面：點到地面就落在那裡（點到天空不算，繼續選） */
  _ringTap(x, y) {
    if (!this.stoneFall.aiming) return false;
    if (this.paused || this.death) {
      this.stoneFall.cancelAim();
      return false;
    }
    const point = this.abilities._groundPoint(x, y);
    if (!point || !this.stoneFall.useAt(point)) this.sfx.play('denied');
    return true;
  }

  /** Q／E 鍵轉動視角（拖曳小地圖由 Minimap 直接呼叫 cameraFollow.rotateBy） */
  _rotateView(frameDt) {
    const r = config.camera.rotate;
    const down = this.input.keyboard.down;
    const dir = (down.has(r.keyRight) ? 1 : 0) - (down.has(r.keyLeft) ? 1 : 0);
    if (dir) this.cameraFollow.rotateBy(dir * THREE.MathUtils.degToRad(r.keySpeed) * frameDt);
  }

  _bindPauseEvents() {
    window.addEventListener('keydown', (e) => {
      // 攻擊方式（1～7）與爆氣快捷鍵
      if (!e.repeat && !this.paused && !this.death) {
        const weapon = config.weapons.list.find((w) => w.key === e.code);
        if (weapon) this.setWeapon(weapon.id);
        else if (e.code === config.rage.key && !this.abilities.burst()) this.sfx.play('denied');
        else if (e.code === config.stoneFall.key && this.stoneFall.rings > 0) this.useRing();
      }
      if (e.code !== 'Escape' && e.code !== 'KeyP') return;
      if (e.code === 'Escape' && this.stoneFall.aiming) {
        this.stoneFall.cancelAim(); // Esc 先取消選落點
        return;
      }
      if (this.shopMenu?.isOpen) this.closeShop();
      else if (this.chapelMenu?.isOpen) this.closeChapel();
      else if (this.questMenu?.isOpen) this.closeGuild();
      else if (this.paused) this.resume();
      else this.pause();
    });
    // 切到別的分頁或 App：自動暫停並存檔
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    window.addEventListener('pagehide', () => this.saveNow());
  }

  /** 先編譯之後才會用到的 shader（切片、受擊閃白、蓄力、警示圈），避免第一次出現時卡頓。 */
  _warmupShaders() {
    MONSTER_TYPES.forEach((t) => getMonsterGeometry(t)); // 先建好各種類的幾何體
    const geo = getMonsterGeometry('goblin');
    const slice = this.slices.createWarmupMesh(geo);
    const warm = [slice, ...this.spawner.allMaterials.map((m) => new THREE.Mesh(geo, m))];
    warm.forEach((m) => this.scene.add(m));
    warm.forEach((m) => m.traverse?.((o) => (o.frustumCulled = false)));
    // 動畫怪物：一般材質與切片材質（都帶骨架）
    const models = this.spawner.models;
    if (models) {
      const anim = new AnimatedModel(models.values().next().value);
      anim.root.position.set(0, -50, 0);
      warm.push(anim.root, this.slices.createAnimatedWarmup(anim));
    }
    const buildingWarm = [...(this.buildings.createWarmupObjects?.() ?? []), ...this.chunks.createWarmupObjects()];
    buildingWarm.forEach((o) => this.scene.add(o));
    const telegraph = this.spawner.telegraph;
    telegraph.visible = true;
    this.healSigils.beginWarmup(this.player.position);
    this.chapels.healFx.beginWarmup(this.player.position, this.camera);
    this.abilities.flames.beginWarmup(this.player.position);
    this.portals.gates.beginWarmup(this.player.position);
    this.renderer.compile(this.scene, this.camera);
    telegraph.visible = false;
    this.healSigils.endWarmup();
    this.chapels.healFx.endWarmup();
    this.abilities.flames.endWarmup();
    this.portals.gates.endWarmup();
    this.abilities.waterBolts.prewarm(this.renderer, this.camera, this.player.position); // 水魔法的水彈（各階段）
    this.abilities.rain.bolts.prewarm(this.renderer, this.camera, this.scene, this.player.position); // 光箭（飛行與爆開）
    this.companions.fireFx.prewarm(this.renderer, this.camera); // 巫師火球（飛行＋爆炸）
    this.stoneFall.fx.prewarm(this.renderer, this.scene, this.camera, this.player.position); // 蒼石墜落的巨劍（各階段）
    warm.forEach((m) => this.scene.remove(m));
    buildingWarm.forEach((o) => {
      this.scene.remove(o);
      o.userData.materials.forEach((m) => m.dispose());
    });
    slice.material.dispose();
  }

  /** 固定步長邏輯更新。 */
  update(dt) {
    this.playTime += dt;
    this._autosaveTimer -= dt;
    if (this._autosaveTimer <= 0) this.saveNow();
    if (this.hitStop.consume(dt)) return;

    this._tooLowTimer = Math.max(0, this._tooLowTimer - dt);
    const dying = this._updateDeath(dt);
    const move = dying ? NO_MOVE : this.cameraFollow.screenToWorldDir(this.input.getMove(), this._moveWorld);
    if (this.airship.fixedUpdate(dt, this.player)) this._landFromAirship();
    this.player.fixedUpdate(dt, move);
    if (!this.player.riding) {
      // 在飛天船上不受碰撞
      this.buildings.resolveCircle(this.player.position, config.village.collisionRadius);
      this.chunks.resolveCircle(this.player.position, config.village.collisionRadius);
      this.scenery?.resolveCircle(this.player.position, config.village.collisionRadius);
      resolveWater(this.player.position, this.player.prevPosition, config.village.collisionRadius); // 河水過不去，只能走橋
      this.walls.resolve(this.player.position, this.player.prevPosition, config.village.collisionRadius, 'ally'); // 城門可以通過
    }
    this.cameraFollow.zoom = this.player.riding ? this.airship.def.cameraZoom : 1;

    const events = this.spawner.fixedUpdate(dt, this.player, [...this.companions.grounded, ...this.quests.targets]);
    for (const m of this.spawner.monsters) {
      this.buildings.resolveCircle(m.position, config.monster.radius * m.size);
      this.chunks.resolveCircle(m.position, config.monster.radius * m.size);
      resolveWater(m.position, m.prevPosition, config.monster.radius * m.size);
      this.walls.resolve(m.position, m.prevPosition, config.monster.radius * m.size, 'monster'); // 怪物只能從缺口進出
    }
    this.director.handleEvents(events);
    this.projectiles.fixedUpdate(dt, [this.player, ...this.companions.grounded, ...this.quests.targets], (target, damage, from) =>
      this.director.hurt(target, damage, from.x, from.z),
    );
    this.director.fixedUpdate(dt);
    this.squads.fixedUpdate(dt);
    if (this._kingAnnounce) {
      this._kingAnnounce = false;
      this.sfx.play('roar');
      this.cameraFollow.addTrauma(0.6);
      this.banner.show(`${config.demonKing.name}降臨！`, ['三個區域魔王都倒下了', '地圖中央出現了大魔王與上百隻怪物（小地圖紫色標記）'], 'red');
    }
    this.quests.fixedUpdate(dt);
    while (this._portalQueue.length) this.portals.open(this._portalQueue.shift());
    this.portals.fixedUpdate(dt, this.player);
    this.stoneFall.fixedUpdate(dt);
    this.abilities.suspended = this.onPirateShip; // 海盜船上：原本的攻擊停用
    this.abilities.fixedUpdate(dt);
    this.cannons.fixedUpdate(dt, this.onPirateShip && this.airship.state === 'flying' && !this.player.dead ? this.airship : null, this.player);
    if (this.player.hp <= 0 && !this.death) this.onPlayerDeath();

    if (!this.player.riding) {
      // 飛過村莊上空不會打開商店／公會
      this.shops.fixedUpdate(dt, this.player);
      this.guild.fixedUpdate(this.player);
    }
    // 走進村莊時顯示村名
    const village = this.buildings.villageAt?.(this.player.position) ?? null;
    if (village !== this._village) {
      if (village) this.banner.show(village);
      this._village = village;
    }
    this.companions.fixedUpdate(dt, (pos, r, prev) => {
      this.buildings.resolveCircle(pos, r);
      this.chunks.resolveCircle(pos, r);
      this.scenery?.resolveCircle(pos, r);
      if (prev) {
        resolveWater(pos, prev, r);
        this.walls.resolve(pos, prev, r, 'ally');
      }
    });
    this.chapels.fixedUpdate(dt, this.player, this.companions.alive);
    this.food.fixedUpdate(dt, this.player, this.companions);
    this.slices.fixedUpdate(dt);
    this.buildings.fixedUpdate(dt);
    this.walls.fixedUpdate(dt);
    this.scenery?.fixedUpdate(dt);
  }

  onSlashHit(killed, monster) {
    this.hitStop.trigger();
    if (killed) this.cameraFollow.addTrauma(config.feedback.killTrauma);
    this.sfx.play(killed ? 'slice' : 'hit');
    if (!killed && monster?.isBoss) this.cameraFollow.addTrauma(0.15);
  }

  onDeflect(pos) {
    this.sfx.play('deflect');
    this.dust.burst(pos.x, pos.y, pos.z, 0.2, 6, 0.4);
  }

  /** 砍倒一棵樹：從地圖移除，換成樹樁＋倒下的半截 */
  onTreeCut(entry, plane, matrix) {
    const t = config.trees;
    if (!this.chunks.removeTree(entry)) return;
    const geometry = this.chunks.treeGeometry(entry.kind, entry.item);
    this.slices.sliceTree(
      geometry,
      matrix,
      plane,
      this.player.position,
      (tip) => {
        this.dust.burst(tip.x, tip.y + 0.2, tip.z, 1.2, t.landParticles, 0.9);
        this.sfx.play('timber');
      },
      undefined,
      this.chunks.treeSliceMaterials(entry.kind),
    );
    const { x, y, z } = entry.item;
    this.dust.burst(x, y + 1, z, 0.4, t.chipParticles, 0.5);
    this.hitStop.trigger(t.hitStop);
    this.cameraFollow.addTrauma(t.trauma);
    this.sfx.play('chop');
  }

  /** 切換攻擊方式（斬擊／魔法／弓箭，一次只用一種） */
  setWeapon(id) {
    if (this.paused || this.death) return;
    if (!this.abilities.owns(id)) {
      // 魔法要先在商店買戒指
      this.sfx.play('denied');
      const def = config.magicRings.list.find((d) => d.id === id);
      this.banner.show(`${def.icon} 還沒有${def.ringName}`, ['到商店的「魔戒」買了才能使用']);
      return;
    }
    if (this.abilities.setMode(id)) this.sfx.play('swing');
  }

  /** 砍斷一段圍欄／城牆：要付修繕費 */
  onWallCut(seg) {
    const t = config.trees;
    this.hitStop.trigger(t.hitStop);
    this.cameraFollow.addTrauma(t.trauma);
    this.sfx.play('chop');
    if (seg) this._chargeRepair(seg.ring.kind, new THREE.Vector3(seg.x, seg.y + seg.ring.cfg.height + 0.5, seg.z));
  }

  /**
   * 修繕費：當場扣金幣（浮出紅色的 -N），不夠就記成欠款。
   * 第一次付、或欠款增加時用橫幅提示（有冷卻，連砍時不會一直跳）
   */
  _chargeRepair(kind, pos) {
    const e = this.economy;
    const cost = e.repairCost(kind, this.progression.level);
    if (cost <= 0) return;
    const { owed } = e.charge(cost);
    this.goldPopups.show(pos, -cost);
    const now = this.playTime;
    const quiet = now - (this._repairNoticeAt ?? -Infinity) < config.economy.repairNoticeCooldown;
    if (owed > 0 && !quiet) {
      this._repairNoticeAt = now;
      this.banner.show(`欠下修繕費 ${e.debt} 金幣`, ['之後賺到的金幣會先拿去還'], 'red');
    } else if (!this._repairNoticed) {
      this._repairNoticeAt = now;
      this.banner.show(`修繕費 -${cost} 金幣`, ['砍壞村莊的房屋、城牆或圍欄要付錢給村民修理']);
    }
    this._repairNoticed = true;
  }

  onBuildingCut(group) {
    if (group) {
      const c = group.bounds.getCenter(new THREE.Vector3());
      c.y = group.bounds.max.y + 0.8;
      this._chargeRepair('building', c);
    }
    const b = config.building;
    this.hitStop.trigger(b.hitStop);
    this.cameraFollow.addTrauma(b.trauma);
    this.sfx.play('crumble');
  }

  onBuildingTooLow() {
    this.sfx.play('dull');
    if (this._tooLowTimer > 0) return;
    this._tooLowTimer = config.building.tooLowCooldown;
    this.banner.show('砍不動！', [`Lv ${config.building.cutMinLevel} 才能斬斷建築`], 'red');
  }

  onKill(monster) {
    if (monster.isBoss) this.director.onBossKilled(monster);
    if (monster.lair?.isKing) this.quests.onKingDefeated(); // 擊倒中央大魔王的次數（王國之心解鎖）
    this.squads.onKill(monster);
    this.quests.onKill(monster);
    const gold = this.economy.goldFor(monster, this.progression.level);
    if (gold > 0) {
      this.economy.add(gold);
      this.goldPopups.show(monster.position.clone().setY(monster.position.y + 1.8 * monster.size), gold);
    }
    const gained = this.progression.addXp(monster.xp);
    if (gained > 0) this.onLevelUp(gained);
    if (gained > 0 || monster.isBoss) this.saveNow();
  }

  onLevelUp(gained) {
    const prog = this.progression;
    const p = config.progression;
    const player = this.player;
    player.hp = Math.min(player.maxHp, player.hp + player.maxHp * p.healOnLevelUp);
    this.spawner.shockwave(player.position.x, player.position.z, p.shockwaveRadius, p.shockwaveSpeed);
    this.levelUpFx.play();
    this.cameraFollow.addTrauma(p.trauma);
    this.hud.pulseLevel();
    this.companions.healAll();
    this.sfx.play('levelup');
    this.director.onLevelUp(prog.level);

    // 列出這次升級帶來的斬擊成長
    const before = prog.slashStats(prog.level - gained);
    const after = prog.slashStats(prog.level);
    const lines = [];
    const lenPct = Math.round((after.maxLength / before.maxLength - 1) * 100);
    if (lenPct > 0) lines.push(`斬擊長度 +${lenPct}%`);
    if (after.padding > before.padding) lines.push(`判定粗細 +${after.padding - before.padding}px`);
    if (after.damage > before.damage) lines.push(`傷害 ${fmt(before.damage)} → ${fmt(after.damage)}`);
    if (after.maxTargets > before.maxTargets) lines.push(`連砍 ${before.maxTargets} → ${after.maxTargets} 隻`);
    const diff = prog.difficulty();
    if (prog.level === config.elite.minLevel) lines.push('⚠ 精英怪開始出現');
    else if (diff.eliteChance > 0) lines.push(`精英怪機率 ${Math.round(diff.eliteChance * 100)}%`);
    this.banner.show(`LEVEL UP!  Lv ${prog.level}`, lines);
  }

  /**
   * 每個村莊的醒來地點：有冒險者公會的村莊（目前全部都有）在公會門口；
   * 其他村莊從村中心往外一圈一圈找空地（不在房子上、在牆內、離商店門口夠遠）
   */
  _findRespawnPoints() {
    const r = config.respawn;
    const doors = this.shops.shops.map((s) => s.door);
    const ok = (x, z, maxR, v) =>
      !this.buildings.isBlocked(x, z, r.clearance) &&
      !this.scenery?.isBlocked(x, z, r.clearance) &&
      Math.hypot(x - v.x, z - v.z) < maxR &&
      doors.every((d) => Math.hypot(x - d.x, z - d.z) > config.shop.triggerRadius + r.shopClearance);
    return config.villageModels.villages.map((v) => {
      const guild = this.guild.byVillage.get(v.name);
      if (guild) return { village: v.name, x: guild.respawn.x, z: guild.respawn.z, facing: guild.facing, place: '冒險者公會' };
      const maxR = v.radius - r.clearance;
      for (let rad = 0; rad < maxR; rad += r.searchStep) {
        const n = rad === 0 ? 1 : r.searchAngles;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const x = v.x + Math.cos(a) * rad;
          const z = v.z + Math.sin(a) * rad;
          if (ok(x, z, maxR, v)) return { village: v.name, x, z, facing: Math.PI, place: null };
        }
      }
      return { village: v.name, x: v.x, z: v.z, facing: Math.PI, place: null };
    });
  }

  /** 離某點最近的村莊的醒來地點 */
  _nearestRespawn(pos) {
    let best = this.respawnPoints[0];
    let bestD = Infinity;
    for (const p of this.respawnPoints) {
      const d = Math.hypot(pos.x - p.x, pos.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** 倒下：播放倒地動作、畫面漸暗，之後在最近的村莊醒來（等級、經驗、金幣都保留）。 */
  onPlayerDeath() {
    this.death = { phase: 'out', t: 0, hadBoss: !!this.spawner.boss, respawn: this._nearestRespawn(this.player.position) };
    this.player.dead = true;
    this.stoneFall.cancelAim();
    if (this.airship.active) {
      this.airship.stopNow(this.player);
      this.quests.onAirshipLanded();
    }
    this.player.velocity.set(0, 0, 0);
    this.quests.onPlayerDeath(); // 進行中的任務失敗
    this.sfx.play('down');
    this.sfx.setDucked(true);
  }

  /** 推進倒下的演出；回傳玩家是否還不能操作 */
  _updateDeath(dt) {
    const d = this.death;
    if (!d) return false;
    const r = config.respawn;
    d.t += dt;
    if (d.phase === 'out' && d.t >= r.fadeOut) {
      this._respawnAt(d.respawn, d.hadBoss);
      d.phase = 'hold';
      d.t = 0;
    } else if (d.phase === 'hold' && d.t >= r.hold) {
      d.phase = 'in';
      d.t = 0;
      const where = d.respawn.place ? `${d.respawn.village}的${d.respawn.place}` : d.respawn.village;
      this.banner.show(`在${where}醒來了`, ['等級、經驗與金幣都保留']);
    } else if (d.phase === 'in' && d.t >= r.fadeIn) {
      this.death = null;
      this.sfx.setDucked(this.paused);
      return false;
    }
    return d.phase !== 'in';
  }

  /** 畫面全黑時：回滿血、移到村莊的醒來地點、清場（同伴也一起回來） */
  _respawnAt(point, hadBoss) {
    const player = this.player;
    player.reset();
    player.placeAt(point.x, point.z, point.facing);
    this.buildings.resolveCircle(player.position, config.village.collisionRadius);
    player.prevPosition.copy(player.position);
    this.spawner.clear();
    this.spawner.spawnTimer = config.respawn.safeTime;
    this.projectiles.items.forEach((it) => (it.alive = false));
    this.abilities.reset();
    this.squads.reset();
    if (point.place) this.guild.suppressAt(point.village); // 在公會門口醒來：不要馬上打開任務選單
    this.director.onPlayerDeath(hadBoss);
    this.companions.regroup();
    this.food.add(Math.max(0, config.food.respawnFood - this.food.food)); // 村民給的應急口糧
    this.chunks.update(player.position.x, player.position.z, true);
    player.render(1);
    this.cameraFollow.snap(player.object.position);
    this.saveNow();
  }

  /** 倒下演出的畫面亮度（0 = 正常、1 = 全黑）與文字 */
  _renderFade() {
    const d = this.death;
    if (!d) return this.fade.set(0);
    const r = config.respawn;
    const ease = (t) => t * t * (3 - 2 * t);
    if (d.phase === 'out') {
      const t = Math.min(d.t / r.fadeOut, 1);
      this.fade.set(ease(t), t > 0.5 ? '你倒下了…' : '');
    } else if (d.phase === 'hold') this.fade.set(1, '你倒下了…');
    else this.fade.set(1 - ease(Math.min(d.t / r.fadeIn, 1)));
  }

  /** 每幀渲染（含插值）。 */
  render(alpha, frameDt) {
    // Boss 血條與音樂：開戰中的中央大魔王最優先
    const king = this.spawner.king.monster?.engaged ? this.spawner.king.monster : null;
    // 任務的大軍統領（離玩家 barRange 內才顯示血條、切換 Boss 音樂）
    const leader = this.spawner.monsters.find((m) => m.isLeader && m.alive && m.position.distanceTo(this.player.position) < config.quests.leader.barRange) ?? null;
    const boss = king ?? this.spawner.boss ?? leader ?? this.spawner.engagedAreaBoss(this.player);
    this.sfx.setMusic(boss ? 'boss' : 'main');
    this.player.render(alpha);
    for (const ship of Object.values(this.ships)) ship.render(alpha, frameDt, this.player);
    this.player.animate(this.hitStop.remaining > 0 ? 0 : frameDt);
    this.spawner.render(alpha, this.hitStop.remaining > 0 ? 0 : frameDt);
    this.slices.render(alpha);
    this.buildings.render(alpha);
    this.projectiles.render(alpha);
    this.abilities.render(alpha, frameDt);
    this.companions.render(alpha, this.hitStop.remaining > 0 ? 0 : frameDt);
    this.cannons.render(alpha);
    this.vfx.update(frameDt);
    this.healSigils.update(this.hitStop.remaining > 0 ? 0 : frameDt);
    this.shops.render(frameDt);
    this.quests.render(alpha, this.hitStop.remaining > 0 ? 0 : frameDt);
    this.portals.render(frameDt);
    this.fireworks.render(frameDt);
    this.chapels.render(this.hitStop.remaining > 0 ? 0 : frameDt, this.camera);
    this.guild.render(frameDt);
    this.waterways.update(frameDt);
    this.walls.update(frameDt, [this.player, ...this.companions.grounded]); // 開關城門
    this._focus.copy(this.player.object.position);
    this.chunks.update(this._focus.x, this._focus.z);
    this.levelUpFx.update(frameDt, this._focus);
    this.dust.update(this.hitStop.remaining > 0 ? 0 : frameDt);
    this._rotateView(frameDt);
    this.cameraFollow.update(this._focus, frameDt);
    this.airship.updateSeeThrough(this.player, this.camera);
    this.scenery?.render(this.player.object.position, this.camera);
    this.waterways.updateSeeThrough(this.player.object.position, this.camera);
    this.world.follow(this.camera, this._focus);
    this.buildings.updateView?.(this._focus, this.cameraFollow.viewYaw, frameDt);
    this.stoneFall.render(frameDt); // 巨劍的煙與火花轉向這一幀的鏡頭

    this.renderer.render(this.scene, this.camera);

    // 判定使用這一幀已更新的矩陣；擊殺產生的切片下一幀出現（倒下中不能斬擊）
    if (this.death) {
      this.slashInput.consumeSegments();
      this.slashInput.consumeTaps();
      this.slashInput.consumePresses();
      this.abilities.handlePointer([], []); // 倒下中：放開水魔法
      this.cannons.release();
    } else if (this.onPirateShip) {
      // 海盜船上：斬擊、魔法、弓箭都停用，點畫面＝艦炮
      this.slashInput.slashEnabled = false;
      this.slashInput.consumeSegments();
      this.slashInput.consumeTaps();
      this.abilities.handlePointer([], []);
      this.cannons.handlePointer(this.slashInput.consumePresses(), this.slashInput.held());
    } else {
      this.slashInput.slashEnabled = this.abilities.mode === 'slash'; // 下了海盜船：恢復斬擊
      this.combat.update();
      this.slashInput.consumeTaps();
      // 魔法／弓箭：按下就射、按住依冷卻連發（冷卻隨等級縮短）
      this.abilities.handlePointer(this.slashInput.consumePresses(), this.slashInput.held());
    }
    this._renderFade();
    this.trail.render();

    this.goldPopups.update(frameDt, this.camera);
    const shop = this.shops.nearest(this.player.position);
    this.compass.update('shop', shop && { ...shop, label: '商店' });
    this.compass.update('village', this._nearestVillage());
    const chapel = this.chapels.nearest(this.player.position);
    this.compass.update('chapel', chapel && !this.chapels.playerInside ? { ...chapel, label: '教堂' } : null);
    this.party.update([...this.companions.members.values()]);
    const bow = this.progression.bowStats();
    this.actionButtons.update({
      mode: this.abilities.mode,
      locked: config.magicRings.list.filter((d) => !this.abilities.owns(d.id)).map((d) => d.id),
      cooldowns: {
        bow: this.abilities.bowCooldown / bow.cooldown,
        magic: this.abilities.magicCooldown / this.abilities.ringStats('magic').cooldown,
        light: this.abilities.rainCooldown / this.abilities.ringStats('light').cooldown,
        fire: this.abilities.fireCooldown / this.abilities.ringStats('fire').cooldown,
      },
      counts: {
        bow: `×${bow.arrows}`,
        water: this.abilities.owns('water') ? `${this.abilities.orbs.length}/${this.abilities.ringStats('water').orbs}` : '',
        auto: this.abilities.owns('water') ? `${this.abilities.orbs.length}/${this.abilities.ringStats('water').orbs}` : '',
      },
      rage: this.abilities.rage,
      rageRequired: this.abilities.rageRequired,
      rings: this.stoneFall.rings,
      ringBusy: this.stoneFall.busy,
      ringAiming: this.stoneFall.aiming,
      ship: this.airship.active ? (this.airship.state === 'landing' ? 'landing' : 'flying') : null,
      shipIcon: this.airship.def.icon,
      pirate: this.onPirateShip,
      cannonAuto: this.cannons.auto,
      cannonCooldown: this.cannons.cooldown / config.cannon.interval,
    });
    const quest = this.quests.status();
    this.questTracker.update(quest);
    this.minimap.update(frameDt, this.player.position, this.player.yaw, this._village, this.spawner.lairs, quest?.markers ?? [], this.spawner.king);
    this.fps.tick(frameDt, this.renderer);
    this.quality.update(frameDt);
    const prog = this.progression;
    this.hud.update({
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      level: prog.level,
      xp: prog.xp,
      xpToNext: prog.xpToNext(),
      maxLevel: prog.isMaxLevel,
      kills: this.combat.kills,
      gold: this.economy.gold,
      debt: this.economy.debt,
      healing: this.chapels.healing,
      food: this.food.food,
      foodMax: this.food.max,
      foodLowFraction: config.food.lowFraction,
      starving: this.food.starving,
      hurt: this.player.flashTimer > 0,
    });
    const bossName = boss?.lair?.isKing ? `${boss.def.name}（護衛 ${this.spawner.hordeRemaining()}）` : boss?.def.name;
    this.bossBar.update(boss ? { name: bossName, hp: boss.hp, maxHp: boss.maxHp } : null);
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, config.render.maxPixelRatio));
    this.renderer.setSize(w, h);
    this.dust.resize(this.renderer, this.camera);
  }
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '');
}
