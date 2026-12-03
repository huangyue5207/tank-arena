import { createPathFollower } from '../navigation.js';
import { createAimLock, createDodgeMemory, decideCombat } from '../tactics.js';

const POSTS = [
  { x: 900, y: 350 },
  { x: 660, y: 350 },
  { x: 540, y: 230 },
  { x: 780, y: 470 },
  { x: 420, y: 350 },
  { x: 660, y: 230 },
];

export function createScript(agent) {
  const navigator = createPathFollower();
  const dodge = createDodgeMemory();
  const aimLock = createAimLock();
  let index = 0;
  let heldSince = null;
  return {
    update(view) {
      const post = POSTS[index];
      const gap = Math.hypot(view.self.x - post.x, view.self.y - post.y);
      const rivals = view.tanks.filter((tank) => tank.alive && tank.id !== view.self.id).length;
      const hold = rivals <= 1 ? 4 : 5;
      if (gap < 56) {
        if (heldSince == null) heldSince = view.time;
        if (view.time - heldSince >= hold) {
          index = (index + 1) % POSTS.length;
          heldSince = null;
        }
      } else if (gap > 120) {
        heldSince = null;
      }
      return decideCombat(view, {
        navigator,
        dodge,
        goal: POSTS[index],
        throttle: 0.5,
        turnScale: 0.5,
        allowBank: true,
        breakLine: false,
        aimLock,
        agent,
      });
    },
  };
}
