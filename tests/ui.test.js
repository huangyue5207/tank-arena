import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { buildLabel, formatBgmButton, formatHeader, formatKillBadge, formatSeriesKills } from '../js/ui.js';
import { formatTimer } from '../js/stats.js';
import { formatPoints } from '../js/scoring.js';
import { renderWorld } from '../js/render.js';
import { createWorld } from '../js/physics.js';

test('HUD copy matches the video strings', () => {
  assert.equal(formatHeader(20, 50), 'OLD RULES  Free-for-all  game 20/50');
  assert.equal(formatHeader(1, 50), 'OLD RULES  Free-for-all  game 1/50');
  assert.equal(formatKillBadge(0), 'K0');
  assert.equal(formatKillBadge(2), 'K2');
  assert.equal(formatSeriesKills(0), 'total 0');
  assert.equal(formatSeriesKills(12), 'total 12');
  assert.equal(formatBgmButton({ status: 'playing' }).text, '♪ BGM');
  assert.equal(formatBgmButton({ status: 'locked' }).text, '♪ BGM ▸');
  assert.equal(formatBgmButton({ status: 'off' }).text, '♪ OFF');
  assert.equal(formatBgmButton({ status: 'unsupported' }).hidden, true);
  assert.equal(formatTimer(67.9), '1:07.9');
  assert.equal(formatPoints(8.5), '8.5');
});

function mockCtx() {
  const calls = [];
  const ctx = {
    calls,
    canvas: { width: 1200, height: 700 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    lineCap: '',
    font: '',
    textAlign: '',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    beginPath() { calls.push(['beginPath']); },
    closePath() { calls.push(['closePath']); },
    fillRect(...a) { calls.push(['fillRect', ...a]); },
    clearRect(...a) { calls.push(['clearRect', ...a]); },
    rect(...a) { calls.push(['rect', ...a]); },
    moveTo(...a) { calls.push(['moveTo', ...a]); },
    lineTo(...a) { calls.push(['lineTo', ...a]); },
    arc(...a) { calls.push(['arc', ...a]); },
    roundRect(...a) { calls.push(['roundRect', ...a]); },
    fill() { calls.push(['fill']); },
    stroke() { calls.push(['stroke']); },
    strokeRect(...a) { calls.push(['strokeRect', ...a]); },
    translate(...a) { calls.push(['translate', ...a]); },
    rotate(...a) { calls.push(['rotate', ...a]); },
    fillText(...a) { calls.push(['fillText', ...a]); },
  };
  return ctx;
}

test('renderWorld paints a white field, walls, living tanks and bullets but skips dead tanks', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 180, y: 110 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 300, y: 350 },
    ],
    walls: [{ x1: 0, y1: 50, x2: 1200, y2: 50 }],
  });
  world.tanks[1].alive = false;
  world.bullets.push({
    id: 1, x: 200, y: 200, vx: 0, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true,
  });
  const ctx = mockCtx();
  renderWorld(ctx, world);
  const types = ctx.calls.map((c) => c[0]);
  assert.ok(types.includes('fillRect') || types.includes('clearRect'));
  assert.ok(ctx.calls.some((c) => c[0] === 'lineTo' && c[1] === 1200 && c[2] === 50));
  assert.ok(ctx.calls.some((c) => c[0] === 'fillText' && String(c[1]) === 'gpt'));
  assert.ok(!ctx.calls.some((c) => c[0] === 'fillText' && String(c[1]) === 'claude'));
  assert.ok(ctx.calls.some((c) => c[0] === 'arc' && c[1] === 200 && c[2] === 200 && c[3] === 2));
});

test('bullets share one neutral color instead of the owner tint', () => {
  const world = createWorld({
    tanks: [
      { id: 'gpt', name: 'gpt', color: '#e53935', x: 180, y: 110 },
      { id: 'claude', name: 'claude', color: '#43a047', x: 300, y: 110 },
    ],
    walls: [],
  });
  world.bullets.push(
    { id: 1, x: 200, y: 200, vx: 0, vy: 0, bounces: 0, ownerId: 'gpt', age: 0, alive: true },
    { id: 2, x: 240, y: 200, vx: 0, vy: 0, bounces: 0, ownerId: 'claude', age: 0, alive: true },
  );
  const ctx = mockCtx();
  const fills = [];
  ctx.fill = () => {
    const previous = ctx.calls.at(-1);
    fills.push({ style: ctx.fillStyle, arc: previous?.[0] === 'arc' ? previous : null });
    ctx.calls.push(['fill']);
  };
  renderWorld(ctx, world);
  const bulletFills = fills.filter((fill) => fill.arc?.[1] === 200 || fill.arc?.[1] === 240);
  assert.equal(bulletFills.length, 2);
  assert.ok(bulletFills.every((fill) => fill.style === '#111111'));
});

