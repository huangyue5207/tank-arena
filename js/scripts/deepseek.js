import {
  createMind,
  decideCombat,
  findTank,
  hasDirectLine,
  livingEnemies,
  nearestEnemy,
  perceive,
} from '../tactics.js';

export const SKILL = Object.freeze({
  cruise: 1,
  turnScale: 0.4,
  threat: Object.freeze({ horizon: 3.09, width: 55.5, graze: 22.9, bounce: true, bounceHorizon: 3.09, bounceDepth: 2, maxThreats: 10, react: 0 }),
  bank: Object.freeze({ minQuality: 0.7, minIncidence: 0.55, maxLength: 600 }),
  fire: Object.freeze({ settle: 0.05, limit: 0.38, noise: 0.0165, lead: 0.54, pocket: 6 }),
  evade: Object.freeze({ horizon: 0.415, tail: 0.09, tightMargin: 5.22, fullArcs: false, pivotDash: true, twoStage: false, commit: 0.201 }),
  steps: Object.freeze([12, 20, 28, 36, 44]),
});

const BLIND_SWITCH = 1.8;
const OPEN_SWITCH_RANGE = 480;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function nearestVisible(view, maxRange) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  let best = null;
  let bestGap = Infinity;
  for (const enemy of livingEnemies(view)) {
    const gap = distance(self, enemy);
    if (gap > maxRange || gap >= bestGap) continue;
    if (!hasDirectLine(self, enemy, walls)) continue;
    best = enemy;
    bestGap = gap;
  }
  return best;
}

export function createScript(agent, skill = SKILL) {
  const mind = createMind(agent);
  let lockedId = null;
  let lastLineAt = -Infinity;
  return {
    update(view) {
      perceive(view, mind);
      const self = view.self;
      const walls = view.map?.walls ?? [];
      let target = findTank(view, lockedId);
      if (!target) {
        target = nearestEnemy(view);
        lockedId = target?.id ?? null;
        lastLineAt = view.time;
      } else if (hasDirectLine(self, target, walls)) {
        lastLineAt = view.time;
      } else {
        const visible = nearestVisible(view, OPEN_SWITCH_RANGE);
        if (visible) {
          target = visible;
          lockedId = visible.id;
          lastLineAt = view.time;
        } else if (view.time - lastLineAt >= BLIND_SWITCH) {
          target = nearestEnemy(view);
          lockedId = target?.id ?? null;
          lastLineAt = view.time;
        }
      }
      if (!target) return decideCombat(view, mind, skill, { hold: true });
      return decideCombat(view, mind, skill, { target, goal: target });
    },
  };
}
