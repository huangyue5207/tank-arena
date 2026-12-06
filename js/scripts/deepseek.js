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
  threat: Object.freeze({ horizon: 3.0, width: 52, graze: 22, bounce: true, bounceHorizon: 3.0, bounceDepth: 1, maxThreats: 10, react: 0 }),
  bank: Object.freeze({ minQuality: 0.8, minIncidence: 0.85, maxLength: 240 }),
  fire: Object.freeze({ settle: 0.03, limit: 0.6, noise: 0.032, lead: 0.15, pocket: 4 }),
  evade: Object.freeze({ horizon: 0.39, tail: 0.08, tightMargin: 5.6, fullArcs: false, pivotDash: false, twoStage: false, commit: 0.21 }),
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
