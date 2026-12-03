import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const EXIT = { x: 300, y: 590 };

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  return {
    update(view) {
      const inRoom = view.self.x < 220 && view.self.y > 430;
      const alongBottom = !inRoom && view.self.y > 520 && view.self.x < 520;
      return decideCombat(view, {
        navigator,
        dodge,
        goal: inRoom ? EXIT : (alongBottom ? { x: 420, y: 470 } : null),
        throttle: 1,
        turnScale: 0.4,
        allowBank: false,
        breakLine: !inRoom,
        aimLock,
        agent,
      });
    },
  };
}
