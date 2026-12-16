/**
 * Static geometry validation for campaign levels.
 * Checks shapes, typed obstacles, start snake placement, exit placement,
 * safe first step, reachable playable area and smooth speed progression.
 * All reachability percentages are relative to the playable arena floor,
 * because shaped arenas are smaller than the 32x21 logic grid.
 */
import { GRID, OBSTACLE_TYPES } from '../config/gameConfig.js';
import { LEVELS, levelArena, levelBlockTypes, levelStartSnake } from './levels.js';
import { arenaBounds, SHAPES } from './shapes.js';

const key = (x, y) => `${x},${y}`;
const VALID_TYPES = new Set(OBSTACLE_TYPES);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function reachableCount(blocked, startKey) {
  if (blocked.has(startKey)) return 0;
  const seen = new Set([startKey]);
  const q = [startKey];
  for (let head = 0; head < q.length; head += 1) {
    const [cx, cy] = q[head].split(',').map(Number);
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx; const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GRID.cols || ny >= GRID.rows) continue;
      const k = key(nx, ny);
      if (seen.has(k) || blocked.has(k)) continue;
      seen.add(k); q.push(k);
    }
  }
  return seen.size;
}

export function validateLevel(lv) {
  const errors = [];
  if (!lv.shape || !SHAPES[lv.shape]) {
    errors.push(`unknown arena shape ${lv.shape}`);
    return errors;
  }
  const floor = levelArena(lv);
  const blocked = new Set(levelBlockTypes(lv).keys());
  const snake = levelStartSnake(lv);
  const [ex, ey] = lv.exit;
  if (snake.length !== lv.startLength) errors.push('length mismatch');

  // Typed obstacle checks: inside the arena and using known types.
  for (const [x, y, w, h, type] of lv.obstacles) {
    if (!VALID_TYPES.has(type)) errors.push(`unknown obstacle type ${type}`);
    if (w < 1 || h < 1) errors.push('empty obstacle rectangle');
    for (let yy = y; yy < y + h; yy += 1) {
      for (let xx = x; xx < x + w; xx += 1) {
        if (xx < 0 || yy < 0 || xx >= GRID.cols || yy >= GRID.rows || !floor.has(key(xx, yy))) {
          errors.push(`obstacle ${type} outside arena at ${xx},${yy}`);
        }
      }
    }
  }

  const seen = new Set();
  for (const [x, y] of snake) {
    if (x < 0 || y < 0 || x >= GRID.cols || y >= GRID.rows) errors.push(`snake outside grid at ${x},${y}`);
    else if (!floor.has(key(x, y))) errors.push(`snake on void at ${x},${y}`);
    if (blocked.has(key(x, y))) errors.push(`snake in obstacle at ${x},${y}`);
    if (x === ex && y === ey) errors.push('snake starts on exit');
    if (seen.has(key(x, y))) errors.push(`snake self overlap at ${x},${y}`);
    seen.add(key(x, y));
  }
  if (ex < 0 || ey < 0 || ex >= GRID.cols || ey >= GRID.rows || !floor.has(key(ex, ey))) errors.push('exit outside arena');
  if (blocked.has(key(ex, ey))) errors.push('exit inside obstacle');

  // One safe first step forward (starts move right).
  const [hx, hy] = snake[0];
  const ahead = key(hx + 1, hy);
  if (hx + 1 >= GRID.cols || blocked.has(ahead)) errors.push('no safe first step');

  // Remaining free floor space after growth to the target length (+10 slack).
  const freeTotal = floor.size - lv.obstacles.reduce((sum, [x, y, w, h]) => {
    // Count only cells that are actually on the arena floor.
    let n = 0;
    for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) if (floor.has(key(xx, yy))) n += 1;
    return sum + n;
  }, 0);
  const finalLength = lv.startLength + lv.fruits + 6;
  if (freeTotal < finalLength * 2) errors.push(`free space ${freeTotal} too small for final length ${finalLength}`);

  // Reachable floor from the head, with the body and typed obstacles blocked.
  const bodyBlocked = new Set(blocked);
  for (const [x, y] of snake) bodyBlocked.add(key(x, y));
  bodyBlocked.delete(key(hx, hy));
  const reach = reachableCount(bodyBlocked, key(hx, hy));
  const required = Math.floor(floor.size * 0.45);
  if (reach < required) errors.push(`reachable ${reach} below 45% of arena (${required})`);
  if (reach < finalLength + 20) errors.push('reachable area too small for final length');
  if (!dynamicReachable(lv, snake, key(ex, ey))) errors.push('exit not reachable at start');

  // Room for a horizontal start of this length.
  const bounds = arenaBounds(floor);
  if (!Number.isFinite(bounds.minX)) errors.push('empty arena');
  return errors;
}

