import {
  angleTo,
  closestWallHit,
  driveToward,
  isSegmentClear,
  normalizeAngle,
  safeDrivePoint,
  turnToward,
} from './navigation.js';

export const OPENING_FIRE_DELAY = 0.8;
const HIT_RADIUS = 16;

export function createDodgeMemory() {
  let direction = null;
  let origin = null;
  let started = 0;
  let until = 0;
  let resumeAt = 0;
  let chainReady = 0;
  return {
    begin(now, nextDirection, from) {
      direction = nextDirection;
      origin = { x: from.x, y: from.y };
      started = now;
      until = now + 1.85;
      chainReady = now + 1.15;
      resumeAt = until + 0.45;
      return direction;
    },
    hold(now, nextDirection, seconds = 0.8) {
      if (direction != null && now < until) return direction;
      direction = nextDirection;
      origin = null;
      started = now;
      until = now + seconds;
      chainReady = until;
      resumeAt = until + 0.55;
      return direction;
    },
    direction() {
      return direction;
    },
    hasOrigin() {
      return origin != null;
    },
    started() {
      return started;
    },
    traveled(self) {
      if (!origin) return 0;
      return Math.hypot(self.x - origin.x, self.y - origin.y);
    },
    breaking(now) {
      return direction != null && now < until;
    },
    canChain(now) {
      return now >= chainReady;
    },
    canBreak(now) {
      return now >= resumeAt;
    },
    retarget(nextDirection) {
      direction = nextDirection;
    },
    origin() {
      return origin ? { x: origin.x, y: origin.y } : null;
    },
    settling(now) {
      return origin != null && now >= until && now < resumeAt;
    },
    extend(now) {
      const cap = started + 2.6;
      const next = Math.min(cap, Math.max(until, now + 0.25));
      until = next;
      resumeAt = until + 0.55;
    },
  };
}

export function createAimLock() {
  let since = null;
  let angle = null;
  return {
    ready(now, solution) {
      if (solution == null) {
        since = null;
        angle = null;
        return false;
      }
      if (since == null || angle == null || Math.abs(normalizeAngle(solution - angle)) > 0.22) {
        since = now;
        angle = solution;
        return false;
      }
      return now - since >= 0.65;
    },
  };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function nearestEnemy(view) {
  let enemy = null;
  let best = Infinity;
  for (const tank of view.tanks) {
    if (tank.id === view.self.id || !tank.alive) continue;
    const gap = distance(view.self, tank);
    if (gap < best) {
      best = gap;
      enemy = tank;
    }
  }
  return enemy;
}

export function aimHits(self, angle, enemy, walls) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const rx = enemy.x - self.x;
  const ry = enemy.y - self.y;
  const along = rx * dx + ry * dy;
  if (along < 24) return false;
  const miss = Math.hypot(rx - dx * along, ry - dy * along);
  if (miss > HIT_RADIUS) return false;
  const end = { x: self.x + dx * (along - 8), y: self.y + dy * (along - 8) };
  return isSegmentClear(self, end, walls);
}

export function bankAim(self, enemy, walls) {
  let best = null;
  let bestScore = Infinity;
  for (const wall of walls ?? []) {
    const vertical = Math.abs(wall.x1 - wall.x2) <= 1e-6;
    const horizontal = Math.abs(wall.y1 - wall.y2) <= 1e-6;
    if (!vertical && !horizontal) continue;
    if (vertical && (self.x - wall.x1) * (enemy.x - wall.x1) <= 0) continue;
    if (horizontal && (self.y - wall.y1) * (enemy.y - wall.y1) <= 0) continue;
    const mirror = vertical
      ? { x: wall.x1 * 2 - enemy.x, y: enemy.y }
      : { x: enemy.x, y: wall.y1 * 2 - enemy.y };
    const hit = closestWallHit(self, mirror, [wall]);
    if (!hit || hit.t < 0.05 || hit.t > 0.97) continue;
    const impact = { x: hit.x, y: hit.y };
    if (vertical) {
      const low = Math.min(wall.y1, wall.y2) + 10;
      const high = Math.max(wall.y1, wall.y2) - 10;
      if (impact.y < low || impact.y > high) continue;
    } else {
      const low = Math.min(wall.x1, wall.x2) + 10;
      const high = Math.max(wall.x1, wall.x2) - 10;
      if (impact.x < low || impact.x > high) continue;
    }
    const others = walls.filter((candidate) => candidate !== wall);
    if (!isSegmentClear(self, impact, others)) continue;
    if (!isSegmentClear(impact, enemy, others)) continue;
    const score = distance(self, impact) + distance(impact, enemy);
    if (score < 90 || score > 1050 || score >= bestScore) continue;
    bestScore = score;
    best = angleTo(self.x, self.y, impact.x, impact.y);
  }
  return best;
}

