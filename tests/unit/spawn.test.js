import { describe, it, expect } from 'vitest';
import { SnakeEngine, mulberry32 } from '../../src/core/SnakeEngine.js';
import { LEVELS } from '../../src/campaign/levels.js';
import { FRUIT_KINDS, FRUIT_WEIGHTS, SPAWN, GRID } from '../../src/config/gameConfig.js';

const keyOf = ([x, y]) => `${x},${y}`;

/**
 * Drives the real endless-mode spawn methods without moving the snake:
 * every loop places a new food item, advances time, expires old items and
 * runs maybeSpawnTimed(). This samples thousands of fruit/spawn attempts.
 */
function simulateEndless(seed, { fruits = 140, dt = 0.8 } = {}) {
  const engine = new SnakeEngine({ mode: 'classic', rng: mulberry32(seed) });
  const foodCounts = {};
  const spawns = { crystal: 0, starCore: 0, shield: 0, slow: 0 };
  const lives = { crystal: [], starCore: [], shield: [], slow: [] };
  const prev = { crystal: null, starCore: null, shieldBonus: null, slowBonus: null };
  let overlap = false;
  let onSnake = false;
  const snakeKeys = new Set(engine.snake.map(keyOf));

  for (let i = 0; i < fruits; i += 1) {
    const food = engine.placeFood();
    expect(food).not.toBeNull();
    foodCounts[food.kind] = (foodCounts[food.kind] || 0) + 1;
    engine.spheresEaten += 1;
    engine.elapsed += dt;
    engine.expireTimedItems();
    engine.maybeSpawnTimed();

    const fields = [
      ['crystal', 'crystal', SPAWN.crystalLifeSeconds],
      ['starCore', 'starCore', SPAWN.starCoreLifeSeconds],
      ['shieldBonus', 'shield', SPAWN.bonusLifeSeconds],
      ['slowBonus', 'slow', SPAWN.bonusLifeSeconds],
    ];
    for (const [field, label, expectedLife] of fields) {
      const item = engine[field];
      if (item && item !== prev[field]) {
        spawns[label] += 1;
        lives[label].push(item.expiresAt - engine.elapsed);
        expect(item.expiresAt - engine.elapsed, `${label} lifetime`).toBeCloseTo(expectedLife, 6);
        expect(item.x, `${label} x`).toBeGreaterThanOrEqual(0);
        expect(item.x).toBeLessThan(GRID.cols);
        expect(item.y).toBeGreaterThanOrEqual(0);
        expect(item.y).toBeLessThan(GRID.rows);
      }
      prev[field] = item;
    }

    const items = [engine.food, engine.crystal, engine.starCore, engine.shieldBonus, engine.slowBonus, engine.gold].filter(Boolean);
    const coords = items.map(item => `${item.x},${item.y}`);
    if (new Set(coords).size !== coords.length) overlap = true;
    if (coords.some(c => snakeKeys.has(c))) onSnake = true;
  }
  return { foodCounts, spawns, lives, overlap, onSnake };
}

