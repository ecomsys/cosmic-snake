import { describe, it, expect } from 'vitest';
import en from '../../src/i18n/locales/en.json';
import ru from '../../src/i18n/locales/ru.json';
import { resolveInitialLanguage, pathForLanguage, portalHref } from '../../src/i18n/I18n.js';

function flatten(v, p = '', r = {}) {
  for (const [k, val] of Object.entries(v)) {
    const nk = p ? `${p}.${k}` : k;
    if (val && typeof val === 'object') flatten(val, nk, r); else r[nk] = val;
  } return r;
}

describe('dictionaries', () => {
  it('have identical keys and no empty strings', () => {
    const ef = flatten(en), rf = flatten(ru);
    expect(Object.keys(rf).sort()).toEqual(Object.keys(ef).sort());
    for (const k of Object.keys(ef)) {
      expect(String(ef[k]).trim().length, k).toBeGreaterThan(0);
      expect(String(rf[k]).trim().length, k).toBeGreaterThan(0);
    }
  });
});

describe('language priority', () => {
  it('path wins over universe and stored', () => {
    expect(resolveInitialLanguage('?lang=en', 'en', { pathname: '/cosmic-snake/ru/', universeLang: 'en', browserLanguages: ['en'] })).toBe('ru');
  });
  it('universe wins over stored and query', () => {
    expect(resolveInitialLanguage('?lang=en', 'en', { pathname: '/cosmic-snake/', universeLang: 'ru', browserLanguages: ['en'] })).toBe('ru');
  });
  it('stored wins over query', () => {
    expect(resolveInitialLanguage('?lang=ru', 'en', { pathname: '/cosmic-snake/', universeLang: null, browserLanguages: ['ru'] })).toBe('en');
  });
  it('query wins over browser', () => {
    expect(resolveInitialLanguage('?lang=ru', null, { pathname: '/cosmic-snake/', universeLang: null, browserLanguages: ['en'] })).toBe('ru');
  });
  it('browser then english default', () => {
    expect(resolveInitialLanguage('', null, { pathname: '/', universeLang: null, browserLanguages: ['ru-RU'] })).toBe('ru');
    expect(resolveInitialLanguage('', null, { pathname: '/', universeLang: null, browserLanguages: ['fr'] })).toBe('en');
  });
  it('pathForLanguage and portalHref', () => {
    expect(pathForLanguage('ru', '/cosmic-snake/en/')).toBe('/cosmic-snake/ru/');
    expect(pathForLanguage('en', '/cosmic-snake/')).toBe('/cosmic-snake/en/');
    expect(portalHref('ru')).toBe('https://ecomsys.github.io/cosmic-games/ru/');
    expect(portalHref('en')).toBe('https://ecomsys.github.io/cosmic-games/en/');
  });
});
