import './styles/main.css';
import { registerSW } from 'virtual:pwa-register';
import { I18n, resolveInitialLanguage, readUniverseLanguage, writeUniverseLanguage, pathForLanguage } from './i18n/I18n.js';
import { SnakeEngine, DIR } from './core/SnakeEngine.js';
import { GameRenderer } from './core/GameRenderer.js';
import { ParticleSystem } from './core/ParticleSystem.js';
import { EatAnimations } from './core/EatAnimations.js';
import { AudioManager } from './audio/AudioManager.js';
import { Starfield } from './core/Starfield.js';
import { SettingsStore, RecordsStore, CampaignStore } from './storage/storage.js';
import { LEVELS, levelById } from './campaign/levels.js';
import { computeLevelStars, starThresholds } from './campaign/stars.js';
import { Screens } from './ui/screens.js';
import { createInstallManager, isStandaloneDisplay } from './pwa/install.js';
import { KEY_BINDINGS, COLORS } from './config/gameConfig.js';
import { pickupSound } from './audio/pickupSounds.js';
import { drawMobileArt, isMobileWidth } from './ui/mobileShowcase.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const settings = new SettingsStore();
const records = new RecordsStore();
const campaign = new CampaignStore();
const initialLang = resolveInitialLanguage(window.location.search, settings.get('language'), {
  pathname: window.location.pathname,
  universeLang: readUniverseLanguage(),
  browserLanguages: navigator.languages,
});
settings.set({ language: initialLang });
const i18n = new I18n(initialLang);

const canvas = document.getElementById('game-canvas');
const renderer = new GameRenderer(canvas);
const particles = new ParticleSystem();
const anims = new EatAnimations();
const audio = new AudioManager({ musicOn: settings.get('musicOn'), sfxOn: settings.get('sfxOn'), musicVolume: settings.get('musicVolume'), sfxVolume: settings.get('sfxVolume') });

let engine = new SnakeEngine({ mode: 'classic' });
let state = 'menu'; // menu | playing | paused | gameover | victory
let currentLevelId = null;
let rafId = null; let lastTs = 0; let accumulator = 0; let visualTime = 0;
let updateSWFn = null;
let mobileMode = isMobileWidth(window.innerWidth);
let countdownTimer = null;

const installManager = createInstallManager({
  target: window,
  standalone: isStandaloneDisplay(window),
  onStateChange: () => screens.refreshInstall(),
});

function toast(msg) {
  const el = document.getElementById('toast'); if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2200);
}

function applyAudioSettings(patch) {
  settings.set(patch);
  audio.setMusicEnabled(settings.get('musicOn'));
  audio.setSfxEnabled(settings.get('sfxOn'));
  audio.setMusicVolume(settings.get('musicVolume'));
  audio.setSfxVolume(settings.get('sfxVolume'));
}

async function requestFullscreen() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
      return true;
    }
    return Boolean(document.fullscreenElement);
  } catch { /* fallback: normal layout, never block the game */ }
  return false;
}
async function exitFullscreen() {
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch {}
}
function syncFullscreenUi() {
  screens?.setFullscreenCheckbox(Boolean(document.fullscreenElement));
  requestAnimationFrame(resizeCanvas);
  setTimeout(resizeCanvas, 80);
}
document.addEventListener('fullscreenchange', syncFullscreenUi);

/** Fits the canvas backing store to the real stage area and lets the
 *  renderer compute the per-level adaptive cell size. */
function resizeCanvas() {
  if (mobileMode) return;
  const stage = document.getElementById('stage');
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) return;
  renderer.resize(rect.width, rect.height, Math.min(2, window.devicePixelRatio || 1));
}
window.addEventListener('resize', handleViewportResize);

// One shared animated starfield runs behind every screen (menu, game,
// level select, dialogs). It stops while the tab is hidden and renders a
// single static frame when the user prefers reduced motion.
const starfield = new Starfield(document.getElementById('bg-canvas'));

