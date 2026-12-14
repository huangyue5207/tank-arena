import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WALLS, mulberry32 } from '../js/map.js';
import {
  applyTankCommand,
  TANK_RADIUS,
  TICK_DT,
  BULLET_MAX_LIFE,
  BULLET_RADIUS,
  BULLET_SPEED,
  FIRE_COOLDOWN,
  MAX_SPEED,
} from '../js/physics.js';
import { clampCommand } from '../js/script-runtime.js';
import { createScript as createClaude, SKILL as CLAUDE } from '../js/scripts/claude.js';
import { createScript as createGemini, SKILL as GEMINI } from '../js/scripts/gemini.js';
import { createScript as createGpt, SKILL as GPT } from '../js/scripts/gpt.js';
import { createScript as createDeepseek, SKILL as DEEPSEEK } from '../js/scripts/deepseek.js';
import { createScript as createDoubao, movingBounceDepth, SKILL as DOUBAO } from '../js/scripts/doubao.js';
import { bankShots, collectThreats, OPENING_FIRE_DELAY } from '../js/tactics.js';

const LADDER = [
  ['claude', createClaude, CLAUDE],
  ['gemini', createGemini, GEMINI],
  ['gpt', createGpt, GPT],
  ['deepseek', createDeepseek, DEEPSEEK],
  ['doubao', createDoubao, DOUBAO],
];

function tank(id, x, y, extra = {}) {
  return { id, name: id, x, y, heading: 0, turret: 0, alive: true, ...extra };
}

function view({ self, others, walls = [], time = 1, bullets = [] }) {
  const me = { ...self, cooldown: 0 };
  return {
    time,
    self: me,
    tanks: [me, ...others],
    bullets,
    map: { width: 1200, height: 700, walls },
  };
}

function firesWithin(factory, id, scene) {
  const script = factory({ id, name: id });
  const first = clampCommand(script.update(view({ ...scene, time: 0.5 })));
  const aimed = { ...scene.self, turret: first.aim };
  const second = clampCommand(script.update(view({ ...scene, self: aimed, time: 1.2 })));
  return second.fire;
}

test('shared physics constants stay locked', () => {
  assert.equal(MAX_SPEED, 120);
  assert.equal(BULLET_SPEED, 180);
  assert.equal(FIRE_COOLDOWN, 0.45);
  assert.equal(BULLET_RADIUS, 2.0);
  assert.equal(BULLET_MAX_LIFE, 3.5);
  assert.equal(BULLET_SPEED * BULLET_MAX_LIFE, 630);
  assert.ok(OPENING_FIRE_DELAY > 0.05 && OPENING_FIRE_DELAY <= 0.15);
});

test('every tank cruises between 0.85 and 1.0 and gemini is no longer nerfed', () => {
  for (const [id, , skill] of LADDER) {
    assert.ok(skill.cruise >= 0.85 && skill.cruise <= 1, `${id} cruise ${skill.cruise}`);
  }
  assert.ok(GEMINI.cruise > 0.5);
  assert.ok(CLAUDE.cruise >= 0.9);
});

test('every tank drives at cruise when its target is out of sight', () => {
  for (const [id, factory, skill] of LADDER) {
    const script = factory({ id, name: id });
    const self = tank(id, 420, 470, { heading: Math.PI });
    const enemy = tank('target', 900, 590);
    const cmd = clampCommand(script.update(view({ self, others: [enemy], walls: WALLS, time: 2 })));
    assert.ok(Math.abs(cmd.throttle) >= 0.85 * 0.99 || Math.abs(cmd.turn) > 0.5, `${id} idled: ${JSON.stringify(cmd)}`);
    assert.ok(Math.abs(cmd.throttle) <= skill.cruise + 1e-9);
  }
});

