import { test, expect } from '@playwright/test';

async function boot(page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOk = page.locator('#btn-fullscreen-ok');
  if (await fsOk.isVisible().catch(() => false)) {
    await fsOk.click();
    await page.waitForTimeout(100);
    await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout: 2000 }).catch(() => {});
  }
}

async function selected(page) {
  return page.evaluate(() => {
    const el = document.querySelector('.kbd-selected');
    if (!el) return null;
    return el.id || el.dataset.mode || el.dataset.levelId || el.textContent.trim();
  });
}

async function startClassic(page) {
  await page.click('[data-mode="classic"]');
  await page.click('#btn-start');
  await expect(page.locator('#screen-game')).toHaveClass(/show/);
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
}

async function forceVictory(page, elapsed, totalScore = null) {
  await page.evaluate(([time, score]) => {
    const api = window.__cosmicSnake;
    const e = api.engine();
    e.fruitsEaten = e.fruitsTarget;
    e.food = null;
    e.exitOpen = true;
    e.elapsed = time;
    if (score != null) e.score = Math.max(0, score - (e.level.reward || 0));
    e.alive = true;
    e.pendingGrowth = 0;
    e.snake = [[23, 10], [22, 10], [21, 10], [20, 10], [19, 10]];
    e.direction = 'right';
    e.turnQueue.length = 0;
  }, [elapsed, totalScore]);
  await expect(page.locator('#victory-overlay')).toHaveClass(/show/, { timeout: 6000 });
}

test.beforeEach(async ({ page }) => {
  await boot(page);
});

test('HUD has only Fullscreen and Pause; music lives in Settings and does not disable SFX', async ({ page }) => {
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-overlay')).toHaveClass(/show/);
  await page.locator('#set-music').uncheck();
  await expect(page.locator('#set-music')).not.toBeChecked();
  await page.click('#btn-settings-close');

  await startClassic(page);
  await expect(page.locator('#hud .hud-buttons button')).toHaveCount(2);
  await expect(page.locator('#btn-music-hud')).toHaveCount(0);
  await expect(page.locator('#btn-fullscreen-hud')).toBeVisible();
  await expect(page.locator('#btn-pause-hud')).toBeVisible();

  const state = await page.evaluate(() => {
    const api = window.__cosmicSnake;
    return {
      musicOn: api.settings.get('musicOn'),
      sfxOn: api.settings.get('sfxOn'),
      musicEnabled: api.audio.musicEnabled,
      sfxEnabled: api.audio.sfxEnabled,
      sfxBus: api.audio.sfxBusLevel(),
    };
  });
  expect(state.musicOn).toBe(false);
  expect(state.sfxOn).toBe(true);
  expect(state.musicEnabled).toBe(false);
  expect(state.sfxEnabled).toBe(true);
  expect(state.sfxBus).toBeGreaterThan(0);
});

test('Fullscreen HUD button enters, exits and stays in sync with the browser', async ({ page }) => {
  await startClassic(page);
  // Starting the game requests fullscreen; the browser state is the source of truth.
  await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout: 4000 });
  expect(await page.evaluate(() => document.querySelector('#set-fullscreen').checked)).toBe(true);

  await page.click('#btn-fullscreen-hud');
  await page.waitForFunction(() => !document.fullscreenElement);
  expect(await page.evaluate(() => document.querySelector('#set-fullscreen').checked)).toBe(false);

  await page.click('#btn-fullscreen-hud');
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  expect(await page.evaluate(() => document.querySelector('#set-fullscreen').checked)).toBe(true);

  await page.waitForTimeout(200);
  const fit = await page.evaluate(() => {
    const c = document.querySelector('#game-canvas').getBoundingClientRect();
    const s = document.querySelector('#stage').getBoundingClientRect();
    return { dx: Math.abs(c.x - s.x), dy: Math.abs(c.y - s.y), dw: Math.abs(c.width - s.width), dh: Math.abs(c.height - s.height) };
  });
  expect(fit.dx).toBeLessThanOrEqual(1);
  expect(fit.dy).toBeLessThanOrEqual(1);
  expect(fit.dw).toBeLessThanOrEqual(1);
  expect(fit.dh).toBeLessThanOrEqual(1);
});

