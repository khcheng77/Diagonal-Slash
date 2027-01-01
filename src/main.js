import './style.css';
import { Game } from './game/Game.js';
import { config } from './config.js';
import { loadVillageAssets } from './game/villageAssets.js';
import { loadMonsterAssets } from './game/monsterAssets.js';
import { loadCharacterAssets } from './game/characterAssets.js';
import { loadWagonAsset, loadVehicleAsset } from './game/wagonAsset.js';
import { loadChibiCharacters } from './game/chibiAssets.js';
import { installMobileGuards } from './input/preventZoom.js';

// 試作中的畫面效果：網址加 ?try=rend（爆氣斬痕）、?try=tone（色調映射），可以用逗號一起開
const trying = (new URLSearchParams(location.search).get('try') ?? '').split(',');
if (trying.includes('rend')) config.rage.rend.enabled = true;
if (trying.includes('tone')) config.render.toneMapping.mode = 'neutral';

installMobileGuards(); // iOS Safari：擋掉點兩下／捏合放大、轉向後重新排版

/** 載入外部模型（失敗時改用內建方塊模型，遊戲照常進行） */
async function loadAssets() {
  const tryLoad = async (enabled, load, label) => {
    if (!enabled) return null;
    const { retries, retryDelay } = config.assets;
    for (let attempt = 0; ; attempt++) {
      try {
        return await load();
      } catch (err) {
        if (attempt >= retries) {
          console.warn(`${label}載入失敗，改用內建方塊模型：`, err);
          return null;
        }
        console.warn(`${label}載入失敗，${(attempt + 1) * retryDelay} 秒後重試（${attempt + 1}/${retries}）：`, err);
        await new Promise((r) => setTimeout(r, (attempt + 1) * retryDelay * 1000));
      }
    }
  };
  const [village, monsters, characters, wagon, royalCarriage, princess, chibi, airship, pirateShip] = await Promise.all([
    tryLoad(config.villageModels.enabled, loadVillageAssets, '建築模型'),
    tryLoad(config.monsterModels.enabled, loadMonsterAssets, '怪物模型'),
    tryLoad(config.characterModels.enabled, loadCharacterAssets, '角色模型'),
    tryLoad(config.quests.escort.wagonModel.enabled, loadWagonAsset, '貨車模型'),
    tryLoad(config.quests.royal.carriage.enabled, () => loadVehicleAsset(config.quests.royal.carriage), '皇家馬車模型'),
    tryLoad(config.quests.royal.princessModel.enabled, () => loadVehicleAsset(config.quests.royal.princessModel), '公主模型'),
    tryLoad(config.characterModels.chibi.enabled, loadChibiCharacters, 'Q 版角色模型'),
    tryLoad(true, () => loadVehicleAsset(config.airship.model), '飛天船模型'),
    tryLoad(true, () => loadVehicleAsset(config.pirateShip.model), '海盜船模型'),
  ]);
  return { village, monsters, characters, wagon, royalCarriage, princess, chibi, airship, pirateShip };
}

const loading = document.createElement('div');
loading.className = 'loading';
loading.textContent = '載入中…';
document.body.appendChild(loading);

const assets = await loadAssets();
loading.remove();

const game = new Game(document.getElementById('app'), assets);
game.start();

if (import.meta.env.DEV) {
  // 方便在 console 除錯／即時調整數值
  window.__game = game;
  window.__config = config;
}
