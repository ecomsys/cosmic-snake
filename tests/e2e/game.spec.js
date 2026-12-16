import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOk = page.locator('#btn-fullscreen-ok');
  if (await fsOk.isVisible().catch(() => false)) {
    await fsOk.click();
    await page.waitForTimeout(100);
  }
});

test('menu loads with mode switch and portal link', async ({ page }) => {
  await expect(page.locator('#btn-start')).toBeVisible();
  await expect(page.locator('[data-mode="arcade"]')).toBeVisible();
  const portal = page.locator('[data-portal]').first();
  await expect(portal).toHaveAttribute('href', /cosmic-games\/en\//);
});

test('start classic shows game screen and HUD', async ({ page }) => {
  await page.click('[data-mode="classic"]');
  await page.click('#btn-start');
  await expect(page.locator('#screen-game')).toHaveClass(/show/);
  await expect(page.locator('#hud-score')).toHaveText('0');
  await page.waitForTimeout(600);
  const head = await page.evaluate(() => window.__cosmicSnake.engine().snake[0]);
  expect(Array.isArray(head)).toBe(true);
});

test('pause and resume keeps state', async ({ page }) => {
  await page.click('[data-mode="classic"]');
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
});

test('settings open and close without overlay leak', async ({ page }) => {
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-overlay')).toHaveClass(/show/);
  await page.click('#btn-settings-close');
  await expect(page.locator('#settings-overlay')).not.toHaveClass(/show/);
  const bodyClass = await page.locator('body').getAttribute('class');
  expect(bodyClass || '').not.toContain('overlay-open');
});

test('records and rules open', async ({ page }) => {
  await page.click('#btn-records-menu');
  await expect(page.locator('#records-overlay')).toHaveClass(/show/);
  await page.click('#btn-records-close');
  await page.click('#btn-rules-menu');
  await expect(page.locator('#rules-overlay')).toHaveClass(/show/);
  await page.click('#btn-rules-close');
});

test('language switch updates URL and portal', async ({ page }) => {
  await page.goto('/en/');
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOkEn = page.locator('#btn-fullscreen-ok');
  if (await fsOkEn.isVisible().catch(() => false)) { await fsOkEn.click(); await page.waitForTimeout(100); }
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.click('#btn-settings-menu');
  await page.click('#set-lang-ru');
  await expect(page).toHaveURL(/\/ru\//);
  const portal = page.locator('[data-portal]').first();
  await expect(portal).toHaveAttribute('href', /cosmic-games\/ru\//);
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('install button hidden without beforeinstallprompt', async ({ page }) => {
  await expect(page.locator('#btn-install-menu')).toBeHidden();
});

test('wall death shows game over with score', async ({ page }) => {
  await page.click('[data-mode="classic"]');
  await page.click('#btn-start');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    const c = document.querySelector('#game-canvas');
    e.snake = [[31, 8], [30, 8], [29, 8], [28, 8], [27, 8]];
    e.direction = 'right'; e.turnQueue.length = 0;
  });
  await expect(page.locator('#gameover-overlay')).toHaveClass(/show/, { timeout: 5000 });
  await expect(page.locator('#go-score')).toHaveText(/^\d+$/);
});

test('back to universe button contains a left arrow before the label', async ({ page }) => {
  const back = page.locator('#screen-menu .menu-corner-btn');
  await expect(back).toBeVisible();
  const arrow = back.locator('svg.back-arrow');
  await expect(arrow).toBeVisible();
  const b = await back.boundingBox();
  const a = await arrow.boundingBox();
  expect(b).not.toBeNull(); expect(a).not.toBeNull();
  expect(a.x).toBeGreaterThanOrEqual(b.x);
  expect(a.x + a.width).toBeLessThan(b.x + b.width / 2); // arrow is left of the text
  const label = await back.locator('span').boundingBox();
  expect(label.x).toBeGreaterThan(a.x + a.width);
});

test('level picker shows 20 cards with shape names and keeps Back visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('[data-mode="arcade"]');
  await page.click('#btn-choose-level');
  await expect(page.locator('#levels-overlay')).toHaveClass(/show/);
  const cards = page.locator('#levels-grid .level-card');
  await expect(cards).toHaveCount(20);
  await expect(cards.nth(0).locator('.lv-shape')).toHaveText('Rounded Hall');
  await expect(cards.nth(1).locator('.lv-shape')).toHaveText('Crossroads');
  await expect(cards.nth(19).locator('.lv-shape')).toHaveText('Star Core');
  const close = await page.locator('#btn-levels-close').boundingBox();
  expect(close.y + close.height).toBeLessThanOrEqual(900);
  await expect(page.locator('#btn-levels-close')).toBeInViewport();
});

test('arcade level uses its own arena bounds, fills the stage and scales larger than Classic', async ({ page }) => {
  await page.evaluate(() => { const c = window.__cosmicSnake.campaign; for (let i = 1; i <= 20; i += 1) c.completeLevel(i, 0, 1); });
  await page.evaluate(() => window.__cosmicSnake.startLevel(1));
  await expect(page.locator('#screen-game')).toHaveClass(/show/);
  await expect(page.locator('#hud-arena')).toHaveText('Rounded Hall');
  await page.waitForTimeout(200);
  const arcade = await page.evaluate(() => {
    const { renderer } = window.__cosmicSnake;
    const c = document.querySelector('#game-canvas').getBoundingClientRect();
    const s = document.querySelector('#stage').getBoundingClientRect();
    return { view: renderer.view, canvas: { x: c.x, y: c.y, w: c.width, h: c.height }, stage: { x: s.x, y: s.y, w: s.width, h: s.height } };
  });
  expect(arcade.view.bounds).toMatchObject({ minX: 4, minY: 2, maxX: 27, maxY: 18, cols: 24, rows: 17 });
  expect(arcade.view.cell).toBeGreaterThan(30);
  expect(arcade.canvas.w).toBeCloseTo(arcade.stage.w, 0);
  expect(arcade.canvas.h).toBeCloseTo(arcade.stage.h, 0);
  expect(arcade.canvas.x).toBeCloseTo(arcade.stage.x, 0);
  expect(arcade.canvas.y).toBeCloseTo(arcade.stage.y, 0);
  // Arena fits fully inside the canvas without horizontal/vertical distortion.
  const left = arcade.view.ox + arcade.view.bounds.minX * arcade.view.cell;
  const top = arcade.view.oy + arcade.view.bounds.minY * arcade.view.cell;
  expect(left).toBeGreaterThanOrEqual(0);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(left + arcade.view.arenaW).toBeLessThanOrEqual(arcade.view.width + 1);
  expect(top + arcade.view.arenaH).toBeLessThanOrEqual(arcade.view.height + 1);
  expect(arcade.view.arenaW / arcade.view.cols).toBeCloseTo(arcade.view.arenaH / arcade.view.rows, 6);

  await page.evaluate(() => window.__cosmicSnake.startGame('classic'));
  await page.waitForTimeout(150);
  const classic = await page.evaluate(() => ({ cell: window.__cosmicSnake.renderer.view.cell, bounds: window.__cosmicSnake.renderer.view.bounds }));
  expect(arcade.view.cell).toBeGreaterThan(classic.cell * 1.1);
  expect(classic.bounds).toMatchObject({ minX: 0, minY: 0, maxX: 31, maxY: 20, cols: 32, rows: 21 });
});

test('eating an apple triggers the bite animation, floating score and one scoring event', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.__cosmicSnake.campaign;
    c.completeLevel(1, 0, 1); c.completeLevel(2, 0, 1);
    window.__cosmicSnake.startLevel(1);
  });
  await expect(page.locator('#screen-game')).toHaveClass(/show/);
  await page.waitForTimeout(120);
  const before = await page.evaluate(() => {
    const api = window.__cosmicSnake; const e = api.engine();
    window.__eaten = null;
    const [hx, hy] = e.snake[0];
    e.direction = 'right'; e.turnQueue.length = 0;
    e.food = { x: hx + 1, y: hy, kind: 'apple' };
    return { score: e.score, length: e.snake.length };
  });
  await page.waitForFunction(() => {
    const api = window.__cosmicSnake;
    if (api.anims.active && !window.__eaten) {
      window.__eaten = { variant: api.anims.active.variant, progress: api.anims.progress, pose: api.anims.getHeadPose() };
    }
    return api.particles.texts.some(t => t.active && t.text === 'APPLE +10');
  }, null, { timeout: 2500 });
  const after = await page.evaluate(() => {
    const api = window.__cosmicSnake; const e = api.engine();
    return {
      score: e.score, length: e.snake.length,
      texts: api.particles.texts.filter(t => t.active).map(t => t.text),
      eaten: window.__eaten,
    };
  });
  expect(after.score).toBe(before.score + 10);
  expect(after.texts).toContain('APPLE +10');
  // Growth is applied on the following move, keeping the body animation smooth.
  await page.waitForFunction((len) => window.__cosmicSnake.engine().snake.length === len + 1, before.length, { timeout: 2000 });
  expect(after.eaten).not.toBeNull();
  expect(after.eaten.variant).toBe('fruit');
  expect(after.eaten.progress).toBeGreaterThan(0);
  expect(after.eaten.progress).toBeLessThan(1);
  expect(after.eaten.pose.mouthOpen !== 0 || after.eaten.pose.stretchX !== 0 || after.eaten.pose.bulge !== 0).toBe(true);
  // The animation completes and the head returns to idle.
  await page.waitForFunction(() => window.__cosmicSnake.anims.active === null, null, { timeout: 2000 });
  const idle = await page.evaluate(() => window.__cosmicSnake.anims.getHeadPose());
  expect(idle.mouthOpen).toBe(0);
  expect(idle.bulge).toBe(0);
});