// Decorative menu snake: a smooth tapering body with a cartoon head that
// chomps and blinks as it glides across the hero.
const menuSnakeCanvas = document.getElementById('menu-snake-canvas');
const menuCtx = menuSnakeCanvas?.getContext('2d');
const MENU_SNAKE_COUNT = 26;
// The head stays in view near the right side of the canvas and the body
// slithers behind it, so the cartoon face is always visible.
function menuSnakePoint(index, t, w, h) {
  const spacing = (w * 0.6) / (MENU_SNAKE_COUNT - 1);
  const headX = w * 0.8 + Math.sin(t * 0.7) * w * 0.045;
  const fromHead = (MENU_SNAKE_COUNT - 1) - index;
  const x = headX - fromHead * spacing;
  const amp = 0.4 + 0.6 * (index / (MENU_SNAKE_COUNT - 1));
  const y = h / 2 + Math.sin(t * 2.3 - fromHead * 0.42) * 21 * amp;
  return [x, y];
}
function drawMenuSnake(t) {
  if (!menuCtx || !menuSnakeCanvas) return;
  const w = menuSnakeCanvas.width; const h = menuSnakeCanvas.height;
  menuCtx.clearRect(0, 0, w, h);
  const pts = Array.from({ length: MENU_SNAKE_COUNT }, (_, i) => menuSnakePoint(i, t, w, h));
  menuCtx.save(); menuCtx.lineCap = 'round'; menuCtx.lineJoin = 'round';
  menuCtx.shadowColor = 'rgba(69,233,255,0.5)'; menuCtx.shadowBlur = 16;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const k = i / (pts.length - 1);
    menuCtx.strokeStyle = i % 2 ? '#2fe8c8' : '#5f8cff';
    menuCtx.lineWidth = 25 - k * 15;
    menuCtx.beginPath(); menuCtx.moveTo(pts[i][0], pts[i][1]); menuCtx.lineTo(pts[i + 1][0], pts[i + 1][1]); menuCtx.stroke();
  }
  menuCtx.restore();
  const head = pts[pts.length - 1]; const neck = pts[pts.length - 2];
  const angle = Math.atan2(head[1] - neck[1], head[0] - neck[0]);
  menuCtx.save(); menuCtx.translate(head[0], head[1]); menuCtx.rotate(angle);
  const chomp = 0.22 + 0.2 * (0.5 + 0.5 * Math.sin(t * 6));
  menuCtx.shadowColor = 'rgba(69,233,255,0.65)'; menuCtx.shadowBlur = 18;
  menuCtx.fillStyle = '#3ff2e0'; menuCtx.beginPath(); menuCtx.ellipse(2, 0, 23, 19, 0, 0, Math.PI * 2); menuCtx.fill();
  menuCtx.shadowBlur = 0;
  menuCtx.fillStyle = '#3e0b1e'; menuCtx.beginPath(); menuCtx.moveTo(7, 0);
  menuCtx.lineTo(24, -Math.tan(chomp) * 14); menuCtx.quadraticCurveTo(29, 0, 24, Math.tan(chomp) * 14); menuCtx.closePath(); menuCtx.fill();
  for (const side of [-1, 1]) {
    menuCtx.fillStyle = '#fff'; menuCtx.beginPath(); menuCtx.arc(2, side * 10, 6.4, 0, Math.PI * 2); menuCtx.fill();
    menuCtx.fillStyle = '#06121f'; menuCtx.beginPath(); menuCtx.arc(4.5, side * 10, 3.2, 0, Math.PI * 2); menuCtx.fill();
    menuCtx.fillStyle = '#fff'; menuCtx.beginPath(); menuCtx.arc(5.6, side * 10 - 1.2, 1.1, 0, Math.PI * 2); menuCtx.fill();
  }
  menuCtx.restore();
}

const NOTE_COLORS = {
  apple: '#ff6b7a', strawberry: '#ff6b95', cherry: '#ff8ab5', orange: '#ffb347', banana: '#ffe066',
  carrot: '#ff9f4d', gold: '#ffd166', sphere: '#5dffab', crystal: '#d6a8ff', starCore: '#ffe08a',
};
const RARE_FRUITS = new Set(['cherry', 'banana', 'gold', 'starCore']);
const NOTE_SCALE = { score: 1, bonus: 1.08, epic: 1.22, status: 1.02, level: 1.18 };