test('mouse Pause and Resume continue the same run', async ({ page }) => {
  await startClassic(page);
  await page.waitForTimeout(200);
  await page.evaluate(() => { window.__cosmicSnake.engine().score = 61; });
  await page.waitForTimeout(120);
  await page.click('#btn-pause-hud');
  await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('paused');
  await expect(page.locator('#btn-resume')).toHaveClass(/kbd-selected/);
  const frozen = await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    return { score: e.score, head: e.snake[0].slice(), len: e.snake.length };
  });
  await page.waitForTimeout(320);
  const still = await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    return { score: e.score, head: e.snake[0].slice(), len: e.snake.length };
  });
  expect(still).toEqual(frozen);

  await page.click('#btn-resume');
  await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('playing');
  expect(await page.evaluate(() => window.__cosmicSnake.engine().score)).toBe(61);
  await page.waitForFunction((head) => {
    const e = window.__cosmicSnake.engine();
    return e.snake[0][0] !== head[0] || e.snake[0][1] !== head[1];
  }, frozen.head, { timeout: 3000 });
});

test('Space pauses and resumes, never activates a focused HUD button', async ({ page }) => {
  await startClassic(page);
  await page.waitForTimeout(200);
  await page.evaluate(() => { window.__cosmicSnake.engine().score = 47; document.querySelector('#btn-fullscreen-hud').focus(); });
  await page.keyboard.press('Space');
  await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('paused');
  await expect(page.locator('#btn-resume')).toHaveClass(/kbd-selected/);
  // Space did not click the focused Fullscreen button.
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  const frozen = await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    return { score: e.score, head: e.snake[0].slice() };
  });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    return { score: e.score, head: e.snake[0].slice() };
  })).toEqual(frozen);

  await page.keyboard.press('Space');
  await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('playing');
  await page.waitForFunction((head) => {
    const e = window.__cosmicSnake.engine();
    return e.snake[0][0] !== head[0] || e.snake[0][1] !== head[1];
  }, frozen.head, { timeout: 3000 });
});

test('main menu keyboard navigation: arrows, Enter and Space; focus leaves the hidden menu', async ({ page }) => {
  expect(await selected(page)).toBe('btn-start');
  const outline = await page.locator('#btn-start').evaluate(el => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');

  await page.keyboard.press('ArrowUp');
  expect(await selected(page)).toBe('arcade');
  await page.keyboard.press('ArrowRight');
  expect(await selected(page)).toBe('classic');
  await page.keyboard.press('ArrowLeft');
  expect(await selected(page)).toBe('arcade');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.__cosmicSnake.screens.mode)).toBe('arcade');
  await expect(page.locator('#btn-choose-level')).toBeVisible();
  expect(await selected(page)).toBe('arcade');

  await page.keyboard.press('ArrowRight');
  expect(await selected(page)).toBe('classic');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('btn-choose-level');
  await page.keyboard.press('Enter');
  await expect(page.locator('#levels-overlay')).toHaveClass(/show/);
  expect(await selected(page)).toBe('1');
  await page.keyboard.press('Escape');
  await expect(page.locator('#levels-overlay')).not.toHaveClass(/show/);
  expect(await selected(page)).toBe('btn-start');

  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  expect(await page.evaluate(() => window.__cosmicSnake.engine().level?.id)).toBe(1);
  const focusInHidden = await page.evaluate(() => {
    const a = document.activeElement;
    if (!a) return false;
    return Boolean(a.closest('#screen-menu') || a.closest('.overlay:not(.show)'));
  });
  expect(focusInHidden).toBe(false);
});

test('locked level cards are skipped and cannot start from the keyboard', async ({ page }) => {
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#levels-overlay')).toHaveClass(/show/);
  const card2 = page.locator('.level-card[data-level-id="2"]');
  await expect(card2).toBeDisabled();
  expect(await selected(page)).toBe('1');
  await page.keyboard.press('ArrowRight');
  expect(await selected(page)).toBe('1');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  expect(await page.evaluate(() => window.__cosmicSnake.engine().level?.id)).toBe(1);
  expect(await page.evaluate(() => window.__cosmicSnake.campaign.isCompleted(2))).toBe(false);
});

test('unlocked level cards move with arrows in a grid and Enter launches the selected level', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    const c = window.__cosmicSnake.campaign;
    for (let i = 1; i <= 20; i += 1) c.completeLevel(i, 0, 1);
  });
  await page.click('[data-mode="arcade"]');
  await page.click('#btn-choose-level');
  await expect(page.locator('#levels-overlay')).toHaveClass(/show/);
  expect(await selected(page)).toBe('1');
  await page.keyboard.press('ArrowRight');
  expect(await selected(page)).toBe('2');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('7');
  await page.keyboard.press('ArrowLeft');
  expect(await selected(page)).toBe('6');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  expect(await page.evaluate(() => window.__cosmicSnake.engine().level?.id)).toBe(6);
});

