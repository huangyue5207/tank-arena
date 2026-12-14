import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, RESULTS_DWELL_S, skipToNextGame, tick } from '../js/game.js';
import { getWalls } from '../js/map.js';
import { TICK_DT } from '../js/physics.js';
import { SERIES_LENGTH } from '../js/scoring.js';
import { analyzeReplay, bankShotPath, createReplayCapture, frameAt, replayWorld } from '../js/replay.js';

const tanks = ['doubao', 'claude', 'gemini', 'gpt', 'deepseek'].map((id) => ({
  id, name: id, color: '#333', x: 0, y: 0, heading: 0, turret: 0, alive: true, kills: 0,
}));

function fixture({
  second = 'gemini', death = false, bounce = false, shot = 1.6, kills = [],
  segment = 'dodged', dodgeEnd = 1.4, secondStarts = 1, extraBullets = 0,
  walls = [], firstPass = 1.18, secondPass = 1.2, bulletsFrom = 1, bulletsTo = 1.5,
  frames = 240,
} = {}) {
  let packet;
  const capture = createReplayCapture((value) => { packet = value; }, 16);
  const world = { time: 0, tanks: tanks.map((t) => ({ ...t })), bullets: [], walls };
  capture.start(world, { gameIndex: 24, totals: { doubao: 1 } }, 2);
  for (let i = 1; i <= frames; i += 1) {
    const time = i / 60;
    world.time = time;
    world.tanks[0].y = Math.min(20, Math.max(0, (time - 1) * (dodgeEnd < 1.2 ? 250 : 125)));
    world.tanks[0].alive = !death || time < 1.3;
    world.bullets = time >= bulletsFrom && time < bulletsTo ? [
      { id: 1, ownerId: 'claude', x: (time - firstPass) * 180, y: 0, bounces: 0, alive: true },
      ...(second && time >= secondStarts ? [{
        id: 2, ownerId: second, x: (time - secondPass) * 180, y: 0, alive: true,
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
    duration: frames / 60, winnerId: 'doubao', outcome: 'win', tanks: { doubao: { alive: !death, shots: 1 } },
    dodges: [{ tank: 'doubao', t0: 1, t1: dodgeEnd, outcome: segment }],
  }, '豆包获胜', { doubao: 2 });
  return packet;
}

const kill = (victimId, time, bulletId = 11, killerId = 'doubao') => (
  { type: 'kill', time, victimId, killerId, bulletId, bounces: 0 }
);
const types = (packet) => analyzeReplay(packet).marks.map((mark) => mark.type).sort();

function baseTanks(overrides = {}) {
  return [
    { id: 'doubao', x: 100, y: 300 },
    { id: 'claude', x: 1050, y: 100 },
    { id: 'gemini', x: 1050, y: 620 },
    { id: 'gpt', x: 900, y: 100 },
    { id: 'deepseek', x: 900, y: 620 },
  ].map((tank) => ({
    name: tank.id, color: '#333', heading: 0, turret: 0, alive: true, kills: 0,
    ...tank, ...(overrides[tank.id] ?? {}),
  }));
}

function packetOf({
  tanks: starterTanks = baseTanks(), walls = [], duration = 4,
  behavior = { winnerId: null, tanks: {}, dodges: [] }, frame = () => [],
} = {}) {
  let packet;
  const capture = createReplayCapture((value) => { packet = value; }, 16);
  const world = { time: 0, tanks: starterTanks.map((tank) => ({ ...tank })), bullets: [], walls };
  capture.start(world, { gameIndex: 1, totals: {} }, 1);
  for (let i = 1; i <= Math.round(duration * 60); i += 1) {
    const time = i / 60;
    world.time = time;
    capture.frame(world, frame(world, time, i) ?? []);
  }
  capture.finish(behavior, '测试结果', {});
  return packet;
}

const bullet = (id, ownerId, x, y, bounces = 0) => ({ id, ownerId, x, y, bounces, alive: true });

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

test('burst, duel and trade no longer qualify for new games', () => {
  const run = (...times) => match(times.map((time, i) => kill(tanks[i + 1].id, time)));
  assert.deepEqual(types(run(1, 5)), []);
  assert.deepEqual(types(run(1, 5.001)), []);
  assert.deepEqual(types(run(1, 4, 9)), []);
  assert.deepEqual(types(run(1, 2, 3, 4)), []);
  assert.deepEqual(types(match([kill('claude', 1), kill('gemini', 5), kill('doubao', 7, 3, 'gpt')])), []);
  assert.deepEqual(types(match([...threeLeft, kill('claude', 0.9, 3, 'claude'), kill('gemini', 3)])), []);
});

test('clutch uses per-frame relative threats from two opponents in the final three', () => {
  const game = (end, options = {}) => match(
    [...threeLeft, kill('claude', 2), kill('gemini', end)],
    { frames: Math.ceil(end * 60), ...options },
  );
  const [mark] = analyzeReplay(game(3)).marks;
  assert.equal(mark.type, 'clutch');
  assert.ok(mark.start > 1 && mark.start < 1.5);
  assert.match(mark.reason, /豆包.*Claude.*Gemini/);
  assert.deepEqual(types(game(3, { second: 'claude' })), []);
  assert.deepEqual(types(game(3, { bounce: true })), []);
  const late = game(3);
  late.events[1].time = 1.5;
  assert.deepEqual(types(late), []);
  const draw = game(3);
  draw.behavior.winnerId = null;
  assert.deepEqual(types(draw), []);
});

function clutchPacket({
  pincerTimes = [1, 1.2], previous = 2, end = 3, owners = ['claude', 'gemini'],
  gaps = [20, 20], walls = [], duration,
} = {}) {
  const entries = pincerTimes.map((pass, index) => ({ id: index + 1, owner: owners[index], pass, gap: gaps[index] }));
  return packetOf({
    walls,
    duration: duration ?? Math.max(4, end + 0.5),
    behavior: { winnerId: 'doubao', tanks: {}, dodges: [] },
    frame(world, time, i) {
      world.bullets = [];
      for (const entry of entries) {
        if (Math.abs(time - entry.pass) > 0.4) continue;
        world.bullets.push(bullet(entry.id, entry.owner, 100 + 180 * (time - entry.pass), 300 - entry.gap));
      }
      const events = [];
      if (i === Math.round(0.3 * 60)) events.push(kill('gpt', 0.3, 1, 'claude'));
      if (i === Math.round(0.6 * 60)) events.push(kill('deepseek', 0.6, 2, 'gemini'));
      if (i === Math.round(previous * 60)) events.push(kill('claude', previous));
      if (i === Math.round(end * 60)) events.push(kill('gemini', end));
      return events;
    },
  });
}

test('clutch pincer and finish thresholds start at three and ten seconds', () => {
  assert.deepEqual(types(clutchPacket({ pincerTimes: [1, 4], previous: 5, end: 6 })), ['clutch']);
  assert.deepEqual(types(clutchPacket({ pincerTimes: [1, 4.0167], previous: 5, end: 6 })), []);
  assert.deepEqual(types(clutchPacket({ pincerTimes: [1, 1.2], previous: 2, end: 11.2 })), ['clutch']);
  assert.deepEqual(types(clutchPacket({ pincerTimes: [1, 1.2], previous: 2, end: 11.2167 })), []);
  assert.deepEqual(types(clutchPacket({ gaps: [50, 20] })), []);
  assert.deepEqual(types(clutchPacket({ owners: ['claude', 'claude'] })), []);
  assert.deepEqual(types(clutchPacket({
    walls: [{ x1: 0, y1: 290, x2: 400, y2: 290 }],
  })), []);
});

test('clutch requires the winner to eliminate both final opponents', () => {
  const packet = clutchPacket();
  const events = packet.events.map((event) => event.type === 'kill' && event.victimId === 'claude'
    ? { ...event, killerId: 'gemini' } : event);
  assert.deepEqual(types({ ...packet, events }), []);
});

function needlePacket({
  firstPass = 1.1, secondPass = 1.25, moving = true, secondY = 318, wallBetween = false,
  secondId = 2, owners = ['claude', 'gemini'], activeWindow = 0.4, deathAt = null,
  duration,
} = {}) {
  return packetOf({
    walls: wallBetween ? [{ x1: 0, y1: 291, x2: 600, y2: 291 }] : [],
    duration: duration ?? Math.max(3, secondPass + 2),
    behavior: { winnerId: null, tanks: {}, dodges: [] },
    frame(world, time) {
      const tank = world.tanks[0];
      tank.y = 300;
      tank.x = moving ? 100 * time : 100;
      world.bullets = [];
      const add = (id, ownerId, pass, y) => {
        if (Math.abs(time - pass) > activeWindow) return;
        const baseX = moving ? 100 * pass : 100;
        world.bullets.push(bullet(id, ownerId, baseX + 180 * (time - pass), y));
      };
      add(1, owners[0], firstPass, 282);
      add(secondId, owners[1], secondPass, secondY);
      if (deathAt != null && Math.abs(time - deathAt) < 1e-9) {
        return [kill('doubao', deathAt, 99, 'gpt')];
      }
      return [];
    },
  });
}

test('needle requires two enemy bullets passing opposite sides of a moving path', () => {
  const analyzed = analyzeReplay(needlePacket());
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['needle']);
  const [mark] = analyzed.marks;
  assert.ok(Math.abs(mark.start - 1.1) < 0.02);
  assert.ok(Math.abs(mark.end - 1.25) < 0.02);
  assert.match(mark.reason, /豆包.*0\.35/);
  assert.deepEqual(types(needlePacket({ secondY: 282 })), []);
  assert.deepEqual(types(needlePacket({ secondY: 328 })), []);
  assert.deepEqual(types(needlePacket({ moving: false })), []);
  assert.deepEqual(types(needlePacket({ wallBetween: true })), []);
  assert.deepEqual(types(needlePacket({ secondY: 380 })), []);
  assert.deepEqual(types(needlePacket({ secondId: 1, activeWindow: 0.05, secondPass: 1.3 })), []);
});

test('needle enforces its time window and one-second survival', () => {
  assert.deepEqual(types(needlePacket({ firstPass: 1.1, secondPass: 1.45 })), ['needle']);
  assert.deepEqual(types(needlePacket({ firstPass: 1.1, secondPass: 1.46 })), []);
  assert.deepEqual(types(needlePacket({ firstPass: 1.1, secondPass: 1.25, deathAt: 2.25 })), ['needle']);
  assert.deepEqual(types(needlePacket({ firstPass: 1.1, secondPass: 1.25, deathAt: 2.15 })), []);
});

function bankPacket({
  blocked = true, bounces = 2, bulletId = 10, fireId = bulletId, fireTank = 'doubao',
  fireTime = 1, killTime = 2, duration,
} = {}) {
  return packetOf({
    tanks: baseTanks({ claude: { x: 300, y: 300 } }),
    walls: blocked ? [{ x1: 200, y1: 250, x2: 200, y2: 350 }] : [],
    duration: duration ?? Math.max(3, killTime + 0.5),
    frame(world, time) {
      world.bullets = [];
      if (time >= fireTime && time < killTime) {
        const progress = (time - fireTime) / Math.max(0.001, killTime - fireTime);
        world.bullets.push(bullet(bulletId, 'doubao', 500, 500, Math.min(bounces, Math.floor(progress * (bounces + 1)))));
      }
      const events = [];
      if (Math.abs(time - fireTime) < 1e-9) events.push({ type: 'fire', time: fireTime, bulletId: fireId, tankId: fireTank });
      if (Math.abs(time - killTime) < 1e-9) {
        events.push({ type: 'kill', time: killTime, killerId: 'doubao', victimId: 'claude', bulletId, bounces });
      }
      return events;
    },
  });
}

test('bank shot needs a wall-blocked firing line and two bounces by the same bullet', () => {
  const analyzed = analyzeReplay(bankPacket());
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['bank-shot']);
  const [mark] = analyzed.marks;
  assert.equal(mark.start, 1);
  assert.equal(mark.end, 2);
  assert.match(mark.reason, /隔墙开火.*反弹 2 次.*Claude/);
  assert.deepEqual(types(bankPacket({ blocked: false })), []);
  assert.deepEqual(types(bankPacket({ bounces: 1 })), []);
  assert.deepEqual(types(bankPacket({ fireId: 11 })), []);
  assert.deepEqual(types(bankPacket({ fireTank: 'claude' })), []);
});

test('bank shot marks keep the bullet id and expose its bounce path, including old marks', () => {
  const packet = bankPacket();
  const [mark] = analyzeReplay(packet).marks;
  assert.equal(mark.bulletId, 10);
  const path = bankShotPath(packet.replay, mark);
  assert.equal(path.bulletId, 10);
  assert.ok(path.points.length >= 2);
  assert.ok(path.points.every((point) => point.time >= mark.start - 0.06 && point.time <= mark.end + 0.06));
  assert.ok(path.points.some((point) => point.bounces >= 2));
  const legacy = { ...mark };
  delete legacy.bulletId;
  const inferred = bankShotPath(packet.replay, legacy);
  assert.equal(inferred.bulletId, 10);
  assert.ok(inferred.points.length >= 2);
});

test('bank shots prefer the more compact trajectory for the match summary and keep independent shots', () => {
  const packet = packetOf({
    tanks: baseTanks({ claude: { x: 300, y: 300 }, gemini: { x: 300, y: 400 } }),
    walls: [{ x1: 200, y1: 250, x2: 200, y2: 450 }],
    duration: 5,
    frame(world, time) {
      world.bullets = [];
      if (time >= 1 && time < 2) {
        world.bullets.push(bullet(10, 'doubao', 500 + (time - 1) * 120, 500, 2));
      }
      if (time >= 3 && time < 4) {
        world.bullets.push(bullet(11, 'doubao', 500, 520, 2));
      }
      const events = [];
      if (Math.abs(time - 1) < 1e-9) events.push({ type: 'fire', time: 1, bulletId: 10, tankId: 'doubao' });
      if (Math.abs(time - 2) < 1e-9) events.push({ type: 'kill', time: 2, killerId: 'doubao', victimId: 'claude', bulletId: 10, bounces: 2 });
      if (Math.abs(time - 3) < 1e-9) events.push({ type: 'fire', time: 3, bulletId: 11, tankId: 'doubao' });
      if (Math.abs(time - 4) < 1e-9) events.push({ type: 'kill', time: 4, killerId: 'doubao', victimId: 'gemini', bulletId: 11, bounces: 2 });
      return events;
    },
  });
  const analyzed = analyzeReplay(packet);
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['bank-shot', 'bank-shot']);
  assert.match(analyzed.reason, /Gemini/);
});

