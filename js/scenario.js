import { TANK_DEFS, getWalls } from './map.js';
import {
  BULLET_SPEED, FIRE_COOLDOWN, MAX_SPEED, TANK_RADIUS, TICK_DT, TURN_RATE, WORLD_HEIGHT, WORLD_WIDTH,
  createWorld, stepWorld,
} from './physics.js';
import { createReplayCapture } from './replay.js';

const TANK_IDS = new Set(TANK_DEFS.map((tank) => tank.id));
const MIN_DURATION = 0.2;
const MAX_DURATION = 20;
const MOVE_DISTANCE = 8;
const ARENA_TOP = 50;
const ARENA_BOTTOM = 650;

function fail(message) {
  throw new Error(message);
}

function number(value, message) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) fail(message);
  return parsed;
}

function stripFence(text) {
  const trimmed = String(text).trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1] : trimmed;
}

function tankDef(id) {
  return TANK_DEFS.find((tank) => tank.id === id);
}

export function parseActionPlan(input) {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(stripFence(input));
    } catch {
      fail('模型没有返回可用的 JSON 动作计划。');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('动作计划必须是一个对象。');
  const duration = number(value.duration, '动作计划缺少有效时长。');
  if (duration < MIN_DURATION || duration > MAX_DURATION) fail(`时长必须在 ${MIN_DURATION} 到 ${MAX_DURATION} 秒之间。`);
  if (!Array.isArray(value.tanks) || !value.tanks.length) fail('动作计划至少要有一辆坦克。');

  const seen = new Set();
  const tanks = value.tanks.map((tank) => {
    if (!tank || typeof tank !== 'object') fail('坦克数据无效。');
    if (!TANK_IDS.has(tank.id)) fail(`未知坦克 ${tank.id}。`);
    if (seen.has(tank.id)) fail(`坦克 ${tank.id} 重复出现。`);
    seen.add(tank.id);
    const x = number(tank.x, `${tank.id} 的横坐标无效。`);
    const y = number(tank.y, `${tank.id} 的纵坐标无效。`);
    if (x < TANK_RADIUS || x > WORLD_WIDTH - TANK_RADIUS || y < ARENA_TOP + TANK_RADIUS || y > ARENA_BOTTOM - TANK_RADIUS) {
      fail(`${tank.id} 的位置在场地外面。`);
    }
    const heading = number(tank.heading ?? 0, `${tank.id} 的朝向无效。`);
    const turret = tank.turret === undefined ? heading : number(tank.turret, `${tank.id} 的炮塔朝向无效。`);
    return { id: tank.id, x, y, heading, turret };
  });

  const cues = (value.cues ?? []).map((cue) => {
    if (!cue || typeof cue !== 'object') fail('动作数据无效。');
    if (!seen.has(cue.tank)) fail(`动作指向了未出场的坦克 ${cue.tank}。`);
    const start = number(cue.start, '动作开始时间无效。');
    const end = number(cue.end, '动作结束时间无效。');
    if (end < start) fail('动作的结束时间不能早于开始时间。');
    const command = { tank: cue.tank, start, end };
    if (cue.turn !== undefined) command.turn = Math.max(-1, Math.min(1, number(cue.turn, '转向无效。')));
    if (cue.throttle !== undefined) command.throttle = Math.max(-1, Math.min(1, number(cue.throttle, '油门无效。')));
    if (cue.fire !== undefined) {
      if (typeof cue.fire !== 'boolean') fail('开火必须是 true 或 false。');
      command.fire = cue.fire;
    }
    if (cue.aim !== undefined) command.aim = number(cue.aim, '炮塔瞄准无效。');
    return command;
  });

  const bullets = (value.bullets ?? []).map((bullet) => {
    if (!bullet || typeof bullet !== 'object') fail('初始子弹数据无效。');
    if (!seen.has(bullet.ownerId)) fail(`初始子弹的主人 ${bullet.ownerId} 没有出场。`);
    return {
      ownerId: bullet.ownerId,
      x: number(bullet.x, '初始子弹横坐标无效。'),
      y: number(bullet.y, '初始子弹纵坐标无效。'),
      vx: number(bullet.vx, '初始子弹速度无效。'),
      vy: number(bullet.vy, '初始子弹速度无效。'),
      bounces: bullet.bounces === undefined ? 0 : number(bullet.bounces, '初始子弹反弹次数无效。'),
    };
  });

  const expect = value.expect;
  if (!expect || typeof expect !== 'object' || Array.isArray(expect)) fail('动作计划缺少可核对的预期。');
  const lists = ['alive', 'dead', 'moved'].filter((key) => expect[key] !== undefined);
  for (const key of lists) {
    if (!Array.isArray(expect[key])) fail(`预期中的 ${key} 必须是数组。`);
    for (const id of expect[key]) if (!seen.has(id)) fail(`预期提到了未出场的坦克 ${id}。`);
  }
  const kills = expect.kills === undefined ? [] : expect.kills;
  if (!Array.isArray(kills)) fail('预期击杀必须是数组。');
  const expectedKills = kills.map((kill) => {
    if (!kill || !seen.has(kill.killerId) || !seen.has(kill.victimId)) fail('预期击杀里的坦克没有出场。');
    return { killerId: kill.killerId, victimId: kill.victimId };
  });
  if (!expect.alive?.length && !expect.dead?.length && !expect.moved?.length && !expectedKills.length) {
    fail('预期至少要包含存活、出局、击杀或位移。');
  }
  return {
    duration, tanks, cues, bullets,
    expect: {
      alive: [...(expect.alive ?? [])],
      dead: [...(expect.dead ?? [])],
      moved: [...(expect.moved ?? [])],
      kills: expectedKills,
    },
  };
}

