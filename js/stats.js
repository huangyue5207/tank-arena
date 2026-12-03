import { STATIONARY_THRESHOLD } from './physics.js';

function formatSeconds1(seconds) {
  return seconds.toFixed(1);
}

export function createStatsCollector(tankIds) {
  return {
    tankIds: [...tankIds],
    ticks: [],
    firstShot: {},
    kills: [],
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
}

export function recordEvents(collector, events) {
  for (const ev of events ?? []) {
    if (ev.type === 'fire') {
      if (collector.firstShot[ev.tankId] === undefined) {
        collector.firstShot[ev.tankId] = ev.time;
      }
    } else if (ev.type === 'kill') {
      collector.kills.push({
        time: ev.time,
        killerId: ev.killerId,
        victimId: ev.victimId,
        bounces: ev.bounces,
      });
    }
  }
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
