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
  segment = 'dodged', dodgeEnd = 1.4, secondStarts = 1,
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

test('multi-bullet dodge counts real distinct enemy passes, not own or obstructed trajectories', () => {
  const analyzed = analyzeReplay(fixture());
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['multi-dodge']);
  assert.ok(analyzed.marks[0].end > analyzed.marks[0].start);
  assert.match(analyzed.reason, /豆包.*2 发/);
  assert.equal(analyzed.tanks.doubao.shots, 1);
  assert.deepEqual(types(fixture({ second: 'doubao' })), []);
  assert.deepEqual(types(fixture({ bounce: true })), []);
  assert.deepEqual(types(fixture({ death: true })), []);
  assert.deepEqual(types(fixture({ segment: 'interrupted' })), []);
});

test('underdog counterkill requires a close pass from that opponent and a newly fired shot', () => {
  assert.deepEqual(types(fixture({ second: null, kills: [kill('claude', 2)] })), ['counterkill']);
  assert.deepEqual(types(fixture({ second: null, shot: 0.8, kills: [kill('claude', 2)] })), []);
  assert.deepEqual(types(fixture({ second: null, kills: [kill('gpt', 2)] })), []);
  assert.deepEqual(types(fixture({ second: null, kills: [kill('claude', 2, 12)] })), []);
});

test('a dodge can finish just before the existing bullets pass, but cannot take credit for new shots', () => {
  const short = { dodgeEnd: 1.1 };
  assert.deepEqual(types(fixture(short)), ['multi-dodge']);
  const mark = analyzeReplay(fixture(short)).marks[0];
  assert.ok(mark.end > short.dodgeEnd);
  assert.deepEqual(types(fixture({ ...short, secondStarts: 1.12 })), []);
  assert.deepEqual(types(fixture({ ...short, second: null, kills: [kill('claude', 2)] })), ['counterkill']);
});

test('distinct opponent kills form a streak; overlapping threat sources distinguish one-v-many', () => {
  const kills = [kill('claude', 2), kill('gemini', 3, 12)];
  assert.deepEqual(types(fixture({ second: null, kills })), ['counterkill', 'streak']);
  assert.deepEqual(types(fixture({ kills })), ['counterkill', 'multi-dodge', 'outnumbered']);
  const many = analyzeReplay(fixture({ kills })).marks.find((mark) => mark.type === 'outnumbered');
  assert.ok(many.start < kills[0].time, 'the marker includes the incoming threat, not just the first kill');
  assert.deepEqual(types(fixture({ second: null, kills: [kill('doubao', 2), kill('gemini', 3, 12)] })), []);
});

test('live game submits one intact replay on results, discarding the skipped in-progress match', (t) => {
  t.mock.method(console, 'info', () => {});
  const submitted = [];
  const game = createGame({ replay: createReplayCapture((packet) => submitted.push(packet), 16) });
  skipToNextGame(game);
  for (const tank of game.world.tanks) tank.alive = tank.id === 'gpt';
  tick(game, TICK_DT);
  tick(game, 1);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].replay.gameIndex, 2);
  assert.equal(submitted[0].behavior.winnerId, 'gpt');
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
