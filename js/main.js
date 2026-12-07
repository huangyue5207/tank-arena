import { createGame, tick, getSnapshot } from './game.js';
import { renderWorld } from './render.js';
import { mountUI } from './ui.js';
import { createMusicPlayer } from './music.js';
import { BULLET_RADIUS, TANK_RADIUS } from './physics.js';
import { createReplayCapture } from './replay.js';
import { mountReplayLibrary } from './replay-ui.js';

const canvas = document.getElementById('arena');
const ctx = canvas.getContext('2d');
const archive = mountReplayLibrary(document);
const replay = createReplayCapture(archive.submit, TANK_RADIUS + BULLET_RADIUS);
const game = createGame({ replay });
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