test('pause dialog keyboard: arrows, Enter resumes, confirmation returns to pause safely', async ({ page }) => {
  await startClassic(page);
  await page.evaluate(() => { window.__cosmicSnake.engine().score = 73; });
  await page.keyboard.press('Space');
  await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  expect(await selected(page)).toBe('btn-resume');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('btn-pause-settings');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('btn-restart');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('btn-quit-menu');
  await page.keyboard.press('Enter');
  await expect(page.locator('#quit-confirm')).toHaveClass(/show/);
  expect(await selected(page)).toBe('btn-quit-no');
  await page.keyboard.press('ArrowRight');
  expect(await selected(page)).toBe('btn-quit-yes');
  await page.keyboard.press('ArrowLeft');
  expect(await selected(page)).toBe('btn-quit-no');
  await page.keyboard.press('Enter');
  await expect(page.locator('#quit-confirm')).not.toHaveClass(/show/);
  await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  // Selection moved back into the still-open pause dialog, not a hidden button.
  expect(await selected(page)).toBe('btn-resume');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('playing');
  expect(await page.evaluate(() => window.__cosmicSnake.engine().score)).toBe(73);
});

test('Game Over dialog keyboard: Retry then Main Menu', async ({ page }) => {
  await startClassic(page);
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[31, 8], [30, 8], [29, 8], [28, 8], [27, 8]];
    e.direction = 'right'; e.turnQueue.length = 0;
  });
  await expect(page.locator('#gameover-overlay')).toHaveClass(/show/, { timeout: 5000 });
  expect(await selected(page)).toBe('btn-play-again');
  await expect(page.locator('#gameover-overlay .modal-emblem')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  expect(await selected(page)).toBe('btn-gameover-menu');
  await page.keyboard.press('ArrowLeft');
  expect(await selected(page)).toBe('btn-play-again');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  await expect(page.locator('#gameover-overlay')).not.toHaveClass(/show/);

  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[31, 8], [30, 8], [29, 8], [28, 8], [27, 8]];
    e.direction = 'right'; e.turnQueue.length = 0;
  });
  await expect(page.locator('#gameover-overlay')).toHaveClass(/show/, { timeout: 5000 });
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('btn-gameover-menu');
  await page.keyboard.press('Enter');
  await expect(page.locator('#screen-menu')).toHaveClass(/show/);
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('menu');
  expect(await selected(page)).toBe('btn-start');
});

test('Arcade level clears in the real loop: fruit target, exit opening, tunnel entry, Victory', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.__cosmicSnake.campaign;
    c.completeLevel(1, 0, 1); c.completeLevel(2, 0, 1);
    window.__cosmicSnake.startLevel(1);
  });
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  const target = await page.evaluate(() => window.__cosmicSnake.engine().fruitsTarget);
  for (let n = 1; n <= target; n += 1) {
    await page.evaluate(() => {
      const e = window.__cosmicSnake.engine();
      e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
      e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
      e.food = { x: 9, y: 10, kind: 'apple' };
    });
    await page.waitForFunction((count) => window.__cosmicSnake.engine().fruitsEaten >= count, n, { timeout: 3000 });
  }
  await page.waitForFunction(() => window.__cosmicSnake.engine().exitOpen);
  await expect(page.locator('#hud-goal')).toHaveClass(/open/);
  await expect(page.locator('#hud-goal')).toContainText('Exit open');
  // The objective alone does not finish the level: state is still playing.
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('playing');

  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.food = null;
    e.pendingGrowth = 0;
    e.snake = [[23, 10], [22, 10], [21, 10], [20, 10], [19, 10]];
    e.direction = 'right'; e.turnQueue.length = 0;
  });
  await expect(page.locator('#victory-overlay')).toHaveClass(/show/, { timeout: 6000 });
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('victory');
  await expect(page.locator('#victory-overlay .modal-emblem')).toBeVisible();
  await expect(page.locator('#victory-stars .star.filled')).toHaveCount(3);
  expect(await page.evaluate(() => window.__cosmicSnake.campaign.isUnlocked(2))).toBe(true);
});

