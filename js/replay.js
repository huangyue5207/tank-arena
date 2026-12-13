// Shared by the game page, the highlight-analysis worker, and the renderer.
const FRAME_HEADER = 1;
const TANK_FIELDS = 6; // x, y, hull angle, turret angle, alive, kills
const BULLET_FIELDS = 5; // id, x, y, owner index, ricochets
const EPS = 0.00055; // Dodge times in the behavior log are rounded to milliseconds.
const NAMES = { gpt: 'GPT', claude: 'Claude', gemini: 'Gemini', deepseek: 'DeepSeek', doubao: '豆包' };
const MIN_DODGE_BULLETS = 5;
const PRIOR_S = 0.2;
const PASS_TAIL_S = 0.35;
const NEAR_EXTRA = 6;

function grow(array, size) {
  if (size <= array.length) return array;
  const next = new array.constructor(Math.max(size, array.length * 2));
  next.set(array);
  return next;
}

export function createReplayCapture(submit, hitRadius) {
  let match;
  function frame(world, events = []) {
    if (!match) return;
    const headerSize = FRAME_HEADER + world.tanks.length * TANK_FIELDS;
    match.frames = grow(match.frames, match.used + headerSize + world.bullets.length * BULLET_FIELDS);
    match.offsets = grow(match.offsets, match.count + 1);
    match.offsets[match.count++] = match.used;
    const data = match.frames;
    let p = match.used;
    data[p++] = world.time;
    for (const tank of world.tanks) {
      data[p++] = tank.x;
      data[p++] = tank.y;
      data[p++] = tank.heading;
      data[p++] = tank.turret;
      data[p++] = Number(tank.alive);
      data[p++] = tank.kills;
    }
    for (const bullet of world.bullets) {
      if (bullet.alive === false) continue;
      data[p++] = bullet.id;
      data[p++] = bullet.x;
      data[p++] = bullet.y;
      data[p++] = match.tankIndex.get(bullet.ownerId) ?? -1;
      data[p++] = bullet.bounces;
    }
    match.used = p;
    match.events.push(...events);
  }
  return {
    start(world, series, seriesNumber) {
      const tanks = world.tanks.map(({ id, name, color }) => ({ id, name, color }));
      match = {
        gameIndex: series.gameIndex, seriesNumber, initialTotals: { ...series.totals },
        tanks, walls: world.walls.map((wall) => ({ ...wall })), hitRadius,
        tankIndex: new Map(tanks.map(({ id }, index) => [id, index])),
        frames: new Float32Array(4096), offsets: new Uint32Array(256), events: [], used: 0, count: 0,
      };
      frame(world);
    },
    frame,
    finish(behavior, results, totals) {
      if (!match) return;
      const { count, used, frames, offsets, tankIndex, events, ...meta } = match;
      match = null;
      const report = typeof results === 'string' || results == null
        ? { title: results ?? '', behaviorLine: null, killLogLines: [] }
        : {
          title: results.title ?? '',
          behaviorLine: results.behaviorLine ?? null,
          killLogLines: [...(results.killLogLines ?? [])],
        };
      submit({
        replay: {
          ...meta, version: 1, duration: frames[offsets[count - 1]], frames: frames.slice(0, used),
          offsets: offsets.slice(0, count), resultTitle: report.title, report, finalTotals: { ...totals },
        },
        behavior,
        events,
      });
    },
  };
}

function timeAt(replay, index) {
  return replay.frames[replay.offsets[index]];
}

export function frameAt(replay, time) {
  let lo = 0;
  let hi = replay.offsets.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (timeAt(replay, mid) <= time + EPS) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function tankAt(replay, frame, tank) {
  return replay.offsets[frame] + FRAME_HEADER + tank * TANK_FIELDS;
}

function bulletsAt(replay, index) {
  return tankAt(replay, index, replay.tanks.length);
}

function frameEnd(replay, index) {
  return replay.offsets[index + 1] ?? replay.frames.length;
}

export function replayWorld(replay, time) {
  const index = frameAt(replay, time);
  const data = replay.frames;
  const tanks = replay.tanks.map((tank, i) => {
    const p = tankAt(replay, index, i);
    return {
      ...tank, x: data[p], y: data[p + 1], heading: data[p + 2], turret: data[p + 3],
      alive: Boolean(data[p + 4]), kills: data[p + 5],
    };
  });
  const bullets = [];
  for (let p = bulletsAt(replay, index); p < frameEnd(replay, index); p += BULLET_FIELDS) {
    bullets.push({ id: data[p], x: data[p + 1], y: data[p + 2] });
  }
  return { tanks, bullets, walls: replay.walls };
}

function segmentGapSq(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSq)) : 0;
  return (ax + dx * t) ** 2 + (ay + dy * t) ** 2;
}

