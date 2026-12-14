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
const PASS_SCAN_EXTRA = 22;
const NEEDLE_EXTRA = 6;
const DEAD_END_EXTRA = 6;
const PASS_MERGE_S = 0.08;
const NEEDLE_WINDOW_S = 0.35;
const NEEDLE_SURVIVE_S = 1;
const NEEDLE_PAD_S = 0.12;
const NEEDLE_MOVE = 8;
const NEEDLE_MIN_SIDE = 2;
const CLUTCH_PINCER_S = 3;
const CLUTCH_FINISH_S = 10;
const DEAD_END_EXIT_S = 4;
const DEAD_END_SURVIVE_S = 1;
const DEAD_END_DIRECTION = Math.PI / 4;
const BANK_MIN_BOUNCES = 2;
const CELL_SIZE = 120;
const MARK_PRIORITY = { clutch: 4, 'dead-end': 3, 'bank-shot': 2, needle: 1, 'multi-dodge': 0 };
const DODGE_MARKS = new Set(['multi-dodge', 'needle', 'dead-end']);
const KILL_MARKS = new Set(['clutch', 'bank-shot']);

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

function orientation(ax, ay, bx, by, cx, cy) {
  const value = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(value) <= 1e-8) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(ax, ay, bx, by, cx, cy) {
  return bx <= Math.max(ax, cx) + 1e-8
    && bx + 1e-8 >= Math.min(ax, cx)
    && by <= Math.max(ay, cy) + 1e-8
    && by + 1e-8 >= Math.min(ay, cy);
}

