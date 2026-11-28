import './style.css';
import { Game } from './game/Game.js';

const game = new Game(document.getElementById('app'));
game.start();

if (import.meta.env.DEV) {
  // 方便在 console 除錯
  window.__game = game;
}
