import { isSegmentClear } from '../navigation.js';
import {
  createMind,
  decideCombat,
  findTank,
  livingEnemies,
  nearestEnemy,
  perceive,
} from '../tactics.js';

export const SKILL = Object.freeze({
  cruise: 0.9,
  turnScale: 0.5,
  threat: Object.freeze({ horizon: 2.6, sideline: 0.8, width: 46, graze: 20, bounce: true, bounceHorizon: 2.6, maxThreats: 8, react: 0.1 }),
  bank: null,
  fire: Object.freeze({ settle: 0.1, limit: 0.6, noise: 0.06, lead: 0, pocket: 2 }),
  evade: Object.freeze({ horizon: 0.26, tail: 0, tightMargin: 7.6, fullArcs: false, pivotDash: false, twoStage: false, commit: 0.27 }),
  steps: Object.freeze([20, 28, 40]),
});

const ROUTE = [
  { x: 660, y: 350 },
  { x: 540, y: 470 },
  { x: 420, y: 350 },
  { x: 300, y: 230 },
  { x: 180, y: 350 },
  { x: 300, y: 470 },
  { x: 540, y: 230 },
  { x: 780, y: 470 },
];
const SHAFT_EXIT = { x: 900, y: 110 };
const STICK_TO_PLAN = 0.5;
const RETARGET_EVERY = 2.5;
const GIVE_UP_FIGHT = 1.5;
const BOUNCE_ROLL_EVERY = 0.45;
const MOVE_STEP = 0.35;

export function movingBounceDepth(rng, moved, previous = 0) {
  if (!moved) return previous;
  return rng() < 0.5 ? 0 : 1;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function nearSegment(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / len2));
  return Math.hypot(point.x - (from.x + dx * t), point.y - (from.y + dy * t));
}

export function inShaft(self) {
  return self.x > 1060 || (self.x > 960 && self.y < 280);
}

export function createScript(agent, skill = SKILL) {
  const mind = createMind(agent);
  let index = null;
  let targetId = null;
  let targetAt = -Infinity;
  let noticedAt = null;
  let fighting = false;
  let lastSeenAt = -Infinity;
  let bounceDepth = 0;
  let rolledAt = -Infinity;
  let lastX = null;
  let lastY = null;

  function liveSkill(self, time) {
    const moved = lastX != null && Math.hypot(self.x - lastX, self.y - lastY) > MOVE_STEP;
    if (moved && time - rolledAt >= BOUNCE_ROLL_EVERY) {
      bounceDepth = movingBounceDepth(mind.rng, true, bounceDepth);
      rolledAt = time;
    }
    lastX = self.x;
    lastY = self.y;
    return {
      ...skill,
      threat: {
        ...skill.threat,
        bounce: bounceDepth > 0,
        bounceDepth,
      },
    };
  }

  function nearestWaypoint(self) {
    let best = 0;
    for (let i = 1; i < ROUTE.length; i += 1) {
      if (distance(self, ROUTE[i]) < distance(self, ROUTE[best])) best = i;
    }
    return best;
  }

  function pickTarget(view, waypoint) {
    const current = findTank(view, targetId);
    if (current && view.time - targetAt < RETARGET_EVERY) return current;
    const walls = view.map?.walls ?? [];
    const blocker = livingEnemies(view).find((enemy) => (
      nearSegment(enemy, view.self, waypoint) < 130 && isSegmentClear(view.self, enemy, walls)
    ));
    const next = blocker ?? nearestEnemy(view);
    targetId = next?.id ?? null;
    targetAt = view.time;
    return next;
  }

  return {
    update(view) {
      perceive(view, mind);
      const self = view.self;
      const walls = view.map?.walls ?? [];
      if (index == null) index = nearestWaypoint(self);
      if (inShaft(self)) {
        const target = nearestEnemy(view);
        return decideCombat(view, mind, liveSkill(self, view.time), { target, goal: SHAFT_EXIT });
      }
      let waypoint = ROUTE[index];
      if (distance(self, waypoint) < 42) {
        index = (index + 1) % ROUTE.length;
        waypoint = ROUTE[index];
      }
      const target = pickTarget(view, waypoint);
      const inView = target && isSegmentClear(self, target, walls);
      if (inView) lastSeenAt = view.time;
      const onRoute = inView && nearSegment(target, self, waypoint) < 130;
      const close = inView && distance(self, target) < 320;

      if (!fighting && (onRoute || close)) {
        if (noticedAt == null) noticedAt = view.time;
        if (view.time - noticedAt >= STICK_TO_PLAN) fighting = true;
      } else if (!onRoute && !close) {
        noticedAt = null;
      }
      if (fighting && (!target || view.time - lastSeenAt > GIVE_UP_FIGHT)) {
        fighting = false;
        noticedAt = null;
        index = nearestWaypoint(self);
        waypoint = ROUTE[index];
      }
      return decideCombat(view, mind, liveSkill(self, view.time), { target, goal: fighting ? target : waypoint });
    },
  };
}
