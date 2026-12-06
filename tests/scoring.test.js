import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  WIN_POINTS,
  DRAW_POINTS,
  SERIES_LENGTH,
  formatPoints,
  createSeriesState,
  decideMatchResult,
  applyMatchResult,
  seriesRangeLabel,
} from '../js/scoring.js';

const IDS = ['gpt', 'claude', 'deepseek', 'doubao', 'gemini'];

test('old-rules constants', () => {
  assert.equal(WIN_POINTS, 1);
  assert.equal(DRAW_POINTS, 0.5);
  assert.equal(SERIES_LENGTH, 100);
});

test('formatPoints shows halves and bare integers', () => {
  assert.equal(formatPoints(0), '0');
  assert.equal(formatPoints(1), '1');
  assert.equal(formatPoints(7.5), '7.5');
  assert.equal(formatPoints(8.5), '8.5');
});

test('createSeriesState starts at game 1 with zero totals', () => {
  const s = createSeriesState(IDS);
  assert.equal(s.seriesLength, 100);
  assert.equal(s.gameIndex, 1);
  assert.deepEqual(s.totals, { gpt: 0, claude: 0, deepseek: 0, doubao: 0, gemini: 0 });
  assert.deepEqual(s.history, []);
});

test('a unique survivor wins 1 point', () => {
  const result = decideMatchResult(['gpt'], []);
  assert.deepEqual(result, { type: 'win', winnerId: 'gpt', drawIds: [] });
  const s = createSeriesState(IDS);
  applyMatchResult(s, result);
  assert.equal(s.totals.gpt, 1);
  assert.equal(s.totals.claude, 0);
  assert.equal(s.gameIndex, 2);
  assert.equal(s.history[0].points.gpt, 1);
});

test('time-cap with 2+ alive is a 0.5 draw among the remaining tanks', () => {
  const result = decideMatchResult(['gpt', 'claude', 'gemini'], []);
  assert.equal(result.type, 'draw');
  assert.equal(result.winnerId, null);
  assert.deepEqual(result.drawIds, ['gpt', 'claude', 'gemini']);
  const s = createSeriesState(IDS);
  applyMatchResult(s, result);
  assert.equal(s.totals.gpt, 0.5);
  assert.equal(s.totals.claude, 0.5);
  assert.equal(s.totals.gemini, 0.5);
  assert.equal(s.totals.deepseek, 0);
  assert.equal(formatPoints(s.totals.gpt), '0.5');
});

test('last two tanks eliminated on the same tick draw 0.5 each', () => {
  const result = decideMatchResult([], ['gpt', 'deepseek']);
  assert.equal(result.type, 'draw');
  assert.deepEqual(result.drawIds, ['gpt', 'deepseek']);
  const s = createSeriesState(IDS);
  applyMatchResult(s, result);
  assert.equal(s.totals.gpt, 0.5);
  assert.equal(s.totals.deepseek, 0.5);
  assert.equal(s.totals.claude, 0);
});

test('series stays at game 100 after the final result and range labels follow 1-N', () => {
  const s = createSeriesState(IDS);
  s.gameIndex = SERIES_LENGTH;
  applyMatchResult(s, { type: 'win', winnerId: 'gpt', drawIds: [] });
  assert.equal(s.gameIndex, SERIES_LENGTH);
  assert.equal(s.totals.gpt, 1);
  assert.equal(seriesRangeLabel(20, 'playing'), 'FFA GAMES 1-20');
  assert.equal(seriesRangeLabel(20, 'results'), 'FFA GAMES 1-20');
  assert.equal(seriesRangeLabel(SERIES_LENGTH, 'series_over'), 'FFA GAMES 1-100');
});
