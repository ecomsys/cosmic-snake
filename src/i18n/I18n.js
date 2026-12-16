import en from './locales/en.json';
import ru from './locales/ru.json';

export const TRANSLATIONS = Object.freeze({ en, ru });
export const SUPPORTED_LANGUAGES = Object.freeze(['ru', 'en']);
export const DEFAULT_LANGUAGE = 'en';
export const UNIVERSE_LANG_KEY = 'cosmic-universe-lang';
export const PORTAL_BASE_URL = 'https://ecomsys.github.io/cosmic-games';

export function isSupportedLang(value) {
  return SUPPORTED_LANGUAGES.includes(value);
}

/** Language from a URL path segment: /en/, /cosmic-arkanoid/ru/, etc. */
export function languageFromPath(pathname = '') {
  const segments = String(pathname).split('/').filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const segment = segments[i].toLowerCase();
    if (segment === 'index.html') continue;
    return isSupportedLang(segment) ? segment : null;
  }
  return null;
}

/** Reads a valid `?lang=` value from a URL search string, else null. */
export function languageFromSearch(search = '') {
  try {
    const value = new URLSearchParams(search ?? '').get('lang')?.toLowerCase();
    return isSupportedLang(value) ? value : null;
  } catch {
    return null;
  }
}

export function languageFromBrowserList(list) {
  for (const entry of list ?? []) {
    const prefix = String(entry ?? '').toLowerCase().split('-')[0];
    if (isSupportedLang(prefix)) return prefix;
  }
  return null;
}

export function readUniverseLanguage(storage) {
  try {
    const store = storage ?? globalThis.localStorage;
    const value = store?.getItem(UNIVERSE_LANG_KEY);
    return isSupportedLang(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeUniverseLanguage(language, storage) {
  if (!isSupportedLang(language)) return false;
  try {
    const store = storage ?? globalThis.localStorage;
    store?.setItem(UNIVERSE_LANG_KEY, language);
    return true;
  } catch {
    return false;
  }
}

/** Portal URL for a language: /ru/ for Russian, /en/ otherwise. */
export function portalHref(language) {
  return `${PORTAL_BASE_URL}/${language === 'ru' ? 'ru' : 'en'}/`;
}

/**
 * Rewrites a pathname for a language segment: replaces a trailing en/ru
 * segment in place, otherwise appends one. Always ends with a slash.
 */
export function pathForLanguage(language, pathname = '/') {
  const lang = isSupportedLang(language) ? language : DEFAULT_LANGUAGE;
  const segments = String(pathname || '/').split('/').filter(Boolean);
  while (segments.length && segments[segments.length - 1] === 'index.html') segments.pop();
  if (segments.length && isSupportedLang(segments[segments.length - 1].toLowerCase())) {
    segments[segments.length - 1] = lang;
  } else {
    segments.push(lang);
  }
  return `/${segments.join('/')}/`;
}

function resolvePath(source, key) {
  return key.split('.').reduce((value, segment) => (
    value && typeof value === 'object' ? value[segment] : undefined
  ), source);
}

/**
 * Resolve the initial language before any UI is rendered.
 * Priority: URL path segment (/en/ or /ru/) > shared `cosmic-universe-lang` key > stored game preference > `?lang=` (legacy compat) > browser
 * language > English (the default language).
 * The third argument may carry { pathname, universeLang, browserLanguages };
 * a plain string is treated as the stored preference for older callers.
 */
export function resolveInitialLanguage(search = '', storedLanguage, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fromPath = languageFromPath(opts.pathname ?? '');
  if (fromPath) return fromPath;
  if (isSupportedLang(opts.universeLang)) return opts.universeLang;
  if (isSupportedLang(storedLanguage)) return storedLanguage;
  const fromSearch = languageFromSearch(search);
  if (fromSearch) return fromSearch;
  const fromBrowser = languageFromBrowserList(opts.browserLanguages);
  if (fromBrowser) return fromBrowser;
  return DEFAULT_LANGUAGE;
}

export class I18n {
  constructor(initialLanguage = DEFAULT_LANGUAGE) {
    this.translations = TRANSLATIONS;
    this.language = SUPPORTED_LANGUAGES.includes(initialLanguage) ? initialLanguage : DEFAULT_LANGUAGE;
    this.listeners = new Set();
    document.documentElement.lang = this.language;
  }

  t(key, variables = {}) {
    let template = resolvePath(this.translations[this.language], key);
    if (typeof template !== 'string') {
      template = resolvePath(this.translations.en, key);
    }
    if (typeof template !== 'string') return key;

    return template.replace(/\{(\w+)\}/g, (match, name) => (
      Object.prototype.hasOwnProperty.call(variables, name) ? String(variables[name]) : match
    ));
  }

  setLanguage(language) {
    if (!SUPPORTED_LANGUAGES.includes(language) || language === this.language) return false;
    this.language = language;
    document.documentElement.lang = language;
    this.apply();
    for (const listener of this.listeners) listener(language);
    return true;
  }

  toggle() {
    return this.setLanguage(this.language === 'ru' ? 'en' : 'ru');
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  apply(root = document) {
    root.querySelectorAll('[data-i18n]').forEach((element) => {
      const key = element.getAttribute('data-i18n');
      if (key) element.textContent = this.t(key);
    });
    root.querySelectorAll('[data-i18n-aria]').forEach((element) => {
      const key = element.getAttribute('data-i18n-aria');
      if (key) element.setAttribute('aria-label', this.t(key));
    });
    root.querySelectorAll('[data-i18n-title]').forEach((element) => {
      const key = element.getAttribute('data-i18n-title');
      if (key) element.setAttribute('title', this.t(key));
    });
  }

  formatNumber(value) {
    return new Intl.NumberFormat(this.language === 'ru' ? 'ru-RU' : 'en-US').format(
      Math.max(0, Math.round(Number(value) || 0)),
    );
  }

  formatTime(seconds) {
    const safe = Math.max(0, Math.round(Number(seconds) || 0));
    const minutes = Math.floor(safe / 60);
    const rest = safe % 60;
    return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }
}
