/**
 * Deferred PWA install prompt.
 *
 * Browsers that support installation fire `beforeinstallprompt`; this module
 * keeps that event until the player chooses an Install button. If no supported
 * browser ever fires the event, callers show no fake button. `appinstalled`
 * and standalone launch both mean installed.
 *
 * Installation is intentionally separate from the service-worker update flow
 * in src/main.js (registerType 'prompt'): this module never reloads the page.
 */

export function isStandaloneDisplay(win) {
  try {
    if (win?.matchMedia?.('(display-mode: standalone)')?.matches) return true;
  } catch { /* matchMedia may be unavailable in tests */ }
  return win?.navigator?.standalone === true;
}

export function createInstallManager({ target = null, standalone = false, onStateChange = null } = {}) {
  let deferredPrompt = null;
  let installed = Boolean(standalone);
  let prompting = false;

  function notify() {
    onStateChange?.(manager.state, manager);
  }

  // Chrome fires beforeinstallprompt once per page load. index.html captures
  // it before the app module loads; adopt that stashed event here so it is
  // not lost.
  if (target?.__cosmicInstallPrompt && !installed) {
    deferredPrompt = target.__cosmicInstallPrompt;
    target.__cosmicInstallPrompt = null;
  }

  const manager = {
    get state() {
      if (installed) return 'installed';
      if (prompting) return 'prompting';
      return deferredPrompt ? 'available' : 'unavailable';
    },
    get installed() {
      return installed;
    },
    get hasPrompt() {
      return Boolean(deferredPrompt);
    },
    /** Re-checks standalone display mode, e.g. when Settings re-opens. */
    sync() {
      if (!installed && isStandaloneDisplay(target || globalThis.window)) installed = true;
      if (installed) deferredPrompt = null;
      notify();
      return manager.state;
    },
    async promptInstall() {
      if (installed || !deferredPrompt || prompting) return { ok: false, reason: installed ? 'installed' : 'unavailable' };
      const promptEvent = deferredPrompt;
      prompting = true;
      notify();
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        deferredPrompt = null;
        prompting = false;
        if (choice?.outcome === 'accepted') {
          installed = true;
          notify();
          return { ok: true, outcome: 'accepted' };
        }
        notify();
        return { ok: true, outcome: 'dismissed' };
      } catch {
        deferredPrompt = null;
        prompting = false;
        notify();
        return { ok: false, reason: 'unavailable' };
      }
    },
  };

  target?.addEventListener?.('beforeinstallprompt', (event) => {
    // A supported browser can fire this after install too; keep installed final.
    if (installed) return;
    event.preventDefault?.();
    deferredPrompt = event;
    if (target) target.__cosmicInstallPrompt = null;
    notify();
  });
  target?.addEventListener?.('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    prompting = false;
    if (target) target.__cosmicInstallPrompt = null;
    notify();
  });

  return manager;
}
