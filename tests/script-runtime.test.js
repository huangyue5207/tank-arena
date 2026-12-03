import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld, WORLD_WIDTH, WORLD_HEIGHT } from '../js/physics.js';
import {
  idleCommand,
  clampCommand,
  deepFreeze,
  buildTankView,
  createRuntime,
  stepScripts,
} from '../js/script-runtime.js';
import { createScript as createGpt } from '../js/scripts/gpt.js';
import { createScript as createClaude } from '../js/scripts/claude.js';
import { createScript as createDeepseek } from '../js/scripts/deepseek.js';
import { createScript as createDoubao } from '../js/scripts/doubao.js';
import { createScript as createGemini } from '../js/scripts/gemini.js';
import { WALLS } from '../js/map.js';

test('clampCommand sanitizes and clamps fields', () => {
  assert.deepEqual(clampCommand(null), { turn: 0, throttle: 0, fire: false });
  assert.deepEqual(clampCommand({ turn: 4, throttle: -3, fire: 'yes', aim: 'nope' }), {
    turn: 1,
    throttle: -1,
    fire: false,
  });
  assert.deepEqual(clampCommand({ turn: 0.2, throttle: -0.5, fire: true, aim: 1.25 }), {
    turn: 0.2,
    throttle: -0.5,
    fire: true,
    aim: 1.25,
  });
  assert.deepEqual(clampCommand({ turn: 0, throttle: 1, fire: false, burst: true, snap: 1.2 }), {
    turn: 0,
    throttle: 1,
    fire: false,
  });
});

test('buildTankView is a frozen structured clone', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 10, y: 20, heading: 0.1, turret: 0.2 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 30, y: 40 },
    ],
    walls: [{ x1: 0, y1: 50, x2: 1200, y2: 50 }],
  });
  world.tanks[0].cooldown = 0.3;
  world.bullets.push({ id: 1, x: 1, y: 2, vx: 3, vy: 4, bounces: 2, ownerId: 'gpt', age: 0, alive: true });
  const view = buildTankView(world, 'gpt');
  assert.equal(view.time, 0);
  assert.equal(view.self.id, 'gpt');
  assert.equal(view.self.cooldown, 0.3);
  assert.equal(view.tanks.length, 2);
  assert.equal(view.bullets[0].bounces, 2);
  assert.equal(view.map.width, WORLD_WIDTH);
  assert.equal(view.map.height, WORLD_HEIGHT);
  assert.ok(Object.isFrozen(view));
  assert.ok(Object.isFrozen(view.self));
  assert.ok(Object.isFrozen(view.tanks[0]));
  assert.ok(Object.isFrozen(view.bullets[0]));
  assert.ok(Object.isFrozen(view.map));
  assert.ok(Object.isFrozen(view.map.walls[0]));
  assert.throws(() => { view.self.x = 99; });
  assert.equal(world.tanks[0].x, 10);
});

test('stepScripts returns clamped commands and isolates thrown scripts', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 0, y: 0 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 20, y: 0 },
      { id: 'doubao', name: 'doubao', color: '#fb8c00', x: 40, y: 0 },
    ],
    walls: [],
  });
  world.tanks[2].alive = false;
  let doubaoCalled = false;
  const runtime = createRuntime({
    gpt: (agent) => ({
      update(view) {
        assert.equal(agent.id, 'gpt');
        assert.equal(view.self.id, 'gpt');
        return { turn: 2, throttle: 1, fire: true, aim: 0.5 };
      },
    }),
    claude: () => ({
      update() {
        throw new Error('bad script');
      },
    }),
    doubao: () => ({
      update() {
        doubaoCalled = true;
        return { turn: 1, throttle: 1, fire: true };
      },
    }),
  });
  const commands = stepScripts(runtime, world);
  assert.deepEqual(commands.gpt, { turn: 1, throttle: 1, fire: true, aim: 0.5 });
  assert.deepEqual(commands.claude, idleCommand());
  assert.equal(commands.doubao, undefined);
  assert.equal(doubaoCalled, false);
});

test('deepFreeze freezes nested objects', () => {
  const o = { a: { b: 1 } };
  deepFreeze(o);
  assert.throws(() => { o.a.b = 2; });
});

function baseView(overrides = {}) {
  const gpt = { id: 'gpt', name: 'gpt', x: 180, y: 110, heading: 0, turret: 0, cooldown: 0, alive: true };
  const claude = { id: 'claude', name: 'claude', x: 300, y: 350, heading: 0, turret: 0, alive: true };
  const deepseek = { id: 'deepseek', name: 'deepseek', x: 60, y: 470, heading: 0, turret: 0, alive: true };
  const doubao = { id: 'doubao', name: 'doubao', x: 1140, y: 350, heading: 0, turret: 0, alive: true };
  const gemini = { id: 'gemini', name: 'gemini', x: 900, y: 350, heading: 0, turret: 0, alive: true };
  const tanks = [gpt, claude, deepseek, doubao, gemini];
  return {
    time: 0,
    self: { ...gpt, cooldown: 0 },
    tanks,
    bullets: [],
    map: { width: 1200, height: 700, walls: [] },
    ...overrides,
  };
}