describe('endless item generator statistics (Classic and legacy Arcade)', () => {
  it('mixes all real fruit kinds and never falls back to a single green sphere', () => {
    const total = {};
    const seeds = 40;
    for (let seed = 1; seed <= seeds; seed += 1) {
      const r = simulateEndless(seed, { fruits: 140 });
      for (const [kind, count] of Object.entries(r.foodCounts)) total[kind] = (total[kind] || 0) + count;
      expect(r.overlap, `seed ${seed} overlap`).toBe(false);
      expect(r.onSnake, `seed ${seed} on snake`).toBe(false);
    }
    const samples = Object.values(total).reduce((a, b) => a + b, 0);
    expect(samples).toBe(seeds * 140);
    expect(total.sphere || 0).toBe(0);
    for (const kind of FRUIT_KINDS) expect(total[kind], `${kind} appears`).toBeGreaterThan(100);
    const rare = (total.cherry || 0) + (total.banana || 0);
    const rareShare = rare / samples;
    const expectedRare = (FRUIT_WEIGHTS.cherry + FRUIT_WEIGHTS.banana)
      / FRUIT_KINDS.reduce((s, k) => s + FRUIT_WEIGHTS[k], 0);
    expect(rareShare).toBeGreaterThan(expectedRare - 0.08);
    expect(rareShare).toBeLessThan(expectedRare + 0.08);
    // Higher-weight fruit is more common than 8-weight banana.
    expect(total.apple).toBeGreaterThan(total.banana);
  }, 30000);

  it('spawns crystals, timed star cores, shields and slow bonuses at balanced rates', () => {
    const total = { crystal: 0, starCore: 0, shield: 0, slow: 0 };
    const seeds = 40;
    for (let seed = 1; seed <= seeds; seed += 1) {
      const r = simulateEndless(seed, { fruits: 140 });
      for (const k of Object.keys(total)) total[k] += r.spawns[k];
      expect(r.spawns.crystal, `seed ${seed} crystals`).toBeGreaterThanOrEqual(6);
      expect(r.spawns.crystal, `seed ${seed} crystals`).toBeLessThanOrEqual(18);
      expect(r.spawns.shield + r.spawns.slow, `seed ${seed} bonuses`).toBeGreaterThanOrEqual(4);
      expect(r.spawns.shield + r.spawns.slow, `seed ${seed} bonuses`).toBeLessThanOrEqual(28);
      expect(r.spawns.starCore, `seed ${seed} star cores`).toBeGreaterThanOrEqual(1);
      expect(r.spawns.starCore, `seed ${seed} star cores`).toBeLessThanOrEqual(2);
      // A full crate of each item cannot accumulate at once.
      const e = new SnakeEngine({ mode: 'classic', rng: mulberry32(seed) });
      expect(Boolean(e.crystal) && Boolean(e.starCore) && Boolean(e.shieldBonus) && Boolean(e.slowBonus)).toBe(false);
    }
    expect(total.crystal).toBeGreaterThan(300);
    expect(total.starCore).toBeGreaterThanOrEqual(seeds);
    expect(total.shield).toBeGreaterThan(60);
    expect(total.slow).toBeGreaterThan(60);
    const bonusShare = total.shield / (total.shield + total.slow);
    expect(bonusShare).toBeGreaterThan(0.35);
    expect(bonusShare).toBeLessThan(0.65);
  }, 30000);

  it('keeps every spawned item alive for its full configured lifetime', () => {
    const r = simulateEndless(7, { fruits: 140 });
    for (const life of r.lives.crystal) expect(life).toBeCloseTo(SPAWN.crystalLifeSeconds, 6);
    for (const life of r.lives.starCore) expect(life).toBeCloseTo(SPAWN.starCoreLifeSeconds, 6);
    for (const life of r.lives.shield) expect(life).toBeCloseTo(SPAWN.bonusLifeSeconds, 6);
    for (const life of r.lives.slow) expect(life).toBeCloseTo(SPAWN.bonusLifeSeconds, 6);
    expect(r.lives.crystal.length).toBeGreaterThan(0);
    expect(r.lives.shield.length + r.lives.slow.length).toBeGreaterThan(0);
  });
});

