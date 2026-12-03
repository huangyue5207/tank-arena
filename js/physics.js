export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 700;
export const TANK_RADIUS = 14;
export const BULLET_RADIUS = 2.0;
export const DEFAULT_MAX_SPEED = 120;
export const DEFAULT_BULLET_SPEED = 250;
export const MAX_SPEED_MIN = 40;
export const MAX_SPEED_MAX = 240;
export const MAX_SPEED_STEP = 10;
export const BULLET_SPEED_MIN = 80;
export const BULLET_SPEED_MAX = 480;
export const BULLET_SPEED_STEP = 10;
export let MAX_SPEED = DEFAULT_MAX_SPEED;
export const TURN_RATE = 3.2;
export let BULLET_SPEED = DEFAULT_BULLET_SPEED;

function snapSpeed(value, min, max, step, current) {
  const number = Number(value);
  if (!Number.isFinite(number)) return current;
  const snapped = Math.round(number / step) * step;
  return Math.min(max, Math.max(min, snapped));
}

export function setMaxSpeed(value) {
  MAX_SPEED = snapSpeed(value, MAX_SPEED_MIN, MAX_SPEED_MAX, MAX_SPEED_STEP, MAX_SPEED);
  return MAX_SPEED;
}

export function setBulletSpeed(value) {
  BULLET_SPEED = snapSpeed(value, BULLET_SPEED_MIN, BULLET_SPEED_MAX, BULLET_SPEED_STEP, BULLET_SPEED);
  return BULLET_SPEED;
}

export const FIRE_COOLDOWN = 0.45;
export const MAX_RICOCHETS = 8;
export const BULLET_MAX_LIFE = 1.5;
export const TICK_DT = 1 / 60;
export const STATIONARY_THRESHOLD = 8;
export const MATCH_TIME_CAP = 180;

export function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function createWorld({ tanks, walls }) {
  return {
    time: 0,
    tanks: tanks.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      x: t.x,
      y: t.y,
      heading: t.heading ?? 0,
      turret: t.turret ?? t.heading ?? 0,
      cooldown: 0,
      alive: true,
      kills: 0,
      speed: 0,
    })),
    bullets: [],
    walls: (walls ?? []).map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })),
    nextBulletId: 1,
  };
}

export function applyTankCommand(tank, command, dt) {
  const turn = clamp(Number(command?.turn) || 0, -1, 1);
  const throttle = clamp(Number(command?.throttle) || 0, -1, 1);
  const movementHeading = tank.heading;
  tank.heading += turn * TURN_RATE * dt;
  if (command && command.aim !== undefined && Number.isFinite(Number(command.aim))) {
    tank.turret = Number(command.aim);
  }
  const speed = throttle * MAX_SPEED;
  tank.speed = Math.abs(speed);
  tank.x += Math.cos(movementHeading) * speed * dt;
  tank.y += Math.sin(movementHeading) * speed * dt;
}

export function closestPointOnSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { x: x1, y: y1 };
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
  return { x: x1 + t * dx, y: y1 + t * dy };
}

export function resolveTankWalls(tank, walls) {
  for (let i = 0; i < 3; i += 1) {
    for (const wall of walls) {
      const p = closestPointOnSegment(tank.x, tank.y, wall.x1, wall.y1, wall.x2, wall.y2);
      const ox = tank.x - p.x;
      const oy = tank.y - p.y;
      const dist = Math.hypot(ox, oy);
      if (dist >= TANK_RADIUS) continue;
      if (dist < 1e-8) {
        const nx = -(wall.y2 - wall.y1);
        const ny = wall.x2 - wall.x1;
        const nlen = Math.hypot(nx, ny) || 1;
        tank.x = p.x + (nx / nlen) * TANK_RADIUS;
        tank.y = p.y + (ny / nlen) * TANK_RADIUS;
      } else {
        const scale = TANK_RADIUS / dist;
        tank.x = p.x + ox * scale;
        tank.y = p.y + oy * scale;
      }
    }
  }
}

