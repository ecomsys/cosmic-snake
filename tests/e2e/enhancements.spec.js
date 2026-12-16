import { test, expect } from '@playwright/test';

async function boot(page, { width = 1366, height = 820, path = '/' } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(180);
  const fsOk = page.locator('#btn-fullscreen-ok');
  if (await fsOk.isVisible().catch(() => false)) {
    await fsOk.click();
    await page.waitForTimeout(100);
    await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout: 2000 }).catch(() => {});
  }
}

async function startClassic(page) {
  await page.click('[data-mode="classic"]');
  await page.click('#btn-start');
  await expect(page.locator('#screen-game')).toHaveClass(/show/);
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
}

async function startEval(page, mode = 'classic', levelId = 1) {
  await page.evaluate(([m, id]) => {
    if (m === 'arcade') window.__cosmicSnake.startLevel(id);
    else window.__cosmicSnake.startGame(m);
  }, [mode, levelId]);
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  await page.waitForTimeout(160);
}

async function hudMetrics(page) {
  return page.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const hud = rect(document.querySelector('#hud'));
    const main = rect(document.querySelector('.hud-zone-main'));
    const info = rect(document.querySelector('.hud-zone-info'));
    const status = rect(document.querySelector('.hud-zone-status'));
    const tiles = [...document.querySelectorAll('#hud .hud-stat:not([hidden])')].map(el => ({ id: el.querySelector('strong')?.id || '', ...rect(el) }));
    const effects = [...document.querySelectorAll('#hud .effect.show')].map(el => ({ id: el.id, ...rect(el) }));
    const goalEl = document.querySelector('#hud-goal');
    const goal = goalEl && !goalEl.hidden ? rect(goalEl) : null;
    const buttons = [...document.querySelectorAll('#hud .hud-buttons button')].map(el => ({ id: el.id, ...rect(el) }));
    const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const all = [...tiles, ...buttons, ...effects, ...(goal ? [goal] : [])];
    const overlaps = [];
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        if (overlap(all[i], all[j])) overlaps.push([all[i].id || i, all[j].id || j]);
      }
    }
    const canvas = document.querySelector('#game-canvas').getBoundingClientRect();
    return {
      viewport: { width: innerWidth, height: innerHeight },
      hud, main, info, status, tiles, effects, goal, buttons, overlaps,
      scrollWidth: document.documentElement.scrollWidth,
      canvas: { width: canvas.width, height: canvas.height, bottom: canvas.bottom },
    };
  });
}

test.describe('live in-game starfield', () => {
  test('keeps three star layers animating during real gameplay without slowing the loop', async ({ page }) => {
    await boot(page);
    await startClassic(page);
    await page.waitForTimeout(220);
    const first = await page.evaluate(() => {
      const api = window.__cosmicSnake;
      const r = api.renderer;
      const depths = [...new Set(r.stars.map(s => s.depth))].sort();
      const speeds = depths.map(d => {
        const layer = r.stars.filter(s => s.depth === d);
        return layer.reduce((sum, s) => sum + s.driftY, 0) / layer.length;
      });
      return {
        starTime: r.starTime,
        starCount: r.stars.length,
        depths,
        speeds,
        minR: Math.min(...r.stars.map(s => s.r)),
        maxR: Math.max(...r.stars.map(s => s.r)),
        twinkleMin: Math.min(...r.stars.map(s => s.twinkle)),
        twinkleMax: Math.max(...r.stars.map(s => s.twinkle)),
        backgroundRunning: api.starfield.running,
        backgroundFrames: api.starfield.frameCount,
        loopRunning: api.loopRunning(),
        state: api.state(),
      };
    });
    expect(first.state).toBe('playing');
    expect(first.loopRunning).toBe(true);
    expect(first.backgroundRunning).toBe(true);
    expect(first.starCount).toBeGreaterThanOrEqual(150);
    expect(first.depths).toEqual([0, 1, 2]);
    expect(first.speeds[0]).toBeLessThan(first.speeds[1]);
    expect(first.speeds[1]).toBeLessThan(first.speeds[2]);
    expect(first.maxR).toBeGreaterThan(first.minR * 2);
    expect(first.twinkleMax).toBeGreaterThan(first.twinkleMin);

    await page.waitForTimeout(420);
    const second = await page.evaluate(() => {
      const api = window.__cosmicSnake;
      return {
        starTime: api.renderer.starTime,
        backgroundFrames: api.starfield.frameCount,
        backgroundRunning: api.starfield.running,
        loopRunning: api.loopRunning(),
        state: api.state(),
      };
    });
    expect(second.starTime).toBeGreaterThan(first.starTime + 0.15);
    expect(second.backgroundFrames).toBeGreaterThan(first.backgroundFrames + 5);
    expect(second.backgroundRunning).toBe(true);
    expect(second.loopRunning).toBe(true);
    expect(second.state).toBe('playing');
  });
});