function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const first = orientation(ax, ay, bx, by, cx, cy);
  const second = orientation(ax, ay, bx, by, dx, dy);
  const third = orientation(cx, cy, dx, dy, ax, ay);
  const fourth = orientation(cx, cy, dx, dy, bx, by);
  if (first !== second && third !== fourth) return true;
  if (first === 0 && onSegment(ax, ay, cx, cy, bx, by)) return true;
  if (second === 0 && onSegment(ax, ay, dx, dy, bx, by)) return true;
  if (third === 0 && onSegment(cx, cy, ax, ay, dx, dy)) return true;
  if (fourth === 0 && onSegment(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

function segmentBlocked(ax, ay, bx, by, walls) {
  for (const wall of walls ?? []) {
    if (segmentsIntersect(ax, ay, bx, by, wall.x1, wall.y1, wall.x2, wall.y2)) return true;
  }
  return false;
}

function tankPoseAt(replay, tank, time) {
  const duration = replay.duration ?? timeAt(replay, replay.offsets.length - 1);
  const clamped = Math.max(0, Math.min(duration, time));
  const index = frameAt(replay, clamped);
  const data = replay.frames;
  const p = tankAt(replay, index, tank);
  const x0 = data[p];
  const y0 = data[p + 1];
  const alive = Boolean(data[p + 4]);
  if (index + 1 >= replay.offsets.length) return { x: x0, y: y0, alive };
  const t0 = timeAt(replay, index);
  const t1 = timeAt(replay, index + 1);
  if (t1 <= t0) return { x: x0, y: y0, alive };
  const ratio = Math.max(0, Math.min(1, (clamped - t0) / (t1 - t0)));
  const q = tankAt(replay, index + 1, tank);
  return {
    x: x0 + (data[q] - x0) * ratio,
    y: y0 + (data[q + 1] - y0) * ratio,
    alive,
  };
}

function frameBullets(replay, index) {
  const data = replay.frames;
  const bullets = new Map();
  for (let p = bulletsAt(replay, index); p < frameEnd(replay, index); p += BULLET_FIELDS) {
    bullets.set(data[p], [data[p + 1], data[p + 2], data[p + 3], data[p + 4]]);
  }
  return bullets;
}

// Trace every live tank against every enemy bullet segment inside a frame.
// Encounter times are interpolated, wall-blocked close approaches are dropped,
// and multi-frame touches of one bullet collapse into a single encounter.
export function collectNearPasses(replay) {
  const count = replay.offsets.length;
  const tankCount = replay.tanks.length;
  const radius = replay.hitRadius;
  const limit = radius + PASS_SCAN_EXTRA;
  const limitSq = limit * limit;
  const radiusSq = radius * radius;
  const walls = replay.walls ?? [];
  const data = replay.frames;
  const raw = Array.from({ length: tankCount }, () => []);
  if (count < 2) return raw.map(() => []);
  let previousBullets = frameBullets(replay, 0);
  let previousTanks = Array.from({ length: tankCount }, (_, tank) => {
    const p = tankAt(replay, 0, tank);
    return { x: data[p], y: data[p + 1], alive: Boolean(data[p + 4]) };
  });
  for (let i = 1; i < count; i += 1) {
    const startTime = timeAt(replay, i - 1);
    const endTime = timeAt(replay, i);
    const dt = endTime - startTime;
    const currentBullets = frameBullets(replay, i);
    const currentTanks = Array.from({ length: tankCount }, (_, tank) => {
      const p = tankAt(replay, i, tank);
      return { x: data[p], y: data[p + 1], alive: Boolean(data[p + 4]) };
    });
    if (dt > 0) {
      for (let tank = 0; tank < tankCount; tank += 1) {
        const a = previousTanks[tank];
        const b = currentTanks[tank];
        if (!a.alive || !b.alive) continue;
        const tankDx = b.x - a.x;
        const tankDy = b.y - a.y;
        for (const [id, bullet] of currentBullets) {
          const prior = previousBullets.get(id);
          if (!prior || prior[3] !== bullet[3]) continue;
          const owner = bullet[2];
          if (owner < 0 || owner === tank) continue;
          const r0x = prior[0] - a.x;
          const r0y = prior[1] - a.y;
          const r1x = bullet[0] - b.x;
          const r1y = bullet[1] - b.y;
          const dx = r1x - r0x;
          const dy = r1y - r0y;
          const lengthSq = dx * dx + dy * dy;
          const t = lengthSq > 0 ? Math.min(1, Math.max(0, -(r0x * dx + r0y * dy) / lengthSq)) : 0;
          const gx = r0x + dx * t;
          const gy = r0y + dy * t;
          const gapSq = gx * gx + gy * gy;
          if (gapSq > limitSq || gapSq < radiusSq) continue;
          const bx = prior[0] + (bullet[0] - prior[0]) * t;
          const by = prior[1] + (bullet[1] - prior[1]) * t;
          const tx = a.x + tankDx * t;
          const ty = a.y + tankDy * t;
          if (segmentBlocked(tx, ty, bx, by, walls)) continue;
          raw[tank].push({
            tank, bulletId: id, owner, bounce: bullet[3],
            time: startTime + dt * t, gap: Math.sqrt(gapSq),
            bx, by, tx, ty,
            bulletVx: (bullet[0] - prior[0]) / dt,
            bulletVy: (bullet[1] - prior[1]) / dt,
            tankSpeed: Math.hypot(tankDx, tankDy) / dt,
          });
        }
      }
    }
    previousBullets = currentBullets;
    previousTanks = currentTanks;
  }
  return raw.map((list) => {
    list.sort((a, b) => a.time - b.time || a.bulletId - b.bulletId);
    const grouped = [];
    const latest = new Map();
    for (const event of list) {
      const key = `${event.bulletId}:${event.bounce}`;
      const current = latest.get(key);
      if (current && event.time - current.end <= PASS_MERGE_S + EPS) {
        current.end = event.time;
        if (event.gap < current.gap) {
          current.gap = event.gap;
          current.time = event.time;
          current.bx = event.bx;
          current.by = event.by;
          current.tx = event.tx;
          current.ty = event.ty;
          current.bulletVx = event.bulletVx;
          current.bulletVy = event.bulletVy;
          current.tankSpeed = event.tankSpeed;
        }
      } else {
        const encounter = { ...event, start: event.time, end: event.time };
        latest.set(key, encounter);
        grouped.push(encounter);
      }
    }
    return grouped;
  });
}

function deadEndGrid(replay) {
  const walls = replay.walls ?? [];
  if (!walls.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const wall of walls) {
    minX = Math.min(minX, wall.x1, wall.x2);
    maxX = Math.max(maxX, wall.x1, wall.x2);
    minY = Math.min(minY, wall.y1, wall.y2);
    maxY = Math.max(maxY, wall.y1, wall.y2);
  }
  const cols = Math.round((maxX - minX) / CELL_SIZE);
  const rows = Math.round((maxY - minY) / CELL_SIZE);
  if (cols < 1 || rows < 1) return null;
  const center = (col, row) => ({
    x: minX + (col + 0.5) * CELL_SIZE,
    y: minY + (row + 0.5) * CELL_SIZE,
  });
  const deadEnds = new Map();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const from = center(col, row);
      const open = [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nextCol = col + dx;
        const nextRow = row + dy;
        if (nextCol < 0 || nextCol >= cols || nextRow < 0 || nextRow >= rows) continue;
        const to = center(nextCol, nextRow);
        if (!segmentBlocked(from.x, from.y, to.x, to.y, walls)) open.push({ col: nextCol, row: nextRow });
      }
      if (open.length === 1) {
        deadEnds.set(`${col},${row}`, { col, row, exit: open[0] });
      }
    }
  }
  return { minX, minY, cols, rows, deadEnds };
}