function addNoteAt(gridX, gridY, text, color, style = 'score', scale = 1, lift = 0.62) {
  const cell = renderer.view?.cell || 28;
  const [cx, cy] = renderer.cellCenter(gridX, gridY);
  particles.addNotification({
    x: cx, y: cy - cell * lift, text, color,
    size: clamp(cell * 0.58, 13, 22) * (NOTE_SCALE[style] || 1) * scale,
    style,
  });
}

function handleEvents(events) {
  const cell = renderer.view?.cell || 28;
  const crystalEat = events.some(e => e.type === 'eat' && e.kind === 'crystal');
  for (const ev of events) {
    if (ev.type === 'eat') {
      const [cx, cy] = renderer.cellCenter(ev.x, ev.y);
      const kind = ev.kind || 'sphere';
      const color = NOTE_COLORS[kind] || '#ffffff';
      const name = i18n.t(`bonus.${kind}`).toUpperCase();
      let style = 'bonus';
      const sound = pickupSound(kind);
      let count = 13; let speed = 230; let shake = 0;
      let label;
      if (kind === 'gold') {
        style = 'epic'; count = 28; speed = 300; shake = 3;
        label = `${name} +${ev.points}`;
      } else if (kind === 'crystal') {
        style = 'epic'; count = 24; speed = 280; shake = 2;
        label = i18n.t('notify.crystalBonus', { points: ev.points });
      } else if (kind === 'starCore') {
        style = 'epic'; count = 30; speed = 310; shake = 3;
        label = `${name} +${ev.points}`;
      } else if (RARE_FRUITS.has(kind)) {
        style = 'bonus'; count = 18; speed = 255;
        label = `${name} +${ev.points}`;
      } else {
        style = 'bonus'; count = 13; speed = 230;
        label = `${name} +${ev.points}`;
      }
      particles.burst(cx, cy, color, { count, speed, size: Math.max(2.2, cell * 0.085) });
      particles.addRing(cx, cy, color, cell * (style === 'epic' ? 2.6 : 1.9), style === 'epic' ? 3 : 2.2, style === 'epic' ? 0.55 : 0.4);
      if (style === 'epic') particles.addRing(cx, cy, '#ffffff', cell * 1.6, 1.6, 0.32);
      addNoteAt(ev.x, ev.y, label, color, style, 1, 0.64);
      anims.trigger(kind, ev.x, ev.y, engine.direction);
      renderer.shake = Math.max(renderer.shake, shake || anims.active?.shake || 0);
      // Exactly one sound per pickup; no extra score tick on top of it.
      audio.sfx(sound);
    } else if (ev.type === 'bonus') {
      if (ev.kind === 'crystal' && crystalEat) continue; // already handled by the eat event
      const [cx, cy] = renderer.cellCenter(ev.x, ev.y);
      let color = COLORS.shield; let text = ''; const sound = pickupSound(ev.kind); let animKind = ev.kind; let style = 'status';
      if (ev.kind === 'shield') {
        color = COLORS.shield; text = i18n.t('notify.shieldUp'); style = 'status';
      } else if (ev.kind === 'slow') {
        color = COLORS.slow; text = i18n.t('notify.slowDown'); style = 'status';
      } else if (ev.kind === 'crystal') {
        color = NOTE_COLORS.crystal; text = i18n.t('notify.crystalBonus', { points: 30 }); style = 'epic';
      }
      particles.burst(cx, cy, color, { count: 16, speed: 250, size: Math.max(2.2, cell * 0.08) });
      particles.addRing(cx, cy, color, cell * 2.3, 2.4, 0.5);
      addNoteAt(ev.x, ev.y, text, color, style, 1, 0.68);
      anims.trigger(animKind, ev.x, ev.y, engine.direction);
      renderer.shake = Math.max(renderer.shake, anims.active?.shake || 0);
      audio.sfx(sound);
    } else if (ev.type === 'exitOpen') {
      const [cx, cy] = renderer.cellCenter(ev.x, ev.y);
      particles.burst(cx, cy, COLORS.exitOpen, { count: 34, speed: 300, size: Math.max(2.4, cell * 0.09) });
      particles.addRing(cx, cy, COLORS.exitOpen, cell * 3.4, 3, 0.65);
      particles.addRing(cx, cy, '#ffffff', cell * 2.2, 1.8, 0.45);
      // Exit notice sits below the objective notice so both read clearly.
      addNoteAt(ev.x, ev.y, i18n.t('notify.exitOpened'), '#7ff3ff', 'status', 1.08, 1.05);
      addNoteAt(ev.x, ev.y, i18n.t('notify.objective'), '#5dffab', 'status', 0.96, 1.78);
      audio.sfx('exitOpen');
      renderer.shake = Math.max(renderer.shake, 2.5);
    } else if (ev.type === 'levelComplete') {
      const [cx, cy] = renderer.cellCenter(ev.x, ev.y);
      particles.burst(cx, cy, COLORS.exitOpen, { count: 40, speed: 350, size: Math.max(2.4, cell * 0.1) });
      particles.addRing(cx, cy, COLORS.exitOpen, cell * 4.2, 3.4, 0.75);
      particles.addRing(cx, cy, '#ffd166', cell * 2.8, 2.4, 0.55);
      addNoteAt(ev.x, ev.y, i18n.t('notify.levelComplete'), '#8dffd0', 'level', 1.1, 1.1);
      audio.sfx('levelComplete');
      renderer.shake = Math.max(renderer.shake, 4);
    } else if (ev.type === 'shieldUsed') {
      const [cx, cy] = renderer.cellCenter(ev.x ?? engine.snake[0][0], ev.y ?? engine.snake[0][1]);
      particles.burst(cx, cy, COLORS.shield, { count: 26, speed: 300 });
      particles.addRing(cx, cy, COLORS.shield, cell * 3, 3, 0.5);
      renderer.shake = Math.max(renderer.shake, 7);
      audio.sfx('shieldUsed');
      addNoteAt(engine.snake[0][0], engine.snake[0][1], i18n.t('notify.shieldBroken'), COLORS.shield, 'status', 1, 1.05);
      toast(i18n.t('bonus.shieldUsed'));
    } else if (ev.type === 'death') {
      const [cx, cy] = renderer.cellCenter(ev.x ?? engine.snake[0][0], ev.y ?? engine.snake[0][1]);
      particles.burst(cx, cy, COLORS.danger, { count: 30, speed: 320 });
      renderer.shake = 9;
      audio.sfx('collision');
    }
  }
}

