import { describe, it, expect } from 'vitest';
import { AudioManager } from '../../src/audio/AudioManager.js';

function stubAudio() {
  const a = new AudioManager({ sfxOn: true, musicOn: false });
  a.ctx = { state: 'running', currentTime: 0 };
  a.sfxGain = { gain: { setTargetAtTime() {}, value: 0 } };
  a.sfxEnabled = true;
  a.sfxVolume = 0.5;
  a.calls = [];
  a.tone = (frequency, endFrequency, duration, type = 'sine', volume = 0.08, delay = 0) => {
    a.calls.push({ kind: 'tone', frequency, endFrequency, duration, type, volume, delay });
  };
  a.noise = (duration, volume, filterFrequency, filterType = 'bandpass') => {
    a.calls.push({ kind: 'noise', duration, volume, filterFrequency, filterType });
  };
  return a;
}

const SOUNDS = [
  'eat', 'eatRare', 'eatSpecial', 'crystal', 'shieldGot', 'bonus', 'points',
  'exitOpen', 'levelComplete', 'victory', 'campaignDone',
  'shieldUsed', 'collision', 'start', 'record', 'gameOver', 'pause', 'resume', 'ui',
];

describe('audio event mapping', () => {
  it('every gameplay event has its own synthesized sound', () => {
    for (const name of SOUNDS) {
      const a = stubAudio();
      a.sfx(name);
      expect(a.calls.length, `${name} should produce sound`).toBeGreaterThan(0);
      for (const c of a.calls) {
        expect(Number.isFinite(c.duration)).toBe(true);
        expect(c.duration).toBeGreaterThan(0);
        expect(c.duration).toBeLessThanOrEqual(1);
        expect(c.volume).toBeLessThanOrEqual(0.4); // never harsh at default bus
      }
    }
  });

  it('normal fruit, rare fruit, crystal, shield and bonus use different signatures', () => {
    const sig = (name) => {
      const a = stubAudio(); a.sfx(name);
      return a.calls.map(c => c.kind === 'tone' ? `t:${c.frequency}:${c.endFrequency}:${c.type}` : `n:${c.filterFrequency}`).join('|');
    };
    const names = ['eat', 'eatRare', 'eatSpecial', 'crystal', 'shieldGot', 'bonus', 'points', 'exitOpen', 'levelComplete', 'victory', 'campaignDone'];
    const signatures = names.map(sig);
    expect(new Set(signatures).size).toBe(names.length);
  });

  it('Game Sounds off silences all SFX', () => {
    const a = stubAudio();
    a.setSfxEnabled(false);
    expect(a.sfxEnabled).toBe(false);
    for (const name of SOUNDS) a.sfx(name);
    expect(a.calls).toHaveLength(0);
    a.setSfxEnabled(true);
    a.sfx('eat');
    expect(a.calls.length).toBeGreaterThan(0);
  });

  it('zero SFX volume disables sound', () => {
    const a = stubAudio();
    a.sfxEnabled = true;
    a.sfxVolume = 0;
    a.sfx('eat');
    expect(a.calls).toHaveLength(0);
  });

  it('unknown sound names are ignored safely', () => {
    const a = stubAudio();
    expect(() => a.sfx('does-not-exist')).not.toThrow();
    expect(a.calls).toHaveLength(0);
  });
});