test('every tank predicts ricochets about three seconds out', () => {
  const horizons = [];
  for (const [id, , skill] of LADDER) {
    if (id === 'doubao') continue;
    assert.equal(skill.threat.bounce, true, `${id} must predict bounces`);
    assert.ok(skill.threat.horizon >= 3 && skill.threat.horizon <= 3.4, `${id} horizon ${skill.threat.horizon}`);
    assert.ok(skill.threat.bounceHorizon >= 3 && skill.threat.bounceHorizon <= 3.4, `${id} bounce ${skill.threat.bounceHorizon}`);
    assert.ok(skill.threat.maxThreats >= 3, `${id} only tracks ${skill.threat.maxThreats}`);
    assert.equal(skill.threat.react, 0, `${id} still waits before dodging`);
    assert.ok(skill.threat.sideline == null || skill.threat.sideline >= 3, `${id} sideline undercuts the look-ahead`);
    assert.ok(skill.steps.length >= 4 && skill.steps[0] <= 16, `${id} needs short weave steps`);
    horizons.push(skill.threat.horizon);
  }
  assert.ok(Math.max(...horizons) - Math.min(...horizons) <= 0.4);
  assert.equal(DOUBAO.threat.bounce, true);
  assert.equal(DOUBAO.threat.horizon, 2.6);
  assert.equal(DOUBAO.threat.bounceHorizon, 2.6);
  assert.equal(DOUBAO.threat.react, 0.1);
  assert.equal(CLAUDE.threat.maxThreats, 12);
  assert.equal(CLAUDE.threat.bounceDepth, 3);
  assert.equal(GEMINI.threat.bounceDepth, 2);
  assert.equal(GPT.threat.bounceDepth, 4);
  assert.equal(DEEPSEEK.threat.bounceDepth, 2);
  assert.equal(DOUBAO.threat.bounceDepth, undefined);
  assert.equal(GEMINI.threat.maxThreats, 11);
  assert.equal(GPT.threat.maxThreats, 14);
  assert.equal(DEEPSEEK.threat.maxThreats, 10);
  assert.equal(DOUBAO.threat.maxThreats, 8);
  assert.equal(DOUBAO.threat.width, 46);
  assert.equal(DOUBAO.threat.graze, 20);
  assert.equal(DOUBAO.threat.sideline, 0.8);
  assert.deepEqual([...DOUBAO.steps], [20, 28, 40]);
  assert.ok(DOUBAO.threat.horizon < DEEPSEEK.threat.horizon);
});

test('a bounce that hits another wall before the tank is not a threat', () => {
  const walls = [
    { x1: 220, y1: 0, x2: 220, y2: 400 },
    { x1: 240, y1: 190, x2: 360, y2: 190 },
  ];
  const self = { id: 'claude', x: 300, y: 210 };
  const bullet = { x: 400, y: 80, vx: -180, vy: 90, ownerId: 'gpt', bounces: 0, age: 0 };
  const threats = collectThreats(self, [bullet], walls, CLAUDE.threat, 'gpt');
  const throughWall = threats.filter((shot) => {
    if (shot.start < 0.2) return false;
    const speed = Math.hypot(shot.vx, shot.vy) || 1;
    const along = ((self.x - shot.x) * shot.vx + (self.y - shot.y) * shot.vy) / (speed * speed);
    const miss = Math.hypot(self.x - (shot.x + shot.vx * along), self.y - (shot.y + shot.vy * along));
    return miss <= 20;
  });
  assert.deepEqual(throughWall, [], 'a ricochet was predicted to hit through the blocking wall');
});

test('bounce look-ahead follows the depth ladder', () => {
  const walls = [
    { x1: 500, y1: 0, x2: 500, y2: 250 },
    { x1: 200, y1: 300, x2: 450, y2: 300 },
  ];
  const self = { id: 'claude', x: 220, y: 220 };
  const bullet = { id: 9, x: 428, y: 28, vx: 180, vy: 180, ownerId: 'gpt', bounces: 0 };
  for (const [id, skill] of [['gpt', GPT], ['claude', CLAUDE], ['gemini', GEMINI], ['deepseek', DEEPSEEK]]) {
    const threats = collectThreats(self, [bullet], walls, skill.threat, 'gpt');
    const later = threats.find((shot) => shot.start > 1);
    assert.ok(later, `${id} missed the second bounce`);
    assert.equal(later.bulletId, 9);
    assert.ok(later.time < skill.threat.bounceHorizon);
    assert.ok(Math.hypot(later.x - 300, later.y - 300) < 2);
  }
  for (const [id, skill] of [['doubao', DOUBAO]]) {
    const threats = collectThreats(self, [bullet], walls, skill.threat, 'gpt');
    assert.ok(threats.every((shot) => shot.start < 0.5), `${id} followed a later ricochet`);
  }
});

