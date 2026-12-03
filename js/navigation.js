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

function segmentIntersection(a, b, c, d) {
  const denominator = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(denominator) < EPSILON) return null;
  const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / denominator;
  const u = ((a.x - c.x) * (a.y - b.y) - (a.y - c.y) * (a.x - b.x)) / denominator;
  if (t < -EPSILON || t > 1 + EPSILON || u < -EPSILON || u > 1 + EPSILON) return null;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, t };
}

export function isSegmentClear(start, end, walls) {
  return !(walls ?? []).some((wall) => segmentsIntersect(
    start,
    end,
    { x: wall.x1, y: wall.y1 },
    { x: wall.x2, y: wall.y2 },
  ));
}

export function closestWallHit(start, end, walls) {
  let best = null;
  for (const wall of walls ?? []) {
    const hit = segmentIntersection(
      start,
      end,
      { x: wall.x1, y: wall.y1 },
      { x: wall.x2, y: wall.y2 },
    );
    if (!hit) continue;
    if (!best || hit.t < best.t) best = { ...hit, wall };
  }
  return best;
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

function parseKey(key) {
  const [col, row] = key.split(',').map(Number);
  return { col, row };
}

function stepCost(cell) {
  return cell.row === 0 ? 5 : 1;
}

export function cellOpenings(point, walls) {
  const cell = cellForPoint(point.x, point.y);
  const center = cellCenter(cell);
  return neighbors(cell).filter((next) => isSegmentClear(center, cellCenter(next), walls)).length;
}

export function findPath(start, goal, map) {
  const startCell = cellForPoint(start.x, start.y);
  const goalCell = cellForPoint(goal.x, goal.y);
  const walls = map?.walls ?? [];
  const startKey = cellKey(startCell);
  const goalKey = cellKey(goalCell);
  const cost = new Map([[startKey, 0]]);
  const previous = new Map([[startKey, null]]);
  const settled = new Set();

  while (settled.size < COLS * ROWS) {
    let currentKey = null;
    let best = Infinity;
    for (const [key, value] of cost) {
      if (settled.has(key)) continue;
      if (value < best) {
        best = value;
        currentKey = key;
      }
    }
    if (currentKey == null) break;
    settled.add(currentKey);
    if (currentKey === goalKey) break;
    const current = parseKey(currentKey);
    for (const next of neighbors(current)) {
      if (!isSegmentClear(cellCenter(current), cellCenter(next), walls)) continue;
      const nextKey = cellKey(next);
      const nextCost = best + stepCost(next);
      if (nextCost < (cost.get(nextKey) ?? Infinity)) {
        cost.set(nextKey, nextCost);
        previous.set(nextKey, current);
      }
    }
  }

  let targetKey = goalKey;
  if (!previous.has(goalKey)) {
    let bestDistance = Infinity;
    for (const key of previous.keys()) {
      const center = cellCenter(parseKey(key));
      const distance = Math.hypot(center.x - goal.x, center.y - goal.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        targetKey = key;
      }
    }
  }

  const cells = [];
  const seen = new Set();
  let current = parseKey(targetKey);
  while (current && !seen.has(cellKey(current))) {
    seen.add(cellKey(current));
    cells.push(current);
    current = previous.get(cellKey(current));
  }
  cells.reverse();
  return cells.map(cellCenter);
}

export function nextWaypoint(start, goal, map) {
  const startCell = cellForPoint(start.x, start.y);
  const goalCell = cellForPoint(goal.x, goal.y);
  const walls = map?.walls ?? [];
  if (cellKey(startCell) === cellKey(goalCell)) {
    if (isSegmentClear(start, goal, walls)) return { x: goal.x, y: goal.y };
    return cellCenter(startCell);
  }
  const path = findPath(start, goal, map);
  if (path.length < 2) return cellCenter(startCell);
  const center = path[0];
  if (Math.hypot(start.x - center.x, start.y - center.y) > 18) return center;
  return path[1];
}

export function createPathFollower() {
  let signature = '';
  let path = [];
  let waypointIndex = 1;

  return {
    next(start, goal, map) {
      const startCell = cellForPoint(start.x, start.y);
      const goalCell = cellForPoint(goal.x, goal.y);
      const nextSignature = `${cellKey(startCell)}>${cellKey(goalCell)}`;
      if (nextSignature !== signature || path.length === 0) {
        signature = nextSignature;
        path = findPath(start, goal, map);
        waypointIndex = 1;
      }

      while (
        waypointIndex < path.length
        && Math.hypot(start.x - path[waypointIndex].x, start.y - path[waypointIndex].y) <= 22
      ) {
        waypointIndex += 1;
      }
      let waypoint = waypointIndex < path.length ? path[waypointIndex] : path.at(-1);
      const walls = map?.walls ?? [];
      if (waypoint && !isSegmentClear(start, waypoint, walls)) {
        path = findPath(start, goal, map);
        waypointIndex = 1;
        while (
          waypointIndex < path.length
          && Math.hypot(start.x - path[waypointIndex].x, start.y - path[waypointIndex].y) <= 22
        ) {
          waypointIndex += 1;
        }
        waypoint = waypointIndex < path.length ? path[waypointIndex] : path.at(-1);
      }
      return waypoint ?? { x: start.x, y: start.y };
    },
  };
}

export function safeDrivePoint(self, target) {
  let x = clamp(target.x, 64, 1136);
  let y = clamp(target.y, 108, 592);
  if (self.y < 124) {
    x = self.x;
    y = Math.max(y, self.y + 150);
  } else if (self.y > 592) {
    y = Math.min(y, 520);
  }
  if (self.x < 48) x = Math.max(x, 140);
  if (self.x > 1152) x = Math.min(x, 1060);
  if (self.x > 980 && self.y < 220) y = Math.max(y, 300);
  return { x, y };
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
