import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const EXIT = [
  { x: 1020, y: 230 },
  { x: 900, y: 110 },
];
const ROUTE = [
  { x: 660, y: 350 },
  { x: 540, y: 470 },
  { x: 420, y: 350 },
  { x: 660, y: 230 },
  { x: 780, y: 470 },
];

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  let leaving = true;
  let index = 0;
  return {
    update(view) {
      const route = leaving ? EXIT : ROUTE;
      const goal = route[index];
      if (Math.hypot(view.self.x - goal.x, view.self.y - goal.y) < 42) {
        index += 1;
        if (leaving && index >= EXIT.length) {
          leaving = false;
          index = 0;
        } else if (!leaving) {
          index %= ROUTE.length;
        }
      }
      const inRightHall = view.self.x > 1060;
      return decideCombat(view, {
        navigator,
        dodge,
        goal,
        throttle: 0.9,
        turnScale: 0.5,
        allowBank: false,
        cover: !inRightHall,
        aimLock,
        agent,
      });
    },
  };
}
