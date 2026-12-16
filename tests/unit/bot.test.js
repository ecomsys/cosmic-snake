import { describe, it, expect } from 'vitest';
import { LEVELS } from '../../src/campaign/levels.js';
import { playLevel } from '../../scripts/campaignBot.mjs';
import { validateCampaign } from '../../src/campaign/validate.js';

describe('full campaign playthrough (real engine, BFS bot)', () => {
  it('static and dynamic validation pass for all 20 levels', () => {
    expect(validateCampaign()).toEqual([]);
  });

  it('the bot clears every level through the exit tunnel', () => {
    const results = LEVELS.map(lv => playLevel(lv));
    const failed = results.filter(r => !r.won).map(r => `L${r.id} ${r.shape}: ${r.fruits} cause=${r.cause}`);
    expect(failed, failed.join('; ')).toEqual([]);
    for (const r of results) {
      expect(r.won, `L${r.id}`).toBe(true);
      expect(r.fruitsEaten, `L${r.id}`).toBe(r.fruitsTarget);
      expect(r.steps, `L${r.id}`).toBeGreaterThan(20);
      expect(r.steps, `L${r.id}`).toBeLessThan(9000);
    }
  }, 60000);
});