function cellAt(grid, x, y) {
  if (!grid) return null;
  const col = Math.floor((x - grid.minX) / CELL_SIZE);
  const row = Math.floor((y - grid.minY) / CELL_SIZE);
  if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return null;
  return { col, row };
}

function cellKey(cell) {
  return cell ? `${cell.col},${cell.row}` : null;
}

function angleGap(a, b) {
  const delta = Math.abs(a - b) % (Math.PI * 2);
  return delta > Math.PI ? Math.PI * 2 - delta : delta;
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

function survivesAfter(deaths, tankId, time, seconds) {
  const death = deaths.get(tankId);
  return death === undefined || death >= time + seconds - EPS;
}

function clutchMark(replay, winnerIndex, eliminations, passes, deaths, pincerS, finishS) {
  const winner = replay.tanks[winnerIndex]?.id;
  const last = eliminations.at(-1);
  const previous = eliminations.at(-2);
  if (!winner || !last || !previous) return null;
  if (eliminations.length !== replay.tanks.length - 1 || deaths.has(winner)) return null;
  if (last.killerId !== winner || previous.killerId !== winner) return null;
  if (last.victimId === winner || previous.victimId === winner) return null;
  const enteredThree = eliminations.at(-3)?.time ?? 0;
  const end = last.time;
  const opponents = new Set([previous.victimId, last.victimId]);
  const threats = passes
    .filter((pass) => pass.time >= enteredThree - EPS
      && pass.time < previous.time - EPS
      && pass.owner >= 0
      && opponents.has(replay.tanks[pass.owner].id))
    .sort((a, b) => a.time - b.time);
  let chosen = null;
  for (let i = 0; i < threats.length; i += 1) {
    for (let j = i + 1; j < threats.length; j += 1) {
      const first = threats[i];
      const second = threats[j];
      if (second.owner === first.owner) continue;
      if (second.time - first.time > pincerS + EPS) continue;
      if (end - second.time > finishS + EPS) continue;
      // Prefer the pincer closest to the winning double kill.
      if (!chosen || second.time > chosen.second.time
        || (Math.abs(second.time - chosen.second.time) <= EPS
          && second.time - first.time < chosen.second.time - chosen.first.time)) {
        chosen = { first, second };
      }
    }
  }
  if (!chosen) return null;
  return {
    type: 'clutch', tank: winner, start: chosen.first.time, end,
    action: `kill:${winner}:${last.victimId}:${last.time.toFixed(3)}`,
    reason: `${NAMES[winner]} 在最后三辆时躲过 ${NAMES[previous.victimId]} 和 ${NAMES[last.victimId]} 的夹击，接连淘汰两人获胜。`,
  };
}

function needleMarks(replay, tankIndex, passes, deaths, extra = NEEDLE_EXTRA) {
  const tank = replay.tanks[tankIndex];
  if (!tank) return [];
  const marks = [];
  const limit = replay.hitRadius + extra;
  const candidates = passes
    .filter((pass) => pass.owner >= 0 && pass.owner !== tankIndex && pass.gap <= limit)
    .sort((a, b) => a.time - b.time);
  for (let i = 0; i < candidates.length; i += 1) {
    const first = candidates[i];
    for (let j = i + 1; j < candidates.length; j += 1) {
      const second = candidates[j];
      if (second.time - first.time > NEEDLE_WINDOW_S + EPS) break;
      if (second.bulletId === first.bulletId) continue;
      if (first.tankSpeed < 8 || second.tankSpeed < 8) continue;
      if (!survivesAfter(deaths, tank.id, second.time, NEEDLE_SURVIVE_S)) continue;
      const fromTime = Math.max(0, first.time - NEEDLE_PAD_S);
      const toTime = Math.min(replay.duration, second.time + NEEDLE_PAD_S);
      const from = tankPoseAt(replay, tankIndex, fromTime);
      const to = tankPoseAt(replay, tankIndex, toTime);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy);
      if (length < NEEDLE_MOVE) continue;
      const side1 = dx * (first.by - from.y) - dy * (first.bx - from.x);
      const side2 = dx * (second.by - from.y) - dy * (second.bx - from.x);
      if (side1 * side2 >= 0) continue;
      if (Math.abs(side1) / length < NEEDLE_MIN_SIDE || Math.abs(side2) / length < NEEDLE_MIN_SIDE) continue;
      marks.push({
        type: 'needle', tank: tank.id, start: first.time, end: second.time,
        reason: `${NAMES[tank.id]} 在 ${NEEDLE_WINDOW_S} 秒内从两发敌弹之间穿过，随后继续存活。`,
      });
    }
  }
  return marks;
}

