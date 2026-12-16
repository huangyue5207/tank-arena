import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { replayWorld } from '../js/replay.js';
import { parseActionPlan, playActionPlan } from '../js/scenario.js';
import { callChatModel, directScenario } from '../js/scenario-director.js';

const expectKill = { kills: [{ killerId: 'gpt', victimId: 'claude' }], alive: ['gpt'], dead: ['claude'] };

function shotPlan(heading) {
  return {
    duration: 2.4,
    tanks: [
      { id: 'gpt', x: 200, y: 110, heading, turret: heading },
      { id: 'claude', x: 560, y: 110, heading: Math.PI },
    ],
    cues: [{ tank: 'gpt', start: 0, end: 0.2, fire: true }],
    expect: expectKill,
  };
}

test('invalid action plans are rejected before playback', () => {
  assert.throws(() => parseActionPlan('不是计划'), /JSON/);
  assert.throws(() => parseActionPlan({ duration: 2, tanks: [{ id: 'nobody', x: 100, y: 100 }] }), /未知坦克/);
  assert.throws(() => parseActionPlan({ duration: 2, tanks: [{ id: 'gpt', x: 100, y: 110, heading: 0 }] }), /预期/);
});

test('a later cue overrides an earlier one and a fired shot can kill', () => {
  const moved = playActionPlan({
    duration: 0.4,
    tanks: [{ id: 'gpt', x: 400, y: 300, heading: 0 }],
    cues: [
      { tank: 'gpt', start: 0, end: 1, throttle: 0 },
      { tank: 'gpt', start: 0, end: 1, throttle: 1 },
    ],
    expect: { moved: ['gpt'] },
  });
  assert.equal(moved.ok, true);
  assert.ok(replayWorld(moved.replay, moved.replay.duration).tanks[0].x > 430);

  const shot = playActionPlan(shotPlan(0));
  assert.equal(shot.ok, true);
  assert.equal(shot.events.some((event) => event.type === 'kill' && event.killerId === 'gpt' && event.victimId === 'claude'), true);
  const ending = replayWorld(shot.replay, shot.replay.duration);
  assert.equal(ending.tanks.find((tank) => tank.id === 'claude').alive, false);
  assert.equal(shot.replay.version, 1);
});

test('a missed expectation is sent back once with the actual trajectory', async () => {
  const replies = [JSON.stringify(shotPlan(Math.PI)), JSON.stringify(shotPlan(0))];
  const prompts = [];
  const result = await directScenario('GPT 向右击倒 Claude', async (messages) => {
    prompts.push(messages.map((message) => message.content).join('\n'));
    return replies.shift();
  });
  assert.equal(result.ok, true);
  assert.equal(result.retried, true);
  assert.match(prompts[1], /实际轨迹/);
  assert.match(prompts[1], /claude/);
  assert.equal(replies.length, 0);
});

test('an unusable model reply is rejected without a retry', async () => {
  let calls = 0;
  const result = await directScenario('来一段追击', async () => {
    calls += 1;
    return '请看我的解释';
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /JSON/);
  assert.equal(calls, 1);
});

test('the model client posts the description and reads the completion', async () => {
  let seen;
  const text = await callChatModel({
    baseUrl: 'https://example.test/v1/',
    apiKey: 'secret',
    model: 'demo',
    messages: [{ role: 'user', content: '冲出死角' }],
    fetchImpl: async (url, options) => {
      seen = { url, body: JSON.parse(options.body), authorization: options.headers.authorization };
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"duration":1}' } }] }) };
    },
  });
  assert.equal(text, '{"duration":1}');
  assert.equal(seen.url, 'https://example.test/v1/chat/completions');
  assert.equal(seen.authorization, 'Bearer secret');
  assert.equal(seen.body.model, 'demo');
  assert.equal(seen.body.messages[0].content, '冲出死角');
});

test('the live page has no scenario entry', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /scenario\.html/);
  assert.doesNotMatch(html, /剧本/);
  assert.doesNotMatch(main, /scenario/);
});
