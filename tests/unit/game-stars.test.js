import { describe, it, expect } from 'vitest';
import { starScreenState } from '../../src/core/GameRenderer.js';

describe('live in-game starfield math', () => {
  const star = {
    x: 0.5, y: 0.5, driftY: 0.01, driftX: 0.002, sway: 0.004,
    twinkle: 1.2, phase: 0, r: 1.4, a: 0.6,
  };

  it('moves slowly and twinkles without abrupt jumps', () => {
    const a = starScreenState(star, 0, 800, 600);
    const b = starScreenState(star, 0.5, 800, 600);
    expect(b.y).toBeGreaterThan(a.y);
    expect(b.y - a.y).toBeCloseTo(3, 5); // 0.01 * 0.5 s * 600 px
    expect(Math.abs(b.x - a.x)).toBeGreaterThan(0);
    expect(b.alpha).not.toBe(a.alpha);
    for (let t = 0; t < 20; t += 0.25) {
      const s = starScreenState(star, t, 800, 600);
      expect(s.alpha).toBeGreaterThanOrEqual(star.a * 0.44 - 1e-9);
      expect(s.alpha).toBeLessThanOrEqual(star.a + 1e-9);
    }
  });

  it('wraps forever inside the canvas and scales with the viewport', () => {
    const wrapped = starScreenState(star, 1000, 800, 600);
    expect(wrapped.x).toBeGreaterThanOrEqual(0);
    expect(wrapped.x).toBeLessThan(800);
    expect(wrapped.y).toBeGreaterThanOrEqual(0);
    expect(wrapped.y).toBeLessThan(600);
    const small = starScreenState(star, 0, 400, 300);
    const large = starScreenState(star, 0, 800, 600);
    expect(large.x).toBeCloseTo(small.x * 2, 6);
    expect(large.y).toBeCloseTo(small.y * 2, 6);
  });

  it('gives larger near stars a soft glow radius', () => {
    const s = starScreenState(star, 0, 800, 600);
    expect(s.glowR).toBeGreaterThan(s.coreR * 2);
    const near = starScreenState({ ...star, r: 1.6 }, 0, 800, 600);
    const far = starScreenState({ ...star, r: 0.5 }, 0, 800, 600);
    expect(near.glowR).toBeGreaterThan(far.glowR);
  });
});
