import { describe, it, expect } from 'vitest';
import { MOBILE_BREAKPOINT, isMobileWidth, drawMobileArt } from '../../src/ui/mobileShowcase.js';

function fakeCanvas() {
  const ops = { fillText: [], arc: 0, fill: 0, stroke: 0, fills: 0, gradients: 0 };
  const grad = { addColorStop() {} };
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, lineCap: '', lineJoin: '', shadowColor: '', shadowBlur: 0, font: '', textAlign: '', textBaseline: '',
    save() {}, restore() {}, translate() {}, rotate() {}, clearRect() { ops.clears = (ops.clears || 0) + 1; },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    arc() { ops.arc += 1; }, ellipse() {}, setLineDash() {}, stroke() { ops.stroke += 1; }, fill() { ops.fill += 1; }, fillRect() { ops.fills += 1; },
    createRadialGradient() { ops.gradients += 1; return grad; }, createLinearGradient() { ops.gradients += 1; return grad; },
    fillText(t) { ops.fillText.push(t); },
  };
  return { canvas: { width: 680, height: 340, getContext: () => ctx }, ops };
}

describe('mobile presentation helpers', () => {
  it('switches to the presentation screen below 768 px and keeps 768 px on the desktop game', () => {
    expect(MOBILE_BREAKPOINT).toBe(768);
    expect(isMobileWidth(320)).toBe(true);
    expect(isMobileWidth(375)).toBe(true);
    expect(isMobileWidth(767)).toBe(true);
    expect(isMobileWidth(767.5)).toBe(true);
    expect(isMobileWidth(768)).toBe(false);
    expect(isMobileWidth(1024)).toBe(false);
    expect(isMobileWidth(1920)).toBe(false);
    expect(isMobileWidth(undefined)).toBe(false);
  });

  it('draws the thematic game illustration with stars, snake and prizes', () => {
    const { canvas, ops } = fakeCanvas();
    expect(drawMobileArt(canvas)).toBe(true);
    expect(ops.clears).toBe(1);
    expect(ops.gradients).toBeGreaterThanOrEqual(3);
    expect(ops.arc).toBeGreaterThan(40);
    expect(ops.fill).toBeGreaterThan(40);
    expect(ops.stroke).toBeGreaterThanOrEqual(5);
    expect(ops.fillText).toContain('+100');
  });

  it('returns false when a canvas or 2D context is unavailable', () => {
    expect(drawMobileArt(null)).toBe(false);
    expect(drawMobileArt({ getContext: () => null })).toBe(false);
    expect(drawMobileArt({})).toBe(false);
  });
});
