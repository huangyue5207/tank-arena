import { WORLD_WIDTH, WORLD_HEIGHT } from './physics.js';
import { renderWorld } from './render.js';
import { formatTimer } from './stats.js';
import { replayWorld } from './replay.js';

const HEADER = 54;
const FOOTER = 60;
const FPS = 30;
const RESULT_SECONDS = 2;
const HIGHLIGHT_TYPES = {
  'multi-dodge': '精彩走位',
  counterkill: '极限反杀',
  multikill: '多目标击杀',
  // Keep the labels for replays already saved under the old rules.
  streak: '连续击杀',
  outnumbered: '一打多',
};

export function highlightLabel(type) {
  return HIGHLIGHT_TYPES[type] ?? '精彩时刻';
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

export function createReplayRenderer(canvas, replay, details) {
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT + HEADER + FOOTER;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('此浏览器无法绘制回放。');
  return (time) => {
    const world = replayWorld(replay, time);
    const atEnd = time >= replay.duration;
    const mark = details.marks.find(({ start, end }) => time >= start && time <= end + 1);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(0, HEADER);
    renderWorld(ctx, world);
    ctx.restore();

    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = '#111';
    ctx.fillText(`TANK ARENA · Series ${details.seriesNumber} / Game ${details.gameIndex}`, 20, 33);
    ctx.textAlign = 'right';
    ctx.fillText(formatTimer(Math.min(time, replay.duration)), WORLD_WIDTH - 20, 33);
    ctx.textAlign = 'left';
    const footerY = WORLD_HEIGHT + HEADER;
    ctx.font = 'bold 16px system-ui, sans-serif';
    const totals = atEnd ? replay.finalTotals : replay.initialTotals;
    for (const [i, tank] of world.tanks.entries()) {
      ctx.fillStyle = tank.color;
      ctx.fillText(`${tank.name} · K${tank.kills} · P${totals[tank.id] ?? 0}`, 20 + i * 155, footerY + 25);
    }
    ctx.fillStyle = '#555';
    ctx.textAlign = 'right';
    ctx.fillText('K 本局击杀 · P 系列积分', WORLD_WIDTH - 20, footerY + 25);
    ctx.textAlign = 'left';
    if (atEnd || mark) {
      ctx.fillStyle = '#111';
      ctx.fillText(atEnd ? replay.resultTitle : `${highlightLabel(mark.type)}：${mark.reason}`, 20, footerY + 48);
    }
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
