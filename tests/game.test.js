import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TICK_DT, MATCH_TIME_CAP } from '../js/physics.js';
import { SERIES_LENGTH } from '../js/scoring.js';
import {
  RESULTS_DWELL_S,
  createGame,
  startSeries,
  pause,
  resume,
  setSpeed,
  skipToNextGame,
  tick,
  getSnapshot,
} from '../js/game.js';

function places(game) {
  return getSnapshot(game).world.tanks.map((tank) => `${tank.id}:${Math.round(tank.x)},${Math.round(tank.y)}`).join('|');
}

test('each new match, skip, and series restart rolls a different spawn set', () => {
  const first = createGame();
  const second = createGame();
  assert.notEqual(places(first), places(second));
  const beforeSkip = places(first);
  skipToNextGame(first);
  assert.notEqual(places(first), beforeSkip);
  const beforeSeries = places(first);
  startSeries(first);
  assert.notEqual(places(first), beforeSeries);
  assert.equal(getSnapshot(first).series.gameIndex, 1);
});

test('createGame starts a fresh series at game 1, unpaused, 1x', () => {
  const game = createGame();
  const snap = getSnapshot(game);
  assert.equal(snap.series.gameIndex, 1);
  assert.equal(snap.series.seriesLength, 100);
  assert.equal(snap.series.totals.gpt, 0);
  assert.equal(snap.match.status, 'playing');
  assert.equal(snap.paused, false);
  assert.equal(snap.speed, 1);
  assert.equal(snap.world.tanks.length, 5);
  assert.ok(snap.world.walls.length >= 26);
});

test('pause freezes the match clock', () => {
  const game = createGame();
  pause(game);
  tick(game, 1);
  assert.equal(getSnapshot(game).world.time, 0);
  resume(game);
  tick(game, TICK_DT);
  assert.ok(getSnapshot(game).world.time > 0);
});

test('setSpeed only accepts 1, 2, 4 and scales playing time', () => {
  const game = createGame();
  setSpeed(game, 3);
  assert.equal(getSnapshot(game).speed, 1);
  setSpeed(game, 4);
  assert.equal(getSnapshot(game).speed, 4);
  tick(game, TICK_DT);
  assert.ok(Math.abs(getSnapshot(game).world.time - 4 * TICK_DT) < 1e-9);
});

test('a one-tank leftover ends the match as a win and awards 1 point after ticks', () => {
  const game = createGame();
  const snap0 = getSnapshot(game);
  for (const t of snap0.world.tanks) {
    if (t.id !== 'gpt') t.alive = false;
  }
  tick(game, TICK_DT);
  const snap = getSnapshot(game);
  assert.equal(snap.match.status, 'results');
  assert.equal(snap.results.winnerId, 'gpt');
  assert.match(snap.results.title, /本局结果：gpt 获胜/);
  assert.equal(snap.series.totals.gpt, 1);
  assert.equal(snap.match.matchPoints.gpt, 1);
  assert.equal(snap.match.pointFlash.gpt, 1);
  assert.equal(snap.series.gameIndex, 1);
});

test('results dwell uses wall-clock seconds then starts the next game', () => {
  const game = createGame();
  for (const t of getSnapshot(game).world.tanks) {
    if (t.id !== 'gpt') t.alive = false;
  }
  tick(game, TICK_DT);
  assert.equal(RESULTS_DWELL_S, 3);
  setSpeed(game, 4);
  tick(game, 2.9);
  assert.equal(getSnapshot(game).match.status, 'results');
  tick(game, 0.2);
  const snap = getSnapshot(game);
  assert.equal(snap.match.status, 'playing');
  assert.equal(snap.series.gameIndex, 2);
  assert.ok(snap.world.time < 0.001);
});

test('skip during play awards no points and advances the index', () => {
  const game = createGame();
  skipToNextGame(game);
  const snap = getSnapshot(game);
  assert.equal(snap.series.gameIndex, 2);
  assert.equal(snap.series.totals.gpt, 0);
  assert.equal(snap.match.status, 'playing');
});

