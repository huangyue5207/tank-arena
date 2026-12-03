import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cellForPoint,
  createPathFollower,
  findPath,
  isSegmentClear,
  nextWaypoint,
} from '../js/navigation.js';
import { CELL, ORIGIN_Y, SPAWN_SLOTS, WALLS } from '../js/map.js';

const map = { width: 1200, height: 700, walls: WALLS };

test('cellForPoint maps world coordinates to the locked maze grid', () => {
  assert.deepEqual(cellForPoint(SPAWN_SLOTS.gpt.x, SPAWN_SLOTS.gpt.y), { col: 1, row: 0 });
  assert.deepEqual(cellForPoint(SPAWN_SLOTS.claude.x, SPAWN_SLOTS.claude.y), { col: 2, row: 2 });
  assert.deepEqual(cellForPoint(1199, ORIGIN_Y + 5 * CELL - 1), { col: 9, row: 4 });
});

test('findPath routes between spawn rooms through open corridor centers', () => {
  const path = findPath(SPAWN_SLOTS.gpt, SPAWN_SLOTS.claude, map);
  assert.ok(path.length >= 3);
  assert.deepEqual(path[0], { x: 180, y: 110 });
  assert.deepEqual(path.at(-1), { x: 300, y: 350 });
  for (let i = 1; i < path.length; i += 1) {
    assert.ok(isSegmentClear(path[i - 1], path[i], WALLS), `${JSON.stringify(path[i - 1])} -> ${JSON.stringify(path[i])}`);
  }
});

test('nextWaypoint chooses a corridor center before a distant enemy', () => {
  const waypoint = nextWaypoint(SPAWN_SLOTS.gpt, SPAWN_SLOTS.claude, map);
  assert.ok(waypoint);
  assert.notDeepEqual(waypoint, SPAWN_SLOTS.claude);
  assert.ok(waypoint.x % CELL === CELL / 2);
  assert.ok((waypoint.y - ORIGIN_Y) % CELL === CELL / 2);
});

test('nextWaypoint returns the target when the target is in the same room', () => {
  const target = { x: 210, y: 130 };
  assert.deepEqual(nextWaypoint(SPAWN_SLOTS.gpt, target, map), target);
});

test('createPathFollower replans after the tank changes cells', () => {
  const follower = createPathFollower();
  const goal = { x: 900, y: 350 };
  const first = follower.next({ x: 300, y: 350 }, goal, map);
  assert.deepEqual(first, { x: 300, y: 470 });
  const afterCellChange = follower.next({ x: 300, y: 230 }, goal, map);
  assert.ok(isSegmentClear({ x: 300, y: 230 }, afterCellChange, WALLS));
  assert.notDeepEqual(afterCellChange, first);
});

test('routes leave the outer top corridor when a lower corridor reaches the goal', () => {
  const fromGpt = findPath({ x: 180, y: 110 }, { x: 660, y: 350 }, map);
  assert.deepEqual(fromGpt[1], { x: 180, y: 230 });
  const fromDoubao = findPath({ x: 1140, y: 350 }, { x: 300, y: 350 }, map);
  assert.ok(
    fromDoubao.every((point) => point.y > 120 || point.x < 1000),
    fromDoubao.map((point) => `${point.x},${point.y}`).join(' '),
  );
});