function commandAt(plan, tankId, time) {
  const command = { turn: 0, throttle: 0, fire: false };
  for (const cue of plan.cues) {
    if (cue.tank !== tankId || time < cue.start || time >= cue.end) continue;
    if (cue.turn !== undefined) command.turn = cue.turn;
    if (cue.throttle !== undefined) command.throttle = cue.throttle;
    if (cue.fire !== undefined) command.fire = cue.fire;
    if (cue.aim !== undefined) command.aim = cue.aim;
  }
  return command;
}

function evaluate(plan, world, events, starts) {
  const kills = events.filter((event) => event.type === 'kill').map((event) => ({
    killerId: event.killerId, victimId: event.victimId, time: event.time,
  }));
  const tanks = world.tanks.map((tank) => {
    const start = starts.get(tank.id);
    return {
      id: tank.id, x: tank.x, y: tank.y, alive: tank.alive,
      moved: Math.hypot(tank.x - start.x, tank.y - start.y) > MOVE_DISTANCE,
    };
  });
  const failures = [];
  for (const id of plan.expect.alive) {
    if (!tanks.find((tank) => tank.id === id)?.alive) failures.push(`预期 ${id} 存活，实际已经出局。`);
  }
  for (const id of plan.expect.dead) {
    if (tanks.find((tank) => tank.id === id)?.alive) failures.push(`预期 ${id} 出局，实际仍存活。`);
  }
  for (const id of plan.expect.moved) {
    if (!tanks.find((tank) => tank.id === id)?.moved) failures.push(`预期 ${id} 发生位移，实际几乎没动。`);
  }
  for (const kill of plan.expect.kills) {
    if (!kills.some((item) => item.killerId === kill.killerId && item.victimId === kill.victimId)) {
      failures.push(`预期 ${kill.killerId} 击杀 ${kill.victimId}，实际没有发生。`);
    }
  }
  for (const kill of kills) {
    if (!plan.expect.kills.some((item) => item.killerId === kill.killerId && item.victimId === kill.victimId)) {
      failures.push(`出现了计划外的击杀：${kill.killerId} 击杀 ${kill.victimId}。`);
    }
  }
  return { ok: failures.length === 0, failures, trace: { kills, tanks } };
}

export function playActionPlan(input) {
  const plan = parseActionPlan(input);
  const tanks = plan.tanks.map((tank) => ({ ...tankDef(tank.id), ...tank }));
  const world = createWorld({ tanks, walls: getWalls() });
  const starts = new Map(world.tanks.map((tank) => [tank.id, { x: tank.x, y: tank.y }]));
  for (const bullet of plan.bullets) {
    world.bullets.push({
      id: world.nextBulletId, x: bullet.x, y: bullet.y, vx: bullet.vx, vy: bullet.vy,
      bounces: bullet.bounces, ownerId: bullet.ownerId, age: 0, alive: true,
    });
    world.nextBulletId += 1;
  }
  let packet;
  const capture = createReplayCapture((value) => { packet = value; }, TANK_RADIUS + 2);
  capture.start(world, { gameIndex: 1, totals: {} }, 0);
  const events = [];
  const steps = Math.round(plan.duration / TICK_DT);
  for (let step = 0; step < steps; step += 1) {
    const commands = {};
    for (const tank of world.tanks) {
      if (tank.alive) commands[tank.id] = commandAt(plan, tank.id, world.time);
    }
    const stepEvents = stepWorld(world, commands, TICK_DT);
    events.push(...stepEvents);
    capture.frame(world, stepEvents);
  }
  const outcome = evaluate(plan, world, events, starts);
  capture.finish({ winnerId: null, dodges: [], tanks: {} }, outcome.ok ? '剧本片段' : '剧本未完成', {});
  return { ...outcome, replay: packet.replay, events: packet.events };
}

export const SCENARIO_LIMITS = {
  worldWidth: WORLD_WIDTH,
  worldHeight: WORLD_HEIGHT,
  arenaTop: ARENA_TOP,
  arenaBottom: ARENA_BOTTOM,
  tankRadius: TANK_RADIUS,
  maxSpeed: MAX_SPEED,
  turnRate: TURN_RATE,
  bulletSpeed: BULLET_SPEED,
  fireCooldown: FIRE_COOLDOWN,
  minDuration: MIN_DURATION,
  maxDuration: MAX_DURATION,
  tankIds: [...TANK_IDS],
};
