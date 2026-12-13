import test from 'node:test';
import assert from 'node:assert/strict';
import { createScript } from '../js/scripts/gpt.js';

test('GPT pursues a visible midrange opponent after opening protection', () => {
  const self = { id: 'gpt', alive: true, x: 300, y: 350, heading: 0, turret: 0, cooldown: 0 };
  const tanks = [self, { ...self, id: 'other', x: 610 }];
  const script = createScript(self);
  const frame = time => script.update({ self, tanks, time, map: { walls: [] }, bullets: [] });
  assert.equal(frame(0).fire, false);
  assert.equal(frame(0.16).mode, 'chase');
});
