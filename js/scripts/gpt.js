import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const RALLY = { x: 660, y: 350 };

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  let hunting = false;
  return {
    update(view) {
      if (Math.hypot(view.self.x - RALLY.x, view.self.y - RALLY.y) < 70) hunting = true;
      return decideCombat(view, {
        navigator,
        dodge,
        goal: hunting ? null : RALLY,
        campUntil: 5,
        throttle: 0.85,
        turnScale: 0.45,
        allowBank: false,
        patient: true,
        aimLock,
        agent,
      });
    },
  };
}
