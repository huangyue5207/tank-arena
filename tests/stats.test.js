import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATIONARY_THRESHOLD, TICK_DT } from '../js/physics.js';
import {
  createStatsCollector,
  recordTick,
  recordEvents,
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
