import {
  angleTo,
  closestWallHit,
  driveToward,
  isSegmentClear,
  normalizeAngle,
  safeDrivePoint,
  turnToward,
} from './navigation.js';

export const OPENING_FIRE_DELAY = 0.12;
const HIT_RADIUS = 16;
const GRAZE = 21;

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
    note(angle) {
      direction = angle;
    },
    prefer() {
      return direction;
    },
  };
}

export function createAimLock() {
  let since = null;
  let angle = null;
  return {
    ready(now, solution, settle = 0.05) {
      if (solution == null) {
        since = null;
        angle = null;
        return false;
      }
      if (since == null || angle == null || Math.abs(normalizeAngle(solution - angle)) > 0.7) {
        since = now;
        angle = solution;
        return false;
      }
      angle = solution;
      return now - since >= settle;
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

function fleesIntoRightHall(self, dest) {
  if (self.x > 1080) return false;
  if (dest.x > 1060) return true;
  return dest.x > 1000 && dest.y > 300 && dest.y > self.y + 36;
}

function standable(self, point, walls) {
  if (point.x < 30 || point.x > 1170 || point.y < 66 || point.y > 634) return false;
  if (point.x > 1000 && point.y < 190) return false;
  if (fleesIntoRightHall(self, point)) return false;
  return isSegmentClear(self, point, walls);
}

function pointClears(point, threats) {
  return threats.every((shot) => shotLineMiss(point, shot) >= GRAZE);
}

function collectThreats(self, bullets, walls) {
  const threats = [];
  for (const bullet of bullets ?? []) {
    if (!bullet || bullet.ownerId === self.id) continue;
    const direct = approachTime(self, bullet.x, bullet.y, bullet.vx, bullet.vy, 1.25);
    if (direct != null && shotLineMiss(self, bullet) < 48) {
      threats.push({ x: bullet.x, y: bullet.y, vx: bullet.vx, vy: bullet.vy });
    }
    const reach = { x: bullet.x + bullet.vx * 1.3, y: bullet.y + bullet.vy * 1.3 };
    const hit = closestWallHit(bullet, reach, walls);
    if (!hit || hit.t <= 0.02 || hit.t >= 0.98) continue;
    const reflected = reflectedVelocity(bullet.vx, bullet.vy, hit.wall);
    const bounced = approachTime(self, hit.x, hit.y, reflected.vx, reflected.vy, 1.05);
    if (bounced == null) continue;
    const shot = { x: hit.x, y: hit.y, vx: reflected.vx, vy: reflected.vy };
    if (shotLineMiss(self, shot) < 48) threats.push(shot);
  }
  return threats;
}

function clearanceShift(self, threats, walls, preferAngle) {
  const radii = [12, 18, 24, 32, 42];
  for (const radius of radii) {
    let best = null;
    for (let i = 0; i < 16; i += 1) {
      const angle = (Math.PI * 2 * i) / 16;
      const point = {
        x: self.x + Math.cos(angle) * radius,
        y: self.y + Math.sin(angle) * radius,
      };
      if (!pointClears(point, threats) || !standable(self, point, walls)) continue;
      const stick = preferAngle == null ? 0 : Math.cos(angle - preferAngle);
      const forward = Math.cos(angle - self.heading) * 0.2;
      const score = stick + forward;
      if (!best || score > best.score) best = { point, angle, score };
    }
    if (best) return best;
  }
  return null;
}

function segmentClears(from, to, threats) {
  for (let step = 0; step <= 4; step += 1) {
    const t = step / 4;
    const point = {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    };
    if (!pointClears(point, threats)) return false;
  }
  return true;
}

function sameSideShift(self, routePoint, threats) {
  let x = routePoint.x;
  let y = routePoint.y;
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false;
    for (const shot of threats) {
      if (shotLineMiss({ x, y }, shot) >= GRAZE) continue;
      const speed = Math.hypot(shot.vx, shot.vy) || 1;
      const ux = shot.vx / speed;
      const uy = shot.vy / speed;
      let px = -uy;
      let py = ux;
      const side = (self.x - shot.x) * px + (self.y - shot.y) * py;
      if (side < 0) {
        px = -px;
        py = -py;
      }
      const along = (x - shot.x) * ux + (y - shot.y) * uy;
      x = shot.x + ux * along + px * (GRAZE + 2);
      y = shot.y + uy * along + py * (GRAZE + 2);
      moved = true;
    }
    if (!moved) break;
  }
  return { x, y };
}

function shotIntent(view, config, enemy, walls) {
  const self = view.self;
  const fallback = enemy ? angleTo(self.x, self.y, enemy.x, enemy.y) : self.turret;
  if (!enemy) return { aim: self.turret, fire: false };
  const solution = shotSolution(self, enemy, walls, config.allowBank === true);
  const aim = solution ?? fallback;
  const settle = config.patient ? 0.2 : 0.05;
  if (solution == null) {
    config.aimLock?.ready(view.time, null, settle);
    return { aim, fire: false };
  }
  const limit = config.patient ? 0.32 : 0.55;
  const aligned = Math.abs(normalizeAngle(solution - self.turret)) < limit;
  const held = config.aimLock ? config.aimLock.ready(view.time, solution, settle) : aligned;
  const fire = view.time >= OPENING_FIRE_DELAY && self.cooldown <= 0 && aligned && held;
  return { aim, fire };
}

function cruiseThrottle(config) {
  const throttle = Number(config.throttle);
  return Number.isFinite(throttle) ? Math.max(0, Math.min(1, throttle)) : 1;
}

export function decideCombat(view, config) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const enemy = nearestEnemy(view);
  const intent = shotIntent(view, config, enemy, walls);
  const threats = collectThreats(self, view.bullets, walls);
  const living = view.tanks.filter((tank) => tank.id !== self.id && tank.alive).length;
  const camping = config.campUntil && view.time < config.campUntil && living > 2;
  const intruder = camping && campIntruder(self, enemy);
  const holdingCamp = camping && !intruder;
  const destination = holdingCamp ? null : (breakOrbit(view, config) ?? config.goal ?? enemy);
  let routePoint = null;
  if (destination && config.navigator) {
    routePoint = safeDrivePoint(self, config.navigator.next(self, destination, view.map));
  }

  if (threats.length && config.dodge) {
    const prefer = config.dodge.prefer?.() ?? null;
    let steer = null;
    if (!pointClears(self, threats)) {
      steer = clearanceShift(self, threats, walls, prefer)?.point ?? null;
    } else if (routePoint && !segmentClears(self, routePoint, threats)) {
      const shifted = sameSideShift(self, routePoint, threats);
      if (segmentClears(self, shifted, threats) && standable(self, shifted, walls)) {
        steer = shifted;
      } else {
        const angle = Math.atan2(routePoint.y - self.y, routePoint.x - self.x);
        for (const radius of [18, 28, 40]) {
          const point = {
            x: self.x + Math.cos(angle) * radius,
            y: self.y + Math.sin(angle) * radius,
          };
          if (segmentClears(self, point, threats) && standable(self, point, walls)) {
            steer = point;
            break;
          }
        }
      }
    }
    if (steer && distance(self, steer) >= 6) {
      config.dodge.note?.(Math.atan2(steer.y - self.y, steer.x - self.x));
      const movement = driveToward(self, steer, cruiseThrottle(config), config.turnScale ?? 0.45);
      return holdBelowCeiling(self, { ...movement, aim: intent.aim, fire: intent.fire });
    }
    if (!pointClears(self, threats) || (routePoint && !segmentClears(self, routePoint, threats))) {
      return holdBelowCeiling(self, { turn: 0, throttle: 0, aim: intent.aim, fire: intent.fire });
    }
  }

  if (holdingCamp) {
    return {
      turn: turnToward(self.heading, Math.PI / 2, 0.5),
      throttle: 0,
      aim: intent.aim,
      fire: intent.fire,
    };
  }

  if (!destination || !config.navigator || !routePoint) {
    return { turn: 0, throttle: 0, aim: intent.aim, fire: intent.fire };
  }
  const gap = distance(self, routePoint);
  const movement = driveToward(
    self,
    routePoint,
    gap < 24 ? 0 : cruiseThrottle(config),
    config.turnScale ?? 0.48,
  );
  return holdBelowCeiling(self, { ...movement, aim: intent.aim, fire: intent.fire });
}
