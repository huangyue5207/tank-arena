import { WORLD_WIDTH, WORLD_HEIGHT } from './physics.js';

export function idleCommand() {
  return { turn: 0, throttle: 0, fire: false };
}

export function clampCommand(command) {
  if (!command || typeof command !== 'object') return idleCommand();
  const turn = Number(command.turn);
  const throttle = Number(command.throttle);
  const result = {
    turn: Number.isFinite(turn) ? Math.max(-1, Math.min(1, turn)) : 0,
    throttle: Number.isFinite(throttle) ? Math.max(-1, Math.min(1, throttle)) : 0,
    fire: command.fire === true,
  };
  const aim = Number(command.aim);
  if (command.aim !== undefined && Number.isFinite(aim)) result.aim = aim;
  return result;
}

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

export function buildTankView(world, tankId) {
  const tank = world.tanks.find((t) => t.id === tankId);
  const raw = {
    time: world.time,
    self: {
      id: tank.id,
      name: tank.name,
      x: tank.x,
      y: tank.y,
      heading: tank.heading,
      turret: tank.turret,
      cooldown: tank.cooldown,
      alive: tank.alive,
    },
    tanks: world.tanks.map((t) => ({
      id: t.id,
      name: t.name,
      x: t.x,
      y: t.y,
      heading: t.heading,
      turret: t.turret,
      alive: t.alive,
    })),
    bullets: world.bullets.filter((b) => b.alive !== false).map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
      bounces: b.bounces,
      age: b.age,
      ownerId: b.ownerId,
    })),
    map: {
      width: WORLD_WIDTH,
      height: WORLD_HEIGHT,
      walls: world.walls.map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })),
    },
  };
  return deepFreeze(structuredClone(raw));
}

export function createRuntime(scriptFactories) {
  const scripts = {};
  for (const [id, factory] of Object.entries(scriptFactories)) {
    scripts[id] = factory({ id, name: id });
  }
  return { scripts };
}

export function stepScripts(runtime, world) {
  const commands = {};
  for (const tank of world.tanks) {
    if (!tank.alive) continue;
    const script = runtime.scripts[tank.id];
    if (!script || typeof script.update !== 'function') {
      commands[tank.id] = idleCommand();
      continue;
    }
    try {
      const view = buildTankView(world, tank.id);
      const raw = script.update(view);
      const command = clampCommand(raw);
      if (typeof raw?.mode === 'string') command.mode = raw.mode;
      if (raw?.dodge && typeof raw.dodge === 'object') command.dodge = raw.dodge;
      commands[tank.id] = command;
    } catch {
      commands[tank.id] = idleCommand();
    }
  }
  return commands;
}
