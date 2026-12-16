import { describe, it, expect } from 'vitest';
import { SnakeEngine, mulberry32 } from '../../src/core/SnakeEngine.js';
import { GRID } from '../../src/config/gameConfig.js';

function engine(mode = 'classic', seed = 42) {
  return new SnakeEngine({ mode, rng: mulberry32(seed) });
}

describe('SnakeEngine movement', () => {
  it('starts length 5 moving right', () => {
    const e = engine();
    expect(e.snake).toHaveLength(5);
    expect(e.direction).toBe('right');
    const hx = e.snake[0][0];
    e.step(0.14);
    expect(e.snake[0][0]).toBe(hx + 1);
  });

  it('rejects 180 degree turn', () => {
    const e = engine();
    expect(e.queueDirection('left')).toBe(false);
    e.step(0.14);
    expect(e.direction).toBe('right');
  });

  it('queues up to two turns and applies one per step', () => {
    const e = engine();
    expect(e.queueDirection('up')).toBe(true);
    expect(e.queueDirection('left')).toBe(true);
    expect(e.queueDirection('down')).toBe(false);
    e.step(0.14);
    expect(e.direction).toBe('up');
    e.step(0.14);
    expect(e.direction).toBe('left');
  });

  it('does not allow double-turn reversal within one step', () => {
    const e = engine();
    e.queueDirection('up'); e.queueDirection('down');
    e.step(0.14);
    expect(e.direction).toBe('up');
    e.step(0.14);
    expect(e.direction).not.toBe('down');
  });

  it('grows after eating sphere and scores 10', () => {
    const e = engine();
    const [hx, hy] = e.snake[0];
    e.food = { x: hx + 1, y: hy, kind: 'sphere' };
    e.step(0.14);
    expect(e.score).toBe(10);
    expect(e.spheresEaten).toBe(1);
    e.step(0.14);
    expect(e.snake).toHaveLength(6);
  });

  it('speed grows with spheres eaten', () => {
    const e = engine();
    const s0 = e.currentSpeedCellsPerSecond();
    e.spheresEaten = 10;
    expect(e.currentSpeedCellsPerSecond()).toBeGreaterThan(s0);
    e.spheresEaten = 1000;
    expect(e.currentSpeedCellsPerSecond()).toBeLessThanOrEqual(15);
  });
});

describe('collisions', () => {
  it('dies on wall', () => {
    const e = engine();
    e.snake = [[GRID.cols - 1, 5], [GRID.cols - 2, 5], [GRID.cols - 3, 5]];
    e.direction = 'right';
    e.step(0.14);
    expect(e.alive).toBe(false);
    expect(e.causeOfDeath).toBe('wall');
  });

  it('dies on self collision', () => {
    const e = engine();
    e.snake = [[5, 5], [4, 5], [4, 6], [5, 6], [6, 6], [6, 5]];
    e.direction = 'down';
    e.pendingGrowth = 0;
    e.step(0.14);
    expect(e.alive).toBe(false);
    expect(e.causeOfDeath).toBe('self');
  });

  it('shield survives one wall hit and turns back, then invulnerable window does not kill instantly', () => {
    const e = engine();
    e.snake = [[GRID.cols - 1, 5], [GRID.cols - 2, 5], [GRID.cols - 3, 5]];
    e.direction = 'right';
    e.shield = true;
    e.step(0.14);
    expect(e.alive).toBe(true);
    expect(e.shield).toBe(false);
    expect(e.direction).toBe('left');
    const ev = e.drainEvents();
    expect(ev.some(x => x.type === 'shieldUsed')).toBe(true);
  });
});

describe('arcade food and bonuses', () => {
  it('crystal gives 30 points', () => {
    const e = engine('arcade');
    const [hx, hy] = e.snake[0];
    e.crystal = { x: hx + 1, y: hy, kind: 'crystal', expiresAt: 999 };
    e.food = { x: 0, y: 0, kind: 'sphere' };
    e.step(0.14);
    expect(e.score).toBe(30);
  });

  it('star core gives 100 points and grows by 2 over steps', () => {
    const e = engine('arcade');
    const [hx, hy] = e.snake[0];
    e.starCore = { x: hx + 1, y: hy, kind: 'starCore', expiresAt: 999 };
    e.food = { x: 0, y: 0, kind: 'sphere' };
    const before = e.snake.length;
    e.step(0.14); e.step(0.14); e.step(0.14);
    expect(e.score).toBe(100);
    expect(e.snake.length).toBe(before + 2);
  });

  it('shield bonus activates shield', () => {
    const e = engine('arcade');
    const [hx, hy] = e.snake[0];
    e.shieldBonus = { x: hx + 1, y: hy, kind: 'shield', expiresAt: 999 };
    e.step(0.14);
    expect(e.shield).toBe(true);
  });

  it('obstacles never spawn on snake or food and stay limited', () => {
    const e = engine('arcade', 7);
    for (let i = 0; i < 30; i += 1) e.tryAddObstacle();
    const max = Math.floor(GRID.cols * GRID.rows * 0.14);
    expect(e.obstacles.size).toBeLessThanOrEqual(max);
    const snakeKeys = new Set(e.snake.map(([x, y]) => `${x},${y}`));
    for (const key of e.obstacles) expect(snakeKeys.has(key)).toBe(false);
    if (e.food) expect(e.obstacles.has(`${e.food.x},${e.food.y}`)).toBe(false);
  });

  it('classic mode spawns no obstacles', () => {
    const e = engine('classic');
    expect(e.tryAddObstacle()).toBe(false);
    expect(e.obstacles.size).toBe(0);
  });
});