test('doubao rerolls bounce look-ahead between 0 and 1 while moving', () => {
  const seen = new Set();
  let depth = 0;
  const rng = mulberry32(7);
  for (let i = 0; i < 40; i += 1) {
    depth = movingBounceDepth(rng, true, depth);
    assert.ok(depth === 0 || depth === 1);
    seen.add(depth);
  }
  assert.equal(seen.size, 2);
  assert.equal(movingBounceDepth(rng, false, 1), 1);

  const walls = [{ x1: 200, y1: 160, x2: 700, y2: 160 }];
  const enemy = tank('gpt', 1000, 560);
  const calm = createDoubao(tank('doubao', 300, 350));
  const alert = createDoubao(tank('doubao', 300, 350));
  let same = 0;
  let different = 0;
  for (let i = 0; i < 180; i += 1) {
    const time = i / 60;
    const self = tank('doubao', 300 + i * 1.5, 350, { heading: 0 });
    const bullet = { x: self.x, y: 220, vx: 0, vy: -180, ownerId: 'gpt', bounces: 0, age: 0 };
    const plain = calm.update(view({ self, others: [enemy], walls, time }));
    const warned = alert.update(view({
      self, others: [enemy], walls, time, bullets: [bullet],
    }));
    if (plain.turn === warned.turn && plain.throttle === warned.throttle) same += 1;
    else different += 1;
  }
  assert.ok(same > 0, 'a moving doubao never ignored the bounce');
  assert.ok(different > 0, 'a moving doubao never read the bounce');

  const still = createDoubao(tank('doubao', 300, 350));
  const quiet = createDoubao(tank('doubao', 300, 350));
  const parked = tank('doubao', 300, 350, { heading: 0 });
  const parkedBullet = { x: 300, y: 220, vx: 0, vy: -180, ownerId: 'gpt', bounces: 0, age: 0 };
  for (let i = 0; i < 30; i += 1) {
    const time = 2 + i / 60;
    const plain = quiet.update(view({ self: parked, others: [enemy], walls, time }));
    const warned = still.update(view({
      self: parked, others: [enemy], walls, time, bullets: [parkedBullet],
    }));
    assert.equal(warned.turn, plain.turn);
    assert.equal(warned.throttle, plain.throttle);
  }
});

test('bank permission and quality follow the ladder', () => {
  assert.equal(DOUBAO.bank, null);
  assert.ok(CLAUDE.bank.minQuality > GPT.bank.minQuality);
  assert.ok(GPT.bank.minQuality > GEMINI.bank.minQuality);
  assert.ok(DEEPSEEK.bank.maxLength < GPT.bank.maxLength);
  assert.ok(GPT.bank.minIncidence > CLAUDE.bank.minIncidence, 'gpt only takes square textbook mirrors');
});

const CLEAN_BANK = {
  self: tank('shooter', 100, 100),
  others: [tank('target', 100, 300)],
  walls: [
    { x1: 40, y1: 180, x2: 160, y2: 180 },
    { x1: 200, y1: 0, x2: 200, y2: 400 },
  ],
};

const GRAZING_BANK = {
  self: tank('shooter', 100, 100),
  others: [tank('target', 100, 500)],
  walls: [
    { x1: 40, y1: 300, x2: 160, y2: 300 },
    { x1: 200, y1: 0, x2: 200, y2: 700 },
  ],
};

const POINT_BLANK_BANK = {
  self: tank('shooter', 100, 100),
  others: [tank('target', 100, 220)],
  walls: [
    { x1: 40, y1: 160, x2: 160, y2: 160 },
    { x1: 200, y1: 0, x2: 200, y2: 400 },
  ],
};

test('a clean 45-degree bank is taken by claude, gemini and enhanced deepseek only', () => {
  const fired = Object.fromEntries(LADDER.map(([id, factory]) => [id, firesWithin(factory, id, CLEAN_BANK)]));
  assert.deepEqual(fired, { claude: true, gemini: true, gpt: false, deepseek: true, doubao: false });
});

