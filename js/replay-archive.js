const DB_NAME = 'tank-arena-replays';

export function createReplayStore(indexedDB) {
  let connection;
  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const factory = indexedDB ?? globalThis.indexedDB;
        if (!factory) {
          reject(new Error('此浏览器不支持本地回放存储'));
          return;
        }
        const request = factory.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore('details', { keyPath: 'id' });
          db.createObjectStore('frames');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            connection = null;
          };
          resolve(db);
        };
      }).catch((error) => {
        connection = null;
        throw error;
      });
    }
    return connection;
  }

  async function transaction(stores, mode, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let request;
      let error;
      tx.onerror = (event) => { error ??= event.target.error; };
      tx.onabort = () => reject(error ?? tx.error ?? new Error('回放存储事务已中止'));
      tx.oncomplete = () => resolve(request?.result);
      try {
        request = run(tx);
      } catch (cause) {
        error = cause;
        tx.abort();
      }
    });
  }

  return {
    save(details, replay) {
      return transaction(['details', 'frames'], 'readwrite', (tx) => {
        tx.objectStore('frames').add(replay, details.id);
        tx.objectStore('details').add(details);
      });
    },
    list() {
      return transaction(['details'], 'readonly', (tx) => tx.objectStore('details').getAll());
    },
    load(id) {
      return transaction(['frames'], 'readonly', (tx) => tx.objectStore('frames').get(id));
    },
  };
}

function defaultWorker() {
  const url = new URL('./replay.js', import.meta.url);
  url.search = new URL(import.meta.url).search;
  return new Worker(url, { type: 'module', name: 'arena-replay-analysis' });
}

function defaultId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
}

export function createReplayArchive({
  store = createReplayStore(),
  makeWorker = defaultWorker,
  makeId = defaultId,
  onSaved = () => {},
  onError = () => {},
} = {}) {
  let worker;
  const pending = new Map();
  async function receive({ data: { id, analysis, replay, error } }) {
    if (!pending.has(id)) return;
    const recordedAt = pending.get(id);
    pending.delete(id);
    if (error) {
      onError('有一局分析失败，未保存回放。');
      return;
    }
    if (!replay || !analysis.marks.length) return;
    const { duration, resultTitle, seriesNumber, gameIndex } = replay;
    const details = { id, recordedAt, duration, resultTitle, seriesNumber, gameIndex, ...analysis };
    try {
      await store.save(details, replay);
    } catch (cause) {
      onError(cause?.name === 'QuotaExceededError'
        ? '浏览器存储空间不足，新回放未保存；已有回放未受影响。'
        : '有一局回放无法保存，请检查浏览器的本地存储设置。');
      return;
    }
    onSaved(details);
  }

  function ensureWorker() {
    if (worker) return worker;
    const current = makeWorker();
    current.addEventListener('message', receive);
    const reset = () => {
      if (worker !== current) return;
      current.terminate();
      worker = null;
      pending.clear();
      onError('后台分析暂不可用，待分析的对局未保存。');
    };
    current.addEventListener('messageerror', reset);
    current.addEventListener('error', reset);
    worker = current;
    return worker;
  }

  return {
    submit(packet) {
      let id;
      try {
        id = makeId();
        pending.set(id, Date.now());
        const { frames, offsets } = packet.replay;
        ensureWorker().postMessage({ id, packet }, [frames.buffer, offsets.buffer]);
      } catch {
        pending.delete(id);
        onError('无法提交后台分析，本局未保存。');
      }
    },
  };
}
