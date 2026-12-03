import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const ROUTE = [
  { x: 660, y: 350 },
  { x: 540, y: 470 },
  { x: 420, y: 350 },
  { x: 660, y: 230 },
  { x: 780, y: 470 },
];
const SHAFT_EXIT = { x: 900, y: 110 };

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  let index = 0;
  return {
    update(view) {
      const inShaft = view.self.x > 1060 || (view.self.x > 960 && view.self.y < 280);
      const goal = inShaft ? SHAFT_EXIT : ROUTE[index];
      if (!inShaft && Math.hypot(view.self.x - goal.x, view.self.y - goal.y) < 42) {
        index = (index + 1) % ROUTE.length;
      }
      return decideCombat(view, {
        navigator,
        dodge,
        goal,
        throttle: 0.9,
        turnScale: 0.5,
        allowBank: false,
        cover: !inShaft,
        aimLock,
        agent,
      });
    },
  };
}
