export const WIN_POINTS = 1;
export const DRAW_POINTS = 0.5;
export const SERIES_LENGTH = 100;

export function formatPoints(value) {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(1);
}

export function createSeriesState(tankIds) {
  const totals = {};
  const kills = {};
  for (const id of tankIds) {
    totals[id] = 0;
    kills[id] = 0;
  }
  return { seriesLength: SERIES_LENGTH, gameIndex: 1, totals, kills, history: [] };
}

export function decideMatchResult(aliveIdsAtEnd, simultaneousLastEliminatedIds) {
  if (aliveIdsAtEnd.length === 1) {
    return { type: 'win', winnerId: aliveIdsAtEnd[0], drawIds: [] };
  }
  if (aliveIdsAtEnd.length >= 2) {
    return { type: 'draw', winnerId: null, drawIds: [...aliveIdsAtEnd] };
  }
  return { type: 'draw', winnerId: null, drawIds: [...simultaneousLastEliminatedIds] };
}

export function applyMatchResult(seriesState, result) {
  const points = {};
  for (const id of Object.keys(seriesState.totals)) points[id] = 0;
  if (result.type === 'win') {
    seriesState.totals[result.winnerId] += WIN_POINTS;
    points[result.winnerId] = WIN_POINTS;
  } else {
    for (const id of result.drawIds) {
      seriesState.totals[id] += DRAW_POINTS;
      points[id] = DRAW_POINTS;
    }
  }
  seriesState.history.push({
    gameIndex: seriesState.gameIndex,
    type: result.type,
    winnerId: result.winnerId,
    drawIds: [...result.drawIds],
    points,
  });
  if (seriesState.gameIndex < seriesState.seriesLength) {
    seriesState.gameIndex += 1;
  }
}

export function seriesRangeLabel(gameIndex, status) {
  const end = status === 'series_over' ? SERIES_LENGTH : gameIndex;
  return `FFA GAMES 1-${end}`;
}
