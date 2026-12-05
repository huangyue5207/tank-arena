import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createGame, skipToNextGame, startSeries, tick } from '../js/game.js';
import { TICK_DT } from '../js/physics.js';

const count = Number(process.argv[2] ?? 200);
const dir = process.argv[3] ?? 'logs/behavior';
if (!Number.isInteger(count) || count < 1) {
  throw new Error('match count must be a positive integer');
}

mkdirSync(dir, { recursive: true });
const jsonlPath = `${dir}/matches.jsonl`;
writeFileSync(jsonlPath, '');

const game = createGame();
const originalInfo = console.info;
console.info = () => {};

const started = Date.now();
let written = 0;
try {
  while (written < count) {
    if (game.matchStatus === 'series_over') {
      startSeries(game);
      continue;
    }
    if (game.matchStatus === 'results') {
      const record = game.behaviorLog[game.behaviorLog.length - 1];
      appendFileSync(jsonlPath, `${JSON.stringify({ match: written + 1, ...record })}\n`);
      written += 1;
      if (written % 10 === 0 || written === count) {
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        originalInfo(`recorded ${written}/${count} in ${seconds}s`);
      }
      skipToNextGame(game);
      continue;
    }
    tick(game, 1);
  }
} finally {
  console.info = originalInfo;
}

const elapsed = (Date.now() - started) / 1000;
console.info(`wrote ${written} matches to ${jsonlPath} in ${elapsed.toFixed(1)}s`);