test.describe('pickup sound effects', () => {
  test('every standard fruit plays one ordinary sound and every special prize plays one distinct sound', async ({ page }) => {
    await boot(page);
    await startClassic(page);
    await page.waitForFunction(() => window.__cosmicSnake.audio.ctx?.state === 'running', null, { timeout: 4000 });
    await page.evaluate(() => {
      const a = window.__cosmicSnake.audio;
      window.__sfxLog = [];
      const orig = a.playSfx.bind(a);
      a.playSfx = (name) => { window.__sfxLog.push(name); return orig(name); };
    });

    const resetAhead = async (field, kind) => page.evaluate(([f, k]) => {
      window.__sfxLog = [];
      const e = window.__cosmicSnake.engine();
      e.alive = true;
      e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
      e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
      e.crystal = null; e.gold = null; e.starCore = null; e.shieldBonus = null; e.slowBonus = null;
      e.shield = false; e.slowUntil = -1; e.crystalBoostUntil = 0;
      e.food = { x: 0, y: 0, kind: 'apple' };
      if (f === 'food') e.food = { x: 9, y: 10, kind: k };
      else if (f === 'crystal') e.crystal = { x: 9, y: 10, kind: 'crystal', expiresAt: e.elapsed + 10 };
      else if (f === 'gold') e.gold = { x: 9, y: 10, kind: 'gold', expiresAt: e.elapsed + 15 };
      else if (f === 'starCore') e.starCore = { x: 9, y: 10, kind: 'starCore', expiresAt: e.elapsed + 15 };
      else if (f === 'shieldBonus') e.shieldBonus = { x: 9, y: 10, kind: 'shield', expiresAt: e.elapsed + 15 };
      else if (f === 'slowBonus') e.slowBonus = { x: 9, y: 10, kind: 'slow', expiresAt: e.elapsed + 15 };
      return { score: e.score, spheres: e.spheresEaten };
    }, [field, kind]);
    const quietFood = async () => {
      await page.waitForTimeout(80);
      await page.evaluate(() => { window.__cosmicSnake.engine().food = { x: 0, y: 0, kind: 'apple' }; });
    };

    // Six real standard fruits, each eaten by the live game loop.
    for (const kind of ['apple', 'strawberry', 'orange', 'carrot', 'cherry', 'banana']) {
      const before = await resetAhead('food', kind);
      await page.waitForFunction(([score, spheres]) => {
        const e = window.__cosmicSnake.engine();
        return e.score > score && e.spheresEaten > spheres;
      }, [before.score, before.spheres], { timeout: 3000 });
      await quietFood();
      const log = await page.evaluate(() => window.__sfxLog.slice());
      expect(log, `ordinary fruit ${kind}`).toEqual(['eat']);
    }

    // Special prizes and bonuses: crystal, gold, Star Core, shield, slow.
    const specials = [
      ['crystal', 'crystal', 'crystal', (e) => e.crystal === null && e.score > 30],
      ['gold', 'gold', 'eatSpecial', (e) => e.gold === null],
      ['starCore', 'starCore', 'eatSpecial', (e) => e.starCore === null],
      ['shieldBonus', 'shield', 'shieldGot', (e) => e.shield === true],
      ['slowBonus', 'slow', 'bonus', (e) => e.slowUntil > e.elapsed + 5],
    ];
    for (const [field, kind, expected, check] of specials) {
      const before = await resetAhead(field, kind);
      await page.waitForFunction(([f, previousScore]) => {
        const e = window.__cosmicSnake.engine();
        if (f === 'crystal') return e.crystal === null && e.score > previousScore;
        if (f === 'gold') return e.gold === null;
        if (f === 'starCore') return e.starCore === null;
        if (f === 'shieldBonus') return e.shield === true;
        return e.slowUntil > e.elapsed + 5;
      }, [field, before.score], { timeout: 3000 });
      await quietFood();
      const log = await page.evaluate(() => window.__sfxLog.slice());
      expect(log, `special ${kind}`).toEqual([expected]);
      expect(await page.evaluate((f) => {
        const e = window.__cosmicSnake.engine();
        return f === 'crystal' ? e.crystal === null : f === 'gold' ? e.gold === null : f === 'starCore' ? e.starCore === null : f === 'shieldBonus' ? e.shield : e.slowUntil > e.elapsed + 5;
      }, field), `state after ${kind}`).toBe(true);
    }
  });

  test('rapid consecutive fruit pickups each play once with no skipped or doubled sounds', async ({ page }) => {
    await boot(page);
    await startClassic(page);
    await page.waitForFunction(() => window.__cosmicSnake.audio.ctx?.state === 'running', null, { timeout: 4000 });
    await page.evaluate(() => {
      const api = window.__cosmicSnake;
      const a = api.audio;
      window.__sfxLog = [];
      const orig = a.playSfx.bind(a);
      a.playSfx = (name) => { window.__sfxLog.push(name); return orig(name); };
      const e = api.engine();
      e.score = 0; e.spheresEaten = 0; e.alive = true;
      e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
      e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
      e.shield = false; e.crystal = null; e.gold = null; e.starCore = null; e.shieldBonus = null; e.slowBonus = null;
      e.currentSpeedCellsPerSecond = () => 16; // roughly one fruit every 62 ms
      window.__rapidStart = e.spheresEaten;
      window.__rapidActive = true;
      window.__rapidTimer = setInterval(() => {
        if (!window.__rapidActive) { clearInterval(window.__rapidTimer); return; }
        const [hx, hy] = e.snake[0];
        if (hx >= 27) {
          e.snake = [[8, hy], [7, hy], [6, hy], [5, hy], [4, hy]];
          e.turnQueue.length = 0;
        }
        const [cx, cy] = e.snake[0];
        if (!(e.food && e.food.x === cx + 1 && e.food.y === cy)) e.food = { x: cx + 1, y: cy, kind: 'apple' };
        // Keep random special spawns out of the measured lane.
        e.crystal = null; e.shieldBonus = null; e.slowBonus = null; e.gold = null; e.starCore = null;
      }, 16);
    });
    await page.waitForFunction(() => window.__cosmicSnake.audio.activeVoices.size > 0, null, { timeout: 2000 });
    await page.waitForTimeout(760);
    await page.evaluate(() => { window.__rapidActive = false; });
    await page.waitForTimeout(130);
    const result = await page.evaluate(() => {
      const e = window.__cosmicSnake.engine();
      const log = window.__sfxLog.slice();
      return { pickups: e.spheresEaten - window.__rapidStart, log, ctxState: window.__cosmicSnake.audio.ctx?.state };
    });
    expect(result.pickups).toBeGreaterThanOrEqual(5);
    expect(result.log.length, 'one sound per pickup').toBe(result.pickups);
    expect(result.log.every(name => name === 'eat')).toBe(true);
    expect(result.log).not.toContain('points');
    expect(result.ctxState).toBe('running');
  });
});

