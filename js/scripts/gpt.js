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
  cruise: 0.94,
  turnScale: 0.45,
  threat: Object.freeze({ horizon: 3.0, width: 54, graze: 22, bounce: true, bounceHorizon: 3.0, bounceDepth: 1, maxThreats: 11, react: 0 }),
  bank: Object.freeze({ minQuality: 0.62, minIncidence: 0.75, maxLength: 620 }),
  caution: true,
  fire: Object.freeze({ settle: 0.11, limit: 0.36, noise: 0.015, lead: 0.48, pocket: 5 }),
  evade: Object.freeze({ horizon: 0.49, tail: 0.13, tightMargin: 4.4, fullArcs: true, pivotDash: true, twoStage: false, commit: 0.17 }),
  steps: Object.freeze([12, 20, 28, 36, 44]),
});

const LOOK_AROUND = 0.18;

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
          plant: true,
          face: angleTo(self.x, self.y, target.x, target.y),
        });
      }
      return decideCombat(view, mind, skill, engagePlan(view, target));
    },
  };
}