function shotSolution(self, enemy, walls, allowBank) {
  const direct = angleTo(self.x, self.y, enemy.x, enemy.y);
  if (aimHits(self, direct, enemy, walls)) return direct;
  if (!allowBank) return null;
  const bank = bankAim(self, enemy, walls);
  return bank == null ? null : bank;
}

function reflectedVelocity(vx, vy, wall) {
  const horizontal = Math.abs(wall.x2 - wall.x1) >= Math.abs(wall.y2 - wall.y1);
  return horizontal ? { vx, vy: -vy } : { vx: -vx, vy };
}

function approachTime(self, x, y, vx, vy, horizon) {
  const speed2 = vx * vx + vy * vy;
  if (speed2 < 1600) return null;
  const time = ((self.x - x) * vx + (self.y - y) * vy) / speed2;
  if (time <= 0.02 || time > horizon) return null;
  const miss = Math.hypot(self.x - (x + vx * time), self.y - (y + vy * time));
  return miss <= 100 ? time : null;
}

export function imminentThreat(self, bullets, walls) {
  let best = null;
  for (const bullet of bullets ?? []) {
    if (!bullet || bullet.ownerId === self.id) continue;
    const speed = Math.hypot(bullet.vx, bullet.vy);
    if (speed < 40) continue;
    const dx = self.x - bullet.x;
    const dy = self.y - bullet.y;
    const gap = Math.hypot(dx, dy);
    const direct = approachTime(self, bullet.x, bullet.y, bullet.vx, bullet.vy, 2.2);
    let bounced = null;
    let bouncedVelocity = null;
    const reach = {
      x: bullet.x + bullet.vx * 1.6,
      y: bullet.y + bullet.vy * 1.6,
    };
    const hit = closestWallHit(bullet, reach, walls);
    if (hit && hit.t > 0.02 && hit.t < 0.98) {
      const reflected = reflectedVelocity(bullet.vx, bullet.vy, hit.wall);
      bounced = approachTime(self, hit.x, hit.y, reflected.vx, reflected.vy, 1.7);
      if (bounced != null) {
        bounced += hit.t * 1.6;
        bouncedVelocity = reflected;
      }
    }
    const closing = dx * bullet.vx + dy * bullet.vy;
    const veryClose = gap < 140 && (closing > 0 || direct != null || bounced != null);
    const beside = gap < 190 && closing > 0;
    const useBounce = bounced != null && (direct == null || bounced < direct);
    const time = useBounce ? bounced : direct;
    if (!veryClose && !beside && time == null) continue;
    const velocity = useBounce ? bouncedVelocity : { vx: bullet.vx, vy: bullet.vy };
    const urgency = time ?? gap / speed;
    if (!best || urgency < best.urgency) {
      best = { bullet, urgency, vx: velocity.vx, vy: velocity.vy };
    }
  }
  return best;
}

function measureReach(self, direction, walls) {
  let reach = 0;
  for (let travel = 24; travel <= 560; travel += 24) {
    const probe = {
      x: self.x + Math.cos(direction) * travel,
      y: self.y + Math.sin(direction) * travel,
    };
    if (probe.x < 32 || probe.x > 1168 || probe.y < 68 || probe.y > 632) break;
    if (probe.x > 1000 && probe.y < 190) break;
    if (!isSegmentClear(self, probe, walls)) break;
    reach = travel;
  }
  return reach;
}

function shotLineMiss(point, shot) {
  const speed = Math.hypot(shot.vx, shot.vy) || 1;
  const ux = shot.vx / speed;
  const uy = shot.vy / speed;
  const rx = point.x - shot.x;
  const ry = point.y - shot.y;
  const along = rx * ux + ry * uy;
  return Math.hypot(rx - ux * along, ry - uy * along);
}

