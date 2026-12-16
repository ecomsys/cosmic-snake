import { describe, it, expect } from 'vitest';
import { FRUIT_KINDS } from '../../src/config/gameConfig.js';
import {
  ORDINARY_FRUIT_KINDS, SPECIAL_PICKUP_KINDS, isSpecialPickup, pickupSound,
} from '../../src/audio/pickupSounds.js';

describe('pickup sound mapping', () => {
  it('uses the ordinary sound for every standard fruit, including rare cherry and banana', () => {
    for (const kind of FRUIT_KINDS) {
      expect(ORDINARY_FRUIT_KINDS, `${kind} is ordinary`).toContain(kind);
      expect(isSpecialPickup(kind), `${kind} is not special`).toBe(false);
      expect(pickupSound(kind), `${kind} sound`).toBe('eat');
    }
    expect(pickupSound('sphere')).toBe('eat');
  });

  it('gives every special item and bonus a celebratory sound that differs from ordinary fruit', () => {
    const sounds = new Set();
    for (const kind of SPECIAL_PICKUP_KINDS) {
      expect(isSpecialPickup(kind), `${kind} is special`).toBe(true);
      const sound = pickupSound(kind);
      expect(sound, `${kind} sound`).not.toBe('eat');
      sounds.add(sound);
    }
    // Valuable prizes share the richest fanfare; crystal, shield and slow
    // each keep their own distinct celebratory signature.
    expect(pickupSound('gold')).toBe('eatSpecial');
    expect(pickupSound('starCore')).toBe('eatSpecial');
    expect(pickupSound('crystal')).toBe('crystal');
    expect(pickupSound('shield')).toBe('shieldGot');
    expect(pickupSound('slow')).toBe('bonus');
    expect(sounds.size).toBe(4);
    expect(pickupSound('unknown')).toBe('eat');
  });

  it('covers every edible item kind with a non-empty sound name', () => {
    const all = [...FRUIT_KINDS, 'sphere', ...SPECIAL_PICKUP_KINDS];
    expect(new Set(all).size).toBe(all.length);
    for (const kind of all) expect(pickupSound(kind)).toMatch(/^[a-zA-Z]+$/);
  });
});
