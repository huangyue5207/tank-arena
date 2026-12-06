import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BARS,
  MOODS,
  STEPS_PER_BAR,
  TOTAL_STEPS,
  TRACK,
  createMusicPlayer,
  deriveMusicMood,
  midiToFreq,
  noteToMidi,
  stepEventsAt,
} from '../js/music.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

function createFakeDoc() {
  const listeners = new Map();
  return {
    hidden: false,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createFakeAudioContext({ initialState = 'suspended' } = {}) {
  const scheduled = { oscillators: [], drums: [] };
  const makeParam = (initial = 0) => ({
    value: initial,
    targets: [],
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v, t, tc) {
      this.value = v;
      this.targets.push({ v, t, tc });
    },
  });

  const ctx = {
    state: initialState,
    currentTime: 0,
    sampleRate: 44100,
    destination: { kind: 'destination' },
    masterGain: null,
    masterFilter: null,
    resumeCalls: 0,
    scheduled,
    createGain() {
      const node = { gain: makeParam(1), connect() {} };
      if (!ctx.masterGain) ctx.masterGain = node;
      return node;
    },
    createBiquadFilter() {
      const node = { type: 'lowpass', frequency: makeParam(1000), Q: makeParam(0.7), connect() {} };
      if (!ctx.masterFilter) ctx.masterFilter = node;
      return node;
    },
    createBuffer(channels, length) {
      const buf = new Float32Array(length);
      return { getChannelData: () => buf };
    },
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(440),
        connect() {},
        start(t) { scheduled.oscillators.push({ type: node.type, freq: node.frequency.value, start: t }); },
        stop() {},
      };
      return node;
    },
    createBufferSource() {
      const node = {
        buffer: null,
        connect() {},
        start(t) { scheduled.drums.push({ start: t }); },
        stop() {},
      };
      return node;
    },
    resume() {
      ctx.resumeCalls += 1;
      ctx.state = 'running';
      return Promise.resolve();
    },
  };
  return ctx;
}

test('noteToMidi and midiToFreq map concert pitches accurately', () => {
  assert.equal(noteToMidi('A4'), 69);
  assert.equal(noteToMidi('D5'), 74);
  assert.equal(noteToMidi('Bb2'), 46);
  assert.equal(noteToMidi('C#5'), 73);
  assert.ok(Math.abs(midiToFreq(69) - 440) < 1e-9);
  assert.ok(Math.abs(midiToFreq(57) - 220) < 1e-9);
});

test('16-bar 8-bit track has exact step counts and valid musical events across all 4 channels', () => {
  assert.equal(TRACK.bars, BARS);
  assert.equal(TRACK.stepsPerBar, STEPS_PER_BAR);
  assert.equal(TRACK.totalSteps, TOTAL_STEPS);
  assert.equal(TRACK.lead.length, 256);
  assert.equal(TRACK.arp.length, 256);
  assert.equal(TRACK.bass.length, 256);
  assert.equal(TRACK.drums.length, 256);

  const leadNotes = TRACK.lead.filter(Boolean);
  const arpNotes = TRACK.arp.filter(Boolean);
  const bassNotes = TRACK.bass.filter(Boolean);
  const drumHits = TRACK.drums.filter(Boolean);

  assert.ok(leadNotes.length >= 90, 'lead carries a full multi-section melody');
  assert.ok(arpNotes.length >= 90, 'arp provides harmonic motion');
  assert.ok(bassNotes.length >= 100, 'bass drives every bar');
  assert.ok(drumHits.length >= 100, 'drums keep steady groove');

  for (const note of leadNotes) {
    assert.ok(note.midi >= 48 && note.midi <= 74, `lead MIDI ${note.midi} stays in warm mid-range`);
  }
  for (const note of [...leadNotes, ...arpNotes, ...bassNotes]) {
    assert.ok(note.midi >= 36 && note.midi <= 76, `MIDI ${note.midi} stays in pleasant range`);
    assert.ok(note.length >= 1 && note.length <= 4);
  }
  for (const hit of drumHits) {
    assert.ok(['K', 'S', 'H'].includes(hit), `unknown drum hit ${hit}`);
  }
  assert.deepEqual(stepEventsAt(0), stepEventsAt(TOTAL_STEPS));
});

