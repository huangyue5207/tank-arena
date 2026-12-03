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
  threat: Object.freeze({ horizon: 0.7, sideline: 0.35, width: 44, graze: 20, bounce: false, maxThreats: 2, react: 0.04 }),
  bank: Object.freeze({ minQuality: 0.8, minIncidence: 0.85, maxLength: 240 }),
  fire: Object.freeze({ settle: 0.03, limit: 0.6, noise: 0.04, lead: 0 }),
  steps: Object.freeze([16, 28, 40]),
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