function deadEndMarks(replay, tankIndex, passes, deaths, grid, extra = DEAD_END_EXTRA) {
  if (!grid?.deadEnds.size) return [];
  const tank = replay.tanks[tankIndex];
  if (!tank) return [];
  const data = replay.frames;
  const stays = [];
  let stay = null;
  for (let i = 0; i < replay.offsets.length; i += 1) {
    const p = tankAt(replay, i, tankIndex);
    if (!data[p + 4]) {
      stay = null;
      continue;
    }
    const cell = cellAt(grid, data[p], data[p + 1]);
    const dead = grid.deadEnds.get(cellKey(cell)) ?? null;
    if (stay && (!dead || stay.key !== cellKey(cell))) {
      if (cell && cell.col === stay.exit.col && cell.row === stay.exit.row) {
        stays.push({ ...stay, exitTime: timeAt(replay, i) });
      }
      stay = null;
    }
    if (dead && !stay) {
      stay = { key: cellKey(cell), exit: dead.exit, enterTime: timeAt(replay, i) };
    }
  }
  const marks = [];
  const limit = replay.hitRadius + extra;
  for (const item of stays) {
    const inside = passes.filter((pass) => pass.time >= item.enterTime - EPS
      && pass.time <= item.exitTime + EPS
      && pass.owner >= 0 && pass.owner !== tankIndex
      && pass.gap <= limit
      && cellKey(cellAt(grid, pass.tx, pass.ty)) === item.key);
    if (inside.length < 2) continue;
    let start = null;
    for (let i = 0; i < inside.length; i += 1) {
      for (let j = i + 1; j < inside.length; j += 1) {
        const a = inside[i];
        const b = inside[j];
        if (a.bulletId === b.bulletId) continue;
        const directionA = Math.atan2(a.bulletVy, a.bulletVx);
        const directionB = Math.atan2(b.bulletVy, b.bulletVx);
        if (angleGap(directionA, directionB) < DEAD_END_DIRECTION) continue;
        const pairStart = Math.min(a.time, b.time);
        if (item.exitTime - pairStart > DEAD_END_EXIT_S + EPS) continue;
        if (start === null || pairStart < start) start = pairStart;
      }
    }
    if (start === null) continue;
    if (!survivesAfter(deaths, tank.id, item.exitTime, DEAD_END_SURVIVE_S)) continue;
    marks.push({
      type: 'dead-end', tank: tank.id, start, end: item.exitTime,
      reason: `${NAMES[tank.id]} 在只有一个出口的死角躲过两个方向的来弹，随后冲出出口并脱险。`,
    });
  }
  return marks;
}

function traceBullet(replay, bulletId, fromTime, toTime) {
  const data = replay.frames;
  const first = frameAt(replay, fromTime);
  const last = frameAt(replay, toTime);
  let prior = null;
  let found = false;
  let maxBounces = 0;
  let pathLength = 0;
  for (let i = first; i <= last; i += 1) {
    let current = null;
    for (let p = bulletsAt(replay, i); p < frameEnd(replay, i); p += BULLET_FIELDS) {
      if (data[p] !== bulletId) continue;
      current = { x: data[p + 1], y: data[p + 2], bounces: data[p + 4] };
      break;
    }
    if (!current) continue;
    found = true;
    maxBounces = Math.max(maxBounces, current.bounces);
    if (prior && prior.bounces === current.bounces) {
      pathLength += Math.hypot(current.x - prior.x, current.y - prior.y);
    }
    prior = current;
  }
  return found ? { maxBounces, pathLength } : null;
}

