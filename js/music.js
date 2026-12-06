const STORAGE_KEY = 'tank-arena:bgm';

const NOTE_OFFSETS = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

export const STEPS_PER_BAR = 16;
export const BARS = 16;
export const TOTAL_STEPS = STEPS_PER_BAR * BARS;

export function noteToMidi(token) {
  const match = /^([A-G](?:#|b)?)(-?\d)$/.exec(token);
  if (!match) {
    throw new Error(`Invalid note token: ${token}`);
  }
  const semitone = NOTE_OFFSETS[match[1]];
  const octave = Number(match[2]);
  return (octave + 1) * 12 + semitone;
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function parsePattern(bars, transpose = 0) {
  const steps = new Array(bars.length * STEPS_PER_BAR).fill(null);
  bars.forEach((bar, barIndex) => {
    const tokens = bar.trim().split(/\s+/).filter(Boolean);
    let cursor = 0;
    for (const raw of tokens) {
      const [symbol, lenPart] = raw.split(':');
      const length = lenPart ? Number(lenPart) : 1;
      if (!Number.isInteger(length) || length <= 0) {
        throw new Error(`Invalid step length in token "${raw}" at bar ${barIndex + 1}`);
      }
      if (symbol !== '.' && symbol !== '-') {
        steps[barIndex * STEPS_PER_BAR + cursor] = {
          midi: noteToMidi(symbol) + transpose,
          length,
        };
      }
      cursor += length;
    }
    if (cursor !== STEPS_PER_BAR) {
      throw new Error(`Bar ${barIndex + 1} has ${cursor} steps (expected ${STEPS_PER_BAR})`);
    }
  });
  return Object.freeze(steps);
}

export function parseDrums(bars) {
  const steps = new Array(bars.length * STEPS_PER_BAR).fill(null);
  bars.forEach((bar, barIndex) => {
    const tokens = bar.trim().split(/\s+/).filter(Boolean);
    if (tokens.length !== STEPS_PER_BAR) {
      throw new Error(`Drum bar ${barIndex + 1} has ${tokens.length} steps (expected ${STEPS_PER_BAR})`);
    }
    tokens.forEach((token, stepIndex) => {
      if (token !== '.' && token !== '-') {
        steps[barIndex * STEPS_PER_BAR + stepIndex] = token;
      }
    });
  });
  return Object.freeze(steps);
}

// 16-bar D minor 8-bit tactical arcade theme (A - A' - B - C)
const LEAD_BARS = [
  // Section A: Tactical Patrol (Dm - C - Bb - A7)
  'D5:2 . A4:1 F4:2 A4:2 D5:2 E5:2 F5:2 E5:2',
  'C5:2 . G4:1 E4:2 G4:2 C5:2 D5:2 E5:3 .',
  'F5:2 . D5:1 Bb4:2 D5:2 F5:2 G5:2 F5:2 D5:2',
  'E5:2 . C#5:1 A4:2 C#5:2 E5:2 G5:1 F5:1 E5:2 .:2',

  // Section A': Advancing Skirmish (Dm - F - Gm - A7)
  'D5:2 . A4:1 F4:2 A4:2 D5:2 F5:2 A5:3 .',
  'A5:2 . F5:1 C5:2 F5:2 G5:2 F5:2 E5:2 C5:2',
  'G5:2 . D5:1 Bb4:2 D5:2 G5:2 F5:2 E5:2 D5:2',
  'C#5:2 . A4:1 E5:2 C#5:2 A4:2 . A4:1 C#5:2 E5:2',

  // Section B: Bright Tactical Chorus (Bb - C - F/C - Dm/C)
  'F5:3 . D5:2 F5:2 Bb5:2 A5:2 G5:2 F5:2',
  'G5:3 . E5:2 G5:2 C6:2 A5:2 G5:2 E5:2',
  'A5:2 . F5:1 C5:2 F5:2 G5:2 . E5:1 C5:2 E5:2',
  'F5:2 . D5:1 A4:2 D5:2 E5:2 . C5:1 G4:2 C5:2',

  // Section C: Ricochet Tension & Turnaround (Gm - Dm - Bb/Gm - A7)
  'Bb4:2 D5:2 G5:2 . D5:1 Bb4:2 D5:2 G5:2 F5:2',
  'A4:2 D5:2 F5:2 . D5:1 A4:2 D5:2 F5:2 E5:2',
  'D5:2 F5:2 Bb5:2 A5:2 G5:2 F5:2 E5:2 D5:2',
  'E5:2 . C#5:1 A4:2 E5:2 A5:2 . E5:1 C#5:2 A4:2',
];

const ARP_BARS = [
  // Section A
  '.:2 F4:1 A4:1 .:2 F4:1 A4:1 .:2 F4:1 A4:1 D4:1 F4:1 A4:1 .',
  '.:2 E4:1 G4:1 .:2 E4:1 G4:1 .:2 E4:1 G4:1 C4:1 E4:1 G4:1 .',
  '.:2 D4:1 F4:1 .:2 D4:1 F4:1 .:2 D4:1 F4:1 Bb3:1 D4:1 F4:1 .',
  '.:2 C#4:1 E4:1 .:2 C#4:1 E4:1 .:2 C#4:1 E4:1 G4:1 E4:1 C#4:1 .',

  // Section A'
  '.:2 F4:1 A4:1 .:2 F4:1 A4:1 .:2 F4:1 A4:1 D4:1 F4:1 A4:1 .',
  '.:2 A4:1 C5:1 .:2 A4:1 C5:1 .:2 A4:1 C5:1 F4:1 A4:1 C5:1 .',
  '.:2 Bb4:1 D5:1 .:2 Bb4:1 D5:1 .:2 Bb4:1 D5:1 G4:1 Bb4:1 D5:1 .',
  '.:2 C#4:1 E4:1 .:2 C#4:1 E4:1 .:2 E4:1 G4:1 A4:1 G4:1 E4:1 .',

  // Section B
  'D4:1 F4:1 Bb4:1 . D4:1 F4:1 Bb4:1 . D4:1 F4:1 Bb4:1 . F4:1 D4:1 Bb3:1 .',
  'E4:1 G4:1 C5:1 . E4:1 G4:1 C5:1 . E4:1 G4:1 C5:1 . G4:1 E4:1 C4:1 .',
  'F4:1 A4:1 C5:1 . F4:1 A4:1 C5:1 . E4:1 G4:1 C5:1 . E4:1 G4:1 C5:1 .',
  'D4:1 F4:1 A4:1 . D4:1 F4:1 A4:1 . C4:1 E4:1 G4:1 . C4:1 E4:1 G4:1 .',

  // Section C
  '.:2 G4:1 Bb4:1 .:2 G4:1 Bb4:1 .:2 G4:1 Bb4:1 D4:1 G4:1 Bb4:1 .',
  '.:2 F4:1 A4:1 .:2 F4:1 A4:1 .:2 F4:1 A4:1 D4:1 F4:1 A4:1 .',
  'D4:1 F4:1 Bb4:1 . D4:1 F4:1 Bb4:1 . D4:1 G4:1 Bb4:1 . D4:1 G4:1 Bb4:1 .',
  'C#4:1 E4:1 A4:1 . C#4:1 E4:1 G4:1 . A4:1 G4:1 E4:1 C#4:1 E4:1 G4:1 A4:1 .',
];

const BASS_BARS = [
  // Section A
  'D3:2 D4:2 A2:2 D3:2 D3:2 D4:2 A2:2 C3:2',
  'C3:2 C4:2 G2:2 C3:2 C3:2 C4:2 G2:2 C3:2',
  'Bb2:2 Bb3:2 F2:2 Bb2:2 Bb2:2 Bb3:2 F2:2 Bb2:2',
  'A2:2 A3:2 E2:2 A2:2 A2:2 G2:2 F2:2 E2:2',

  // Section A'
  'D3:2 D4:2 A2:2 D3:2 D3:2 D4:2 A2:2 D3:2',
  'F2:2 F3:2 C3:2 F2:2 F2:2 F3:2 C3:2 F2:2',
  'G2:2 G3:2 D3:2 G2:2 G2:2 G3:2 D3:2 G2:2',
  'A2:2 A3:2 E3:2 A2:2 A2:2 B2:2 C#3:2 A2:2',

  // Section B
  'Bb2:2 F2:2 Bb2:2 Bb3:2 Bb2:2 F2:2 Bb2:2 A2:2',
  'C3:2 G2:2 C3:2 C4:2 C3:2 G2:2 C3:2 G2:2',
  'F2:2 C3:2 F3:2 F2:2 E2:2 C3:2 E3:2 C3:2',
  'D3:2 A2:2 D3:2 F3:2 C3:2 G2:2 C3:2 E3:2',

  // Section C
  'G2:2 G3:2 D3:2 G2:2 G2:2 G3:2 D3:2 F2:2',
  'D3:2 D4:2 A2:2 D3:2 D3:2 D4:2 A2:2 D3:2',
  'Bb2:2 Bb3:2 F2:2 Bb2:2 G2:2 G3:2 D3:2 G2:2',
  'A2:2 A3:2 E3:2 A2:2 A2:1 A2:1 E3:2 G3:2 E3:2',
];

const GROOVE = 'K . H . S . H K . K H . S . H .';
const GROOVE_B = 'K . H H S . H K . K H H S . H H';
const FILL_MID = 'K . H . S . H K . K H . S H S .';
const FILL_END = 'K . H . S . H K S . S . K S S H';

const DRUM_BARS = [
  GROOVE, GROOVE, GROOVE, FILL_MID,
  GROOVE, GROOVE, GROOVE, FILL_MID,
  GROOVE_B, GROOVE_B, GROOVE_B, FILL_MID,
  GROOVE, GROOVE, GROOVE_B, FILL_END,
];

export const TRACK = Object.freeze({
  bars: BARS,
  stepsPerBar: STEPS_PER_BAR,
  totalSteps: TOTAL_STEPS,
  lead: parsePattern(LEAD_BARS, -12),
  arp: parsePattern(ARP_BARS),
  bass: parsePattern(BASS_BARS),
  drums: parseDrums(DRUM_BARS),
});

export const MOODS = Object.freeze({
  battle: Object.freeze({ mode: 'battle', bpm: 126, gainScale: 1, cutoff: 1350, drums: true }),
  duel: Object.freeze({ mode: 'duel', bpm: 136, gainScale: 1.05, cutoff: 1750, drums: true }),
  results: Object.freeze({ mode: 'results', bpm: 120, gainScale: 0.45, cutoff: 850, drums: false }),
  silent: Object.freeze({ mode: 'silent', bpm: 126, gainScale: 0, cutoff: 800, drums: false }),
});

export function deriveMusicMood(snapshot, hidden = false) {
  if (hidden || !snapshot || snapshot.paused) {
    return MOODS.silent;
  }
  const status = snapshot.match?.status;
  if (status === 'results' || status === 'series_over') {
    return MOODS.results;
  }
  const tanks = snapshot.world?.tanks ?? [];
  const living = tanks.filter((tank) => tank.alive).length;
  if (living > 0 && living <= 2) {
    return MOODS.duel;
  }
  return MOODS.battle;
}

export function stepEventsAt(step) {
  const index = ((step % TOTAL_STEPS) + TOTAL_STEPS) % TOTAL_STEPS;
  return {
    lead: TRACK.lead[index],
    arp: TRACK.arp[index],
    bass: TRACK.bass[index],
    drum: TRACK.drums[index],
  };
}

function defaultCreateContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

function defaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments.
  }
  return null;
}

function readStoredPreference(storage) {
  if (!storage) return true;
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved === 'off') return false;
    if (saved === 'on') return true;
  } catch {
    // Ignore storage read failures.
  }
  return true;
}

