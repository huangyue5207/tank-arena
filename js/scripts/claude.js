import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  return {
    update(view) {
      return decideCombat(view, {
        navigator,
        dodge,
        throttle: 1,
        turnScale: 0.42,
        allowBank: false,
        aimLock,
        agent,
      });
    },
  };
}