function bulletPathPoints(replay, bulletId, ownerIndex, fromTime, toTime) {
  const data = replay.frames;
  const first = frameAt(replay, fromTime);
  const last = frameAt(replay, toTime);
  const points = [];
  for (let i = first; i <= last; i += 1) {
    const time = timeAt(replay, i);
    if (time < fromTime - 0.06 || time > toTime + 0.06) continue;
    for (let p = bulletsAt(replay, i); p < frameEnd(replay, i); p += BULLET_FIELDS) {
      if (data[p] !== bulletId || data[p + 3] !== ownerIndex) continue;
      points.push({ time, x: data[p + 1], y: data[p + 2], bounces: data[p + 4] });
      break;
    }
  }
  return points;
}

function inferBankShotBullet(replay, mark, ownerIndex) {
  const data = replay.frames;
  const first = frameAt(replay, mark.start);
  const last = frameAt(replay, mark.end);
  const candidates = new Map();
  for (let i = first; i <= last; i += 1) {
    const time = timeAt(replay, i);
    for (let p = bulletsAt(replay, i); p < frameEnd(replay, i); p += BULLET_FIELDS) {
      if (data[p + 3] !== ownerIndex) continue;
      const id = data[p];
      let candidate = candidates.get(id);
      if (!candidate) {
        candidate = { id, firstTime: time, lastTime: time, maxBounces: 0 };
        candidates.set(id, candidate);
      }
      candidate.lastTime = time;
      candidate.maxBounces = Math.max(candidate.maxBounces, data[p + 4]);
    }
  }
  const eligible = [...candidates.values()].filter((candidate) => (
    candidate.maxBounces >= BANK_MIN_BOUNCES
    && candidate.firstTime <= mark.start + 0.12
    && candidate.lastTime >= mark.end - 0.12
  )).sort((a, b) => (
    Math.abs(a.firstTime - mark.start) + Math.abs(a.lastTime - mark.end)
    - Math.abs(b.firstTime - mark.start) - Math.abs(b.lastTime - mark.end)
    || b.maxBounces - a.maxBounces
  ));
  return eligible[0]?.id ?? null;
}

// Reconstruct the exact bullet path of a bank-shot highlight. New marks carry
// the bullet id; older saved marks fall back to tracing the shooter's bullet
// that disappeared at the recorded kill time.
export function bankShotPath(replay, mark) {
  if (!replay || mark?.type !== 'bank-shot') return null;
  const ownerIndex = replay.tanks.findIndex(({ id }) => id === mark.tank);
  if (ownerIndex < 0) return null;
  const bulletId = Number.isFinite(mark.bulletId)
    ? mark.bulletId
    : inferBankShotBullet(replay, mark, ownerIndex);
  if (bulletId == null) return null;
  const points = bulletPathPoints(replay, bulletId, ownerIndex, mark.start, mark.end);
  if (!points.length) return null;
  return { bulletId, points };
}

function bankShotMarks(replay, eliminations, events, rankOf) {
  const fires = new Map();
  for (const event of events) {
    if (event.type === 'fire' && event.bulletId != null) fires.set(event.bulletId, event);
  }
  const marks = [];
  for (const kill of eliminations) {
    if (kill.killerId === kill.victimId || kill.bulletId == null) continue;
    if ((kill.bounces ?? 0) < BANK_MIN_BOUNCES) continue;
    const fire = fires.get(kill.bulletId);
    if (!fire || fire.tankId !== kill.killerId) continue;
    const killerIndex = replay.tanks.findIndex(({ id }) => id === kill.killerId);
    const victimIndex = replay.tanks.findIndex(({ id }) => id === kill.victimId);
    if (killerIndex < 0 || victimIndex < 0) continue;
    const firePose = tankPoseAt(replay, killerIndex, fire.time);
    const victimPose = tankPoseAt(replay, victimIndex, fire.time);
    if (!firePose.alive || !victimPose.alive) continue;
    if (!segmentBlocked(firePose.x, firePose.y, victimPose.x, victimPose.y, replay.walls ?? [])) continue;
    const trace = traceBullet(replay, kill.bulletId, fire.time, kill.time);
    const bounces = Math.max(kill.bounces, trace?.maxBounces ?? 0);
    if (bounces < BANK_MIN_BOUNCES) continue;
    const mark = {
      type: 'bank-shot', tank: kill.killerId, start: fire.time, end: kill.time,
      bulletId: kill.bulletId,
      action: `kill:${kill.killerId}:${kill.victimId}:${kill.time.toFixed(3)}`,
      reason: `${NAMES[kill.killerId]} 隔墙开火，子弹反弹 ${bounces} 次后淘汰 ${NAMES[kill.victimId]}。`,
    };
    rankOf.set(mark, trace?.pathLength ?? (kill.time - fire.time));
    marks.push(mark);
  }
  return marks;
}

