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

test('a model-specific counterkill alone no longer qualifies', () => {
  assert.deepEqual(types(fixture({ second: null, kills: [kill('claude', 2)] })), []);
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
  assert.deepEqual(types(fixture({ dodgeEnd: 1.1, second: null, kills: [kill('claude', 2)] })), []);
});

const match = (events, options) => ({ ...fixture(options), events: structuredClone(events) });
const threeLeft = [kill('gpt', 0.3, 1, 'claude'), kill('deepseek', 0.6, 2, 'gemini')];

test('burst merges overlapping windows but preserves separate doubles', () => {
  const run = (...times) => match(times.map((time, i) => kill(tanks[i + 1].id, time)));
  assert.deepEqual(types(run(1, 5)), ['burst']);
  assert.deepEqual(types(run(1, 5.001)), []);
  const [mark] = analyzeReplay(run(1, 4, 9)).marks;
  assert.equal(mark.end, 9);
  assert.equal(analyzeReplay(run(1, 4, 9.001)).marks[0].end, 4);
  assert.deepEqual(types(run(1, 2, 3, 4)), ['burst']);
  assert.deepEqual(types(run(1, 2, 14, 15)), ['burst', 'burst']);
  assert.deepEqual(types(run(1, 9, 17, 25)), []);
  assert.deepEqual(types(match([kill('claude', 1), kill('claude', 2), kill('doubao', 3)])), []);
});

test('clutch needs two distinct threats during final three and a winning finish within eight seconds', () => {
  const game = (end, options) => match([...threeLeft, kill('claude', 2), kill('gemini', end)], options);
  const [mark] = analyzeReplay(game(3)).marks;
  assert.equal(mark.type, 'clutch');
  assert.ok(mark.start > 1 && mark.start < 1.5);
  assert.deepEqual(types(game(9.2)), ['clutch']);
  assert.deepEqual(types(game(9.201)), []);
  assert.deepEqual(types(game(3, { second: 'claude' })), ['burst']);
  assert.deepEqual(types(game(3, { bounce: true })), ['burst']);
  const late = game(3);
  late.events[1].time = 1.5;
  assert.deepEqual(types(late), ['burst']);
  const draw = game(3);
  draw.behavior.winnerId = null;
  assert.deepEqual(types(draw), ['burst']);
});

test('duel requires a tight pass from the last opponent before the winning kill', () => {
  const game = (end, entry = 0.9) => match([...threeLeft, kill('claude', entry, 3, 'claude'), kill('gemini', end)]);
  assert.deepEqual(types(game(3.2)), ['duel']);
  assert.deepEqual(types(game(3.201)), []);
  assert.deepEqual(types(game(2, 1.5)), []);
  const other = game(2);
  other.replay = fixture({ second: 'gpt' }).replay;
  assert.deepEqual(types(other), []);
  const burst = game(2);
  burst.events[2].killerId = 'doubao';
  assert.deepEqual(types(burst), ['duel']);
});

test('trade replaces burst only for a live opponent within two seconds', () => {
  const game = (by, time = 7) => match([kill('claude', 1), kill('gemini', 5), kill('doubao', time, 3, by)]);
  assert.deepEqual(types(game('gpt')), ['trade']);
  assert.match(analyzeReplay(game('gpt')).reason, /豆包.*GPT/);
  assert.deepEqual(types(game('gpt', 7.001)), ['burst']);
  assert.deepEqual(types(game('claude')), ['burst']);
  assert.deepEqual(types(game('doubao')), ['burst']);
});

test('independent dodge survives burst deduplication', () => {
  const packet = match([kill('claude', 10), kill('gemini', 11)], { extraBullets: 3 });
  assert.deepEqual(types(packet), ['burst', 'multi-dodge']);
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
