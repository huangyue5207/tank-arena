import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, RESULTS_DWELL_S, skipToNextGame, tick } from '../js/game.js';
import { TICK_DT } from '../js/physics.js';
import { SERIES_LENGTH } from '../js/scoring.js';
import { analyzeReplay, createReplayCapture, frameAt, replayWorld } from '../js/replay.js';

const tanks = ['doubao', 'claude', 'gemini', 'gpt', 'deepseek'].map((id) => ({
  id, name: id, color: '#333', x: 0, y: 0, heading: 0, turret: 0, alive: true, kills: 0,
}));

function fixture({
  second = 'gemini', death = false, bounce = false, shot = 1.6, kills = [],
  segment = 'dodged', dodgeEnd = 1.4, secondStarts = 1, extraBullets = 0,
} = {}) {
  let packet;
  const capture = createReplayCapture((value) => { packet = value; }, 16);
  const world = { time: 0, tanks: tanks.map((t) => ({ ...t })), bullets: [], walls: [] };
  capture.start(world, { gameIndex: 24, totals: { doubao: 1 } }, 2);
  for (let i = 1; i <= 240; i += 1) {
    const time = i / 60;
    world.time = time;
    world.tanks[0].y = Math.min(20, Math.max(0, (time - 1) * (dodgeEnd < 1.2 ? 250 : 125)));
    world.tanks[0].alive = !death || time < 1.3;
    world.bullets = time >= 1 && time < 1.5 ? [
      { id: 1, ownerId: 'claude', x: (time - 1.18) * 180, y: 0, bounces: 0, alive: true },
      ...(second && time >= secondStarts ? [{
        id: 2, ownerId: second, x: (time - 1.2) * 180, y: 0, alive: true,
        bounces: bounce ? i % 2 : 0,
      }] : []),
      ...Array.from({ length: extraBullets }, (_, j) => ({
        id: j + 3, ownerId: 'gpt', x: (time - 1.2 - j * 0.01) * 180, y: 0, bounces: 0, alive: true,
      })),
    ] : [];
    const events = kills.filter((event) => Math.round(event.time * 60) === i);
    if (i === Math.round(shot * 60)) events.push({ type: 'fire', time: shot, bulletId: 11, tankId: 'doubao' });
    capture.frame(world, events);
  }
  capture.finish({
    duration: 4, winnerId: 'doubao', outcome: 'win', tanks: { doubao: { alive: !death, shots: 1 } },
    dodges: [{ tank: 'doubao', t0: 1, t1: dodgeEnd, outcome: segment }],
  }, '豆包获胜', { doubao: 2 });
  return packet;
}

const kill = (victimId, time, bulletId = 11, killerId = 'doubao') => (
  { type: 'kill', time, victimId, killerId, bulletId, bounces: 0 }
);
const types = (packet) => analyzeReplay(packet).marks.map((mark) => mark.type).sort();

test('capture stores independent initial, middle and final frames and series metadata', () => {
  const { replay } = fixture();
  assert.equal(replay.gameIndex, 24);
  assert.equal(replay.seriesNumber, 2);
  assert.equal(replayWorld(replay, 0).tanks[0].y, 0);
  assert.equal(replayWorld(replay, 1.2).tanks[0].y, 20);
  assert.equal(replayWorld(replay, 1.2).bullets.length, 2);
  assert.equal(replayWorld(replay, 4.2).bullets.length, 0);
  assert.equal(frameAt(replay, 0), 0);
  assert.equal(frameAt(replay, 4.2), 240);
  assert.equal(replay.finalTotals.doubao, 2);
});

test('one move must dodge at least five distinct enemy bullets to qualify', () => {
  const analyzed = analyzeReplay(fixture({ extraBullets: 3 }));
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['multi-dodge']);
  assert.ok(analyzed.marks[0].end > analyzed.marks[0].start);
  assert.match(analyzed.reason, /豆包.*5 发/);
  assert.equal(analyzed.tanks.doubao.shots, 1);
  assert.match(analyzeReplay(fixture({ extraBullets: 4 })).reason, /豆包.*6 发/);
  assert.deepEqual(types(fixture({ extraBullets: 2 })), []);
});

test('own bullets and obstructed trajectories do not count toward five dodges', () => {
  const five = { extraBullets: 3 };
  assert.deepEqual(types(fixture({ ...five, second: 'doubao' })), []);
  assert.deepEqual(types(fixture({ ...five, bounce: true })), []);
  assert.deepEqual(types(fixture({ ...five, death: true })), []);
  assert.deepEqual(types(fixture({ ...five, segment: 'interrupted' })), []);
});

test('underdog counterkill requires a close pass from that opponent and a newly fired shot', () => {
  assert.deepEqual(types(fixture({ second: null, kills: [kill('claude', 2)] })), ['counterkill']);
  assert.deepEqual(types(fixture({ second: null, shot: 0.8, kills: [kill('claude', 2)] })), []);
  assert.deepEqual(types(fixture({ second: null, kills: [kill('gpt', 2)] })), []);
  assert.deepEqual(types(fixture({ second: null, kills: [kill('claude', 2, 12)] })), []);
});

test('a dodge can finish just before the existing bullets pass, but cannot take credit for new shots', () => {
  const short = { dodgeEnd: 1.1, extraBullets: 3 };
  assert.deepEqual(types(fixture(short)), ['multi-dodge']);
  const mark = analyzeReplay(fixture(short)).marks[0];
  assert.ok(mark.end > short.dodgeEnd);
  assert.deepEqual(types(fixture({ ...short, secondStarts: 1.12 })), []);
  assert.deepEqual(types(fixture({ dodgeEnd: 1.1, second: null, kills: [kill('claude', 2)] })), ['counterkill']);
});