test.describe('balanced professional HUD', () => {
  test('Classic HUD stays centered, unclipped and evenly spaced on all desktop sizes', async ({ page }) => {
    await boot(page);
    const sizes = [[1920, 1080], [1440, 900], [1366, 820], [1280, 720], [1024, 768], [768, 900]];
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      await startEval(page, 'classic');
      const m = await hudMetrics(page);
      const label = `${width}x${height}`;
      expect(m.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(width);
      expect(m.hud.left, `${label} hud left`).toBeGreaterThanOrEqual(0);
      expect(m.hud.right, `${label} hud right`).toBeLessThanOrEqual(width + 0.5);
      expect(m.hud.height, `${label} hud compact`).toBeLessThanOrEqual(130);
      expect(m.overlaps, `${label} overlaps`).toEqual([]);
      // All visible tiles and buttons stay inside the HUD with inner padding.
      for (const tile of [...m.tiles, ...m.buttons]) {
        expect(tile.left, `${label} tile ${tile.id} left`).toBeGreaterThanOrEqual(m.hud.left + 4);
        expect(tile.right, `${label} tile ${tile.id} right`).toBeLessThanOrEqual(m.hud.right - 4);
        expect(tile.top, `${label} tile ${tile.id} top`).toBeGreaterThanOrEqual(m.hud.top + 4);
        expect(tile.bottom, `${label} tile ${tile.id} bottom`).toBeLessThanOrEqual(m.hud.bottom - 4);
      }
      expect(m.canvas.height, `${label} stage height`).toBeGreaterThan(250);
      expect(m.canvas.bottom, `${label} canvas fits`).toBeLessThanOrEqual(height + 1);
      if (width >= 1200) {
        // One row: score/best on the left, details perfectly centered, controls on the right.
        expect(m.main.left, `${label} main left`).toBeLessThan(m.info.left);
        expect(m.status.right, `${label} status right`).toBeGreaterThan(m.info.right);
        const hudCenter = (m.hud.left + m.hud.right) / 2;
        const infoCenter = (m.info.left + m.info.right) / 2;
        expect(Math.abs(infoCenter - hudCenter), `${label} info centered`).toBeLessThanOrEqual(3);
        const leftGap = m.main.left - m.hud.left;
        const rightGap = m.hud.right - m.status.right;
        expect(Math.abs(leftGap - rightGap), `${label} symmetric gaps`).toBeLessThanOrEqual(4);
        expect(m.info.top, `${label} single row`).toBeLessThan(m.hud.bottom - 20);
      } else {
        // Compact layout uses two neat rows: primary/controls above, details centered below.
        expect(m.info.top, `${label} second row`).toBeGreaterThan(m.main.bottom - 1);
        expect(m.status.bottom, `${label} controls in first row`).toBeLessThanOrEqual(m.info.top + 1);
        expect(Math.abs((m.info.left + m.info.right) / 2 - (m.hud.left + m.hud.right) / 2), `${label} centered second row`).toBeLessThanOrEqual(3);
      }
      const values = await page.evaluate(() => ({
        score: document.querySelector('#hud-score').textContent,
        best: document.querySelector('#hud-best').textContent,
        length: document.querySelector('#hud-length').textContent,
        mode: document.querySelector('#hud-mode').textContent,
      }));
      expect(values).toEqual({ score: '0', best: '0', length: '5', mode: 'Classic' });
    }
  });

  test('Arcade HUD keeps level, fruit, arena, goal and active bonus pills without overlap', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const c = window.__cosmicSnake.campaign;
      c.completeLevel(1, 0, 1); c.completeLevel(2, 0, 1);
    });
    for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [768, 900]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      await startEval(page, 'arcade', 1);
      await page.evaluate(() => {
        const e = window.__cosmicSnake.engine();
        e.shield = true; e.slowUntil = e.elapsed + 10; e.crystalBoostUntil = e.elapsed + 4;
      });
      await page.waitForTimeout(120);
      const m = await hudMetrics(page);
      const label = `${width}x${height}`;
      expect(m.scrollWidth, `${label} overflow`).toBeLessThanOrEqual(width);
      expect(m.overlaps, `${label} overlaps`).toEqual([]);
      for (const tile of [...m.tiles, ...m.buttons, ...m.effects, ...(m.goal ? [m.goal] : [])]) {
        expect(tile.left, `${label} ${tile.id} left`).toBeGreaterThanOrEqual(m.hud.left + 4);
        expect(tile.right, `${label} ${tile.id} right`).toBeLessThanOrEqual(m.hud.right - 4);
        expect(tile.top, `${label} ${tile.id} top`).toBeGreaterThanOrEqual(m.hud.top + 4);
        expect(tile.bottom, `${label} ${tile.id} bottom`).toBeLessThanOrEqual(m.hud.bottom - 4);
      }
      expect(m.effects.map(e => e.id)).toEqual(['hud-shield', 'hud-slow', 'hud-boost']);
      expect(m.tiles.map(t => t.id)).toEqual(expect.arrayContaining(['hud-score', 'hud-best', 'hud-length', 'hud-mode', 'hud-level', 'hud-fruits', 'hud-arena']));
      expect(m.goal).not.toBeNull();
      const texts = await page.evaluate(() => ({
        score: document.querySelector('#hud-score').textContent,
        best: document.querySelector('#hud-best').textContent,
        length: document.querySelector('#hud-length').textContent,
        mode: document.querySelector('#hud-mode').textContent,
        level: document.querySelector('#hud-level').textContent,
        fruits: document.querySelector('#hud-fruits').textContent,
        arena: document.querySelector('#hud-arena').textContent,
        goal: document.querySelector('#hud-goal').textContent,
        shield: document.querySelector('#hud-shield').textContent,
        slow: document.querySelector('#hud-slow').textContent,
        boost: document.querySelector('#hud-boost').textContent,
        buttons: document.querySelectorAll('#hud .hud-buttons button').length,
      }));
      expect(texts.mode).toBe('Arcade');
      expect(texts.level).toBe('1');
      expect(texts.fruits).toBe('0/5');
      expect(texts.arena).toBe('Rounded Hall');
      expect(texts.goal).toContain('Tunnel closed');
      expect(texts.shield).toBe('Shield');
      expect(texts.slow).toBe('Slow');
      expect(texts.boost).toBe('Boost');
      expect(texts.buttons).toBe(2);
    }
  });
});

