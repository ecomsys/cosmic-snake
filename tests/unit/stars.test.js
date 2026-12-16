import { describe, it, expect } from 'vitest';
import { LEVELS, levelById } from '../../src/campaign/levels.js';
import { starThresholds, computeLevelStars, STAR_PARS } from '../../src/campaign/stars.js';

const run = (lv, overrides = {}) => computeLevelStars({
  level: lv,
  won: true,
  fruitsEaten: lv.fruits,
  fruitsTarget: lv.fruits,
  score: starThresholds(lv).three.score,
  elapsed: 1,
  ...overrides,
});

describe('campaign star thresholds', () => {
  it('defines individual thresholds for all 20 levels', () => {
    expect(Object.keys(STAR_PARS)).toHaveLength(20);
    for (const lv of LEVELS) {
      const t = starThresholds(lv);
      expect(t.two.score, `L${lv.id} two score`).toBeGreaterThanOrEqual(lv.reward);
      expect(t.three.score, `L${lv.id} three score`).toBeGreaterThanOrEqual(t.two.score);
      expect(t.two.time, `L${lv.id} two time`).toBeGreaterThan(t.three.time);
      expect(t.three.time, `L${lv.id} three time`).toBeGreaterThan(0);
    }
  });

  it('requires special prizes for three stars on special levels', () => {
    const l5 = levelById(5); // golden fruit
    const t5 = starThresholds(l5);
    expect(t5.three.score).toBeGreaterThan(t5.two.score);
    const l9 = levelById(9); // crystal
    const t9 = starThresholds(l9);
    expect(t9.three.score).toBeGreaterThan(t9.two.score);
    const l11 = levelById(11); // no specials
    const t11 = starThresholds(l11);
    expect(t11.three.score).toBe(t11.two.score);
  });
});

describe('computeLevelStars', () => {
  it('never gives stars without the mandatory level goal, even with a huge score', () => {
    const lv = levelById(1);
    expect(computeLevelStars({ level: lv, won: false, fruitsEaten: 5, fruitsTarget: 5, score: 99999, elapsed: 1 }).stars).toBe(0);
    expect(computeLevelStars({ level: lv, won: true, fruitsEaten: 4, fruitsTarget: 5, score: 99999, elapsed: 1 }).stars).toBe(0);
    expect(computeLevelStars({ level: null, won: true, fruitsEaten: 5, fruitsTarget: 5, score: 99999, elapsed: 1 }).stars).toBe(0);
  });

  it('gives one star for a minimal successful level, two for good and three for excellent', () => {
    for (const lv of [levelById(1), levelById(5), levelById(10), levelById(15), levelById(20)]) {
      const t = starThresholds(lv);
      const label = `L${lv.id}`;
      // Minimal: slow and low score.
      const slow = run(lv, { score: Math.max(0, t.two.score - 1), elapsed: t.two.time + 30 });
      expect(slow.stars, `${label} minimal`).toBe(1);
      expect(slow.next, `${label} has next target`).toEqual(t.two);
      // Good: medium score and par time, but not the high score.
      const good = run(lv, { score: t.two.score, elapsed: t.two.time - 1 });
      expect(good.stars, `${label} good`).toBe(2);
      expect(good.next, `${label} next is three`).toEqual(t.three);
      // Excellent: high score and tight time.
      const great = run(lv, { score: t.three.score, elapsed: t.three.time });
      expect(great.stars, `${label} excellent`).toBe(3);
      expect(great.next).toBeNull();
    }
  });

  it('does not give three stars without the high score or within the tight time', () => {
    const lv = levelById(5);
    const t = starThresholds(lv);
    expect(run(lv, { score: t.three.score - 1, elapsed: 1 }).stars).toBe(2);
    expect(run(lv, { score: t.three.score, elapsed: t.three.time + 0.1 }).stars).toBe(2);
    expect(run(lv, { score: t.two.score, elapsed: t.two.time + 0.1 }).stars).toBe(1);
  });

  it('level 1 is rated by time because its fruit mix is fixed', () => {
    const lv = levelById(1);
    expect(run(lv, { score: 200, elapsed: 10 }).stars).toBe(3);
    expect(run(lv, { score: 200, elapsed: 25 }).stars).toBe(2);
    expect(run(lv, { score: 200, elapsed: 100 }).stars).toBe(1);
    expect(run(lv, { score: 150, elapsed: 10 }).stars).toBe(1);
  });
});
