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
  cruise: 1,
  turnScale: 0.45,
  threat: Object.freeze({ horizon: 3.3, width: 64, graze: 24, bounce: true, bounceHorizon: 3.3, bounceDepth: 4, maxThreats: 14, react: 0 }),
  bank: Object.freeze({ minQuality: 0.62, minIncidence: 0.75, maxLength: 620 }),
  caution: true,
  fire: Object.freeze({ settle: 0.02, limit: 0.32, noise: 0, lead: 0.85, pocket: 7 }),
  evade: Object.freeze({ horizon: 0.76, tail: 0.34, tightMargin: 2, fullArcs: true, pivotDash: true, twoStage: true, splits: Object.freeze([0.14, 0.26]), commit: 0.07 }),
  steps: Object.freeze([8, 12, 20, 28, 36, 44]),
});

const LOOK_AROUND = 0.1;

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
    if (enemy === nearest) continue;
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
      const plan = engagePlan(view, target, { holdRange: 290 });
      if (!plan.hold && distance(self, target) >= 290 && hasDirectLine(self, target, view.map?.walls ?? [])) {
        plan.chase = true;
      }
      return decideCombat(view, mind, skill, plan);
    },
  };
}
