import { TANK_RADIUS } from './physics.js';

export const CELL = 120;
export const ORIGIN_Y = 50;

export const TANK_DEFS = [
  { id: 'gpt', name: 'gpt', color: '#e53935' },
  { id: 'claude', name: 'claude', color: '#43a047' },
  { id: 'deepseek', name: 'deepseek', color: '#1e88e5' },
  { id: 'doubao', name: 'doubao', color: '#fb8c00' },
  { id: 'gemini', name: 'gemini', color: '#8e24aa' },
];

export const WALLS = [
  { x1: 0, y1: 50, x2: 1200, y2: 50 },
  { x1: 0, y1: 650, x2: 1200, y2: 650 },
  { x1: 0, y1: 50, x2: 0, y2: 650 },
  { x1: 1200, y1: 50, x2: 1200, y2: 650 },
  { x1: 240, y1: 170, x2: 480, y2: 170 },
  { x1: 480, y1: 290, x2: 600, y2: 290 },
  { x1: 0, y1: 410, x2: 240, y2: 410 },
  { x1: 480, y1: 410, x2: 600, y2: 410 },
  { x1: 720, y1: 410, x2: 840, y2: 410 },
  { x1: 120, y1: 530, x2: 240, y2: 530 },
  { x1: 600, y1: 530, x2: 720, y2: 530 },
  { x1: 120, y1: 50, x2: 120, y2: 170 },
  { x1: 240, y1: 170, x2: 240, y2: 290 },
  { x1: 240, y1: 410, x2: 240, y2: 530 },
  { x1: 360, y1: 170, x2: 360, y2: 530 },
  { x1: 480, y1: 290, x2: 480, y2: 410 },
  { x1: 480, y1: 530, x2: 480, y2: 650 },
  { x1: 600, y1: 410, x2: 600, y2: 530 },
  { x1: 720, y1: 50, x2: 720, y2: 170 },
  { x1: 720, y1: 410, x2: 720, y2: 530 },
  { x1: 840, y1: 170, x2: 840, y2: 290 },
  { x1: 840, y1: 410, x2: 840, y2: 650 },
  { x1: 960, y1: 170, x2: 960, y2: 410 },
  { x1: 960, y1: 530, x2: 960, y2: 650 },
  { x1: 1080, y1: 50, x2: 1080, y2: 170 },
  { x1: 1080, y1: 290, x2: 1080, y2: 530 },
];

export const SPAWN_SLOTS = {
  gpt: { x: 180, y: 110, heading: 0.4 },
  deepseek: { x: 60, y: 470, heading: 0.2 },
  claude: { x: 300, y: 350, heading: -0.2 },
  gemini: { x: 900, y: 350, heading: Math.PI },
  doubao: { x: 1140, y: 350, heading: Math.PI },
};

export function getWalls() {
  return WALLS.map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }));
}

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function rng() {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function clearance(x, y, walls) {
  let min = Infinity;
  for (const w of walls) {
    const dx = w.x2 - w.x1;
    const dy = w.y2 - w.y1;
    const len2 = dx * dx + dy * dy;
    const tt = len2 === 0 ? 0 : Math.max(
      0,
      Math.min(1, ((x - w.x1) * dx + (y - w.y1) * dy) / len2),
    );
    const px = w.x1 + tt * dx;
    const py = w.y1 + tt * dy;
    min = Math.min(min, Math.hypot(x - px, y - py));
  }
  return min;
}

export function jitterSpawn(slot, walls, rng) {
  for (let i = 0; i < 8; i += 1) {
    const x = slot.x + (rng() * 2 - 1) * 12;
    const y = slot.y + (rng() * 2 - 1) * 12;
    if (clearance(x, y, walls) >= TANK_RADIUS + 2) {
      return { x, y, heading: slot.heading };
    }
  }
  return { x: slot.x, y: slot.y, heading: slot.heading };
}

const SPAWN_MARGIN = TANK_RADIUS + 8;
const MIN_SPAWN_GAP = 84;

const FREE_POINTS = [];
for (let x = 48; x <= 1152; x += 48) {
  for (let y = 86; y <= 614; y += 48) {
    if (clearance(x, y, WALLS) >= SPAWN_MARGIN) FREE_POINTS.push({ x, y });
  }
}

let spawnNonce = 1;

function spawnRng(seed) {
  if (typeof seed === 'function') return seed;
  if (seed === undefined) {
    spawnNonce = (spawnNonce + 0x9e3779b9) >>> 0;
    const mixed = (Math.floor(Math.random() * 0x100000000) ^ spawnNonce ^ (Date.now() >>> 0)) >>> 0;
    return mulberry32(mixed || 1);
  }
  return mulberry32(Number(seed) >>> 0);
}

function hypot(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

const SPREAD_STEPS = [260, 220, 180, 140, MIN_SPAWN_GAP];
const CLOSE_SIGHT = 400;
const SEG_EPSILON = 1e-8;

function orientation(a, b, c) {
  const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  if (Math.abs(value) <= SEG_EPSILON) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(a, b, c) {
  return (
    b.x <= Math.max(a.x, c.x) + SEG_EPSILON
    && b.x + SEG_EPSILON >= Math.min(a.x, c.x)
    && b.y <= Math.max(a.y, c.y) + SEG_EPSILON
    && b.y + SEG_EPSILON >= Math.min(a.y, c.y)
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

function sightBlocked(a, b, walls) {
  return walls.some((wall) => segmentsIntersect(
    a,
    b,
    { x: wall.x1, y: wall.y1 },
    { x: wall.x2, y: wall.y2 },
  ));
}

function closeAndVisible(a, b, walls) {
  return hypot(a, b) < CLOSE_SIGHT && !sightBlocked(a, b, walls);
}

function pickSpread(rng) {
  const covered = pickSeparated(rng, true);
  if (covered) return covered;
  return pickSeparated(rng, false);
}

function pickSeparated(rng, breakCloseSight) {
  for (const spread of SPREAD_STEPS) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const chosen = [];
      while (chosen.length < TANK_DEFS.length) {
        const open = FREE_POINTS.filter((point) => chosen.every((other) => (
          hypot(point, other) >= spread
          && (!breakCloseSight || !closeAndVisible(point, other, WALLS))
        )));
        if (!open.length) break;
        chosen.push(open[Math.floor(rng() * open.length)]);
      }
      if (chosen.length === TANK_DEFS.length) return chosen;
    }
  }
  return null;
}

export function assignSpawns(seed) {
  const rng = spawnRng(seed);
  const chosen = pickSpread(rng) ?? FREE_POINTS.slice(0, TANK_DEFS.length);
  const result = {};
  TANK_DEFS.forEach((def, index) => {
    result[def.id] = {
      x: chosen[index].x,
      y: chosen[index].y,
      heading: rng() * Math.PI * 2,
    };
  });
  return result;
}
