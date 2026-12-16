import { describe, it, expect } from 'vitest';
import { EatAnimations } from '../../src/core/EatAnimations.js';
import { headPoseFor, EAT_VARIANTS, variantForKind, IDLE_POSE } from '../../src/core/EatAnimations.js';
import { ParticleSystem } from '../../src/core/ParticleSystem.js';
import { computeViewport, FULL_BOUNDS, cellToScreen } from '../../src/core/viewport.js';
import { SnakeEngine, mulberry32 } from '../../src/core/SnakeEngine.js';
import { LEVELS } from '../../src/campaign/levels.js';
import { FOODS, SCORING } from '../../src/config/gameConfig.js';
import en from '../../src/i18n/locales/en.json';
import ru from '../../src/i18n/locales/ru.json';

describe('eat animation head poses', () => {
  it('starts idle, opens the mouth and stretches during the lunge', () => {
    expect(headPoseFor(0)).toMatchObject({ mouthOpen: 0, bite: 0, stretchX: 0, bulge: 0 });
    const lunge = headPoseFor(0.16);
    expect(lunge.mouthOpen).toBeGreaterThan(0.9);
    expect(lunge.stretchX).toBeGreaterThan(0.15);
    expect(lunge.tilt).toBeGreaterThan(0.08);
    expect(lunge.bite).toBeGreaterThan(0.7);
  });

  it('closes the mouth and bulges the head during the swallow, then settles', () => {
    const swallow = headPoseFor(0.5);
    expect(swallow.mouthOpen).toBeLessThan(0.75); // closing during the swallow
    expect(swallow.bulge).toBeGreaterThan(0.2);
    expect(headPoseFor(0.62).mouthOpen).toBeCloseTo(0, 6); // mouth shut
    expect(headPoseFor(0.7).bulge).toBeGreaterThan(0.05);
    const end = headPoseFor(1);
    expect(end.mouthOpen).toBeCloseTo(0, 6);
    expect(end.bite).toBeCloseTo(0, 6);
    expect(end.stretchX).toBeCloseTo(0, 6);
    expect(end.bulge).toBeCloseTo(0, 6);
    expect(end.eyeWide).toBeCloseTo(1, 6);
  });

  it('keeps all pose values finite and bounded over the timeline', () => {
    for (let i = 0; i <= 100; i += 1) {
      const p = headPoseFor(i / 100);
      for (const v of Object.values(p)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThanOrEqual(2.5);
      }
      expect(p.mouthOpen).toBeGreaterThanOrEqual(0);
      expect(p.mouthOpen).toBeLessThanOrEqual(1);
      expect(p.bite).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('EatAnimations state machine', () => {
  const view = computeViewport({ width: 1000, height: 700, bounds: FULL_BOUNDS });

  it('normal fruit: ghost approaches the mouth, shrinks, then disappears', () => {
    const a = new EatAnimations();
    a.trigger('apple', 10, 10, 'right');
    expect(a.variant).toBe('fruit');
    expect(a.active.ghost).toBe(true);
    const [hx] = cellToScreen(view, 10, 10);
    const g0 = a.getGhost(view);
    expect(g0).not.toBeNull();
    expect(g0.kind).toBe('apple');
    expect(g0.x).toBeGreaterThan(hx);
    a.update(0.1);
    const g1 = a.getGhost(view);
    expect(g1.x).toBeLessThan(g0.x); // pulled back toward the mouth
    expect(g1.scale).toBeLessThan(g0.scale); // shrinks while swallowed
    a.update(0.15);
    expect(a.getGhost(view)).toBeNull(); // gone after the swallow phase
    expect(a.active).not.toBeNull();
    a.update(0.3);
    expect(a.active).toBeNull();
    expect(a.getHeadPose()).toBe(IDLE_POSE);
    expect(a.getGhost(view)).toBeNull();
  });

  it('freezes when not updated (pause) and resumes from the same progress', () => {
    const a = new EatAnimations();
    a.trigger('banana', 5, 5, 'down');
    a.update(0.1);
    const p1 = a.progress;
    // Paused: loop does not call update(), so progress must stay unchanged.
    expect(a.progress).toBe(p1);
    expect(a.getHeadPose().progress).toBeCloseTo(p1, 9);
    a.update(0.1);
    expect(a.progress).toBeGreaterThan(p1);
  });

  it('different objects have distinct reactions (duration, colour, variant)', () => {
    expect(variantForKind('apple').id).toBe('fruit');
    expect(variantForKind('gold').id).toBe('gold');
    expect(variantForKind('crystal').id).toBe('crystal');
    expect(variantForKind('shield').id).toBe('shield');
    expect(variantForKind('slow').id).toBe('slow');
    expect(variantForKind('cherry').id).toBe('fruit');
    expect(variantForKind('starCore').id).toBe('starCore');
    expect(EAT_VARIANTS.gold.duration).toBeGreaterThan(EAT_VARIANTS.fruit.duration);
    expect(EAT_VARIANTS.gold.flash).toBeGreaterThan(0);
    expect(EAT_VARIANTS.crystal.flash).toBeGreaterThan(0);
    expect(EAT_VARIANTS.crystal.ghost).toBe(false);
    expect(EAT_VARIANTS.shield.ghost).toBe(false);
    expect(EAT_VARIANTS.fruit.flash).toBe(0);
    const colors = new Set(['fruit', 'gold', 'crystal', 'shield', 'slow', 'starCore'].map(k => EAT_VARIANTS[k].color));
    expect(colors.size).toBeGreaterThanOrEqual(5);
    const a = new EatAnimations();
    a.trigger('gold', 1, 1, 'right');
    expect(a.active.flash).toBe(EAT_VARIANTS.gold.flash);
    expect(a.active.shake).toBeGreaterThan(0);
  });

  it('growth pulse starts at the head and travels down the body', () => {
    const a = new EatAnimations();
    a.trigger('strawberry', 4, 4, 'right');
    expect(a.getBodyPulse(0, 15)).toBeGreaterThan(0.9);
    expect(a.getBodyPulse(10, 15)).toBeLessThan(0.05);
    a.update(0.15); // progress ~0.357, wave travels ~7 segments
    expect(a.getBodyPulse(7, 15)).toBeGreaterThan(a.getBodyPulse(0, 15));
    expect(a.getBodyPulse(7, 15)).toBeGreaterThan(0.5);
    a.clear();
    expect(a.getBodyPulse(0, 15)).toBe(0);
  });

  it('ghost handles all four directions', () => {
    const a = new EatAnimations();
    const [hx, hy] = cellToScreen(view, 8, 8);
    const expected = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    for (const [dir, [dx, dy]] of Object.entries(expected)) {
      a.clear(); a.trigger('apple', 8, 8, dir);
      const g = a.getGhost(view);
      expect(Math.sign(g.x - hx)).toBe(dx === 0 ? 0 : dx);
      expect(Math.sign(g.y - hy)).toBe(dy === 0 ? 0 : dy);
    }
  });
});

describe('floating notifications', () => {
  it('stores styled text, stacks messages at the same spot and fades over time', () => {
    const p = new ParticleSystem();
    const a = p.addNotification({ x: 200, y: 300, text: 'APPLE +10', color: '#ff6b7a', size: 16, style: 'bonus' });
    const b = p.addNotification({ x: 200, y: 300, text: 'BANANA +15', color: '#ffe066', size: 16, style: 'bonus' });
    expect(a.active).toBe(true);
    expect(a.text).toBe('APPLE +10');
    expect(a.style).toBe('bonus');
    expect(a.life).toBeGreaterThan(1);
    expect(b.y).toBeLessThan(a.y); // second message moved up instead of overprinting
    const y0 = a.y;
    p.update(0.3);
    expect(a.y).toBeLessThan(y0); // floats upward
    expect(a.life).toBeLessThan(a.maxLife);
    p.update(2);
    expect(a.active).toBe(false);
    expect(b.active).toBe(false);
  });

  it('supports score, bonus, epic, status and level styles with distinct colours', () => {
    const p = new ParticleSystem();
    const status = p.addNotification({ x: 100, y: 100, text: 'EXIT OPENED', color: '#7ff3ff', size: 18, style: 'status' });
    const epic = p.addNotification({ x: 400, y: 100, text: 'GOLDEN FRUIT +50', color: '#ffd166', size: 20, style: 'epic' });
    const score = p.addNotification({ x: 700, y: 100, text: '+10', color: '#fff', size: 15, style: 'score' });
    expect(status.style).toBe('status');
    expect(epic.style).toBe('epic');
    expect(epic.size).toBeGreaterThan(score.size);
    expect(status.life).toBeGreaterThan(score.life);
    expect(p.texts.filter(t => t.active).length).toBeGreaterThanOrEqual(3);
  });

  it('notification texts use the real scoring table', () => {
    const p = new ParticleSystem();
    const expected = [
      ['apple', 'APPLE +10'], ['banana', 'BANANA +15'], ['cherry', 'CHERRY +15'],
      ['orange', 'ORANGE +10'], ['gold', 'GOLDEN FRUIT +50'], ['crystal', 'CRYSTAL BONUS +30'],
    ];
    for (const [kind, text] of expected) {
      const points = kind === 'crystal' ? SCORING.crystal : FOODS[kind].points;
      expect(text.endsWith(`+${points}`)).toBe(true);
      const item = p.addNotification({ x: 10, y: 10, text, color: '#fff', style: 'bonus' });
      expect(item.text).toBe(text);
    }
    expect(FOODS.apple.points).toBe(10);
    expect(FOODS.strawberry.points).toBe(10);
    expect(FOODS.cherry.points).toBe(15);
    expect(FOODS.orange.points).toBe(10);
    expect(FOODS.banana.points).toBe(15);
    expect(FOODS.carrot.points).toBe(10);
    expect(FOODS.gold.points).toBe(50);
    expect(FOODS.crystal.points).toBe(30);
    expect(SCORING.crystal).toBe(30);
    expect(FOODS.starCore.points).toBe(100);
  });

  it('has both EN and RU notification strings with matching keys', () => {
    const required = ['crystalBonus', 'shieldUp', 'slowDown', 'objective', 'exitOpened', 'levelComplete', 'shieldBroken'];
    for (const lang of [en, ru]) for (const k of required) expect(lang.notify[k], k).toBeTruthy();
    expect(Object.keys(en.notify).sort()).toEqual(Object.keys(ru.notify).sort());
    expect(en.notify.crystalBonus).toContain('{points}');
    expect(ru.notify.crystalBonus).toContain('{points}');
  });
});

describe('scoring events stay in sync with configuration', () => {
  it('each eaten object emits the configured points once', () => {
    const lv = LEVELS[0];
    for (const [kind, expected] of [['apple', FOODS.apple.points], ['cherry', FOODS.cherry.points], ['banana', FOODS.banana.points], ['gold', FOODS.gold.points], ['crystal', FOODS.crystal.points]]) {
      const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(9) });
      const [hx, hy] = e.snake[0];
      e.direction = 'right'; e.turnQueue.length = 0;
      if (kind === 'gold') e.gold = { x: hx + 1, y: hy, kind: 'gold', expiresAt: 999 };
      else if (kind === 'crystal') e.crystal = { x: hx + 1, y: hy, kind: 'crystal', expiresAt: 999 };
      else e.food = { x: hx + 1, y: hy, kind };
      e.step(0.2);
      const evs = e.drainEvents();
      const eats = evs.filter(ev => ev.type === 'eat');
      expect(eats, kind).toHaveLength(1);
      expect(eats[0].points, kind).toBe(expected);
      expect(eats[0].kind, kind).toBe(kind);
    }
  });

  it('exit opens exactly once after the target fruit count', () => {
    const lv = LEVELS[0];
    const e = new SnakeEngine({ mode: 'arcade', level: lv, rng: mulberry32(11) });
    let exitEvents = 0; let eatEvents = 0;
    for (let n = 0; n < lv.fruits; n += 1) {
      const [hx, hy] = e.snake[0];
      e.food = { x: hx + 1, y: hy, kind: 'apple' };
      e.direction = 'right'; e.turnQueue.length = 0;
      e.step(0.2);
      const evs = e.drainEvents();
      exitEvents += evs.filter(ev => ev.type === 'exitOpen').length;
      eatEvents += evs.filter(ev => ev.type === 'eat').length;
    }
    expect(eatEvents).toBe(lv.fruits);
    expect(exitEvents).toBe(1);
    e.step(0.2);
    expect(e.drainEvents().filter(ev => ev.type === 'exitOpen')).toHaveLength(0);
  });
});
