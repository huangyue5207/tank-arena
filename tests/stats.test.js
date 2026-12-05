import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATIONARY_THRESHOLD, TICK_DT } from '../js/physics.js';
import {
  createStatsCollector,
  recordTick,
  recordEvents,
  recordModes,
  recordDodges,
  buildBehaviorLog,
  formatTimer,
  formatKillLogLine,
  formatBehaviorLine,
  buildResults,
} from '../js/stats.js';

const nameOf = (id) => id;

test('formatTimer uses m:ss.d', () => {
  assert.equal(formatTimer(0), '0:00.0');
  assert.equal(formatTimer(1.5), '0:01.5');
  assert.equal(formatTimer(67.9), '1:07.9');
  assert.equal(formatTimer(180), '3:00.0');
});

test('formatKillLogLine matches the video punctuation', () => {
  assert.equal(
    formatKillLogLine({ time: 25.3, killerId: 'deepseek', victimId: 'claude', bounces: 0 }, nameOf),
    '25.3秒 deepseek 击杀 claude',
  );
  assert.equal(
    formatKillLogLine({ time: 29.0, killerId: 'gemini', victimId: 'doubao', bounces: 2 }, nameOf),
    '29.0秒 gemini 击杀 doubao，2 次反弹',
  );
});

test('formatBehaviorLine covers firing, no-shot, and no-bullet cases', () => {
  assert.equal(
    formatBehaviorLine({
      name: 'gpt',
      duration: 67.9,
      idleRatio: 0.81,
      firstShotTime: 31.9,
      minEnemyBulletDistance: 16.0,
    }),
    'gpt: 前 60% 的时间里 81% 原地不动，第 31.9 秒才第一次开火，最近一颗敌弹离它 16.0 像素',
  );
  assert.equal(
    formatBehaviorLine({
      name: 'gpt',
      duration: 10,
      idleRatio: 1,
      firstShotTime: null,
      minEnemyBulletDistance: null,
    }),
    'gpt: 前 60% 的时间里 100% 原地不动，整局未开火，最近一颗敌弹离它 无',
  );
});

test('buildResults win title, idle percent, first shot, and min enemy bullet distance', () => {
  const c = createStatsCollector(['gpt', 'deepseek']);
  const duration = 10;
  const ticks = 10;
  for (let i = 0; i <= ticks; i += 1) {
    const time = (duration * i) / ticks;
    const gptSpeed = time <= 6 ? 0 : 40;
    recordTick(c, {
      time,
      tanks: [
        { id: 'gpt', speed: gptSpeed, x: 0, y: 0, alive: true },
        { id: 'deepseek', speed: 40, x: 100, y: 0, alive: true },
      ],
      bullets:
        time >= 1
          ? [{ x: 16, y: 0, vx: 0, vy: 0, bounces: 0, ownerId: 'deepseek' }]
          : [],
    });
  }
  recordEvents(c, [{ type: 'fire', time: 3.2, tankId: 'gpt', bulletId: 1 }]);
  recordEvents(c, [{ type: 'kill', time: 10, killerId: 'gpt', victimId: 'deepseek', bounces: 0, bulletId: 1 }]);
  const results = buildResults(c, { winnerId: 'gpt', drawIds: [], duration: 10, nameOf });
  assert.equal(results.title, '本局结果：gpt 获胜 (10.0 秒)');
  assert.equal(
    results.behaviorLine,
    'gpt: 前 60% 的时间里 100% 原地不动，第 3.2 秒才第一次开火，最近一颗敌弹离它 16.0 像素',
  );
  assert.deepEqual(results.killLogLines, ['10.0秒 gpt 击杀 deepseek']);
  assert.equal(results.winnerId, 'gpt');
  assert.ok(STATIONARY_THRESHOLD === 8);
});

