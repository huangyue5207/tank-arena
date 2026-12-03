import { CELL, ORIGIN_Y } from './map.js';

const COLS = 10;
const ROWS = 5;
const EPSILON = 1e-8;

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function cellForPoint(x, y) {
  return {
    col: clamp(Math.floor(x / CELL), 0, COLS - 1),
    row: clamp(Math.floor((y - ORIGIN_Y) / CELL), 0, ROWS - 1),
  };
}

function cellKey(cell) {
  return `${cell.col},${cell.row}`;
}

function cellCenter(cell) {
  return {
    x: (cell.col + 0.5) * CELL,
    y: ORIGIN_Y + (cell.row + 0.5) * CELL,
  };
}

function orientation(a, b, c) {
  const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  if (Math.abs(value) <= EPSILON) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(a, b, c) {
  return (
    b.x <= Math.max(a.x, c.x) + EPSILON
    && b.x + EPSILON >= Math.min(a.x, c.x)
    && b.y <= Math.max(a.y, c.y) + EPSILON
    && b.y + EPSILON >= Math.min(a.y, c.y)
  );
}

function segmentsIntersect(a, b, c, d) {
  const first = orientation(a, b, c);
  const second = orientation(a, b, d);
  const third = orientation(c, d, a);
  const fourth = orientation(c, d, b);
  if (first !== second && third !== fourth) return true;
  if (first === 0 && onSegment(a, c, b)) return true;
  if (second === 0 && onSegment(a, d, b)) return true;
  if (third === 0 && onSegment(c, a, d)) return true;
  if (fourth === 0 && onSegment(c, b, d)) return true;
  return false;
}

export function isSegmentClear(start, end, walls) {
  return !(walls ?? []).some((wall) => segmentsIntersect(
    start,
    end,
    { x: wall.x1, y: wall.y1 },
    { x: wall.x2, y: wall.y2 },
  ));
}

function neighbors(cell) {
  return [
    { col: cell.col + 1, row: cell.row },
    { col: cell.col - 1, row: cell.row },
    { col: cell.col, row: cell.row + 1 },
    { col: cell.col, row: cell.row - 1 },
  ].filter((next) => (
    next.col >= 0
    && next.col < COLS
    && next.row >= 0
    && next.row < ROWS
  ));
}

export function findPath(start, goal, map) {
  const startCell = cellForPoint(start.x, start.y);
  const goalCell = cellForPoint(goal.x, goal.y);
  const walls = map?.walls ?? [];
  const startKey = cellKey(startCell);
  const goalKey = cellKey(goalCell);
  const queue = [startCell];
  const previous = new Map([[startKey, null]]);

  while (queue.length > 0) {
    const current = queue.shift();
    const currentKey = cellKey(current);
    if (currentKey === goalKey) break;
    for (const next of neighbors(current)) {
      const nextKey = cellKey(next);
      if (previous.has(nextKey)) continue;
      if (!isSegmentClear(cellCenter(current), cellCenter(next), walls)) continue;
      previous.set(nextKey, current);
      queue.push(next);
    }
  }

  if (!previous.has(goalKey)) {
    return [cellCenter(startCell), { x: goal.x, y: goal.y }];
  }

  const cells = [];
  let current = goalCell;
  while (current) {
    cells.push(current);
    current = previous.get(cellKey(current));
  }
  cells.reverse();
  return cells.map(cellCenter);
}

export function nextWaypoint(start, goal, map) {
  const startCell = cellForPoint(start.x, start.y);
  const goalCell = cellForPoint(goal.x, goal.y);
  if (cellKey(startCell) === cellKey(goalCell)) {
    return { x: goal.x, y: goal.y };
  }
  const path = findPath(start, goal, map);
  if (path.length < 2) return { x: goal.x, y: goal.y };
  const center = path[0];
  if (Math.hypot(start.x - center.x, start.y - center.y) > 18) {
    return center;
  }
  return path[1];
}

export function createPathFollower() {
  let goalKey = null;
  let path = [];
  let waypointIndex = 1;

  return {
    next(start, goal, map) {
      const goalCell = cellForPoint(goal.x, goal.y);
      const nextGoalKey = cellKey(goalCell);
      if (nextGoalKey !== goalKey || path.length === 0) {
        goalKey = nextGoalKey;
        path = findPath(start, goal, map);
        waypointIndex = 1;
      }

      while (
        waypointIndex < path.length
        && Math.hypot(
          start.x - path[waypointIndex].x,
          start.y - path[waypointIndex].y,
        ) <= 18
      ) {
        waypointIndex += 1;
      }
      return waypointIndex < path.length
        ? path[waypointIndex]
        : { x: goal.x, y: goal.y };
    },
  };
}

export function normalizeAngle(angle) {
  let result = angle;
  while (result > Math.PI) result -= Math.PI * 2;
  while (result < -Math.PI) result += Math.PI * 2;
  return result;
}

export function angleTo(x1, y1, x2, y2) {
  return Math.atan2(y2 - y1, x2 - x1);
}

export function turnToward(heading, target, scale = 0.4) {
  return clamp(normalizeAngle(target - heading) / scale, -1, 1);
}

export function driveToward(self, target, throttle = 1, turnScale = 0.4) {
  const targetAngle = angleTo(self.x, self.y, target.x, target.y);
  return {
    turn: turnToward(self.heading, targetAngle, turnScale),
    throttle,
  };
}