test('deriveMusicMood adapts across battle, 1v1 duel, results dwell, pause, and hidden tab', () => {
  const fiveAlive = {
    paused: false,
    match: { status: 'playing' },
    world: { tanks: [1, 2, 3, 4, 5].map((i) => ({ id: `t${i}`, alive: true })) },
  };
  const twoAlive = {
    paused: false,
    match: { status: 'playing' },
    world: {
      tanks: [
        { id: 'gpt', alive: true },
        { id: 'claude', alive: true },
        { id: 'gemini', alive: false },
      ],
    },
  };
  const results = { ...twoAlive, match: { status: 'results' } };
  const paused = { ...fiveAlive, paused: true };

  assert.deepEqual(deriveMusicMood(fiveAlive), MOODS.battle);
  assert.deepEqual(deriveMusicMood(twoAlive), MOODS.duel);
  assert.ok(MOODS.duel.bpm > MOODS.battle.bpm, '1v1 duel speeds up slightly');
  assert.deepEqual(deriveMusicMood(results), MOODS.results);
  assert.equal(MOODS.results.drums, false, 'results dwell softens by dropping drums');
  assert.ok(MOODS.results.gainScale < MOODS.battle.gainScale);
  assert.deepEqual(deriveMusicMood(paused), MOODS.silent);
  assert.deepEqual(deriveMusicMood(fiveAlive, true), MOODS.silent);
});

test('music player handles autoplay lock, first-gesture unlock, toggle persistence, and mood sync', async () => {
  const storage = createMemoryStorage();
  const doc = createFakeDoc();
  const fakeCtx = createFakeAudioContext({ initialState: 'suspended' });
  let tickScheduler = null;
  let cleared = 0;

  const player = createMusicPlayer({
    createContext: () => fakeCtx,
    storage,
    doc,
    setIntervalFn: (fn) => {
      tickScheduler = fn;
      return 42;
    },
    clearIntervalFn: () => {
      cleared += 1;
      tickScheduler = null;
    },
  });

  const states = [];
  player.onChange((s) => states.push(s.status));
  player.start();

  assert.equal(player.getState().status, 'locked');
  assert.equal(doc.listenerCount('pointerdown'), 1);

  // Clicking the BGM button while locked unlocks instead of muting
  player.toggle();
  await Promise.resolve();
  assert.equal(player.getState().status, 'playing');
  assert.equal(fakeCtx.resumeCalls, 1);
  assert.equal(doc.listenerCount('pointerdown'), 0);
  for (let i = 0; i < 6; i += 1) {
    fakeCtx.currentTime += 0.1;
    tickScheduler();
  }
  assert.ok(fakeCtx.scheduled.oscillators.length > 0, 'notes scheduled once unlocked');
  assert.ok(fakeCtx.scheduled.drums.length > 0, 'drums scheduled in battle mood');

  // Switch to results mood: lowers gain target and stops scheduling noise drums
  const drumsBefore = fakeCtx.scheduled.drums.length;
  player.sync({ paused: false, match: { status: 'results' }, world: { tanks: [] } });
  for (let i = 0; i < 6; i += 1) {
    fakeCtx.currentTime += 0.1;
    tickScheduler();
  }
  assert.equal(fakeCtx.scheduled.drums.length, drumsBefore);
  assert.ok(fakeCtx.masterGain.gain.value < 0.12);

  // Toggle off persists preference and stops scheduler
  player.toggle();
  assert.equal(player.getState().status, 'off');
  assert.equal(storage.dump()['tank-arena:bgm'], 'off');
  assert.ok(cleared >= 1);
  assert.equal(fakeCtx.masterGain.gain.value, 0);

  // Toggle back on restores playback
  player.toggle();
  await Promise.resolve();
  assert.equal(player.getState().status, 'playing');
  assert.equal(storage.dump()['tank-arena:bgm'], 'on');

  // Hiding the tab silences the bus until visible again
  doc.hidden = true;
  doc.dispatch('visibilitychange');
  assert.equal(fakeCtx.masterGain.gain.value, 0);

  doc.hidden = false;
  doc.dispatch('visibilitychange');
  assert.ok(fakeCtx.masterGain.gain.value > 0);

  player.destroy();
});

test('music player degrades silently when Web Audio is unavailable', () => {
  const player = createMusicPlayer({
    createContext: () => null,
    storage: createMemoryStorage(),
    doc: createFakeDoc(),
  });
  player.start();
  assert.equal(player.getState().status, 'unsupported');
  assert.equal(player.toggle().status, 'unsupported');
});