test('Victory and Campaign show the same stored stars; a worse replay never lowers them', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.__cosmicSnake.campaign;
    c.completeLevel(1, 0, 1); c.completeLevel(2, 0, 1);
    window.__cosmicSnake.startLevel(1);
  });
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  await forceVictory(page, 15, 200);
  expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(1))).toBe(3);
  await expect(page.locator('#victory-stars .star.filled')).toHaveCount(3);
  expect(await selected(page)).toBe('btn-next-level');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('btn-replay-level');
  await page.keyboard.press('ArrowUp');
  expect(await selected(page)).toBe('btn-next-level');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  expect(await page.evaluate(() => window.__cosmicSnake.engine().level?.id)).toBe(2);

  // Replay level 1 with a much slower time: this run earns 1 star, the Victory
  // dialog shows that real result while the stored best stays 3.
  await page.evaluate(() => window.__cosmicSnake.startLevel(1));
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  await forceVictory(page, 9999, 200);
  expect(await page.evaluate(() => window.__cosmicSnake.campaign.starsFor(1))).toBe(3);
  await expect(page.locator('#victory-stars .star.filled')).toHaveCount(1);
  await expect(page.locator('#victory-stars .star.empty')).toHaveCount(2);
  await expect(page.locator('#victory-rating')).toHaveText('Level Completed!');
  await expect(page.locator('#victory-best')).toContainText('3 of 3');
  await expect(page.locator('#victory-overlay')).toHaveClass(/show/);

  // Level Select opened from Victory keeps the stored 3 stars and returns to Victory.
  await page.keyboard.press('ArrowDown'); // Replay
  await page.keyboard.press('ArrowDown'); // Level Select
  expect(await selected(page)).toBe('btn-victory-levels');
  await page.keyboard.press('Enter');
  await expect(page.locator('#levels-overlay')).toHaveClass(/show/);
  const card1 = page.locator('.level-card[data-level-id="1"]');
  await expect(card1).toHaveAttribute('data-stars', '3');
  await expect(card1.locator('.lv-stars .star.filled')).toHaveCount(3);
  await page.click('#btn-levels-close');
  await expect(page.locator('#victory-overlay')).toHaveClass(/show/);
  // Returning to Victory keeps showing the result of the last run (1 star),
  // while the level card still holds the saved best of 3.
  await expect(page.locator('#victory-stars .star.filled')).toHaveCount(1);
  await expect(page.locator('#victory-stars .star.empty')).toHaveCount(2);
  await expect(page.locator('#victory-best')).toContainText('3 of 3');

  // Stars survive a reload (localStorage).
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOk0 = page.locator('#btn-fullscreen-ok');
  if (await fsOk0.isVisible().catch(() => false)) { await fsOk0.click(); await page.waitForTimeout(100); }
  await page.click('[data-mode="arcade"]');
  await page.click('#btn-choose-level');
  await expect(page.locator('.level-card[data-level-id="1"]')).toHaveAttribute('data-stars', '3');
  await expect(page.locator('.level-card[data-level-id="1"] .lv-stars .star.filled')).toHaveCount(3);
});

test('Settings keyboard navigation toggles controls, adjusts sliders and persists after reload', async ({ page }) => {
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-overlay')).toHaveClass(/show/);
  expect(await selected(page)).toBe('set-music');
  await page.keyboard.press('Space');
  await expect(page.locator('#set-music')).not.toBeChecked();
  expect(await page.evaluate(() => window.__cosmicSnake.settings.get('musicOn'))).toBe(false);

  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('set-music-vol');
  const beforeVol = await page.locator('#set-music-vol').inputValue();
  await page.keyboard.press('ArrowLeft');
  const afterVol = await page.locator('#set-music-vol').inputValue();
  expect(Number(afterVol)).toBeCloseTo(Number(beforeVol) - 0.01, 5);
  expect(await page.evaluate(() => window.__cosmicSnake.settings.get('musicVolume'))).toBeCloseTo(Number(afterVol), 5);

  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('set-sfx');
  await page.keyboard.press('ArrowDown');
  expect(await selected(page)).toBe('set-sfx-vol');
  const sfxBefore = await page.locator('#set-sfx-vol').inputValue();
  await page.keyboard.press('ArrowRight');
  const sfxAfter = await page.locator('#set-sfx-vol').inputValue();
  expect(Number(sfxAfter)).toBeCloseTo(Number(sfxBefore) + 0.01, 5);
  await expect(page.locator('#set-sfx')).toBeChecked();

  // Navigate to Close and activate with Enter.
  await page.keyboard.press('ArrowDown'); // fullscreen
  await page.keyboard.press('ArrowDown'); // EN
  await page.keyboard.press('ArrowDown'); // RU
  await page.keyboard.press('ArrowDown'); // Close (App row hidden without prompt)
  expect(await selected(page)).toBe('btn-settings-close');
  await page.keyboard.press('Enter');
  await expect(page.locator('#settings-overlay')).not.toHaveClass(/show/);

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cosmic-snake.settings.v1')));
  expect(stored.musicOn).toBe(false);
  expect(stored.sfxOn).toBe(true);
  expect(stored.musicVolume).toBeCloseTo(Number(afterVol), 5);
  expect(stored.sfxVolume).toBeCloseTo(Number(sfxAfter), 5);

  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOk1 = page.locator('#btn-fullscreen-ok');
  if (await fsOk1.isVisible().catch(() => false)) { await fsOk1.click(); await page.waitForTimeout(100); }
  await page.click('#btn-settings-menu');
  await expect(page.locator('#set-music')).not.toBeChecked();
  await expect(page.locator('#set-sfx')).toBeChecked();
  expect(Number(await page.locator('#set-music-vol').inputValue())).toBeCloseTo(Number(afterVol), 5);
  expect(Number(await page.locator('#set-sfx-vol').inputValue())).toBeCloseTo(Number(sfxAfter), 5);
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-overlay')).not.toHaveClass(/show/);
});

