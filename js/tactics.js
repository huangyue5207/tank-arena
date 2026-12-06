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
import { BULLET_SPEED, BULLET_MAX_LIFE, MAX_RICOCHETS, MAX_SPEED, TURN_RATE } from './physics.js';

export const OPENING_FIRE_DELAY = 0.12;
const HIT_RADIUS = 16;
function shotRange() {
  return BULLET_SPEED * BULLET_MAX_LIFE;
}

export function createDodgeMemory() {
  let state = null;
  return {
    note(value) {
      state = value;
    },
    prefer() {
      return state;
    },
    clear() {
      state = null;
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
    lastContactAt: null,
    kiteMode: false,
    kiteAt: -Infinity,
    kiteSpot: null,
    kiteSpotAt: -Infinity,
    kiteTargetId: null,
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
  if (speed < 50) return enemy;
  const alignment = (track.vx * Math.cos(enemy.heading) + track.vy * Math.sin(enemy.heading)) / speed;
  if (Math.abs(alignment) < 0.82) return enemy;
  const cap = speed > 130 ? 130 / speed : 1;
  const flight = distance(self, enemy) / BULLET_SPEED;
  const confidence = Math.max(0.35, Math.min(1, (speed - 40) / 90))
    * Math.max(0.4, Math.min(1, 1.15 - flight / 2.4));
  const scale = cap * confidence;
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
  let fire = view.time >= OPENING_FIRE_DELAY && self.cooldown <= 0 && aligned && held;
  if (fire && ownShots(view) >= (skill.fire.pocket ?? 4)) fire = false;
  if (fire && skill.caution && bounceHitsSelf(self, shot.angle, walls, enemy)) fire = false;
  if (fire) mind.aimError = (mind.rng() * 2 - 1) * (skill.fire.noise ?? 0);
  return { aim, fire };
}

function ownShots(view) {
  let count = 0;
  for (const bullet of view.bullets ?? []) {
    if (bullet?.ownerId === view.self.id) count += 1;
  }
  return count;
}

function reflectedVelocity(vx, vy, wall) {
  const horizontal = Math.abs(wall.x2 - wall.x1) >= Math.abs(wall.y2 - wall.y1);
  return horizontal ? { vx, vy: -vy } : { vx: -vx, vy };
}

function flightLimit(origin, vx, vy, maxTime, walls) {
  if (!(maxTime > 0.02) || (vx === 0 && vy === 0)) return 0;
  const reach = { x: origin.x + vx * maxTime, y: origin.y + vy * maxTime };
  const hit = closestWallHit(origin, reach, walls);
  const segLen = Math.hypot(vx, vy) * maxTime;
  const minT = segLen > 0 ? Math.min(0.02, 0.5 / segLen) : 0.02;
  if (!hit || hit.t <= minT || hit.t >= 0.995) return maxTime;
  return Math.max(0.005, hit.t * maxTime);
}

function bulletLife(bullet) {
  const age = Number(bullet?.age);
  return Math.max(0, BULLET_MAX_LIFE - (Number.isFinite(age) ? age : 0));
}

export function bounceHitsSelf(self, angle, walls, enemy = null) {
  let vx = Math.cos(angle) * BULLET_SPEED;
  let vy = Math.sin(angle) * BULLET_SPEED;
  let origin = {
    x: self.x + Math.cos(angle) * 22,
    y: self.y + Math.sin(angle) * 22,
  };
  let remain = 1.25;
  const pointBlankEnemy = enemy && distance(self, enemy) <= 65;
  for (let hop = 0; hop <= 2; hop += 1) {
    if (remain <= 0.02) return false;
    const reach = { x: origin.x + vx * remain, y: origin.y + vy * remain };
    const hit = closestWallHit(origin, reach, walls);
    const segLen = Math.hypot(vx, vy) * remain;
    const minT = segLen > 0 ? Math.min(0.02, 0.5 / segLen) : 0.02;
    const hasWall = Boolean(hit && hit.t > minT && hit.t < 0.995);
    const segT = hasWall ? hit.t * remain : remain;
    const enemyT = enemy ? lineTime(enemy, origin.x, origin.y, vx, vy) : null;
    const hitsEnemy = enemyT != null
      && enemyT >= 0
      && enemyT <= segT
      && lineMiss(enemy, origin.x, origin.y, vx, vy, enemyT) <= HIT_RADIUS;
    if (hop === 0) {
      if (pointBlankEnemy && hitsEnemy) return false;
    } else {
      const selfT = lineTime(self, origin.x, origin.y, vx, vy);
      const hitsSelf = selfT != null
        && selfT >= 0
        && selfT <= segT
        && lineMiss(self, origin.x, origin.y, vx, vy, selfT) <= 20;
      if (hitsEnemy && (!hitsSelf || enemyT <= selfT)) return false;
      if (hitsSelf) return true;
    }
    if (!hasWall || hop === 2) return false;
    const reflected = reflectedVelocity(vx, vy, hit.wall);
    const speed = Math.hypot(reflected.vx, reflected.vy) || 1;
    origin = {
      x: hit.x + (reflected.vx / speed) * 0.8,
      y: hit.y + (reflected.vy / speed) * 0.8,
    };
    vx = reflected.vx;
    vy = reflected.vy;
    remain -= segT;
  }
  return false;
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
    const horizon = Math.min(
      sideline ? Math.min(window.horizon, window.sideline) : window.horizon,
      bulletLife(bullet),
    );
    if (horizon <= 0.02) continue;
    const limit = flightLimit(bullet, bullet.vx, bullet.vy, horizon, walls);
    const direct = approachTime(self, bullet.x, bullet.y, bullet.vx, bullet.vy, limit);
    let seen = false;
    const tag = (shot) => {
      shot.bulletId = bullet.id ?? null;
      shot.ownerId = bullet.ownerId ?? null;
      shot.bulletX = bullet.x;
      shot.bulletY = bullet.y;
      shot.bulletVx = bullet.vx;
      shot.bulletVy = bullet.vy;
      shot.bounces = bullet.bounces ?? 0;
      return shot;
    };
    if (direct != null && shotLineMiss(self, bullet) < window.width) {
      threats.push(tag({
        x: bullet.x, y: bullet.y, vx: bullet.vx, vy: bullet.vy, start: 0, time: direct, end: limit,
      }));
      seen = true;
    }
    const ownLeaving = own && ray != null && ray < -0.02;
    const miss = ray == null ? Infinity : lineMiss(self, bullet.x, bullet.y, bullet.vx, bullet.vy, ray);
    const alongside = !ownLeaving && ray != null && ray > -0.25 && ray <= limit && gap <= NEAR_PASS;
    const skim = !ownLeaving && ray != null && ray > 0.02 && ray <= limit && miss <= NEAR_PASS;
    if (!seen && (alongside || skim)) {
      threats.push(tag({
        x: bullet.x,
        y: bullet.y,
        vx: bullet.vx,
        vy: bullet.vy,
        start: 0,
        time: Math.max(ray, 0.02),
        end: limit,
      }));
    }
    if (!window.bounce || sideline) continue;
    const depth = window.bounceDepth ?? 1;
    let x = bullet.x;
    let y = bullet.y;
    let vx = bullet.vx;
    let vy = bullet.vy;
    let elapsed = 0;
    let used = bullet.bounces ?? 0;
    const bounceWindow = Math.min(window.bounceHorizon, horizon);
    for (let hop = 0; hop < depth; hop += 1) {
      if (hop > 0 && used >= MAX_RICOCHETS) break;
      const remain = bounceWindow - elapsed;
      if (remain <= 0.02) break;
      const reach = { x: x + vx * remain, y: y + vy * remain };
      const hit = closestWallHit({ x, y }, reach, walls);
      const segLen = Math.hypot(vx, vy) * remain;
      const minT = segLen > 0 ? Math.min(0.02, 0.5 / segLen) : 0.02;
      if (!hit || hit.t <= minT || hit.t >= 0.995) break;
      const reflected = reflectedVelocity(vx, vy, hit.wall);
      const before = hit.t * remain;
      const speed = Math.hypot(reflected.vx, reflected.vy) || 1;
      const origin = {
        x: hit.x + (reflected.vx / speed) * 0.6,
        y: hit.y + (reflected.vy / speed) * 0.6,
      };
      const after = remain - before;
      const leg = flightLimit(origin, reflected.vx, reflected.vy, after, walls);
      const bounced = approachTime(self, origin.x, origin.y, reflected.vx, reflected.vy, leg);
      if (bounced != null) {
        const shot = tag({
          x: hit.x,
          y: hit.y,
          vx: reflected.vx,
          vy: reflected.vy,
          start: elapsed + before,
          time: elapsed + before + bounced,
          end: elapsed + before + leg,
        });
        if (shotLineMiss(self, shot) < Math.max(window.width, NEAR_PASS)) threats.push(shot);
      }
      if (hop + 1 >= depth) break;
      x = origin.x;
      y = origin.y;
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
  if (self.y < 112 && Math.sin(self.heading) < -0.2 && (command.throttle ?? 0) > 0) {
    const turn = Math.abs(command.turn ?? 0) < 0.05
      ? turnToward(self.heading, Math.PI / 2, 0.5)
      : command.turn;
    return { ...command, turn, throttle: 0 };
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
    const limit = shot.end == null ? shot.time + 0.25 : Math.min(shot.end, shot.time + 0.25);
    const end = Math.min(first, limit);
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

const ROLLOUT_DT = 1 / 20;
const TANK_CLEARANCE = 15.5;
const DEFAULT_EVADE = Object.freeze({
  horizon: 0.48,
  tail: 0.18,
  tightMargin: 5.0,
  fullArcs: true,
  pivotDash: false,
  twoStage: false,
  commit: 0.18,
});

function nearbyWalls(self, walls, radius) {
  const result = [];
  for (const wall of walls) {
    const minX = Math.min(wall.x1, wall.x2) - radius;
    const maxX = Math.max(wall.x1, wall.x2) + radius;
    if (self.x < minX || self.x > maxX) continue;
    const minY = Math.min(wall.y1, wall.y2) - radius;
    const maxY = Math.max(wall.y1, wall.y2) + radius;
    if (self.y < minY || self.y > maxY) continue;
    result.push(wall);
  }
  return result;
}

function pointClearOfWalls(x, y, walls, minClear2) {
  for (const wall of walls) {
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - wall.x1) * dx + (y - wall.y1) * dy) / len2));
    const ex = x - (wall.x1 + t * dx);
    const ey = y - (wall.y1 + t * dy);
    if (ex * ex + ey * ey < minClear2) return false;
  }
  return true;
}

function pointInsideArena(x, y, px, py) {
  if (x < 16 && x < px) return false;
  if (x > 1184 && x > px) return false;
  if (y < 66 && y < py) return false;
  if (y > 634 && y > py) return false;
  return true;
}

function maneuverControl(maneuver, elapsed) {
  if (maneuver.split != null && elapsed >= maneuver.split) {
    return { turn: maneuver.turn2, throttle: maneuver.throttle2 };
  }
  return { turn: maneuver.turn, throttle: maneuver.throttle };
}

function simulateManeuver(self, maneuver, threats, nearWalls, config, startClear, elapsedOffset = 0) {
  const { horizon, tail, tightR, grazeR, routePoint } = config;
  const tightR2 = tightR * tightR;
  const grazeR2 = grazeR * grazeR;
  const minClear = Math.max(14.2, Math.min(TANK_CLEARANCE, startClear - 0.25));
  const minClear2 = minClear * minClear;
  const steps = Math.max(1, Math.ceil(horizon / ROLLOUT_DT));
  let x = self.x;
  let y = self.y;
  let heading = self.heading;
  let hitTime = Infinity;
  let grazeTime = Infinity;
  let minDist2 = Infinity;
  let moved = 0;
  let wallHits = 0;

  for (let i = 0; i < steps; i += 1) {
    const t0 = i * ROLLOUT_DT;
    const t = t0 + ROLLOUT_DT;
    const ctrl = maneuverControl(maneuver, elapsedOffset + t0);
    const px = x;
    const py = y;
    const stepHeading = heading;
    heading = normalizeAngle(heading + ctrl.turn * TURN_RATE * ROLLOUT_DT);
    const stepSpeed = ctrl.throttle * MAX_SPEED;
    if (Math.abs(stepSpeed) > 1e-6) {
      const nx = x + Math.cos(stepHeading) * stepSpeed * ROLLOUT_DT;
      const ny = y + Math.sin(stepHeading) * stepSpeed * ROLLOUT_DT;
      if (pointInsideArena(nx, ny, x, y) && pointClearOfWalls(nx, ny, nearWalls, minClear2)) {
        moved += Math.abs(stepSpeed) * ROLLOUT_DT;
        x = nx;
        y = ny;
      } else {
        wallHits += 1;
      }
    }
    const tx = x - px;
    const ty = y - py;
    for (const shot of threats) {
      const shotEnd = shot.end ?? shot.time + 0.25;
      const w0 = Math.max(t0, shot.start);
      const w1 = Math.min(t, shotEnd);
      if (w1 < w0) continue;
      const f0 = (w0 - t0) / ROLLOUT_DT;
      const f1 = (w1 - t0) / ROLLOUT_DT;
      const sx0 = px + tx * f0;
      const sy0 = py + ty * f0;
      const sx1 = px + tx * f1;
      const sy1 = py + ty * f1;
      const bx0 = shot.x + shot.vx * (w0 - shot.start);
      const by0 = shot.y + shot.vy * (w0 - shot.start);
      const bx1 = shot.x + shot.vx * (w1 - shot.start);
      const by1 = shot.y + shot.vy * (w1 - shot.start);
      const rx = bx0 - sx0;
      const ry = by0 - sy0;
      const drx = (bx1 - bx0) - (sx1 - sx0);
      const dry = (by1 - by0) - (sy1 - sy0);
      const denom = drx * drx + dry * dry;
      const u = denom < 1e-9 ? 0 : Math.max(0, Math.min(1, -(rx * drx + ry * dry) / denom));
      const dx = rx + drx * u;
      const dy = ry + dry * u;
      const d2 = dx * dx + dy * dy;
      if (d2 < minDist2) minDist2 = d2;
      const hitAt = w0 + (w1 - w0) * u;
      if (hitTime === Infinity && d2 < tightR2) hitTime = hitAt;
      if (grazeTime === Infinity && d2 < grazeR2) grazeTime = hitAt;
    }
  }

  // Check residual risk at the end state for threats arriving shortly after the rollout horizon
  const endHorizon = horizon + tail;
  if (tail > 0) {
    for (const shot of threats) {
      const shotEnd = shot.end ?? shot.time + 0.25;
      if (shotEnd <= horizon) continue;
      const windowStart = Math.max(horizon, shot.start);
      const windowEnd = Math.min(shotEnd, endHorizon);
      if (windowEnd <= windowStart) continue;
      const speed2 = shot.vx * shot.vx + shot.vy * shot.vy;
      if (speed2 < 1e-6) continue;
      const rel = ((x - shot.x) * shot.vx + (y - shot.y) * shot.vy) / speed2;
      const closestT = Math.max(windowStart, Math.min(windowEnd, shot.start + rel));
      const tau = closestT - shot.start;
      const dx = shot.x + shot.vx * tau - x;
      const dy = shot.y + shot.vy * tau - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minDist2) minDist2 = d2;
      if (hitTime === Infinity && d2 < tightR2) hitTime = closestT;
      if (grazeTime === Infinity && d2 < grazeR2) grazeTime = closestT;
    }
  }

  const minDist = minDist2 === Infinity ? Infinity : Math.sqrt(minDist2);
  let routeGain = 0;
  if (routePoint) {
    routeGain = distance(self, routePoint) - Math.hypot(routePoint.x - x, routePoint.y - y);
  }
  return { hitTime, grazeTime, minDist, moved, wallHits, routeGain };
}

