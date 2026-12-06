import { createGame, tick, getSnapshot } from './game.js';
import { renderWorld } from './render.js';
import { mountUI } from './ui.js';
import { createMusicPlayer } from './music.js';

const canvas = document.getElementById('arena');
const ctx = canvas.getContext('2d');
const game = createGame();
const music = createMusicPlayer();
const ui = mountUI(document.getElementById('app'), game, music);

let last = performance.now();
function frame(now) {
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  tick(game, realDt);
  const snapshot = getSnapshot(game);
  renderWorld(ctx, snapshot.world);
  ui.update(snapshot);
  music.sync(snapshot);
  requestAnimationFrame(frame);
}

const snapshot = getSnapshot(game);
renderWorld(ctx, snapshot.world);
ui.update(snapshot);
music.sync(snapshot);
music.start();
requestAnimationFrame(frame);
