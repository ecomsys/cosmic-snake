import { describe, it, expect } from 'vitest';
import { LEVELS, levelArena, levelBlockTypes, levelStartSnake } from '../../src/campaign/levels.js';
import { previewModel, drawLevelPreview, previewCellRect } from '../../src/campaign/preview.js';

function fakeCanvas() {
  const ops = { fillRect: 0, stroke: 0, arc: 0, fill: 0 };
  const grad = { addColorStop() {} };
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    setTransform() {}, save() {}, restore() {},
    createLinearGradient() { return grad; },
    fillRect() { ops.fillRect += 1; },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    arc() { ops.arc += 1; }, fill() { ops.fill += 1; }, stroke() { ops.stroke += 1; },
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  return { canvas, ops };
}

describe('level previews from real geometry', () => {
  it('uses every real floor cell, typed obstacle and the real start/exit for all 20 maps', () => {
    for (const lv of LEVELS) {
      const model = previewModel(lv);
      const floor = levelArena(lv);
      const blocks = levelBlockTypes(lv);
      expect(model.floor.length, `L${lv.id} floor`).toBe(floor.size);
      const typed = [...blocks.entries()].filter(([, type]) => type !== 'void');
      expect(model.obstacles.length, `L${lv.id} obstacles`).toBe(typed.length);
      for (const ob of model.obstacles) {
        expect(blocks.get(`${ob.x},${ob.y}`), `L${lv.id} ${ob.x},${ob.y}`).toBe(ob.type);
      }
      expect(model.exit).toEqual({ x: lv.exit[0], y: lv.exit[1] });
      expect(model.start).toEqual(levelStartSnake(lv));
      expect(model.theme.edge).toBeTruthy();
      expect(model.bounds.minX).toBeLessThanOrEqual(model.exit.x);
      expect(model.bounds.maxX).toBeGreaterThanOrEqual(model.exit.x);
    }
  });

  it('has 20 distinct preview signatures and keeps true 32x21 proportions', () => {
    const sigs = LEVELS.map(lv => {
      const m = previewModel(lv);
      return `${m.shape}|${m.floor.slice().sort().join('|')}|${m.obstacles.map(o => `${o.x},${o.y},${o.type}`).sort().join('|')}`;
    });
    expect(new Set(sigs).size).toBe(20);
    const { cell, ox, oy } = previewCellRect(previewModel(LEVELS[0]));
    expect(cell).toBeGreaterThan(2);
    expect(ox).toBeGreaterThanOrEqual(2);
    expect(oy).toBeGreaterThanOrEqual(2);
    // Cell size is uniform, so the map is never distorted.
    expect(cell * 32).toBeLessThanOrEqual(256);
    expect(cell * 21).toBeLessThanOrEqual(256 * (21 / 32));
  });

  it('draws every thumbnail once with floor cells, obstacles, contour and start/exit marks', () => {
    for (const lv of LEVELS) {
      const { canvas, ops } = fakeCanvas();
      const model = drawLevelPreview(canvas, lv, { dpr: 1.5 });
      expect(model, `L${lv.id}`).toBeTruthy();
      expect(canvas.width).toBe(384);
      expect(canvas.height).toBe(252);
      expect(ops.fillRect).toBeGreaterThanOrEqual(model.floor.length + model.obstacles.length + 1);
      expect(ops.stroke).toBeGreaterThan(0);
      expect(ops.arc).toBeGreaterThanOrEqual(model.start.length + 1);
      expect(ops.fill).toBeGreaterThanOrEqual(model.start.length);
    }
  });

  it('gracefully returns null when a canvas has no 2D context', () => {
    const canvas = { getContext: () => null };
    expect(drawLevelPreview(canvas, LEVELS[0])).toBeNull();
    expect(drawLevelPreview(null, LEVELS[0])).toBeNull();
  });
});
