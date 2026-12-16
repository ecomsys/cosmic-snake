import { describe, it, expect } from 'vitest';
import { stepIndex, spatialNext, pickTopContext, CONTEXT_ORDER } from '../../src/ui/nav.js';

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

describe('keyboard navigation helpers', () => {
  it('wraps linear selection in both directions', () => {
    expect(stepIndex(0, 4, 1)).toBe(1);
    expect(stepIndex(3, 4, 1)).toBe(0);
    expect(stepIndex(0, 4, -1)).toBe(3);
    expect(stepIndex(-1, 4, 1)).toBe(1);
    expect(stepIndex(0, 0, 1)).toBe(-1);
  });

  it('moves horizontally between mode buttons and stops at the edge', () => {
    const rects = [
      rect(500, 200, 140, 42), // Arcade
      rect(646, 200, 140, 42), // Classic
      rect(430, 270, 200, 50), // Start
    ];
    expect(spatialNext(rects, 0, 'right')).toBe(1);
    expect(spatialNext(rects, 1, 'left')).toBe(0);
    expect(spatialNext(rects, 1, 'right')).toBe(-1);
    expect(spatialNext(rects, 0, 'down')).toBe(2);
  });

  it('moves through a card grid by row and column', () => {
    const rects = [];
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        rects.push(rect(40 + col * 220, 100 + row * 190, 200, 170));
      }
    }
    expect(spatialNext(rects, 0, 'right')).toBe(1);
    expect(spatialNext(rects, 0, 'down')).toBe(4);
    expect(spatialNext(rects, 6, 'up')).toBe(2);
    expect(spatialNext(rects, 9, 'left')).toBe(8);
    // A Back button below the grid is reachable from the bottom row.
    const withBack = [...rects, rect(520, 900, 180, 44)];
    expect(spatialNext(withBack, 8, 'down')).toBe(12);
    expect(spatialNext(withBack, 12, 'up')).toBeGreaterThan(0);
  });

  it('returns -1 or the first item for edge cases', () => {
    expect(spatialNext([], 0, 'down')).toBe(-1);
    expect(spatialNext([rect(0, 0, 10, 10)], -1, 'down')).toBe(0);
    expect(spatialNext([rect(0, 0, 10, 10), rect(20, 0, 10, 10)], 0, 'left')).toBe(-1);
    expect(spatialNext([rect(0, 0, 10, 10), rect(0, 20, 10, 10)], 0, 'sideways')).toBe(-1);
  });

  it('picks only the topmost modal context', () => {
    expect(CONTEXT_ORDER[0]).toBe('update-dialog');
    expect(pickTopContext(['screen-menu', 'pause-overlay', 'settings-overlay'])).toBe('settings-overlay');
    expect(pickTopContext(['pause-overlay', 'quit-confirm'])).toBe('quit-confirm');
    expect(pickTopContext(['screen-menu', 'pause-overlay'])).toBe('pause-overlay');
    expect(pickTopContext(['victory-overlay', 'levels-overlay'])).toBe('levels-overlay');
    expect(pickTopContext(['screen-menu'])).toBe('screen-menu');
    expect(pickTopContext([])).toBeNull();
  });
});
