import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { FLAGSHIP_NAMES, createReplayRenderer } from '../js/replay-video.js';
import { createReplayCapture } from '../js/replay.js';

function mockCtx() {
  const calls = [];
  return {
    calls,
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    translate() {},
    fillRect(...args) { calls.push(['fillRect', ...args]); },
    fillText(...args) { calls.push(['fillText', ...args]); },
    measureText(text) { return { width: text.length * 16 }; },
    beginPath() {},
    moveTo(...args) { calls.push(['moveTo', ...args]); },
    lineTo(...args) { calls.push(['lineTo', ...args]); },
    stroke() {},
    arc() {},
    fill() {},
    rotate() {},
    strokeRect() {},
    closePath() {},
    rect() {},
    roundRect() {},
  };
}

function replay() {
  return {
    version: 1,
    duration: 1,
    frames: new Float32Array([0, 10, 20, 0, 0, 1, 0]),
    offsets: new Uint32Array([0]),
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935' }],
    walls: [],
    initialTotals: { gpt: 0 },
    finalTotals: { gpt: 1 },
    resultTitle: '本局结果：gpt 获胜 (1.0 秒)',
    report: {
      title: '本局结果：gpt 获胜 (1.0 秒)',
      behaviorLine: 'gpt: 前 60% 的时间里 0% 原地不动，整局未开火，最近一颗敌弹离它 无',
      killLogLines: ['0.4秒 gpt 击杀 claude，1 次反弹'],
    },
  };
}

test('the replay footer uses the flagship model names from the series bar', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const seriesNames = [...html.matchAll(/class="series-name">([^<]+)/g)].map((match) => match[1]);
  assert.deepEqual(Object.values(FLAGSHIP_NAMES), seriesNames);

  const ctx = mockCtx();
  const canvas = { getContext: () => ctx };
  const draw = createReplayRenderer(canvas, replay(), { seriesNumber: 1, gameIndex: 2, marks: [] });
  draw(0);
  const text = ctx.calls.filter((call) => call[0] === 'fillText').map((call) => String(call[1]));
  assert.equal(text.filter((line) => line === 'GPT-6.3 Astra').length, 2);
  assert.equal(text.includes('gpt'), false);
  assert.equal(text.includes('gpt · K0 · P0'), false);
});

test('highlight playback does not draw a caption under the arena', () => {
  const ctx = mockCtx();
  const canvas = { getContext: () => ctx };
  const source = replay();
  source.duration = 4;
  const draw = createReplayRenderer(canvas, source, {
    seriesNumber: 1,
    gameIndex: 2,
    marks: [{ type: 'multikill', start: 0.2, end: 1.2, reason: 'GPT 本局击杀 3 个目标。' }],
  });
  draw(0.5);
  const text = ctx.calls.filter((call) => call[0] === 'fillText').map((call) => String(call[1]));
  assert.equal(text.some((line) => line.includes('GPT 本局击杀 3 个目标')), false);
});

test('the replay ending draws the same match report as the live results screen', () => {
  const ctx = mockCtx();
  const canvas = { getContext: () => ctx };
  const draw = createReplayRenderer(canvas, replay(), { seriesNumber: 1, gameIndex: 2, marks: [] });
  const textOf = () => ctx.calls.filter((call) => call[0] === 'fillText').map((call) => call[1]);
  draw(0);
  assert.equal(textOf().includes('0.4秒 gpt 击杀 claude，1 次反弹'), false);
  draw(1);
  const text = textOf();
  assert.ok(text.includes('本局结果：gpt 获胜 (1.0 秒)'));
  assert.ok(text.some((line) => line.includes('前 60%')));
  assert.ok(text.includes('0.4秒 gpt 击杀 claude，1 次反弹'));
});

test('the replay renderer draws the bank-shot bullet path during its window', () => {
  let packet;
  const capture = createReplayCapture((value) => { packet = value; }, 16);
  const world = {
    time: 0,
    walls: [],
    bullets: [],
    tanks: [
      { id: 'doubao', name: 'doubao', color: '#fb8c00', x: 100, y: 100, heading: 0, turret: 0, alive: true, kills: 0 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 300, y: 300, heading: 0, turret: 0, alive: true, kills: 0 },
    ],
  };
  capture.start(world, { gameIndex: 1, totals: {} }, 1);
  for (let i = 1; i <= 180; i += 1) {
    const time = i / 60;
    world.time = time;
    world.bullets = time >= 1 && time <= 2 ? [{
      id: 10, ownerId: 'doubao', x: 50 + 100 * (time - 1), y: 600,
      bounces: time >= 1.8 ? 2 : time >= 1.5 ? 1 : 0, vx: 0, vy: 0, age: 0, alive: true,
    }] : [];
    capture.frame(world, []);
  }
  capture.finish({ duration: 3, winnerId: null, tanks: {}, dodges: [] }, '测试', {});
  const ctx = mockCtx();
  const canvas = { getContext: () => ctx };
  const draw = createReplayRenderer(canvas, packet.replay, {
    seriesNumber: 1,
    gameIndex: 1,
    marks: [{ type: 'bank-shot', tank: 'doubao', start: 1, end: 2, bulletId: 10, reason: '测试' }],
  });
  const pathXs = () => ctx.calls.filter((call) => call[0] === 'lineTo' && Math.abs(call[2] - 600) < 1).map((call) => call[1]);
  draw(0.5);
  assert.equal(pathXs().length, 0);
  draw(1.9);
  const during = pathXs();
  assert.ok(during.length > 1);
  assert.ok(Math.min(...during) < 70, 'the trail already flown stays on screen');
  assert.ok(Math.max(...during) < 145, 'the trail does not draw the path still ahead');
  draw(2.05);
  const kept = pathXs();
  assert.ok(Math.min(...kept) < 70, 'the trail stays briefly after the kill');
  assert.ok(Math.max(...kept) > 145, 'the finished trail keeps its ending');
  ctx.calls.length = 0;
  draw(2.1);
  assert.equal(pathXs().length, 0, 'the trail disappears 0.1 seconds after the kill');
});

test('the ending report can stay hidden', () => {
  const ctx = mockCtx();
  const canvas = { getContext: () => ctx };
  let showReport = false;
  const draw = createReplayRenderer(canvas, replay(), { seriesNumber: 1, gameIndex: 2, marks: [] }, {
    showReport: () => showReport,
  });
  draw(1);
  const textOf = () => ctx.calls.filter((call) => call[0] === 'fillText').map((call) => call[1]);
  assert.equal(textOf().includes('本局结果：gpt 获胜 (1.0 秒)'), false);
  showReport = true;
  draw(1);
  assert.ok(textOf().includes('本局结果：gpt 获胜 (1.0 秒)'));
});
