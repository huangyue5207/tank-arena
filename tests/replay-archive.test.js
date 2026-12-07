import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReplayArchive } from '../js/replay-archive.js';

function fakeWorker() {
  const handlers = {};
  return {
    messages: [],
    addEventListener(type, handler) { handlers[type] = handler; },
    postMessage(data, transfer) { this.messages.push({ data, transfer }); },
    reply(data) { return handlers.message({ data }); },
    terminate() {},
  };
}

test('archive transfers frame buffers, saves every qualifying match, and ignores duplicate and rejected replies', async () => {
  const worker = fakeWorker();
  const saved = [];
  const reported = [];
  let nextId = 0;
  const archive = createReplayArchive({
    store: { async save(details, replay) { saved.push({ details, replay }); } },
    makeWorker: () => worker,
    makeId: () => `match-${++nextId}`,
    onSaved: (details) => reported.push(details),
  });
  const replay = {
    frames: new Float32Array(2), offsets: new Uint32Array(1), duration: 90, seriesNumber: 1, gameIndex: 5,
    resultTitle: 'Claude 获胜',
  };
  for (let i = 0; i < 8; i += 1) archive.submit({ replay });
  assert.equal(worker.messages.length, 8);
  assert.deepEqual(worker.messages[0].transfer, [replay.frames.buffer, replay.offsets.buffer]);
  const analysis = { marks: [{ start: 17, end: 18 }], reason: '精彩', tanks: { claude: { kills: 4 } } };
  for (let i = 1; i < 8; i += 1) await worker.reply({ id: `match-${i}`, analysis, replay });
  await worker.reply({ id: 'match-8', analysis: { marks: [], reason: '' }, replay: null });
  await worker.reply({ id: 'match-1', analysis, replay });
  assert.equal(saved.length, 7);
  assert.deepEqual(reported, saved.map(({ details }) => details));
  assert.equal(saved[0].details.reason, analysis.reason);
  assert.deepEqual(saved[0].details.marks, analysis.marks);
  assert.deepEqual(saved[0].details.tanks, analysis.tanks);
});

test('failed storage never reports a saved replay', async () => {
  const worker = fakeWorker();
  const feedback = [];
  const errors = [];
  const archive = createReplayArchive({
    store: { async save() { throw new DOMException('full', 'QuotaExceededError'); } },
    makeWorker: () => worker,
    makeId: () => 'one',
    onSaved: (details) => feedback.push(details),
    onError: (message) => errors.push(message),
  });
  const replay = { frames: new Float32Array(1), offsets: new Uint32Array(1) };
  archive.submit({ replay });
  await worker.reply({ id: 'one', analysis: { marks: [{}] }, replay });
  assert.deepEqual(feedback, []);
  assert.match(errors[0], /存储空间不足/);
});