// Require a real flight segment to cross the tank's recent position, while
// missing its moving hull. Never join positions across a ricochet.
function dodgePasses(replay, dodge, tank, deathTime) {
  if (dodge.outcome !== 'dodged' || deathTime <= dodge.t1 + EPS) return [];
  const first = frameAt(replay, dodge.t0);
  const dodgeEnd = frameAt(replay, dodge.t1);
  const last = frameAt(replay, dodge.t1 + PASS_TAIL_S);
  const data = replay.frames;
  const exit = tankAt(replay, dodgeEnd, tank);
  if (!data[exit + 4]) return [];
  const radius = replay.hitRadius;
  const exitBullets = new Map();
  for (let p = bulletsAt(replay, dodgeEnd); p < frameEnd(replay, dodgeEnd); p += BULLET_FIELDS) {
    exitBullets.set(data[p], data[p + 4]);
  }
  const passes = new Map();
  for (let i = first + 1, prior = first; i <= last; i += 1) {
    const time = timeAt(replay, i);
    if (time >= deathTime) break;
    const tail = i > dodgeEnd;
    if (!tail) {
      while (prior + 1 < i && timeAt(replay, prior + 1) <= time - PRIOR_S) prior += 1;
    }
    const a = tankAt(replay, i - 1, tank);
    const b = tankAt(replay, i, tank);
    const anchor = tankAt(replay, prior, tank);
    const x = data[anchor];
    const y = data[anchor + 1];
    if ((data[b] - x) ** 2 + (data[b + 1] - y) ** 2 < 6 ** 2) continue;
    if (!data[a + 4] || !data[b + 4]) continue;

    // Bullet IDs are ordered by spawn and kept in order when bullets expire.
    let prev = bulletsAt(replay, i - 1);
    const prevEnd = frameEnd(replay, i - 1);
    for (let p = bulletsAt(replay, i); p < frameEnd(replay, i); p += BULLET_FIELDS) {
      const id = data[p];
      const owner = data[p + 3];
      if (owner < 0 || owner === tank) continue;
      if (tail && exitBullets.get(id) !== data[p + 4]) continue;
      while (prev < prevEnd && data[prev] < id) prev += BULLET_FIELDS;
      if (prev === prevEnd || data[prev] !== id || data[prev + 4] !== data[p + 4]) continue;
      const ax = data[prev + 1];
      const ay = data[prev + 2];
      const bx = data[p + 1];
      const by = data[p + 2];
      if (segmentGapSq(ax - x, ay - y, bx - x, by - y) >= radius ** 2) continue;
      // Credit a slightly later pass only if the completed move already put
      // the tank out of that bullet's path, independent of subsequent moves.
      if (tail && segmentGapSq(ax - data[exit], ay - data[exit + 1], bx - data[exit], by - data[exit + 1]) < radius ** 2) continue;
      const gapSq = segmentGapSq(ax - data[a], ay - data[a + 1], bx - data[b], by - data[b + 1]);
      if (gapSq < radius ** 2 || gapSq > (radius + 22) ** 2) continue;
      const old = passes.get(id);
      if (!old || gapSq < old.gapSq) {
        passes.set(id, { time, gapSq, owner: replay.tanks[owner].id });
      }
    }
  }
  return [...passes.values()];
}

function winningPlay(tank, eliminations, passes, isTight) {
  const last = eliminations.at(-1);
  if (!tank || last?.killerId !== tank || last.victimId === tank) return;
  const previous = eliminations.at(-2);
  const enteredThree = eliminations.at(-3)?.time ?? 0;
  const end = last.time;
  if (previous?.killerId === tank) {
    let later;
    for (let i = passes.length - 1; i >= 0; i -= 1) {
      const pass = passes[i];
      if (pass.time < enteredThree - EPS || pass.time >= previous.time - EPS) continue;
      if (pass.owner === previous.victimId || pass.owner === last.victimId) {
        if (later && later.owner !== pass.owner && later.time - pass.time <= 2 + EPS && end - later.time <= 8 + EPS) {
          return { type: 'clutch', tank, start: pass.time, end,
            reason: `${NAMES[tank]} 躲过两人夹击，接连淘汰 ${NAMES[previous.victimId]} 和 ${NAMES[last.victimId]} 获胜。` };
        }
        later = pass;
      }
    }
  }
  const pass = passes.findLast((p) => p.owner === last.victimId && isTight(p)
    && p.time >= (previous?.time ?? 0) - EPS && p.time < end - EPS && end - p.time <= 2 + EPS);
  if (pass) return { type: 'duel', tank, start: pass.time, end,
    reason: `${NAMES[tank]} 擦身躲过 ${NAMES[last.victimId]} 的来弹，随后淘汰对手获胜。` };
}