function buildStage1Maneuvers(cruise, fullArcs, pivotDash) {
  const list = [
    { turn: 0, throttle: 0 },
    { turn: 0, throttle: cruise },
    { turn: 0, throttle: -cruise },
    { turn: -1, throttle: 0 },
    { turn: 1, throttle: 0 },
  ];
  if (fullArcs) {
    list.push(
      { turn: 0, throttle: cruise, split: 0.2, turn2: 0, throttle2: 0 },
      { turn: 0, throttle: -cruise, split: 0.2, turn2: 0, throttle2: 0 },
      { turn: -1, throttle: cruise },
      { turn: 1, throttle: cruise },
      { turn: -1, throttle: -cruise },
      { turn: 1, throttle: -cruise },
    );
    if (pivotDash) {
      list.push(
        { turn: -1, throttle: 0, split: 0.2, turn2: 0, throttle2: cruise },
        { turn: 1, throttle: 0, split: 0.2, turn2: 0, throttle2: cruise },
        { turn: -1, throttle: 0, split: 0.2, turn2: 0, throttle2: -cruise },
        { turn: 1, throttle: 0, split: 0.2, turn2: 0, throttle2: -cruise },
      );
    }
  } else {
    list.push(
      { turn: -0.55, throttle: cruise },
      { turn: 0.55, throttle: cruise },
      { turn: -0.55, throttle: -cruise },
      { turn: 0.55, throttle: -cruise },
    );
  }
  return list;
}