test('Records shows only saved results, separates modes, survives language switch and reload', async ({ page }) => {
  await page.click('#btn-records-menu');
  await expect(page.locator('#records-overlay')).toHaveClass(/show/);
  await expect(page.locator('#rec-classic')).toHaveText('0');
  await expect(page.locator('#records-last tbody tr')).toHaveCount(1);
  await expect(page.locator('#records-last tbody')).toContainText('No games yet');
  expect(await selected(page)).toBe('btn-records-close');
  await page.keyboard.press('Space');
  await expect(page.locator('#records-overlay')).not.toHaveClass(/show/);

  await page.evaluate(() => {
    const r = window.__cosmicSnake.records;
    r.recordGame({ mode: 'classic', score: 320, length: 21 });
    r.recordGame({ mode: 'arcade', score: 1850, length: 33, levelId: 7, won: true });
    r.recordGame({ mode: 'classic', score: 180, length: 15 });
  });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOk2 = page.locator('#btn-fullscreen-ok');
  if (await fsOk2.isVisible().catch(() => false)) { await fsOk2.click(); await page.waitForTimeout(100); }
  await page.click('#btn-records-menu');
  await expect(page.locator('#rec-classic')).toHaveText('320');
  await expect(page.locator('#rec-arcade')).toHaveText('1850');
  await expect(page.locator('#rec-maxlen')).toHaveText('33');
  await expect(page.locator('#rec-played')).toHaveText('3');
  await expect(page.locator('.record-card.record-classic')).toBeVisible();
  await expect(page.locator('.record-card.record-arcade')).toBeVisible();
  await expect(page.locator('#records-last tbody tr')).toHaveCount(3);
  await expect(page.locator('#records-last tbody tr').nth(1)).toContainText('L7');
  await expect(page.locator('#records-last .mode-badge')).toHaveCount(3);
  await page.click('#btn-records-close');

  await page.click('#menu-lang-ru');
  await expect(page).toHaveURL(/\/ru\//);
  await page.click('#btn-records-menu');
  await expect(page.locator('#records-overlay .modal-title')).toHaveText('Рекорды');
  await expect(page.locator('#rec-classic')).toHaveText('320');
  await expect(page.locator('#rec-arcade')).toHaveText('1850');
  await expect(page.locator('#records-last tbody tr')).toHaveCount(3);
  await expect(page.locator('#records-last tbody')).toContainText('Classic');
});

test('Install App: unavailable row is hidden, available prompts, accepted and appinstalled show Installed', async ({ page }) => {
  await expect(page.locator('#btn-install-menu')).toBeHidden();
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-app-row')).toBeHidden();
  await expect(page.locator('#btn-install-settings')).toBeHidden();
  await expect(page.locator('#install-status-settings')).toBeHidden();
  await page.click('#btn-settings-close');

  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = async () => { window.__promptCalled = (window.__promptCalled || 0) + 1; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.__installEvent = e;
    window.dispatchEvent(e);
  });
  await expect(page.locator('#btn-install-menu')).toBeVisible();
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-app-row')).toBeVisible();
  await expect(page.locator('#btn-install-settings')).toBeVisible();
  await expect(page.locator('#btn-install-settings')).toBeEnabled();
  await expect(page.locator('#install-status-settings')).toBeHidden();
  await page.click('#btn-install-settings');
  await expect(page.locator('#install-status-settings')).toBeVisible();
  await expect(page.locator('#install-status-settings')).toHaveText('Installed');
  await expect(page.locator('#btn-install-settings')).toBeHidden();
  expect(await page.evaluate(() => window.__promptCalled)).toBe(1);
  await page.click('#btn-settings-close');
  await expect(page.locator('#btn-install-menu')).toBeHidden();

  // Re-opening Settings keeps the Installed status.
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-app-row')).toBeVisible();
  await expect(page.locator('#install-status-settings')).toHaveText('Installed');
  await expect(page.locator('#btn-install-settings')).toBeHidden();
  await page.click('#btn-settings-close');

  // A fresh page + appinstalled event also hides the install button.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__cosmicSnake));
  await page.waitForTimeout(150);
  const fsOk3 = page.locator('#btn-fullscreen-ok');
  if (await fsOk3.isVisible().catch(() => false)) { await fsOk3.click(); await page.waitForTimeout(100); }
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = async () => {};
    e.userChoice = Promise.resolve({ outcome: 'dismissed' });
    window.dispatchEvent(e);
    window.dispatchEvent(new Event('appinstalled'));
  });
  await expect(page.locator('#btn-install-menu')).toBeHidden();
  await page.click('#btn-settings-menu');
  await expect(page.locator('#settings-app-row')).toBeVisible();
  await expect(page.locator('#install-status-settings')).toHaveText('Installed');
  await expect(page.locator('#btn-install-settings')).toBeHidden();
});

