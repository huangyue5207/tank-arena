import {
  createMind,
  decideCombat,
  findTank,
  nearestEnemy,
  perceive,
} from '../tactics.js';

export const SKILL = Object.freeze({
  cruise: 1,
  turnScale: 0.4,
  threat: Object.freeze({ horizon: 3.0, width: 52, graze: 22, bounce: true, bounceHorizon: 3.0, bounceDepth: 1, maxThreats: 10, react: 0 }),
  bank: Object.freeze({ minQuality: 0.8, minIncidence: 0.85, maxLength: 240 }),
  fire: Object.freeze({ settle: 0.03, limit: 0.6, noise: 0.04, lead: 0, pocket: 3 }),
  evade: Object.freeze({ horizon: 0.34, tail: 0.04, tightMargin: 6.6, fullArcs: false, pivotDash: false, twoStage: false, commit: 0.24 }),
  steps: Object.freeze([12, 20, 28, 36, 44]),
});

export function createScript(agent, skill = SKILL) {
  const mind = createMind(agent);
  let lockedId = null;
  return {
    update(view) {
      perceive(view, mind);
      let target = findTank(view, lockedId);
      if (!target) {
        target = nearestEnemy(view);
        lockedId = target?.id ?? null;
      }
      if (!target) return decideCombat(view, mind, skill, { hold: true });
      return decideCombat(view, mind, skill, { target, goal: target });
    },
  };
}
