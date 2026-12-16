import { describe, it, expect, beforeEach } from 'vitest';
import { SnakeEngine, mulberry32 } from '../../src/core/SnakeEngine.js';
import { LEVELS, levelById, levelStartSnake, levelObstacleCells } from '../../src/campaign/levels.js';
import { validateCampaign, validateLevel, dynamicReachable } from '../../src/campaign/validate.js';
import { CampaignStore, RecordsStore, CAMPAIGN_KEY } from '../../src/storage/storage.js';
import { GRID } from '../../src/config/gameConfig.js';

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

describe('campaign config', () => {
  it('has exactly 20 levels with sequential ids', () => {
    expect(LEVELS).toHaveLength(20);
    expect(LEVELS.map(l => l.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('every level has start length, speeds, fruit target and reward', () => {
    for (const lv of LEVELS) {
      expect(lv.startLength, `L${lv.id}`).toBeGreaterThanOrEqual(4);
      expect(lv.startSpeed).toBeGreaterThan(0);
      expect(lv.maxSpeed).toBeGreaterThanOrEqual(lv.startSpeed);
      expect(lv.fruits).toBeGreaterThanOrEqual(4);
      expect(lv.reward).toBeGreaterThan(0);
      expect(Array.isArray(lv.fruitKinds) && lv.fruitKinds.length).toBeTruthy();
    }
  });

  it('start lengths grow from 5 to 24', () => {
    expect(LEVELS[0].startLength).toBe(5);
    expect(LEVELS[19].startLength).toBe(24);
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i].startLength).toBeGreaterThan(LEVELS[i - 1].startLength);
    }
  });

  it('speeds grow gradually without jumps over 1.0', () => {
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i].startSpeed).toBeGreaterThanOrEqual(LEVELS[i - 1].startSpeed);
      expect(LEVELS[i].startSpeed - LEVELS[i - 1].startSpeed).toBeLessThanOrEqual(1.0);
      expect(LEVELS[i].maxSpeed - LEVELS[i - 1].maxSpeed).toBeLessThanOrEqual(1.0);
      expect(LEVELS[i].maxSpeed).toBeGreaterThanOrEqual(LEVELS[i - 1].maxSpeed);
    }
    expect(LEVELS[0].startSpeed).toBeLessThan(LEVELS[4].startSpeed);
    expect(LEVELS[4].startSpeed).toBeLessThan(LEVELS[9].startSpeed);
    expect(LEVELS[19].maxSpeed).toBeLessThanOrEqual(17);
  });

  it('all levels pass static geometry validation', () => {
    expect(validateCampaign()).toEqual([]);
    for (const lv of LEVELS) expect(validateLevel(lv), `L${lv.id}`).toEqual([]);
  });

  it('starting snake fits, avoids obstacles and exit, and keeps a safe first step', () => {
    for (const lv of LEVELS) {
      const cells = levelStartSnake(lv);
      const obs = levelObstacleCells(lv);
      const keys = new Set();
      for (const [x, y] of cells) {
        expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(GRID.cols); expect(y).toBeLessThan(GRID.rows);
        expect(obs.has(`${x},${y}`)).toBe(false);
        expect(keys.has(`${x},${y}`)).toBe(false);
        keys.add(`${x},${y}`);
      }
      expect(keys.has(`${lv.exit[0]},${lv.exit[1]}`)).toBe(false);
      const [hx, hy] = cells[0];
      expect(obs.has(`${hx + 1},${hy}`)).toBe(false);
      expect(dynamicReachable(lv, cells, `${lv.exit[0]},${lv.exit[1]}`)).toBe(true);
    }
  });
});