test.describe('mobile presentation screen', () => {
  test('shows the full presentation on a phone, keeps stars alive and never starts the game', async ({ page }) => {
    await boot(page, { width: 390, height: 844 });
    await expect(page.locator('html')).toHaveClass(/mobile-mode/);
    await expect(page.locator('#mobile-showcase')).toBeVisible();
    await expect(page.locator('#screen-menu')).toBeHidden();
    await expect(page.locator('#screen-game')).toBeHidden();
    await expect(page.locator('#btn-start')).toBeHidden();

    await expect(page.locator('.mobile-logo')).toHaveText('COSMIC SNAKE');
    await expect(page.locator('#mobile-showcase-title')).toHaveText('BIG ADVENTURE AWAITS!');
    await expect(page.locator('.mobile-desc').nth(0)).toHaveText('This game is designed exclusively for desktop devices.');
    await expect(page.locator('.mobile-desc').nth(1)).toHaveText('For the best gaming experience, please open Universe on a computer or laptop.');
    const back = page.locator('#btn-mobile-back');
    await expect(back).toBeVisible();
    await expect(back).toContainText(/BACK TO UNIVERSE/i);
    await expect(back).toHaveAttribute('href', 'https://ecomsys.github.io/cosmic-games/en/');
    const arrow = back.locator('svg.back-arrow');
    await expect(arrow).toBeVisible();
    const [bb, ab, lb] = await Promise.all([back.boundingBox(), arrow.boundingBox(), back.locator('span').boundingBox()]);
    expect(ab.x + ab.width).toBeLessThan(lb.x);
    expect(bb.height).toBeGreaterThanOrEqual(32);
    expect(bb.x).toBeGreaterThanOrEqual(0);
    expect(bb.x + bb.width).toBeLessThanOrEqual(390);

    const art = page.locator('#mobile-art-canvas');
    await expect(art).toBeVisible();
    const artInfo = await art.evaluate(c => ({ len: c.toDataURL().length, w: c.width, h: c.height }));
    expect(artInfo.w).toBeGreaterThan(300);
    expect(artInfo.len).toBeGreaterThan(5000);

    const layout = await page.evaluate(() => {
      const showcase = document.querySelector('#mobile-showcase');
      const ids = ['.mobile-logo', '#mobile-showcase-title', '.mobile-desc', '#btn-mobile-back', '#mobile-art-canvas'];
      const rects = ids.map(sel => {
        const el = document.querySelector(sel);
        const r = el.getBoundingClientRect();
        return { sel, left: r.left, right: r.right, top: r.top, bottom: r.bottom, sw: el.scrollWidth, cw: el.clientWidth };
      });
      return {
        docScroll: document.documentElement.scrollWidth,
        winW: innerWidth,
        showcaseClient: showcase.clientWidth,
        showcaseScroll: showcase.scrollWidth,
        showcaseHeight: showcase.scrollHeight,
        clientHeight: showcase.clientHeight,
        rects,
      };
    });
    expect(layout.docScroll).toBeLessThanOrEqual(layout.winW);
    expect(layout.showcaseScroll).toBeLessThanOrEqual(layout.showcaseClient);
    for (const r of layout.rects) {
      expect(r.left, r.sel).toBeGreaterThanOrEqual(-0.5);
      expect(r.right, r.sel).toBeLessThanOrEqual(390.5);
      expect(r.sw, `${r.sel} clipped`).toBeLessThanOrEqual(r.cw + 1);
    }
    expect(layout.showcaseHeight).toBeLessThanOrEqual(layout.clientHeight + 2);

    const stars1 = await page.evaluate(() => ({
      running: window.__cosmicSnake.starfield.running,
      frames: window.__cosmicSnake.starfield.frameCount,
      mobile: window.__cosmicSnake.isMobile(),
      loop: window.__cosmicSnake.loopRunning(),
      state: window.__cosmicSnake.state(),
      head: window.__cosmicSnake.engine().snake[0].slice(),
    }));
    expect(stars1.running).toBe(true);
    expect(stars1.frames).toBeGreaterThan(0);
    expect(stars1.mobile).toBe(true);
    expect(stars1.loop).toBe(false);
    expect(stars1.state).toBe('menu');
    // Hidden game does not simulate anything.
    await page.waitForTimeout(320);
    const stars2 = await page.evaluate(() => ({
      frames: window.__cosmicSnake.starfield.frameCount,
      loop: window.__cosmicSnake.loopRunning(),
      head: window.__cosmicSnake.engine().snake[0].slice(),
      elapsed: window.__cosmicSnake.engine().elapsed,
    }));
    expect(stars2.frames).toBeGreaterThan(stars1.frames + 3);
    expect(stars2.loop).toBe(false);
    expect(stars2.head).toEqual(stars1.head);
    expect(stars2.elapsed).toBe(0);
    await expect(page.locator('#bg-canvas')).toBeVisible();

    // The real link goes to the existing Universe route.
    await page.route('https://ecomsys.github.io/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Universe</h1>' }));
    await back.click();
    await page.waitForURL('https://ecomsys.github.io/cosmic-games/en/');
  });

  test('fits phones of different sizes without horizontal scroll or clipped content', async ({ page }) => {
    const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [767, 1024]];
    for (const [width, height] of sizes) {
      await boot(page, { width, height });
      const label = `${width}x${height}`;
      await expect(page.locator('html'), `${label} mobile class`).toHaveClass(/mobile-mode/);
      await expect(page.locator('#mobile-showcase'), `${label} showcase`).toBeVisible();
      const m = await page.evaluate(() => {
        const showcase = document.querySelector('#mobile-showcase');
        const selectors = ['.mobile-kicker', '.mobile-logo', '.mobile-subtitle', '#mobile-art-canvas', '#mobile-showcase-title', '.mobile-desc', '#btn-mobile-back'];
        const items = selectors.map(sel => {
          const el = document.querySelector(sel);
          const r = el.getBoundingClientRect();
          return { sel, left: r.left, right: r.right, bottom: r.bottom + showcase.scrollTop, sw: el.scrollWidth, cw: el.clientWidth, text: el.textContent.trim(), tag: el.tagName };
        });
        const button = document.querySelector('#btn-mobile-back').getBoundingClientRect();
        return {
          winW: innerWidth, winH: innerHeight,
          docScroll: document.documentElement.scrollWidth,
          showcaseClientW: showcase.clientWidth, showcaseScrollW: showcase.scrollWidth,
          scrollHeight: showcase.scrollHeight, clientHeight: showcase.clientHeight,
          items, buttonHeight: button.height,
        };
      });
      expect(m.docScroll, `${label} document overflow`).toBeLessThanOrEqual(m.winW);
      expect(m.showcaseScrollW, `${label} showcase overflow`).toBeLessThanOrEqual(m.showcaseClientW + 1);
      for (const item of m.items) {
        expect(item.left, `${label} ${item.sel} left`).toBeGreaterThanOrEqual(-0.5);
        expect(item.right, `${label} ${item.sel} right`).toBeLessThanOrEqual(width + 0.5);
        expect(item.sw, `${label} ${item.sel} clipped`).toBeLessThanOrEqual(item.cw + 1);
        if (item.tag !== 'CANVAS') expect(item.text.length, `${label} ${item.sel} text`).toBeGreaterThan(0);
      }
      expect(m.buttonHeight, `${label} touch target`).toBeGreaterThanOrEqual(32);
      if (height >= 667) {
        expect(m.scrollHeight, `${label} fits without vertical scroll`).toBeLessThanOrEqual(m.clientHeight + 2);
      }
    }
  });

  test('switches at exactly 768 px and stops/restores the game loop on resize', async ({ page }) => {
    await boot(page, { width: 1366, height: 820 });
    await expect(page.locator('#mobile-showcase')).toBeHidden();
    await expect(page.locator('#screen-menu')).toBeVisible();
    expect(await page.evaluate(() => window.__cosmicSnake.loopRunning())).toBe(true);

    // Start real gameplay, then resize to a phone.
    await startEval(page, 'classic');
    await page.waitForTimeout(220);
    expect(await page.evaluate(() => window.__cosmicSnake.loopRunning())).toBe(true);
    const before = await page.evaluate(() => window.__cosmicSnake.engine().elapsed);
    expect(before).toBeGreaterThan(0);

    await page.setViewportSize({ width: 767, height: 900 });
    await page.waitForTimeout(220);
    await expect(page.locator('#mobile-showcase')).toBeVisible();
    await expect(page.locator('#screen-game')).toBeHidden();
    await expect(page.locator('#screen-menu')).toBeHidden();
    const hidden = await page.evaluate(() => ({
      mobile: window.__cosmicSnake.isMobile(),
      loop: window.__cosmicSnake.loopRunning(),
      state: window.__cosmicSnake.state(),
      elapsed: window.__cosmicSnake.engine().elapsed,
      stars: window.__cosmicSnake.starfield.running,
      overflow: document.documentElement.scrollWidth <= innerWidth,
    }));
    expect(hidden.mobile).toBe(true);
    expect(hidden.loop).toBe(false);
    expect(hidden.state).toBe('menu');
    expect(hidden.stars).toBe(true);
    expect(hidden.overflow).toBe(true);
    await page.waitForTimeout(280);
    expect(await page.evaluate(() => window.__cosmicSnake.engine().elapsed)).toBe(hidden.elapsed);

    // 768 px is the desktop game again.
    await page.setViewportSize({ width: 768, height: 900 });
    await page.waitForTimeout(280);
    await expect(page.locator('html')).not.toHaveClass(/mobile-mode/);
    await expect(page.locator('#mobile-showcase')).toBeHidden();
    await expect(page.locator('#screen-menu')).toBeVisible();
    const restored = await page.evaluate(() => ({
      mobile: window.__cosmicSnake.isMobile(),
      loop: window.__cosmicSnake.loopRunning(),
      state: window.__cosmicSnake.state(),
      overflow: document.documentElement.scrollWidth <= innerWidth,
      frames: window.__cosmicSnake.starfield.frameCount,
    }));
    expect(restored.mobile).toBe(false);
    expect(restored.loop).toBe(true);
    expect(restored.state).toBe('menu');
    expect(restored.overflow).toBe(true);
    await page.waitForTimeout(220);
    expect(await page.evaluate(() => window.__cosmicSnake.starfield.frameCount)).toBeGreaterThan(restored.frames);

    // 767 px goes back to the mobile presentation.
    await page.setViewportSize({ width: 767, height: 900 });
    await page.waitForTimeout(220);
    await expect(page.locator('#mobile-showcase')).toBeVisible();
    expect(await page.evaluate(() => window.__cosmicSnake.loopRunning())).toBe(false);
  });

  test('localizes the presentation into Russian and points to the Russian Universe page', async ({ page }) => {
    await boot(page, { width: 390, height: 844, path: '/ru/' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.locator('html')).toHaveClass(/mobile-mode/);
    await expect(page.locator('.mobile-logo')).toHaveText('COSMIC SNAKE');
    await expect(page.locator('#mobile-showcase-title')).toHaveText('БОЛЬШОЕ ПРИКЛЮЧЕНИЕ ЖДЁТ!');
    await expect(page.locator('.mobile-desc').nth(0)).toHaveText('Эта игра создана исключительно для настольных устройств.');
    await expect(page.locator('.mobile-desc').nth(1)).toHaveText('Для лучшего игрового опыта откройте Universe на компьютере или ноутбуке.');
    const back = page.locator('#btn-mobile-back');
    await expect(back).toContainText('НАЗАД ВО ВСЕЛЕННУЮ');
    await expect(back).toHaveAttribute('href', 'https://ecomsys.github.io/cosmic-games/ru/');
    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth, w: innerWidth,
      showcase: document.querySelector('#mobile-showcase').scrollWidth,
      client: document.querySelector('#mobile-showcase').clientWidth,
    }));
    expect(overflow.doc).toBeLessThanOrEqual(overflow.w);
    expect(overflow.showcase).toBeLessThanOrEqual(overflow.client + 1);
  });
});

