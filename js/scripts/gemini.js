import { angleTo, isSegmentClear, normalizeAngle } from '../navigation.js';
import {
  chooseSpot,
  createMind,
  decideCombat,
  engagePlan,
  exposure,
  findTank,
  hasDirectLine,
  isEngaged,
  livingEnemies,
  perceive,
} from '../tactics.js';

export const SKILL = Object.freeze({
  cruise: 0.95,
  turnScale: 0.46,
  threat: Object.freeze({ horizon: 3.1, width: 56, graze: 23, bounce: true, bounceHorizon: 3.1, bounceDepth: 2, maxThreats: 11, react: 0 }),
  bank: Object.freeze({ minQuality: 0.5, minIncidence: 0.3, maxLength: 1000 }),
  caution: true,
  fire: Object.freeze({ settle: 0.08, limit: 0.36, noise: 0.016, lead: 0.56, pocket: 6 }),
  evade: Object.freeze({ horizon: 0.56, tail: 0.14, tightMargin: 3.8, fullArcs: true, pivotDash: true, twoStage: true, splits: Object.freeze([0.24]), commit: 0.15 }),
  steps: Object.freeze([12, 20, 28, 36, 44]),
});

const STALE_LINE = 1.6;
const STALE_HOLD = 2.4;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function flankAngle(target, point) {
  const bearing = angleTo(target.x, target.y, point.x, point.y);
  return Math.abs(normalizeAngle(bearing - target.turret));
}

export function scoreTarget(view, enemy) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  let score = distance(self, enemy);
  if (flankAngle(enemy, self) > 1.1) score -= 200;
  if (isEngaged(view, enemy)) score -= 140;
  if (hasDirectLine(self, enemy, walls)) score -= 110;
  return score;
}

export function createScript(agent, skill = SKILL) {
  const mind = createMind(agent);
  let targetId = null;
  let targetAt = -Infinity;
  let spot = null;
  let lastLineAt = 0;
  let holdSince = null;
  let movedAt = 0;

  function pickTarget(view) {
    const current = findTank(view, targetId);
    if (current && view.time - targetAt < 0.35) return current;
    let best = current;
    let bestScore = current ? scoreTarget(view, current) - 60 : Infinity;
    for (const enemy of livingEnemies(view)) {
      const value = scoreTarget(view, enemy);
      if (value < bestScore) {
        bestScore = value;
        best = enemy;
      }
    }
    targetId = best?.id ?? null;
    targetAt = view.time;
    return best;
  }

  function flankSpot(view, target) {
    const self = view.self;
    const walls = view.map?.walls ?? [];
    return chooseSpot(view, (candidate) => {
      const travel = distance(self, candidate);
      if (travel < 90 || travel > 480) return null;
      const range = distance(candidate, target);
      if (range < 180 || range > 480) return null;
      if (!isSegmentClear(candidate, target, walls)) return null;
      return Math.abs(travel - 240) * 0.4
        - (flankAngle(target, candidate) / Math.PI) * 160
        + exposure(view, candidate, [target.id]) * 220;
    });
  }

  return {
    update(view) {
      perceive(view, mind);
      const self = view.self;
      const walls = view.map?.walls ?? [];
      const target = pickTarget(view);
      if (!target) return decideCombat(view, mind, skill, { hold: true });
      if (hasDirectLine(self, target, walls)) lastLineAt = view.time;

      if (spot && (distance(self, spot) < 28 || view.time - movedAt > 4)) {
        spot = null;
        movedAt = view.time;
      }
      if (!spot) {
        const blind = view.time - lastLineAt > STALE_LINE && distance(self, target) < 640;
        const shaken = holdSince != null && view.time - holdSince > STALE_HOLD && view.time - mind.lastDodgeAt < 0.1;
        if ((blind || shaken) && view.time - movedAt > 0.6) {
          spot = flankSpot(view, target);
          movedAt = view.time;
          holdSince = null;
          lastLineAt = view.time;
        }
      }
      if (spot) return decideCombat(view, mind, skill, { target, goal: spot });

      const plan = engagePlan(view, target, { holdRange: 460 });
      if (plan.hold) holdSince ??= view.time;
      else holdSince = null;
      return decideCombat(view, mind, skill, plan);
    },
  };
}