test('buildBehaviorLog summarizes each tank and records mode changes once', () => {
  const c = createStatsCollector(['gpt', 'claude']);
  const bullet = { x: 20, y: 0, ownerId: 'claude' };
  recordTick(c, {
    time: TICK_DT,
    tanks: [
      { id: 'gpt', speed: 0, x: 0, y: 0, alive: true },
      { id: 'claude', speed: 40, x: 10, y: 0, alive: true },
    ],
    bullets: [bullet],
  });
  recordTick(c, {
    time: TICK_DT * 2,
    tanks: [
      { id: 'gpt', speed: 0, x: 0, y: 0, alive: true },
      { id: 'claude', speed: 40, x: 12, y: 0, alive: true },
    ],
    bullets: [bullet],
  });
  recordModes(c, { gpt: { mode: 'hold' }, claude: { mode: 'chase' } }, TICK_DT);
  recordModes(c, { gpt: { mode: 'hold' }, claude: { mode: 'chase' } }, TICK_DT * 2);
  recordModes(c, { gpt: { mode: 'dodge' }, claude: { mode: 'chase' } }, TICK_DT * 3);
  recordEvents(c, [{ type: 'fire', time: 0.2, tankId: 'claude', bulletId: 1 }]);
  recordEvents(c, [{ type: 'kill', time: 0.4, killerId: 'claude', victimId: 'gpt', bounces: 2, bulletId: 1 }]);
  const log = buildBehaviorLog(c, {
    gameIndex: 4,
    winnerId: 'claude',
    drawIds: [],
    duration: 0.4,
    aliveIds: ['claude'],
  });
  assert.equal(log.gameIndex, 4);
  assert.equal(log.outcome, 'win');
  assert.equal(log.winnerId, 'claude');
  assert.equal(log.tanks.gpt.alive, false);
  assert.deepEqual(log.tanks.gpt.death, { killer: 'claude', bounces: 2, self: false });
  assert.equal(log.tanks.gpt.nearBulletIdle, Math.round((TICK_DT * 2) * 1000) / 1000);
  assert.equal(log.tanks.gpt.movingRatio, 0);
  assert.equal(log.tanks.claude.shots, 1);
  assert.equal(log.tanks.claude.firstShot, 0.2);
  assert.equal(log.tanks.claude.kills, 1);
  assert.equal(log.tanks.claude.distance, 2);
  assert.equal(log.tanks.claude.movingRatio, 1);
  assert.equal(log.tanks.gpt.modes.hold, Math.round((TICK_DT * 2) * 1000) / 1000);
  assert.equal(log.tanks.gpt.modes.dodge, Math.round(TICK_DT * 1000) / 1000);
  assert.deepEqual(
    log.events.map((event) => event.type === 'mode' ? `${event.tank}:${event.mode}` : event.type),
    ['claude:chase', 'gpt:hold', 'gpt:dodge', 'fire', 'kill'],
  );
});

