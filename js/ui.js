import { formatTimer } from './stats.js';
import { formatPoints, seriesRangeLabel } from './scoring.js';
import { TANK_DEFS } from './map.js';
import { togglePause, setSpeed, startSeries, skipToNextGame } from './game.js';
import {
  BULLET_SPEED,
  BULLET_SPEED_MAX,
  BULLET_SPEED_MIN,
  BULLET_SPEED_STEP,
  MAX_SPEED,
  MAX_SPEED_MAX,
  MAX_SPEED_MIN,
  MAX_SPEED_STEP,
  setBulletSpeed,
  setMaxSpeed,
} from './physics.js';

export function formatHeader(gameIndex, seriesLength) {
  return `OLD RULES  Free-for-all  game ${gameIndex}/${seriesLength}`;
}

export function formatKillBadge(kills) {
  return `K${kills}`;
}

export function buildLabel(src) {
  const match = /[?&]v=(\d+)/.exec(src ?? '');
  return match ? `v${match[1]}` : '';
}

function showBuild(root) {
  const el = root.querySelector('#build');
  if (!el || typeof document === 'undefined') return;
  const src = document.querySelector('script[type="module"]')?.getAttribute('src') ?? '';
  const label = buildLabel(src);
  if (label) el.textContent = label;
}

function bindSpeedTune(box, { get, set, min, max, step }) {
  const value = box.querySelector('.tune-value');
  const down = box.querySelector('[data-dir="-1"]');
  const up = box.querySelector('[data-dir="1"]');
  const refresh = () => {
    const current = get();
    value.textContent = String(current);
    down.disabled = current <= min;
    up.disabled = current >= max;
  };
  down.addEventListener('click', () => {
    set(get() - step);
    refresh();
  });
  up.addEventListener('click', () => {
    set(get() + step);
    refresh();
  });
  refresh();
}

function flashLabel(amount) {
  if (!amount) return '';
  return amount === 1 ? '+1' : `+${formatPoints(amount)}`;
}

export function mountUI(root, game) {
  showBuild(root);
  const meta = root.querySelector('#match-meta');
  const timer = root.querySelector('#timer');
  const scoreRows = root.querySelector('#score-rows');
  const results = root.querySelector('#results');
  const resultsTitle = root.querySelector('#results-title');
  const resultsBehavior = root.querySelector('#results-behavior');
  const resultsKills = root.querySelector('#results-kills');
  const range = root.querySelector('#series-label-range');
  const btnPause = root.querySelector('#btn-pause');
  const speedButtons = {
    1: root.querySelector('#btn-speed-1'),
    2: root.querySelector('#btn-speed-2'),
    4: root.querySelector('#btn-speed-4'),
  };

  bindSpeedTune(root.querySelector('#tune-tank'), {
    get: () => MAX_SPEED,
    set: setMaxSpeed,
    min: MAX_SPEED_MIN,
    max: MAX_SPEED_MAX,
    step: MAX_SPEED_STEP,
  });
  bindSpeedTune(root.querySelector('#tune-bullet'), {
    get: () => BULLET_SPEED,
    set: setBulletSpeed,
    min: BULLET_SPEED_MIN,
    max: BULLET_SPEED_MAX,
    step: BULLET_SPEED_STEP,
  });

  btnPause.addEventListener('click', () => togglePause(game));
  speedButtons[1].addEventListener('click', () => setSpeed(game, 1));
  speedButtons[2].addEventListener('click', () => setSpeed(game, 2));
  speedButtons[4].addEventListener('click', () => setSpeed(game, 4));
  root.querySelector('#btn-restart').addEventListener('click', () => startSeries(game));
  root.querySelector('#btn-skip').addEventListener('click', () => skipToNextGame(game));

  function update(snapshot) {
    meta.textContent = formatHeader(snapshot.series.gameIndex, snapshot.series.seriesLength);
    timer.textContent = formatTimer(snapshot.world.time);
    range.textContent = seriesRangeLabel(snapshot.series.gameIndex, snapshot.match.status);
    btnPause.textContent = snapshot.paused ? '继续' : '暂停';
    for (const [mult, btn] of Object.entries(speedButtons)) {
      btn.classList.toggle('active', snapshot.speed === Number(mult));
    }

    const alive = Object.fromEntries(snapshot.world.tanks.map((t) => [t.id, t.alive]));
    for (const def of TANK_DEFS) {
      const row = scoreRows.querySelector(`[data-id="${def.id}"]`);
      row.classList.toggle('dead', !alive[def.id]);
      row.querySelector('.kills').textContent = formatKillBadge(snapshot.match.kills[def.id] ?? 0);
      const flashAmt = snapshot.match.pointFlash?.[def.id] ?? 0;
      const flashEl = row.querySelector('.flash');
      flashEl.textContent = snapshot.match.status === 'results' ? flashLabel(flashAmt) : '';
      row.querySelector('.points').textContent = formatPoints(snapshot.match.matchPoints[def.id] ?? 0);

      const seriesItem = root.querySelector(`#series-bar [data-id="${def.id}"]`);
      seriesItem.classList.toggle('dead', !alive[def.id]);
      seriesItem.querySelector('.series-points').textContent = formatPoints(snapshot.series.totals[def.id] ?? 0);
    }

    if (snapshot.results && (snapshot.match.status === 'results' || snapshot.match.status === 'series_over')) {
      results.hidden = false;
      resultsTitle.textContent = snapshot.results.title;
      if (snapshot.results.behaviorLine) {
        resultsBehavior.hidden = false;
        resultsBehavior.textContent = snapshot.results.behaviorLine;
      } else {
        resultsBehavior.hidden = true;
        resultsBehavior.textContent = '';
      }
      resultsKills.replaceChildren(
        ...snapshot.results.killLogLines.map((line) => {
          const li = document.createElement('li');
          li.textContent = line;
          return li;
        }),
      );
    } else {
      results.hidden = true;
    }
  }

  return { update };
}