test('a grazing low-quality bank is greedy gemini territory, not claude', () => {
  const [shot] = bankShots(GRAZING_BANK.self, GRAZING_BANK.others[0], GRAZING_BANK.walls);
  assert.ok(shot.quality < CLAUDE.bank.minQuality && shot.quality >= GEMINI.bank.minQuality);
  const fired = Object.fromEntries(LADDER.map(([id, factory]) => [id, firesWithin(factory, id, GRAZING_BANK)]));
  assert.deepEqual(fired, { claude: false, gemini: true, gpt: false, deepseek: false, doubao: false });
});

test('a short square bank is basic enough for gpt and point-blank deepseek, never doubao', () => {
  const fired = Object.fromEntries(LADDER.map(([id, factory]) => [id, firesWithin(factory, id, POINT_BLANK_BANK)]));
  assert.deepEqual(fired, { claude: true, gemini: true, gpt: true, deepseek: true, doubao: false });
});

test('everyone still fires at an enemy in plain view', () => {
  for (const [id, factory] of LADDER) {
    const scene = { self: tank(id, 200, 350), others: [tank('target', 460, 350)], walls: [] };
    assert.equal(firesWithin(factory, id, scene), true, `${id} held fire on an open target`);
  }
});

const MEAT_GRINDER = {
  self: tank('claude', 300, 350),
  others: [
    tank('gpt', 420, 350, { turret: Math.PI }),
    tank('deepseek', 440, 300, { turret: Math.PI }),
    tank('doubao', 440, 400, { turret: Math.PI }),
    tank('gemini', 300, 620, { turret: 0 }),
  ],
  walls: [],
  time: 1,
};

test('claude skips a 2v1 meat grinder for a cleaner target while deepseek takes the nearest', () => {
  const claude = clampCommand(createClaude({ id: 'claude', name: 'claude' }).update(view(MEAT_GRINDER)));
  assert.ok(Math.abs(claude.aim - Math.PI / 2) < 0.4, `claude aimed ${claude.aim.toFixed(2)} instead of at gemini`);
  const deepseekScene = { ...MEAT_GRINDER, self: tank('deepseek', 300, 350), others: [
    tank('gpt', 420, 350), tank('claude', 440, 300), tank('doubao', 440, 400), tank('gemini', 300, 620),
  ] };
  const deepseek = clampCommand(createDeepseek({ id: 'deepseek', name: 'deepseek' }).update(view(deepseekScene)));
  assert.ok(Math.abs(deepseek.aim) < 0.2, 'deepseek locks the nearest tank');
});

test('gpt keeps the nearest target unless a wall hides it and another tank is open', () => {
  const walls = [{ x1: 250, y1: 300, x2: 250, y2: 400 }];
  const scene = { self: tank('gpt', 200, 350), others: [tank('near', 300, 350), tank('open', 200, 600)], walls };
  const cmd = clampCommand(createGpt({ id: 'gpt', name: 'gpt' }).update(view(scene)));
  assert.ok(Math.abs(cmd.aim - Math.PI / 2) < 0.2, 'walled-off nearest yields to the open tank');
  const open = { ...scene, walls: [] };
  const plain = clampCommand(createGpt({ id: 'gpt', name: 'gpt' }).update(view(open)));
  assert.ok(Math.abs(plain.aim) < 0.2, 'gpt does not skip a near enemy just to avoid a 2v1');
});