function updateHud() {
  const best = records.bestFor(engine.mode);
  screens.updateHud({
    score: engine.score, best, length: engine.snake.length, mode: engine.mode,
    levelId: engine.isCampaign ? (engine.level?.id ?? currentLevelId) : null,
    fruitsEaten: engine.fruitsEaten || 0,
    fruitsTarget: engine.fruitsTarget === Infinity ? 0 : engine.fruitsTarget,
    exitOpen: engine.exitOpen,
    shield: engine.shield, slow: engine.elapsed < engine.slowUntil, boost: Boolean(engine.crystalBoostUntil && engine.elapsed < engine.crystalBoostUntil),
    musicOn: settings.get('musicOn'),
    shapeKey: engine.isCampaign && engine.level ? `shapes.${engine.level.shape}` : null,
  });
}

function loop(ts) {
  if (mobileMode) { rafId = null; return; }
  rafId = requestAnimationFrame(loop);
  if (!lastTs) lastTs = ts;
  const frame = Math.min(0.25, Math.max(0, (ts - lastTs) / 1000)); lastTs = ts;
  if (state === 'playing' && engine.alive && !engine.won) {
    accumulator += frame;
    const stepDur = 1 / engine.currentSpeedCellsPerSecond();
    let guard = 0;
    while (accumulator >= stepDur && guard < 8) {
      engine.step(stepDur);
      accumulator -= stepDur; guard += 1;
      handleEvents(engine.drainEvents());
      if (!engine.alive || engine.won) break;
    }
    if (guard >= 8) accumulator = 0;
  }
  // Visual effects freeze on pause and run during play / victory.
  if (state === 'playing' || state === 'victory') {
    visualTime += frame;
    particles.update(frame);
    anims.update(frame);
  }
  const alpha = state === 'playing' ? Math.min(1, accumulator * engine.currentSpeedCellsPerSecond()) : 1;
  if (state === 'menu') drawMenuSnake(ts / 1000);
  renderer.drawFrame(engine, particles, state === 'menu' ? 1 : alpha, visualTime, anims);
  updateHud();
}