function deadEndPacket({
  exitAt = 2, secondY = 490, secondDirection = -1, pairTimes = [1, 1.2],
  deathAt = null, outside = false, movingPath = null, duration,
} = {}) {
  const moveStart = exitAt - 60.1 / 120;
  return packetOf({
    tanks: baseTanks(),
    walls: getWalls(),
    duration: duration ?? Math.max(3, exitAt + 2),
    behavior: { winnerId: null, tanks: {}, dodges: [] },
    frame(world, time, i) {
      const tank = world.tanks[0];
      tank.y = 470;
      if (outside) tank.x = 60;
      else if (movingPath) tank.x = movingPath(time);
      else tank.x = time <= moveStart ? 180 : 180 - 120 * (time - moveStart);
      world.bullets = [];
      const add = (id, ownerId, pass, y, direction) => {
        if (Math.abs(time - pass) > 0.4) return;
        const passX = movingPath ? movingPath(pass) : outside ? 60 : 180;
        world.bullets.push(bullet(id, ownerId, passX + 180 * direction * (time - pass), y));
      };
      add(1, 'claude', pairTimes[0], 450, 1);
      add(2, 'gemini', pairTimes[1], secondY, secondDirection);
      if (deathAt != null && Math.abs(time - deathAt) < 1e-9) {
        return [kill('doubao', deathAt, 99, 'gpt')];
      }
      return [];
    },
  });
}