test('kill streaks do not qualify, even under pressure from multiple opponents', () => {
  const kills = [kill('claude', 2, 12), kill('gemini', 3, 13)];
  assert.deepEqual(types(fixture({ second: null, kills })), []);
  assert.deepEqual(types(fixture({ kills })), []);
});

test('four eliminations qualify, while three alone do not', () => {
  const three = [
    kill('claude', 1.5, 21, 'gpt'),
    kill('gemini', 2.5, 22, 'gpt'),
    kill('deepseek', 3.5, 23, 'gpt'),
  ];
  assert.deepEqual(types(fixture({ second: null, kills: three })), []);
  assert.deepEqual(types(fixture({
    second: null,
    kills: [...three.slice(0, 2), kill('gemini', 3.2, 24, 'gpt'), kill('doubao', 3.8, 25, 'gpt')],
  })), []);

  const analyzed = analyzeReplay(fixture({ second: null, kills: [...three, kill('doubao', 3.8, 25, 'gpt')] }));
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['multikill']);
  assert.equal(analyzed.marks[0].start, 1.5);
  assert.equal(analyzed.marks[0].end, 3.8);
  assert.match(analyzed.reason, /GPT 本局击杀 4 个目标/);
});

test('three consecutive kills qualify only when an opponent then kills that tank', () => {
  const streak = [
    kill('claude', 1.2, 21, 'gpt'),
    kill('gemini', 2, 22, 'gpt'),
    kill('deepseek', 2.8, 23, 'gpt'),
  ];
  const fallen = analyzeReplay(fixture({
    second: null,
    kills: [...streak, kill('gpt', 3.6, 25, 'doubao')],
  }));
  assert.deepEqual(fallen.marks.map((mark) => mark.type), ['fallen-streak']);
  assert.equal(fallen.marks[0].start, 1.2);
  assert.equal(fallen.marks[0].end, 3.6);
  assert.match(fallen.reason, /GPT 连续击杀 3 个目标后被豆包反杀/);
  assert.deepEqual(types(fixture({ second: null, kills: streak })), []);
  assert.deepEqual(types(fixture({
    second: null,
    kills: [...streak, kill('gpt', 3.6, 25, 'gpt')],
  })), []);
  assert.deepEqual(types(fixture({
    second: null,
    kills: [
      kill('claude', 1.2, 21, 'gpt'),
      kill('deepseek', 1.8, 22, 'doubao'),
      kill('gemini', 2.4, 23, 'gpt'),
      kill('doubao', 3, 24, 'gpt'),
      kill('gpt', 3.6, 25, 'claude'),
    ],
  })), []);
});

test('only the qualifying counterkill and dodge are marked in a match that also has a kill streak', () => {
  const kills = [kill('claude', 2), kill('gemini', 3, 12)];
  const analyzed = analyzeReplay(fixture({ extraBullets: 3, kills }));
  assert.deepEqual(analyzed.marks.map((mark) => mark.type).sort(), ['counterkill', 'multi-dodge']);
  assert.match(analyzed.reason, /反杀/);
});

test('live game submits one intact replay on results, discarding the skipped in-progress match', (t) => {
  t.mock.method(console, 'info', () => {});
  const submitted = [];
  const game = createGame({ replay: createReplayCapture((packet) => submitted.push(packet), 16) });
  skipToNextGame(game);
  for (const tank of game.world.tanks) tank.alive = tank.id === 'gpt';
  game.stats.kills.push({ time: 0.4, killerId: 'gpt', victimId: 'claude', bounces: 1 });
  tick(game, TICK_DT);
  tick(game, 1);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].replay.gameIndex, 2);
  assert.equal(submitted[0].behavior.winnerId, 'gpt');
  assert.match(submitted[0].replay.report.title, /本局结果：gpt 获胜/);
  assert.match(submitted[0].replay.report.behaviorLine, /前 60%/);
  assert.deepEqual(submitted[0].replay.report.killLogLines, ['0.4秒 gpt 击杀 claude，1 次反弹']);
  assert.equal(submitted[0].replay.resultTitle, submitted[0].replay.report.title);
  assert.equal(replayWorld(submitted[0].replay, 0).tanks.filter((tank) => tank.alive).length, 5);
  assert.equal(replayWorld(submitted[0].replay, 1).tanks.filter((tank) => tank.alive).length, 1);
});

test('the 100th replay stays in its own series when the game automatically rolls over', (t) => {
  t.mock.method(console, 'info', () => {});
  const submitted = [];
  const capture = createReplayCapture((packet) => submitted.push(packet), 16);
  const game = createGame({ replay: capture });
  game.series.gameIndex = SERIES_LENGTH;
  game.series.history = Array.from({ length: SERIES_LENGTH - 1 }, (_, index) => ({ gameIndex: index + 1 }));
  capture.start(game.world, game.series, game.seriesNumber);
  for (const tank of game.world.tanks) tank.alive = tank.id === 'gpt';
  tick(game, TICK_DT);
  tick(game, RESULTS_DWELL_S);
  for (const tank of game.world.tanks) tank.alive = tank.id === 'claude';
  tick(game, TICK_DT);
  assert.deepEqual(submitted.map(({ replay }) => [replay.seriesNumber, replay.gameIndex]), [
    [1, SERIES_LENGTH], [2, 1],
  ]);
});
