import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const PATROL = [
  { x: 1020, y: 230 },
  { x: 780, y: 230 },
  { x: 660, y: 350 },
  { x: 540, y: 470 },
  { x: 780, y: 470 },
  { x: 900, y: 230 },
];

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  let index = 0;
  return {
    update(view) {
      const goal = PATROL[index];
      if (Math.hypot(view.self.x - goal.x, view.self.y - goal.y) < 42) {
        index = (index + 1) % PATROL.length;
      }
      const inRightHall = view.self.x > 1060;
      return decideCombat(view, {
        navigator,
        dodge,
        goal: PATROL[index],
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
