import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const PATROL = [
  { x: 1140, y: 470 },
  { x: 1020, y: 590 },
  { x: 720, y: 590 },
  { x: 660, y: 470 },
  { x: 660, y: 230 },
  { x: 540, y: 350 },
  { x: 780, y: 470 },
  { x: 1020, y: 470 },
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
      return decideCombat(view, {
        navigator,
        dodge,
        goal: PATROL[index],
        throttle: 0.9,
        turnScale: 0.5,
        allowBank: false,
        cover: true,
        aimLock,
        agent,
      });
    },
  };
}
