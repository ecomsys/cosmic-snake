export const SETTINGS_KEY = 'cosmic-snake.settings.v1';
export const PROGRESS_KEY = 'cosmic-snake.progress.v1';
export const RECORDS_KEY = 'cosmic-snake.records.v1';

function clamp01(v, fb) { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fb; }
function readJSON(storage, key) { try { const r = storage?.getItem(key); if (!r) return null; const p = JSON.parse(r); return p && typeof p === 'object' ? p : null; } catch { return null; } }
function writeJSON(storage, key, val) { try { storage?.setItem(key, JSON.stringify(val)); return true; } catch { return false; } }

export function defaultSettings() { return { musicOn: true, musicVolume: 0.25, sfxOn: true, sfxVolume: 0.5, language: 'en' }; }
export function sanitizeSettings(raw, fb = defaultSettings()) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    musicOn: typeof s.musicOn === 'boolean' ? s.musicOn : fb.musicOn,
    musicVolume: clamp01(s.musicVolume, fb.musicVolume),
    sfxOn: typeof s.sfxOn === 'boolean' ? s.sfxOn : fb.sfxOn,
    sfxVolume: clamp01(s.sfxVolume, fb.sfxVolume),
    language: (s.language === 'ru' || s.language === 'en') ? s.language : fb.language,
  };
}
export class SettingsStore {
  constructor(storage = globalThis.localStorage) { this.storage = storage; this.data = sanitizeSettings(readJSON(storage, SETTINGS_KEY)); }
  get(k) { return this.data[k]; }
  getAll() { return { ...this.data }; }
  set(patch) { this.data = sanitizeSettings({ ...this.data, ...patch }, defaultSettings()); writeJSON(this.storage, SETTINGS_KEY, this.data); return this.data; }
  save() { return writeJSON(this.storage, SETTINGS_KEY, this.data); }
}

export function defaultRecords() { return { classicBest: 0, arcadeBest: 0, maxLength: 0, gamesPlayed: 0, lastGames: [] }; }
export function sanitizeRecords(raw) {
  const d = defaultRecords(); if (!raw || typeof raw !== 'object') return d;
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const last = Array.isArray(raw.lastGames) ? raw.lastGames.slice(0, 5).map(g => ({
    mode: g && g.mode === 'arcade' ? 'arcade' : 'classic',
    score: num(g?.score), length: num(g?.length), date: typeof g?.date === 'string' ? g.date : '',
    levelId: g && g.levelId != null ? num(g.levelId) : null,
    won: Boolean(g?.won),
  })) : [];
  return { classicBest: num(raw.classicBest), arcadeBest: num(raw.arcadeBest), maxLength: num(raw.maxLength), gamesPlayed: num(raw.gamesPlayed), lastGames: last };
}
export class RecordsStore {
  constructor(storage = globalThis.localStorage) { this.storage = storage; this.data = sanitizeRecords(readJSON(storage, RECORDS_KEY)); }
  getAll() { return sanitizeRecords(this.data); }
  bestFor(mode) { return mode === 'arcade' ? this.data.arcadeBest : this.data.classicBest; }
  recordGame({ mode, score, length, levelId = null, won = false }) {
    const isRecord = score > this.bestFor(mode);
    if (mode === 'arcade') this.data.arcadeBest = Math.max(this.data.arcadeBest, score); else this.data.classicBest = Math.max(this.data.classicBest, score);
    this.data.maxLength = Math.max(this.data.maxLength, length);
    this.data.gamesPlayed += 1;
    this.data.lastGames = [{ mode: mode === 'arcade' ? 'arcade' : 'classic', score, length, date: new Date().toISOString(), levelId, won }, ...this.data.lastGames].slice(0, 5);
    writeJSON(this.storage, RECORDS_KEY, this.data);
    // progress mirror keyed for future migration safety
    writeJSON(this.storage, PROGRESS_KEY, { gamesPlayed: this.data.gamesPlayed, updatedAt: new Date().toISOString() });
    return { isRecord, ...this.getAll() };
  }
}

export const CAMPAIGN_KEY = 'cosmic-snake.campaign.v1';

export function defaultCampaign() {
  return { unlocked: 1, completed: {}, best: {}, stars: {} };
}

export function sanitizeCampaign(raw) {
  const d = defaultCampaign();
  if (!raw || typeof raw !== 'object') return d;
  const num = (v, fb = 0) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(0, n) : fb;
  };
  const unlocked = Math.max(1, Math.min(20, num(raw.unlocked, 1)));
  const completed = {};
  const best = {};
  const stars = {};
  if (raw.completed && typeof raw.completed === 'object') {
    for (let i = 1; i <= 20; i += 1) if (raw.completed[String(i)] || raw.completed[i]) completed[String(i)] = true;
  }
  if (raw.best && typeof raw.best === 'object') {
    for (let i = 1; i <= 20; i += 1) { const v = num(raw.best[String(i)]); if (v > 0) best[String(i)] = v; }
  }
  if (raw.stars && typeof raw.stars === 'object') {
    for (let i = 1; i <= 20; i += 1) { const v = Math.max(0, Math.min(3, num(raw.stars[String(i)]))); if (v > 0) stars[String(i)] = v; }
  }
  // Completed levels imply the next level is unlocked.
  let maxUnlock = unlocked;
  for (let i = 1; i <= 20; i += 1) if (completed[String(i)]) maxUnlock = Math.max(maxUnlock, Math.min(20, i + 1));
  return { unlocked: maxUnlock, completed, best, stars };
}

export class CampaignStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.data = sanitizeCampaign(readJSON(storage, CAMPAIGN_KEY));
  }
  getAll() { return sanitizeCampaign(this.data); }
  isUnlocked(id) { return id >= 1 && id <= 20 && id <= this.data.unlocked; }
  isCompleted(id) { return Boolean(this.data.completed[String(id)]); }
  starsFor(id) { return this.data.stars[String(id)] || 0; }
  bestFor(id) { return this.data.best[String(id)] || 0; }
  completeLevel(id, score, stars) {
    const nId = Math.max(1, Math.min(20, Math.floor(Number(id) || 1)));
    const nScore = Math.max(0, Math.floor(Number(score) || 0));
    const nStars = Math.max(1, Math.min(3, Math.floor(Number(stars) || 1)));
    this.data.completed[String(nId)] = true;
    this.data.best[String(nId)] = Math.max(this.data.best[String(nId)] || 0, nScore);
    this.data.stars[String(nId)] = Math.max(this.data.stars[String(nId)] || 0, nStars);
    this.data.unlocked = Math.max(this.data.unlocked, Math.min(20, nId + 1));
    this.data = sanitizeCampaign(this.data);
    writeJSON(this.storage, CAMPAIGN_KEY, this.data);
    return this.getAll();
  }
  save() { return writeJSON(this.storage, CAMPAIGN_KEY, this.data); }
}