test('all five scripts return clampable commands', () => {
  const factories = { gpt: createGpt, claude: createClaude, deepseek: createDeepseek, doubao: createDoubao, gemini: createGemini };
  for (const [id, factory] of Object.entries(factories)) {
    const script = factory({ id, name: id });
    const view = baseView();
    view.self = { ...view.tanks.find((t) => t.id === id), cooldown: 0 };
    const cmd = clampCommand(script.update(view));
    assert.ok(cmd.turn >= -1 && cmd.turn <= 1);
    assert.ok(cmd.throttle >= -1 && cmd.throttle <= 1);
    assert.equal(typeof cmd.fire, 'boolean');
  }
});

test('gpt camps and withholds fire early when safe and many enemies remain', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const view = baseView({
    time: 4,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const cmd = script.update(view);
  assert.equal(cmd.fire, false);
  assert.ok(Math.abs(cmd.throttle) <= 0.15);
});

test('gpt keeps camping when only a distant enemy can see the alcove', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 180, y: 110, heading: Math.PI / 2, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 4,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  view.tanks = view.tanks.map((tank) => (tank.id === 'claude' ? { ...tank, x: 560, y: 250 } : tank));
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(Math.abs(cmd.throttle) <= 0.15, 'a distant tank does not end the opening camp');
});

test('gpt leaves camp when an enemy closes through the corridor below', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 180, y: 110, heading: Math.PI / 2, turret: Math.PI / 2, cooldown: 0, alive: true };
  const view = baseView({
    time: 3,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  view.tanks = view.tanks.map((tank) => (
    tank.id === 'claude' ? { ...tank, x: 180, y: 280, alive: true } : tank
  ));
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(cmd.throttle > 0.4, 'claude in the corridor below pulls gpt out of camp');
});

test('gpt faces the downward exit while camping and does not keep spinning', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 180, y: 106, heading: Math.PI / 2, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 4,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const held = clampCommand(script.update(view));
  assert.equal(held.fire, false);
  assert.ok(Math.abs(held.throttle) <= 0.15);
  assert.ok(Math.abs(held.turn) < 0.2, 'a tank already facing down should hold that heading');

  const turning = createGpt({ id: 'gpt', name: 'gpt' });
  view.self = { ...self, heading: 0 };
  const cmd = clampCommand(turning.update(view));
  assert.ok(cmd.turn > 0.5, 'a right-facing tank turns clockwise toward the downward exit');
});

test('gpt leaves camp after about five seconds and drives down toward the rally', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 180, y: 110, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 5.2,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(cmd.throttle > 0.3, 'camp ends near five seconds');
  assert.ok(cmd.turn > 0.5, 'the rally route leaves the top row downward');
});

test('gpt leaves its pocket early when a nearby enemy bullet threatens it', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const view = baseView({
    time: 5,
    bullets: [{ x: 260, y: 110, vx: -120, vy: 0, bounces: 0, ownerId: 'deepseek' }],
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.equal(cmd.burst, undefined);
  assert.ok(Math.abs(cmd.throttle) <= 1);
  assert.ok(Math.abs(cmd.turn) > 0.5, 'a shot on the hull axis makes the tank turn before it can leave the line');
  assert.ok(Math.abs(cmd.throttle) < 0.2, 'the hull turns in place instead of sliding sideways');
});

test('gpt hunts after the camp period', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const view = baseView({ time: 35 });
  const cmd = clampCommand(script.update(view));
  assert.ok(cmd.throttle > 0.3);
});

test('claude charges the nearest enemy and is willing to fire', () => {
  const script = createClaude({ id: 'claude', name: 'claude' });
  const view = baseView();
  view.self = { id: 'claude', name: 'claude', x: 300, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true };
  const cmd = script.update(view);
  assert.ok(cmd.throttle > 0.8);
  assert.equal(typeof cmd.aim, 'number');
});

test('deepseek aims at the nearest living enemy', () => {
  const script = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const view = baseView();
  view.self = { id: 'deepseek', name: 'deepseek', x: 0, y: 0, heading: 0, turret: 0, cooldown: 0, alive: true };
  view.tanks = [
    view.self,
    { id: 'gpt', name: 'gpt', x: 80, y: 0, heading: Math.PI, turret: Math.PI, alive: true },
  ];
  script.update(view);
  view.time = 0.4;
  const cmd = script.update(view);
  assert.ok(Math.abs(cmd.aim) < 0.2);
  assert.equal(cmd.fire, true, 'a tank staring at an enemy in the open takes the shot');
});

