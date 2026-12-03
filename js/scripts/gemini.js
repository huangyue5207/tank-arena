import {
  angleTo,
  createPathFollower,
  driveToward,
  isSegmentClear,
  normalizeAngle,
} from '../navigation.js';

function bankAim(self, enemy, walls) {
  let best = null;
  let bestScore = Infinity;
  for (const w of walls) {
    const vertical = w.x1 === w.x2;
    const span = vertical ? w.y2 - w.y1 : w.x2 - w.x1;
    const start = vertical ? self.y : self.x;
    const target = vertical ? enemy.y : enemy.x;
    let impact = (start + target) / 2;
    const midpoint = vertical ? (w.y1 + w.y2) / 2 : (w.x1 + w.x2) / 2;
    const low = vertical ? Math.min(w.y1, w.y2) : Math.min(w.x1, w.x2);
    const high = vertical ? Math.max(w.y1, w.y2) : Math.max(w.x1, w.x2);
    if (Math.abs(impact - start) < Math.abs(span) * 0.25) {
      impact = low + Math.abs(span) * 0.75;
    }
    impact = Math.max(low + 2, Math.min(high - 2, impact || midpoint));
    const point = vertical
      ? { x: w.x1, y: impact }
      : { x: impact, y: w.y1 };
    const otherWalls = walls.filter((candidate) => candidate !== w);
    if (!isSegmentClear(self, point, otherWalls)) continue;
    const score = Math.hypot(point.x - self.x, point.y - self.y)
      + Math.hypot(enemy.x - point.x, enemy.y - point.y);
    if (score < bestScore) {
      bestScore = score;
      best = angleTo(self.x, self.y, point.x, point.y);
    }
  }
  return best;
}

export function createScript(agent) {
  const navigator = createPathFollower();
  return {
    update(view) {
      let enemy = null;
      let bestD = Infinity;
      for (const t of view.tanks) {
        if (t.id === view.self.id || !t.alive) continue;
        const d = Math.hypot(t.x - view.self.x, t.y - view.self.y);
        if (d < bestD) {
          bestD = d;
          enemy = t;
        }
      }
      if (!enemy) return { turn: 0, throttle: 0, fire: false };
      const directClear = isSegmentClear(view.self, enemy, view.map.walls);
      const aim = directClear
        ? angleTo(view.self.x, view.self.y, enemy.x, enemy.y)
        : bankAim(view.self, enemy, view.map.walls)
          ?? angleTo(view.self.x, view.self.y, enemy.x, enemy.y);
      const routeTarget = navigator.next(view.self, enemy, view.map);
      const movement = driveToward(view.self, routeTarget, directClear ? 0.7 : 0.35, 0.5);
      const err = Math.abs(normalizeAngle(aim - view.self.turret));
      return {
        ...movement,
        aim,
        fire: err < 0.2 && view.self.cooldown <= 0,
      };
    },
  };
}