function buildStage2Maneuvers(cruise, splits) {
  const list = [];
  for (const split of splits) {
    list.push(
      // Quick forward-reverse / reverse-forward pocket slips
      { turn: 0, throttle: cruise, split, turn2: 0, throttle2: -cruise },
      { turn: 0, throttle: -cruise, split, turn2: 0, throttle2: cruise },
      // J-turns and S-curves reversing throttle or steering mid-maneuver
      { turn: -1, throttle: cruise, split, turn2: 1, throttle2: -cruise },
      { turn: 1, throttle: cruise, split, turn2: -1, throttle2: -cruise },
      { turn: -1, throttle: -cruise, split, turn2: 1, throttle2: cruise },
      { turn: 1, throttle: -cruise, split, turn2: -1, throttle2: cruise },
      { turn: -1, throttle: cruise, split, turn2: 1, throttle2: cruise },
      { turn: 1, throttle: cruise, split, turn2: -1, throttle2: cruise },
      { turn: -1, throttle: -cruise, split, turn2: 1, throttle2: -cruise },
      { turn: 1, throttle: -cruise, split, turn2: -1, throttle2: -cruise },
    );
  }
  return list;
}

function scoreRollout(sim, maneuver, graze, active, pressRoute = false) {
  const sameCtrl = active
    && Math.abs(maneuver.turn - active.turn) < 0.15
    && Math.abs(maneuver.throttle - active.throttle) < 0.15;
  const hitScore = sim.hitTime === Infinity ? 1e6 : sim.hitTime * 1000;
  const grazeScore = sim.grazeTime === Infinity ? 2e4 : sim.grazeTime * 400;
  const clearCap = sim.grazeTime === Infinity ? graze + 22 : graze + 10;
  const clearScore = Math.min(sim.minDist, clearCap) * 18;
  const straightBonus = maneuver.turn === 0 && maneuver.throttle !== 0 && maneuver.split == null ? 6 : 0;
  const freezePenalty = maneuver.turn === 0 && maneuver.throttle === 0 && sim.grazeTime < Infinity ? -40 : 0;
  const stage2Penalty = maneuver.split != null && maneuver.throttle2 !== 0 ? -4 : 0;
  const effortPenalty = -sim.moved * 0.1;
  const wallPenalty = -sim.wallHits * 25;
  const continuity = sameCtrl ? 18 : 0;
  const routeBonus = sim.hitTime === Infinity
    ? (pressRoute ? Math.max(-60, Math.min(110, sim.routeGain * 2.6)) : Math.max(-12, Math.min(18, sim.routeGain * 0.25)))
    : 0;
  return hitScore + grazeScore + clearScore + straightBonus + freezePenalty + stage2Penalty + effortPenalty + wallPenalty + continuity + routeBonus;
}

