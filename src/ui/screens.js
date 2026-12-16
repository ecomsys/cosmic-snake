import { LEVELS } from '../campaign/levels.js';
import { drawLevelPreview } from '../campaign/preview.js';
import { stepIndex, spatialNext, pickTopContext } from './nav.js';

const $ = (s, r = document) => r.querySelector(s);
const NAV_SELECTOR = 'button:not([disabled]):not([hidden]), a[href], input:not([disabled]):not([type="hidden"])';
const CONTEXT_SELECTORS = [
  '#update-dialog', '#quit-confirm', '#settings-overlay', '#records-overlay',
  '#rules-overlay', '#levels-overlay', '#gameover-overlay', '#victory-overlay',
  '#campaign-done-overlay', '#pause-overlay', '#fullscreen-overlay',
];
const RULE_ITEM_KINDS = ['apple', 'strawberry', 'orange', 'carrot', 'cherry', 'banana', 'gold', 'crystal', 'starCore', 'shield', 'slow'];
const STAR_PATH = '★';
const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

function isVisible(el) {
  if (!el || el.hidden || el.disabled) return false;
  if (el.closest?.('[hidden]')) return false;
  const style = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  const rects = el.getClientRects?.();
  if (rects && rects.length === 0) return false;
  return true;
}

export class Screens {
  constructor({ i18n, settings, records, campaign, callbacks, installManager, renderer = null }) {
    this.i18n = i18n; this.settings = settings; this.records = records;
    this.campaign = campaign || null;
    this.cb = callbacks; this.installManager = installManager;
    this.renderer = renderer;
    this.mode = 'classic';
    this.currentLevelId = null;
    this.levelsReturn = null;
    this.lastVictory = null;
    this.lastCampaignDone = null;

    // One central keyboard navigation state. There are no per-dialog key
    // listeners, so opening/closing dialogs can never duplicate handlers.
    this.navContext = null;
    this.navItems = [];
    this.navIndex = -1;
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onFocusIn = this.onFocusIn.bind(this);
    this.handleKeydown = this.handleKeydown.bind(this);

    this.bind();
    this.refreshInstall = this.refreshInstall.bind(this);
  }

  t(k, v) { return this.i18n.t(k, v); }

  /* ---------------- DOM events ---------------- */

