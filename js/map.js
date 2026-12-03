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

function clearance(x, y, walls) {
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

export function assignSpawns(gameIndex) {
  const rng = mulberry32(gameIndex * 997);
  const result = {};
  for (const def of TANK_DEFS) {
    result[def.id] = jitterSpawn(SPAWN_SLOTS[def.id], WALLS, rng);
  }
  return result;
}
