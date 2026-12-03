import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const POST = { x: 900, y: 350 };

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  return {
    update(view) {
      return decideCombat(view, {
        navigator,
        dodge,
        goal: POST,
        throttle: 0.3,
        turnScale: 0.5,
        allowBank: true,
        breakLine: false,
        aimLock,
        agent,
      });
    },
  };
}
