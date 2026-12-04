import {
  angleTo,
  cellOpenings,
  closestWallHit,
  createPathFollower,
  driveToward,
  isSegmentClear,
  normalizeAngle,
  safeDrivePoint,
  turnToward,
} from './navigation.js';
import { CELL, ORIGIN_Y, clearance, mulberry32 } from './map.js';
import { BULLET_SPEED, BULLET_MAX_LIFE, MAX_RICOCHETS, MAX_SPEED } from './physics.js';

export const OPENING_FIRE_DELAY = 0.12;
const HIT_RADIUS = 16;
function shotRange() {
  return BULLET_SPEED * BULLET_MAX_LIFE;
}

export function createDodgeMemory() {
  let direction = null;
  return {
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

function hashId(id) {
  let hash = 2166136261;
  for (const char of String(id ?? 'tank')) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createMind(agent = {}) {
  return {
    id: agent.id,
    navigator: createPathFollower(),
    dodge: createDodgeMemory(),
    aimLock: createAimLock(),
    rng: mulberry32(hashId(agent.id)),
    aimError: 0,
    seen: new Map(),
    seenAt: null,
    threatSince: null,
    lastDodgeAt: -Infinity,
  };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function perceive(view, mind) {
  if (mind.seenAt === view.time) return;
  const dt = mind.seenAt == null ? 0 : view.time - mind.seenAt;
  for (const tank of view.tanks) {
    if (tank.id === view.self.id) continue;
    const last = mind.seen.get(tank.id);
    let vx = 0;
    let vy = 0;
    if (last && dt > 0 && dt < 0.5 && tank.alive) {
      vx = last.vx * 0.5 + ((tank.x - last.x) / dt) * 0.5;
      vy = last.vy * 0.5 + ((tank.y - last.y) / dt) * 0.5;
    }
    mind.seen.set(tank.id, { x: tank.x, y: tank.y, vx, vy });
  }
  mind.seenAt = view.time;
}

export function livingEnemies(view) {
  return view.tanks.filter((tank) => tank.id !== view.self.id && tank.alive);
}

export function nearestEnemy(view) {
  let enemy = null;
  let best = Infinity;
  for (const tank of livingEnemies(view)) {
    const gap = distance(view.self, tank);
    if (gap < best) {
      best = gap;
      enemy = tank;
    }
  }
  return enemy;
}

export function findTank(view, id) {
  if (id == null) return null;
  return livingEnemies(view).find((tank) => tank.id === id) ?? null;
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

export function hasDirectLine(self, enemy, walls) {
  return aimHits(self, angleTo(self.x, self.y, enemy.x, enemy.y), enemy, walls);
}

function turretOn(tank, point, tolerance) {
  const bearing = angleTo(tank.x, tank.y, point.x, point.y);
  return Math.abs(normalizeAngle(bearing - tank.turret)) < tolerance;
}

export function exposure(view, point, ignore = []) {
  const walls = view.map?.walls ?? [];
  let risk = 0;
  for (const tank of livingEnemies(view)) {
    if (ignore.includes(tank.id)) continue;
    if (distance(tank, point) > shotRange()) continue;
    if (!isSegmentClear(tank, point, walls)) continue;
    risk += turretOn(tank, point, 0.45) ? 1.5 : 1;
  }
  return risk;
}

export function isEngaged(view, tank) {
  const walls = view.map?.walls ?? [];
  for (const other of view.tanks) {
    if (!other.alive || other.id === tank.id || other.id === view.self.id) continue;
    if (distance(other, tank) > shotRange()) continue;
    if (!isSegmentClear(other, tank, walls)) continue;
    if (turretOn(tank, other, 0.4) || turretOn(other, tank, 0.4)) return true;
  }
  return false;
}

export function bankShots(self, enemy, walls) {
  const shots = [];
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
    const along = vertical ? impact.y : impact.x;
    const low = vertical ? Math.min(wall.y1, wall.y2) : Math.min(wall.x1, wall.x2);
    const high = vertical ? Math.max(wall.y1, wall.y2) : Math.max(wall.x1, wall.x2);
    const margin = Math.min(along - low, high - along);
    if (margin < 10) continue;
    const others = walls.filter((candidate) => candidate !== wall);
    if (!isSegmentClear(self, impact, others)) continue;
    if (!isSegmentClear(impact, enemy, others)) continue;
    const length = distance(self, impact) + distance(impact, enemy);
    if (length < 90 || length > 1050) continue;
    const first = distance(self, impact) || 1;
    const incidence = vertical
      ? Math.abs(impact.x - self.x) / first
      : Math.abs(impact.y - self.y) / first;
    const quality = 0.5 * incidence
      + 0.3 * Math.min(1, (margin - 10) / 50)
      + 0.2 * Math.max(0, 1 - length / 1000);
    shots.push({
      angle: angleTo(self.x, self.y, impact.x, impact.y),
      length,
      incidence,
      quality,
    });
  }
  return shots;
}

function bankChoice(self, enemy, walls, rule) {
  let best = null;
  for (const shot of bankShots(self, enemy, walls)) {
    if (rule) {
      if (shot.quality < rule.minQuality) continue;
      if (shot.incidence < (rule.minIncidence ?? 0)) continue;
      if (shot.length > (rule.maxLength ?? Infinity)) continue;
      if (!best || shot.quality > best.quality) best = shot;
    } else if (!best || shot.length < best.length) {
      best = shot;
    }
  }
  return best;
}

export function bankAim(self, enemy, walls, rule = null) {
  return bankChoice(self, enemy, walls, rule)?.angle ?? null;
}

function leadPoint(mind, enemy, self, lead) {
  const track = mind.seen.get(enemy.id);
  if (!track || lead <= 0) return enemy;
  const speed = Math.hypot(track.vx, track.vy);
  if (speed < 60) return enemy;
  const alignment = (track.vx * Math.cos(enemy.heading) + track.vy * Math.sin(enemy.heading)) / speed;
  if (Math.abs(alignment) < 0.9) return enemy;
  const scale = speed > 130 ? 130 / speed : 1;
  const flight = distance(self, enemy) / BULLET_SPEED;
  return {
    x: enemy.x + track.vx * scale * flight * lead,
    y: enemy.y + track.vy * scale * flight * lead,
  };
}

function shotSolution(view, mind, skill, enemy, walls) {
  const self = view.self;
  const direct = angleTo(self.x, self.y, enemy.x, enemy.y);
  if (aimHits(self, direct, enemy, walls)) {
    const ahead = leadPoint(mind, enemy, self, skill.fire.lead ?? 0);
    if (ahead !== enemy && isSegmentClear(self, ahead, walls)) {
      return { angle: angleTo(self.x, self.y, ahead.x, ahead.y) };
    }
    return { angle: direct };
  }
  if (!skill.bank) return null;
  const bank = bankChoice(self, enemy, walls, skill.bank);
  return bank ? { angle: bank.angle } : null;
}

function shotIntent(view, mind, skill, enemy, walls) {
  const self = view.self;
  if (!enemy) return { aim: self.turret, fire: false };
  const shot = shotSolution(view, mind, skill, enemy, walls);
  if (shot == null) {
    mind.aimLock.ready(view.time, null, skill.fire.settle);
    return { aim: angleTo(self.x, self.y, enemy.x, enemy.y), fire: false };
  }
  const aim = shot.angle + mind.aimError;
  const aligned = Math.abs(normalizeAngle(aim - self.turret)) < skill.fire.limit;
  const held = mind.aimLock.ready(view.time, shot.angle, skill.fire.settle);
  const fire = view.time >= OPENING_FIRE_DELAY && self.cooldown <= 0 && aligned && held;
  if (fire) mind.aimError = (mind.rng() * 2 - 1) * (skill.fire.noise ?? 0);
  return { aim, fire };
}

function reflectedVelocity(vx, vy, wall) {
  const horizontal = Math.abs(wall.x2 - wall.x1) >= Math.abs(wall.y2 - wall.y1);
  return horizontal ? { vx, vy: -vy } : { vx: -vx, vy };
}

const NEAR_PASS = 78;

function lineTime(self, x, y, vx, vy) {
  const speed2 = vx * vx + vy * vy;
  if (speed2 < 1600) return null;
  return ((self.x - x) * vx + (self.y - y) * vy) / speed2;
}

function lineMiss(self, x, y, vx, vy, time) {
  const t = Math.max(time, 0);
  return Math.hypot(self.x - (x + vx * t), self.y - (y + vy * t));
}

function approachTime(self, x, y, vx, vy, horizon) {
  const time = lineTime(self, x, y, vx, vy);
  if (time == null || time <= 0.02 || time > horizon) return null;
  return lineMiss(self, x, y, vx, vy, time) <= 100 ? time : null;
}

function passesClose(self, shot) {
  const time = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
  if (time == null || time < -0.25) return false;
  const gap = Math.hypot(self.x - shot.x, self.y - shot.y);
  const pass = lineMiss(self, shot.x, shot.y, shot.vx, shot.vy, time);
  if (pass > NEAR_PASS && gap > NEAR_PASS) return false;
  if (time > 0.8 && gap > NEAR_PASS) return false;
  return true;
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

export function collectThreats(self, bullets, walls, window, focusId = null) {
  const threats = [];
  for (const bullet of bullets ?? []) {
    if (!bullet) continue;
    const own = bullet.ownerId === self.id;
    const gap = Math.hypot(self.x - bullet.x, self.y - bullet.y);
    const ray = lineTime(self, bullet.x, bullet.y, bullet.vx, bullet.vy);
    const closeBy = ray != null && ray > -0.25 && gap <= NEAR_PASS;
    const sideline = !own && !closeBy && window.sideline != null && focusId != null && bullet.ownerId !== focusId;
    const horizon = sideline ? Math.min(window.horizon, window.sideline) : window.horizon;
    const blocked = !isSegmentClear(bullet, self, walls);
    const direct = approachTime(self, bullet.x, bullet.y, bullet.vx, bullet.vy, horizon);
    let seen = false;
    if (!blocked && direct != null && shotLineMiss(self, bullet) < window.width) {
      threats.push({ x: bullet.x, y: bullet.y, vx: bullet.vx, vy: bullet.vy, start: 0, time: direct });
      seen = true;
    }
    const ownLeaving = own && ray != null && ray < -0.02;
    const miss = ray == null ? Infinity : lineMiss(self, bullet.x, bullet.y, bullet.vx, bullet.vy, ray);
    const alongside = !ownLeaving && ray != null && ray > -0.25 && ray <= horizon && gap <= NEAR_PASS;
    const skim = !ownLeaving && ray != null && ray > 0.02 && ray <= horizon && miss <= NEAR_PASS;
    if (!seen && !blocked && (alongside || skim)) {
      threats.push({
        x: bullet.x,
        y: bullet.y,
        vx: bullet.vx,
        vy: bullet.vy,
        start: 0,
        time: Math.max(ray, 0.02),
      });
    }
    if (!window.bounce || sideline) continue;
    const depth = window.bounceDepth ?? 1;
    let x = bullet.x;
    let y = bullet.y;
    let vx = bullet.vx;
    let vy = bullet.vy;
    let elapsed = 0;
    let used = bullet.bounces ?? 0;
    for (let hop = 0; hop < depth; hop += 1) {
      if (hop > 0 && used >= MAX_RICOCHETS) break;
      const remain = window.bounceHorizon - elapsed;
      if (remain <= 0.02) break;
      const reach = { x: x + vx * remain, y: y + vy * remain };
      const hit = closestWallHit({ x, y }, reach, walls);
      if (!hit || hit.t <= 0.02 || hit.t >= 0.98) break;
      const reflected = reflectedVelocity(vx, vy, hit.wall);
      const before = hit.t * remain;
      const bounced = approachTime(self, hit.x, hit.y, reflected.vx, reflected.vy, remain - before);
      if (bounced != null) {
        const shot = {
          x: hit.x,
          y: hit.y,
          vx: reflected.vx,
          vy: reflected.vy,
          start: elapsed + before,
          time: elapsed + before + bounced,
        };
        if (shotLineMiss(self, shot) < Math.max(window.width, NEAR_PASS)) threats.push(shot);
      }
      if (hop + 1 >= depth) break;
      const speed = Math.hypot(reflected.vx, reflected.vy) || 1;
      x = hit.x + (reflected.vx / speed) * 0.6;
      y = hit.y + (reflected.vy / speed) * 0.6;
      vx = reflected.vx;
      vy = reflected.vy;
      elapsed += before;
      used += 1;
    }
  }
  threats.sort((a, b) => a.time - b.time);
  return threats.slice(0, window.maxThreats);
}

function holdBelowCeiling(self, command) {
  if (self.y < 112 && Math.sin(self.heading) < -0.2) {
    return { ...command, throttle: 0 };
  }
  return command;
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

function alongHull(self, direction, length) {
  return {
    x: self.x + Math.cos(direction) * length,
    y: self.y + Math.sin(direction) * length,
  };
}

const SAMPLE = 1 / 60;

export function firstHit(self, direction, length, speed, threats, graze) {
  let first = Infinity;
  const cos = Math.cos(direction);
  const sin = Math.sin(direction);
  for (const shot of threats) {
    const end = Math.min(first, shot.time + 0.25);
    for (let t = shot.start; t <= end; t += SAMPLE) {
      const moved = Math.min(length, speed * t);
      const dx = shot.x + shot.vx * (t - shot.start) - (self.x + cos * moved);
      const dy = shot.y + shot.vy * (t - shot.start) - (self.y + sin * moved);
      if (dx * dx + dy * dy < graze * graze) {
        first = Math.min(first, t);
        break;
      }
    }
  }
  return first;
}

function hullDodge(self, threats, walls, skill, preferAngle) {
  const speed = skill.cruise * MAX_SPEED;
  const graze = skill.threat.graze;
  const forward = self.heading;
  const back = normalizeAngle(forward + Math.PI);
  let best = null;
  for (const direction of [forward, back]) {
    const leaning = preferAngle != null
      && Math.abs(normalizeAngle(preferAngle - direction)) < Math.PI / 2 ? 1 : 0;
    for (const length of skill.steps) {
      if (!standable(self, alongHull(self, direction, length), walls)) continue;
      const hit = firstHit(self, direction, length, speed, threats, graze);
      const score = hit === Infinity ? 1000 - length + leaning : hit;
      if (!best || score > best.score) best = { direction, score, hit };
    }
  }
  if (best && best.hit === Infinity) {
    const reverse = best.direction !== forward;
    return { turn: 0, throttle: reverse ? -skill.cruise : skill.cruise, angle: best.direction };
  }
  let turn = 1;
  if (preferAngle != null) {
    turn = normalizeAngle(preferAngle - forward) >= 0 ? 1 : -1;
  } else {
    const clockwise = firstHit(self, normalizeAngle(forward + 0.7), 28, speed, threats, graze);
    const counter = firstHit(self, normalizeAngle(forward - 0.7), 28, speed, threats, graze);
    if (counter > clockwise) turn = -1;
  }
  return { turn, throttle: 0, angle: normalizeAngle(forward + turn * 0.7) };
}

function stepOff(self, threats, walls, skill) {
  const shot = threats[0];
  const time = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
  const t = Math.max(time ?? 0, 0);
  const px = shot.x + shot.vx * t;
  const py = shot.y + shot.vy * t;
  let away = Math.atan2(self.y - py, self.x - px);
  if (Math.hypot(self.x - px, self.y - py) < 8) {
    away = Math.atan2(shot.vx, -shot.vy);
  }
  const back = normalizeAngle(self.heading + Math.PI);
  const ahead = Math.abs(normalizeAngle(away - self.heading));
  const behind = Math.abs(normalizeAngle(away - back));
  if (ahead <= behind && ahead < 0.8) {
    if (standable(self, alongHull(self, self.heading, 28), walls)) {
      return { turn: 0, throttle: skill.cruise, angle: self.heading };
    }
  } else if (behind < 0.8) {
    if (standable(self, alongHull(self, back, 28), walls)) {
      return { turn: 0, throttle: -skill.cruise, angle: back };
    }
  }
  const turn = normalizeAngle(away - self.heading) >= 0 ? 1 : -1;
  return { turn, throttle: 0, angle: normalizeAngle(self.heading + turn * 0.7) };
}

export function sideOnHeading(self, target) {
  const bearing = angleTo(self.x, self.y, target.x, target.y);
  const left = normalizeAngle(bearing - Math.PI / 2);
  const right = normalizeAngle(bearing + Math.PI / 2);
  return Math.abs(normalizeAngle(left - self.heading)) <= Math.abs(normalizeAngle(right - self.heading))
    ? left
    : right;
}

const TOO_CLOSE = 220;
const PREFERRED_RANGE = 340;

function samePoint(goal, target) {
  if (!goal || !target) return false;
  return goal === target || (goal.x === target.x && goal.y === target.y);
}

function standOff(self, target, dist) {
  const away = angleTo(target.x, target.y, self.x, self.y);
  return {
    x: target.x + Math.cos(away) * dist,
    y: target.y + Math.sin(away) * dist,
  };
}

function underFire(view) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const reach = shotRange();
  return (view.bullets ?? []).some((bullet) => (
    bullet
    && distance(bullet, self) < reach
    && isSegmentClear(bullet, self, walls)
  ));
}

function lateralFromLine(self, target, point) {
  return shotLineMiss(point, {
    x: self.x,
    y: self.y,
    vx: target.x - self.x,
    vy: target.y - self.y,
  });
}

export function rangedPlan(view, target) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const gap = distance(self, target);
  const opening = gap < TOO_CLOSE;
  const incoming = underFire(view);
  const floor = opening ? gap + 50 : gap;
  const ceil = opening ? gap + 240 : Math.min(shotRange() - 20, gap + 160);
  const spot = chooseSpot(view, (candidate) => {
    const travel = distance(self, candidate);
    if (travel < 64 || travel > 300) return null;
    const range = distance(candidate, target);
    if (range < floor || range > ceil) return null;
    if (!opening && lateralFromLine(self, target, candidate) < 48) return null;
    const sees = isSegmentClear(candidate, target, walls);
    if (!sees && !incoming) return null;
    let value = travel * 0.35 + Math.abs(range - Math.max(PREFERRED_RANGE, Math.min(gap, PREFERRED_RANGE))) * 0.25;
    value += exposure(view, candidate, [target.id]) * 220;
    if (sees) value -= 70;
    if (candidate.room < 50) value -= 40;
    if (candidate.room > 90) value += 20;
    for (const bullet of view.bullets ?? []) {
      if (!bullet || distance(bullet, self) > shotRange()) continue;
      if (!isSegmentClear(bullet, candidate, walls)) value -= 70;
    }
    return value;
  });
  if (spot) return { target, goal: spot, retreat: opening };
  if (opening) {
    return { target, goal: standOff(self, target, Math.max(gap + 90, PREFERRED_RANGE)), retreat: true };
  }
  const tangent = sideOnHeading(self, target);
  return {
    target,
    goal: {
      x: self.x + Math.cos(tangent) * 120,
      y: self.y + Math.sin(tangent) * 120,
    },
    retreat: false,
  };
}

export function engagePlan(view, target, { holdRange = 400, minRoom = 30 } = {}) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const room = walls.length ? clearance(self.x, self.y, walls) : Infinity;
  const line = hasDirectLine(self, target, walls) && distance(self, target) < holdRange && room > minRoom;
  if (line) return { target, hold: true, face: sideOnHeading(self, target) };
  return { target, goal: target };
}

const spotCache = new Map();

export function spotCandidates(walls) {
  const key = walls.map((wall) => `${wall.x1},${wall.y1},${wall.x2},${wall.y2}`).join(';');
  if (spotCache.has(key)) return spotCache.get(key);
  const spots = [];
  const offsets = [[0, 0], [34, 0], [-34, 0], [0, 34], [0, -34]];
  for (let col = 0; col < 10; col += 1) {
    for (let row = 0; row < 5; row += 1) {
      const center = { x: (col + 0.5) * CELL, y: ORIGIN_Y + (row + 0.5) * CELL };
      if (center.x > 1080) continue;
      if (cellOpenings(center, walls) <= 1) continue;
      for (const [dx, dy] of offsets) {
        const spot = { x: center.x + dx, y: center.y + dy };
        const room = walls.length ? clearance(spot.x, spot.y, walls) : Infinity;
        if (room < 26) continue;
        spots.push({ ...spot, room });
      }
    }
  }
  spotCache.set(key, spots);
  return spots;
}

export function chooseSpot(view, score) {
  let best = null;
  let bestScore = Infinity;
  for (const spot of spotCandidates(view.map?.walls ?? [])) {
    const value = score(spot);
    if (value == null || value >= bestScore) continue;
    bestScore = value;
    best = spot;
  }
  return best;
}

export function decideCombat(view, mind, skill, plan = {}) {
  perceive(view, mind);
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const target = plan.target ?? null;
  const action = target && (plan.hold || samePoint(plan.goal, target))
    ? rangedPlan(view, target)
    : plan;
  const intent = shotIntent(view, mind, skill, target, walls);

  let threats = collectThreats(self, view.bullets, walls, skill.threat, target?.id ?? null);
  if (threats.length) {
    if (mind.threatSince == null) mind.threatSince = view.time;
    if (view.time - mind.threatSince < (skill.threat.react ?? 0)) threats = [];
  } else {
    mind.threatSince = null;
  }

  const goal = action.hold ? null : action.goal ?? null;
  const routePoint = goal ? safeDrivePoint(self, mind.navigator.next(self, goal, view.map)) : null;

  if (threats.length) {
    const speed = skill.cruise * MAX_SPEED;
    const graze = skill.threat.graze;
    const stay = firstHit(self, 0, 0, speed, threats, graze);
    let moving = false;
    if (routePoint) {
      const bearing = angleTo(self.x, self.y, routePoint.x, routePoint.y);
      moving = Math.abs(normalizeAngle(bearing - self.heading)) < 0.6;
    }
    const plannedHit = moving
      ? firstHit(self, self.heading, Math.min(distance(self, routePoint), speed * 0.8), speed, threats, graze)
      : stay;
    const urgent = threats.some((shot) => passesClose(self, shot));
    if (plannedHit < Infinity || urgent) {
      if (stay === Infinity && plannedHit < Infinity && !urgent) {
        return holdBelowCeiling(self, { turn: 0, throttle: 0, aim: intent.aim, fire: intent.fire });
      }
      const dodge = stay < Infinity
        ? hullDodge(self, threats, walls, skill, mind.dodge.prefer())
        : stepOff(self, threats, walls, skill);
      if (stay === Infinity) {
        let closest = Infinity;
        for (const shot of threats) {
          const when = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
          if (when == null) continue;
          closest = Math.min(closest, lineMiss(self, shot.x, shot.y, shot.vx, shot.vy, when));
        }
        if (closest < graze + 4) dodge.throttle = 0;
      }
      mind.dodge.note(dodge.angle);
      mind.lastDodgeAt = view.time;
      return holdBelowCeiling(self, { turn: dodge.turn, throttle: dodge.throttle, aim: intent.aim, fire: intent.fire });
    }
  }

  if (action.hold || !routePoint) {
    const face = action.face ?? self.heading;
    return holdBelowCeiling(self, {
      turn: turnToward(self.heading, face, 0.5),
      throttle: 0,
      aim: intent.aim,
      fire: intent.fire,
    });
  }
  const gap = distance(self, routePoint);
  const bearing = angleTo(self.x, self.y, routePoint.x, routePoint.y);
  const behind = Math.abs(normalizeAngle(bearing - self.heading)) > Math.PI * 0.6;
  if (action.retreat && behind) {
    return holdBelowCeiling(self, {
      turn: turnToward(self.heading, bearing, skill.turnScale ?? 0.5),
      throttle: 0,
      aim: intent.aim,
      fire: intent.fire,
    });
  }
  const movement = driveToward(self, routePoint, gap < 24 ? 0 : skill.cruise, skill.turnScale);
  return holdBelowCeiling(self, { ...movement, aim: intent.aim, fire: intent.fire });
}