function writeStoredPreference(storage, enabled) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Ignore storage write failures.
  }
}

function createNoiseBuffer(ctx) {
  const length = Math.floor(ctx.sampleRate * 0.2);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic LFSR-like crisp retro noise
  let seed = 0xACE1;
  for (let i = 0; i < length; i += 1) {
    const bit = ((seed >> 0) ^ (seed >> 2) ^ (seed >> 3) ^ (seed >> 5)) & 1;
    seed = (seed >> 1) | (bit << 15);
    data[i] = (seed & 1) ? 0.85 : -0.85;
  }
  return buffer;
}

const BASE_MASTER_GAIN = 0.16;
const LOOKAHEAD_S = 0.12;
const SCHEDULER_MS = 25;

export function createMusicPlayer({
  createContext = defaultCreateContext,
  storage = defaultStorage(),
  doc = typeof document !== 'undefined' ? document : null,
  setIntervalFn = typeof setInterval === 'function' ? setInterval : null,
  clearIntervalFn = typeof clearInterval === 'function' ? clearInterval : null,
} = {}) {
  let enabled = readStoredPreference(storage);
  let supported = true;
  let ctx = null;
  let masterGain = null;
  let masterFilter = null;
  let noiseBuffer = null;
  let timerId = null;
  let nextStepTime = 0;
  let currentStep = 0;
  let mood = MOODS.battle;
  let lastSnapshot = null;
  let listenersAttached = false;
  let unlockAttached = false;
  const changeHandlers = new Set();

  function emit() {
    const state = getState();
    for (const handler of changeHandlers) {
      handler(state);
    }
  }

  function isHidden() {
    return Boolean(doc?.hidden);
  }

  function ensureContext() {
    if (ctx) return ctx;
    if (!supported) return null;
    try {
      ctx = createContext();
    } catch {
      ctx = null;
    }
    if (!ctx) {
      supported = false;
      return null;
    }
    masterFilter = ctx.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.value = mood.cutoff;
    masterFilter.Q.value = 0.5;

    masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    masterFilter.connect(masterGain);
    masterGain.connect(ctx.destination);
    noiseBuffer = createNoiseBuffer(ctx);
    return ctx;
  }

  function applyBusTargets() {
    if (!ctx || !masterGain || !masterFilter) return;
    const now = ctx.currentTime;
    const active = enabled && ctx.state === 'running' && mood.mode !== 'silent';
    const targetGain = active ? BASE_MASTER_GAIN * mood.gainScale : 0;
    if (typeof masterGain.gain.setTargetAtTime === 'function') {
      masterGain.gain.setTargetAtTime(targetGain, now, 0.05);
      masterFilter.frequency.setTargetAtTime(mood.cutoff, now, 0.08);
    } else {
      masterGain.gain.value = targetGain;
      masterFilter.frequency.value = mood.cutoff;
    }
  }

  function scheduleTone({ type, midi, time, duration, volume, gate = 0.82 }) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    const playDur = Math.max(0.025, duration * gate);
    const attack = Math.min(0.012, playDur * 0.3);
    const releaseStart = time + Math.max(attack + 0.006, playDur - 0.028);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(volume, time + attack);
    env.gain.setValueAtTime(volume * 0.8, releaseStart);
    env.gain.exponentialRampToValueAtTime(0.0001, time + playDur);

    osc.connect(env);
    env.connect(masterFilter);
    osc.start(time);
    osc.stop(time + playDur + 0.015);
  }

  function scheduleKick(time) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(40, time + 0.085);

    env.gain.setValueAtTime(0.42, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);

    osc.connect(env);
    env.connect(masterFilter);
    osc.start(time);
    osc.stop(time + 0.11);
  }

  function scheduleNoiseDrum(time, { center, q = 1, duration, volume }) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(center, time);
    filter.Q.setValueAtTime(q, time);

    const env = ctx.createGain();
    env.gain.setValueAtTime(volume, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(masterFilter);
    src.start(time);
    src.stop(time + duration + 0.01);
  }

  function scheduleStep(stepIndex, time, stepDur) {
    if (mood.mode === 'silent') return;
    const events = stepEventsAt(stepIndex);

    if (events.lead) {
      scheduleTone({
        type: 'square',
        midi: events.lead.midi,
        time,
        duration: events.lead.length * stepDur,
        volume: 0.19,
        gate: 0.78,
      });
    }
    if (events.arp) {
      scheduleTone({
        type: 'triangle',
        midi: events.arp.midi,
        time,
        duration: events.arp.length * stepDur,
        volume: 0.12,
        gate: 0.65,
      });
    }
    if (events.bass) {
      scheduleTone({
        type: 'triangle',
        midi: events.bass.midi,
        time,
        duration: events.bass.length * stepDur,
        volume: 0.34,
        gate: 0.85,
      });
    }
    if (mood.drums && events.drum) {
      if (events.drum === 'K') {
        scheduleKick(time);
      } else if (events.drum === 'S') {
        scheduleNoiseDrum(time, { center: 1200, q: 0.8, duration: 0.08, volume: 0.14 });
      } else if (events.drum === 'H') {
        scheduleNoiseDrum(time, { center: 3000, q: 1.4, duration: 0.024, volume: 0.045 });
      }
    }
  }

  function pump() {
    if (!ctx || !enabled || ctx.state !== 'running' || mood.mode === 'silent') {
      return;
    }
    const stepDur = 60 / mood.bpm / 4;
    if (nextStepTime < ctx.currentTime - 0.15) {
      nextStepTime = ctx.currentTime + 0.02;
    }
    while (nextStepTime < ctx.currentTime + LOOKAHEAD_S) {
      scheduleStep(currentStep, nextStepTime, stepDur);
      nextStepTime += stepDur;
      currentStep = (currentStep + 1) % TOTAL_STEPS;
    }
  }

  function startScheduler() {
    if (timerId !== null || !setIntervalFn) return;
    nextStepTime = ctx ? ctx.currentTime + 0.03 : 0;
    timerId = setIntervalFn(pump, SCHEDULER_MS);
    pump();
  }

  function stopScheduler() {
    if (timerId === null) return;
    clearIntervalFn?.(timerId);
    timerId = null;
  }

  function detachUnlockListeners() {
    if (!unlockAttached || !doc) return;
    doc.removeEventListener('pointerdown', handleFirstGesture);
    doc.removeEventListener('keydown', handleFirstGesture);
    unlockAttached = false;
  }

  function attachUnlockListeners() {
    if (unlockAttached || !doc || !enabled) return;
    doc.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    doc.addEventListener('keydown', handleFirstGesture, { passive: true });
    unlockAttached = true;
  }

  function handleFirstGesture() {
    if (!enabled) {
      detachUnlockListeners();
      return;
    }
    unlock();
  }

  function handleVisibilityChange() {
    sync(lastSnapshot);
  }

  function attachLifecycleListeners() {
    if (listenersAttached || !doc) return;
    doc.addEventListener('visibilitychange', handleVisibilityChange);
    listenersAttached = true;
  }

  function unlock() {
    if (!enabled) return false;
    const audio = ensureContext();
    if (!audio) {
      emit();
      return false;
    }
    const finalize = () => {
      if (ctx && ctx.state === 'running' && enabled) {
        detachUnlockListeners();
        applyBusTargets();
        if (mood.mode !== 'silent') startScheduler();
      } else if (enabled) {
        attachUnlockListeners();
      }
      emit();
    };

    if (audio.state === 'running') {
      finalize();
      return true;
    }
    attachUnlockListeners();
    emit();
    try {
      const result = audio.resume();
      if (result && typeof result.then === 'function') {
        result.then(finalize, () => {
          attachUnlockListeners();
          emit();
        });
      } else {
        finalize();
      }
    } catch {
      attachUnlockListeners();
      emit();
    }
    return audio.state === 'running';
  }

  function toggle() {
    if (!supported) return getState();
    // If the user intended music to be on, but autoplay was blocked by the browser,
    // clicking the BGM button should unlock and start it rather than muting it.
    if (enabled && (!ctx || ctx.state !== 'running')) {
      unlock();
      return getState();
    }
    enabled = !enabled;
    writeStoredPreference(storage, enabled);
    if (enabled) {
      unlock();
    } else {
      detachUnlockListeners();
      stopScheduler();
      applyBusTargets();
      emit();
    }
    return getState();
  }

  function sync(snapshot) {
    lastSnapshot = snapshot;
    const nextMood = deriveMusicMood(snapshot, isHidden());
    const changed = nextMood.mode !== mood.mode || nextMood.bpm !== mood.bpm;
    mood = nextMood;

    if (!enabled || !ctx) {
      return;
    }
    if (mood.mode === 'silent') {
      stopScheduler();
      applyBusTargets();
    } else if (ctx.state === 'running') {
      if (changed) applyBusTargets();
      startScheduler();
    }
  }

  function getState() {
    if (!supported) {
      return { status: 'unsupported', enabled: false, mode: mood.mode };
    }
    if (!enabled) {
      return { status: 'off', enabled: false, mode: mood.mode };
    }
    if (!ctx || ctx.state !== 'running') {
      return { status: 'locked', enabled: true, mode: mood.mode };
    }
    return { status: 'playing', enabled: true, mode: mood.mode };
  }

  function onChange(handler) {
    changeHandlers.add(handler);
    return () => changeHandlers.delete(handler);
  }

  function start() {
    attachLifecycleListeners();
    if (!enabled) {
      emit();
      return;
    }
    const audio = ensureContext();
    if (!audio) {
      emit();
      return;
    }
    if (audio.state === 'running') {
      applyBusTargets();
      if (mood.mode !== 'silent') startScheduler();
      emit();
    } else {
      attachUnlockListeners();
      emit();
    }
  }

  function destroy() {
    detachUnlockListeners();
    if (listenersAttached && doc) {
      doc.removeEventListener('visibilitychange', handleVisibilityChange);
      listenersAttached = false;
    }
    stopScheduler();
    changeHandlers.clear();
  }

  return {
    start,
    toggle,
    unlock,
    sync,
    getState,
    onChange,
    destroy,
  };
}