function startLoop() {
  if (mobileMode || rafId) return;
  lastTs = 0; rafId = requestAnimationFrame(loop);
}
function stopLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null; lastTs = 0;
}

function drawMobilePresentation() {
  if (!mobileMode) return;
  drawMobileArt(document.getElementById('mobile-art-canvas'));
}

/** Handles the 768 px breakpoint at runtime without reloading the page. */
function handleViewportResize() {
  const nextMobile = isMobileWidth(window.innerWidth);
  if (nextMobile === mobileMode) {
    if (mobileMode) drawMobilePresentation();
    else resizeCanvas();
    return;
  }
  mobileMode = nextMobile;
  document.documentElement.classList.toggle('mobile-mode', mobileMode);
  if (mobileMode) {
    cancelCountdown();
    // Stop all game simulation and rendering while only the presentation is visible.
    stopLoop();
    if (state !== 'menu') {
      state = 'menu';
      screens.hideAllOverlays();
      screens.showMenu();
    }
    exitFullscreen();
    audio.handleVisibilityChange(true);
    drawMobilePresentation();
  } else {
    audio.handleVisibilityChange(document.hidden);
    if (!document.hidden) startLoop();
    resizeCanvas();
  }
}

function startLevelEngine(levelId) {
  engine = new SnakeEngine({ mode: 'arcade', levelId });
  currentLevelId = levelId;
  screens.currentLevelId = levelId;
}

function cancelCountdown() {
  if (countdownTimer) { clearTimeout(countdownTimer); countdownTimer = null; }
  const overlay = document.getElementById('countdown-overlay');
  if (overlay) { overlay.classList.remove('show'); overlay.hidden = true; }
  document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
}
function runCountdown(onDone) {
  const overlay = document.getElementById('countdown-overlay');
  const text = document.getElementById('countdown-text');
  if (!overlay || !text) { onDone(); return; }
  cancelCountdown();
  overlay.hidden = false;
  overlay.classList.add('show');
  document.body.classList.add('overlay-open');
  const steps = ['3', '2', '1', 'ВПЕРЁД!'];
  let i = 0;
  const showStep = () => {
    text.textContent = steps[i];
    text.classList.remove('countdown-pop');
    void text.offsetWidth;
    text.classList.add('countdown-pop');
    i += 1;
    if (i < steps.length) countdownTimer = setTimeout(showStep, 600);
    else countdownTimer = setTimeout(() => {
      countdownTimer = null;
      overlay.classList.remove('show');
      overlay.hidden = true;
      document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
      onDone();
    }, 600);
  };
  showStep();
}

function startGame(mode, levelId = null) {
  if (mobileMode) return;
  cancelCountdown();
  const m = mode || screens.mode || 'classic';
  if (m === 'arcade') {
    const id = levelId ?? screens.nextUncompleted();
    if (!isFinite(id) || !campaign.isUnlocked(id)) return;
    startLevelEngine(id);
  } else {
    engine = new SnakeEngine({ mode: 'classic' });
    currentLevelId = null;
    screens.currentLevelId = null;
  }
  particles.clear();
  anims.clear();
  renderer.shake = 0;
  accumulator = 0; lastTs = 0; visualTime = 0;
  state = 'countdown';
  screens.showGame();
  renderer.configure(engine);
  resizeCanvas();
  updateHud();
  startLoop();
  runCountdown(() => {
    if (state !== 'countdown') return;
    state = 'playing';
    lastTs = 0;
    accumulator = 0;
    audio.unlock();
    audio.sfx('start');
  });
}

function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused'; screens.showPause(); audio.sfx('pause');
}
function resumeGame() {
  if (screens.isSettingsOpen()) return;
  if (state !== 'paused') return;
  state = 'playing'; screens.hidePause(); lastTs = 0; audio.sfx('resume'); audio.unlock();
}
function restartGame() {
  screens.hideAllOverlays();
  if (engine.isCampaign && currentLevelId) startGame('arcade', currentLevelId);
  else startGame(engine.mode);
}
function quitToMenu() {
  state = 'menu';
  screens.hideAllOverlays();
  cancelCountdown();
  screens.showMenu();
  const mode = engine.mode;
  engine = new SnakeEngine({ mode });
  currentLevelId = null; screens.currentLevelId = null;
  particles.clear(); anims.clear();
}

