/**
 * Static level thumbnails built from the real campaign geometry.
 * The same floor cells, typed obstacles, start snake and exit that the live
 * engine uses are drawn once per card; no game loop is started.
 */
import { GRID, THEMES } from '../config/gameConfig.js';
import { levelArena, levelBlockTypes, levelStartSnake } from './levels.js';
import { arenaBounds } from './shapes.js';

const PREVIEW_W = 256;
const DPR_CAP = 2;
const CELL_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const TYPE_COLORS = Object.freeze({
  wall: '#5c6da8',
  crystal: '#c47bff',
  energy: '#45e9ff',
  column: '#a9b7e6',
  island: '#34d39c',
});

const modelCache = new Map();

/** Pure geometry model for tests and renderers. */
export function previewModel(lv) {
  const key = `${lv.id}:${lv.shape}:${JSON.stringify(lv.shapeParams || {})}`;
  if (modelCache.has(key)) return modelCache.get(key);
  const floor = levelArena(lv);
  const blockTypes = levelBlockTypes(lv);
  const obstacles = [];
  for (const [cellKey, type] of blockTypes) {
    if (type === 'void') continue;
    const [x, y] = cellKey.split(',').map(Number);
    obstacles.push({ x, y, type });
  }
  const model = {
    id: lv.id,
    bounds: arenaBounds(floor),
    floor: [...floor],
    obstacles,
    start: levelStartSnake(lv),
    exit: { x: lv.exit[0], y: lv.exit[1] },
    theme: THEMES[lv.theme] || THEMES.nebula,
    themeName: lv.theme,
    shape: lv.shape,
  };
  modelCache.set(key, model);
  return model;
}

export function previewCellRect(model) {
  // Frame the full 32x21 logic grid so every map keeps its true proportions.
  const cell = Math.min((PREVIEW_W - 12) / GRID.cols, (PREVIEW_W * (GRID.rows / GRID.cols) - 8) / GRID.rows);
  return { cell, ox: (PREVIEW_W - cell * GRID.cols) / 2, oy: (PREVIEW_W * (GRID.rows / GRID.cols) - cell * GRID.rows) / 2 };
}

export function drawLevelPreview(canvas, lv, { dpr = 1 } = {}) {
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return null;
  const model = previewModel(lv);
  const logicalW = PREVIEW_W;
  const logicalH = Math.round(PREVIEW_W * (GRID.rows / GRID.cols));
  const scale = Math.max(1, Math.min(DPR_CAP, Number(dpr) || 1));
  canvas.width = Math.round(logicalW * scale);
  canvas.height = Math.round(logicalH * scale);
  if (typeof ctx.setTransform === 'function') ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const floor = new Set(model.floor);
  const { cell, ox, oy } = previewCellRect(model);
  const px = (gx) => ox + gx * cell;
  const py = (gy) => oy + gy * cell;

  const bg = ctx.createLinearGradient(0, 0, 0, logicalH);
  bg.addColorStop(0, '#080d22');
  bg.addColorStop(1, '#03050f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Playable floor cells.
  for (const k of model.floor) {
    const [gx, gy] = k.split(',').map(Number);
    ctx.fillStyle = (gx + gy) % 2 === 0 ? model.theme.floor : model.theme.floorAlt;
    ctx.fillRect(px(gx), py(gy), cell + 0.35, cell + 0.35);
  }

  // Glowing outline where the floor touches void or the grid edge.
  ctx.save();
  ctx.strokeStyle = model.theme.edge;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (const k of model.floor) {
    const [gx, gy] = k.split(',').map(Number);
    for (const [dx, dy] of CELL_DIRS) {
      if (floor.has(`${gx + dx},${gy + dy}`)) continue;
      if (dx === 1) { ctx.moveTo(px(gx + 1), py(gy)); ctx.lineTo(px(gx + 1), py(gy + 1)); }
      else if (dx === -1) { ctx.moveTo(px(gx), py(gy)); ctx.lineTo(px(gx), py(gy + 1)); }
      else if (dy === 1) { ctx.moveTo(px(gx), py(gy + 1)); ctx.lineTo(px(gx + 1), py(gy + 1)); }
      else { ctx.moveTo(px(gx), py(gy)); ctx.lineTo(px(gx + 1), py(gy)); }
    }
  }
  ctx.stroke();
  ctx.restore();

  // Typed obstacles in their real cells with type-specific colours.
  for (const ob of model.obstacles) {
    const inset = ob.type === 'column' || ob.type === 'island' ? cell * 0.1 : cell * 0.04;
    ctx.fillStyle = TYPE_COLORS[ob.type] || '#9b8cff';
    ctx.globalAlpha = ob.type === 'energy' ? 0.86 : 0.95;
    ctx.fillRect(px(ob.x) + inset, py(ob.y) + inset, cell - inset * 2, cell - inset * 2);
  }
  ctx.globalAlpha = 1;

  // Start snake (head first) and the exit tunnel marker.
  for (let i = model.start.length - 1; i >= 0; i -= 1) {
    const [gx, gy] = model.start[i];
    ctx.fillStyle = i === 0 ? '#3ff2e0' : '#2fe8c8';
    ctx.globalAlpha = i === 0 ? 1 : 0.78;
    ctx.beginPath();
    ctx.arc(px(gx) + cell / 2, py(gy) + cell / 2, Math.max(1.2, cell * (i === 0 ? 0.3 : 0.22)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#8ff6ff';
  ctx.lineWidth = Math.max(1.2, cell * 0.16);
  ctx.beginPath();
  ctx.arc(px(model.exit.x) + cell / 2, py(model.exit.y) + cell / 2, Math.max(1.6, cell * 0.36), 0, Math.PI * 2);
  ctx.stroke();

  return model;
}
