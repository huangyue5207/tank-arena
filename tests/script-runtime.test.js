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
  assert.equal(view.bullets[0].id, 1);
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

test('stepScripts keeps the dodge note attached to the command', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 0, y: 0 }],
    walls: [],
  });
  const note = { x: 1, y: 2, heading: 0, threats: [] };
  const runtime = createRuntime({
    gpt: () => ({
      update() {
        return { turn: 0, throttle: 0, fire: false, mode: 'dodge', dodge: note };
      },
    }),
  });
  const commands = stepScripts(runtime, world);
  assert.equal(commands.gpt.mode, 'dodge');
  assert.equal(commands.gpt.dodge, note);
  assert.equal(commands.gpt.throttle, 0);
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
  assert.ok(Math.abs(cmd.turn) > 0.5, 'a shot on the hull axis turns the tank off the line');
  assert.ok(cmd.throttle <= 0.1, 'it curves or backs away instead of driving headfirst into the bullet');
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

test('claude weaves off its own returning bullet without a speed burst', () => {
  const script = createClaude({ id: 'claude', name: 'claude' });
  const self = { id: 'claude', x: 300, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true };
  const view = baseView({
    time: 2,
    self,
    tanks: [self, { id: 'gpt', x: 520, y: 350, heading: 0, turret: 0, alive: true }],
    bullets: [{ x: 246, y: 350, vx: 240, vy: 0, ownerId: 'claude', bounces: 1 }],
    map: { width: 1200, height: 700, walls: [] },
  });
  const cmd = clampCommand(script.update(view));
  assert.equal(cmd.burst, undefined);
  assert.ok(Math.abs(cmd.throttle) <= 1);
  assert.ok(Math.abs(cmd.turn) > 0.5, 'an own bullet on the hull axis curves the hull off the line');
  assert.ok(cmd.throttle >= -0.1, 'it pulls away along a curve instead of backing into the shot');
});

test('claude turns off a head-on bullet instead of backing into it', () => {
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
  assert.ok(Math.abs(cmd.turn) > 0.5, 'an on-axis bullet turns the hull off the line');
  assert.ok(cmd.throttle >= -0.1, 'it does not reverse straight into the trailing shot');
});

test('a nearby miss makes a kiting tank dodge instead of ignoring the bullet', () => {
  const scene = (id, bullets, time = 2) => baseView({
    time,
    self: { id, name: id, x: 400, y: 350, heading: 0, turret: 0, cooldown: 0, alive: true },
    tanks: [
      { id, name: id, x: 400, y: 350, heading: 0, turret: 0, alive: true },
      { id: 'foe', name: 'foe', x: 740, y: 350, heading: Math.PI, turret: Math.PI, alive: true },
    ],
    bullets,
    map: { width: 1200, height: 700, walls: [] },
  });
  const skim = { x: 320, y: 390, vx: 180, vy: 0, ownerId: 'foe', bounces: 0 };
  const abreast = { x: 400, y: 386, vx: 180, vy: 0, ownerId: 'foe', bounces: 0 };
  for (const [id, factory] of [
    ['claude', createClaude],
    ['gemini', createGemini],
    ['gpt', createGpt],
    ['deepseek', createDeepseek],
  ]) {
    const quiet = clampCommand(factory({ id, name: id }).update(scene(id, [])));
    assert.ok(Math.abs(quiet.throttle) > 0.4, `${id} planted at a good range`);
    const script = factory({ id, name: id });
    const rawDodge = script.update(scene(id, [skim]));
    const dodged = clampCommand(rawDodge);
    assert.equal(rawDodge.mode, 'dodge', `${id} ignored a bullet passing 40px from the hull`);
    assert.ok(Math.abs(dodged.throttle) <= 1 && dodged.burst === undefined);
    assert.ok(Math.abs(dodged.aim) < 0.35, `${id} looked away from the enemy it can shoot`);
    const rawBeside = factory({ id, name: id }).update(scene(id, [abreast]));
    assert.equal(rawBeside.mode, 'dodge', `${id} ignored a bullet alongside the hull`);
    const aimed = scene(id, [skim], 2.25);
    aimed.self = { ...aimed.self, turret: dodged.aim };
    const shot = clampCommand(script.update(aimed));
    assert.equal(shot.fire, true, `${id} refused to fire while stepping off a near bullet`);
  }

  const leaving = { x: 418, y: 350, vx: 180, vy: 0, ownerId: 'claude', bounces: 0 };
  const muzzle = clampCommand(createClaude({ id: 'claude', name: 'claude' }).update(scene('claude', [leaving])));
  assert.ok(Math.abs(muzzle.throttle) > 0.4, 'a shot leaving the muzzle does not cancel the kite');

  const doubao = createDoubao({ id: 'doubao', name: 'doubao' });
  doubao.update(scene('doubao', [skim], 2));
  const rawReacted = doubao.update(scene('doubao', [skim], 2.16));
  assert.equal(rawReacted.mode, 'dodge', 'doubao ignored the same nearby bullet after its reaction delay');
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