test('dead-end escape needs a single-exit pocket, two threat directions, a quick exit and one second alive', () => {
  const analyzed = analyzeReplay(deadEndPacket());
  assert.deepEqual(analyzed.marks.map((mark) => mark.type), ['dead-end']);
  const [mark] = analyzed.marks;
  assert.ok(Math.abs(mark.start - 1) < 0.05);
  assert.ok(Math.abs(mark.end - 2) < 0.05);
  assert.match(mark.reason, /只有一个出口的死角.*两个方向/);
  assert.deepEqual(types(deadEndPacket({ secondDirection: 1 })), []);
  assert.deepEqual(types(deadEndPacket({ secondY: 500 })), []);
  assert.deepEqual(types(deadEndPacket({ secondY: 550 })), []);
  assert.deepEqual(types(deadEndPacket({ outside: true })), []);
  assert.deepEqual(types(deadEndPacket({ exitAt: 5 })), ['dead-end']);
  assert.deepEqual(types(deadEndPacket({ exitAt: 5.0167 })), []);
  assert.deepEqual(types(deadEndPacket({ deathAt: 3 })), ['dead-end']);
  assert.deepEqual(types(deadEndPacket({ deathAt: 2.9 })), []);
});

test('a dead-end escape that also threads the needle is listed once, while independent dodges remain', () => {
  const movingPath = (time) => (time <= 0.5 ? 180 : 180 - 60 * (time - 0.5));
  const sameAction = deadEndPacket({ movingPath, exitAt: 1.5, duration: 3 });
  assert.deepEqual(types(sameAction), ['dead-end']);
  // A second, completely separate needle action later in the same replay.
  const secondWave = packetOf({
    tanks: baseTanks(),
    duration: 4,
    frame(world, time) {
      const tank = world.tanks[0];
      tank.y = 300;
      tank.x = 100 * time;
      world.bullets = [];
      const add = (id, ownerId, pass, y) => {
        if (Math.abs(time - pass) > 0.4) return;
        world.bullets.push(bullet(id, ownerId, 100 * pass + 180 * (time - pass), y));
      };
      add(1, 'claude', 1.1, 282);
      add(2, 'gemini', 1.25, 318);
      add(3, 'claude', 3.1, 282);
      add(4, 'gemini', 3.25, 318);
    },
  });
  assert.deepEqual(types(secondWave), ['needle', 'needle']);
});