test('doubao keeps moving through waypoints', () => {
  const script = createDoubao({ id: 'doubao', name: 'doubao' });
  const view = baseView({
    time: 1,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  view.self = { id: 'doubao', name: 'doubao', x: 1140, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true };
  const cmd = script.update(view);
  assert.ok(Math.abs(cmd.throttle) > 0.2);
});

test('gemini does not treat a blocked opposing target as a bank shot', () => {
  const script = createGemini({ id: 'gemini', name: 'gemini' });
  const wall = { x1: 200, y1: 0, x2: 200, y2: 200 };
  const view = baseView({
    time: 2,
    map: { width: 1200, height: 700, walls: [wall] },
  });
  view.self = { id: 'gemini', name: 'gemini', x: 100, y: 40, heading: 0, turret: 0, cooldown: 0, alive: true };
  view.tanks = [
    view.self,
    { id: 'gpt', name: 'gpt', x: 300, y: 40, heading: 0, turret: 0, alive: true },
  ];
  const cmd = script.update(view);
  assert.equal(cmd.fire, false);
  assert.ok(Math.abs(cmd.aim) < 0.2, 'no bounce reaches an enemy on the far side of this wall');
});

test('claude turns toward the next corridor instead of driving directly through a wall', () => {
  const script = createClaude({ id: 'claude', name: 'claude' });
  const self = { id: 'claude', name: 'claude', x: 300, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    map: { width: 1200, height: 700, walls: WALLS },
    self,
    tanks: [
      self,
      { id: 'gpt', name: 'gpt', x: 180, y: 110, heading: 0, turret: 0, alive: true },
    ],
  });
  const cmd = clampCommand(script.update(view));
  assert.ok(cmd.throttle > 0.8);
  assert.ok(cmd.turn > 0.7, 'the first corridor segment goes left before it goes up');
  assert.ok(cmd.aim < -1.5, 'turret can still aim independently at the enemy');
});

test('deepseek presses through the maze while keeping a separate turret aim', () => {
  const script = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const self = { id: 'deepseek', name: 'deepseek', x: 60, y: 470, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    map: { width: 1200, height: 700, walls: WALLS },
    self,
    tanks: [
      self,
      { id: 'gpt', name: 'gpt', x: 900, y: 110, heading: 0, turret: 0, alive: true },
    ],
  });
  const cmd = clampCommand(script.update(view));
  assert.ok(cmd.throttle > 0.5);
  assert.ok(Number.isFinite(cmd.aim));
  assert.notEqual(Math.sign(cmd.turn), Math.sign(cmd.aim), 'drive route and turret aim need not share a heading');
});

test('doubao first turns up toward the mid-hall exit instead of the bottom dead end', () => {
  const script = createDoubao({ id: 'doubao', name: 'doubao' });
  const self = { id: 'doubao', name: 'doubao', x: 1140, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 0.2,
    map: { width: 1200, height: 700, walls: WALLS },
    self,
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(cmd.throttle > 0.5);
  assert.ok(cmd.turn < -0.4, 'the mid-hall gap is upward, not down the dead end');
});

test('claude does not fire a clear shot during the opening instant', () => {
  const script = createClaude({ id: 'claude', name: 'claude' });
  const self = { id: 'claude', x: 100, y: 100, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 0,
    self,
    tanks: [self, { id: 'gpt', x: 320, y: 100, heading: 0, turret: 0, alive: true }],
    map: { width: 1200, height: 700, walls: [] },
  });
  assert.equal(script.update(view).fire, false);
  view.time = 1.2;
  assert.equal(script.update(view).fire, true);
});