function holdBelowCeiling(self, command) {
  if (self.y < 112 && Math.sin(self.heading) < -0.2) {
    return { ...command, throttle: 0 };
  }
  return command;
}

function trackAim(view, config, enemy, walls) {
  if (!config.aimLock || !enemy) return;
  const solution = shotSolution(view.self, enemy, walls, config.allowBank === true);
  config.aimLock.ready(view.time, solution);
}

function facingEnemy(self, enemy) {
  const bearing = angleTo(self.x, self.y, enemy.x, enemy.y);
  return Math.abs(normalizeAngle(bearing - self.heading)) < 0.7;
}

function campIntruder(self, enemy) {
  return Boolean(enemy) && distance(self, enemy) < 220;
}

const ROAM = [
  { x: 300, y: 230 },
  { x: 660, y: 230 },
  { x: 420, y: 470 },
  { x: 180, y: 350 },
  { x: 540, y: 590 },
  { x: 780, y: 470 },
];

const roams = new WeakMap();

function roamFor(key) {
  let roam = roams.get(key);
  if (!roam) {
    roam = { anchor: null, since: 0, until: 0, goal: null };
    roams.set(key, roam);
  }
  return roam;
}

function breakOrbit(view, config) {
  if (config.goal || !config.dodge) return null;
  const self = view.self;
  const roam = roamFor(config.dodge);
  if (view.time < roam.until && roam.goal) {
    if (distance(self, roam.goal) < 56) roam.until = 0;
    else return roam.goal;
  }
  if (!roam.anchor) {
    roam.anchor = { x: self.x, y: self.y };
    roam.since = view.time;
    return null;
  }
  if (distance(self, roam.anchor) > 170) {
    roam.anchor = { x: self.x, y: self.y };
    roam.since = view.time;
    return null;
  }
  if (view.time - roam.since < 8) return null;
  let goal = ROAM[0];
  let best = -1;
  for (const spot of ROAM) {
    const gap = distance(self, spot);
    if (gap > best) {
      best = gap;
      goal = spot;
    }
  }
  roam.goal = goal;
  roam.until = view.time + 5;
  roam.anchor = { x: self.x, y: self.y };
  roam.since = view.time;
  return goal;
}

function visibleEnemy(self, tanks, walls, range) {
  let best = null;
  let bestGap = range;
  for (const enemy of tanks ?? []) {
    if (!enemy?.alive || enemy.id === self.id) continue;
    const gap = distance(self, enemy);
    if (gap >= bestGap || !isSegmentClear(self, enemy, walls)) continue;
    best = enemy;
    bestGap = gap;
  }
  return best;
}

function stopped(self, enemy) {
  return {
    turn: 0,
    throttle: 0,
    aim: enemy ? angleTo(self.x, self.y, enemy.x, enemy.y) : self.turret,
    fire: false,
  };
}

function committedDash(self, direction, enemy, walls) {
  if (measureReach(self, direction, walls) < 36) return stopped(self, enemy);
  return evadeCommand(self, direction, enemy, true);
}

function evadeCommand(self, direction, enemy, burst = false) {
  const aim = enemy ? angleTo(self.x, self.y, enemy.x, enemy.y) : self.turret;
  if (burst) {
    return { turn: 0, throttle: 1, snap: direction, aim, fire: false, burst: true };
  }
  const error = normalizeAngle(direction - self.heading);
  const absError = Math.abs(error);
  if (absError > 2.4) {
    return { turn: 0, throttle: -1, aim, fire: false };
  }
  const movement = driveToward(
    self,
    {
      x: self.x + Math.cos(direction) * 320,
      y: self.y + Math.sin(direction) * 320,
    },
    absError > 0.28 ? 0 : 1,
    0.08,
  );
  return { ...movement, aim, fire: false };
}

function openingAlong(self, direction, reach, walls) {
  let best = 0;
  const limit = Math.min(reach, 220);
  for (let travel = 40; travel <= limit; travel += 40) {
    const point = {
      x: self.x + Math.cos(direction) * travel,
      y: self.y + Math.sin(direction) * travel,
    };
    best = Math.max(
      best,
      measureReach(point, direction + Math.PI / 2, walls),
      measureReach(point, direction - Math.PI / 2, walls),
    );
  }
  return best;
}

