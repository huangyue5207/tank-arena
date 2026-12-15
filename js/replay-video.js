import { WORLD_WIDTH, WORLD_HEIGHT } from './physics.js';
import { renderWorld } from './render.js';
import { formatTimer } from './stats.js';
import { bankShotPath, replayWorld } from './replay.js';

const HEADER = 54;
const FOOTER = 74;

export const FLAGSHIP_NAMES = {
  gpt: 'GPT-6.3 Astra',
  claude: 'Claude Fable 5.2',
  deepseek: 'Deepseek-v4-flash-1214',
  doubao: 'Doubao Seed 2.1 Pro',
  gemini: 'Gemini 4 Neon',
};
const FPS = 30;
const RESULT_SECONDS = 3;
const BANK_PATH_COLOR = '#f59e0b';
const BANK_PATH_HALO = 'rgba(17, 17, 17, 0.55)';
const BANK_PATH_HOLD_S = 2.6;
const HIGHLIGHT_TYPES = {
  'multi-dodge': '精彩走位',
  clutch: '绝境翻盘',
  needle: '穿针引线',
  'bank-shot': '隔墙神球',
  'dead-end': '死角逃生',
  // Keep the labels for replays already saved under the old rules.
  burst: '连续爆发',
  duel: '极限决胜',
  trade: '意外反转',
  counterkill: '极限反杀',
  multikill: '多目标击杀',
  'fallen-streak': '连杀被反杀',
  streak: '连续击杀',
  outnumbered: '一打多',
};

const CURRENT_TYPES = ['multi-dodge', 'clutch', 'needle', 'bank-shot', 'dead-end'];

export function highlightLabel(type) {
  return HIGHLIGHT_TYPES[type] ?? '精彩时刻';
}

export function filterHighlightMarks(details, { type = '', tank = '' } = {}) {
  return (details.marks ?? [])
    .map((mark, index) => ({ mark, index }))
    .filter(({ mark }) => (type === '' || mark.type === type) && (tank === '' || mark.tank === tank));
}

export function highlightTypeChoices(entries) {
  const present = new Set(entries.flatMap((entry) => (entry.marks ?? []).map((mark) => mark.type)));
  return Object.keys(HIGHLIGHT_TYPES)
    .filter((type) => CURRENT_TYPES.includes(type) || present.has(type))
    .map((type) => ({ id: type, label: HIGHLIGHT_TYPES[type] }));
}

export function listHighlightLines(details) {
  const marks = details.marks ?? [];
  if (!marks.length) return details.reason ? [{ time: '', label: '', reason: details.reason }] : [];
  return marks.map((mark) => ({
    time: formatTimer(mark.start),
    label: highlightLabel(mark.type),
    reason: mark.reason,
  }));
}