test('How to Play has full EN/RU sections, real item icons and scrollable keyboard access', async ({ page }) => {
  await page.click('#btn-rules-menu');
  await expect(page.locator('#rules-overlay')).toHaveClass(/show/);
  await expect(page.locator('#rules-title')).toHaveText('How to Play');
  await expect(page.locator('#rules-scroll .rules-section h3')).toHaveCount(5);
  await expect(page.locator('#rules-items .rule-item')).toHaveCount(11);
  await expect(page.locator('#rules-items .item-icon')).toHaveCount(11);
  const icons = await page.evaluate(() => [...document.querySelectorAll('#rules-items .item-icon')].map(c => c.toDataURL().length));
  expect(icons.every(len => len > 2000)).toBe(true);
  await expect(page.locator('#rules-overlay')).toContainText('Important: completing the fruit objective does not finish the level');
  await expect(page.locator('#rules-overlay')).toContainText('Fullscreen toggles the browser fullscreen mode');
  await expect(page.locator('#rules-items')).toContainText('Energy Crystal');
  await expect(page.locator('#rules-items')).toContainText('Star Core');
  await expect(page.locator('#rules-items')).toContainText('Shield');
  await expect(page.locator('#rules-items')).toContainText('Slow');

  expect(await selected(page)).toBe('btn-rules-close');
  const scroll0 = await page.locator('#rules-scroll').evaluate(el => el.scrollTop);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('PageDown');
  const scroll1 = await page.locator('#rules-scroll').evaluate(el => el.scrollTop);
  expect(scroll1).toBeGreaterThan(scroll0);
  await page.keyboard.press('Enter');
  await expect(page.locator('#rules-overlay')).not.toHaveClass(/show/);

  // Russian version: all text and item names are localized, no English item names remain.
  await page.click('#menu-lang-ru');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.click('#btn-rules-menu');
  await expect(page.locator('#rules-title')).toHaveText('Как играть');
  await expect(page.locator('#rules-scroll .rules-section h3')).toHaveCount(5);
  await expect(page.locator('#rules-items .rule-item')).toHaveCount(11);
  const names = await page.locator('#rules-items .rule-item-name').allTextContents();
  expect(names).toContain('Яблоко');
  expect(names).toContain('Щит');
  expect(names).toContain('Замедление');
  expect(names.join(' ')).not.toContain('Apple');
  expect(names.join(' ')).not.toContain('Shield');
  await expect(page.locator('#rules-overlay')).toContainText('выполнение цели по фруктам не завершает уровень');
  await expect(page.locator('#rules-overlay')).toContainText('Музыка настраивается');
  await page.click('#btn-rules-close');
});

