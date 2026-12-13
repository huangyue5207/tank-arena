import { angleTo, isSegmentClear, normalizeAngle } from '../navigation.js';
import { clearance } from '../map.js';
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
  sideOnHeading,
} from '../tactics.js';

export const SKILL = Object.freeze({
  cruise: 0.92,
  turnScale: 0.42,
  threat: Object.freeze({ horizon: 3.2, width: 58, graze: 24, bounce: true, bounceHorizon: 3.2, bounceDepth: 3, maxThreats: 12, react: 0 }),
  bank: Object.freeze({ minQuality: 0.72, minIncidence: 0.5, maxLength: 900 }),
  caution: true,
  fire: Object.freeze({ settle: 0.09, limit: 0.38, noise: 0.012, lead: 0.62, pocket: 5 }),
  evade: Object.freeze({ horizon: 0.72, tail: 0.32, tightMargin: 2.2, fullArcs: true, pivotDash: true, twoStage: true, splits: Object.freeze([0.16, 0.26]), commit: 0.1 }),
  steps: Object.freeze([8, 12, 20, 28, 36, 44]),
});

const CROSSFIRE = 1.5;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function scoreTarget(view, enemy) {
  const self = view.self;
  const walls = view.map?.walls ?? [];
  let score = distance(self, enemy);
  for (const other of livingEnemies(view)) {
    if (other.id === enemy.id) continue;
    if (distance(other, enemy) < 260 && isSegmentClear(other, self, walls)) score += 260;
  }
  if (isEngaged(view, enemy)) score -= 160;
  if (hasDirectLine(self, enemy, walls)) score -= 150;
  if (walls.length && clearance(enemy.x, enemy.y, walls) > 60) score -= 40;
  return score;
}

export function createScript(agent, skill = SKILL) {
  const mind = createMind(agent);
  let targetId = null;
  let targetAt = -Infinity;
  let spot = null;

  function pickTarget(view) {
    const current = findTank(view, targetId);
    if (current && view.time - targetAt < 0.3) return current;
    let best = current;
    let bestScore = current ? scoreTarget(view, current) - 80 : Infinity;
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

  function pickSpot(view, target) {
    const self = view.self;
    const walls = view.map?.walls ?? [];
    return chooseSpot(view, (candidate) => {
      const travel = distance(self, candidate);
      if (travel > 420) return null;
      const range = distance(candidate, target);
      if (range < 170 || range > 440) return null;
      if (!isSegmentClear(candidate, target, walls)) return null;
      let value = travel * 0.6 + exposure(view, candidate, [target.id]) * 300;
      if (candidate.room < 46) value -= 60;
      const bearing = angleTo(target.x, target.y, candidate.x, candidate.y);
      if (Math.abs(normalizeAngle(bearing - target.turret)) < 0.3) value += 120;
      return value;
    });
  }

  return {
    update(view) {
      perceive(view, mind);
      const self = view.self;
      const target = pickTarget(view);
      if (!target) return decideCombat(view, mind, skill, { hold: true });

      const crossfire = exposure(view, self, [target.id]) >= CROSSFIRE;
      if (crossfire && !spot) spot = pickSpot(view, target);
      if (spot && (distance(self, spot) < 26 || !crossfire)) spot = null;
      if (spot) return decideCombat(view, mind, skill, { target, goal: spot });
      if (crossfire) {
        return decideCombat(view, mind, skill, { target, hold: true, face: sideOnHeading(self, target) });
      }
      return decideCombat(view, mind, skill, engagePlan(view, target, { holdRange: 440 }));
    },
  };
}
