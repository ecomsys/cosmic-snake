import { describe, it, expect, beforeEach } from 'vitest';
import { SettingsStore, RecordsStore, SETTINGS_KEY, RECORDS_KEY } from '../../src/storage/storage.js';

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

describe('settings storage', () => {
  let s;
  beforeEach(() => { s = new MemStorage(); });
  it('defaults and persists', () => {
    const st = new SettingsStore(s);
    expect(st.data.musicVolume).toBe(0.25);
    st.set({ musicVolume: 0.8, language: 'ru' });
    expect(s.getItem(SETTINGS_KEY)).toContain('"ru"');
    const st2 = new SettingsStore(s);
    expect(st2.data.musicVolume).toBe(0.8);
    expect(st2.data.language).toBe('ru');
  });
  it('sanitizes bad data', () => {
    s.setItem(SETTINGS_KEY, '{"musicVolume": 99, "language": "de", "musicOn": "yes"}');
    const st = new SettingsStore(s);
    expect(st.data.musicVolume).toBe(1);
    expect(st.data.language).toBe('en');
    expect(st.data.musicOn).toBe(true);
  });
  it('survives broken json', () => {
    s.setItem(SETTINGS_KEY, '{broken');
    expect(() => new SettingsStore(s)).not.toThrow();
  });
});

describe('records storage', () => {
  let s;
  beforeEach(() => { s = new MemStorage(); });
  it('keeps separate bests and last games', () => {
    const r = new RecordsStore(s);
    const res1 = r.recordGame({ mode: 'classic', score: 120, length: 17 });
    expect(res1.isRecord).toBe(true);
    expect(res1.classicBest).toBe(120);
    expect(res1.arcadeBest).toBe(0);
    r.recordGame({ mode: 'arcade', score: 50, length: 9 });
    const all = new RecordsStore(s).getAll();
    expect(all.arcadeBest).toBe(50);
    expect(all.gamesPlayed).toBe(2);
    expect(all.maxLength).toBe(17);
    expect(all.lastGames).toHaveLength(2);
    expect(all.lastGames[0].mode).toBe('arcade');
    expect(s.getItem(RECORDS_KEY)).toBeTruthy();
  });
  it('caps last games at five', () => {
    const r = new RecordsStore(s);
    for (let i = 0; i < 8; i += 1) r.recordGame({ mode: 'classic', score: i * 10, length: 5 });
    expect(r.getAll().lastGames).toHaveLength(5);
    expect(r.getAll().gamesPlayed).toBe(8);
  });
});
