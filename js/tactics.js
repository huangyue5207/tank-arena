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
    lastContactAt: null,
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
  if (fire && skill.caution && bounceHitsSelf(self, shot.angle, walls)) fire = false;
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
  if (!hit || hit.t <= 0.02 || hit.t >= 0.98) return maxTime;
  return Math.max(0.02, hit.t * maxTime);
}

function bulletLife(bullet) {
  const age = Number(bullet?.age);
  return Math.max(0, BULLET_MAX_LIFE - (Number.isFinite(age) ? age : 0));
}

function bounceHitsSelf(self, angle, walls) {
  const vx = Math.cos(angle) * BULLET_SPEED;
  const vy = Math.sin(angle) * BULLET_SPEED;
  const muzzle = {
    x: self.x + Math.cos(angle) * 22,
    y: self.y + Math.sin(angle) * 22,
  };
  const reach = { x: muzzle.x + vx * 0.55, y: muzzle.y + vy * 0.55 };
  const hit = closestWallHit(muzzle, reach, walls);
  if (!hit || hit.t <= 0.08 || hit.t >= 0.94) return false;
  const reflected = reflectedVelocity(vx, vy, hit.wall);
  const speed = Math.hypot(reflected.vx, reflected.vy) || 1;
  const origin = {
    x: hit.x + (reflected.vx / speed) * 0.8,
    y: hit.y + (reflected.vy / speed) * 0.8,
  };
  const leg = flightLimit(origin, reflected.vx, reflected.vy, 0.55, walls);
  const time = approachTime(self, origin.x, origin.y, reflected.vx, reflected.vy, leg);
  if (time == null || time > 0.45) return false;
  return lineMiss(self, origin.x, origin.y, reflected.vx, reflected.vy, time) <= 16;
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
    if (direct != null && shotLineMiss(self, bullet) < window.width) {
      threats.push({
        x: bullet.x, y: bullet.y, vx: bullet.vx, vy: bullet.vy, start: 0, time: direct, end: limit,
      });
      seen = true;
    }
    const ownLeaving = own && ray != null && ray < -0.02;
    const miss = ray == null ? Infinity : lineMiss(self, bullet.x, bullet.y, bullet.vx, bullet.vy, ray);
    const alongside = !ownLeaving && ray != null && ray > -0.25 && ray <= limit && gap <= NEAR_PASS;
    const skim = !ownLeaving && ray != null && ray > 0.02 && ray <= limit && miss <= NEAR_PASS;
    if (!seen && (alongside || skim)) {
      threats.push({
        x: bullet.x,
        y: bullet.y,
        vx: bullet.vx,
        vy: bullet.vy,
        start: 0,
        time: Math.max(ray, 0.02),
        end: limit,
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
    const bounceWindow = Math.min(window.bounceHorizon, horizon);
    for (let hop = 0; hop < depth; hop += 1) {
      if (hop > 0 && used >= MAX_RICOCHETS) break;
      const remain = bounceWindow - elapsed;
      if (remain <= 0.02) break;
      const reach = { x: x + vx * remain, y: y + vy * remain };
      const hit = closestWallHit({ x, y }, reach, walls);
      if (!hit || hit.t <= 0.02 || hit.t >= 0.98) break;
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
        const shot = {
          x: hit.x,
          y: hit.y,
          vx: reflected.vx,
          vy: reflected.vy,
          start: elapsed + before,
          time: elapsed + before + bounced,
          end: elapsed + before + leg,
        };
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

function escapeAngle(self, shot) {
  const time = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
  const t = Math.max(time ?? 0, 0);
  const px = shot.x + shot.vx * t;
  const py = shot.y + shot.vy * t;
  if (Math.hypot(self.x - px, self.y - py) < 8) return Math.atan2(shot.vx, -shot.vy);
  return Math.atan2(self.y - py, self.x - px);
}

function evade(self, threats, walls, skill, preferAngle) {
  const escape = escapeAngle(self, threats[0]);
  const speed = skill.cruise * MAX_SPEED;
  const graze = skill.threat.graze;
  const back = normalizeAngle(self.heading + Math.PI);
  const stay = firstHit(self, self.heading, 0, speed, threats, graze);
  let drive = null;
  for (const option of [
    { direction: self.heading, sign: 1 },
    { direction: back, sign: -1 },
  ]) {
    const err = Math.abs(normalizeAngle(escape - option.direction));
    if (err >= 0.8) continue;
    for (const length of skill.steps ?? [28]) {
      if (!standable(self, alongHull(self, option.direction, length), walls)) continue;
      const hit = firstHit(self, option.direction, length, speed, threats, graze);
      if (!drive || hit > drive.hit || (hit === drive.hit && length < drive.length)) {
        drive = { ...option, err, hit, length };
      }
    }
  }
  if (drive && (drive.hit === Infinity || drive.hit > stay + 0.08)) {
    return { turn: 0, throttle: drive.sign * skill.cruise, angle: drive.direction };
  }
  const yaw = preferAngle == null ? normalizeAngle(escape - self.heading) : normalizeAngle(preferAngle - self.heading);
  const turn = Math.abs(yaw) < 0.04 ? (normalizeAngle(escape - self.heading) >= 0 ? 1 : -1) : (yaw >= 0 ? 1 : -1);
  const alignTime = Math.abs(normalizeAngle(escape - self.heading)) / TURN_RATE;
  if (stay < alignTime * 0.45) {
    let best = null;
    for (const option of [
      { direction: self.heading, sign: 1 },
      { direction: back, sign: -1 },
    ]) {
      if (!standable(self, alongHull(self, option.direction, 22), walls)) continue;
      const hit = firstHit(self, option.direction, 30, speed, threats, graze);
      if (!best || hit > best.hit) best = { ...option, hit };
    }
    if (best && (best.hit === Infinity || best.hit > stay + 0.3)) {
      return { turn: 0, throttle: best.sign * skill.cruise, angle: best.direction };
    }
  }
  return { turn, throttle: 0, angle: normalizeAngle(self.heading + turn * Math.min(0.7, TURN_RATE * 0.22)) };
}

export function sideOnHeading(self, target) {
  const bearing = angleTo(self.x, self.y, target.x, target.y);
  const left = normalizeAngle(bearing - Math.PI / 2);
  const right = normalizeAngle(bearing + Math.PI / 2);
  return Math.abs(normalizeAngle(left - self.heading)) <= Math.abs(normalizeAngle(right - self.heading))
    ? left
    : right;
}

const TOO_CLOSE = 260;
const PREFERRED_RANGE = 400;
const ORBIT_RANGE = 480;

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

function shouldKite(view, plan, target) {
  if (!target || plan.plant || plan.press || plan.chase) return false;
  const goalIsTarget = !plan.goal || samePoint(plan.goal, target);
  if (!plan.hold && !goalIsTarget) return false;
  const dist = distance(view.self, target);
  const los = hasDirectLine(view.self, target, view.map?.walls ?? []);
  if (los) return true;
  if (dist < ORBIT_RANGE) return true;
  return false;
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
  if (shouldKite(view, intentPlan, target)) action = rangedPlan(view, target);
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
      if (usableGoal(self, goal, walls)) action = { target, goal };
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
    let closestMiss = Infinity;
    for (const shot of threats) {
      const when = lineTime(self, shot.x, shot.y, shot.vx, shot.vy);
      if (when == null) continue;
      closestMiss = Math.min(closestMiss, lineMiss(self, shot.x, shot.y, shot.vx, shot.vy, when));
    }
    const urgent = closestMiss <= Math.max(48, graze + 16) && threats.some((shot) => passesClose(self, shot));
    if (plannedHit < Infinity || urgent) {
      if (stay === Infinity && plannedHit < Infinity && !urgent) {
        return holdBelowCeiling(self, { turn: 0, throttle: 0, aim: intent.aim, fire: intent.fire });
      }
      const dodge = evade(self, threats, walls, skill, mind.dodge.prefer());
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
