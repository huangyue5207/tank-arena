import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  TANK_RADIUS,
  BULLET_RADIUS,
  MAX_SPEED,
  TURN_RATE,
  BULLET_SPEED,
  DEFAULT_MAX_SPEED,
  DEFAULT_BULLET_SPEED,
  MAX_SPEED_MIN,
  MAX_SPEED_MAX,
  BULLET_SPEED_MIN,
  BULLET_SPEED_MAX,
  setMaxSpeed,
  setBulletSpeed,
  FIRE_COOLDOWN,
  MAX_RICOCHETS,
  BULLET_MAX_LIFE,
  TICK_DT,
  STATIONARY_THRESHOLD,
  MATCH_TIME_CAP,
  clamp,
  createWorld,
  applyTankCommand,
  stepWorld,
  closestPointOnSegment,
  resolveTankWalls,
  resolveTankTanks,
  spawnBullet,
  stepBullets,
} from '../js/physics.js';

test('physics constants match the locked spec', () => {
  assert.equal(WORLD_WIDTH, 1200);
  assert.equal(WORLD_HEIGHT, 700);
  assert.equal(TANK_RADIUS, 14);
  assert.equal(BULLET_RADIUS, 2.0);
  assert.equal(MAX_SPEED, 120);
  assert.equal(TURN_RATE, 3.2);
  assert.equal(BULLET_SPEED, 180);
  assert.equal(FIRE_COOLDOWN, 0.45);
  assert.equal(MAX_RICOCHETS, 8);
  assert.equal(BULLET_MAX_LIFE, 3.5);
  assert.equal(BULLET_SPEED * BULLET_MAX_LIFE, 630);
  assert.equal(TICK_DT, 1 / 60);
  assert.equal(STATIONARY_THRESHOLD, 8);
  assert.equal(MATCH_TIME_CAP, 180);
});

test('clamp limits a value to the inclusive range', () => {
  assert.equal(clamp(2, -1, 1), 1);
  assert.equal(clamp(-4, -1, 1), -1);
  assert.equal(clamp(0.25, -1, 1), 0.25);
});

test('createWorld fills default tank fields', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 100, y: 120 }],
    walls: [],
  });
  assert.equal(world.time, 0);
  assert.equal(world.bullets.length, 0);
  assert.equal(world.nextBulletId, 1);
  const t = world.tanks[0];
  assert.equal(t.heading, 0);
  assert.equal(t.turret, 0);
  assert.equal(t.cooldown, 0);
  assert.equal(t.alive, true);
  assert.equal(t.kills, 0);
  assert.equal(t.speed, 0);
});

test('throttle 1 at heading 0 moves +x at MAX_SPEED', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 0, throttle: 1, fire: false }, 1);
  assert.ok(Math.abs(tank.x - 120) < 1e-6);
  assert.ok(Math.abs(tank.y - 0) < 1e-6);
  assert.ok(Math.abs(tank.speed - 120) < 1e-6);
});

test('a burst flag does not move a tank faster than cruise', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 0, throttle: 1, fire: false, burst: true, snap: Math.PI / 2 }, 1);
  assert.equal(MAX_SPEED, 120);
  assert.ok(Math.abs(tank.x - 120) < 1e-6, `burst moved x to ${tank.x}`);
  assert.ok(Math.abs(tank.y) < 1e-6, 'snap must not retarget the hull');
  assert.ok(tank.speed <= MAX_SPEED + 1e-6);
});

test('stepWorld ignores burst and snap and stays at cruise speed', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 200, y: 300, heading: Math.PI / 2, turret: 0 }],
    walls: [],
  });
  for (let step = 0; step < 60; step += 1) {
    stepWorld(world, {
      gpt: { turn: 0, throttle: 1, fire: false, burst: true, snap: 0 },
    }, TICK_DT);
  }
  const tank = world.tanks[0];
  assert.equal(MAX_SPEED, 120);
  assert.ok(Math.abs(tank.y - (300 + MAX_SPEED)) < 1, `integrator moved y by ${tank.y - 300}px`);
  assert.ok(Math.abs(tank.x - 200) < 1);
  assert.ok(tank.speed <= MAX_SPEED + 1);
});

test('heading PI/2 moves +y (clockwise, y-down)', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: Math.PI / 2, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 0, throttle: 1, fire: false }, 1);
  assert.ok(Math.abs(tank.x - 0) < 1e-6);
  assert.ok(Math.abs(tank.y - 120) < 1e-6);
});

test('throttle moves only along the hull axis while the hull turns', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 1, throttle: 1, fire: false }, TICK_DT);
  assert.ok(Math.abs(tank.y) < 1e-9, 'a turning tank does not slide sideways');
  assert.ok(Math.abs(tank.x - MAX_SPEED * TICK_DT) < 1e-9);
  assert.ok(Math.abs(tank.heading - TURN_RATE * TICK_DT) < 1e-9);
});

