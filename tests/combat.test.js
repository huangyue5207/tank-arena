import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, skipToNextGame, tick } from '../js/game.js';
import { createWorld, stepWorld, TICK_DT } from '../js/physics.js';
import { getWalls } from '../js/map.js';
import { createRuntime, stepScripts } from '../js/script-runtime.js';
import { createScript as createClaude } from '../js/scripts/claude.js';
import { createScript as createDoubao } from '../js/scripts/doubao.js';
import { createScript as createGpt } from '../js/scripts/gpt.js';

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

test('doubao leaves the right hall through the mid gap and avoids both dead ends', () => {
  const game = createGame();
  let leftTheHall = false;
  let reachedGap = false;
  let doveBack = false;
  let lowestRight = 0;
  let highestRight = 700;
  for (let step = 0; step < 240; step += 1) {
    tick(game, TICK_DT);
    const doubao = tank(game, 'doubao');
    if (!doubao.alive) continue;
    if (doubao.x < 1060) leftTheHall = true;
    if (doubao.x < 1080 && doubao.y < 260) reachedGap = true;
    if (reachedGap && doubao.x > 1000 && doubao.y > 360) doveBack = true;
    if (doubao.x > 1080) {
      lowestRight = Math.max(lowestRight, doubao.y);
      highestRight = Math.min(highestRight, doubao.y);
    }
  }
  assert.equal(leftTheHall, true);
  assert.equal(reachedGap, true);
  assert.equal(doveBack, false);
  assert.ok(highestRight > 165, `climbed into the top pocket at y=${highestRight}`);
  assert.ok(lowestRight < 520, `drove into the bottom dead end at y=${lowestRight}`);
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

test('a narrow hall turns a blocked sidestep into a long committed dash', () => {
  const world = createWorld({
    tanks: [
      { id: 'doubao', name: 'doubao', color: '#fb8c00', x: 1140, y: 450, heading: Math.PI / 2, turret: Math.PI / 2 },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 980, y: 450, vx: 360, vy: 0, bounces: 0, ownerId: 'gemini', age: 0, alive: true,
  });
  const runtime = createRuntime({ doubao: createDoubao });
  for (let step = 0; step < 10; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
  }
  const early = world.tanks[0];
  assert.ok(450 - early.y > 12, `hall dash had not started, y=${early.y.toFixed(1)}`);
  for (let step = 0; step < 50; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
  }
  const doubao = world.tanks[0];
  assert.equal(doubao.alive, true);
  assert.ok(450 - doubao.y > 120, `hall dash only moved ${(450 - doubao.y).toFixed(1)}px`);
});

test('a distant head-on bullet draws a long halt-then-strafe', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 900, y: 350, heading: 0, turret: 0 },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 500, y: 350, vx: 420, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude });
  for (let step = 0; step < 12; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
  }
  const early = world.tanks[0];
  assert.ok(Math.abs(early.x - 900) < 8, `opened by sliding along the shot to x=${early.x.toFixed(1)}`);
  let peak = early.speed;
  let furthest = Math.abs(early.y - 350);
  for (let step = 0; step < 60; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    peak = Math.max(peak, world.tanks[0].speed);
    furthest = Math.max(furthest, Math.abs(world.tanks[0].y - 350));
  }
  const claude = world.tanks[0];
  assert.equal(claude.alive, true);
  assert.ok(peak > 300, `burst peaked at ${peak.toFixed(0)} px/s`);
  assert.ok(furthest > 180, `dash only left the line by ${furthest.toFixed(0)}px`);
  assert.ok(Math.abs(claude.y - 350) > furthest - 40, 'the dash reversed back down the same lane');
});

test('a long corridor holds the dodge burst near 350 px/s for over a second', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 220, y: 110, heading: Math.PI / 2, turret: Math.PI / 2 },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 220, y: 360, vx: 0, vy: -420, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude });
  let peak = 0;
  let fastTicks = 0;
  for (let step = 0; step < 70; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    const speed = world.tanks[0].speed;
    peak = Math.max(peak, speed);
    if (speed > 300) fastTicks += 1;
  }
  const claude = world.tanks[0];
  const moved = Math.hypot(claude.x - 220, claude.y - 110);
  assert.equal(claude.alive, true);
  assert.ok(peak > 320, `burst peaked at ${peak.toFixed(0)} px/s`);
  assert.ok(fastTicks > 50, `only ${fastTicks} ticks were above 300 px/s`);
  assert.ok(moved > 300, `1.1s of dash only covered ${moved.toFixed(0)}px`);
});

test('a head-on bullet produces a real halt before the hull keeps sliding', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 400, y: 350, heading: 0, turret: 0 },
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 980, y: 200, heading: Math.PI, turret: Math.PI },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 250, y: 350, vx: 420, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude, gpt: createGpt });
  for (let step = 0; step < 8; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
  }
  const claude = world.tanks.find((candidate) => candidate.id === 'claude');
  assert.ok(Math.abs(claude.x - 400) < 5, `still sliding forward to x=${claude.x.toFixed(1)}`);
  assert.ok(Math.abs(claude.heading) > 0.3, `heading only moved to ${claude.heading.toFixed(2)}`);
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
