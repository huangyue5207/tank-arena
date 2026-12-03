import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const EXIT = { x: 300, y: 590 };

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  return {
    update(view) {
      const trapped = view.self.x < 220 && view.self.y > 430;
      return decideCombat(view, {
        navigator,
        dodge,
        goal: trapped ? EXIT : null,
        throttle: 1,
        turnScale: 0.4,
        allowBank: false,
        aimLock,
        agent,
      });
    },
  };
}
