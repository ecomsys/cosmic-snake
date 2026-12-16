import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AudioManager, AUDIO_BALANCE } from '../../src/audio/AudioManager.js';

class FakeParam {
  constructor(value = 0) { this.value = value; this.calls = []; }
  setValueAtTime(v, t) { this.value = v; this.calls.push({ type: 'set', v, t }); }
  exponentialRampToValueAtTime(v, t) { this.value = v; this.calls.push({ type: 'exp', v, t }); }
  linearRampToValueAtTime(v, t) { this.value = v; this.calls.push({ type: 'lin', v, t }); }
  setTargetAtTime(v, t, c) { this.value = v; this.calls.push({ type: 'target', v, t, c }); }
  cancelScheduledValues(t) { this.calls.push({ type: 'cancel', t }); }
}

class FakeNode {
  constructor() { this.connections = []; this.disconnected = false; this.onended = null; }
  connect(dest) { this.connections.push(dest); return dest; }
  disconnect() { this.disconnected = true; }
}

class FakeGain extends FakeNode {
  constructor() { super(); this.gain = new FakeParam(1); }
}
class FakeOscillator extends FakeNode {
  constructor(ctx) {
    super(); this.ctx = ctx; this.type = 'sine';
    this.frequency = new FakeParam(440); this.startT = null; this.stopT = null;
    ctx.oscillators.push(this);
  }
  start(t) { this.startT = t; }
  stop(t) { this.stopT = t; }
}
class FakeBufferSource extends FakeNode {
  constructor(ctx) { super(); this.ctx = ctx; this.buffer = null; this.startT = null; this.stopT = null; ctx.sources.push(this); }
  start(t) { this.startT = t; }
  stop(t) { this.stopT = t; }
}
class FakeFilter extends FakeNode {
  constructor() { super(); this.type = 'lowpass'; this.frequency = new FakeParam(350); this.Q = new FakeParam(1); }
}
class FakeCompressor extends FakeNode {
  constructor() {
    super();
    this.threshold = new FakeParam(0); this.knee = new FakeParam(0); this.ratio = new FakeParam(1);
    this.attack = new FakeParam(0); this.release = new FakeParam(0);
  }
}

class FakeContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 10;
    this.sampleRate = 48000;
    this.destination = new FakeNode();
    this.oscillators = [];
    this.sources = [];
    this.resumeCalls = 0;
    this.suspendCalls = 0;
    this.closeCalls = 0;
    this.createGain = () => new FakeGain();
    this.createOscillator = () => new FakeOscillator(this);
    this.createBufferSource = () => new FakeBufferSource(this);
    this.createBiquadFilter = () => new FakeFilter();
    this.createDynamicsCompressor = () => new FakeCompressor();
    this.createBuffer = (ch, len) => ({ channels: ch, length: len, getChannelData: () => new Float32Array(len) });
  }
  resume() { this.resumeCalls += 1; this.state = 'running'; return Promise.resolve(); }
  suspend() { this.suspendCalls += 1; this.state = 'suspended'; return Promise.resolve(); }
  close() { this.closeCalls += 1; this.state = 'closed'; return Promise.resolve(); }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
let created;
let originalWindow;

beforeEach(() => {
  created = [];
  originalWindow = globalThis.window;
  globalThis.window = {
    AudioContext: function FakeAudioContext() {
      const ctx = new FakeContext();
      created.push(ctx);
      return ctx;
    },
  };
});

afterEach(() => {
  globalThis.window = originalWindow;
});

function makeManager(opts = {}) {
  const a = new AudioManager({ musicOn: false, sfxOn: true, musicVolume: 0.25, sfxVolume: 0.5, ...opts });
  a.init();
  return a;
}

describe('AudioContext lifecycle', () => {
  it('creates exactly one shared context, never closes it and routes both buses to master', () => {
    const a = makeManager();
    a.init();
    a.unlock();
    a.unlock();
    expect(created).toHaveLength(1);
    expect(a.ctx).toBe(created[0]);
    expect(a.ctx.closeCalls).toBe(0);

    const ctx = a.ctx;
    expect(a.musicGain.connections).toContain(a.masterGain);
    expect(a.sfxGain.connections).toContain(a.sfxLimiter);
    expect(a.sfxLimiter.connections).toContain(a.masterGain);
    expect(a.masterGain.connections).toContain(ctx.destination);
    expect(a.masterGain.gain.value).toBeCloseTo(AUDIO_BALANCE.master, 6);
  });

  it('applies calibrated music trim and SFX drive while keeping user volumes separate', () => {
    const a = makeManager();
    expect(a.musicBusLevel()).toBeCloseTo(0.25 * AUDIO_BALANCE.musicTrim, 6);
    expect(a.sfxBusLevel()).toBeCloseTo(0.5 * AUDIO_BALANCE.sfxDrive, 6);
    expect(a.sfxGain.gain.value).toBeCloseTo(a.sfxBusLevel(), 6);
    a.setSfxVolume(0.25);
    expect(a.sfxGain.gain.value).toBeCloseTo(0.25 * AUDIO_BALANCE.sfxDrive, 6);
    expect(a.musicVolume).toBe(0.25);
    expect(a.musicGain.gain.calls).toHaveLength(0);
  });

  it('resumes the context and plays a short queued sound after the first gesture', async () => {
    const a = makeManager();
    await tick();
    const ctx = a.ctx;
    expect(ctx.state).toBe('running');
    ctx.state = 'suspended';
    let finishResume;
    ctx.resume = () => {
      ctx.resumeCalls += 1;
      return new Promise((resolve) => { finishResume = () => { ctx.state = 'running'; resolve(); }; });
    };
    a.sfx('start');
    expect(a.pendingSfx).toHaveLength(1);
    expect(ctx.oscillators).toHaveLength(0);
    finishResume();
    await tick();
    expect(a.pendingSfx).toHaveLength(0);
    expect(ctx.oscillators.length).toBeGreaterThan(0);
  });

  it('suspends in the background, resumes on return and keeps SFX working after pause/tab switch', async () => {
    const a = makeManager();
    const ctx = a.ctx;
    await tick();
    a.handleVisibilityChange(true);
    expect(ctx.suspendCalls).toBe(1);
    expect(ctx.state).toBe('suspended');

    // A sound requested while suspended is queued and plays after resume.
    a.sfx('eat');
    expect(a.pendingSfx).toHaveLength(1);
    a.handleVisibilityChange(false);
    await tick();
    expect(ctx.state).toBe('running');
    expect(ctx.resumeCalls).toBeGreaterThanOrEqual(2);
    expect(a.pendingSfx).toHaveLength(0);
    expect(ctx.oscillators.length).toBeGreaterThan(0);

    a.handleWindowBlur();
    a.handleWindowFocus();
    await tick();
    expect(ctx.state).toBe('running');
    expect(ctx.closeCalls).toBe(0);
  });

  it('handles a closed external context by creating a fresh one instead of staying silent', () => {
    const a = makeManager();
    a.ctx.state = 'closed';
    a.init();
    expect(created).toHaveLength(2);
    expect(a.ctx).toBe(created[1]);
    expect(a.ctx.state).toBe('running');
  });
});

