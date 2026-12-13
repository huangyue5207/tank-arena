import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, skipToNextGame, tick } from '../js/game.js';
import { BULLET_SPEED, createWorld, stepWorld, TICK_DT } from '../js/physics.js';
import { getWalls } from '../js/map.js';
import { createRuntime, stepScripts } from '../js/script-runtime.js';
import { createScript as createClaude } from '../js/scripts/claude.js';
import { createScript as createGemini } from '../js/scripts/gemini.js';
import { createScript as createDoubao } from '../js/scripts/doubao.js';
import { createScript as createGpt } from '../js/scripts/gpt.js';
import { bounceHitsSelf } from '../js/tactics.js';

test('no tank fires during the opening instant', () => {
  const game = createGame();
  const fires = [];
  for (let step = 0; step < 6; step += 1) {
    for (const event of tick(game, TICK_DT)) {
      if (event.type === 'fire') fires.push(event);
    }
  }
  assert.deepEqual(fires, []);
});

test('doubao leaves the right hall through the mid gap and avoids both dead ends', () => {
  const world = createWorld({
    tanks: [{ id: 'doubao', name: 'doubao', color: '#fb8c00', x: 1140, y: 350, heading: Math.PI }],
    walls: getWalls(),
  });
  const runtime = createRuntime({ doubao: createDoubao });
  let leftTheHall = false;
  let reachedGap = false;
  let doveBack = false;
  let lowestRight = 0;
  let highestRight = 700;
  for (let step = 0; step < 240; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    const doubao = world.tanks[0];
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

test('most tanks survive the opening of most early games', () => {
  const game = createGame();
  let survived = 0;
  for (let match = 0; match < 8; match += 1) {
    let elapsed = 0;
    while (game.matchStatus === 'playing' && elapsed < 2.4) {
      tick(game, TICK_DT);
      elapsed += TICK_DT;
    }
    if (game.world.tanks.filter((candidate) => candidate.alive).length >= 3) survived += 1;
    if (game.matchStatus === 'playing') skipToNextGame(game);
    else tick(game, 3);
  }
  assert.ok(survived >= 6, `survived ${survived}/8`);
});

test('a narrow hall is a small sidestep at cruise speed', () => {
  const world = createWorld({
    tanks: [
      { id: 'doubao', name: 'doubao', color: '#fb8c00', x: 1140, y: 450, heading: Math.PI / 2, turret: Math.PI / 2 },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 980, y: 450, vx: BULLET_SPEED, vy: 0, bounces: 0, ownerId: 'gemini', age: 0, alive: true,
  });
  const runtime = createRuntime({ doubao: createDoubao });
  let peak = 0;
  for (let step = 0; step < 40; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    peak = Math.max(peak, world.tanks[0].speed);
  }
  const doubao = world.tanks[0];
  const lateral = Math.abs(doubao.y - 450);
  assert.equal(doubao.alive, true);
  assert.ok(peak <= 155, `dodge peaked at ${peak.toFixed(0)} px/s`);
  assert.ok(lateral >= 12, `sidestep only moved ${lateral.toFixed(1)}px`);
  assert.ok(lateral <= 96, `sidestep over-dodged by ${lateral.toFixed(1)}px`);
});

test('a distant head-on bullet is a small weave, not a speed burst', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 900, y: 350, heading: 0, turret: 0 },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 612, y: 350, vx: BULLET_SPEED, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude });
  let peak = 0;
  // Measure at the projected crossing, including the pivot phase of a two-stage weave.
  const crossing = (world.tanks[0].x - world.bullets[0].x) / BULLET_SPEED;
  for (let step = 0; step < Math.ceil(crossing / TICK_DT); step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    peak = Math.max(peak, world.tanks[0].speed);
  }
  const claude = world.tanks[0];
  const lateral = Math.abs(claude.y - 350);
  assert.equal(claude.alive, true);
  assert.ok(peak <= 155, `weave peaked at ${peak.toFixed(0)} px/s`);
  assert.ok(lateral >= 12, `weave only left the line by ${lateral.toFixed(0)}px`);
  assert.ok(lateral <= 70, `weave slid ${lateral.toFixed(0)}px off the line`);
});

