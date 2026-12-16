import { createReplayArchive, createReplayStore } from './replay-archive.js';
import { FLAGSHIP_NAMES, canExportReplay, createReplayRenderer, exportReplayVideo, filterHighlightMarks, highlightLabel, highlightTypeChoices, listHighlightLines } from './replay-video.js';
import { formatTimer } from './stats.js';

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, handler) {
  const element = node('button', text);
  element.type = 'button';
  element.addEventListener('click', handler);
  return element;
}

export function mountReplayLibrary(root) {
  const openButton = root.querySelector('#btn-replays');
  const count = root.querySelector('#replay-count');
  const dialog = root.querySelector('#replay-library');
  const list = root.querySelector('#replay-list');
  const typeSelect = root.querySelector('#replay-filter-type');
  const modelSelect = root.querySelector('#replay-filter-model');
  const status = root.querySelector('#replay-status');
  const viewer = root.querySelector('#replay-viewer');
  const canvas = root.querySelector('#replay-canvas');
  const play = root.querySelector('#replay-play');
  const seek = root.querySelector('#replay-seek');
  const position = root.querySelector('#replay-position');
  const reportToggle = root.querySelector('#replay-show-report');
  const markers = root.querySelector('#replay-markers');
  const exportStatus = root.querySelector('#replay-export-status');
  const exportPanel = root.querySelector('#replay-export');
  const cancel = root.querySelector('#replay-cancel');
  const download = root.querySelector('#replay-download');
  const store = createReplayStore();
  const entries = new Map();
  const exportSupported = canExportReplay();
  let preview;
  let previewRequest = 0;
  let animation;
  let activeExport;
  let downloadUrl;

  function report(message) {
    status.textContent = message;
    openButton.classList.add('has-notice');
  }

  function fillSelect(select, choices) {
    const current = choices.some((choice) => choice.id === select.value) ? select.value : '';
    select.replaceChildren(
      new Option(select.dataset.all, ''),
      ...choices.map((choice) => new Option(choice.label, choice.id)),
    );
    select.value = current;
  }

  function renderList() {
    count.textContent = String(entries.size);
    const saved = [...entries.values()];
    fillSelect(typeSelect, highlightTypeChoices(saved));
    const type = typeSelect.value;
    const tank = modelSelect.value;
    const filtering = type !== '' || tank !== '';
    if (!entries.size) {
      list.replaceChildren(node('li', '还没有达到入选门槛的对局。'));
      return;
    }
    const visible = saved
      .sort((a, b) => b.recordedAt - a.recordedAt)
      .map((details) => ({ details, matched: filterHighlightMarks(details, { type, tank }) }))
      .filter(({ details, matched }) => matched.length || (!filtering && !(details.marks ?? []).length));
    if (!visible.length) {
      list.replaceChildren(node('li', '没有符合当前筛选的回放。'));
      return;
    }
    list.replaceChildren(...visible.map(({ details, matched }) => {
      const { seriesNumber, gameIndex, resultTitle, recordedAt } = details;
      const item = node('li', '', 'replay-entry');
      const title = node('h3', `系列 ${seriesNumber} · 第 ${gameIndex} 局`);
      const date = node('time', new Date(recordedAt).toLocaleString(), 'replay-date');
      date.dateTime = new Date(recordedAt).toISOString();
      const highlights = node('ul', '', 'replay-marks');
      const lines = matched.length
        ? matched.map(({ mark }) => ({
          time: formatTimer(mark.start), label: highlightLabel(mark.type), reason: mark.reason, start: mark.start,
        }))
        : listHighlightLines(details).map((line) => ({ ...line, start: null }));
      for (const line of lines) {
        const row = node('li');
        if (line.time) row.append(button(`${line.time} · ${line.label}`, () => showPreview(details, line.start)));
        row.append(node('p', line.reason, 'replay-reason'));
        highlights.append(row);
      }
      const actions = node('div', '', 'replay-actions');
      const viewButton = button('查看回放', () => showPreview(details, filtering ? matched[0].mark.start : undefined));
      const downloadButton = button('下载视频', () => startExport(details));
      downloadButton.disabled = !exportSupported || !!activeExport;
      actions.append(viewButton, downloadButton);
      item.append(title, date, node('p', resultTitle), highlights, actions);
      return item;
    }));
  }

  function showTime(time) {
    if (!preview) return;
    preview.time = Math.min(preview.duration, time);
    preview.draw(preview.time);
    seek.value = String(preview.time);
    position.value = `${formatTimer(preview.time)} / ${formatTimer(preview.duration)}`;
  }

  function stopPreview() {
    cancelAnimationFrame(animation);
    animation = undefined;
    play.textContent = '播放';
  }

  function startPreview() {
    if (!preview) return;
    if (preview.time >= preview.duration) showTime(0);
    let last = performance.now();
    play.textContent = '暂停';
    function tick(now) {
      showTime(preview.time + (now - last) / 1000);
      last = now;
      if (preview.time < preview.duration) animation = requestAnimationFrame(tick);
      else stopPreview();
    }
    animation = requestAnimationFrame(tick);
  }

  async function showPreview(details, eventTime) {
    const start = Math.max(0, (eventTime ?? 0) - 2);
    if (preview?.id === details.id) {
      stopPreview();
      showTime(start);
      if (eventTime != null) startPreview();
      return;
    }
    stopPreview();
    preview = null;
    viewer.hidden = true;
    const token = ++previewRequest;
    try {
      const replay = await store.load(details.id);
      if (token !== previewRequest) return;
      if (replay?.version !== 1) throw new Error('无法读取此回放的画面数据。');
      preview = {
        id: details.id,
        duration: replay.duration,
        time: 0,
        draw: createReplayRenderer(canvas, replay, details, { showReport: () => reportToggle?.checked !== false }),
      };
      seek.max = String(preview.duration);
      markers.replaceChildren(...details.marks.map((mark) => {
        const marker = button(`${formatTimer(mark.start)} · ${highlightLabel(mark.type)}`, () => {
          showPreview(details, mark.start);
        });
        const item = node('li');
        item.append(marker, node('span', ` ${mark.reason}`));
        return item;
      }));
      showTime(start);
      viewer.hidden = false;
      if (eventTime != null) startPreview();
      viewer.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (token === previewRequest) report(error.message || '无法打开这局回放。');
    }
  }

  async function startExport(details) {
    if (activeExport || !exportSupported) return;
    const controller = new AbortController();
    activeExport = controller;
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = undefined;
    download.removeAttribute('href');
    download.hidden = true;
    exportPanel.hidden = false;
    cancel.hidden = false;
    exportStatus.textContent = '准备导出…';
    renderList();
    try {
      const replay = await store.load(details.id);
      if (replay?.version !== 1) throw new Error('无法读取此回放的画面数据。');
      let progress = -1;
      const { blob, extension } = await exportReplayVideo(replay, details, {
        showReport: () => reportToggle?.checked !== false,
        signal: controller.signal,
        onProgress(value) {
          const next = Math.floor(value * 100);
          if (progress === next) return;
          progress = next;
          exportStatus.textContent = `正在导出整局视频 ${progress}%（请保持标签页可见）`;
        },
      });
      downloadUrl = URL.createObjectURL(blob);
      download.href = downloadUrl;
      download.download = `tank-arena-s${details.seriesNumber}-g${details.gameIndex}-${details.id.slice(0, 8)}.${extension}`;
      download.hidden = false;
      exportStatus.textContent = '视频已生成。';
      download.click();
    } catch (error) {
      exportStatus.textContent = controller.signal.aborted
        ? '已取消导出；回放仍保存在本地。'
        : error.message || '视频导出失败，可以重试。';
    } finally {
      cancel.hidden = true;
      activeExport = undefined;
      renderList();
    }
  }

  fillSelect(modelSelect, Object.entries(FLAGSHIP_NAMES).map(([id, label]) => ({ id, label })));
  typeSelect.addEventListener('change', renderList);
  modelSelect.addEventListener('change', renderList);
  play.addEventListener('click', () => (animation === undefined ? startPreview() : stopPreview()));
  seek.addEventListener('input', () => {
    stopPreview();
    showTime(Number(seek.value));
  });
  reportToggle?.addEventListener('change', () => {
    if (preview) preview.draw(preview.time);
  });
  cancel.addEventListener('click', () => activeExport?.abort());
  openButton.addEventListener('click', () => {
    openButton.classList.remove('has-notice');
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    previewRequest += 1;
    stopPreview();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPreview();
  });
  if (!exportSupported) {
    exportPanel.hidden = false;
    exportStatus.textContent = '此浏览器不支持视频导出，仍可查看和定位回放。';
  }

  store.list().then((items) => {
    for (const item of items) entries.set(item.id, item);
    renderList();
  }, () => report('无法读取本地回放，请检查浏览器的存储设置。'));

  return createReplayArchive({
    store,
    onError: report,
    onSaved(details) {
      entries.set(details.id, details);
      renderList();
    },
  });
}
