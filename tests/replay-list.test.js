import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterHighlightMarks, highlightLabel, highlightTypeChoices, listHighlightLines } from '../js/replay-video.js';

test('the replay list keeps every highlight in one match', () => {
  const lines = listHighlightLines({
    reason: '只保留总理由',
    marks: [
      { type: 'multi-dodge', start: 1.5, reason: '豆包一次走位躲过 5 发来弹，其中至少一发擦身而过。' },
      { type: 'counterkill', start: 4.2, reason: '豆包擦身躲过 GPT 的来弹，随后开火反杀。' },
      { type: 'multikill', start: 12, reason: '豆包本局击杀 3 个目标。' },
    ],
  });
  assert.deepEqual(lines, [
    { time: '0:01.5', label: '精彩走位', reason: '豆包一次走位躲过 5 发来弹，其中至少一发擦身而过。' },
    { time: '0:04.2', label: '极限反杀', reason: '豆包擦身躲过 GPT 的来弹，随后开火反杀。' },
    { time: '0:12.0', label: '多目标击杀', reason: '豆包本局击杀 3 个目标。' },
  ]);
});

test('new highlight types use their own labels and reasons', () => {
  const lines = listHighlightLines({
    marks: [
      { type: 'needle', start: 1, reason: '豆包在 0.35 秒内从两发敌弹之间穿过，随后继续存活。' },
      { type: 'bank-shot', start: 2, reason: 'GPT 隔墙开火，子弹反弹 2 次后淘汰 Claude。' },
      { type: 'dead-end', start: 3, reason: 'Claude 在只有一个出口的死角躲过两个方向的来弹，随后冲出出口并脱险。' },
    ],
  });
  assert.deepEqual(lines.map((line) => line.label), ['穿针引线', '隔墙神球', '死角逃生']);
  assert.deepEqual(lines.map((line) => line.time), ['0:01.0', '0:02.0', '0:03.0']);
  assert.equal(highlightLabel('unknown'), '精彩时刻');
});

test('highlight filters keep the original segment and combine type with model', () => {
  const details = {
    marks: [
      { type: 'needle', tank: 'doubao', start: 1, reason: '豆包穿过弹幕。' },
      { type: 'bank-shot', tank: 'gpt', start: 4, reason: 'GPT 隔墙命中。' },
      { type: 'needle', tank: 'gpt', start: 9, reason: 'GPT 穿过弹幕。' },
    ],
  };
  assert.deepEqual(filterHighlightMarks(details, {}).map(({ index }) => index), [0, 1, 2]);
  assert.deepEqual(filterHighlightMarks(details, { type: 'needle', tank: 'gpt' }), [
    { mark: details.marks[2], index: 2 },
  ]);
  assert.deepEqual(filterHighlightMarks(details, { tank: 'claude' }), []);
  assert.deepEqual(filterHighlightMarks({ marks: [{ type: 'needle', start: 1 }] }, { tank: 'gpt' }), []);
});

test('type choices keep the current rules and add only legacy types that were saved', () => {
  assert.deepEqual(highlightTypeChoices([]).map((choice) => choice.label), [
    '精彩走位', '绝境翻盘', '穿针引线', '隔墙神球', '死角逃生',
  ]);
  const choices = highlightTypeChoices([{ marks: [{ type: 'burst' }, { type: 'needle' }] }]);
  assert.deepEqual(choices.map((choice) => choice.id), [
    'multi-dodge', 'clutch', 'needle', 'bank-shot', 'dead-end', 'burst',
  ]);
});

test('old saved highlight types keep their historical labels', () => {
  const old = ['burst', 'clutch', 'duel', 'trade', 'multi-dodge', 'counterkill', 'multikill', 'fallen-streak', 'streak', 'outnumbered'];
  assert.deepEqual(old.map(highlightLabel), [
    '连续爆发', '绝境翻盘', '极限决胜', '意外反转', '精彩走位',
    '极限反杀', '多目标击杀', '连杀被反杀', '连续击杀', '一打多',
  ]);
});