function evade(self, threats, walls, skill, memory, now, routePoint = null, pressRoute = false) {
  const profile = skill.evade ?? DEFAULT_EVADE;
  const cruise = skill.cruise;
  const graze = skill.threat.graze;
  const tightR = HIT_RADIUS + (profile.tightMargin ?? DEFAULT_EVADE.tightMargin);
  const horizon = profile.horizon ?? DEFAULT_EVADE.horizon;
  const tail = profile.tail ?? DEFAULT_EVADE.tail;
  const commit = profile.commit ?? DEFAULT_EVADE.commit;
  const maxReach = cruise * MAX_SPEED * horizon + TANK_CLEARANCE + 12;
  const near = nearbyWalls(self, walls, maxReach);
  const startClear = near.length ? clearance(self.x, self.y, near) : Infinity;
  const config = { horizon, tail, tightR, grazeR: graze, routePoint };

  const active = memory?.prefer?.() ?? null;
  if (active && now < active.until) {
    const elapsed = Math.max(0, now - active.startedAt);
    const check = simulateManeuver(self, active.maneuver, threats, near, config, startClear, elapsed);
    const safeEnough = check.hitTime === Infinity && (check.grazeTime === Infinity || !active.hadGrazeClear);
    if (safeEnough && check.wallHits <= 1) {
      const ctrl = maneuverControl(active.maneuver, elapsed);
      return { turn: ctrl.turn, throttle: ctrl.throttle, keep: true };
    }
  }

  const activeCtrl = active ? maneuverControl(active.maneuver, Math.max(0, now - active.startedAt)) : null;
  const stage1 = buildStage1Maneuvers(cruise, profile.fullArcs !== false, profile.pivotDash === true);
  let best = null;
  let bestSim = null;
  let bestScore = -Infinity;

  for (const maneuver of stage1) {
    const sim = simulateManeuver(self, maneuver, threats, near, config, startClear, 0);
    const score = scoreRollout(sim, maneuver, graze, activeCtrl, pressRoute);
    if (score > bestScore) {
      bestScore = score;
      best = maneuver;
      bestSim = sim;
    }
  }

  if (profile.twoStage && (threats.length >= 2 || bestSim.grazeTime < Infinity || bestSim.hitTime < Infinity)) {
    const splits = profile.splits ?? [0.22];
    for (const maneuver of buildStage2Maneuvers(cruise, splits)) {
      const sim = simulateManeuver(self, maneuver, threats, near, config, startClear, 0);
      const score = scoreRollout(sim, maneuver, graze, activeCtrl, pressRoute);
      if (score > bestScore) {
        bestScore = score;
        best = maneuver;
        bestSim = sim;
      }
    }
  }

  const chosen = best ?? { turn: 0, throttle: 0 };
  const ctrl = maneuverControl(chosen, 0);
  memory?.note?.({
    maneuver: chosen,
    startedAt: now,
    until: now + commit,
    hadGrazeClear: bestSim?.grazeTime === Infinity,
  });
  return { turn: ctrl.turn, throttle: ctrl.throttle, keep: false };
}

