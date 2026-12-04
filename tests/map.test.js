import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TANK_RADIUS, WORLD_WIDTH, WORLD_HEIGHT, closestPointOnSegment } from '../js/physics.js';
import { isSegmentClear } from '../js/navigation.js';
import {
  CELL,
  ORIGIN_Y,
  TANK_DEFS,
  WALLS,
  SPAWN_SLOTS,
  getWalls,
  mulberry32,
  jitterSpawn,
  assignSpawns,
} from '../js/map.js';

function minDistToWalls(x, y, walls) {
  let min = Infinity;
  for (const w of walls) {
    const p = closestPointOnSegment(x, y, w.x1, w.y1, w.x2, w.y2);
    min = Math.min(min, Math.hypot(x - p.x, y - p.y));
  }
  return min;
}

test('grid constants and tank roster are locked', () => {
  assert.equal(CELL, 120);
  assert.equal(ORIGIN_Y, 50);
  assert.deepEqual(TANK_DEFS.map((t) => t.id), ['gpt', 'claude', 'deepseek', 'doubao', 'gemini']);
  assert.equal(TANK_DEFS[0].color, '#e53935');
  assert.equal(TANK_DEFS[1].color, '#43a047');
  assert.equal(TANK_DEFS[2].color, '#1e88e5');
  assert.equal(TANK_DEFS[3].color, '#fb8c00');
  assert.equal(TANK_DEFS[4].color, '#8e24aa');
});

test('maze has 26 axis-aligned wall segments on the 120-grid', () => {
  assert.equal(WALLS.length, 26);
  for (const w of WALLS) {
    const axisAligned = w.x1 === w.x2 || w.y1 === w.y2;
    assert.ok(axisAligned, JSON.stringify(w));
    for (const v of [w.x1, w.x2]) {
      assert.ok(v >= 0 && v <= WORLD_WIDTH);
      assert.equal(v % CELL, 0);
    }
    for (const v of [w.y1, w.y2]) {
      assert.ok(v >= ORIGIN_Y && v <= ORIGIN_Y + 5 * CELL);
      assert.equal((v - ORIGIN_Y) % CELL, 0);
    }
  }
  assert.ok(WALLS.some((w) => w.x1 === 0 && w.x2 === 1200 && w.y1 === 50 && w.y2 === 50));
  assert.ok(WALLS.some((w) => w.x1 === 0 && w.x2 === 1200 && w.y1 === 650 && w.y2 === 650));
});

test('spawn slots sit in open rooms and stay clear of walls', () => {
  assert.equal(SPAWN_SLOTS.gpt.x, 180);
  assert.equal(SPAWN_SLOTS.gpt.y, 110);
  assert.equal(SPAWN_SLOTS.deepseek.x, 60);
  assert.equal(SPAWN_SLOTS.deepseek.y, 470);
  assert.equal(SPAWN_SLOTS.claude.x, 300);
  assert.equal(SPAWN_SLOTS.claude.y, 350);
  assert.equal(SPAWN_SLOTS.gemini.x, 900);
  assert.equal(SPAWN_SLOTS.gemini.y, 350);
  assert.equal(SPAWN_SLOTS.doubao.x, 1140);
  assert.equal(SPAWN_SLOTS.doubao.y, 350);
  for (const slot of Object.values(SPAWN_SLOTS)) {
    assert.ok(minDistToWalls(slot.x, slot.y, WALLS) >= TANK_RADIUS + 2);
  }
});

test('getWalls returns a copy', () => {
  const copy = getWalls();
  copy.pop();
  assert.equal(WALLS.length, 26);
});

test('mulberry32 is deterministic', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  assert.equal(a(), b());
  assert.equal(a(), b());
});

function spawnKey(spawns) {
  return TANK_DEFS.map((def) => {
    const point = spawns[def.id];
    return `${def.id}:${Math.round(point.x)},${Math.round(point.y)}`;
  }).join('|');
}

function assertSpread(spawns) {
  const points = TANK_DEFS.map((def) => spawns[def.id]);
  for (const point of points) {
    assert.ok(minDistToWalls(point.x, point.y, WALLS) >= TANK_RADIUS + 6);
    assert.ok(Number.isFinite(point.heading));
  }
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const gap = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
      assert.ok(gap >= 84, `tanks overlapped at ${gap.toFixed(0)}px`);
    }
  }
}

test('assignSpawns scatters a fresh layout for every seed', () => {
  const first = assignSpawns(1);
  const again = assignSpawns(1);
  const second = assignSpawns(2);
  assert.deepEqual(first, again);
  assert.notEqual(spawnKey(first), spawnKey(second));
  assertSpread(first);
  assertSpread(second);
  const homes = Object.values(SPAWN_SLOTS);
  const parkedOnClassic = TANK_DEFS.filter((def) => (
    homes.some((home) => Math.hypot(first[def.id].x - home.x, first[def.id].y - home.y) <= 12)
  ));
  assert.ok(parkedOnClassic.length < 5, 'a match still reused every classic pocket');
});

test('assignSpawns keeps close tanks behind walls when the maze allows it', () => {
  let isolated = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const spawns = assignSpawns(seed);
    const points = TANK_DEFS.map((def) => spawns[def.id]);
    const exposed = points.some((point, index) => points.slice(index + 1).some((other) => (
      Math.hypot(point.x - other.x, point.y - other.y) < 400 && isSegmentClear(point, other, WALLS)
    )));
    if (!exposed) isolated += 1;
  }
  assert.ok(isolated >= 36, `only ${isolated}/40 spawns broke close sightlines`);
});

test('jitterSpawn falls back to the original slot when the room is tight', () => {
  const walls = [
    { x1: 0, y1: 0, x2: 40, y2: 0 },
    { x1: 0, y1: 0, x2: 0, y2: 40 },
    { x1: 40, y1: 0, x2: 40, y2: 40 },
    { x1: 0, y1: 40, x2: 40, y2: 40 },
  ];
  const slot = { x: 20, y: 20, heading: 0 };
  const rng = () => 0.99;
  const out = jitterSpawn(slot, walls, rng);
  assert.equal(out.x, 20);
  assert.equal(out.y, 20);
});