function starsForLevel() {
  return computeLevelStars({
    level: engine.isCampaign ? engine.level : null,
    won: engine.won,
    fruitsEaten: engine.fruitsEaten,
    fruitsTarget: engine.fruitsTarget,
    score: engine.score,
    elapsed: engine.elapsed,
  });
}

function finishGame() {
  const { isRecord } = records.recordGame({ mode: engine.mode, score: engine.score, length: engine.snake.length, levelId: engine.isCampaign ? engine.level.id : null, won: false });
  if (isRecord && engine.score > 0) audio.sfx('record');
  audio.sfx('gameOver');
  state = 'gameover';
  screens.showGameOver({ score: engine.score, best: records.bestFor(engine.mode), length: engine.snake.length, isRecord, cause: engine.causeOfDeath });
}

function finishLevel() {
  if (state !== 'playing') return;
  state = 'victory';
  const levelId = engine.level.id;
  const rating = starsForLevel();
  const runStars = Math.max(1, rating.stars);
  campaign.completeLevel(levelId, engine.score, runStars);
  records.recordGame({ mode: 'arcade', score: engine.score, length: engine.snake.length, levelId, won: true });
  // The Victory dialog shows the stars earned by this run. The level card
  // reads the stored best, so a worse replay never lowers the record.
  const bestStars = campaign.starsFor(levelId);
  const isLast = levelId >= 20;
  const show = () => {
    if (isLast) {
      audio.sfx('campaignDone');
      const totalBest = LEVELS.reduce((sum, lv) => sum + campaign.bestFor(lv.id), 0);
      screens.showCampaignDone({ totalBest, gamesPlayed: records.getAll().gamesPlayed });
    } else {
      audio.sfx('victory');
      screens.showVictory({ levelId, score: engine.score, fruits: engine.fruitsEaten, length: engine.snake.length, stars: runStars, bestStars, rating, isLast, reward: engine.level.reward || 0 });
    }
  };
  // Short celebrate beat before the Victory dialog; effects keep animating.
  setTimeout(() => { if (state === 'victory') show(); }, 520);
}

const screens = new Screens({
  i18n, settings, records, campaign, installManager, renderer,
  callbacks: {
    onStart: (mode) => startGame(mode),
    onStartLevel: (id) => startGame('arcade', id),
    onNextLevel: () => { if (currentLevelId && currentLevelId < 20) startGame('arcade', currentLevelId + 1); },
    onRestart: () => restartGame(),
    onPauseRequest: () => pauseGame(),
    onResume: () => resumeGame(),
    onQuitToMenu: () => quitToMenu(),
    onSettingsChange: (patch) => applyAudioSettings(patch),
    onSettingsClosed: () => { if (state === 'paused' && !screens.isPauseOpen()) screens.showPause(); },
    onFullscreenToggle: (on) => { if (on) requestFullscreen(); else exitFullscreen(); },
    onFullscreenToggleHud: () => { if (document.fullscreenElement) exitFullscreen(); else requestFullscreen(); },
    onStartupFullscreenOk: async () => {
      await requestFullscreen();
      screens.hideStartupFullscreen();
      syncFullscreenUi();
    },
    onInstall: async () => { await installManager.promptInstall(); screens.refreshInstall(); },
    onLanguage: (lang) => setLanguage(lang),
    onModeChange: () => { screens.updateMenuHint(); },
    onUiSound: () => audio.sfx('ui'),
  },
});

function setLanguage(lang, push = true) {
  if (lang !== 'en' && lang !== 'ru') lang = 'en';
  i18n.setLanguage(lang);
  settings.set({ language: lang });
  writeUniverseLanguage(lang);
  screens.updatePortalLinks(lang);
  screens.syncLangPill();
  screens.updateMenuHint();
  if (push) {
    const target = pathForLanguage(lang, window.location.pathname);
    if (target !== window.location.pathname) history.pushState({ lang }, '', target);
  }
  document.title = i18n.t('seoTitle');
  const desc = document.querySelector('meta[name="description"]'); if (desc) desc.setAttribute('content', i18n.t('seoDescription'));
  screens.refreshInstall();
  screens.renderRulesItems();
  if (screens.isLevelsOpen()) screens.openLevels(screens.levelsReturn);
  updateHud();
}

