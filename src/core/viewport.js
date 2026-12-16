/**
 * Pure viewport math: fits an arena bounding box into the available canvas
 * area, keeps aspect ratio and centres the arena. Small arenas get larger
 * cells (up to maxCell); large arenas shrink to fit. minCell is a comfort
 * target: if the arena cannot fit at minCell, the fit scale is used so the
 * whole arena always remains visible.
 */
import { GRID } from '../config/gameConfig.js';

export const VIEW_DEFAULTS = Object.freeze({
  maxCell: 46,
  minCell: 20,
  padding: 14,
});

export const FULL_BOUNDS = Object.freeze({
  minX: 0, minY: 0, maxX: GRID.cols - 1, maxY: GRID.rows - 1,
  cols: GRID.cols, rows: GRID.rows,
});

export function computeViewport({
  width, height, bounds = null, maxCell = VIEW_DEFAULTS.maxCell,
  minCell = VIEW_DEFAULTS.minCell, padding = VIEW_DEFAULTS.padding,
}) {
  const b = bounds || FULL_BOUNDS;
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const availW = Math.max(1, w - padding * 2);
  const availH = Math.max(1, h - padding * 2);
  const cols = Math.max(1, b.cols ?? (b.maxX - b.minX + 1));
  const rows = Math.max(1, b.rows ?? (b.maxY - b.minY + 1));
  const fit = Math.min(availW / cols, availH / rows);
  let cell = Math.min(maxCell, fit);
  if (cell < minCell) cell = fit; // never crop the arena to satisfy the comfort floor
  cell = Math.max(4, cell);
  const arenaW = cols * cell;
  const arenaH = rows * cell;
  const ox = (w - arenaW) / 2 - b.minX * cell;
  const oy = (h - arenaH) / 2 - b.minY * cell;
  return {
    cell, ox, oy, width: w, height: h, bounds: b, cols, rows, arenaW, arenaH,
    scaleMode: cell >= maxCell ? 'max' : (cell <= fit + 1e-6 && fit < minCell ? 'fit-min' : 'fit'),
  };
}

export function cellToScreen(view, x, y) {
  return [view.ox + (x + 0.5) * view.cell, view.oy + (y + 0.5) * view.cell];
}

export function screenToCell(view, px, py) {
  return [Math.floor((px - view.ox) / view.cell), Math.floor((py - view.oy) / view.cell)];
}