test.describe('real pickup audio output', () => {
  test('every ordinary fruit sends a clearly audible signal to the output and special prizes differ', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const api = window.__cosmicSnake;
      api.audio.setMusicEnabled(false);
      api.settings.set({ musicOn: false });
    });
    await page.click('[data-mode="classic"]');
    await page.click('#btn-start');
    await expect(page.locator('#screen-game')).toHaveClass(/show/);
    await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
    await page.waitForFunction(() => window.__cosmicSnake.audio.ctx?.state === 'running', null, { timeout: 4000 });
    await page.evaluate(() => {
      const a = window.__cosmicSnake.audio;
      // Audio-thread tap: inspects every rendered buffer, so no short peak
      // can be missed by main-thread timers. Its output stays silent, so the
      // normal master -> destination path is unchanged.
      const sp = a.ctx.createScriptProcessor(2048, 1, 1);
      window.__peakMax = 0;
      sp.onaudioprocess = (ev) => {
        const data = ev.inputBuffer.getChannelData(0);
        let p = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = Math.abs(data[i]);
          if (v > p) p = v;
        }
        if (p > window.__peakMax) window.__peakMax = p;
      };
      a.masterGain.connect(sp);
      sp.connect(a.ctx.destination);
      window.__startSampling = () => { window.__peakMax = 0; };
      window.__stopSampling = () => window.__peakMax;
      window.__sfxLog = [];
      const orig = a.playSfx.bind(a);
      a.playSfx = (name) => { window.__sfxLog.push(name); return orig(name); };
    });

    const measure = async (field, kind, expected) => {
      await page.evaluate(([f, k]) => {
        window.__startSampling();
        window.__sfxLog = [];
        const e = window.__cosmicSnake.engine();
        e.food = { x: 0, y: 0, kind: 'apple' };
        e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
        e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
        e.crystal = null; e.gold = null; e.starCore = null; e.shieldBonus = null; e.slowBonus = null;
        e.alive = true;
        if (f === 'food') e.food = { x: 9, y: 10, kind: k };
        else if (f === 'crystal') e.crystal = { x: 9, y: 10, kind: 'crystal', expiresAt: e.elapsed + 10 };
        else if (f === 'gold') e.gold = { x: 9, y: 10, kind: 'gold', expiresAt: e.elapsed + 15 };
        else if (f === 'shieldBonus') e.shieldBonus = { x: 9, y: 10, kind: 'shield', expiresAt: e.elapsed + 15 };
        else if (f === 'slowBonus') e.slowBonus = { x: 9, y: 10, kind: 'slow', expiresAt: e.elapsed + 15 };
      }, [field, kind]);
      await page.waitForFunction(([f]) => {
        const e = window.__cosmicSnake.engine();
        if (f === 'food') return window.__sfxLog.length > 0;
        if (f === 'crystal') return e.crystal === null;
        if (f === 'gold') return e.gold === null;
        if (f === 'shieldBonus') return e.shield === true;
        return e.slowUntil > e.elapsed + 5;
      }, [field], { timeout: 3000 });
      // Move the next random fruit out of the lane before sampling the tail.
      await page.evaluate(() => { window.__cosmicSnake.engine().food = { x: 0, y: 0, kind: 'apple' }; });
      await page.waitForTimeout(150);
      const peak = await page.evaluate(() => window.__stopSampling());
      const log = await page.evaluate(() => window.__sfxLog.slice());
      expect(log, `${kind} sound event`).toEqual([expected]);
      expect(peak, `${kind} real output signal`).toBeGreaterThan(0.04);
      return peak;
    };

    const pApple = await measure('food', 'apple', 'eat');
    const pStrawberry = await measure('food', 'strawberry', 'eat');
    const pOrange = await measure('food', 'orange', 'eat');
    const pCarrot = await measure('food', 'carrot', 'eat');
    const pCherry = await measure('food', 'cherry', 'eat');
    const pBanana = await measure('food', 'banana', 'eat');
    for (const [name, peak] of Object.entries({ apple: pApple, strawberry: pStrawberry, orange: pOrange, carrot: pCarrot, cherry: pCherry, banana: pBanana })) {
      expect(peak, `${name} audible`).toBeGreaterThan(0.06);
    }
    const pGold = await measure('gold', 'gold', 'eatSpecial');
    const pCrystal = await measure('crystal', 'crystal', 'crystal');
    const pShield = await measure('shieldBonus', 'shield', 'shieldGot');
    const pSlow = await measure('slowBonus', 'slow', 'bonus');
    for (const [name, peak] of Object.entries({ gold: pGold, crystal: pCrystal, shield: pShield, slow: pSlow })) {
      expect(peak, `${name} audible`).toBeGreaterThan(0.04);
    }

    // Three consecutive apple pickups: three signals, three sounds.
    const peaks = [];
    await page.evaluate(() => { window.__sfxLog = []; });
    for (let n = 0; n < 3; n += 1) {
      await page.evaluate(() => {
        window.__startSampling();
        const e = window.__cosmicSnake.engine();
        e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
        e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0; e.alive = true;
        e.crystal = null; e.gold = null; e.shieldBonus = null; e.slowBonus = null;
        e.food = { x: 9, y: 10, kind: 'apple' };
      });
      await page.waitForFunction((count) => window.__sfxLog.length >= count, n + 1, { timeout: 3000 });
      await page.evaluate(() => { window.__cosmicSnake.engine().food = { x: 0, y: 0, kind: 'apple' }; });
      await page.waitForTimeout(150);
      peaks.push(await page.evaluate(() => window.__stopSampling()));
    }
    const log = await page.evaluate(() => window.__sfxLog.slice());
    expect(log).toEqual(['eat', 'eat', 'eat']);
    expect(peaks.every(p => p > 0.06), `consecutive peaks ${peaks}`).toBe(true);
    expect(await page.evaluate(() => window.__cosmicSnake.audio.ctx.state)).toBe('running');
  });
});