window.addEventListener('popstate', () => {
  const lang = resolveInitialLanguage(window.location.search, settings.get('language'), {
    pathname: window.location.pathname, universeLang: readUniverseLanguage(), browserLanguages: navigator.languages,
  });
  const segs = window.location.pathname.split('/').filter(Boolean);
  const hasLangSeg = segs.some(s => s === 'en' || s === 'ru');
  setLanguage(hasLangSeg ? lang : 'en', false);
});

const dirFromCode = (code) => {
  if (KEY_BINDINGS.up.includes(code)) return DIR.up;
  if (KEY_BINDINGS.down.includes(code)) return DIR.down;
  if (KEY_BINDINGS.left.includes(code)) return DIR.left;
  if (KEY_BINDINGS.right.includes(code)) return DIR.right;
  return null;
};

window.addEventListener('keydown', (e) => {
  if (mobileMode) return;
  // While the snake is moving, only gameplay keys are processed here.
  // Space pauses/resumes through the same pauseGame()/screens state as the
  // HUD buttons, and never activates a focused HUD button. The repeat guard
  // stops a held Space from toggling pause every key-repeat frame.
  if (state === 'playing') {
    if (e.code === 'Space' || KEY_BINDINGS.pause.includes(e.code)) {
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      audio.unlock();
      pauseGame();
      return;
    }
    const dir = dirFromCode(e.code);
    if (dir) {
      engine.queueDirection(dir);
      audio.unlock();
      e.preventDefault();
    }
    return;
  }
  // Menus and every dialog use the single navigation handler in Screens.
  screens.handleKeydown(e);
});

// Any pointer gesture can resume a context the browser suspended after a
// tab switch; AudioManager keeps the context alive and never closes it.
window.addEventListener('pointerdown', () => { if (!mobileMode) audio.unlock(); }, { passive: true });

// Backgrounding pauses the run and suspends the audio context; returning
// resumes the context and music, so later SFX always have a running context.
document.addEventListener('visibilitychange', () => {
  if (mobileMode) return;
  const hidden = document.hidden;
  if (hidden) pauseGame();
  audio.handleVisibilityChange(hidden);
});
window.addEventListener('blur', () => { if (mobileMode) return; pauseGame(); audio.handleWindowBlur(); });
window.addEventListener('focus', () => { if (mobileMode) return; audio.handleWindowFocus(); });

// Death / victory watcher: levels end through the exit tunnel, handled once.
setInterval(() => {
  if (mobileMode) return;
  if (state === 'playing' && engine.won) finishLevel();
  else if (state === 'playing' && !engine.alive) finishGame();
}, 120);

updateSWFn = registerSW({
  immediate: true,
  onNeedRefresh() {
    const dlg = document.getElementById('update-dialog');
    if (dlg) { dlg.hidden = false; screens.refreshNavContext(); }
  },
  onRegisteredSW() {},
});
document.getElementById('btn-update-later')?.addEventListener('click', () => {
  const d = document.getElementById('update-dialog'); if (d) d.hidden = true;
  screens.refreshNavContext();
});
document.getElementById('btn-update-now')?.addEventListener('click', () => { updateSWFn?.(true); });

screens.refreshInstall();
i18n.apply();
screens.updatePortalLinks(i18n.language);
screens.syncLangPill();
screens.showMenu();
if (mobileMode) {
  document.documentElement.classList.add('mobile-mode');
  drawMobilePresentation();
} else {
  screens.showStartupFullscreen();
  renderer.configure(engine);
  startLoop();
}
starfield.start();

window.__cosmicSnake = {
  engine: () => engine, state: () => state, startGame, startLevel: (id) => startGame('arcade', id),
  pauseGame, resumeGame, screens, settings, records, campaign, i18n, LEVELS, renderer, anims, particles,
  audio, starfield, isMobile: () => mobileMode, loopRunning: () => rafId !== null,
  starThresholds: (id) => starThresholds(levelById(id)),
};