export function sideOnHeading(self, target) {
  const bearing = angleTo(self.x, self.y, target.x, target.y);
  const left = normalizeAngle(bearing - Math.PI / 2);
  const right = normalizeAngle(bearing + Math.PI / 2);
  return Math.abs(normalizeAngle(left - self.heading)) <= Math.abs(normalizeAngle(right - self.heading))
    ? left
    : right;
}

const TOO_CLOSE = 180;
const PREFERRED_RANGE = 270;
const ORBIT_RANGE = 380;
const ORBIT_ENTER = 365;
const ORBIT_EXIT = 415;
const KITE_HOLD = 0.25;
const SPOT_HOLD = 0.45;

function samePoint(goal, target) {
  if (!goal || !target) return false;
  return goal === target || (goal.x === target.x && goal.y === target.y);
}

function dodgeSnapshot(self, threats) {
  const listed = [];
  const seen = new Set();
  for (const shot of threats) {
    const id = shot.bulletId ?? null;
    const key = id == null ? `${shot.bulletX},${shot.bulletY},${shot.bulletVx},${shot.bulletVy}` : String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    listed.push({
      id,
      ownerId: shot.ownerId ?? null,
      x: shot.bulletX ?? shot.x,
      y: shot.bulletY ?? shot.y,
      vx: shot.bulletVx ?? shot.vx,
      vy: shot.bulletVy ?? shot.vy,
      bounces: shot.bounces ?? 0,
      primary: false,
    });
  }
  if (listed.length) {
    const primaryId = threats[0]?.bulletId ?? null;
    const primary = listed.find((item) => item.id != null && item.id === primaryId) ?? listed[0];
    primary.primary = true;
  }
  return { x: self.x, y: self.y, heading: self.heading, threats: listed };
}

