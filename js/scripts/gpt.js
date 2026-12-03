import { angleTo } from '../navigation.js';
import {
  createMind,
  decideCombat,
  engagePlan,
  hasDirectLine,
  livingEnemies,
  nearestEnemy,
  perceive,
} from '../tactics.js';

export const SKILL = Object.freeze({
  cruise: 0.92,
  turnScale: 0.45,
  threat: Object.freeze({ horizon: 1.1, sideline: 0.45, width: 50, graze: 22, bounce: true, bounceHorizon: 0.8, maxThreats: 2, react: 0 }),
  bank: Object.freeze({ minQuality: 0.62, minIncidence: 0.75, maxLength: 620 }),
  fire: Object.freeze({ settle: 0.18, limit: 0.32, noise: 0.02, lead: 0.35 }),
  steps: Object.freeze([16, 28, 40]),
});

const LOOK_AROUND = 0.35;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pickTarget(view) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  const nearest = nearestEnemy(view);
  if (!nearest || hasDirectLine(self, nearest, walls)) return nearest;
  let open = null;
  for (const enemy of livingEnemies(view)) {
    if (enemy === nearest || distance(self, enemy) > 560) continue;
    if (!hasDirectLine(self, enemy, walls)) continue;
    if (!open || distance(self, enemy) < distance(self, open)) open = enemy;
  }
  return open ?? nearest;
}

export function createScript(agent, skill = SKILL) {
  const mind = createMind(agent);
  return {
    update(view) {
      perceive(view, mind);
      const self = view.self;
      const target = pickTarget(view);
      if (!target) return decideCombat(view, mind, skill, { hold: true });
      if (view.time < LOOK_AROUND) {
        return decideCombat(view, mind, skill, {
          target,
          hold: true,
          face: angleTo(self.x, self.y, target.x, target.y),
        });
      }
      return decideCombat(view, mind, skill, engagePlan(view, target));
    },
  };
}
