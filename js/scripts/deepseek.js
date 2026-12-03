import {
  angleTo,
  createPathFollower,
  driveToward,
  normalizeAngle,
} from '../navigation.js';

export function createScript(agent) {
  let strafeSign = 1;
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
      const bullet = view.bullets.find(
        (b) => b.ownerId !== view.self.id && Math.hypot(b.x - view.self.x, b.y - view.self.y) < 42,
      );
      if (bullet) {
        strafeSign = -strafeSign;
        const bulletAngle = Math.atan2(bullet.vy, bullet.vx);
        const routeTarget = navigator.next(view.self, enemy ?? view.self, view.map);
        const dodgeTarget = {
          x: routeTarget.x + Math.cos(bulletAngle + (Math.PI / 2) * strafeSign) * 55,
          y: routeTarget.y + Math.sin(bulletAngle + (Math.PI / 2) * strafeSign) * 55,
        };
        const movement = driveToward(view.self, dodgeTarget, 1, 0.3);
        return { ...movement, aim: enemy ? angleTo(view.self.x, view.self.y, enemy.x, enemy.y) : view.self.turret, fire: false };
      }
      if (!enemy) return { turn: 0, throttle: 0, fire: false };
      const aim = angleTo(view.self.x, view.self.y, enemy.x, enemy.y);
      const routeTarget = navigator.next(view.self, enemy, view.map);
      const movement = driveToward(view.self, routeTarget, 1, 0.3);
      const err = Math.abs(normalizeAngle(aim - view.self.turret));
      return {
        ...movement,
        aim,
        fire: err < 0.16 && view.self.cooldown <= 0,
      };
    },
  };
}
