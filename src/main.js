import './style.css';
import { Game } from './game/Game.js';
import { config } from './config.js';
import { loadVillageAssets } from './game/villageAssets.js';

/** 載入外部模型（失敗時改用內建方塊模型，遊戲照常進行） */
async function loadAssets() {
  const assets = { village: null };
  if (config.villageModels.enabled) {
    try {
      assets.village = await loadVillageAssets();
    } catch (err) {
      console.warn('建築模型載入失敗，改用方塊建築：', err);
    }
  }
  return assets;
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
