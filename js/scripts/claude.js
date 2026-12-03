import { angleTo, createPathFollower, driveToward, normalizeAngle } from '../navigation.js';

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
      const aim = angleTo(view.self.x, view.self.y, enemy.x, enemy.y);
      const routeTarget = navigator.next(view.self, enemy, view.map);
      const movement = driveToward(view.self, routeTarget, 1, 0.45);
      const err = Math.abs(normalizeAngle(aim - view.self.turret));
      return {
        ...movement,
        aim,
        fire: err < 0.42 && view.self.cooldown <= 0,
      };
    },
  };
}