export function analyzeReplay({ replay, behavior, events }) {
  const marks = [];
  const passesByTank = new Map();
  const deaths = new Map();
  const eliminations = [];
  for (const event of events.filter((e) => e.type === 'kill').sort((a, b) => a.time - b.time)) {
    if (deaths.has(event.victimId)) continue;
    deaths.set(event.victimId, event.time);
    eliminations.push(event);
  }
  const isTight = (pass) => pass.gapSq <= (replay.hitRadius + NEAR_EXTRA) ** 2;
  for (const dodge of behavior.dodges) {
    const tank = replay.tanks.findIndex(({ id }) => id === dodge.tank);
    if (tank < 0) continue;
    const passes = dodgePasses(replay, dodge, tank, deaths.get(dodge.tank) ?? Infinity);
    if (!passes.length) continue;
    if (!passesByTank.has(dodge.tank)) passesByTank.set(dodge.tank, []);
    passesByTank.get(dodge.tank).push(...passes);
    if (passes.length >= MIN_DODGE_BULLETS && passes.some(isTight)) {
      marks.push({
        type: 'multi-dodge', tank: dodge.tank, start: dodge.t0,
        end: Math.max(dodge.t1, ...passes.map(({ time }) => time)),
        reason: `${NAMES[dodge.tank]} 一次走位躲过 ${passes.length} 发来弹，其中至少一发擦身而过。`,
      });
    }
  }

  const winner = behavior.winnerId;
  if (eliminations.length === replay.tanks.length - 1 && !deaths.has(winner)) {
    const passes = (passesByTank.get(winner) ?? []).sort((a, b) => a.time - b.time);
    const win = winningPlay(winner, eliminations, passes, isTight);
    if (win) marks.push(win);
  }

  for (const { id: tank } of replay.tanks) {
    const kills = eliminations.filter((e) => e.killerId === tank && e.victimId !== tank);
    const death = eliminations.find((e) => e.victimId === tank);
    const waves = [];
    for (let i = 1; i < kills.length; i += 1) {
      const end = kills[i].time;
      const double = end - kills[i - 1].time <= 4 + EPS;
      const triple = i >= 2 && end - kills[i - 2].time <= 8 + EPS;
      if (!double && !triple) continue;
      const first = i - (triple ? 2 : 1);
      // Merge windows sharing an elimination, not merely nearby timestamps.
      const wave = waves.at(-1);
      if (wave && first <= wave.last) wave.last = i;
      else waves.push({ first, last: i });
      if (double && death && death.time > end + EPS && death.time - end <= 2 + EPS
        && death.killerId !== tank && (deaths.get(death.killerId) ?? Infinity) > death.time) {
        const trade = { type: 'trade', tank, start: kills[i - 1].time, end: death.time,
          reason: `${NAMES[tank]} 双杀后被 ${NAMES[death.killerId]} 淘汰。` };
        waves.at(-1).trade = trade;
      }
    }
    for (const { first, last, trade } of waves) {
      const start = kills[first].time;
      const end = kills[last].time;
      if (marks.some((m) => m.tank === tank && ['clutch', 'duel'].includes(m.type) && m.end === end)) continue;
      marks.push(trade ?? { type: 'burst', tank, start, end,
        reason: `${NAMES[tank]} 在 ${(end - start).toFixed(1)} 秒内击杀 ${last - first + 1} 个目标。` });
    }
  }

  marks.sort((a, b) => a.start - b.start);
  const best = ['clutch', 'trade', 'duel', 'burst'].map((type) => marks.find((m) => m.type === type))
    .find(Boolean) ?? marks[0];
  return { marks, reason: best?.reason ?? '', tanks: behavior.tanks };
}

// The same versioned module is the worker entry point; no import map is
// required inside the worker. Return frame buffers only for qualifying games.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.addEventListener('message', ({ data: { id, packet } }) => {
    try {
      const analysis = analyzeReplay(packet);
      const replay = analysis.marks.length ? packet.replay : null;
      const transfer = replay ? [replay.frames.buffer, replay.offsets.buffer] : [];
      self.postMessage({ id, analysis, replay }, transfer);
    } catch (error) {
      self.postMessage({ id, error: String(error) });
    }
  });
}