test('doubao patrol is interrupted by an incoming shot along with gpt', () => {
  const bullet = { x: 185, y: 350, vx: BULLET_SPEED, vy: 0, bounces: 0, ownerId: 'far' };
  const scene = (id, time) => view({
    self: tank(id, 300, 350, { heading: Math.PI / 2, turret: Math.PI / 2 }),
    others: [tank('far', 1000, 600)],
    walls: [],
    bullets: [{ ...bullet, x: bullet.x + (time - 2) * BULLET_SPEED }],
    time,
  });
  const gpt = createGpt({ id: 'gpt', name: 'gpt' });
  const doubao = createDoubao({ id: 'doubao', name: 'doubao' });
  const gptFirst = gpt.update(scene('gpt', 2));
  const doubaoFirst = clampCommand(doubao.update(scene('doubao', 2)));
  assert.equal(gptFirst.mode, 'dodge');
  // A two-stage dodge may pivot first. Check actual clearance throughout the pass.
  const moving = scene('gpt', 2).self;
  applyTankCommand(moving, gptFirst, TICK_DT);
  for (let tick = 1; tick <= 60; tick++) {
    const frame = scene('gpt', 2 + tick * TICK_DT);
    frame.self = frame.tanks[0] = { ...moving };
    const shot = frame.bullets[0];
    assert.ok(Math.hypot(moving.x - shot.x, moving.y - shot.y) > TANK_RADIUS + BULLET_RADIUS);
    applyTankCommand(moving, gpt.update(frame), TICK_DT);
  }
  const patrolTurn = doubaoFirst.turn;
  let reacted = null;
  for (let tick = 1; tick <= 20; tick += 1) {
    const time = 2 + tick / 60;
    const cmd = clampCommand(doubao.update(scene('doubao', time)));
    if (Math.abs(cmd.turn) < 0.05 && Math.abs(cmd.throttle) > 0.8 && Math.abs(cmd.turn - patrolTurn) > 0.05) {
      reacted = time - 2;
      break;
    }
  }
  assert.ok(reacted != null, 'doubao never broke off its patrol');
  assert.ok(reacted >= 0.08, `doubao reacted after ${reacted?.toFixed(2)}s`);
  assert.equal(doubaoFirst.burst, undefined);
});

test('doubao keeps walking its plan for a beat before fighting a tank in view', () => {
  const script = createDoubao({ id: 'doubao', name: 'doubao' });
  const self = tank('doubao', 420, 350, { heading: 0 });
  const enemy = tank('gpt', 420, 120);
  const first = clampCommand(script.update(view({ self, others: [enemy], time: 2 })));
  const beat = clampCommand(script.update(view({ self, others: [enemy], time: 2.3 })));
  const later = clampCommand(script.update(view({ self, others: [enemy], time: 2.7 })));
  assert.ok(first.turn > 0.5 && beat.turn > 0.5, 'doubao keeps heading for its next waypoint at first');
  assert.ok(Math.abs(later.throttle) > 0.4, 'the fight keeps moving instead of planting the hull');
  assert.ok(!(later.turn < -0.4 && later.throttle > 0.4), 'moving does not drive up into the tank above');
  assert.ok(Math.abs(later.aim + Math.PI / 2) < 0.35, 'the turret still takes the enemy in view');
});

test('deepseek keeps its distance instead of charging', () => {
  const script = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const close = tank('deepseek', 400, 350, { heading: 0, turret: 0 });
  const near = tank('gpt', 560, 350);
  const backing = clampCommand(script.update(view({ self: close, others: [near], time: 1 })));
  assert.ok(backing.throttle <= 0.05, 'a tank already in range does not drive closer');
  const aimed = { ...close, turret: backing.aim };
  const shot = clampCommand(script.update(view({ self: aimed, others: [near], time: 1.2 })));
  assert.equal(shot.fire, true, 'ranging still shoots an enemy in view');
  assert.ok(shot.throttle <= 0.05);

  const far = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const ranged = tank('deepseek', 400, 350, { heading: 0, turret: 0 });
  const enemy = tank('gpt', 740, 350);
  const moving = clampCommand(far.update(view({ self: ranged, others: [enemy], time: 1 })));
  assert.ok(Math.abs(moving.throttle) > 0.4, 'a good range is a moving shot, not a planted hull');
  assert.ok(Math.abs(moving.turn) > 0.2, 'the slide is off the line into the enemy');
  const linedUp = { ...ranged, turret: moving.aim };
  const kiting = clampCommand(far.update(view({ self: linedUp, others: [enemy], time: 1.2 })));
  assert.equal(kiting.fire, true, 'they still shoot while kiting');
  assert.ok(Math.abs(kiting.throttle) > 0.4);
  assert.ok(Math.abs(kiting.aim) < 0.25);
});

test('gpt leaves the top row through the lower corridor instead of the top wall', () => {
  const script = createGpt({ id: 'gpt', name: 'gpt' });
  const self = tank('gpt', 180, 110, { heading: 0 });
  const cmd = clampCommand(script.update(view({ self, others: [tank('claude', 660, 470)], walls: WALLS, time: 4 })));
  assert.ok(cmd.turn > 0.7, 'the route off the top row goes down before it goes right');
  assert.ok(cmd.throttle > 0.3);
});