test('turn 1 rotates clockwise at TURN_RATE', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 1, throttle: 0, fire: false }, 1);
  assert.ok(Math.abs(tank.heading - 3.2) < 1e-6);
  assert.ok(Math.abs(tank.x) < 1e-6);
});

test('turn and throttle are clamped to -1..1', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 8, throttle: -5, fire: false }, 1);
  assert.ok(Math.abs(tank.heading - 3.2) < 1e-6);
  assert.ok(Math.abs(tank.x - (-120)) < 1e-6);
});

test('aim sets turret immediately; omitted aim leaves turret unchanged', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0.5,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  applyTankCommand(tank, { turn: 0, throttle: 0, fire: false }, TICK_DT);
  assert.equal(tank.turret, 0.5);
  applyTankCommand(tank, { turn: 0, throttle: 0, aim: 1.25, fire: false }, TICK_DT);
  assert.equal(tank.turret, 1.25);
});

test('stepWorld advances time and moves only living tanks', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 0, y: 0, heading: 0 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 10, y: 10, heading: 0 },
    ],
    walls: [],
  });
  world.tanks[1].alive = false;
  const events = stepWorld(
    world,
    {
      gpt: { turn: 0, throttle: 1, fire: false },
      claude: { turn: 0, throttle: 1, fire: false },
    },
    TICK_DT,
  );
  assert.equal(world.time, TICK_DT);
  assert.ok(Math.abs(world.tanks[0].x - MAX_SPEED * TICK_DT) < 1e-6);
  assert.equal(world.tanks[1].x, 10);
  assert.deepEqual(events, []);
});

test('closestPointOnSegment clamps to endpoints and projects onto the segment', () => {
  const mid = closestPointOnSegment(5, 3, 0, 0, 10, 0);
  assert.equal(mid.x, 5);
  assert.equal(mid.y, 0);
  const left = closestPointOnSegment(-2, 1, 0, 0, 10, 0);
  assert.equal(left.x, 0);
  assert.equal(left.y, 0);
  const right = closestPointOnSegment(12, 1, 0, 0, 10, 0);
  assert.equal(right.x, 10);
  assert.equal(right.y, 0);
});

test('resolveTankWalls pushes a tank out of a vertical wall', () => {
  const tank = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 104, y: 50, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  resolveTankWalls(tank, [{ x1: 100, y1: 0, x2: 100, y2: 100 }]);
  assert.ok(tank.x >= 100 + TANK_RADIUS - 1e-6);
  assert.equal(tank.y, 50);
});

test('stepWorld does not let a tank pass through a vertical wall', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 80, y: 50, heading: 0 }],
    walls: [{ x1: 100, y1: 0, x2: 100, y2: 100 }],
  });
  for (let i = 0; i < 60; i += 1) {
    stepWorld(world, { gpt: { turn: 0, throttle: 1, fire: false } }, TICK_DT);
  }
  assert.ok(world.tanks[0].x + TANK_RADIUS <= 100 + 1e-6);
});

test('resolveTankTanks separates two overlapping living tanks', () => {
  const a = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  const b = {
    id: 'claude', name: 'claude', color: '#43a047',
    x: 10, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  resolveTankTanks([a, b]);
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(dist >= 2 * TANK_RADIUS - 1e-6);
});

test('dead tanks are not solid to living tanks', () => {
  const a = {
    id: 'gpt', name: 'gpt', color: '#e53935',
    x: 0, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: true, kills: 0, speed: 0,
  };
  const b = {
    id: 'claude', name: 'claude', color: '#43a047',
    x: 10, y: 0, heading: 0, turret: 0,
    cooldown: 0, alive: false, kills: 0, speed: 0,
  };
  resolveTankTanks([a, b]);
  assert.equal(a.x, 0);
  assert.equal(b.x, 10);
});

test('spawnBullet places the shot ahead of the muzzle and not inside the tank', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 200, y: 200, heading: 0, turret: 0 }],
    walls: [],
  });
  const bullet = spawnBullet(world, world.tanks[0]);
  const dist = Math.hypot(bullet.x - 200, bullet.y - 200);
  assert.ok(dist >= TANK_RADIUS + BULLET_RADIUS);
  assert.equal(bullet.vx, BULLET_SPEED);
  assert.equal(bullet.vy, 0);
  assert.equal(bullet.ownerId, 'gpt');
  assert.equal(bullet.bounces, 0);
  assert.equal(world.bullets.length, 1);
});

test('fire command spawns a bullet and starts FIRE_COOLDOWN', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 200, y: 200, heading: 0 }],
    walls: [],
  });
  const events = stepWorld(world, { gpt: { turn: 0, throttle: 0, fire: true } }, TICK_DT);
  assert.equal(world.bullets.length, 1);
  assert.equal(world.tanks[0].cooldown, FIRE_COOLDOWN);
  assert.equal(events[0].type, 'fire');
  assert.equal(events[0].tankId, 'gpt');
  stepWorld(world, { gpt: { turn: 0, throttle: 0, fire: true } }, TICK_DT);
  assert.equal(world.bullets.length, 1);
});

