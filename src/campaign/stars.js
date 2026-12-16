/**
 * Level rating system for the Arcade campaign.
 *
 * Only a completed level (fruit goal reached AND the snake entered the open
 * tunnel) can earn stars. Classic and the legacy endless Arcade have no level
 * goal and no star reward.
 *
 * Thresholds are individual for every campaign level:
 * - scoreTwo / scoreThree come from the level reward, its fruit target, the
 *   cheapest fruit in the level mix and the score value of its guaranteed
 *   special items (golden fruit and crystals). Three stars on a level with
 *   specials therefore require collecting them, not only ordinary fruit.
 * - timeThree / timeTwo are the level par times in seconds. They were
 *   calibrated from real engine playthroughs with the campaign bot and give
 *   a small margin for a skilled player. One star is the goal itself,
 *   two stars need the good score and par time, three stars need the high
 *   score and the tight par time.
 */
import { FOODS } from '../config/gameConfig.js';

/** Per-level par times in seconds: [threeStarsTime, twoStarsTime]. */
export const STAR_PARS = Object.freeze({
  1: Object.freeze({ timeThree: 20, timeTwo: 32 }),
  2: Object.freeze({ timeThree: 27, timeTwo: 43 }),
  3: Object.freeze({ timeThree: 36, timeTwo: 58 }),
  4: Object.freeze({ timeThree: 37, timeTwo: 59 }),
  5: Object.freeze({ timeThree: 46, timeTwo: 74 }),
  6: Object.freeze({ timeThree: 25, timeTwo: 40 }),
  7: Object.freeze({ timeThree: 27, timeTwo: 43 }),
  8: Object.freeze({ timeThree: 32, timeTwo: 51 }),
  9: Object.freeze({ timeThree: 40, timeTwo: 64 }),
  10: Object.freeze({ timeThree: 33, timeTwo: 53 }),
  11: Object.freeze({ timeThree: 28, timeTwo: 45 }),
  12: Object.freeze({ timeThree: 45, timeTwo: 72 }),
  13: Object.freeze({ timeThree: 47, timeTwo: 75 }),
  14: Object.freeze({ timeThree: 43, timeTwo: 69 }),
  15: Object.freeze({ timeThree: 65, timeTwo: 104 }),
  16: Object.freeze({ timeThree: 45, timeTwo: 72 }),
  17: Object.freeze({ timeThree: 45, timeTwo: 72 }),
  18: Object.freeze({ timeThree: 56, timeTwo: 90 }),
  19: Object.freeze({ timeThree: 41, timeTwo: 66 }),
  20: Object.freeze({ timeThree: 44, timeTwo: 70 }),
});

/** Guaranteed score for the fruit goal with the cheapest fruit in the mix. */
export function baseScore(level) {
  const kinds = level.fruitKinds?.length ? level.fruitKinds : ['apple'];
  const cheapest = Math.min(...kinds.map(kind => FOODS[kind]?.points ?? FOODS.sphere.points));
  return (level.reward || 0) + level.fruits * cheapest;
}

/** Score available from special items that the level is guaranteed to offer. */
export function specialScore(level) {
  let bonus = 0;
  if (level.specials?.includes('gold')) bonus += FOODS.gold.points;
  // One guaranteed crystal at the start; later crystals are random drops, so
  // they are not counted in the required threshold.
  if (level.specials?.includes('crystal')) bonus += FOODS.crystal.points;
  return bonus;
}

export function starThresholds(level) {
  const base = baseScore(level);
  const bonus = specialScore(level);
  const par = STAR_PARS[level.id] || { timeThree: level.fruits * 4, timeTwo: level.fruits * 6 };
  return Object.freeze({
    two: Object.freeze({ score: base, time: par.timeTwo }),
    three: Object.freeze({ score: base + Math.ceil(bonus * 0.75), time: par.timeThree }),
  });
}

const NO_GOAL = Object.freeze({ stars: 0, goalMet: false, next: null });

/**
 * Computes the stars for one finished level run.
 * `won` must be true and the fruit goal must be met; a high score without the
 * level goal never earns stars.
 */
export function computeLevelStars({ level = null, won = false, fruitsEaten = 0, fruitsTarget = Infinity, score = 0, elapsed = 0 } = {}) {
  if (!level) return NO_GOAL;
  const thresholds = starThresholds(level);
  const target = Number.isFinite(fruitsTarget) ? fruitsTarget : level.fruits;
  const goalMet = Boolean(won) && fruitsEaten >= target;
  if (!goalMet) return { stars: 0, goalMet: false, thresholds, next: thresholds.two };
  const totalScore = Math.max(0, Number(score) || 0);
  const time = Math.max(0, Number(elapsed) || 0);

  let stars = 1;
  if (totalScore >= thresholds.two.score && time <= thresholds.two.time) stars = 2;
  if (totalScore >= thresholds.three.score && time <= thresholds.three.time) stars = 3;

  let next = null;
  if (stars === 1) next = thresholds.two;
  else if (stars === 2) next = thresholds.three;
  return { stars, goalMet: true, thresholds, next };
}