test('all 20 level cards show real, distinct previews and keep Back visible with a left arrow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('[data-mode="arcade"]');
  await page.click('#btn-choose-level');
  await expect(page.locator('#levels-overlay')).toHaveClass(/show/);
  const cards = page.locator('#levels-grid .level-card');
  await expect(cards).toHaveCount(20);
  const previews = await page.evaluate(() => [...document.querySelectorAll('#levels-grid .lv-preview')].map(c => ({
    w: c.width, h: c.height, data: c.toDataURL(),
  })));
  expect(previews).toHaveLength(20);
  expect(previews.every(p => p.w > 200 && p.h > 120 && p.data.length > 3000)).toBe(true);
  expect(new Set(previews.map(p => p.data)).size).toBe(20);
  for (const card of await cards.all()) {
    await expect(card.locator('.lv-num')).toBeVisible();
    await expect(card.locator('.lv-name')).not.toBeEmpty();
    await expect(card.locator('.lv-desc')).not.toBeEmpty();
    await expect(card.locator('.lv-status')).not.toBeEmpty();
    await expect(card.locator('.lv-stars .star')).toHaveCount(3);
  }
  await expect(cards.nth(0).locator('.lv-status')).toHaveText('Available');
  await expect(cards.nth(1).locator('.lv-status')).toHaveText('Locked');

  const back = page.locator('#btn-levels-close');
  await expect(back).toBeInViewport();
  const arrow = back.locator('svg.back-arrow');
  await expect(arrow).toBeVisible();
  const [bb, ab, lb] = await Promise.all([back.boundingBox(), arrow.boundingBox(), back.locator('span').boundingBox()]);
  expect(ab.x).toBeGreaterThanOrEqual(bb.x);
  expect(ab.x + ab.width).toBeLessThan(lb.x);

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(250);
  await expect(back).toBeInViewport();
  await page.locator('#levels-grid').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(cards.nth(19)).toBeInViewport();
  const count = await page.evaluate(() => window.__cosmicSnake.LEVELS.length);
  expect(count).toBe(20);
});

test('animated starfield runs on menu, level select and game; reduced motion renders one static frame', async ({ page }) => {
  const first = await page.evaluate(() => ({ run: window.__cosmicSnake.starfield.running, frames: window.__cosmicSnake.starfield.frameCount }));
  expect(first.run).toBe(true);
  await page.waitForTimeout(320);
  const second = await page.evaluate(() => ({ run: window.__cosmicSnake.starfield.running, frames: window.__cosmicSnake.starfield.frameCount }));
  expect(second.frames).toBeGreaterThan(first.frames + 3);
  const data1 = await page.locator('#bg-canvas').evaluate(c => c.toDataURL());
  await page.waitForTimeout(180);
  const data2 = await page.locator('#bg-canvas').evaluate(c => c.toDataURL());
  expect(data2).not.toBe(data1);

  await page.click('[data-mode="arcade"]');
  await page.click('#btn-choose-level');
  const beforeLevels = await page.evaluate(() => window.__cosmicSnake.starfield.frameCount);
  await page.waitForTimeout(220);
  const afterLevels = await page.evaluate(() => ({ frames: window.__cosmicSnake.starfield.frameCount, run: window.__cosmicSnake.starfield.running }));
  expect(afterLevels.run).toBe(true);
  expect(afterLevels.frames).toBeGreaterThan(beforeLevels);
  await page.keyboard.press('Escape');
  await page.click('[data-mode="classic"]');
  await startClassic(page);
  const beforeGame = await page.evaluate(() => window.__cosmicSnake.starfield.frameCount);
  await page.waitForTimeout(240);
  expect(await page.evaluate(() => window.__cosmicSnake.starfield.frameCount)).toBeGreaterThan(beforeGame);
  expect(await page.evaluate(() => window.__cosmicSnake.starfield.running)).toBe(true);
});

test.describe('prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('keeps the starfield static while still painting it', async ({ page }) => {
    await boot(page);
    const first = await page.evaluate(() => ({
      reduced: window.__cosmicSnake.starfield.reducedMotion,
      running: window.__cosmicSnake.starfield.running,
      frames: window.__cosmicSnake.starfield.frameCount,
    }));
    expect(first.reduced).toBe(true);
    expect(first.running).toBe(false);
    await page.waitForTimeout(300);
    const second = await page.evaluate(() => window.__cosmicSnake.starfield.frameCount);
    expect(second).toBe(first.frames);
    const data = await page.locator('#bg-canvas').evaluate(c => c.toDataURL().length);
    expect(data).toBeGreaterThan(5000);
  });
});