test('claude halts and turns off a head-on bullet instead of driving into it', () => {
  const script = createClaude({ id: 'claude', name: 'claude' });
  const self = { id: 'claude', x: 300, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 2,
    self,
    tanks: [self, { id: 'gpt', x: 520, y: 350, heading: 0, turret: 0, alive: true }],
    bullets: [{ x: 246, y: 350, vx: 240, vy: 0, ownerId: 'deepseek', bounces: 1 }],
    map: { width: 1200, height: 700, walls: [] },
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.equal(cmd.burst, undefined);
  assert.ok(Math.abs(cmd.throttle) <= 1);
  assert.ok(Math.abs(cmd.turn) > 0.5, 'a head-on bullet turns the hull before the tank drives off the line');
  assert.ok(Math.abs(cmd.throttle) < 0.2, 'the tank does not translate sideways off its treads');
});

test('gpt leaves camp when an enemy steps into the alcove', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 180, y: 110, heading: Math.PI / 2, turret: Math.PI / 2, cooldown: 0, alive: true };
  const view = baseView({
    time: 3,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  view.tanks = view.tanks.map((tank) => (
    tank.id === 'claude' ? { ...tank, x: 190, y: 150, alive: true } : tank
  ));
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(cmd.throttle > 0.4, 'an intruder ends the camp and gpt drives out');
});

test('deepseek peels into the next column after leaving the spawn room', () => {
  const script = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const self = { id: 'deepseek', x: 300, y: 580, heading: -Math.PI / 2, turret: -Math.PI / 2, cooldown: 0, alive: true };
  const view = baseView({
    time: 2,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
    tanks: [self, { id: 'claude', x: 300, y: 350, heading: Math.PI / 2, turret: Math.PI / 2, alive: true }],
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(Math.abs(cmd.turn) > 0.4, 'does not hold a straight charge up the corridor at claude');
});

test('doubao breaks the line instead of driving straight at gemini', () => {
  const script = createDoubao({ id: 'doubao', name: 'doubao' });
  const self = { id: 'doubao', x: 900, y: 500, heading: -Math.PI / 2, turret: -Math.PI / 2, cooldown: 0, alive: true };
  const view = baseView({
    time: 2,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
    tanks: [
      self,
      { id: 'gemini', x: 900, y: 350, heading: Math.PI / 2, turret: Math.PI / 2, alive: true },
      { id: 'gpt', x: 180, y: 110, heading: 0, turret: 0, alive: true },
    ],
  });
  script.update(view);
  view.time = 2.4;
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, true, 'two tanks on the same corridor shoot instead of staring');
  assert.ok(cmd.throttle <= 1);
  assert.equal(cmd.burst, undefined);
});

test('deepseek does not fire into the spawn corner and turns toward the exit', () => {
  const script = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const aim = Math.atan2(110 - 470, 900 - 60);
  const self = {
    id: 'deepseek', x: 60, y: 470, heading: 0.2, turret: aim, cooldown: 0, alive: true,
  };
  const view = baseView({
    time: 0.1,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
    tanks: [self, { id: 'gpt', x: 900, y: 110, heading: 0, turret: 0, alive: true }],
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.fire, false);
  assert.ok(cmd.turn > 0.4);
  assert.ok(cmd.throttle > 0.5);
});

test('gemini leaves its seat after a short hold instead of camping the match', () => {
  const script = createGemini({ id: 'gemini', name: 'gemini' });
  const self = { id: 'gemini', x: 900, y: 350, heading: Math.PI, turret: Math.PI, cooldown: 0, alive: true };
  const other = { id: 'claude', x: 300, y: 470, heading: 0, turret: 0, alive: true };
  const sitting = baseView({
    time: 0.4,
    self,
    tanks: [self, other],
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const early = clampCommand(script.update(sitting));
  assert.ok(Math.abs(early.throttle) < 0.2, 'a fresh angle is a short hold, not an immediate drive');
  const laterView = baseView({
    time: 7,
    self,
    tanks: [self, other],
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const later = clampCommand(script.update(laterView));
  assert.ok(later.throttle > 0.3, 'after a few seconds gemini drives to the next angle');
});

test('gemini holds a verified bank and does not spray a blocked direct shot', () => {
  const script = createGemini({ id: 'gemini', name: 'gemini' });
  const walls = [
    { x1: 40, y1: 180, x2: 160, y2: 180 },
    { x1: 200, y1: 0, x2: 200, y2: 400 },
  ];
  const self = { id: 'gemini', x: 100, y: 100, heading: 0, turret: Math.PI / 4, cooldown: 0, alive: true };
  const view = baseView({
    time: 0.2,
    self,
    tanks: [self, { id: 'gpt', x: 100, y: 300, heading: 0, turret: 0, alive: true }],
    map: { width: 1200, height: 700, walls },
  });
  const early = clampCommand(script.update(view));
  assert.ok(Math.abs(early.aim - Math.PI / 4) < 0.2);
  assert.equal(early.fire, false);
  view.time = 1.2;
  const ready = clampCommand(script.update(view));
  assert.equal(ready.fire, true);
  assert.ok(ready.throttle < 0.6);
});

test('gpt does not drive upward into the top wall while turning around', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 300, y: 100, heading: -Math.PI / 2, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 6,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const cmd = clampCommand(script.update(view));
  assert.ok(Math.abs(cmd.throttle) <= 0.05, 'hold still until the nose points away from the ceiling');
  assert.ok(Math.abs(cmd.turn) > 0.5);
});

test('gpt leaves camp through the lower corridor instead of the top wall', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = { id: 'gpt', x: 180, y: 110, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 40,
    self,
    map: { width: 1200, height: 700, walls: WALLS },
  });
  const cmd = clampCommand(script.update(view));
  assert.ok(cmd.turn > 0.7, 'the route off the top row goes down before it goes right');
  assert.ok(cmd.throttle > 0.3);
});