test.describe('real level star rating', () => {
  async function finishThroughExit(page, { elapsed, scoreBeforeReward, fruitsEaten = null, expectVictory = true }) {
    const info = await page.evaluate(([time, scoreBefore, eaten]) => {
      const api = window.__cosmicSnake;
      const e = api.engine();
      const lv = e.level;
      e.elapsed = time;
      e.score = scoreBefore;
      e.fruitsEaten = eaten == null ? e.fruitsTarget : eaten;
      e.food = null;
      e.pendingGrowth = 0;
      e.alive = true;
      e.exitOpen = true;
      e.turnQueue.length = 0;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dy] of dirs) {
        const hx = e.exit.x - dx;
        const hy = e.exit.y - dy;
        if (hx < 0 || hy < 0 || hx >= 32 || hy >= 21) continue;
        if (e.obstacles.has(`${hx},${hy}`)) continue;
        e.snake = [[hx, hy], [hx - dx, hy - dy], [hx - 2 * dx, hy - 2 * dy]];
        e.direction = dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up';
        return { placed: true, reward: lv.reward, scoreBefore: e.score };
      }
      return { placed: false, reward: lv.reward, scoreBefore: e.score };
    }, [elapsed, scoreBeforeReward, fruitsEaten]);
    expect(info.placed).toBe(true);
    if (expectVictory) await expect(page.locator('#victory-overlay')).toHaveClass(/show/, { timeout: 6000 });
    else await expect(page.locator('#campaign-done-overlay')).toHaveClass(/show/, { timeout: 6000 });
    return info;
  }

  async function openLevel(page, id) {
    await page.evaluate((levelId) => {
      const c = window.__cosmicSnake.campaign;
      for (let i = 1; i < levelId; i += 1) c.completeLevel(i, 0, 1);
      window.__cosmicSnake.startLevel(levelId);
    }, id);
    await page.waitForFunction((levelId) => {
      const api = window.__cosmicSnake;
      return api.state() === 'playing' && api.engine().level?.id === levelId;
    }, id);
  }

  test('level 1 gives 1, 2 and 3 stars only for the matching result and keeps the best record', async ({ page }) => {
    await boot(page);
    await openLevel(page, 1);
    const th = await page.evaluate(() => window.__cosmicSnake.starThresholds(1));
    const reward = await page.evaluate(() => window.__cosmicSnake.engine().level.reward);

    // Minimal successful run: goal met, but slow and below the good score.
    await finishThroughExit(page, { elapsed: th.two.time + 5, scoreBeforeReward: th.two.score - reward - 1 });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(1);
    await expect(page.locator('#victory-stars .star.empty')).toHaveCount(2);
    await expect(page.locator('#victory-rating')).toHaveText('Level Completed!');
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(1))).toBe(1);
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.isUnlocked(2))).toBe(true);

    // Good run: good score and good time, but not the high score/time.
    await openLevel(page, 1);
    await finishThroughExit(page, { elapsed: th.two.time - 1, scoreBeforeReward: th.two.score - reward });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(2);
    await expect(page.locator('#victory-stars .star.empty')).toHaveCount(1);
    await expect(page.locator('#victory-rating')).toHaveText('Great Job!');
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(1))).toBe(2);

    // Excellent run: high score and the tight par time.
    await openLevel(page, 1);
    await finishThroughExit(page, { elapsed: th.three.time - 1, scoreBeforeReward: th.three.score - reward });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(3);
    await expect(page.locator('#victory-stars .star.empty')).toHaveCount(0);
    await expect(page.locator('#victory-rating')).toHaveText('Excellent!');
    await expect(page.locator('#victory-progress')).toContainText('Maximum result');
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(1))).toBe(3);
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.bestFor(1))).toBe(th.three.score);

    // Worse replay: this run shows 1 star, the stored record stays 3 stars and the old best score.
    await openLevel(page, 1);
    await finishThroughExit(page, { elapsed: th.two.time + 20, scoreBeforeReward: th.two.score - reward - 1 });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(1);
    await expect(page.locator('#victory-stars .star.empty')).toHaveCount(2);
    await expect(page.locator('#victory-best')).toContainText('3 of 3');
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(1))).toBe(3);
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.bestFor(1))).toBe(th.three.score);
    await page.click('#btn-victory-levels');
    await expect(page.locator('.level-card[data-level-id="1"]')).toHaveAttribute('data-stars', '3');
    await expect(page.locator('.level-card[data-level-id="1"] .lv-stars .star.filled')).toHaveCount(3);
  });

  test('a special level needs the high score for 3 stars and a better replay updates the reward', async ({ page }) => {
    await boot(page);
    await openLevel(page, 5);
    const th = await page.evaluate(() => window.__cosmicSnake.starThresholds(5));
    const reward = await page.evaluate(() => window.__cosmicSnake.engine().level.reward);
    expect(th.three.score).toBeGreaterThan(th.two.score);

    // Good time but ordinary fruit only: below the high score threshold, 2 stars.
    await finishThroughExit(page, { elapsed: th.three.time, scoreBeforeReward: th.two.score - reward });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(2);
    await expect(page.locator('#victory-stars .star.empty')).toHaveCount(1);
    await expect(page.locator('#victory-progress')).toContainText(String(th.three.score));
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(5))).toBe(2);

    // Adding the golden-fruit value reaches the high threshold: 3 stars and a new best.
    await openLevel(page, 5);
    await finishThroughExit(page, { elapsed: th.three.time - 1, scoreBeforeReward: th.three.score - reward });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(3);
    await expect(page.locator('#victory-rating')).toHaveText('Excellent!');
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(5))).toBe(3);
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.bestFor(5))).toBe(th.three.score);

    // A later worse run does not lower the stored 3 stars.
    await openLevel(page, 5);
    await finishThroughExit(page, { elapsed: th.two.time + 10, scoreBeforeReward: th.two.score - reward - 1 });
    await expect(page.locator('#victory-stars .star.filled')).toHaveCount(1);
    await expect(page.locator('#victory-best')).toContainText('3 of 3');
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(5))).toBe(3);
  });

  test('other campaign levels use their own thresholds and Classic has no star reward', async ({ page }) => {
    await boot(page);
    for (const id of [10, 15]) {
      await openLevel(page, id);
      const th = await page.evaluate((levelId) => window.__cosmicSnake.starThresholds(levelId), id);
      const reward = await page.evaluate(() => window.__cosmicSnake.engine().level.reward);
      // Three-star result must meet that level's own threshold.
      await finishThroughExit(page, { elapsed: th.three.time - 1, scoreBeforeReward: th.three.score - reward });
      await expect(page.locator('#victory-stars .star.filled')).toHaveCount(3);
      expect(await page.evaluate((levelId) => window.__cosmicSnake.campaign.starsFor(levelId), id)).toBe(3);
    }
    // Level 20 ends with the Campaign Complete dialog but still saves 3 stars.
    await openLevel(page, 20);
    const th20 = await page.evaluate(() => window.__cosmicSnake.starThresholds(20));
    const reward20 = await page.evaluate(() => window.__cosmicSnake.engine().level.reward);
    await finishThroughExit(page, { elapsed: th20.three.time - 1, scoreBeforeReward: th20.three.score - reward20, expectVictory: false });
    expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(20))).toBe(3);
    const before = await page.evaluate(() => window.__cosmicSnake.campaign.getAll());
    // Classic cannot earn campaign stars: force a game over and check it.
    await page.evaluate(() => window.__cosmicSnake.startGame('classic'));
    await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
    await page.evaluate(() => {
      const e = window.__cosmicSnake.engine();
      e.alive = false; e.causeOfDeath = 'wall';
    });
    await expect(page.locator('#gameover-overlay')).toHaveClass(/show/, { timeout: 4000 });
    const after = await page.evaluate(() => window.__cosmicSnake.campaign.getAll());
    expect(after.stars).toEqual(before.stars);
    expect(after.best).toEqual(before.best);
  });
});
