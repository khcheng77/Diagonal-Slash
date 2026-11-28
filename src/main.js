import './style.css';
import { Game } from './game/Game.js';
import { config } from './config.js';

const game = new Game(document.getElementById('app'));
game.start();

if (import.meta.env.DEV) {
  // 方便在 console 除錯／即時調整數值
  window.__game = game;
  window.__config = config;
}