describe('campaign engine', () => {
  it('starts level 1 with configured length and closed tunnel', () => {
    const e = new SnakeEngine({ mode: 'arcade', levelId: 1, rng: mulberry32(1) });
    expect(e.isCampaign).toBe(true);
    expect(e.snake).toHaveLength(levelById(1).startLength);
    expect(e.exitOpen).toBe(false);
    expect(e.fruitsTarget).toBe(5);
    expect(e.currentSpeedCellsPerSecond()).toBeCloseTo(5.0);
  });

  it('opens the tunnel only after the fruit goal is reached', () => {
    const e = new SnakeEngine({ mode: 'arcade', levelId: 1, rng: mulberry32(7) });
    const lv = levelById(1);
    for (let n = 0; n < lv.fruits; n += 1) {
      const [hx, hy] = e.snake[0];
      e.food = { x: hx + 1, y: hy, kind: 'apple' };
      e.direction = 'right';
      e.step(0.1);
      expect(e.alive).toBe(true);
      if (n < lv.fruits - 1) expect(e.exitOpen).toBe(false);
    }
    expect(e.fruitsEaten).toBe(lv.fruits);
    expect(e.exitOpen).toBe(true);
    expect(e.food).toBe(null);
    expect(e.drainEvents().some(ev => ev.type === 'exitOpen')).toBe(true);
  });

  it('entering the open tunnel completes the level once with the reward', () => {
    const e = new SnakeEngine({ mode: 'arcade', levelId: 1, rng: mulberry32(3) });
    const lv = levelById(1);
    e.exitOpen = true; e.fruitsEaten = lv.fruits;
    const [ex, ey] = lv.exit;
    // Place the head one cell left of the exit, moving right.
    e.snake = [[ex - 1, ey], [ex - 2, ey], [ex - 3, ey]];
    e.direction = 'right'; e.turnQueue.length = 0; e.food = null;
    const scoreBefore = e.score;
    e.step(0.1);
    expect(e.won).toBe(true);
    expect(e.levelComplete).toBe(true);
    expect(e.score).toBe(scoreBefore + lv.reward);
    e.step(0.1); // no double completion
    expect(e.won).toBe(true);
    const evs = e.drainEvents();
    expect(evs.filter(ev => ev.type === 'levelComplete')).toHaveLength(1);
  });

  it('closed tunnel does not complete the level', () => {
    const e = new SnakeEngine({ mode: 'arcade', levelId: 1, rng: mulberry32(3) });
    const lv = levelById(1);
    const [ex, ey] = lv.exit;
    e.snake = [[ex - 1, ey], [ex - 2, ey], [ex - 3, ey]];
    e.direction = 'right'; e.turnQueue.length = 0; e.food = { x: 0, y: 0, kind: 'apple' };
    e.step(0.1);
    expect(e.won).toBe(false);
    expect(e.levelComplete).toBe(false);
  });

  it('campaign speed never exceeds the level cap', () => {
    const lv = levelById(20);
    const e = new SnakeEngine({ mode: 'arcade', levelId: 20, rng: mulberry32(5) });
    e.fruitsEaten = lv.fruits;
    expect(e.currentSpeedCellsPerSecond()).toBeLessThanOrEqual(lv.maxSpeed);
    e.elapsed = 0; e.slowUntil = -1;
    e.crystalBoostUntil = 999;
    expect(e.currentSpeedCellsPerSecond()).toBeLessThanOrEqual(lv.maxSpeed);
  });

  it('classic mode has no tunnel, no level and endless food', () => {
    const e = new SnakeEngine({ mode: 'classic', rng: mulberry32(2) });
    expect(e.isCampaign).toBe(false);
    expect(e.exit).toBeNull();
    expect(e.fruitsTarget).toBe(Infinity);
    const [hx, hy] = e.snake[0];
    e.food = { x: hx + 1, y: hy, kind: 'sphere' };
    e.step(0.1);
    expect(e.food).not.toBeNull();
    expect(e.won).toBe(false);
  });
});

describe('campaign store', () => {
  let s;
  beforeEach(() => { s = new MemStorage(); });

  it('unlocks only the next level after completion and persists', () => {
    const c = new CampaignStore(s);
    expect(c.isUnlocked(1)).toBe(true);
    expect(c.isUnlocked(2)).toBe(false);
    c.completeLevel(1, 300, 3);
    expect(c.isUnlocked(2)).toBe(true);
    expect(c.isUnlocked(3)).toBe(false);
    expect(c.isCompleted(1)).toBe(true);
    expect(c.starsFor(1)).toBe(3);
    expect(c.bestFor(1)).toBe(300);
    const c2 = new CampaignStore(s);
    expect(c2.isCompleted(1)).toBe(true);
    expect(c2.isUnlocked(2)).toBe(true);
    expect(s.getItem(CAMPAIGN_KEY)).toContain('"unlocked":2');
  });

  it('replaying a completed level keeps progress and can improve stars/best', () => {
    const c = new CampaignStore(s);
    c.completeLevel(1, 100, 1);
    c.completeLevel(1, 500, 2);
    expect(c.bestFor(1)).toBe(500);
    expect(c.starsFor(1)).toBe(2);
    c.completeLevel(1, 50, 1);
    expect(c.bestFor(1)).toBe(500);
    expect(c.starsFor(1)).toBe(2);
  });

  it('level 20 completion unlocks nothing beyond 20', () => {
    const c = new CampaignStore(s);
    c.completeLevel(20, 999, 3);
    expect(c.data.unlocked).toBe(20);
    expect(c.isUnlocked(20)).toBe(true);
    expect(c.isUnlocked(21)).toBe(false);
  });

  it('sanitizes corrupt campaign data', () => {
    s.setItem(CAMPAIGN_KEY, '{"unlocked":99,"completed":{"1":true},"stars":{"1":9},"best":{"1":-5}}');
    const c = new CampaignStore(s);
    expect(c.data.unlocked).toBe(20);
    expect(c.starsFor(1)).toBeLessThanOrEqual(3);
    expect(c.bestFor(1)).toBe(0);
  });

  it('old classic records survive alongside campaign progress', () => {
    const r = new RecordsStore(s);
    r.recordGame({ mode: 'classic', score: 777, length: 21 });
    const c = new CampaignStore(s);
    c.completeLevel(1, 200, 2);
    const r2 = new RecordsStore(s);
    expect(r2.data.classicBest).toBe(777);
    expect(r2.data.gamesPlayed).toBe(1);
    expect(new CampaignStore(s).isCompleted(1)).toBe(true);
  });
});
