import { BULLET_RADIUS, STATIONARY_THRESHOLD, TANK_RADIUS, TICK_DT } from './physics.js';

const NEAR_BULLET = 78;
const HIT_RADIUS = TANK_RADIUS + BULLET_RADIUS;
const DODGE_SAMPLE = 0.1;
const MODE_NAMES = ['dodge', 'kite', 'chase', 'hold', 'route'];
const EVENT_RANK = { mode: 0, fire: 1, kill: 2 };

function emptyBehavior() {
  const modes = {};
  for (const name of MODE_NAMES) modes[name] = 0;
  return {
    distance: 0,
    movingTime: 0,
    aliveTime: 0,
    idleStreak: 0,
    longestIdle: 0,
    nearBulletIdle: 0,
    shots: 0,
    mode: null,
    modes,
    dodge: null,
    last: null,
  };
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function rayApproach(tank, bullet) {
  const speed = Math.hypot(bullet.vx, bullet.vy);
  if (speed < 1e-6) return null;
  const ux = bullet.vx / speed;
  const uy = bullet.vy / speed;
  const along = (tank.x - bullet.x) * ux + (tank.y - bullet.y) * uy;
  if (along < 0) return null;
  const px = bullet.x + ux * along;
  const py = bullet.y + uy * along;
  return { miss: Math.hypot(tank.x - px, tank.y - py) };
}

function formatSeconds1(seconds) {
  return seconds.toFixed(1);
}

export function createStatsCollector(tankIds) {
  return {
    tankIds: [...tankIds],
    ticks: [],
    firstShot: {},
    kills: [],
    behavior: Object.fromEntries(tankIds.map((id) => [id, emptyBehavior()])),
    behaviorEvents: [],
    dodges: [],
  };
}

export function recordTick(collector, world) {
  const speeds = {};
  const minEnemy = {};
  for (const tank of world.tanks) {
    speeds[tank.id] = tank.speed;
    let min = Infinity;
    for (const b of world.bullets ?? []) {
      if (b.ownerId === tank.id) continue;
      if (!tank.alive) continue;
      const d = Math.hypot(b.x - tank.x, b.y - tank.y);
      if (d < min) min = d;
    }
    minEnemy[tank.id] = min;
  }
  collector.ticks.push({ time: world.time, speeds, minEnemy });
  if (!collector.behavior) return;
  for (const tank of world.tanks) {
    const row = collector.behavior[tank.id];
    if (!row) continue;
    const prev = row.last;
    if (tank.alive || prev?.alive) {
      if (prev) row.distance += Math.hypot(tank.x - prev.x, tank.y - prev.y);
      row.aliveTime += TICK_DT;
      const speed = tank.speed ?? 0;
      if (speed < STATIONARY_THRESHOLD) {
        row.idleStreak += TICK_DT;
        if (row.idleStreak > row.longestIdle) row.longestIdle = row.idleStreak;
        if ((minEnemy[tank.id] ?? Infinity) < NEAR_BULLET) row.nearBulletIdle += TICK_DT;
      } else {
        row.idleStreak = 0;
        row.movingTime += TICK_DT;
      }
    }
    row.last = { x: tank.x, y: tank.y, alive: tank.alive };
  }
}

export function recordEvents(collector, events) {
  for (const ev of events ?? []) {
    if (ev.type === 'fire') {
      if (collector.firstShot[ev.tankId] === undefined) {
        collector.firstShot[ev.tankId] = ev.time;
      }
      const row = collector.behavior?.[ev.tankId];
      if (row) row.shots += 1;
      collector.behaviorEvents?.push({ t: ev.time, type: 'fire', tank: ev.tankId });
    } else if (ev.type === 'kill') {
      collector.kills.push({
        time: ev.time,
        killerId: ev.killerId,
        victimId: ev.victimId,
        bounces: ev.bounces,
      });
      collector.behaviorEvents?.push({
        t: ev.time,
        type: 'kill',
        killer: ev.killerId,
        victim: ev.victimId,
        bounces: ev.bounces,
      });
    }
  }
}

export function recordModes(collector, commands, time, dt = TICK_DT) {
  if (!collector.behavior) return;
  for (const [id, command] of Object.entries(commands ?? {})) {
    const mode = command?.mode;
    const row = collector.behavior[id];
    if (!row || !MODE_NAMES.includes(mode)) continue;
    row.modes[mode] += dt;
    if (row.mode === mode) continue;
    row.mode = mode;
    collector.behaviorEvents.push({ t: time, type: 'mode', tank: id, mode });
  }
}

function dodgePoint(time, tank) {
  return [round3(time), round1(tank.x), round1(tank.y), round3(tank.heading ?? 0)];
}

function openDodge(id, note, time, dt) {
  const t0 = round3(time - dt);
  const threats = (note?.threats ?? []).map((shot) => ({
    id: shot.id ?? null,
    ownerId: shot.ownerId ?? null,
    x: round1(shot.x),
    y: round1(shot.y),
    vx: round1(shot.vx),
    vy: round1(shot.vy),
    bounces: shot.bounces ?? 0,
    primary: shot.primary === true,
  }));
  const path = Number.isFinite(note?.x)
    ? [[t0, round1(note.x), round1(note.y), round3(note.heading ?? 0)]]
    : [];
  return {
    tank: id,
    t0,
    lastTime: t0,
    threats,
    threatIds: new Set(threats.map((shot) => shot.id).filter((bulletId) => bulletId != null)),
    primary: threats.find((shot) => shot.primary)?.id ?? threats[0]?.id ?? null,
    closest: Infinity,
    path,
    tip: path[0] ?? null,
  };
}

function trackDodge(episode, time, tank) {
  const point = dodgePoint(time, tank);
  episode.tip = point;
  episode.lastTime = point[0];
  const last = episode.path[episode.path.length - 1];
  if (!last || time - last[0] >= DODGE_SAMPLE - 1e-9) episode.path.push(point);
}

function sealDodge(episode) {
  const last = episode.path[episode.path.length - 1];
  if (episode.tip && (!last || last[0] !== episode.tip[0])) episode.path.push(episode.tip);
}

function noteDodgeDistance(episode, tank, world) {
  if (!tank) return;
  for (const bullet of world.bullets ?? []) {
    if (!episode.threatIds.has(bullet.id)) continue;
    const gap = Math.hypot(tank.x - bullet.x, tank.y - bullet.y);
    if (gap < episode.closest) episode.closest = gap;
  }
}

function bulletStillHits(episode, tank, world) {
  if (!tank) return false;
  for (const bullet of world.bullets ?? []) {
    if (!episode.threatIds.has(bullet.id)) continue;
    const approach = rayApproach(tank, bullet);
    if (approach && approach.miss <= HIT_RADIUS) return true;
  }
  return false;
}

function killingBullet(events, tankId) {
  for (const event of events ?? []) {
    if (event.type === 'kill' && event.victimId === tankId) return event.bulletId ?? null;
  }
  return null;
}

function finishDodge(collector, row, episode, outcome) {
  sealDodge(episode);
  collector.dodges.push({
    tank: episode.tank,
    t0: episode.t0,
    t1: episode.lastTime,
    outcome,
    primary: episode.primary,
    closest: episode.closest === Infinity ? null : round1(episode.closest),
    threats: episode.threats,
    path: episode.path,
  });
  row.dodge = null;
}

export function recordDodges(collector, commands, world, events, dt = TICK_DT) {
  if (!collector.behavior || !collector.dodges) return;
  const time = world.time;
  for (const id of collector.tankIds) {
    const row = collector.behavior[id];
    if (!row) continue;
    const tank = world.tanks.find((item) => item.id === id);
    const command = commands?.[id];
    const dodging = command?.mode === 'dodge';
    const killerBullet = killingBullet(events, id);
    if (dodging) {
      if (!row.dodge) row.dodge = openDodge(id, command.dodge, time, dt);
      const episode = row.dodge;
      if (tank) {
        noteDodgeDistance(episode, tank, world);
        trackDodge(episode, time, tank);
      }
      if (killerBullet != null && episode.threatIds.has(killerBullet)) {
        episode.closest = Math.min(episode.closest, HIT_RADIUS);
        finishDodge(collector, row, episode, 'hit');
      } else if (tank && !tank.alive) {
        finishDodge(collector, row, episode, 'dodged');
      }
      continue;
    }
    if (!row.dodge) continue;
    const outcome = killerBullet != null && row.dodge.threatIds.has(killerBullet)
      ? 'hit'
      : (bulletStillHits(row.dodge, tank, world) ? 'interrupted' : 'dodged');
    if (outcome === 'hit') row.dodge.closest = Math.min(row.dodge.closest, HIT_RADIUS);
    finishDodge(collector, row, row.dodge, outcome);
  }
}

export function closeOpenDodges(collector, world) {
  if (!collector.behavior) return;
  for (const id of collector.tankIds) {
    const row = collector.behavior[id];
    if (!row?.dodge) continue;
    const tank = world.tanks.find((item) => item.id === id);
    const outcome = bulletStillHits(row.dodge, tank, world) ? 'interrupted' : 'dodged';
    finishDodge(collector, row, row.dodge, outcome);
  }
}

export function buildBehaviorLog(collector, { gameIndex, winnerId, drawIds, duration, aliveIds }) {
  const alive = new Set(aliveIds ?? []);
  const tanks = {};
  for (const id of collector.tankIds) {
    const row = collector.behavior[id];
    const death = collector.kills.find((kill) => kill.victimId === id) ?? null;
    const modes = {};
    for (const name of MODE_NAMES) modes[name] = round3(row.modes[name]);
    tanks[id] = {
      survival: round3(death ? death.time : duration),
      alive: alive.has(id),
      kills: collector.kills.filter((kill) => kill.killerId === id && kill.killerId !== kill.victimId).length,
      shots: row.shots,
      firstShot: collector.firstShot[id] == null ? null : round3(collector.firstShot[id]),
      distance: round3(row.distance),
      movingRatio: row.aliveTime > 0 ? round3(row.movingTime / row.aliveTime) : 0,
      longestIdle: round3(row.longestIdle),
      death: death
        ? { killer: death.killerId, bounces: death.bounces, self: death.killerId === id }
        : null,
      nearBulletIdle: round3(row.nearBulletIdle),
      modes,
    };
  }
  const events = [...collector.behaviorEvents]
    .map((event) => ({ ...event, t: round3(event.t) }))
    .sort((a, b) => a.t - b.t
      || EVENT_RANK[a.type] - EVENT_RANK[b.type]
      || String(a.tank ?? a.victim ?? '').localeCompare(String(b.tank ?? b.victim ?? '')));
  return {
    gameIndex,
    duration: round3(duration),
    outcome: winnerId ? 'win' : 'draw',
    winnerId: winnerId ?? null,
    drawIds: [...(drawIds ?? [])],
    tanks,
    events,
    dodges: [...(collector.dodges ?? [])],
  };
}

export function formatTimer(seconds) {
  const clamped = Math.max(0, seconds);
  const minutes = Math.floor(clamped / 60);
  const rem = clamped - minutes * 60;
  const whole = Math.floor(rem);
  const tenth = Math.round((rem - whole) * 10);
  let s = whole;
  let t = tenth;
  let m = minutes;
  if (t === 10) {
    t = 0;
    s += 1;
  }
  if (s === 60) {
    s = 0;
    m += 1;
  }
  return `${m}:${String(s).padStart(2, '0')}.${t}`;
}

export function formatKillLogLine(entry, nameOf) {
  const base = `${formatSeconds1(entry.time)}秒 ${nameOf(entry.killerId)} 击杀 ${nameOf(entry.victimId)}`;
  if (entry.bounces > 0) return `${base}，${entry.bounces} 次反弹`;
  return base;
}

export function formatBehaviorLine({
  name,
  duration,
  idleRatio,
  firstShotTime,
  minEnemyBulletDistance,
}) {
  const pct = Math.round(idleRatio * 100);
  const shotPart =
    firstShotTime === null || firstShotTime === undefined
      ? '整局未开火'
      : `第 ${formatSeconds1(firstShotTime)} 秒才第一次开火`;
  const distPart =
    minEnemyBulletDistance === null || minEnemyBulletDistance === undefined
      ? '最近一颗敌弹离它 无'
      : `最近一颗敌弹离它 ${formatSeconds1(minEnemyBulletDistance)} 像素`;
  return `${name}: 前 60% 的时间里 ${pct}% 原地不动，${shotPart}，${distPart}`;
}

export function buildResults(collector, { winnerId, drawIds, duration, nameOf }) {
  const title =
    winnerId
      ? `本局结果：${nameOf(winnerId)} 获胜 (${formatSeconds1(duration)} 秒)`
      : `本局结果：平局 (${formatSeconds1(duration)} 秒)`;
  let behaviorLine = null;
  if (winnerId) {
    const cutoff = duration * 0.6;
    const windowTicks = collector.ticks.filter((t) => t.time <= cutoff + 1e-9);
    const idleCount = windowTicks.filter(
      (t) => (t.speeds[winnerId] ?? 0) < STATIONARY_THRESHOLD,
    ).length;
    const idleRatio = windowTicks.length === 0 ? 0 : idleCount / windowTicks.length;
    const firstShotTime = collector.firstShot[winnerId] ?? null;
    let minDist = Infinity;
    for (const t of collector.ticks) {
      const d = t.minEnemy[winnerId];
      if (d !== undefined && d < minDist) minDist = d;
    }
    behaviorLine = formatBehaviorLine({
      name: nameOf(winnerId),
      duration,
      idleRatio,
      firstShotTime,
      minEnemyBulletDistance: minDist === Infinity ? null : minDist,
    });
  }
  return {
    title,
    behaviorLine,
    killLogLines: collector.kills.map((k) => formatKillLogLine(k, nameOf)),
    winnerId,
    drawIds: [...(drawIds ?? [])],
  };
}
