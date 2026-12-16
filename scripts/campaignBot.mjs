/**
 * Safety-aware BFS bot used to verify that every campaign level is really
 * beatable on the real SnakeEngine (movement, growth, food spawning, tunnel).
 * Not part of the browser bundle.
 */
import { SnakeEngine, mulberry32 } from '../src/core/SnakeEngine.js';
import { GRID } from '../src/config/gameConfig.js';

const DIRS = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
const key = (x, y) => `${x},${y}`;
const inGrid = (x, y) => x >= 0 && y >= 0 && x < GRID.cols && y < GRID.rows;

function bfsStep(engine, target) {
  const [hx, hy] = engine.snake[0];
  const tailFree = engine.pendingGrowth === 0;
  const blocked = new Set();
  const limit = tailFree ? engine.snake.length - 1 : engine.snake.length;
  for (let i = 0; i < limit; i += 1) blocked.add(key(engine.snake[i][0], engine.snake[i][1]));
  for (const k of engine.obstacles) blocked.add(k);
  blocked.delete(key(hx, hy));
  const tKey = key(target[0], target[1]);
  const startKey = key(hx, hy);
  if (tKey === startKey || blocked.has(tKey)) return null;

  const prev = new Map();
  const firstDir = new Map();
  const q = [startKey];
  prev.set(startKey, null);
  for (let qi = 0; qi < q.length; qi += 1) {
    const cur = q[qi];
    const [cx, cy] = cur.split(',').map(Number);
    for (const [dir, [dx, dy]] of Object.entries(DIRS)) {
      if (cur === startKey && dir === OPPOSITE[engine.direction]) continue;
      const nx = cx + dx; const ny = cy + dy;
      if (!inGrid(nx, ny)) continue;
      const nk = key(nx, ny);
      if (prev.has(nk) || blocked.has(nk)) continue;
      prev.set(nk, cur);
      firstDir.set(nk, cur === startKey ? dir : firstDir.get(cur));
      if (nk === tKey) {
        let step = nk;
        while (prev.get(step) !== startKey) step = prev.get(step);
        return firstDir.get(step);
      }
      q.push(nk);
    }
  }
  return null;
}

function floodCount(engine, sx, sy, blocked) {
  const start = key(sx, sy);
  const seen = new Set([start]);
  const q = [start];
  for (let i = 0; i < q.length; i += 1) {
    const [cx, cy] = q[i].split(',').map(Number);
    for (const [dx, dy] of Object.values(DIRS)) {
      const nx = cx + dx; const ny = cy + dy;
      if (!inGrid(nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k) || blocked.has(k) || engine.obstacles.has(k)) continue;
      seen.add(k); q.push(k);
    }
  }
  return seen;
}

/**
 * Evaluates every legal first move with a one-step lookahead:
 * - free cells reachable after the move,
 * - whether the head can still reach its own tail (classic survival check).
 */
function candidateMoves(engine) {
  const [hx, hy] = engine.snake[0];
  const snake = engine.snake;
  const willGrow = engine.pendingGrowth > 0;
  const out = [];
  for (const [dir, [dx, dy]] of Object.entries(DIRS)) {
    if (dir === OPPOSITE[engine.direction]) continue;
    const nx = hx + dx; const ny = hy + dy;
    if (!inGrid(nx, ny) || engine.obstacles.has(key(nx, ny))) continue;
    const bodyAfter = willGrow ? snake.slice() : snake.slice(0, -1);
    if (bodyAfter.some(([x, y]) => x === nx && y === ny)) continue;
    const newBody = [[nx, ny], ...bodyAfter];
    const blocked = new Set(newBody.map(([x, y]) => key(x, y)));
    blocked.delete(key(nx, ny));
    const space = floodCount(engine, nx, ny, blocked).size;
    const tail = newBody[newBody.length - 1];
    const tailBlocked = new Set(blocked);
    tailBlocked.delete(key(tail[0], tail[1]));
    const reachableTail = floodCount(engine, nx, ny, tailBlocked).has(key(tail[0], tail[1]));
    out.push({ dir, space, reachableTail, len: newBody.length });
  }
  return out;
}

export function chooseDir(engine, target) {
  const cands = candidateMoves(engine);
  if (!cands.length) return null;
  const pathDir = target ? bfsStep(engine, target) : null;
  const safe = cands.filter(c => c.reachableTail && c.space >= c.len + 2);
  const targetCand = pathDir ? cands.find(c => c.dir === pathDir) : null;
  // Follow the target path only when it also keeps the tail reachable;
  // otherwise the growing snake can seal itself inside a narrow arm.
  if (targetCand && targetCand.reachableTail && targetCand.space >= targetCand.len + 2) return targetCand.dir;
  if (safe.length) {
    safe.sort((a, b) => {
      if (b.space !== a.space) return b.space - a.space;
      if (!target) return 0;
      const da = Math.abs(engine.snake[0][0] + DIRS[a.dir][0] - target[0]) + Math.abs(engine.snake[0][1] + DIRS[a.dir][1] - target[1]);
      const db = Math.abs(engine.snake[0][0] + DIRS[b.dir][0] - target[0]) + Math.abs(engine.snake[0][1] + DIRS[b.dir][1] - target[1]);
      return da - db;
    });
    return safe[0].dir;
  }
  cands.sort((a, b) => b.space - a.space);
  return cands[0].dir;
}

/** Plays one level with the real engine and returns the outcome. */
export function playLevel(level, { seed = 12345, maxSteps = 9000 } = {}) {
  const engine = new SnakeEngine({ mode: 'arcade', level, rng: mulberry32(seed + level.id) });
  let steps = 0;
  while (!engine.won && engine.alive && steps < maxSteps) {
    const target = engine.exitOpen
      ? [engine.exit.x, engine.exit.y]
      : (engine.food ? [engine.food.x, engine.food.y] : null);
    const dir = chooseDir(engine, target);
    if (!dir) break;
    engine.queueDirection(dir);
    engine.step(0.3);
    engine.drainEvents();
    steps += 1;
  }
  return {
    id: level.id, shape: level.shape, won: engine.won, alive: engine.alive,
    steps, fruitsEaten: engine.fruitsEaten, fruitsTarget: engine.fruitsTarget,
    fruits: `${engine.fruitsEaten}/${engine.fruitsTarget}`, cause: engine.causeOfDeath,
  };
}
