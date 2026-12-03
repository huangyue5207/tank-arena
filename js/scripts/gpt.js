import {
  angleTo,
  createPathFollower,
  driveToward,
  normalizeAngle,
} from '../navigation.js';

function nearestEnemy(view) {
  let best = null;
  let bestD = Infinity;
  for (const t of view.tanks) {
    if (t.id === view.self.id || !t.alive) continue;
    const d = Math.hypot(t.x - view.self.x, t.y - view.self.y);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return { enemy: best, dist: bestD };
}

function incomingBullet(view, radius) {
  for (const b of view.bullets) {
    if (b.ownerId === view.self.id) continue;
    if (Math.hypot(b.x - view.self.x, b.y - view.self.y) < radius) return b;
  }
  return null;
}

export function createScript(agent) {
  const navigator = createPathFollower();
  return {
    update(view) {
      const livingEnemies = view.tanks.filter((t) => t.id !== view.self.id && t.alive).length;
      const threat = incomingBullet(view, 110);
      const camping = view.time < 30 && livingEnemies > 2;
      if (threat) {
        const bulletAngle = Math.atan2(threat.vy, threat.vx);
        const side = bulletAngle + Math.PI / 2;
        const dodgeTarget = {
          x: view.self.x + Math.cos(side) * 90,
          y: view.self.y + Math.sin(side) * 90,
        };
        const movement = driveToward(view.self, dodgeTarget, 1, 0.45);
        return { ...movement, aim: side, fire: false };
      }
      const { enemy } = nearestEnemy(view);
      if (!enemy) return { turn: 0, throttle: 0, fire: false };
      const aim = angleTo(view.self.x, view.self.y, enemy.x, enemy.y);
      if (camping) {
        return { turn: 0, throttle: 0, aim, fire: false };
      }
      const routeTarget = navigator.next(view.self, enemy, view.map);
      const movement = driveToward(view.self, routeTarget, 0.8, 0.45);
      const aligned = Math.abs(
        normalizeAngle(aim - view.self.turret),
      ) < 0.18;
      return {
        ...movement,
        aim,
        fire: aligned && view.self.cooldown <= 0,
      };
    },
  };
}
