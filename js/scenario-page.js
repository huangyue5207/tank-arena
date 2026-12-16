import { createReplayRenderer } from './replay-video.js';
import { callChatModel, directScenario } from './scenario-director.js';

const STORAGE = {
  baseUrl: 'scenario-api-base',
  model: 'scenario-api-model',
  apiKey: 'scenario-api-key',
};

export function mountScenarioPage(root, { storage = sessionStorage, fetchImpl } = {}) {
  const description = root.querySelector('#scenario-description');
  const baseUrl = root.querySelector('#scenario-base');
  const model = root.querySelector('#scenario-model');
  const apiKey = root.querySelector('#scenario-key');
  const button = root.querySelector('#scenario-generate');
  const status = root.querySelector('#scenario-status');
  const canvas = root.querySelector('#scenario-canvas');
  const play = root.querySelector('#scenario-play');
  let animation = 0;
  let preview;

  for (const [name, element] of Object.entries({ baseUrl, model, apiKey })) {
    element.value = storage.getItem(STORAGE[name]) ?? '';
    element.addEventListener('input', () => storage.setItem(STORAGE[name], element.value));
  }

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    if (play) play.textContent = '播放';
  }

  function show(replay) {
    preview = {
      replay,
      time: 0,
      draw: createReplayRenderer(canvas, replay, { seriesNumber: 0, gameIndex: 1, marks: [] }),
    };
    preview.draw(0);
    start();
  }

  function start() {
    if (!preview) return;
    stop();
    let last = performance.now();
    play.textContent = '暂停';
    const tick = (now) => {
      preview.time = Math.min(preview.replay.duration, preview.time + (now - last) / 1000);
      last = now;
      preview.draw(preview.time);
      if (preview.time < preview.replay.duration) animation = requestAnimationFrame(tick);
      else stop();
    };
    animation = requestAnimationFrame(tick);
  }

  play?.addEventListener('click', () => {
    if (!preview) return;
    if (animation) stop();
    else {
      if (preview.time >= preview.replay.duration) preview.time = 0;
      start();
    }
  });

  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '正在解析剧本…';
    try {
      const result = await directScenario(description.value, (messages) => callChatModel({
        baseUrl: baseUrl.value, apiKey: apiKey.value, model: model.value, messages, fetchImpl,
      }));
      if (result.replay) show(result.replay);
      status.textContent = result.ok
        ? '剧本已演出。'
        : (result.error || result.failures?.join('\n') || '剧本没有演出。');
    } catch (error) {
      status.textContent = error.message || '剧本生成失败。';
    } finally {
      button.disabled = false;
    }
  });
}

mountScenarioPage(document);