test('special items and bonuses spawn, are collected, and shield absorbs a hit', async ({ page }) => {
  await startClassic(page);
  // Classic fruit variety from the real generator (not one green sphere).
  const kinds = await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    const seen = new Set();
    for (let i = 0; i < 80; i += 1) { const f = e.placeFood(); if (f) seen.add(f.kind); }
    return [...seen];
  });
  expect(kinds.length).toBeGreaterThanOrEqual(4);
  expect(kinds).not.toContain('sphere');
  expect(kinds).not.toContain('undefined');

  // Real timed spawn paths: crystal threshold and bonus threshold.
  const spawned = await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.crystal = null; e.shieldBonus = null; e.slowBonus = null;
    e.spheresEaten = Math.max(e.nextCrystalAt, e.nextBonusAt);
    e.maybeSpawnTimed();
    return { crystal: Boolean(e.crystal), bonus: Boolean(e.shieldBonus || e.slowBonus), lifeCrystal: e.crystal ? e.crystal.expiresAt - e.elapsed : 0 };
  });
  expect(spawned.crystal).toBe(true);
  expect(spawned.bonus).toBe(true);
  expect(spawned.lifeCrystal).toBeGreaterThan(5);

  // Collect a real crystal: score +30 and HUD boost.
  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
    e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
    e.score = 0;
    e.crystal = { x: 9, y: 10, kind: 'crystal', expiresAt: e.elapsed + 10 };
    e.food = { x: 0, y: 0, kind: 'apple' };
  });
  await page.waitForFunction(() => window.__cosmicSnake.engine().score >= 30, null, { timeout: 3000 });
  await expect(page.locator('#hud-boost')).toHaveClass(/show/);

  // Collect Slow and Shield bonuses, then let the shield absorb a wall hit.
  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
    e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
    e.food = { x: 0, y: 0, kind: 'apple' };
    e.slowBonus = { x: 9, y: 10, kind: 'slow', expiresAt: e.elapsed + 15 };
  });
  await page.waitForFunction(() => window.__cosmicSnake.engine().slowUntil > window.__cosmicSnake.engine().elapsed + 5, null, { timeout: 3000 });
  await expect(page.locator('#hud-slow')).toHaveClass(/show/);

  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
    e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
    e.shieldBonus = { x: 9, y: 10, kind: 'shield', expiresAt: e.elapsed + 15 };
  });
  await page.waitForFunction(() => window.__cosmicSnake.engine().shield === true, null, { timeout: 3000 });
  await expect(page.locator('#hud-shield')).toHaveClass(/show/);
  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[31, 5], [30, 5], [29, 5], [28, 5], [27, 5]];
    e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
  });
  await page.waitForFunction(() => {
    const e = window.__cosmicSnake.engine();
    return e.shield === false && e.alive === true;
  }, null, { timeout: 3000 });
  await expect(page.locator('#toast')).toContainText('Shield used!');
  expect(await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    return { alive: e.alive, shield: e.shield, cause: e.causeOfDeath ?? null };
  })).toEqual({ alive: true, shield: false, cause: null });
  await expect(page.locator('#hud-shield')).not.toHaveClass(/show/);
  // Move the snake back to open space so invulnerability expiry cannot end the test run.
  await page.evaluate(() => {
    const e = window.__cosmicSnake.engine();
    e.snake = [[8, 10], [7, 10], [6, 10], [5, 10], [4, 10]];
    e.direction = 'right'; e.turnQueue.length = 0; e.pendingGrowth = 0;
    e.food = { x: 0, y: 0, kind: 'apple' };
  });
});

test('SFX keep working after pause, blur/focus and tab visibility; overlap is not cut short', async ({ page }) => {
  await startClassic(page);
  await page.waitForFunction(() => window.__cosmicSnake.audio.ctx?.state === 'running', null, { timeout: 4000 });

  // Pause/resume via Space, then play a real SFX through the shared manager.
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');
  await page.evaluate(() => window.__cosmicSnake.audio.sfx('eat'));
  await page.waitForFunction(() => window.__cosmicSnake.audio.activeVoices.size > 0);
  await page.waitForTimeout(350);
  expect(await page.evaluate(() => window.__cosmicSnake.audio.activeVoices.size)).toBe(0);

  // Window blur pauses; focus resumes the AudioContext and SFX still play.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => window.__cosmicSnake.audio.ctx.state === 'running', null, { timeout: 4000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');

  // Real visibilitychange: hidden pauses + suspends, visible resumes audio.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => window.__cosmicSnake.audio.ctx.state === 'suspended', null, { timeout: 4000 });
  expect(await page.evaluate(() => window.__cosmicSnake.state())).toBe('paused');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => window.__cosmicSnake.audio.ctx.state === 'running', null, { timeout: 4000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__cosmicSnake.state() === 'playing');

  // Play several different sounds at once. The collision tail (0.35 s) must
  // still be active at 250 ms and clean itself up later.
  await page.evaluate(() => {
    const a = window.__cosmicSnake.audio;
    a.sfx('collision');
    a.sfx('crystal');
    a.sfx('shieldGot');
  });
  await page.waitForFunction(() => window.__cosmicSnake.audio.activeVoices.size >= 5, null, { timeout: 2000 });
  await page.waitForTimeout(220);
  expect(await page.evaluate(() => window.__cosmicSnake.audio.activeVoices.size)).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__cosmicSnake.audio.activeVoices.size)).toBe(0);
  expect(await page.evaluate(() => window.__cosmicSnake.audio.ctx.state)).toBe('running');
});