describe('overlapping SFX, tails and cleanup', () => {
  it('gives every call its own source and lets each envelope finish', () => {
    const a = makeManager();
    const ctx = a.ctx;
    ctx.currentTime = 100;
    a.sfx('collision');
    expect(ctx.oscillators).toHaveLength(1);
    expect(ctx.sources).toHaveLength(1);
    const osc = ctx.oscillators[0];
    const src = ctx.sources[0];
    // The tone has a 0.32 s envelope plus a 0.03 s tail before stop().
    expect(osc.startT).toBe(100);
    expect(osc.stopT).toBeCloseTo(100 + 0.32 + 0.03, 5);
    expect(src.stopT).toBeCloseTo(100 + 0.22 + 0.02, 5);
  });

  it('does not reuse or shorten a previous source when the same sound repeats', () => {
    const a = makeManager();
    const ctx = a.ctx;
    ctx.currentTime = 50;
    a.sfx('eat');
    const firstOsc = ctx.oscillators[0];
    const firstNoise = ctx.sources[0];
    const firstStop = firstOsc.stopT;
    const firstNoiseStop = firstNoise.stopT;
    ctx.currentTime = 51;
    a.sfx('eat');
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(3);
    expect(ctx.sources.length).toBeGreaterThanOrEqual(2);
    expect(firstOsc.stopT).toBe(firstStop);
    expect(firstNoise.stopT).toBe(firstNoiseStop);
    expect(ctx.oscillators.every(o => o !== ctx.oscillators[0] || o === firstOsc)).toBe(true);
    expect(new Set(ctx.oscillators).size).toBe(ctx.oscillators.length);
  });

  it('prepares several different sounds at once without stopping earlier ones', () => {
    const a = makeManager();
    const ctx = a.ctx;
    a.sfx('eat');
    const before = a.activeVoices.size;
    a.sfx('eatRare');
    a.sfx('crystal');
    a.sfx('shieldGot');
    expect(a.activeVoices.size).toBeGreaterThan(before);
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(6);
    expect(a.activeVoices.size).toBe(ctx.oscillators.length + ctx.sources.length);
  });

  it('disconnects finished voices and removes them from the active set', () => {
    const a = makeManager();
    const ctx = a.ctx;
    a.sfx('collision');
    expect(a.activeVoices.size).toBe(2);
    const voices = [...a.activeVoices];
    for (const v of voices) v.onended?.();
    expect(a.activeVoices.size).toBe(0);
    for (const v of voices) expect(v.disconnected).toBe(true);
    expect(ctx.oscillators[0].disconnected).toBe(true);
    expect(ctx.sources[0].disconnected).toBe(true);
  });

  it('does not create nodes when SFX are disabled or silent, while music stays independent', () => {
    const a = makeManager({ musicOn: false, sfxOn: true });
    const ctx = a.ctx;
    a.setSfxEnabled(false);
    a.sfx('eat');
    expect(ctx.oscillators).toHaveLength(0);
    expect(a.sfxGain.gain.value).toBe(0);

    a.setSfxEnabled(true);
    a.setSfxVolume(0.5);
    expect(a.sfxGain.gain.value).toBeCloseTo(0.5 * AUDIO_BALANCE.sfxDrive, 6);
    a.sfx('eat');
    expect(ctx.oscillators.length).toBeGreaterThan(0);

    // Changing the music bus must not touch the SFX bus value.
    a.musicEnabled = true;
    a.musicUnavailable = true;
    const sfxBefore = a.sfxGain.gain.value;
    a.setMusicVolume(0.4);
    expect(a.musicGain.gain.value).toBeCloseTo(0.4 * AUDIO_BALANCE.musicTrim, 6);
    expect(a.sfxGain.gain.value).toBe(sfxBefore);
    a.musicEnabled = false;
    a.setSfxEnabled(true);
    a.sfx('crystal');
    expect(ctx.oscillators.length).toBeGreaterThan(0);
  });
});
