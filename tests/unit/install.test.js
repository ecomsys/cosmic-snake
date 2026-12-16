import { describe, it, expect } from 'vitest';
import { createInstallManager, isStandaloneDisplay } from '../../src/pwa/install.js';

class FakeTarget {
  constructor() { this.listeners = new Map(); this.matchMedia = () => ({ matches: false }); this.navigator = { standalone: false }; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, event) {
    for (const fn of this.listeners.get(type) || []) fn(event);
  }
}

function promptEvent(outcome = 'accepted', throws = false) {
  return {
    prevented: false,
    promptCalls: 0,
    preventDefault() { this.prevented = true; },
    async prompt() { this.promptCalls += 1; if (throws) throw new Error('prompt blocked'); },
    userChoice: Promise.resolve({ outcome }),
  };
}

describe('PWA install manager', () => {
  it('reports unavailable without beforeinstallprompt and hides all actions', async () => {
    const target = new FakeTarget();
    const states = [];
    const m = createInstallManager({ target, onStateChange: (s) => states.push(s) });
    expect(m.state).toBe('unavailable');
    expect(m.hasPrompt).toBe(false);
    expect(states).toEqual([]);
    const res = await m.promptInstall();
    expect(res).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('adopts a prompt captured before the app module loaded', async () => {
    const target = new FakeTarget();
    const early = promptEvent('accepted');
    target.__cosmicInstallPrompt = early;
    const states = [];
    const m = createInstallManager({ target, onStateChange: (s) => states.push(s) });
    expect(target.__cosmicInstallPrompt).toBeNull();
    expect(m.state).toBe('available');
    expect(m.hasPrompt).toBe(true);

    const pending = m.promptInstall();
    expect(m.state).toBe('prompting');
    const res = await pending;
    expect(res).toEqual({ ok: true, outcome: 'accepted' });
    expect(early.promptCalls).toBe(1);
    expect(m.state).toBe('installed');
    expect(states).toEqual(['prompting', 'installed']);
    expect(await m.promptInstall()).toEqual({ ok: false, reason: 'installed' });
  });

  it('captures a live beforeinstallprompt and handles a dismissed prompt', async () => {
    const target = new FakeTarget();
    const states = [];
    const m = createInstallManager({ target, onStateChange: (s) => states.push(s) });
    const ev = promptEvent('dismissed');
    target.dispatch('beforeinstallprompt', ev);
    expect(ev.prevented).toBe(true);
    expect(m.state).toBe('available');
    expect(states).toEqual(['available']);
    const res = await m.promptInstall();
    expect(res).toEqual({ ok: true, outcome: 'dismissed' });
    expect(m.state).toBe('unavailable');
    expect(states).toEqual(['available', 'prompting', 'unavailable']);
    expect(await m.promptInstall()).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('handles a throwing prompt without leaving the manager stuck in prompting', async () => {
    const target = new FakeTarget();
    const m = createInstallManager({ target });
    target.dispatch('beforeinstallprompt', promptEvent('accepted', true));
    const res = await m.promptInstall();
    expect(res).toEqual({ ok: false, reason: 'unavailable' });
    expect(m.state).toBe('unavailable');
  });

  it('treats appinstalled and standalone launch as installed', () => {
    const target = new FakeTarget();
    const m = createInstallManager({ target });
    target.dispatch('beforeinstallprompt', promptEvent('accepted'));
    expect(m.state).toBe('available');
    target.dispatch('appinstalled', {});
    expect(m.state).toBe('installed');
    expect(m.hasPrompt).toBe(false);
    // A late beforeinstallprompt cannot undo installed state.
    target.dispatch('beforeinstallprompt', promptEvent('accepted'));
    expect(m.state).toBe('installed');
  });

  it('detects standalone display and syncs when Settings re-opens', () => {
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: true }) })).toBe(true);
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: false }) })).toBe(false);
    const target = new FakeTarget();
    const m = createInstallManager({ target, standalone: true });
    expect(m.state).toBe('installed');
    const target2 = new FakeTarget();
    target2.navigator = { standalone: true };
    expect(isStandaloneDisplay(target2)).toBe(true);

    const target3 = new FakeTarget();
    const m3 = createInstallManager({ target: target3 });
    expect(m3.state).toBe('unavailable');
    target3.matchMedia = () => ({ matches: true });
    expect(m3.sync()).toBe('installed');
    expect(m3.state).toBe('installed');
  });
});