function sameDodgeAction(a, b) {
  if (a.tank !== b.tank) return false;
  if (!DODGE_MARKS.has(a.type) || !DODGE_MARKS.has(b.type)) return false;
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  if (overlap <= EPS) return false;
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  return shorter <= EPS || overlap >= shorter * 0.5 - EPS;
}

function dedupeMarks(marks, rankOf) {
  const ordered = marks
    .map((mark, index) => ({ mark, index }))
    .sort((a, b) => (MARK_PRIORITY[b.mark.type] ?? -1) - (MARK_PRIORITY[a.mark.type] ?? -1)
      || (rankOf.get(a.mark) ?? Infinity) - (rankOf.get(b.mark) ?? Infinity)
      || a.mark.start - b.mark.start
      || a.index - b.index);
  const kept = [];
  for (const { mark } of ordered) {
    const duplicate = kept.some((other) => {
      if (sameDodgeAction(other, mark)) return true;
      return KILL_MARKS.has(other.type) && KILL_MARKS.has(mark.type)
        && other.tank === mark.tank && other.action != null && other.action === mark.action;
    });
    if (!duplicate) kept.push(mark);
  }
  return kept;
}

export function analyzeReplay({ replay, behavior, events }, options = {}) {
  const pincerS = options.clutchPincerS ?? CLUTCH_PINCER_S;
  const finishS = options.clutchFinishS ?? CLUTCH_FINISH_S;
  const needleExtra = options.needleExtra ?? NEEDLE_EXTRA;
  const deadEndExtra = options.deadEndExtra ?? DEAD_END_EXTRA;
  const clutchExtra = options.clutchExtra ?? PASS_SCAN_EXTRA;
  const marks = [];
  const rankOf = new Map();
  const deaths = new Map();
  const eliminations = [];
  for (const event of events.filter((e) => e.type === 'kill').sort((a, b) => a.time - b.time)) {
    if (deaths.has(event.victimId)) continue;
    deaths.set(event.victimId, event.time);
    eliminations.push(event);
  }
  const nearPasses = collectNearPasses(replay);
  for (const dodge of behavior.dodges) {
    const tank = replay.tanks.findIndex(({ id }) => id === dodge.tank);
    if (tank < 0) continue;
    const passes = dodgePasses(replay, dodge, tank, deaths.get(dodge.tank) ?? Infinity);
    if (!passes.length) continue;
    if (passes.length >= MIN_DODGE_BULLETS && passes.some((pass) => pass.gapSq <= (replay.hitRadius + NEAR_EXTRA) ** 2)) {
      marks.push({
        type: 'multi-dodge', tank: dodge.tank, start: dodge.t0,
        end: Math.max(dodge.t1, ...passes.map(({ time }) => time)),
        reason: `${NAMES[dodge.tank]} 一次走位躲过 ${passes.length} 发来弹，其中至少一发擦身而过。`,
      });
    }
  }

  const winner = behavior.winnerId;
  const winnerIndex = replay.tanks.findIndex(({ id }) => id === winner);
  if (winnerIndex >= 0) {
    const clutchPasses = nearPasses[winnerIndex].filter((pass) => pass.gap <= replay.hitRadius + clutchExtra);
    const clutch = clutchMark(replay, winnerIndex, eliminations, clutchPasses, deaths, pincerS, finishS);
    if (clutch) marks.push(clutch);
  }

  const grid = deadEndGrid(replay);
  for (let tank = 0; tank < replay.tanks.length; tank += 1) {
    marks.push(...needleMarks(replay, tank, nearPasses[tank], deaths, needleExtra));
    marks.push(...deadEndMarks(replay, tank, nearPasses[tank], deaths, grid, deadEndExtra));
  }
  marks.push(...bankShotMarks(replay, eliminations, events, rankOf));

  const filtered = dedupeMarks(marks, rankOf);
  for (const mark of filtered) delete mark.action;
  filtered.sort((a, b) => a.start - b.start);
  const best = ['clutch', 'dead-end', 'bank-shot', 'needle', 'multi-dodge']
    .map((type) => {
      const found = filtered.filter((mark) => mark.type === type);
      if (type !== 'bank-shot' || found.length < 2) return found[0];
      return found.reduce((a, b) => ((rankOf.get(b) ?? Infinity) < (rankOf.get(a) ?? Infinity) ? b : a));
    })
    .find(Boolean) ?? filtered[0];
  return { marks: filtered, reason: best?.reason ?? '', tanks: behavior.tanks };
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
