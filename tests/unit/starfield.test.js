import { describe, it, expect } from 'vitest';
import { Starfield, STARFIELD_DEFAULTS } from '../../src/core/Starfield.js';

function fakeEnv({ reduced = false } = {}) {
  let rafCallback = null;
  let scheduled = 0;
  let cancelled = 0;
  const winListeners = new Map();
  const docListeners = new Map();
  const ops = { fillRect: 0, arc: 0, gradients: 0 };
  const grad = { addColorStop() {} };
  const ctx = {
    fillStyle: '', globalAlpha: 1,
    setTransform() {}, clearRect() {},
    createLinearGradient() { ops.gradients += 1; return grad; },
    createRadialGradient() { ops.gradients += 1; return grad; },
    fillRect() { ops.fillRect += 1; },
    beginPath() {}, arc() { ops.arc += 1; }, fill() { ops.fill += 1; },
  };
  const canvas = { width: 0, height: 0, clientWidth: 1280, clientHeight: 800, getContext: () => ctx };
  const media = {
    matches: reduced,
    addEventListener(type, fn) { if (type === 'change') media.onChange = fn; },
    removeEventListener() { media.onChange = null; },
  };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => media,
    addEventListener(type, fn) { winListeners.set(type, fn); },
    removeEventListener(type) { winListeners.delete(type); },
    requestAnimationFrame(cb) { scheduled += 1; rafCallback = cb; return scheduled; },
    cancelAnimationFrame() { cancelled += 1; rafCallback = null; },
  };
  const doc = {
    hidden: false,
    addEventListener(type, fn) { docListeners.set(type, fn); },
    removeEventListener(type) { docListeners.delete(type); },
  };
  return {
    canvas, ctx, win, doc, media, ops,
    frame: (ts) => { const cb = rafCallback; if (cb) cb(ts); },
    get scheduled() { return scheduled; },
    get cancelled() { return cancelled; },
    winListeners, docListeners,
  };
}

describe('animated starfield lifecycle', () => {
  it('uses three depth layers with different sizes, speeds and depths', () => {
    expect(STARFIELD_DEFAULTS.layers).toHaveLength(3);
    expect(STARFIELD_DEFAULTS.layers[0].speed).toBeLessThan(STARFIELD_DEFAULTS.layers[2].speed);
    expect(STARFIELD_DEFAULTS.layers[0].maxR).toBeLessThan(STARFIELD_DEFAULTS.layers[2].maxR);
    const env = fakeEnv();
    const sf = new Starfield(env.canvas, { win: env.win, doc: env.doc });
    const depths = new Set(sf.stars.map(s => s.depth));
    expect(depths.size).toBe(3);
    expect(sf.stars.length).toBeGreaterThan(120);
  });

  it('runs one requestAnimationFrame loop and stops it cleanly', () => {
    const env = fakeEnv();
    const sf = new Starfield(env.canvas, { win: env.win, doc: env.doc });
    sf.start();
    sf.start(); // no duplicate loops
    expect(sf.running).toBe(true);
    expect(env.scheduled).toBe(1);
    const before = sf.stars.map(s => ({ x: s.x, y: s.y }));
    env.frame(0);
    env.frame(16);
    expect(sf.running).toBe(true);
    expect(sf.frameCount).toBe(2);
    expect(sf.stars.some((s, i) => s.y !== before[i].y)).toBe(true);
    expect(env.scheduled).toBe(3); // initial + one schedule per frame, no duplicate
    sf.stop();
    expect(sf.running).toBe(false);
    expect(sf.started).toBe(false);
    expect(env.cancelled).toBeGreaterThanOrEqual(1);
  });

  it('stops when the tab is hidden and resumes when it is visible again', () => {
    const env = fakeEnv();
    const sf = new Starfield(env.canvas, { win: env.win, doc: env.doc });
    sf.start();
    env.doc.hidden = true;
    env.docListeners.get('visibilitychange')();
    expect(sf.running).toBe(false);
    env.doc.hidden = false;
    env.docListeners.get('visibilitychange')();
    expect(sf.running).toBe(true);
    sf.stop();
  });

  it('renders a single static frame under prefers-reduced-motion and redraws on resize only', () => {
    const env = fakeEnv({ reduced: true });
    const sf = new Starfield(env.canvas, { win: env.win, doc: env.doc });
    sf.start();
    expect(sf.reducedMotion).toBe(true);
    expect(sf.running).toBe(false);
    expect(env.scheduled).toBe(0);
    expect(sf.frameCount).toBe(1);
    expect(env.ops.fillRect).toBeGreaterThan(1);
    env.winListeners.get('resize')();
    expect(sf.frameCount).toBe(2);
    expect(env.scheduled).toBe(0);
    // Leaving reduced motion starts the loop.
    env.media.onChange({ matches: false });
    expect(sf.running).toBe(true);
    expect(env.scheduled).toBe(1);
    sf.stop();
  });
});
