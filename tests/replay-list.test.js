import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listHighlightLines } from '../js/replay-video.js';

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