test('a wall-banked final kill merges with the clutch instead of listing the same action twice', () => {
  const packet = packetOf({
    tanks: baseTanks({ doubao: { x: 100, y: 300 }, claude: { x: 300, y: 300 } }),
    walls: [{ x1: 200, y1: 250, x2: 200, y2: 350 }],
    duration: 4,
    behavior: { winnerId: 'doubao', tanks: {}, dodges: [] },
    frame(world, time, i) {
      world.bullets = [];
      if (Math.abs(time - 1) <= 0.4) world.bullets.push(bullet(1, 'gemini', 100 + 180 * (time - 1), 280));
      if (Math.abs(time - 1.2) <= 0.4) world.bullets.push(bullet(2, 'claude', 100 + 180 * (time - 1.2), 320));
      if (time >= 2.5 && time < 3) world.bullets.push(bullet(10, 'doubao', 500, 500, 2));
      const events = [];
      if (i === Math.round(0.3 * 60)) events.push(kill('gpt', 0.3, 30, 'claude'));
      if (i === Math.round(0.6 * 60)) events.push(kill('deepseek', 0.6, 31, 'gemini'));
      if (i === Math.round(2 * 60)) events.push(kill('gemini', 2, 32));
      if (Math.abs(time - 2.5) < 1e-9) events.push({ type: 'fire', time: 2.5, bulletId: 10, tankId: 'doubao' });
      if (i === Math.round(3 * 60)) events.push({ type: 'kill', time: 3, killerId: 'doubao', victimId: 'claude', bulletId: 10, bounces: 2 });
      return events;
    },
  });
  assert.deepEqual(types(packet), ['clutch']);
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