function combatMode(action, target) {
  if (action.kite) return 'kite';
  if (action.chase) return 'chase';
  if (action.hold || action.plant) return 'hold';
  if (target && samePoint(action.goal, target)) return 'chase';
  return 'route';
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

export function rangedPlan(view, target, mind = null) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const gap = distance(self, target);
  const endgameDuel = livingEnemies(view).length <= 1 && view.time > 6;
  const lateDuel = endgameDuel && view.time > 20;
  const tooClose = lateDuel ? 95 : (endgameDuel ? 115 : TOO_CLOSE);
  const preferred = lateDuel ? 135 : (endgameDuel ? 165 : PREFERRED_RANGE);
  const opening = gap < tooClose;
  if (
    mind?.kiteSpot
    && mind.kiteTargetId === target.id
    && view.time - mind.kiteSpotAt < SPOT_HOLD
    && distance(self, mind.kiteSpot) > 28
    && distance(self, mind.kiteSpot) < 320
    && usableGoal(self, mind.kiteSpot, walls)
    && (!opening || distance(mind.kiteSpot, target) > gap + 20)
  ) {
    return { target, goal: mind.kiteSpot, retreat: opening };
  }
  const incoming = underFire(view);
  const floor = opening ? gap + 45 : Math.max(tooClose, gap - (endgameDuel ? 160 : 90));
  const ceil = opening
    ? gap + 190
    : (endgameDuel ? Math.min(shotRange() - 40, Math.max(preferred + 40, gap - 15)) : Math.min(shotRange() - 40, gap + 80));
  const spot = chooseSpot(view, (candidate) => {
    const travel = distance(self, candidate);
    if (travel < 64 || travel > 300) return null;
    const range = distance(candidate, target);
    if (range < floor || range > ceil) return null;
    if (!opening && lateralFromLine(self, target, candidate) < 48) return null;
    const sees = isSegmentClear(candidate, target, walls);
    if (!sees && !incoming) return null;
    let value = travel * 0.35 + Math.abs(range - preferred) * (endgameDuel ? 0.85 : 0.45);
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
  if (spot) {
    if (mind) {
      mind.kiteSpot = spot;
      mind.kiteSpotAt = view.time;
      mind.kiteTargetId = target.id;
    }
    return { target, goal: spot, retreat: opening };
  }
  if (opening) {
    const back = standOff(self, target, Math.max(gap + 90, PREFERRED_RANGE));
    if (usableGoal(self, back, walls)) return { target, goal: back, retreat: true };
  }
  const tangent = sideOnHeading(self, target);
  const opposite = normalizeAngle(tangent + Math.PI);
  for (const angle of [tangent, opposite]) {
    for (const dist of [120, 180, 80]) {
      const goal = {
        x: self.x + Math.cos(angle) * dist,
        y: self.y + Math.sin(angle) * dist,
      };
      if (usableGoal(self, goal, walls)) return { target, goal, retreat: false };
    }
  }
  return { target, goal: target, chase: true };
}

function usableGoal(self, goal, walls) {
  if (!standable(self, goal, walls)) return false;
  const safe = safeDrivePoint(self, goal);
  return distance(self, safe) >= 40 && isSegmentClear(self, safe, walls);
}

function shouldKite(view, plan, target, mind) {
  if (!target || plan.plant || plan.press || plan.chase) return false;
  const goalIsTarget = !plan.goal || samePoint(plan.goal, target);
  if (!plan.hold && !goalIsTarget) return false;
  const dist = distance(view.self, target);
  const los = hasDirectLine(view.self, target, view.map?.walls ?? []);
  if (los) {
    if (!mind.kiteMode) mind.kiteAt = view.time;
    mind.kiteMode = true;
    return true;
  }
  const held = view.time - mind.kiteAt < KITE_HOLD;
  let next = mind.kiteMode;
  if (mind.kiteMode) {
    if (dist >= ORBIT_EXIT && !held) next = false;
  } else if (dist < ORBIT_ENTER && (!held || dist < 410)) {
    next = true;
  }
  if (next !== mind.kiteMode) {
    mind.kiteMode = next;
    mind.kiteAt = view.time;
  }
  return next;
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
  let intentPlan = plan;
  const target = intentPlan.target ?? null;
  if (mind.lastContactAt == null) mind.lastContactAt = view.time;
  const losNow = target ? hasDirectLine(self, target, walls) : false;
  if (losNow) mind.lastContactAt = view.time;
  const quiet = view.time - mind.lastContactAt;
  const others = livingEnemies(view).length;
  const press = Boolean(target)
    && !losNow
    && !intentPlan.plant
    && quiet > (others <= 1 ? 2.4 : 4.2)
    && distance(self, target) > 260;
  if (press) intentPlan = { target, goal: target, press: true, chase: true };
  let action = intentPlan;
  if (shouldKite(view, intentPlan, target, mind)) {
    action = rangedPlan(view, target, mind);
    if (!action.chase) action = { ...action, kite: true };
  } else {
    mind.kiteSpot = null;
  }
  if (action.chase || (
    target
    && samePoint(action.goal, target)
    && !action.hold
    && !hasDirectLine(self, target, walls)
    && distance(self, target) >= ORBIT_RANGE
  )) {
    action = { target, goal: target, chase: true };
  }
  if (action.chase && target && !losNow) {
    const gap = distance(self, target);
    const allowClose = quiet > (others <= 1 ? 8 : 11);
    if (gap < ORBIT_RANGE && !allowClose) {
      const orbit = sideOnHeading(self, target);
      const goal = {
        x: self.x + Math.cos(orbit) * 150,
        y: self.y + Math.sin(orbit) * 150,
      };
      if (usableGoal(self, goal, walls)) action = { target, goal, kite: true };
    }
  }
  const intent = shotIntent(view, mind, skill, target, walls);

  let threats = collectThreats(self, view.bullets, walls, skill.threat, target?.id ?? null);
  if (threats.length) {
    if (mind.threatSince == null) mind.threatSince = view.time;
    if (view.time - mind.threatSince < (skill.threat.react ?? 0)) threats = [];
  } else {
    mind.threatSince = null;
  }
  if (threats.length) {
    const grazeNow = skill.threat.graze;
    threats = threats.filter((shot) => {
      const when = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
      const miss = when == null ? Infinity : lineMiss(self, shot.x, shot.y, shot.vx, shot.vy, when);
      return shot.time < 1.05 || miss <= grazeNow + 8;
    });
  }

  const goal = action.hold ? null : action.goal ?? null;
  const routePoint = goal ? safeDrivePoint(self, mind.navigator.next(self, goal, view.map)) : null;
  const reply = (command, mode, dodge = null) => {
    const result = { ...holdBelowCeiling(self, command), mode };
    if (dodge) result.dodge = dodge;
    return result;
  };

  if (threats.length) {
    const profile = skill.evade ?? DEFAULT_EVADE;
    const speed = skill.cruise * MAX_SPEED;
    const graze = skill.threat.graze;
    const stay = firstHit(self, 0, 0, speed, threats, graze);
    let moving = false;
    if (routePoint) {
      const bearing = angleTo(self.x, self.y, routePoint.x, routePoint.y);
      moving = Math.abs(normalizeAngle(bearing - self.heading)) < 0.6;
    }
    const plannedHit = moving
      ? firstHit(self, self.heading, Math.min(distance(self, routePoint), speed * 0.7), speed, threats, graze)
      : stay;
    let closestMiss = Infinity;
    for (const shot of threats) {
      const when = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
      if (when == null) continue;
      closestMiss = Math.min(closestMiss, lineMiss(self, shot.x, shot.y, shot.vx, shot.vy, when));
    }
    const urgent = closestMiss <= Math.max(40, graze + 12)
      && threats.some((shot) => passesClose(self, shot) && shot.time <= 0.85);
    const triggerWindow = 1.65;
    const planWindow = Math.min((profile.horizon ?? DEFAULT_EVADE.horizon) + 0.15, 0.7);
    const activeDodge = mind.dodge.prefer();
    const committed = Boolean(activeDodge && view.time < activeDodge.until);
    const needDodge = stay <= triggerWindow
      || urgent
      || plannedHit <= planWindow
      || committed;
    if (needDodge) {
      const note = dodgeSnapshot(self, threats);
      const pressDist = view.time > 20 ? 125 : 160;
      const endgamePress = others <= 1 && view.time > 6 && Boolean(target) && distance(self, target) > pressDist;
      const dodge = evade(self, threats, walls, skill, mind.dodge, view.time, endgamePress ? target : routePoint, endgamePress);
      mind.lastDodgeAt = view.time;
      mind.kiteSpot = null;
      return reply({ turn: dodge.turn, throttle: dodge.throttle, aim: intent.aim, fire: intent.fire }, 'dodge', note);
    }
  }
  mind.dodge.clear();

  if (action.hold || !routePoint) {
    const face = action.face ?? self.heading;
    return reply({
      turn: turnToward(self.heading, face, 0.5),
      throttle: 0,
      aim: intent.aim,
      fire: intent.fire,
    }, 'hold');
  }
  const gap = distance(self, routePoint);
  const bearing = angleTo(self.x, self.y, routePoint.x, routePoint.y);
  const behind = Math.abs(normalizeAngle(bearing - self.heading)) > Math.PI * 0.6;
  const movingMode = combatMode(action, target);
  if (action.retreat && behind) {
    return reply({
      turn: turnToward(self.heading, bearing, skill.turnScale ?? 0.5),
      throttle: 0,
      aim: intent.aim,
      fire: intent.fire,
    }, movingMode);
  }
  const movement = driveToward(self, routePoint, gap < 24 ? 0 : skill.cruise, skill.turnScale);
  return reply({ ...movement, aim: intent.aim, fire: intent.fire }, movingMode);
}