  bind() {
    $('#btn-start')?.addEventListener('click', () => this.cb.onStart?.(this.mode));
    $('#btn-choose-level')?.addEventListener('click', () => this.openLevels());
    $('#btn-levels-close')?.addEventListener('click', () => this.closeLevels());
    $('#btn-settings-menu')?.addEventListener('click', () => this.openSettings());
    $('#btn-records-menu')?.addEventListener('click', () => this.openRecords());
    $('#btn-rules-menu')?.addEventListener('click', () => this.openRules());
    $('#btn-install-menu')?.addEventListener('click', () => this.cb.onInstall?.());
    $('#menu-lang-en')?.addEventListener('click', () => this.cb.onLanguage?.('en'));
    $('#menu-lang-ru')?.addEventListener('click', () => this.cb.onLanguage?.('ru'));

    document.querySelectorAll('[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.mode = btn.dataset.mode;
        this.syncModeButtons();
        this.cb.onModeChange?.(this.mode);
      });
    });

    const onSetting = () => {
      const patch = {
        musicOn: $('#set-music')?.checked ?? true,
        musicVolume: Number($('#set-music-vol')?.value ?? 0.25),
        sfxOn: $('#set-sfx')?.checked ?? true,
        sfxVolume: Number($('#set-sfx-vol')?.value ?? 0.5),
      };
      this.cb.onSettingsChange?.(patch);
    };
    ['#set-music', '#set-music-vol', '#set-sfx', '#set-sfx-vol'].forEach(sel => $(sel)?.addEventListener('input', onSetting));
    $('#set-fullscreen')?.addEventListener('change', (e) => this.cb.onFullscreenToggle?.(e.target.checked));
    $('#set-lang-en')?.addEventListener('click', () => this.cb.onLanguage?.('en'));
    $('#set-lang-ru')?.addEventListener('click', () => this.cb.onLanguage?.('ru'));
    $('#btn-install-settings')?.addEventListener('click', () => this.cb.onInstall?.());
    $('#btn-settings-close')?.addEventListener('click', () => this.closeSettings());

    $('#btn-records-close')?.addEventListener('click', () => this.closeRecords());
    $('#btn-rules-close')?.addEventListener('click', () => this.closeRules());

    $('#btn-resume')?.addEventListener('click', () => this.cb.onResume?.());
    $('#btn-pause-settings')?.addEventListener('click', () => this.openSettings());
    $('#btn-restart')?.addEventListener('click', () => this.cb.onRestart?.());
    $('#btn-quit-menu')?.addEventListener('click', () => this.confirmQuit());
    $('#btn-quit-yes')?.addEventListener('click', () => { this.hideAllOverlays(); this.cb.onQuitToMenu?.(); });
    $('#btn-quit-no')?.addEventListener('click', () => this.cancelQuit());

    $('#btn-play-again')?.addEventListener('click', () => this.cb.onRestart?.());
    $('#btn-gameover-menu')?.addEventListener('click', () => this.cb.onQuitToMenu?.());

    $('#btn-next-level')?.addEventListener('click', () => this.cb.onNextLevel?.());
    $('#btn-replay-level')?.addEventListener('click', () => this.cb.onRestart?.());
    $('#btn-victory-levels')?.addEventListener('click', () => { this.hideVictory(); this.openLevels('victory'); });
    $('#btn-campaign-levels')?.addEventListener('click', () => { this.hideCampaignDone(); this.openLevels('campaign'); });
    $('#btn-campaign-menu')?.addEventListener('click', () => { this.hideCampaignDone(); this.cb.onQuitToMenu?.(); });

    $('#btn-pause-hud')?.addEventListener('click', () => this.cb.onPauseRequest?.());
    $('#btn-fullscreen-hud')?.addEventListener('click', () => this.cb.onFullscreenToggleHud?.());
    $('#btn-fullscreen-ok')?.addEventListener('click', () => this.cb.onStartupFullscreenOk?.());

    document.addEventListener('pointerdown', this.onPointerDown, true);
    document.addEventListener('focusin', this.onFocusIn);
  }

  onPointerDown(e) {
    const ctx = this.getActiveContext();
    if (!ctx || !this.navContext || ctx !== this.navContext) return;
    const item = e.target?.closest?.(NAV_SELECTOR);
    if (!item || !ctx.contains(item) || !this.navItems.includes(item)) return;
    const idx = this.navItems.indexOf(item);
    if (idx >= 0 && idx !== this.navIndex) {
      this.navItems.forEach((el, i) => el.classList.toggle('kbd-selected', i === idx));
      this.navIndex = idx;
    }
  }

  onFocusIn(e) {
    if (!this.navContext || !this.navItems.length) return;
    const idx = this.navItems.indexOf(e.target);
    if (idx >= 0 && idx !== this.navIndex) {
      this.navItems.forEach((el, i) => el.classList.toggle('kbd-selected', i === idx));
      this.navIndex = idx;
    }
  }

  /* ---------------- Keyboard navigation ---------------- */

  getActiveContext() {
    const id = pickTopContext(CONTEXT_SELECTORS
      .map(sel => $(sel))
      .filter(el => el && (el.id === 'update-dialog' ? !el.hidden : el.classList.contains('show')))
      .map(el => el.id));
    if (id) return document.getElementById(id);
    const menu = $('#screen-menu');
    return menu?.classList.contains('show') ? menu : null;
  }

  collectNavItems(context) {
    if (!context) return [];
    if (context.id === 'levels-overlay') {
      return [...context.querySelectorAll('#levels-grid .level-card:not(:disabled)'), $('#btn-levels-close')]
        .filter(el => el && isVisible(el));
    }
    return [...context.querySelectorAll(NAV_SELECTOR)].filter(isVisible);
  }

  clearHighlightOnly() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.kbd-selected').forEach(el => el.classList.remove('kbd-selected'));
  }

  clearNavContext() {
    this.clearHighlightOnly();
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active && active !== document.body && (active.closest?.('.overlay') || active.closest?.('#screen-menu'))) {
      active.blur?.();
    }
    this.navContext = null;
    this.navItems = [];
    this.navIndex = -1;
  }

  setNavContext(context) {
    if (!context) { this.clearNavContext(); return; }
    this.clearHighlightOnly();
    this.navContext = context;
    this.navItems = this.collectNavItems(context);
    let idx = 0;
    if (context.id === 'screen-menu') {
      const start = this.navItems.findIndex(el => el.id === 'btn-start');
      if (start >= 0) idx = start;
    } else if (context.id !== 'levels-overlay') {
      const def = this.navItems.findIndex(el => el.hasAttribute('data-nav-default'));
      if (def >= 0) idx = def;
    }
    this.navIndex = -1;
    if (this.navItems.length) this.setNavIndex(idx, { scroll: false });
  }

  setNavIndex(index, { scroll = true, focus = true } = {}) {
    if (!this.navItems.length) { this.navIndex = -1; return; }
    const n = ((index % this.navItems.length) + this.navItems.length) % this.navItems.length;
    this.navItems.forEach((el, i) => el.classList.toggle('kbd-selected', i === n));
    this.navIndex = n;
    const el = this.navItems[n];
    if (!el) return;
    if (focus) {
      try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { /* ignore */ } }
    }
    if (scroll) {
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* optional in tests */ }
    }
  }

  /** Rebuilds the item list after items were shown/hidden, keeping the
   *  selected element when it still exists. */
  refreshNavKeepingFocus() {
    if (!this.navContext) return;
    const ctx = this.navContext;
    const stillOpen = ctx.id === 'update-dialog' ? !ctx.hidden : ctx.classList.contains('show');
    if (!stillOpen) { this.refreshNavContext(); return; }
    const prev = this.navItems[this.navIndex] || null;
    this.clearHighlightOnly();
    this.navItems = this.collectNavItems(ctx);
    const idx = prev ? this.navItems.indexOf(prev) : -1;
    this.navIndex = -1;
    if (this.navItems.length) this.setNavIndex(idx >= 0 ? idx : 0, { scroll: false });
  }

  refreshNavContext() {
    const ctx = this.getActiveContext();
    if (ctx) this.setNavContext(ctx);
    else this.clearNavContext();
  }

  handleKeydown(e) {
    const ctx = this.getActiveContext();
    if (!ctx) {
      if (this.navContext) this.clearNavContext();
      return false;
    }
    if (ctx !== this.navContext) {
      this.setNavContext(ctx);
    } else if (!this.navItems.length || !this.navItems[this.navIndex] || !this.navItems[this.navIndex].isConnected) {
      this.refreshNavKeepingFocus();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;

    const key = e.key;
    const code = e.code;
    const isEnter = key === 'Enter' || code === 'Enter' || code === 'NumpadEnter';
    const isSpace = code === 'Space' || key === ' ' || key === 'Spacebar';

    if (key === 'Escape' && !isEnter && !isSpace) {
      // Do not preventDefault: the browser may use Escape to exit fullscreen.
      return this.handleEscape(ctx);
    }

    if (ctx.id === 'rules-overlay') {
      if (isEnter || isSpace) {
        e.preventDefault();
        if (e.repeat) return true;
        return this.activateCurrent();
      }
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(key)) {
        return this.scrollRules(key, e);
      }
      return false;
    }

    if (ARROWS[key]) {
      e.preventDefault();
      return this.moveSelection(ctx, ARROWS[key], e);
    }

    if (isEnter || isSpace) {
      e.preventDefault();
      if (e.repeat) return true;
      return this.activateCurrent();
    }

    return false;
  }

  scrollRules(key, e) {
    const sc = $('#rules-scroll');
    if (!sc) return false;
    e.preventDefault();
    const page = Math.max(120, (sc.clientHeight || 400) * 0.8);
    if (key === 'ArrowDown') sc.scrollTop += 64;
    else if (key === 'ArrowUp') sc.scrollTop -= 64;
    else if (key === 'PageDown') sc.scrollTop += page;
    else if (key === 'PageUp') sc.scrollTop -= page;
    else if (key === 'Home') sc.scrollTop = 0;
    else if (key === 'End') sc.scrollTop = sc.scrollHeight;
    return true;
  }

  moveSelection(ctx, direction, e) {
    if (!this.navItems.length) return false;
    const current = this.navItems[this.navIndex] || null;
    const tag = current?.tagName?.toLowerCase();
    const type = (current?.type || '').toLowerCase();
    if (tag === 'input' && type === 'range' && (direction === 'left' || direction === 'right')) {
      const step = Number(current.step) || 0.01;
      const min = Number.isFinite(Number(current.min)) ? Number(current.min) : 0;
      const max = Number.isFinite(Number(current.max)) && current.max !== '' ? Number(current.max) : 1;
      const value = Number(current.value) || 0;
      const next = Math.max(min, Math.min(max, value + (direction === 'right' ? step : -step)));
      current.value = String(Number(next.toFixed(4)));
      current.dispatchEvent(new Event('input', { bubbles: true }));
      this.cb.onUiSound?.();
      return true;
    }

    // Mode buttons form a horizontal radio group: Left/Right always stay
    // inside that group instead of jumping diagonally to another menu row.
    if (ctx.id === 'screen-menu' && current?.matches?.('[data-mode]') && (direction === 'left' || direction === 'right')) {
      const modes = this.navItems.filter(el => el.matches('[data-mode]'));
      const mi = modes.indexOf(current);
      if (mi >= 0 && modes.length > 1) {
        const nextMode = modes[(mi + (direction === 'right' ? 1 : -1) + modes.length) % modes.length];
        const ni = this.navItems.indexOf(nextMode);
        if (ni >= 0 && ni !== this.navIndex) {
          this.setNavIndex(ni);
          this.cb.onUiSound?.();
        }
      }
      return true;
    }

    let nextIndex;
    if ((ctx.id === 'levels-overlay' || ctx.id === 'screen-menu') && typeof current?.getBoundingClientRect === 'function') {
      if (ctx.id === 'levels-overlay' && current?.id === 'btn-levels-close') {
        if (direction !== 'up') return true; // Back stays put horizontally/down
        const allRects = this.navItems.map(el => el.getBoundingClientRect());
        nextIndex = spatialNext(allRects, this.navIndex, 'up');
      } else if (ctx.id === 'levels-overlay' && (direction === 'left' || direction === 'right')) {
        // Horizontal arrows move only between level cards; Back is reached
        // with ArrowDown from the bottom row.
        const cards = this.navItems.filter(el => el.classList.contains('level-card'));
        const cardIndex = cards.indexOf(current);
        const cardRects = cards.map(el => el.getBoundingClientRect());
        const cardNext = spatialNext(cardRects, cardIndex, direction);
        nextIndex = cardNext >= 0 ? this.navItems.indexOf(cards[cardNext]) : -1;
      } else {
        const rects = this.navItems.map(el => el.getBoundingClientRect());
        nextIndex = spatialNext(rects, this.navIndex, direction);
      }
      if (nextIndex < 0 && ctx.id === 'screen-menu' && (direction === 'up' || direction === 'down')) {
        nextIndex = direction === 'down' ? 0 : this.navItems.length - 1;
      }
      if (nextIndex < 0) return true; // stay put at the edge of the grid
    } else {
      const delta = (direction === 'down' || direction === 'right') ? 1 : -1;
      nextIndex = stepIndex(this.navIndex, this.navItems.length, delta);
    }

    if (nextIndex !== this.navIndex) {
      this.setNavIndex(nextIndex);
      this.cb.onUiSound?.();
    }
    return true;
  }

  activateCurrent() {
    if (this.navIndex < 0 || !this.navItems.length) return false;
    const el = this.navItems[this.navIndex];
    if (!el || !isVisible(el)) return false;
    const type = (el.type || '').toLowerCase();
    if (el.tagName.toLowerCase() === 'input' && type === 'range') return true;
    this.cb.onUiSound?.();
    el.click();
    return true;
  }

  handleEscape(ctx) {
    const id = ctx.id;
    if (id === 'update-dialog') { $('#btn-update-later')?.click(); this.refreshNavContext(); return true; }
    if (id === 'quit-confirm') { this.cancelQuit(); return true; }
    if (id === 'settings-overlay') { this.closeSettings(); return true; }
    if (id === 'records-overlay') { this.closeRecords(); return true; }
    if (id === 'rules-overlay') { this.closeRules(); return true; }
    if (id === 'levels-overlay') { this.closeLevels(); return true; }
    if (id === 'pause-overlay') { this.cb.onResume?.(); return true; }
    return false;
  }

  /* ---------------- Menu and mode ---------------- */

  syncModeButtons() {
    document.querySelectorAll('[data-mode]').forEach(b => {
      const active = b.dataset.mode === this.mode;
      b.classList.toggle('mode-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    const choose = $('#btn-choose-level');
    if (choose) choose.hidden = this.mode !== 'arcade';
    this.updateMenuHint();
    if (this.navContext?.id === 'screen-menu') this.refreshNavKeepingFocus();
  }

  updateMenuHint() {
    const hint = $('#menu-next-hint');
    if (!hint) return;
    if (this.mode === 'arcade' && this.campaign) {
      const next = this.nextUncompleted();
      if (next) {
        hint.hidden = false;
        hint.textContent = `${this.t('menu.level')} ${next}: ${this.t(`levels.l${next}.name`)}`;
      } else { hint.hidden = true; }
    } else hint.hidden = true;
  }

  nextUncompleted() {
    if (!this.campaign) return 1;
    for (const lv of LEVELS) if (!this.campaign.isCompleted(lv.id)) return lv.id;
    return null;
  }

  /* ---------------- Language and install ---------------- */

  syncLangPill() {
    const lang = this.i18n.language;
    for (const [sel, code] of [['#menu-lang-en', 'en'], ['#menu-lang-ru', 'ru']]) {
      $(sel)?.setAttribute('aria-pressed', String(lang === code));
    }
  }

  refreshInstall() {
    const state = this.installManager?.state ?? 'unavailable';
    const available = state === 'available';
    const prompting = state === 'prompting';
    const installed = state === 'installed';
    const menuBtn = $('#btn-install-menu');
    const settingsBtn = $('#btn-install-settings');
    const row = $('#settings-app-row');
    const status = $('#install-status-settings');
    const hint = $('#install-unavailable-menu');

    // Show only controls that can actually do something. When installation
    // is unavailable the whole Settings row is hidden (no empty heading);
    // when installed the row shows a real "Installed" status instead of a
    // useless install button.
    if (menuBtn) { menuBtn.hidden = !available; menuBtn.disabled = !available; }
    if (settingsBtn) {
      settingsBtn.hidden = !(available || prompting);
      settingsBtn.disabled = !available;
      settingsBtn.textContent = prompting ? this.t('pwa.installing') : this.t('settings.installApp');
    }
    if (row) row.hidden = !(available || prompting || installed);
    if (status) status.hidden = !installed;
    if (hint) hint.hidden = true;

    if (this.navContext && (this.navContext.id === 'settings-overlay' || this.navContext.id === 'screen-menu')) {
      this.refreshNavKeepingFocus();
    }
  }

  syncSettingsInputs() {
    const s = this.settings.getAll();
    const set = (sel, fn) => { const el = $(sel); if (el) fn(el); };
    set('#set-music', el => el.checked = s.musicOn);
    set('#set-music-vol', el => el.value = s.musicVolume);
    set('#set-sfx', el => el.checked = s.sfxOn);
    set('#set-sfx-vol', el => el.value = s.sfxVolume);
    set('#set-fullscreen', el => el.checked = Boolean(document.fullscreenElement));
    this.refreshInstall();
  }

  setFullscreenCheckbox(on) { const el = $('#set-fullscreen'); if (el) el.checked = on; }

  showStartupFullscreen() {
    const el = $('#fullscreen-overlay');
    if (!el) return;
    el.classList.add('show');
    document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  hideStartupFullscreen() {
    const el = $('#fullscreen-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
    document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
    this.refreshNavContext();
  }

  /* ---------------- Screens ---------------- */

  showMenu() {
    this.hideAllOverlays();
    $('#screen-menu')?.classList.add('show');
    $('#screen-game')?.classList.remove('show');
    this.refreshInstall();
    this.syncSettingsInputs();
    this.syncLangPill();
    this.syncModeButtons();
    this.setNavContext($('#screen-menu'));
  }

  showGame() {
    $('#screen-menu')?.classList.remove('show');
    $('#screen-game')?.classList.add('show');
    this.hideAllOverlays();
    this.clearNavContext();
  }

  hideAllOverlays() {
    for (const sel of ['#pause-overlay', '#settings-overlay', '#records-overlay', '#rules-overlay', '#gameover-overlay', '#quit-confirm', '#levels-overlay', '#victory-overlay', '#campaign-done-overlay', '#fullscreen-overlay', '#countdown-overlay']) {
      $(sel)?.classList.remove('show');
    }
    document.body.classList.remove('overlay-open');
    if (this.navContext && this.navContext.id !== 'screen-menu') this.clearNavContext();
    else if (this.navContext?.id === 'screen-menu') this.clearHighlightOnly();
  }

  openSettings() {
    this.installManager?.sync?.();
    this.syncSettingsInputs();
    $('#settings-overlay')?.classList.add('show');
    document.body.classList.add('overlay-open');
    this.setNavContext($('#settings-overlay'));
  }

  closeSettings() {
    const el = $('#settings-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
    document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
    this.cb.onSettingsClosed?.();
    if (this.navContext) return;
    const pause = $('#pause-overlay');
    if (pause?.classList.contains('show')) this.setNavContext(pause);
    else this.refreshNavContext();
  }

  isSettingsOpen() { return $('#settings-overlay')?.classList.contains('show'); }

  openRecords() {
    const r = this.records.getAll();
    const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    setText('#rec-classic', String(r.classicBest));
    setText('#rec-arcade', String(r.arcadeBest));
    setText('#rec-maxlen', String(r.maxLength));
    setText('#rec-played', String(r.gamesPlayed));
    const tbody = $('#records-last tbody');
    if (tbody) {
      tbody.replaceChildren();
      if (!r.lastGames.length) {
        const tr = document.createElement('tr');
        tr.className = 'records-empty';
        const td = document.createElement('td');
        td.colSpan = 4;
        td.textContent = this.t('records.empty');
        tr.appendChild(td);
        tbody.appendChild(tr);
      } else {
        for (const g of r.lastGames) {
          const tr = document.createElement('tr');
          tr.className = `record-row mode-${g.mode}`;
          const modeTd = document.createElement('td');
          const badge = document.createElement('span');
          badge.className = 'mode-badge';
          const modeLabel = g.mode === 'arcade' ? this.t('hud.modeArcade') : this.t('hud.modeClassic');
          badge.textContent = modeLabel;
          modeTd.appendChild(badge);
          if (g.mode === 'arcade' && g.levelId) {
            const lv = document.createElement('span');
            lv.className = 'record-level';
            lv.textContent = `L${g.levelId}${g.won ? ' ✓' : ''}`;
            modeTd.appendChild(lv);
          }
          const scoreTd = document.createElement('td'); scoreTd.textContent = String(g.score);
          const lenTd = document.createElement('td'); lenTd.textContent = String(g.length);
          const dateTd = document.createElement('td');
          dateTd.textContent = g.date ? new Date(g.date).toLocaleDateString(this.i18n.language === 'ru' ? 'ru-RU' : 'en-US') : '';
          tr.append(modeTd, scoreTd, lenTd, dateTd);
          tbody.appendChild(tr);
        }
      }
    }
    const el = $('#records-overlay');
    el?.classList.add('show');
    document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  closeRecords() {
    const el = $('#records-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) this.clearNavContext();
    document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
    this.refreshNavContext();
  }

  renderRulesItems() {
    const wrap = $('#rules-items');
    if (!wrap) return;
    wrap.replaceChildren();
    for (const kind of RULE_ITEM_KINDS) {
      const card = document.createElement('div');
      card.className = 'rule-item';
      card.dataset.kind = kind;
      const icon = document.createElement('canvas');
      icon.className = 'item-icon';
      icon.width = 76; icon.height = 76;
      icon.setAttribute('aria-hidden', 'true');
      const body = document.createElement('div');
      body.className = 'rule-item-body';
      const head = document.createElement('div');
      head.className = 'rule-item-head';
      const name = document.createElement('strong');
      name.className = 'rule-item-name';
      name.textContent = this.t(`rules.items.${kind}.name`);
      const points = document.createElement('span');
      points.className = 'rule-item-points';
      points.textContent = this.t(`rules.items.${kind}.points`);
      head.append(name, points);
      const effect = document.createElement('p');
      effect.className = 'rule-item-effect';
      effect.textContent = this.t(`rules.items.${kind}.effect`);
      const note = document.createElement('p');
      note.className = 'rule-item-note';
      note.textContent = this.t(`rules.items.${kind}.note`);
      body.append(head, effect, note);
      card.append(icon, body);
      wrap.appendChild(card);
      this.renderer?.drawItemIcon?.(icon, kind);
    }
  }

  openRules() {
    this.renderRulesItems();
    const el = $('#rules-overlay');
    el?.classList.add('show');
    document.body.classList.add('overlay-open');
    const sc = $('#rules-scroll'); if (sc) sc.scrollTop = 0;
    this.setNavContext(el);
  }

  closeRules() {
    const el = $('#rules-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) this.clearNavContext();
    document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
    this.refreshNavContext();
  }

  /* ---------------- Level select ---------------- */

  drawLevelPreviews() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    document.querySelectorAll('#levels-grid .lv-preview').forEach(canvas => {
      const id = Number(canvas.dataset.levelId);
      const lv = LEVELS.find(l => l.id === id);
      if (lv) drawLevelPreview(canvas, lv, { dpr });
    });
  }

  openLevels(returnTo = null) {
    const grid = $('#levels-grid'); if (!grid) return;
    this.levelsReturn = returnTo || null;
    grid.replaceChildren();
    let completedCount = 0;
    for (const lv of LEVELS) {
      const unlocked = this.campaign ? this.campaign.isUnlocked(lv.id) : lv.id === 1;
      const completed = this.campaign ? this.campaign.isCompleted(lv.id) : false;
      const stars = this.campaign ? this.campaign.starsFor(lv.id) : 0;
      const best = this.campaign ? this.campaign.bestFor(lv.id) : 0;
      if (completed) completedCount += 1;
      const statusKey = completed ? 'levelsSelect.completed' : unlocked ? 'levelsSelect.play' : 'levelsSelect.locked';
      const statusText = this.t(statusKey);
      const nameText = this.t(lv.nameKey);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card' + (completed ? ' completed' : '') + (unlocked ? '' : ' locked');
      card.disabled = !unlocked;
      card.dataset.levelId = String(lv.id);
      card.dataset.stars = String(stars);
      card.setAttribute('aria-label', `${this.t('menu.level')} ${lv.id}: ${nameText}. ${statusText}. ${this.t('levelsSelect.stars')}: ${stars}/3`);

      const num = document.createElement('span');
      num.className = 'lv-num';
      num.append(document.createTextNode(`${this.t('menu.level')} ${lv.id}`));
      const shape = document.createElement('span');
      shape.className = 'lv-shape';
      shape.textContent = this.t(`shapes.${lv.shape}`);
      num.appendChild(shape);

      const preview = document.createElement('canvas');
      preview.className = 'lv-preview';
      preview.dataset.levelId = String(lv.id);
      preview.setAttribute('aria-hidden', 'true');

      const name = document.createElement('span');
      name.className = 'lv-name';
      name.textContent = `${completed ? '✓ ' : ''}${nameText}`;

      const desc = document.createElement('span');
      desc.className = 'lv-desc';
      desc.textContent = this.t(lv.descKey);

      const footer = document.createElement('span');
      footer.className = 'lv-footer';
      const status = document.createElement('span');
      status.className = `lv-status status-${completed ? 'completed' : unlocked ? 'available' : 'locked'}`;
      status.textContent = statusText;
      const starRow = document.createElement('span');
      starRow.className = 'lv-stars';
      starRow.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 3; i += 1) {
        const st = document.createElement('span');
        st.className = `star ${i < stars ? 'filled' : 'empty'}`;
        st.textContent = STAR_PATH;
        starRow.appendChild(st);
      }
      footer.append(status, starRow);

      const meta = document.createElement('span');
      meta.className = 'lv-meta';
      meta.textContent = unlocked
        ? `${this.t('levelsSelect.best')}: ${best} · ${this.t('hud.fruits')}: ${lv.fruits}`
        : `${this.t('levelsSelect.locked')} · ${this.t('hud.fruits')}: ${lv.fruits}`;

      card.append(num, preview, name, desc, footer, meta);
      card.addEventListener('click', () => {
        if (!unlocked) return;
        this.levelsReturn = null;
        this.closeLevels();
        this.cb.onStartLevel?.(lv.id);
      });
      grid.appendChild(card);
    }
    const progress = $('#levels-progress');
    if (progress) progress.textContent = this.t('levelsSelect.progress', { done: completedCount, total: LEVELS.length });
    const el = $('#levels-overlay');
    el?.classList.add('show');
    document.body.classList.add('overlay-open');
    this.drawLevelPreviews();
    this.setNavContext(el);
  }

  closeLevels() {
    const el = $('#levels-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
    const ret = this.levelsReturn;
    this.levelsReturn = null;
    if (ret === 'victory' && this.lastVictory) { this.showVictory(this.lastVictory); return; }
    if (ret === 'campaign' && this.lastCampaignDone) { this.showCampaignDone(this.lastCampaignDone); return; }
    document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
    this.refreshNavContext();
  }

  isLevelsOpen() { return $('#levels-overlay')?.classList.contains('show'); }

  /* ---------------- Pause and confirm ---------------- */

  showPause() {
    $('#gameover-overlay')?.classList.remove('show');
    const el = $('#pause-overlay');
    el?.classList.add('show'); document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  hidePause() {
    const el = $('#pause-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
    document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show')));
  }

  isPauseOpen() { return $('#pause-overlay')?.classList.contains('show'); }

  confirmQuit() {
    const el = $('#quit-confirm');
    el?.classList.add('show'); document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  cancelQuit() {
    const el = $('#quit-confirm');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
    const pause = $('#pause-overlay');
    if (pause?.classList.contains('show')) this.setNavContext(pause);
    else { document.body.classList.toggle('overlay-open', Boolean(document.querySelector('.overlay.show'))); this.refreshNavContext(); }
  }

  /* ---------------- Results ---------------- */

  showVictory(data) {
    const { levelId, score, fruits, length, stars, bestStars = stars, rating = null, isLast, reward = 0 } = data;
    this.lastVictory = { ...data };
    const setText = (sel, txt) => { const el = $(sel); if (el) { el.textContent = txt; el.hidden = !txt; } };
    const lv = LEVELS.find(l => l.id === levelId);
    setText('#victory-level-name', lv ? `${this.t('menu.level')} ${levelId}: ${this.t(lv.nameKey)}` : '');
    const starRow = $('#victory-stars');
    if (starRow) {
      starRow.replaceChildren();
      for (let i = 0; i < 3; i += 1) {
        const st = document.createElement('span');
        st.className = `star ${i < stars ? 'filled' : 'empty'}`;
        st.style.setProperty('--i', String(i));
        st.textContent = STAR_PATH;
        starRow.appendChild(st);
      }
      starRow.setAttribute('aria-label', `${stars}/3`);
    }
    setText('#victory-rating', this.t(`victory.rating.${stars === 3 ? 'three' : stars === 2 ? 'two' : 'one'}`));
    if (stars >= 3) {
      setText('#victory-progress', this.t('victory.maxStars'));
    } else if (rating?.next) {
      setText('#victory-progress', this.t('victory.nextStar', { score: rating.next.score, time: rating.next.time }));
    } else {
      setText('#victory-progress', '');
    }
    if (bestStars > stars) setText('#victory-best', this.t('victory.bestSaved', { stars: bestStars }));
    else setText('#victory-best', '');
    setText('#victory-score', String(score));
    setText('#victory-fruits', String(fruits));
    setText('#victory-length', String(length));
    setText('#victory-next', `+${reward}`);
    const nextBtn = $('#btn-next-level');
    if (nextBtn) {
      nextBtn.hidden = Boolean(isLast);
      nextBtn.textContent = isLast ? this.t('victory.campaignDone') : this.t('victory.nextLevel');
    }
    const el = $('#victory-overlay');
    el?.classList.add('show'); document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  hideVictory() {
    const el = $('#victory-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
  }

  showCampaignDone(data) {
    this.lastCampaignDone = { ...data };
    const { totalBest, gamesPlayed } = data;
    const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    setText('#campaign-total', String(totalBest));
    setText('#campaign-games', String(gamesPlayed));
    const el = $('#campaign-done-overlay');
    el?.classList.add('show'); document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  hideCampaignDone() {
    const el = $('#campaign-done-overlay');
    el?.classList.remove('show');
    if (this.navContext === el) { this.clearHighlightOnly(); this.navContext = null; this.navItems = []; this.navIndex = -1; }
  }

  showGameOver({ score, best, length, isRecord, cause }) {
    this.hidePause();
    const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    setText('#go-cause', this.t(`gameOver.${cause === 'self' || cause === 'wall' || cause === 'obstacle' ? cause : 'wall'}`));
    setText('#go-score', String(score));
    setText('#go-best', String(best));
    setText('#go-length', String(length));
    $('#go-record')?.classList.toggle('show', Boolean(isRecord));
    const again = $('#btn-play-again');
    if (again) again.textContent = this.currentLevelId ? this.t('gameOver.retryLevel') : this.t('gameOver.playAgain');
    const el = $('#gameover-overlay');
    el?.classList.add('show'); document.body.classList.add('overlay-open');
    this.setNavContext(el);
  }

  hideGameOver() { $('#gameover-overlay')?.classList.remove('show'); }

  /* ---------------- HUD ---------------- */

  updateHud({ score, best, length, mode, levelId = null, fruitsEaten = 0, fruitsTarget = 0, exitOpen = false, shield, slow, boost, shapeKey = null }) {
    const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    setText('#hud-score', String(score));
    setText('#hud-best', String(best));
    setText('#hud-length', String(length));
    setText('#hud-mode', mode === 'arcade' ? this.t('hud.modeArcade') : this.t('hud.modeClassic'));
    const campaign = Boolean(levelId);
    const ls = $('#hud-level-stat'); if (ls) ls.hidden = !campaign;
    const fs = $('#hud-fruits-stat'); if (fs) fs.hidden = !campaign;
    const as = $('#hud-arena-stat'); if (as) as.hidden = !campaign;
    if (campaign) {
      setText('#hud-level', String(levelId));
      setText('#hud-fruits', `${fruitsEaten}/${fruitsTarget}`);
      if (shapeKey) setText('#hud-arena', this.t(shapeKey));
      const goal = $('#hud-goal');
      if (goal) {
        goal.hidden = false;
        goal.textContent = exitOpen ? this.t('hud.exitOpen') : this.t('hud.exitClosed');
        goal.classList.toggle('open', exitOpen);
      }
    } else {
      const goal = $('#hud-goal'); if (goal) goal.hidden = true;
    }
    $('#hud-shield')?.classList.toggle('show', Boolean(shield));
    $('#hud-slow')?.classList.toggle('show', Boolean(slow));
    $('#hud-boost')?.classList.toggle('show', Boolean(boost));
  }

  updatePortalLinks(lang) {
    const href = this.i18n.portalHref ? this.i18n.portalHref(lang) : `https://ecomsys.github.io/cosmic-games/${lang === 'ru' ? 'ru' : 'en'}/`;
    document.querySelectorAll('[data-portal]').forEach(a => { a.href = href; });
  }
}