test('renderWorld draws a square hull with treads and a separate turret', () => {
  const world = createWorld({
    tanks: [{ id: 'gpt', name: 'gpt', color: '#e53935', x: 180, y: 110, heading: 0.2, turret: 1.1 }],
    walls: [],
  });
  const ctx = mockCtx();
  renderWorld(ctx, world);
  const arcs = ctx.calls.filter((c) => c[0] === 'arc');
  const square = ctx.calls.find((c) => c[0] === 'fillRect' && c[3] === 28 && c[4] === 28);
  assert.ok(square, 'the hull silhouette is a 28px square');
  assert.ok(ctx.calls.some((c) => c[0] === 'strokeRect' && c[3] === 28 && c[4] === 28));
  assert.ok(!ctx.calls.some((c) => c[0] === 'roundRect'), 'the hull corners stay square');
  assert.ok(arcs.length >= 3, 'turret rim, turret, and hatch stay round');
  assert.ok(ctx.calls.some((c) => c[0] === 'fillRect' && c[3] > 8 && c[4] === 4), 'the barrel is a separate block');
});

test('HUD tank icons use layered sprites with dark treads and no clip-path polygon', () => {
  const css = fs.readFileSync(new URL('../css/arena.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /clip-path\s*:/);
  assert.match(css, /\.icon::before/);
  assert.match(css, /\.series-icon::after/);
  assert.match(css, /--tank-dark/);
});

test('the page exposes live speed controls and versions every module', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../css/arena.css', import.meta.url), 'utf8');
  const ui = fs.readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8');
  assert.match(html, /坦克速度/);
  assert.match(html, /子弹速度/);
  assert.match(html, /立刻生效/);
  const labeled = html.match(/id="build">v(\d+)</);
  assert.ok(labeled, 'the header shows a build number');
  const version = labeled[1];
  assert.match(html, new RegExp(`js/main\\.js\\?v=${version}`));
  assert.match(html, new RegExp(`css/arena\\.css\\?v=${version}`));
  const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(map, 'an import map versions module URLs');
  const imports = JSON.parse(map[1]).imports;
  for (const file of fs.readdirSync(new URL('../js', import.meta.url))) {
    if (!file.endsWith('.js')) continue;
    assert.equal(imports[`./js/${file}`], `./js/${file}?v=${version}`);
  }
  for (const file of fs.readdirSync(new URL('../js/scripts', import.meta.url))) {
    assert.equal(imports[`./js/scripts/${file}`], `./js/scripts/${file}?v=${version}`);
  }
  assert.equal(buildLabel(`js/main.js?v=${version}`), `v${version}`);
  assert.equal(buildLabel('https://huangyue5207.github.io/tank-arena/js/main.js?v=28'), 'v28');
  assert.match(ui, /#build/);
  assert.match(ui, /setMaxSpeed/);
  assert.match(ui, /setBulletSpeed/);
  assert.match(ui, /#tune-tank/);
  assert.match(ui, /#tune-bullet/);
  assert.match(html, /class="name">gpt</);
  assert.match(html, /class="name">claude</);
  assert.match(html, /GPT-6\.3 Astra/);
  assert.match(html, /Claude Fable 5\.2/);
  assert.match(html, /Deepseek-v4-flash-1214/);
  assert.match(html, /Doubao Seed 2\.1 Pro/);
  assert.match(html, /Gemini 4 Neon/);
  assert.match(html, /K this game · total this series/);
  assert.match(html, /title="kills this series"/);
  assert.match(html, /class="series-kills"/);
  assert.match(html, /id="replay-filter-type"/);
  assert.match(html, /id="replay-filter-model"/);
  assert.match(html, /id="replay-show-report"/);
  assert.match(html, /全部类型/);
  assert.match(html, /全部模型/);
  assert.match(html, /id="btn-bgm"/);
  assert.match(css, /#stage\s*\{[^}]*display:\s*flex/);
  assert.match(css, /#scoreboard\s*\{[^}]*position:\s*static/);
  assert.match(css, /#arena\s*\{[^}]*max-width:\s*calc\(100% - 308px\)/);
  assert.match(css, /#tuning\s*\{[^}]*display:\s*none/);
  assert.match(css, /#controls\s*\{[^}]*display:\s*none/);
});

test('series totals place the tank icon beside the points', () => {
  const css = fs.readFileSync(new URL('../css/arena.css', import.meta.url), 'utf8');
  assert.match(css, /\.series-tank\s*\{[\s\S]*grid-template-columns:\s*22px\s+42px/);
  assert.match(css, /\.series-icon\s*\{[\s\S]*grid-column:\s*1/);
  assert.match(css, /\.series-points\s*\{[\s\S]*grid-column:\s*2/);
});