test('deepseek switches off a walled-off locked target when another enemy is in plain view', () => {
  const walls = [{ x1: 320, y1: 250, x2: 320, y2: 450 }];
  const script = createDeepseek({ id: 'deepseek', name: 'deepseek' });
  const self = tank('deepseek', 220, 350, { heading: 0, turret: 0 });
  const blocked = tank('near', 380, 350);
  const open = tank('visible', 220, 560);
  // Tick 1 locks the nearest tank (behind wall); tick 2 switches to the visible enemy
  script.update(view({ self, others: [blocked, open], walls, time: 1 }));
  const next = clampCommand(script.update(view({ self, others: [blocked, open], walls, time: 1.05 })));
  assert.ok(Math.abs(next.aim - Math.PI / 2) < 0.25, `deepseek stayed locked on a walled-off target (aim=${next.aim.toFixed(2)})`);
});

test('evade micro-maneuver capability follows the model ladder', () => {
  const ordered = [GPT, CLAUDE, GEMINI, DEEPSEEK, DOUBAO];
  for (let i = 0; i < ordered.length - 1; i += 1) {
    assert.ok(ordered[i].evade.horizon > ordered[i + 1].evade.horizon);
    assert.ok(ordered[i].evade.tightMargin < ordered[i + 1].evade.tightMargin);
    assert.ok(ordered[i].evade.commit < ordered[i + 1].evade.commit);
  }
  assert.equal(CLAUDE.evade.twoStage, true);
  assert.equal(GEMINI.evade.twoStage, true);
  assert.equal(GPT.evade.twoStage, true);
  assert.equal(GPT.evade.fullArcs, true);
  assert.equal(DEEPSEEK.evade.fullArcs, false);
  assert.equal(DOUBAO.evade.fullArcs, false);
  assert.equal(DEEPSEEK.evade.pivotDash, true);
});

test('enhanced deepseek still trails gemini on the skill ladder', () => {
  assert.ok(DEEPSEEK.threat.horizon < GEMINI.threat.horizon);
  assert.ok(DEEPSEEK.threat.width < GEMINI.threat.width);
  assert.ok(DEEPSEEK.threat.graze < GEMINI.threat.graze);
  assert.ok(DEEPSEEK.threat.maxThreats < GEMINI.threat.maxThreats);
  assert.ok(DEEPSEEK.threat.bounceDepth <= GEMINI.threat.bounceDepth);
  assert.ok(DEEPSEEK.fire.noise > GEMINI.fire.noise);
  assert.ok(DEEPSEEK.fire.lead < GEMINI.fire.lead);
  assert.ok(DEEPSEEK.fire.limit > GEMINI.fire.limit);
  assert.ok(DEEPSEEK.fire.pocket <= GEMINI.fire.pocket);
  assert.ok(DEEPSEEK.bank.minQuality > GEMINI.bank.minQuality);
  assert.ok(DEEPSEEK.bank.maxLength < GEMINI.bank.maxLength);
  assert.ok(DEEPSEEK.evade.horizon < GEMINI.evade.horizon);
  assert.ok(DEEPSEEK.evade.tightMargin > GEMINI.evade.tightMargin);
  assert.ok(DEEPSEEK.evade.commit > GEMINI.evade.commit);
});

test('stale spawn-era hardcodes are gone', () => {
  const read = (name) => readFileSync(new URL(`../js/${name}`, import.meta.url), 'utf8');
  const gpt = read('scripts/gpt.js');
  assert.doesNotMatch(gpt, /660,\s*y:\s*350/);
  assert.doesNotMatch(gpt, /campUntil|RALLY/);
  const deepseek = read('scripts/deepseek.js');
  assert.doesNotMatch(deepseek, /y:\s*590|inRoom|alongBottom/);
  const gemini = read('scripts/gemini.js');
  assert.doesNotMatch(gemini, /POSTS|throttle:\s*0\.5/);
  const tactics = read('tactics.js');
  assert.doesNotMatch(tactics, /campUntil|breakLine|\bcover\b|patient/);
  for (const [id] of LADDER) {
    assert.doesNotMatch(read(`scripts/${id}.js`), /breakLine|\bcover:/);
  }
});