export function resolveTankTanks(tanks) {
  const living = tanks.filter((t) => t.alive);
  for (let i = 0; i < living.length; i += 1) {
    for (let j = i + 1; j < living.length; j += 1) {
      const a = living[i];
      const b = living[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const minDist = 2 * TANK_RADIUS;
      if (dist >= minDist) continue;
      if (dist < 1e-8) {
        dx = 1;
        dy = 0;
        dist = 1;
      }
      const overlap = (minDist - dist) / 2;
      const nx = dx / dist;
      const ny = dy / dist;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
    }
  }
}

export function spawnBullet(world, tank) {
  const angle = tank.turret;
  const offset = TANK_RADIUS + BULLET_RADIUS + 1;
  const bullet = {
    id: world.nextBulletId,
    x: tank.x + Math.cos(angle) * offset,
    y: tank.y + Math.sin(angle) * offset,
    vx: Math.cos(angle) * BULLET_SPEED,
    vy: Math.sin(angle) * BULLET_SPEED,
    bounces: 0,
    ownerId: tank.id,
    age: 0,
    alive: true,
  };
  world.nextBulletId += 1;
  world.bullets.push(bullet);
  return bullet;
}

function reflectVelocity(vx, vy, wall) {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { vx, vy: -vy };
  }
  return { vx: -vx, vy };
}

function firstWallHit(x, y, vx, vy, dt, walls) {
  const destX = x + vx * dt;
  const destY = y + vy * dt;
  let best = null;
  const steps = 8;
  for (const wall of walls) {
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const px = x + (destX - x) * t;
      const py = y + (destY - y) * t;
      const q = closestPointOnSegment(px, py, wall.x1, wall.y1, wall.x2, wall.y2);
      if (Math.hypot(px - q.x, py - q.y) <= BULLET_RADIUS) {
        if (!best || t < best.t) best = { t, wall, px, py, q };
        break;
      }
    }
  }
  return best;
}

export function stepBullets(world, dt) {
  const events = [];
  for (const bullet of world.bullets) {
    if (!bullet.alive) continue;
    bullet.age += dt;
    if (bullet.age >= BULLET_MAX_LIFE) {
      bullet.alive = false;
      continue;
    }
    let remain = dt;
    for (let guard = 0; guard < 4 && bullet.alive && remain > 1e-8; guard += 1) {
      const hit = firstWallHit(bullet.x, bullet.y, bullet.vx, bullet.vy, remain, world.walls);
      if (!hit) {
        bullet.x += bullet.vx * remain;
        bullet.y += bullet.vy * remain;
        remain = 0;
        break;
      }
      const preT = Math.max(0, hit.t - 1 / 8);
      bullet.x += bullet.vx * remain * preT;
      bullet.y += bullet.vy * remain * preT;
      remain *= 1 - preT;
      const reflected = reflectVelocity(bullet.vx, bullet.vy, hit.wall);
      bullet.vx = reflected.vx;
      bullet.vy = reflected.vy;
      bullet.bounces += 1;
      if (bullet.bounces > MAX_RICOCHETS) {
        bullet.alive = false;
        remain = 0;
        break;
      }
      const speed = Math.hypot(bullet.vx, bullet.vy) || 1;
      bullet.x += (bullet.vx / speed) * 0.6;
      bullet.y += (bullet.vy / speed) * 0.6;
    }
    if (!bullet.alive) continue;
    for (const tank of world.tanks) {
      if (!tank.alive || tank.id === bullet.ownerId) continue;
      if (Math.hypot(tank.x - bullet.x, tank.y - bullet.y) < TANK_RADIUS + BULLET_RADIUS) {
        tank.alive = false;
        bullet.alive = false;
        const killer = world.tanks.find((t) => t.id === bullet.ownerId);
        if (killer) killer.kills += 1;
        events.push({
          type: 'kill',
          time: world.time,
          killerId: bullet.ownerId,
          victimId: tank.id,
          bounces: bullet.bounces,
          bulletId: bullet.id,
        });
        break;
      }
    }
  }
  world.bullets = world.bullets.filter((b) => b.alive);
  return events;
}

export function stepWorld(world, commandsById, dt) {
  world.time += dt;
  const events = [];
  const startPos = new Map();
  for (const tank of world.tanks) {
    if (!tank.alive) continue;
    startPos.set(tank.id, { x: tank.x, y: tank.y });
    tank.cooldown = Math.max(0, tank.cooldown - dt);
    const command = commandsById?.[tank.id] ?? { turn: 0, throttle: 0, fire: false };
    applyTankCommand(tank, command, dt);
    resolveTankWalls(tank, world.walls);
    if (command.fire === true && tank.cooldown <= 0) {
      const bullet = spawnBullet(world, tank);
      tank.cooldown = FIRE_COOLDOWN;
      events.push({ type: 'fire', time: world.time, tankId: tank.id, bulletId: bullet.id });
    }
  }
  resolveTankTanks(world.tanks);
  for (const tank of world.tanks) {
    if (!tank.alive) continue;
    const s = startPos.get(tank.id);
    tank.speed = Math.hypot(tank.x - s.x, tank.y - s.y) / dt;
  }
  events.push(...stepBullets(world, dt));
  return events;
}
