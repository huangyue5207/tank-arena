// node scripts/benchmark.js <first match seed> <100-game series> [workers]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { assignSpawns, TANK_DEFS, getWalls } from '../js/map.js';
import { createWorld, stepWorld, MATCH_TIME_CAP, TICK_DT } from '../js/physics.js';
import { createRuntime, stepScripts } from '../js/script-runtime.js';
import { decideMatchResult, SERIES_LENGTH } from '../js/scoring.js';

const ids = TANK_DEFS.map(t => t.id);
const factories = Object.fromEntries(await Promise.all(ids.map(async id =>
  [id, (await import(`../js/scripts/${id}.js`)).createScript])));

function play(seed) {
  const spawn = assignSpawns(seed);
  const tanks = TANK_DEFS.map(t => ({ ...t, ...spawn[t.id], turret: spawn[t.id].heading }));
  const world = createWorld({ tanks, walls: getWalls() });
  const runtime = createRuntime(factories);
  const gpt = world.tanks.find(t => t.id === 'gpt');
  let ticks = 0, chase = 0, first = null, suicide = 0;
  for (;;) {
    const commands = stepScripts(runtime, world);
    if (gpt.alive) {
      ticks++;
      if (commands.gpt.mode === 'chase') chase++;
    }
    const events = stepWorld(world, commands, TICK_DT);
    for (const e of events) {
      if (e.type === 'fire' && e.tankId === 'gpt') first ??= e.time;
      if (e.type === 'kill' && e.victimId === 'gpt' && e.killerId === 'gpt') suicide++;
    }
    const alive = world.tanks.filter(t => t.alive);
    if (alive.length <= 1 || world.time >= MATCH_TIME_CAP) {
      const victims = events.filter(e => e.type === 'kill').map(e => e.victimId);
      const { winnerId } = decideMatchResult(alive.map(t => t.id), victims);
      return { winnerId, ticks, chase, first, suicide };
    }
  }
}

function report(games) {
  const sum = key => games.reduce((n, g) => n + g[key], 0);
  const fired = games.filter(g => g.first != null).length;
  const wins = Object.fromEntries(ids.map(id => [id, games.filter(g => g.winnerId === id).length]));
  console.log(JSON.stringify({ games: games.length, wins, fired, firstShot: sum('first') / fired,
    chase: sum('chase') / sum('ticks'), suicide: sum('suicide') / games.length }));
}

if (isMainThread) {
  const [seed = 1, series = 10, workers = availableParallelism()] = process.argv.slice(2).map(Number);
  const total = SERIES_LENGTH * series;
  if (![seed, series, workers].every(Number.isSafeInteger) || seed < 0 || series < 1 ||
      workers < 1 || seed + total > 2 ** 32) throw Error('Invalid seed, series or worker count');
  const games = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(total, workers) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: seed });
    const dispatch = () => worker.postMessage(next < total ? next++ : null);
    worker.on('error', reject).on('exit', code => code ? reject(Error(`exit ${code}`)) : resolve());
    worker.on('message', ([i, game]) => {
      games[i] = game;
      dispatch();
    });
    dispatch();
  })));
  for (let i = 0; i < total; i += SERIES_LENGTH) report(games.slice(i, i + SERIES_LENGTH));
  report(games);
} else {
  parentPort.on('message', i => {
    if (i === null) return parentPort.close();
    parentPort.postMessage([i, play(workerData + i)]);
  });
}