test('a long corridor dodge stays at cruise speed', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 220, y: 110, heading: Math.PI / 2, turret: Math.PI / 2 },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 220, y: 360, vx: 0, vy: -BULLET_SPEED, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude });
  let peak = 0;
  let fastTicks = 0;
  const crossing = (world.bullets[0].y - world.tanks[0].y) / BULLET_SPEED;
  for (let step = 0; step < Math.ceil(crossing / TICK_DT); step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    const speed = world.tanks[0].speed;
    peak = Math.max(peak, speed);
    if (speed > 200) fastTicks += 1;
  }
  const claude = world.tanks[0];
  const moved = Math.hypot(claude.x - 220, claude.y - 110);
  const lateral = Math.abs(claude.x - 220);
  assert.equal(claude.alive, true);
  assert.ok(peak <= 155, `dodge peaked at ${peak.toFixed(0)} px/s`);
  assert.equal(fastTicks, 0);
  assert.ok(lateral >= 12, `only drifted ${lateral.toFixed(0)}px off the shot`);
  assert.ok(moved < 80, `the weave covered ${moved.toFixed(0)}px`);
});

test('several incoming bullets are cleared by one small cruise-speed weave', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 400, y: 350, heading: 0, turret: 0 },
    ],
    walls: getWalls(),
  });
  world.bullets.push(
    { id: 1, x: 400, y: 80, vx: 0, vy: BULLET_SPEED, bounces: 0, ownerId: 'gpt', age: 0, alive: true },
    { id: 2, x: 400, y: 620, vx: 0, vy: -BULLET_SPEED, bounces: 0, ownerId: 'gemini', age: 0, alive: true },
  );
  const runtime = createRuntime({ claude: createClaude });
  let peak = 0;
  const crossing = (world.tanks[0].y - world.bullets[0].y) / BULLET_SPEED;
  for (let step = 0; step < Math.ceil(crossing / TICK_DT); step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    peak = Math.max(peak, world.tanks[0].speed);
  }
  const claude = world.tanks[0];
  const lateral = Math.abs(claude.x - 400);
  assert.equal(claude.alive, true);
  assert.ok(peak <= 155, `weave peaked at ${peak.toFixed(0)} px/s`);
  assert.ok(lateral >= 12, `two bullets only shifted the tank ${lateral.toFixed(0)}px`);
  assert.ok(lateral <= 60, `two bullets produced a ${lateral.toFixed(0)}px dodge`);
  assert.ok(Math.abs(claude.y - 350) < 80);
});

test('two tanks that can see each other both open fire', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 400, y: 350, heading: 0, turret: 0 },
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 640, y: 350, heading: Math.PI, turret: Math.PI },
    ],
    walls: [],
  });
  const runtime = createRuntime({ claude: createClaude, gpt: createGpt });
  const fired = new Set();
  for (let step = 0; step < 45; step += 1) {
    for (const event of stepWorld(world, stepScripts(runtime, world), TICK_DT)) {
      if (event.type === 'fire') fired.add(event.tankId);
    }
  }
  assert.ok(fired.has('claude'), 'claude never fired at a tank it was facing');
  assert.ok(fired.has('gpt'), 'gpt never fired at a tank it was facing');
});

test('a head-on bullet is slipped at cruise speed instead of a halt-and-dash', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 400, y: 350, heading: 0, turret: 0 },
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 980, y: 200, heading: Math.PI, turret: Math.PI },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 180, y: 350, vx: BULLET_SPEED, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude, gpt: createGpt });
  let peak = 0;
  for (let step = 0; step < 40; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
    const claude = world.tanks.find((candidate) => candidate.id === 'claude');
    peak = Math.max(peak, claude.speed);
  }
  const claude = world.tanks.find((candidate) => candidate.id === 'claude');
  assert.equal(claude.alive, true);
  assert.ok(peak <= 155, `dodge peaked at ${peak.toFixed(0)} px/s`);
  assert.ok(Math.abs(claude.y - 350) >= 10, `still on the shot line at y=${claude.y.toFixed(1)}`);
  assert.ok(Math.abs(claude.y - 350) <= 70, `slid ${Math.abs(claude.y - 350).toFixed(0)}px off the line`);
});

test('walled-off tanks advance and shoot instead of freezing in a corridor', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 180, y: 110, heading: 1 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 1020, y: 560, heading: Math.PI },
    ],
    walls: getWalls(),
  });
  const runtime = createRuntime({ gpt: createGpt, claude: createClaude });
  const start = new Map(world.tanks.map((tank) => [tank.id, { x: tank.x, y: tank.y }]));
  let fires = 0;
  for (let step = 0; step < 12 * 60; step += 1) {
    for (const event of stepWorld(world, stepScripts(runtime, world), TICK_DT)) {
      if (event.type === 'fire') fires += 1;
    }
  }
  for (const tank of world.tanks) {
    const from = start.get(tank.id);
    const moved = Math.hypot(tank.x - from.x, tank.y - from.y);
    assert.ok(moved > 120, `${tank.id} only moved ${moved.toFixed(0)}px while the other tank was behind walls`);
  }
  assert.ok(fires >= 1, 'neither tank opened fire after closing the gap');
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
  const lasting = durations.filter((duration) => duration >= 4).length;
  assert.ok(lasting >= 5, durations.map((duration) => duration.toFixed(2)).join(', '));
});