export function validateCampaign(levels = LEVELS) {
  const errors = [];
  if (levels.length !== 20) errors.push(`expected 20 levels, got ${levels.length}`);
  let prevSpeed = 0;
  let prevMax = 0;
  const shapes = new Set();
  const fingerprints = new Set();
  levels.forEach((lv, i) => {
    for (const err of validateLevel(lv)) errors.push(`L${lv.id}: ${err}`);
    if (lv.startSpeed < prevSpeed) errors.push(`L${lv.id}: start speed decreased ${lv.startSpeed} < ${prevSpeed}`);
    if (i > 0 && lv.startSpeed > prevSpeed + 1.0) errors.push(`L${lv.id}: start speed jump ${lv.startSpeed - prevSpeed} > 1.0`);
    if (lv.maxSpeed < lv.startSpeed) errors.push(`L${lv.id}: max below start`);
    if (lv.maxSpeed > prevMax + 1.0 && i > 0) errors.push(`L${lv.id}: max speed jump > 1.0`);
    if (lv.fruits < 4) errors.push(`L${lv.id}: too few fruits`);
    if (lv.startSpeed > 17 || lv.maxSpeed > 17) errors.push(`L${lv.id}: speed above cap 17`);
    shapes.add(lv.shape);
    // Fingerprint = shape + sorted obstacle geometry, so two levels cannot
    // repeat the same arena even with different speeds or themes.
    const obs = lv.obstacles.map(r => r.slice(0, 4).join(':')).sort().join(';');
    const fp = `${lv.shape}|${lv.start.x},${lv.start.y}|${lv.exit.join(',')}|${obs}`;
    if (fingerprints.has(fp)) errors.push(`L${lv.id}: duplicate arena configuration`);
    fingerprints.add(fp);
    prevSpeed = lv.startSpeed; prevMax = lv.maxSpeed;
  });
  if (shapes.size < 20) errors.push(`expected 20 distinct arena shapes, got ${shapes.size}`);
  return errors;
}

/**
 * Dynamic reachability helper: flood fill where the body blocks cells except
 * the moving tail (last 30% of segments). Used by tests and map validation.
 */
export function dynamicReachable(lv, snakeCells, targetKey) {
  const blocked = new Set(levelBlockTypes(lv).keys());
  const movingTail = Math.floor(snakeCells.length * 0.3);
  const body = snakeCells.slice(0, Math.max(1, snakeCells.length - movingTail));
  for (const [x, y] of body) blocked.add(key(x, y));
  const headKey = key(...snakeCells[0]);
  blocked.delete(headKey);
  if (targetKey === headKey) return true;
  const seen = new Set([headKey]);
  const q = [headKey];
  for (let head = 0; head < q.length; head += 1) {
    const [cx, cy] = q[head].split(',').map(Number);
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx; const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GRID.cols || ny >= GRID.rows) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      if (blocked.has(k) && k !== targetKey) continue;
      if (k === targetKey) return true;
      seen.add(k); q.push(k);
    }
  }
  return false;
}