describe('arcade campaign special items', () => {
  it('places exactly the specials declared by each level and never star cores/bonuses that are not configured', () => {
    for (const lv of LEVELS) {
      const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(100 + lv.id) });
      expect(Boolean(e.crystal), `L${lv.id} crystal at start`).toBe(lv.specials.includes('crystal'));
      expect(Boolean(e.shieldBonus), `L${lv.id} shield at start`).toBe(lv.specials.includes('shield'));
      expect(e.gold, `L${lv.id} gold at start`).toBeNull();
      expect(e.starCore, `L${lv.id} no star core`).toBeNull();
      expect(e.slowBonus, `L${lv.id} no slow`).toBeNull();
      expect(lv.fruitKinds).toContain(e.food.kind);
      if (e.crystal) expect(e.crystal.expiresAt - e.elapsed).toBeCloseTo(SPAWN.crystalLifeSeconds, 6);
      if (e.shieldBonus) expect(e.shieldBonus.expiresAt - e.elapsed).toBeCloseTo(SPAWN.bonusLifeSeconds, 6);
    }
  }, 30000);

  it('does not spawn unconfigured timed items while progressing a plain level', () => {
    const lv = LEVELS[0];
    const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(3) });
    for (let i = 0; i < 80; i += 1) {
      e.elapsed += 1;
      e.spheresEaten += i % 2;
      e.expireTimedItems();
      e.maybeSpawnTimed();
    }
    expect(e.crystal).toBeNull();
    expect(e.gold).toBeNull();
    expect(e.starCore).toBeNull();
    expect(e.shieldBonus).toBeNull();
    expect(e.slowBonus).toBeNull();
  });

  it('spawns golden fruit once after half the target in gold levels', () => {
    const goldLevels = LEVELS.filter(lv => lv.specials.includes('gold'));
    expect(goldLevels.length).toBeGreaterThanOrEqual(5);
    for (const lv of goldLevels) {
      const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(200 + lv.id) });
      const half = Math.ceil(lv.fruits / 2);
      e.fruitsEaten = half - 1;
      e.maybeSpawnTimed();
      expect(e.gold, `L${lv.id} gold before half`).toBeNull();
      e.fruitsEaten = half;
      e.maybeSpawnTimed();
      expect(e.gold, `L${lv.id} gold at half`).toBeTruthy();
      expect(e.gold.expiresAt - e.elapsed).toBeCloseTo(SPAWN.bonusLifeSeconds, 6);
      // Collect it: it must not respawn again in the same level.
      e.gold = null;
      e.elapsed += 1;
      e.maybeSpawnTimed();
      expect(e.gold, `L${lv.id} gold respawn`).toBeNull();
      expect(e.goldSpawned).toBe(true);
    }
  });

  it('returns crystals on their cooldown only in crystal levels', () => {
    const crystalLevels = LEVELS.filter(lv => lv.specials.includes('crystal'));
    expect(crystalLevels.length).toBeGreaterThanOrEqual(3);
    for (const lv of crystalLevels) {
      const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(300 + lv.id) });
      expect(e.crystal).toBeTruthy();
      const first = e.crystal;
      // Collect the initial crystal before the first threshold: no instant replacement.
      e.crystal = null;
      e.spheresEaten = Math.max(0, e.nextCrystalAt - 1);
      e.maybeSpawnTimed();
      expect(e.crystal, `L${lv.id} early respawn`).toBeNull();
      // Reaching the threshold brings it back and schedules the next cooldown.
      const threshold = e.nextCrystalAt;
      e.spheresEaten = threshold;
      e.maybeSpawnTimed();
      expect(e.crystal, `L${lv.id} cooldown spawn`).toBeTruthy();
      expect(e.nextCrystalAt).toBeGreaterThan(threshold);
      expect(e.nextCrystalAt - threshold).toBeGreaterThanOrEqual(SPAWN.campaignCrystalMinSpheres);
      expect(e.nextCrystalAt - threshold).toBeLessThanOrEqual(SPAWN.campaignCrystalMaxSpheres);
      expect(e.crystal).not.toBe(first);
      // Expiring without collecting does not bypass the cooldown.
      e.elapsed = e.crystal.expiresAt + 0.1;
      e.expireTimedItems();
      e.spheresEaten = threshold + 1;
      e.maybeSpawnTimed();
      expect(e.crystal).toBeNull();
    }
  });

  it('keeps campaign fruit generation inside each level fruit mix', () => {
    for (const lv of LEVELS) {
      const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(400 + lv.id) });
      const seen = new Set();
      for (let i = 0; i < 900; i += 1) {
        const kind = e.pickFruitKind();
        expect(lv.fruitKinds, `L${lv.id} ${kind}`).toContain(kind);
        seen.add(kind);
      }
      for (const kind of lv.fruitKinds) expect(seen.has(kind), `L${lv.id} yields ${kind}`).toBe(true);
    }
  }, 30000);
});