test('series kills add up across finished matches and clear when the series restarts', () => {
  const game = createGame();
  game.world.tanks.find((tank) => tank.id === 'gpt').kills = 2;
  for (const tank of game.world.tanks) {
    if (tank.id !== 'gpt') tank.alive = false;
  }
  tick(game, TICK_DT);
  assert.equal(getSnapshot(game).series.kills.gpt, 2);
  assert.equal(getSnapshot(game).match.kills.gpt, 2);
  tick(game, RESULTS_DWELL_S);
  const next = getSnapshot(game);
  assert.equal(next.match.status, 'playing');
  assert.equal(next.series.gameIndex, 2);
  assert.equal(next.series.kills.gpt, 2);
  assert.equal(next.match.kills.gpt, 0);
  startSeries(game);
  assert.equal(getSnapshot(game).series.kills.gpt, 0);
});

test('the final result starts the next series after the results dwell', () => {
  const game = createGame();
  game.series.gameIndex = SERIES_LENGTH;
  game.series.totals.claude = 3;
  game.series.kills.claude = 7;
  game.series.history = Array.from({ length: SERIES_LENGTH - 1 }, (_, index) => ({ gameIndex: index + 1 }));
  for (const tank of game.world.tanks) {
    if (tank.id !== 'gpt') tank.alive = false;
  }
  tick(game, TICK_DT);
  assert.equal(getSnapshot(game).match.status, 'results');
  assert.equal(getSnapshot(game).series.totals.gpt, 1);
  assert.equal(getSnapshot(game).series.kills.claude, 7);
  tick(game, RESULTS_DWELL_S);
  const snap = getSnapshot(game);
  assert.equal(snap.match.status, 'playing');
  assert.equal(snap.series.gameIndex, 1);
  assert.equal(snap.series.totals.gpt, 0);
  assert.equal(snap.series.totals.claude, 0);
  assert.equal(snap.series.kills.claude, 0);
});

test('startSeries resets totals back to game 1', () => {
  const game = createGame();
  skipToNextGame(game);
  for (const t of getSnapshot(game).world.tanks) {
    if (t.id !== 'claude') t.alive = false;
  }
  tick(game, TICK_DT);
  assert.equal(getSnapshot(game).series.totals.claude, 1);
  startSeries(game);
  const snap = getSnapshot(game);
  assert.equal(snap.series.gameIndex, 1);
  assert.equal(snap.series.totals.claude, 0);
  assert.equal(snap.match.status, 'playing');
});

test('a finished match appends one behavior record and logs it', () => {
  const game = createGame();
  const lines = [];
  const original = console.info;
  console.info = (...args) => {
    lines.push(args.map((part) => String(part)).join(' '));
  };
  try {
    for (const tank of getSnapshot(game).world.tanks) {
      if (tank.id !== 'gpt') tank.alive = false;
    }
    tick(game, TICK_DT);
    assert.equal(game.behaviorLog.length, 1);
    const record = game.behaviorLog[0];
    assert.equal(record.gameIndex, 1);
    assert.equal(record.outcome, 'win');
    assert.equal(record.winnerId, 'gpt');
    assert.equal(record.tanks.gpt.alive, true);
    assert.equal(record.tanks.claude.alive, false);
    assert.equal(record.tanks.claude.death, null);
    assert.ok(record.tanks.gpt.modes.hold + record.tanks.gpt.modes.route
      + record.tanks.gpt.modes.kite + record.tanks.gpt.modes.chase
      + record.tanks.gpt.modes.dodge > 0);
    assert.deepEqual(lines, [`BEHAVIOR ${JSON.stringify(record)}`]);
    startSeries(game);
    assert.deepEqual(game.behaviorLog, []);
  } finally {
    console.info = original;
  }
});

test('time cap with several tanks alive is a draw worth 0.5 each', () => {
  const game = createGame();
  const world = getSnapshot(game).world;
  world.time = MATCH_TIME_CAP;
  tick(game, TICK_DT);
  const snap = getSnapshot(game);
  assert.equal(snap.match.status, 'results');
  assert.equal(snap.results.winnerId, null);
  assert.match(snap.results.title, /平局/);
  const awarded = Object.values(snap.series.totals).filter((v) => v === 0.5);
  assert.ok(awarded.length >= 2);
});