function intoRightHall(self, direction, reach) {
  if (self.x > 1080) return false;
  const step = Math.min(Math.max(reach, 48), 160);
  const x = self.x + Math.cos(direction) * step;
  const y = self.y + Math.sin(direction) * step;
  if (x > 1060) return true;
  return x > 1000 && y > 300 && y > self.y + 50;
}

function dashDirection(self, shot, walls) {
  const angle = Math.atan2(shot.vy, shot.vx);
  const nowMiss = shotLineMiss(self, shot);
  const ranked = [];
  for (const direction of [angle + Math.PI / 2, angle - Math.PI / 2, angle + Math.PI, angle]) {
    const reach = measureReach(self, direction, walls);
    if (reach < 36) continue;
    const sample = Math.min(reach, 150);
    const dest = {
      x: self.x + Math.cos(direction) * sample,
      y: self.y + Math.sin(direction) * sample,
    };
    const missGain = shotLineMiss(dest, shot) - nowMiss;
    const toward = Math.cos(direction) * (shot.x - self.x) + Math.sin(direction) * (shot.y - self.y);
    const exitRoom = openingAlong(self, direction, reach, walls);
    const funnel = intoRightHall(self, direction, reach);
    const offLine = missGain >= 16 && reach >= 48;
    const longEscape = !offLine && toward < 12 && reach >= 180;
    const usable = toward <= 24 && (offLine || longEscape);
    const score = (offLine ? 420 + missGain * 3 : 0) + reach * 1.35 + Math.min(exitRoom, 160) * 0.15;
    ranked.push({ direction, reach, toward, funnel, usable, score });
  }
  const clear = ranked.filter((option) => option.usable && !option.funnel);
  if (clear.length) return clear.sort((a, b) => b.score - a.score)[0].direction;
  const outside = ranked.filter((option) => !option.funnel && option.toward < 36 && option.reach >= 48);
  if (outside.length) return outside.sort((a, b) => b.reach - a.reach)[0].direction;
  const usable = ranked.filter((option) => option.usable);
  if (usable.length) return usable.sort((a, b) => b.score - a.score)[0].direction;
  const lateral = [angle + Math.PI / 2, angle - Math.PI / 2]
    .map((direction) => ({ direction, reach: measureReach(self, direction, walls) }))
    .sort((a, b) => b.reach - a.reach)[0];
  return lateral.direction;
}

function shotPassed(origin, shot) {
  if (!origin) return true;
  const speed = Math.hypot(shot.vx, shot.vy) || 1;
  const along = ((origin.x - shot.x) * shot.vx + (origin.y - shot.y) * shot.vy) / speed;
  return along < -18;
}

function dodgeDirection(self, bullet, walls) {
  return dashDirection(self, bullet, walls);
}

function continuationDirection(self, shot, walls, current) {
  const nowMiss = shotLineMiss(self, shot);
  const angle = Math.atan2(shot.vy, shot.vx);
  let best = null;
  const options = [
    angle + Math.PI / 2,
    angle - Math.PI / 2,
    angle + Math.PI,
    angle,
    0,
    Math.PI / 2,
    Math.PI,
    -Math.PI / 2,
  ];
  for (const direction of options) {
    const turnAway = Math.abs(normalizeAngle(direction - current));
    if (turnAway < 0.45 || turnAway > 2.4) continue;
    const reach = measureReach(self, direction, walls);
    if (reach < 150 || intoRightHall(self, direction, reach)) continue;
    const sample = Math.min(reach, 220);
    const dest = {
      x: self.x + Math.cos(direction) * sample,
      y: self.y + Math.sin(direction) * sample,
    };
    const toward = Math.cos(direction) * (shot.x - self.x) + Math.sin(direction) * (shot.y - self.y);
    if (toward > 20) continue;
    if (shotLineMiss(dest, shot) + 12 < nowMiss) continue;
    const score = reach + Math.max(0, shotLineMiss(dest, shot) - nowMiss) * 2;
    if (!best || score > best.score) best = { direction, score };
  }
  return best ? best.direction : null;
}

