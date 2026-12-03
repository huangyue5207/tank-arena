import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, skipToNextGame, tick } from '../js/game.js';
import { TICK_DT } from '../js/physics.js';

function tank(game, id) {
  return game.world.tanks.find((candidate) => candidate.id === id);
}

test('no tank fires during the opening instant', () => {
  const game = createGame();
  const fires = [];
  for (let step = 0; step < 42; step += 1) {
    for (const event of tick(game, TICK_DT)) {
      if (event.type === 'fire') fires.push(event);
    }
  }
  assert.deepEqual(fires, []);
});

test('doubao exits downward and stays out of the top-right pocket', () => {
  const game = createGame();
  const startY = tank(game, 'doubao').y;
  let movedDown = false;
  let highestRight = 700;
  for (let step = 0; step < 240; step += 1) {
    tick(game, TICK_DT);
    const doubao = tank(game, 'doubao');
    if (doubao.y > startY + 30) movedDown = true;
    if (doubao.x > 980) highestRight = Math.min(highestRight, doubao.y);
  }
  assert.equal(movedDown, true);
  assert.ok(highestRight > 220, `right-side height reached ${highestRight}`);
});

test('deepseek survives the opening of most early games', () => {
  const game = createGame();
  let survived = 0;
  for (let match = 0; match < 8; match += 1) {
    let elapsed = 0;
    while (game.matchStatus === 'playing' && elapsed < 2.4) {
      tick(game, TICK_DT);
      elapsed += TICK_DT;
    }
    if (tank(game, 'deepseek').alive) survived += 1;
    if (game.matchStatus === 'playing') skipToNextGame(game);
    else tick(game, 3);
  }
  assert.ok(survived >= 6, `survived ${survived}/8`);
});

test('most opening matches last long enough for routes to matter', () => {
  const game = createGame();
  const durations = [];
  for (let match = 0; match < 6; match += 1) {
    let elapsed = 0;
    while (game.matchStatus === 'playing' && elapsed < 20) {
      tick(game, TICK_DT);
      elapsed += TICK_DT;
    }
    durations.push(game.matchStatus === 'playing' ? 20 : game.world.time);
    if (game.matchStatus === 'playing') skipToNextGame(game);
    else tick(game, 3);
  }
  const lasting = durations.filter((duration) => duration >= 12).length;
  assert.ok(lasting >= 4, durations.map((duration) => duration.toFixed(2)).join(', '));
});