test('bullet ricochets off a vertical wall and counts bounces', () => {
  const world = createWorld({ tanks: [], walls: [{ x1: 100, y1: 0, x2: 100, y2: 200 }] });
  world.bullets.push({
    id: 1, x: 90, y: 50, vx: BULLET_SPEED, vy: 0,
    bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  for (let i = 0; i < 30; i += 1) stepBullets(world, TICK_DT);
  const b = world.bullets[0];
  assert.ok(b, 'bullet should still exist after one bounce');
  assert.ok(b.vx < 0);
  assert.equal(b.bounces, 1);
});

test('bullet is removed after more than MAX_RICOCHETS wall hits', () => {
  const world = createWorld({
    tanks: [],
    walls: [
      { x1: 0, y1: 0, x2: 0, y2: 20 },
      { x1: 20, y1: 0, x2: 20, y2: 20 },
    ],
  });
  world.bullets.push({
    id: 1, x: 10, y: 10, vx: BULLET_SPEED, vy: 0,
    bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  for (let i = 0; i < 600; i += 1) stepBullets(world, TICK_DT);
  assert.equal(world.bullets.length, 0);
});

test('bullet expires after BULLET_MAX_LIFE seconds', () => {
  const world = createWorld({ tanks: [], walls: [] });
  world.bullets.push({
    id: 1, x: 500, y: 300, vx: 0, vy: 0,
    bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  stepBullets(world, BULLET_MAX_LIFE - 0.01);
  assert.equal(world.bullets.length, 1);
  stepBullets(world, 0.02);
  assert.equal(world.bullets.length, 0);
});

test('a bullet kills an enemy in one hit and is consumed', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 0, y: 0 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 80, y: 0 },
    ],
    walls: [],
  });
  world.bullets.push({
    id: 1, x: 66, y: 0, vx: BULLET_SPEED, vy: 0,
    bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const events = stepBullets(world, TICK_DT);
  assert.equal(world.tanks[1].alive, false);
  assert.equal(world.tanks[0].kills, 1);
  assert.equal(world.bullets.length, 0);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], {
    type: 'kill',
    time: world.time,
    killerId: 'gpt',
    victimId: 'claude',
    bounces: 0,
    bulletId: 1,
  });
});

test('speed controls change live movement and new bullets, then reject unsafe values', () => {
  try {
    assert.equal(setMaxSpeed(200), 200);
    assert.equal(MAX_SPEED, 200);
    const world = createWorld({
      tanks: [{ id: 'a', name: 'a', color: '#fff', x: 100, y: 100, heading: 0, turret: 0 }],
      walls: [],
    });
    applyTankCommand(world.tanks[0], { throttle: 1, turn: 0 }, 1);
    assert.ok(Math.abs(world.tanks[0].x - 300) < 1e-6);
    assert.equal(setBulletSpeed(400), 400);
    assert.equal(spawnBullet(world, world.tanks[0]).vx, 400);
    assert.equal(setMaxSpeed(0), MAX_SPEED_MIN);
    assert.equal(setMaxSpeed(9999), MAX_SPEED_MAX);
    assert.equal(setBulletSpeed(-5), BULLET_SPEED_MIN);
    assert.equal(setBulletSpeed(1e9), BULLET_SPEED_MAX);
    assert.equal(setMaxSpeed(Number.NaN), MAX_SPEED_MAX);
    assert.equal(setMaxSpeed(123), 123);
    assert.equal(setBulletSpeed(250.4), 250);
  } finally {
    setMaxSpeed(DEFAULT_MAX_SPEED);
    setBulletSpeed(DEFAULT_BULLET_SPEED);
    assert.equal(MAX_SPEED, 120);
    assert.equal(BULLET_SPEED, 180);
  }
});

test('a fresh muzzle shot clears the hull and does not kill the shooter', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 200, y: 200, heading: 0, turret: 0 }],
    walls: [],
  });
  const bullet = spawnBullet(world, world.tanks[0]);
  const gap = Math.hypot(bullet.x - 200, bullet.y - 200);
  assert.ok(gap > TANK_RADIUS + BULLET_RADIUS);
  stepBullets(world, TICK_DT);
  assert.equal(world.tanks[0].alive, true);
  assert.equal(world.tanks[0].kills, 0);
});

test('a tank dies when its own bullet comes back into it', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 50, y: 50 }],
    walls: [],
  });
  world.bullets.push({
    id: 1, x: 66, y: 50, vx: -BULLET_SPEED, vy: 0,
    bounces: 1, ownerId: 'gpt', age: 0.2, alive: true,
  });
  const events = stepBullets(world, TICK_DT);
  assert.equal(world.tanks[0].alive, false);
  assert.equal(world.tanks[0].kills, 0);
  assert.equal(world.bullets.length, 0);
  assert.equal(events[0].killerId, 'gpt');
  assert.equal(events[0].victimId, 'gpt');
});