function wrapText(ctx, text, maxWidth) {
  if (!text) return [];
  const width = (value) => ctx.measureText(value).width;
  if (width(text) <= maxWidth) return [text];
  const lines = [];
  let line = '';
  for (const char of text) {
    const next = line + char;
    if (line && width(next) > maxWidth) {
      lines.push(line);
      line = char;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function drawMatchReport(ctx, report) {
  const title = report?.title || '';
  const behavior = report?.behaviorLine || '';
  const kills = report?.killLogLines ?? [];
  if (!title && !behavior && !kills.length) return;
  const textWidth = Math.min(688, WORLD_WIDTH - 120);
  ctx.save();
  ctx.font = '16px system-ui, sans-serif';
  const body = [
    ...wrapText(ctx, behavior, textWidth),
    ...kills.flatMap((line) => wrapText(ctx, line, textWidth)),
  ];
  ctx.font = 'bold 32px system-ui, sans-serif';
  const titleLines = wrapText(ctx, title, textWidth);
  const panelW = Math.min(760, WORLD_WIDTH - 48);
  const panelH = 56 + titleLines.length * 42 + body.length * 28;
  const x = (WORLD_WIDTH - panelW) / 2;
  const y = HEADER + Math.max(12, (WORLD_HEIGHT - panelH) / 2);
  ctx.fillStyle = 'rgba(32, 32, 32, 0.88)';
  ctx.fillRect(x, y, panelW, panelH);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let cursor = y + 28;
  ctx.fillStyle = '#f5c242';
  for (const line of titleLines) {
    ctx.fillText(line, WORLD_WIDTH / 2, cursor);
    cursor += 42;
  }
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#fff';
  for (const line of body) {
    ctx.fillText(line, WORLD_WIDTH / 2, cursor);
    cursor += 28;
  }
  ctx.restore();
}

function strokePolyline(ctx, points, width, color) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function bankPathAt(points, time) {
  if (!points.length || time < points[0].time - 1e-9) return [];
  const visible = [];
  for (const point of points) {
    if (point.time <= time + 1e-9) {
      visible.push(point);
      continue;
    }
    const prior = visible.at(-1);
    if (prior) {
      const span = point.time - prior.time;
      if (span > 0) {
        const ratio = Math.max(0, Math.min(1, (time - prior.time) / span));
        visible.push({
          time, x: prior.x + (point.x - prior.x) * ratio, y: prior.y + (point.y - prior.y) * ratio,
        });
      }
    }
    break;
  }
  return visible;
}

function drawPathArrow(ctx, points, color) {
  for (let i = points.length - 1; i > 0; i -= 1) {
    const from = points[i - 1];
    const to = points[i];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.hypot(dx, dy) < 0.5) continue;
    const angle = Math.atan2(dy, dx);
    const size = 7;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - Math.cos(angle - 0.5) * size, to.y - Math.sin(angle - 0.5) * size);
    ctx.lineTo(to.x - Math.cos(angle + 0.5) * size, to.y - Math.sin(angle + 0.5) * size);
    ctx.closePath();
    ctx.fill();
    return;
  }
}

function buildBankPaths(replay, details) {
  const paths = [];
  for (const mark of details.marks ?? []) {
    if (mark?.type !== 'bank-shot' || !Number.isFinite(mark.start) || !Number.isFinite(mark.end)) continue;
    const path = bankShotPath(replay, mark);
    if (!path || path.points.length < 2) continue;
    const bounces = [];
    for (let i = 1; i < path.points.length; i += 1) {
      if (path.points[i].bounces > path.points[i - 1].bounces) bounces.push(path.points[i]);
    }
    paths.push({ mark, points: path.points, bounces });
  }
  return paths;
}

function drawBankPaths(ctx, paths, time) {
  for (const { mark, points, bounces } of paths) {
    if (time < mark.start - 0.05 || time > mark.end + BANK_PATH_HOLD_S) continue;
    const fade = time <= mark.end ? 1 : Math.max(0, 1 - (time - mark.end) / BANK_PATH_HOLD_S);
    if (fade <= 0) continue;
    const visible = bankPathAt(points, Math.min(time, mark.end));
    if (!visible.length) continue;
    ctx.save();
    if (time < mark.end) {
      ctx.globalAlpha = 0.22 * fade;
      strokePolyline(ctx, points, 2.5, BANK_PATH_COLOR);
    }
    ctx.globalAlpha = 0.6 * fade;
    strokePolyline(ctx, visible, 5.5, BANK_PATH_HALO);
    ctx.globalAlpha = 0.95 * fade;
    strokePolyline(ctx, visible, 2.6, BANK_PATH_COLOR);
    drawPathArrow(ctx, visible, BANK_PATH_COLOR);
    for (const bounce of bounces) {
      if (bounce.time > time + 1e-9) continue;
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.arc(bounce.x, bounce.y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = BANK_PATH_COLOR;
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function createReplayRenderer(canvas, replay, details) {
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT + HEADER + FOOTER;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('此浏览器无法绘制回放。');
  const bankPaths = buildBankPaths(replay, details);
  return (time) => {
    const world = replayWorld(replay, time);
    const atEnd = time >= replay.duration;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const tank of world.tanks) tank.name = FLAGSHIP_NAMES[tank.id] ?? tank.name;
    ctx.save();
    ctx.translate(0, HEADER);
    renderWorld(ctx, world);
    drawBankPaths(ctx, bankPaths, time);
    ctx.restore();

    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = '#111';
    ctx.fillText(`TANK ARENA · Series ${details.seriesNumber} / Game ${details.gameIndex}`, 20, 33);
    ctx.textAlign = 'right';
    ctx.fillText(formatTimer(Math.min(time, replay.duration)), WORLD_WIDTH - 20, 33);
    ctx.textAlign = 'left';
    const footerY = WORLD_HEIGHT + HEADER;
    const totals = atEnd ? replay.finalTotals : replay.initialTotals;
    const column = WORLD_WIDTH / world.tanks.length;
    for (const [i, tank] of world.tanks.entries()) {
      const x = i * column + 8;
      ctx.fillStyle = tank.color;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText(FLAGSHIP_NAMES[tank.id] ?? tank.name, x, footerY + 18);
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(`K${tank.kills} · P${totals[tank.id] ?? 0}`, x, footerY + 36);
    }
    ctx.fillStyle = '#555';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('K 本局击杀 · P 系列积分', WORLD_WIDTH - 12, footerY + 58);
    ctx.textAlign = 'left';
    if (atEnd) drawMatchReport(ctx, replay.report ?? { title: replay.resultTitle, behaviorLine: null, killLogLines: [] });
  };
}

export function canExportReplay() {
  return typeof MediaRecorder !== 'undefined' && typeof globalThis.HTMLCanvasElement?.prototype.captureStream === 'function';
}

export function exportReplayVideo(replay, details, { signal, onProgress = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    if (!canExportReplay()) {
      reject(new Error('此浏览器不支持回放视频导出。'));
      return;
    }
    if (signal?.aborted || document.hidden) {
      reject(signal?.reason ?? new Error('请保持游戏标签页可见再导出。'));
      return;
    }

    let stream;
    let recorder;
    let raf;
    let settled = false;
    const chunks = [];
    const total = replay.duration + RESULT_SECONDS;
    let start;
    let nextDraw = 0;
    const cleanup = () => {
      cancelAnimationFrame(raf);
      signal?.removeEventListener('abort', abort);
      document.removeEventListener('visibilitychange', visibility);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
      } catch {
        // An encoder that already stopped doesn't need to be stopped twice.
      }
      cleanup();
      reject(error);
    };
    const abort = () => fail(signal.reason);
    const visibility = () => {
      if (document.hidden) fail(new Error('标签页切到后台，已中止导出；回放仍可重新下载。'));
    };
    try {
      const canvas = document.createElement('canvas');
      const draw = createReplayRenderer(canvas, replay, details);
      draw(0);
      stream = canvas.captureStream(FPS);
      const supported = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      recorder = new MediaRecorder(stream, { ...(supported && { mimeType: supported }), videoBitsPerSecond: 2_500_000 });
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onerror = (event) => fail(event.error ?? new Error('视频编码失败。'));
      recorder.onstop = () => {
        if (settled) return;
        if (!chunks.length) {
          fail(new Error('视频编码未生成有效数据。'));
          return;
        }
        settled = true;
        const type = recorder.mimeType || chunks[0].type;
        cleanup();
        resolve({ blob: new Blob(chunks, { type }), extension: type.startsWith('video/mp4') ? 'mp4' : 'webm' });
      };
      signal?.addEventListener('abort', abort, { once: true });
      document.addEventListener('visibilitychange', visibility);
      function step(now) {
        if (settled) return;
        try {
          start ??= now;
          const time = Math.min(total, (now - start) / 1000);
          if (time >= nextDraw || time >= total) {
            draw(time);
            nextDraw = (Math.floor(time * FPS) + 1) / FPS;
            onProgress(time / total);
          }
          if (time >= total) recorder.stop();
          else raf = requestAnimationFrame(step);
        } catch (error) {
          fail(error);
        }
      }
      recorder.onstart = () => {
        if (settled) return;
        try {
          draw(0);
          stream.getVideoTracks()[0]?.requestFrame?.();
          raf = requestAnimationFrame(step);
        } catch (error) {
          fail(error);
        }
      };
      recorder.start(1000);
    } catch (error) {
      fail(error);
    }
  });
}