test('a dodge episode records the path, the triggering bullet, and how it ended', () => {
  const note = {
    x: 0,
    y: 0,
    heading: 0,
    threats: [
      { id: 7, ownerId: 'claude', x: 0, y: 90, vx: 0, vy: -180, bounces: 1, primary: true },
      { id: 7, ownerId: 'claude', x: 0, y: 90, vx: 0, vy: -180, bounces: 1, primary: false },
    ],
  };
  const tank = { id: 'gpt', x: 0, y: 0, heading: 0, alive: true };
  const aimed = { id: 7, x: 0, y: 90, vx: 0, vy: -180, ownerId: 'claude' };
  const passed = { id: 8, x: 0, y: -40, vx: 0, vy: -180, ownerId: 'claude' };

  const hit = createStatsCollector(['gpt']);
  recordDodges(hit, { gpt: { mode: 'dodge', dodge: note } }, {
    time: TICK_DT,
    tanks: [{ ...tank }],
    bullets: [{ ...aimed }],
  }, [{ type: 'kill', victimId: 'gpt', bulletId: 7 }]);
  assert.equal(hit.dodges.length, 1);
  assert.equal(hit.dodges[0].outcome, 'hit');
  assert.equal(hit.dodges[0].primary, 7);
  assert.equal(hit.dodges[0].threats.length, 2);
  assert.equal(hit.dodges[0].closest, 16);
  assert.equal(hit.dodges[0].path[0][0], 0);

  const interrupted = createStatsCollector(['gpt']);
  recordDodges(interrupted, { gpt: { mode: 'dodge', dodge: note } }, {
    time: TICK_DT,
    tanks: [{ ...tank, x: 4 }],
    bullets: [{ ...aimed, y: 70 }],
  }, []);
  recordDodges(interrupted, { gpt: { mode: 'chase' } }, {
    time: TICK_DT * 2,
    tanks: [{ ...tank, x: 8 }],
    bullets: [{ ...aimed, y: 60 }],
  }, []);
  assert.equal(interrupted.dodges[0].outcome, 'interrupted');
  assert.equal(interrupted.dodges[0].t1, Math.round(TICK_DT * 1000) / 1000);
  assert.ok(interrupted.dodges[0].path.length >= 2);
  assert.equal(interrupted.dodges[0].closest, Math.round(Math.hypot(4, 70) * 10) / 10);

  const cleared = createStatsCollector(['gpt']);
  recordDodges(cleared, { gpt: { mode: 'dodge', dodge: { ...note, threats: [{ ...note.threats[0], id: 8, primary: true }] } } }, {
    time: TICK_DT,
    tanks: [{ ...tank }],
    bullets: [{ ...passed }],
  }, []);
  recordDodges(cleared, { gpt: { mode: 'kite' } }, {
    time: 0.2,
    tanks: [{ ...tank, x: 12 }],
    bullets: [{ ...passed, y: -80 }],
  }, []);
  assert.equal(cleared.dodges[0].outcome, 'dodged');
  assert.equal(cleared.dodges[0].primary, 8);
  assert.equal(cleared.dodges[0].path.at(-1)[0], Math.round(TICK_DT * 1000) / 1000);
  assert.ok(cleared.dodges[0].path.at(-1)[0] < 0.2);

  const sampled = createStatsCollector(['gpt']);
  recordDodges(sampled, { gpt: { mode: 'dodge', dodge: note } }, {
    time: TICK_DT,
    tanks: [{ ...tank }],
    bullets: [],
  }, []);
  recordDodges(sampled, { gpt: { mode: 'dodge', dodge: note } }, {
    time: 0.05,
    tanks: [{ ...tank, x: 6 }],
    bullets: [],
  }, []);
  recordDodges(sampled, { gpt: { mode: 'dodge', dodge: note } }, {
    time: 0.12,
    tanks: [{ ...tank, x: 14 }],
    bullets: [],
  }, []);
  recordDodges(sampled, { gpt: { mode: 'hold' } }, {
    time: 0.16,
    tanks: [{ ...tank, x: 20 }],
    bullets: [],
  }, []);
  assert.deepEqual(sampled.dodges[0].path.map((point) => point[0]), [0, 0.12]);
  const log = buildBehaviorLog(sampled, {
    gameIndex: 1,
    winnerId: 'gpt',
    drawIds: [],
    duration: 0.16,
    aliveIds: ['gpt'],
  });
  assert.equal(log.dodges.length, 1);
  assert.equal(log.dodges[0].outcome, 'dodged');
});

test('buildResults draw has no behavior line', () => {
  const c = createStatsCollector(['gpt', 'claude']);
  recordTick(c, {
    time: 180,
    tanks: [
      { id: 'gpt', speed: 0, x: 0, y: 0, alive: true },
      { id: 'claude', speed: 0, x: 10, y: 0, alive: true },
    ],
    bullets: [],
  });
  const results = buildResults(c, {
    winnerId: null,
    drawIds: ['gpt', 'claude'],
    duration: 180,
    nameOf,
  });
  assert.equal(results.title, '本局结果：平局 (180.0 秒)');
  assert.equal(results.behaviorLine, null);
  assert.deepEqual(results.drawIds, ['gpt', 'claude']);
});
