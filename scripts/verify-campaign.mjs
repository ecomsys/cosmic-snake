/**
 * Headless campaign verification: the BFS bot plays every campaign level on
 * the real SnakeEngine and must finish it through the exit tunnel.
 * Run: node scripts/verify-campaign.mjs
 */
import { LEVELS } from '../src/campaign/levels.js';
import { playLevel } from './campaignBot.mjs';

let failed = 0;
for (const lv of LEVELS) {
  if (process.env.ONLY_LV && String(lv.id) !== process.env.ONLY_LV) continue;
  const r = playLevel(lv);
  if (!r.won) failed += 1;
  console.log(`${r.won ? 'PASS' : 'FAIL'} L${String(r.id).padStart(2, '0')} ${r.shape.padEnd(10)} steps=${String(r.steps).padStart(4)} fruits=${r.fruits}${r.won ? '' : ` cause=${r.cause}`}`);
}
console.log(failed === 0 ? 'ALL 20 LEVELS CLEARED' : `${failed} LEVEL(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
