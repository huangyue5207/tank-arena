import { createWorld, stepWorld, TICK_DT, MATCH_TIME_CAP } from './physics.js';
import { TANK_DEFS, getWalls, assignSpawns } from './map.js';
import { createSeriesState, decideMatchResult, applyMatchResult, SERIES_LENGTH } from './scoring.js';
import { createStatsCollector, recordTick, recordEvents, recordModes, recordDodges, closeOpenDodges, buildResults, buildBehaviorLog } from './stats.js';
import { createRuntime, stepScripts } from './script-runtime.js';
import { createScript as createGpt } from './scripts/gpt.js';
import { createScript as createClaude } from './scripts/claude.js';
import { createScript as createDeepseek } from './scripts/deepseek.js';
import { createScript as createDoubao } from './scripts/doubao.js';
import { createScript as createGemini } from './scripts/gemini.js';

export const RESULTS_DWELL_S = 3;

const SCRIPT_FACTORIES = {
  gpt: createGpt,
  claude: createClaude,
  deepseek: createDeepseek,
  doubao: createDoubao,
  gemini: createGemini,
};

const TANK_IDS = TANK_DEFS.map((t) => t.id);
const nameOf = (id) => id;

function emptyPoints() {
  const o = {};
  for (const id of TANK_IDS) o[id] = 0;
  return o;
}

export function createGame({ replay = null } = {}) {
  const game = {
    series: createSeriesState(TANK_IDS),
    seriesNumber: 1,
    replay,
    world: null,
    runtime: null,
    stats: null,
    paused: false,
    speed: 1,
    accumulator: 0,
    matchStatus: 'playing',
    results: null,
    resultsElapsed: 0,
    matchPoints: emptyPoints(),
    pointFlash: null,
    resultGameIndex: 1,
    behaviorLog: [],
  };
  startMatch(game);
  return game;
}

export function startMatch(game) {
  const spawns = assignSpawns();
  const tanks = TANK_DEFS.map((def) => ({
    ...def,
    x: spawns[def.id].x,
    y: spawns[def.id].y,
    heading: spawns[def.id].heading,
    turret: spawns[def.id].heading,
  }));
  game.world = createWorld({ tanks, walls: getWalls() });
  game.runtime = createRuntime(SCRIPT_FACTORIES);
  game.stats = createStatsCollector(TANK_IDS);
  game.matchStatus = 'playing';
  game.results = null;
  game.resultsElapsed = 0;
  game.accumulator = 0;
  game.matchPoints = emptyPoints();
  game.pointFlash = null;
  game.resultGameIndex = game.series.gameIndex;
  game.replay?.start(game.world, game.series, game.seriesNumber);
}

export function startSeries(game) {
  game.series = createSeriesState(TANK_IDS);
  game.seriesNumber += 1;
  game.behaviorLog = [];
  startMatch(game);
}

export function pause(game) {
  game.paused = true;
}

export function resume(game) {
  game.paused = false;
}

export function togglePause(game) {
  game.paused = !game.paused;
}

export function setSpeed(game, multiplier) {
  if (multiplier === 1 || multiplier === 2 || multiplier === 4) {
    game.speed = multiplier;
  }
}

export function skipToNextGame(game) {
  if (game.matchStatus === 'series_over') return;
  if (game.matchStatus === 'playing') {
    if (game.series.gameIndex < SERIES_LENGTH) {
      game.series.gameIndex += 1;
      startMatch(game);
    } else {
      startSeries(game);
    }
    return;
  }
  beginNextOrFinish(game);
}

function beginNextOrFinish(game) {
  if (game.series.history.length >= SERIES_LENGTH) {
    startSeries(game);
    return;
  }
  startMatch(game);
}

function finishMatch(game, result) {
  applyMatchResult(game.series, result);
  const duration = game.world.time;
  game.results = buildResults(game.stats, {
    winnerId: result.winnerId,
    drawIds: result.drawIds,
    duration,
    nameOf,
  });
  game.matchStatus = 'results';
  game.resultsElapsed = 0;
  game.resultGameIndex = result && game.series.history.length
    ? game.series.history[game.series.history.length - 1].gameIndex
    : game.series.gameIndex;
  const last = game.series.history[game.series.history.length - 1];
  game.matchPoints = { ...emptyPoints(), ...last.points };
  game.pointFlash = { ...last.points };
  closeOpenDodges(game.stats, game.world);
  const record = buildBehaviorLog(game.stats, {
    gameIndex: game.resultGameIndex,
    winnerId: result.winnerId,
    drawIds: result.drawIds,
    duration,
    aliveIds: game.world.tanks.filter((tank) => tank.alive).map((tank) => tank.id),
  });
  game.behaviorLog.push(record);
  for (const tank of game.world.tanks) {
    game.series.kills[tank.id] = (game.series.kills[tank.id] ?? 0) + tank.kills;
  }
  game.replay?.finish(record, game.results.title, game.series.totals);
  console.info(`BEHAVIOR ${JSON.stringify(record)}`);
}

function evaluateEnd(game, events) {
  const alive = game.world.tanks.filter((t) => t.alive);
  if (alive.length === 1) {
    finishMatch(game, decideMatchResult(alive.map((t) => t.id), []));
    return;
  }
  if (alive.length === 0) {
    const victims = events.filter((e) => e.type === 'kill').map((e) => e.victimId);
    finishMatch(game, decideMatchResult([], victims));
    return;
  }
  if (game.world.time >= MATCH_TIME_CAP) {
    finishMatch(game, decideMatchResult(alive.map((t) => t.id), []));
  }
}

export function tick(game, realDt) {
  if (game.paused) return [];
  if (game.matchStatus === 'series_over') return [];
  if (game.matchStatus === 'results') {
    game.resultsElapsed += realDt;
    if (game.resultsElapsed >= RESULTS_DWELL_S) beginNextOrFinish(game);
    return [];
  }
  game.accumulator += realDt * game.speed;
  const allEvents = [];
  while (game.accumulator >= TICK_DT && game.matchStatus === 'playing') {
    game.accumulator -= TICK_DT;
    const commands = stepScripts(game.runtime, game.world);
    const events = stepWorld(game.world, commands, TICK_DT);
    recordTick(game.stats, game.world);
    recordEvents(game.stats, events);
    recordModes(game.stats, commands, game.world.time, TICK_DT);
    recordDodges(game.stats, commands, game.world, events, TICK_DT);
    game.replay?.frame(game.world, events);
    allEvents.push(...events);
    evaluateEnd(game, events);
  }
  return allEvents;
}

export function getSnapshot(game) {
  let gameIndex = game.series.gameIndex;
  if (game.matchStatus === 'results' || game.matchStatus === 'series_over') {
    gameIndex = game.resultGameIndex;
  }
  return {
    world: game.world,
    series: {
      gameIndex,
      seriesLength: SERIES_LENGTH,
      totals: { ...game.series.totals },
      kills: { ...game.series.kills },
    },
    match: {
      status: game.matchStatus,
      kills: Object.fromEntries(game.world.tanks.map((t) => [t.id, t.kills])),
      matchPoints: { ...game.matchPoints },
      pointFlash: game.pointFlash ? { ...game.pointFlash } : null,
    },
    results: game.results
      ? {
          title: game.results.title,
          behaviorLine: game.results.behaviorLine,
          killLogLines: [...game.results.killLogLines],
          winnerId: game.results.winnerId,
          drawIds: [...game.results.drawIds],
        }
      : null,
    paused: game.paused,
    speed: game.speed,
  };
}
