import { describe, it, expect } from 'vitest';
import { computeViewport, cellToScreen, screenToCell, FULL_BOUNDS, VIEW_DEFAULTS } from '../../src/core/viewport.js';

const roundedL1 = { minX: 4, minY: 2, maxX: 27, maxY: 18, cols: 24, rows: 17 };

function checkFits(view) {
  const { bounds: b } = view;
  const left = view.ox + b.minX * view.cell;
  const top = view.oy + b.minY * view.cell;
  const right = left + view.cols * view.cell;
  const bottom = top + view.rows * view.cell;
  expect(left).toBeGreaterThanOrEqual(-1e-6);
  expect(top).toBeGreaterThanOrEqual(-1e-6);
  expect(right).toBeLessThanOrEqual(view.width + 1e-6);
  expect(bottom).toBeLessThanOrEqual(view.height + 1e-6);
  // Centered in the available area.
  expect(left).toBeCloseTo(view.width - right, 5);
  expect(top).toBeCloseTo(view.height - bottom, 5);
}

describe('adaptive arena viewport', () => {
  it('fits the full 32x21 arena into a wide stage and stays centred', () => {
    const v = computeViewport({ width: 1342, height: 688, bounds: FULL_BOUNDS });
    expect(v.cell).toBeCloseTo((688 - 28) / 21, 5);
    expect(v.cell).toBeLessThan(v.maxCell ?? VIEW_DEFAULTS.maxCell);
    expect(v.arenaW).toBeCloseTo(32 * v.cell, 5);
    expect(v.arenaH).toBeCloseTo(21 * v.cell, 5);
    checkFits(v);
  });

  it('shows a smaller arena with larger cells at the same stage size', () => {
    const full = computeViewport({ width: 1342, height: 688, bounds: FULL_BOUNDS });
    const small = computeViewport({ width: 1342, height: 688, bounds: roundedL1 });
    expect(small.cell).toBeGreaterThan(full.cell);
    expect(small.cell).toBeCloseTo((688 - 28) / 17, 5);
    expect(small.arenaH).toBeLessThanOrEqual(688 - 28 + 1e-6);
    checkFits(small);
  });

  it('never distorts geometry: one cell size for both axes', () => {
    const v = computeViewport({ width: 1000, height: 700, bounds: { minX: 5, minY: 0, maxX: 26, maxY: 20, cols: 22, rows: 21 } });
    expect(v.arenaW / v.cols).toBeCloseTo(v.cell, 9);
    expect(v.arenaH / v.rows).toBeCloseTo(v.cell, 9);
    expect(v.arenaW / v.arenaH).toBeCloseTo(22 / 21, 9);
    checkFits(v);
  });

  it('uses the full available height, not just width', () => {
    const v = computeViewport({ width: 1920, height: 720, bounds: FULL_BOUNDS });
    expect(v.arenaH).toBeCloseTo(720 - 28, 5);
    expect(v.cell).toBeCloseTo((720 - 28) / 21, 5);
  });

  it('stops growing at maxCell on a very large stage and stays centred', () => {
    const v = computeViewport({ width: 3200, height: 2200, bounds: roundedL1 });
    expect(v.cell).toBe(VIEW_DEFAULTS.maxCell);
    expect(v.scaleMode).toBe('max');
    checkFits(v);
    const left = v.ox + roundedL1.minX * v.cell;
    expect(left).toBeCloseTo((3200 - 24 * v.cell) / 2, 5);
  });

  it('keeps the whole arena visible on a tiny stage even below the comfort cell size', () => {
    const v = computeViewport({ width: 500, height: 300, bounds: FULL_BOUNDS, minCell: 20 });
    expect(v.cell).toBeLessThan(20);
    expect(v.cell).toBeGreaterThan(8);
    checkFits(v);
    expect(v.arenaH).toBeCloseTo(300 - 28, 5);
  });

  it('maps grid cells to screen pixels and back', () => {
    const v = computeViewport({ width: 1000, height: 700, bounds: roundedL1 });
    const [cx, cy] = cellToScreen(v, 4, 2);
    expect(cx).toBeCloseTo(v.ox + 4.5 * v.cell, 6);
    expect(cy).toBeCloseTo(v.oy + 2.5 * v.cell, 6);
    expect(screenToCell(v, cx, cy)).toEqual([4, 2]);
    const [ex, ey] = cellToScreen(v, 27, 18);
    expect(screenToCell(v, ex, ey)).toEqual([27, 18]);
  });

  it('gives different scales for different arenas at 1366x768 class stages', () => {
    const width = 1342; const height = 640;
    const a = computeViewport({ width, height, bounds: { minX: 0, minY: 2, maxX: 31, maxY: 18, cols: 32, rows: 17 } }); // arrow
    const b = computeViewport({ width, height, bounds: FULL_BOUNDS });
    expect(a.cell).toBeGreaterThan(b.cell);
  });
});