test('a tank near the top wall does not freeze when a straight bullet approaches', () => {
  for (const [id, factory] of [['claude', createClaude], ['gemini', createGemini], ['gpt', createGpt]]) {
    const world = createWorld({
      tanks: [
        { id, name: id, color: '#43a047', x: 300, y: 108, heading: -0.6, turret: 0 },
      ],
      walls: getWalls(),
    });
    world.bullets.push({
      id: 1, x: 520, y: 150, vx: -176, vy: -34, bounces: 0, ownerId: 'foe', age: 0, alive: true,
    });
    const runtime = createRuntime({ [id]: factory });
    for (let step = 0; step < 90; step += 1) {
      stepWorld(world, stepScripts(runtime, world), TICK_DT);
    }
    const tank = world.tanks[0];
    assert.equal(tank.alive, true, `${id} froze under the ceiling and died to a straight bullet`);
    assert.ok(Math.hypot(tank.x - 300, tank.y - 108) > 12, `${id} barely moved away from the shot`);
  }
});

test('claude weaves through a tight multi-bullet pincer using knife-edge micro-maneuvers', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 540, y: 350, heading: 0, turret: 0 },
    ],
    walls: [],
  });
  // Three staggered bullets converging on (540, 350) requiring a forward/reverse arc weave
  world.bullets.push(
    { id: 1, x: 540, y: 230, vx: 0, vy: BULLET_SPEED, bounces: 0, ownerId: 'a', age: 0, alive: true },
    { id: 2, x: 595, y: 205, vx: 0, vy: BULLET_SPEED, bounces: 0, ownerId: 'b', age: 0, alive: true },
    { id: 3, x: 485, y: 490, vx: 0, vy: -BULLET_SPEED, bounces: 0, ownerId: 'c', age: 0, alive: true },
  );
  const runtime = createRuntime({ claude: createClaude });
  for (let step = 0; step < 90; step += 1) {
    stepWorld(world, stepScripts(runtime, world), TICK_DT);
  }
  assert.equal(world.tanks[0].alive, true, 'claude failed to thread the multi-bullet pincer');
});

test('a distant bullet does not cause rapid forward-reverse throttle chattering', () => {
  const world = createWorld({
    tanks: [
      { id: 'claude', name: 'claude', color: '#43a047', x: 300, y: 350, heading: 0, turret: 0 },
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 960, y: 350, heading: Math.PI, turret: Math.PI },
    ],
    walls: getWalls(),
  });
  world.bullets.push({
    id: 1, x: 640, y: 350, vx: -BULLET_SPEED, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const runtime = createRuntime({ claude: createClaude, gpt: createGpt });
  let flips = 0;
  let prev = 0;
  for (let step = 0; step < 60; step += 1) {
    const cmds = stepScripts(runtime, world);
    const thr = cmds.claude?.throttle ?? 0;
    if (Math.abs(thr) > 0.1 && Math.abs(prev) > 0.1 && thr * prev < 0) flips += 1;
    if (Math.abs(thr) > 0.1) prev = thr;
    stepWorld(world, cmds, TICK_DT);
  }
  assert.ok(flips <= 2, `claude reversed throttle ${flips} times in 1s against a distant bullet`);
});

test('bounceHitsSelf catches 1-bounce and 2-bounce corner self-kills without blocking lethal shots', () => {
  const walls = [
    { x1: 400, y1: 100, x2: 400, y2: 300 },
    { x1: 200, y1: 300, x2: 400, y2: 300 },
  ];
  // 1-bounce return off a wall 105px away (beyond old 0.55s check)
  assert.equal(bounceHitsSelf({ x: 295, y: 240 }, 0, walls), true);
  // 2-bounce retro-reflection out of a 90-degree corner
  assert.equal(bounceHitsSelf({ x: 335, y: 245 }, Math.PI / 4, walls), true);
  // Same line with an enemy directly in the way should still be allowed to fire
  assert.equal(bounceHitsSelf({ x: 335, y: 245 }, Math.PI / 4, walls, { x: 375, y: 285 }), false);
});