export function decideCombat(view, config) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const enemy = nearestEnemy(view);
  const threat = imminentThreat(self, view.bullets, walls);
  if (threat && config.dodge) {
    const shot = { ...threat.bullet, vx: threat.vx, vy: threat.vy };
    const dashing = config.dodge.breaking(view.time) && config.dodge.hasOrigin();
    if (!dashing) {
      config.dodge.begin(view.time, dashDirection(self, shot, walls), self);
    } else {
      const current = config.dodge.direction();
      if (!shotPassed(config.dodge.origin(), shot)) config.dodge.extend(view.time);
      const remaining = measureReach(self, current, walls);
      if (remaining < 36) {
        const next = continuationDirection(self, shot, walls, current);
        if (next != null) config.dodge.retarget(next);
      }
    }
    trackAim(view, config, enemy, walls);
    return committedDash(self, config.dodge.direction(), enemy, walls);
  }
  if (config.dodge?.breaking(view.time)) {
    trackAim(view, config, enemy, walls);
    if (config.dodge.hasOrigin()) {
      const current = config.dodge.direction();
      if (measureReach(self, current, walls) < 36) {
        const next = continuationDirection(self, { x: self.x, y: self.y, vx: Math.cos(current), vy: Math.sin(current) }, walls, current);
        if (next != null) config.dodge.retarget(next);
      }
      if (measureReach(self, config.dodge.direction(), walls) < 36) return stopped(self, enemy);
      return evadeCommand(self, config.dodge.direction(), enemy, true);
    }
    return evadeCommand(self, config.dodge.direction(), enemy, false);
  }
  if (config.dodge?.settling(view.time)) {
    return {
      turn: 0,
      throttle: 0,
      aim: enemy ? angleTo(self.x, self.y, enemy.x, enemy.y) : self.turret,
      fire: false,
    };
  }

  const living = view.tanks.filter((tank) => tank.id !== self.id && tank.alive).length;
  const camping = config.campUntil && view.time < config.campUntil && living > 2;
  const intruder = camping && campIntruder(self, enemy);
  if (camping && !intruder) {
    return {
      turn: turnToward(self.heading, Math.PI / 2, 0.5),
      throttle: 0,
      aim: enemy ? angleTo(self.x, self.y, enemy.x, enemy.y) : self.turret,
      fire: false,
    };
  }

  const watcher = config.cover ? visibleEnemy(self, view.tanks, walls, 420) : null;
  if (watcher && config.dodge && !intruder) {
    const incoming = angleTo(watcher.x, watcher.y, self.x, self.y);
    const direction = config.dodge.hold(view.time, dodgeDirection(
      self,
      { x: watcher.x, y: watcher.y, vx: Math.cos(incoming), vy: Math.sin(incoming) },
      walls,
    ), 0.8);
    trackAim(view, config, watcher, walls);
    return evadeCommand(self, direction, watcher);
  }

  const linedUp = config.breakLine !== false
    && config.dodge
    && config.dodge.canBreak(view.time)
    && !intruder
    && enemy
    && distance(self, enemy) < 270
    && isSegmentClear(self, enemy, walls)
    && facingEnemy(self, enemy);
  if (linedUp) {
    const incoming = angleTo(enemy.x, enemy.y, self.x, self.y);
    const direction = config.dodge.hold(view.time, dodgeDirection(
      self,
      { x: enemy.x, y: enemy.y, vx: Math.cos(incoming), vy: Math.sin(incoming) },
      walls,
    ), 0.8);
    trackAim(view, config, enemy, walls);
    return evadeCommand(self, direction, enemy);
  }

  const destination = breakOrbit(view, config) ?? config.goal ?? enemy;
  if (!destination || !config.navigator) {
    return { turn: 0, throttle: 0, aim: self.turret, fire: false };
  }
  const routePoint = config.navigator.next(self, destination, view.map);
  const route = safeDrivePoint(self, routePoint);
  const gap = distance(self, route);
  const movement = driveToward(
    self,
    route,
    gap < 24 ? 0 : (config.throttle ?? 1),
    config.turnScale ?? 0.48,
  );
  const solution = enemy ? shotSolution(self, enemy, walls, config.allowBank === true) : null;
  const aim = solution ?? (enemy ? angleTo(self.x, self.y, enemy.x, enemy.y) : self.turret);
  const aligned = Math.abs(normalizeAngle(aim - self.turret)) < 0.18;
  const held = config.aimLock ? config.aimLock.ready(view.time, solution) : solution != null;
  return holdBelowCeiling(self, {
    ...movement,
    aim,
    fire: held && view.time >= OPENING_FIRE_DELAY && self.cooldown <= 0 && aligned,
  });
}
