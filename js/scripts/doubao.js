import { angleTo, createPathFollower, driveToward, normalizeAngle } from '../navigation.js';

const WAYPOINTS = [
  { x: 180, y: 350 },
  { x: 420, y: 230 },
  { x: 660, y: 470 },
  { x: 900, y: 230 },
  { x: 1140, y: 470 },
];

export function createScript(agent) {
  const navigator = createPathFollower();
  return {
    update(view) {
      const wp = WAYPOINTS[Math.floor(view.time / 3) % WAYPOINTS.length];
      const routeTarget = navigator.next(view.self, wp, view.map);
      const movement = driveToward(view.self, routeTarget, 0.85, 1.8);
      let fire = false;
      let aim = view.self.turret;
      for (const t of view.tanks) {
        if (t.id === view.self.id || !t.alive) continue;
        const a = angleTo(view.self.x, view.self.y, t.x, t.y);
        const err = Math.abs(normalizeAngle(a - view.self.heading));
        if (err < 0.4) {
          fire = view.self.cooldown <= 0;
          aim = a;
          break;
        }
      }
      return { ...movement, aim, fire };
    },
  };
}
