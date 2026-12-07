// Shared by the game page, the highlight-analysis worker, and the renderer.
const FRAME_HEADER = 1;
const TANK_FIELDS = 6; // x, y, hull angle, turret angle, alive, kills
const BULLET_FIELDS = 5; // id, x, y, owner index, ricochets
const EPS = 0.00055; // Dodge times in the behavior log are rounded to milliseconds.
const NAMES = { gpt: 'GPT', claude: 'Claude', gemini: 'Gemini', deepseek: 'DeepSeek', doubao: '豆包' };
const TOP = new Set(['gpt', 'claude', 'gemini']);
const COUNTER_S = 3;
const STREAK_S = 5;
const PRESSURE_S = 0.65;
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
    finish(behavior, resultTitle, totals) {
      if (!match) return;
      const { count, used, frames, offsets, tankIndex, events, ...meta } = match;
      match = null;
      submit({
        replay: {
          ...meta, version: 1, duration: frames[offsets[count - 1]], frames: frames.slice(0, used),
          offsets: offsets.slice(0, count), resultTitle, finalTotals: { ...totals },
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

function overlappingPressure(passes, first, last, deaths) {
  const nearby = passes.filter(({ time, owner }) => time >= first - 1 && time <= last && time < (deaths.get(owner) ?? Infinity));
  for (const [i, a] of nearby.entries()) {
    const b = nearby.slice(i + 1).find((b) => b.owner !== a.owner && Math.abs(a.time - b.time) <= PRESSURE_S);
    if (b) return Math.min(a.time, b.time);
  }
  return null;
}

export function analyzeReplay({ replay, behavior, events }) {
  const marks = [];
  const pressure = new Map();
  const deaths = new Map();
  const shots = new Map();
  const kills = [];
  for (const event of events) {
    if (event.type === 'fire') shots.set(event.bulletId, event);
    else if (event.type === 'kill') {
      deaths.set(event.victimId, event.time);
      if (event.killerId !== event.victimId) kills.push(event);
    }
  }
  const isTight = (pass) => pass.gapSq <= (replay.hitRadius + NEAR_EXTRA) ** 2;
  for (const dodge of behavior.dodges) {
    const tank = replay.tanks.findIndex(({ id }) => id === dodge.tank);
    if (tank < 0) continue;
    const passes = dodgePasses(replay, dodge, tank, deaths.get(dodge.tank) ?? Infinity);
    if (!passes.length) continue;
    if (!pressure.has(dodge.tank)) pressure.set(dodge.tank, []);
    pressure.get(dodge.tank).push(...passes);
    if (passes.length >= 2 && passes.some(isTight)) {
      marks.push({
        type: 'multi-dodge', tank: dodge.tank, start: dodge.t0,
        end: Math.max(dodge.t1, ...passes.map(({ time }) => time)),
        reason: `${NAMES[dodge.tank]} 一次走位躲过 ${passes.length} 发来弹，其中至少一发擦身而过。`,
      });
    }
  }

  const streaks = new Map();
  for (const kill of kills) {
    const { killerId: tank, victimId, time } = kill;
    const passes = pressure.get(tank) ?? [];
    if ((tank === 'deepseek' || tank === 'doubao') && TOP.has(victimId) && (deaths.get(tank) ?? Infinity) > time) {
      const shot = shots.get(kill.bulletId);
      const pass = shot?.tankId === tank && passes
        .filter((p) => p.owner === victimId && isTight(p) && p.time + EPS < shot.time && time - p.time <= COUNTER_S)
        .sort((a, b) => b.time - a.time)[0];
      if (pass) marks.push({
        type: 'counterkill', tank, start: pass.time, end: time,
        reason: `${NAMES[tank]} 擦身躲过 ${NAMES[victimId]} 的来弹，随后开火反杀。`,
      });
    }

    const recent = (streaks.get(tank) ?? []).filter((entry) => time - entry.time <= STREAK_S);
    recent.push(kill);
    streaks.set(tank, recent);
    const opponents = new Set(recent.map((entry) => entry.victimId));
    if (opponents.size < 2) continue;
    const firstKill = recent[0].time;
    const underPressureAt = overlappingPressure(passes, firstKill, time, deaths);
    const start = Math.min(firstKill, underPressureAt ?? firstKill);
    const many = underPressureAt != null;
    const mark = {
      type: many ? 'outnumbered' : 'streak', tank, firstKill, start, end: time,
      reason: `${NAMES[tank]} ${many ? '顶住多辆坦克的来弹，' : ''}5 秒内连杀 ${opponents.size} 辆对手。`,
    };
    const preceding = marks.findIndex((item) => item.tank === tank && item.firstKill === firstKill);
    if (preceding >= 0) marks[preceding] = mark;
    else marks.push(mark);
  }

  marks.sort((a, b) => a.start - b.start);
  const best = ['counterkill', 'outnumbered', 'multi-dodge', 'streak']
    .map((type) => marks.find((mark) => mark.type === type)).find(Boolean);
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
