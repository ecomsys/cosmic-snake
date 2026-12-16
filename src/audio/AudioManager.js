import { AUDIO } from '../config/gameConfig.js';
import { CDN_TRACKS_URL } from './tracks.js';

// The centralized playlist is fetched from the shared CDN module on first
// music start. No track URLs are duplicated in this project; if the module
// cannot be loaded the game simply continues without music.
let cdnTracksPromise = null;
function loadCdnTracks() {
  if (!cdnTracksPromise) {
    cdnTracksPromise = import(/* @vite-ignore */ CDN_TRACKS_URL)
      .then((module) => (Array.isArray(module.CDN_TRACKS) ? module.CDN_TRACKS : []))
      .catch(() => []);
  }
  return cdnTracksPromise;
}

const TRACK_LOAD_TIMEOUT = 16000;
// Calibrated bus balance. Music tracks are mastered loud and sustained,
// while SFX are short transients; trimming the music bus and driving the
// SFX bus makes impacts clearly audible at the default volumes without
// changing the user-facing 0..1 volume values. The SFX limiter still
// guards loud overlaps at higher settings.
export const AUDIO_BALANCE = Object.freeze({
  musicTrim: 0.8,
  sfxDrive: 1.5,
  master: 1.0,
});

export class AudioManager {
  constructor(options = {}) {
    this.musicEnabled = options.musicOn !== false;
    this.sfxEnabled = options.sfxOn !== false;
    this.musicVolume = clamp01(options.musicVolume ?? AUDIO.musicVolume);
    this.sfxVolume = clamp01(options.sfxVolume ?? AUDIO.sfxVolume);

    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.sfxLimiter = null;
    this.noiseBuffer = null;
    this.activeVoices = new Set();
    this.pendingSfx = [];
    this.resumePromise = null;
    this.hidden = false;
    this.windowBlurred = false;

    this.trackIndex = 0;
    this.tracks = null;
    this.trackQueue = [];
    this.lastTrackIndex = -1;
    this.trackAudio = null;
    this.trackSource = null;
    this.trackToken = 0;
    this.trackTimer = null;
    this.trackAttempts = 0;
    this.musicUnavailable = false;
    this.musicStarted = false;
    this.pauseTimer = null;
    this.lastSfx = new Map();
    this.retryOnGesture = false;
  }

  get isReady() {
    return Boolean(this.ctx && this.ctx.state !== 'closed');
  }

  musicBusLevel(volume = this.musicVolume) {
    return Math.max(0.0001, clamp01(volume) * AUDIO_BALANCE.musicTrim);
  }

  sfxBusLevel() {
    return this.sfxEnabled ? clamp01(this.sfxVolume) * AUDIO_BALANCE.sfxDrive : 0;
  }

  /** Resumes the single shared AudioContext and plays sounds that were
   *  requested during the first user gesture before resume() resolved. */
  resumeContext() {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return Promise.resolve();
    if (ctx.state === 'running') { this.flushPendingSfx(); return Promise.resolve(); }
    if (typeof ctx.resume !== 'function') return Promise.resolve();
    if (this.resumePromise) return this.resumePromise;
    this.resumePromise = ctx.resume()
      .then(() => {
        this.resumePromise = null;
        if (this.ctx && this.ctx.state === 'running') this.flushPendingSfx();
      })
      .catch(() => { this.resumePromise = null; });
    return this.resumePromise;
  }

  flushPendingSfx() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.pendingSfx.length) return;
    const now = performance.now();
    const queued = this.pendingSfx.splice(0, this.pendingSfx.length);
    for (const item of queued) {
      // Do not replay stale sounds after a long tab switch.
      if (now - item.at <= 750) this.sfx(item.name);
    }
  }

  queueSfx(name) {
    const now = performance.now();
    this.pendingSfx = this.pendingSfx.filter(item => now - item.at <= 750);
    if (this.pendingSfx.length >= 12) this.pendingSfx.shift();
    this.pendingSfx.push({ name, at: now });
  }

  init() {
    if (this.ctx && this.ctx.state !== 'closed') {
      if (this.ctx.state !== 'running') this.resumeContext();
      return true;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    if (this.ctx) { this.ctx = null; this.resumePromise = null; }

    try {
      // Exactly one AudioContext for the whole app. It is never closed
      // during normal play; tab switches only suspend/resume it.
      this.ctx = new Context();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      // Safety limiter on the SFX bus only: catches rare overlaps (several
      // impacts in the same frame at high SFX volume) so the sum cannot
      // clip harshly.
      this.sfxLimiter = this.ctx.createDynamicsCompressor();
      this.sfxLimiter.threshold.value = -3;
      this.sfxLimiter.knee.value = 0;
      this.sfxLimiter.ratio.value = 20;
      this.sfxLimiter.attack.value = 0.002;
      this.sfxLimiter.release.value = 0.12;
      this.masterGain.gain.value = AUDIO_BALANCE.master;
      this.musicGain.gain.value = 0;
      this.sfxGain.gain.value = this.sfxBusLevel();
      // Music and SFX have separate buses, then meet at the master output.
      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.sfxLimiter);
      this.sfxLimiter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    } catch (error) {
      console.warn('Cosmic Snake: Web Audio is unavailable.', error);
      this.ctx = null; this.masterGain = null; this.musicGain = null; this.sfxGain = null; this.sfxLimiter = null;
      return false;
    }

    this.resumeContext();
    if (this.musicEnabled) this.startMusic();
    return true;
  }

  unlock() {
    const ready = this.init();
    if (!ready) return;
    this.resumeContext();
    if (this.musicEnabled) {
      if (this.retryOnGesture) {
        this.retryOnGesture = false;
        this.playCurrentTrack();
      } else if (!this.trackAudio) {
        this.startMusic();
      } else if (this.trackAudio.paused) {
        this.playCurrentTrack();
      }
    }
  }

  /** Called when the tab becomes hidden/visible. Suspending frees audio
   *  while in the background; resume() restores music and later SFX. */
  handleVisibilityChange(hidden) {
    this.hidden = Boolean(hidden);
    if (this.hidden) {
      if (this.ctx && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        this.ctx.suspend().catch(() => {});
      }
      return;
    }
    this.resumeContext().then(() => this.recoverMusic());
  }

  handleWindowBlur() { this.windowBlurred = true; }

  handleWindowFocus() {
    this.windowBlurred = false;
    this.resumeContext().then(() => this.recoverMusic());
  }

  recoverMusic() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.musicEnabled || this.musicUnavailable) return;
    if (this.retryOnGesture) return;
    if (!this.trackAudio) {
      if (this.musicStarted || this.tracks) this.startMusic();
      return;
    }
    if (this.trackAudio.paused) this.playCurrentTrack();
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = Boolean(enabled);
    if (!this.ctx) return;

    if (!this.musicEnabled) {
      this.fadeOut(0.45);
      clearTimeout(this.pauseTimer);
      this.pauseTimer = setTimeout(() => this.trackAudio?.pause(), 500);
      return;
    }

    clearTimeout(this.pauseTimer);
    if (this.musicUnavailable) return;
    if (!this.trackAudio) {
      this.startMusic();
    } else {
      this.playCurrentTrack();
    }
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = Boolean(enabled);
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(
        this.sfxBusLevel(),
        this.ctx.currentTime,
        0.03,
      );
    }
    if (!this.sfxEnabled) this.pendingSfx = [];
  }

  setMusicVolume(volume) {
    this.musicVolume = clamp01(volume);
    if (this.musicGain && this.ctx && this.musicEnabled) {
      this.musicGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicGain.gain.setTargetAtTime(this.musicBusLevel(), this.ctx.currentTime, 0.05);
    }
  }

  setSfxVolume(volume) {
    this.sfxVolume = clamp01(volume);
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(
        this.sfxBusLevel(),
        this.ctx.currentTime,
        0.03,
      );
    }
  }

  startMusic() {
    if (!this.ctx || !this.musicEnabled || this.musicUnavailable) return;
    this.musicStarted = true;
    if (this.trackAudio) {
      this.playCurrentTrack();
      return;
    }
    if (this.tracks) {
      this.loadTrack();
      return;
    }
    const token = this.trackToken;
    loadCdnTracks().then((tracks) => {
      if (token !== this.trackToken || !this.ctx || !this.musicEnabled || this.musicUnavailable) return;
      if (!tracks.length) {
        this.musicUnavailable = true;
        this.musicStarted = false;
        return;
      }
      this.tracks = tracks;
      this.loadTrack();
    });
  }

  pickTrackIndex() {
    if (this.trackQueue.length === 0) {
      this.trackQueue = Array.from({ length: this.tracks.length }, (_, i) => i);
      for (let i = this.trackQueue.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.trackQueue[i], this.trackQueue[j]] = [this.trackQueue[j], this.trackQueue[i]];
      }
      if (
        this.trackQueue.length > 1 &&
        this.lastTrackIndex !== -1 &&
        this.trackQueue[0] === this.lastTrackIndex
      ) {
        const swapIndex = 1 + Math.floor(Math.random() * (this.trackQueue.length - 1));
        [this.trackQueue[0], this.trackQueue[swapIndex]] = [this.trackQueue[swapIndex], this.trackQueue[0]];
      }
    }
    const next = this.trackQueue.shift();
    this.lastTrackIndex = next;
    return next;
  }

  loadTrack(index = this.pickTrackIndex()) {
    if (!this.ctx || !this.musicEnabled || this.musicUnavailable || !this.tracks?.length) return;
    this.cleanupTrack();
    const token = ++this.trackToken;
    this.trackIndex = ((index % this.tracks.length) + this.tracks.length) % this.tracks.length;

    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.volume = 1;
    audio.src = this.tracks[this.trackIndex];
    this.trackAudio = audio;

    try {
      this.trackSource = this.ctx.createMediaElementSource(audio);
      this.trackSource.connect(this.musicGain);
    } catch (error) {
      console.warn('Cosmic Snake: music routing failed.', error);
      this.handleTrackFailure(token);
      return;
    }

    this.musicGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);

    const onEnded = () => {
      if (token !== this.trackToken) return;
      this.loadTrack();
    };
    const onError = () => {
      if (token !== this.trackToken) return;
      this.handleTrackFailure(token);
    };

    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    this.trackCleanup = () => {
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };

    clearTimeout(this.trackTimer);
    this.trackTimer = setTimeout(() => {
      if (token === this.trackToken) this.handleTrackFailure(token);
    }, TRACK_LOAD_TIMEOUT);

    this.playCurrentTrack();
  }

  playCurrentTrack() {
    const audio = this.trackAudio;
    if (!audio || !this.ctx || !this.musicEnabled) return;

    const token = this.trackToken;
    const attempt = audio.play();
    if (!attempt || typeof attempt.then !== 'function') {
      this.fadeIn();
      return;
    }

    attempt
      .then(() => {
        if (token !== this.trackToken) return;
        clearTimeout(this.trackTimer);
        this.trackAttempts = 0;
        this.fadeIn();
      })
      .catch((error) => {
        if (token !== this.trackToken) return;
        if (error?.name === 'NotAllowedError') {
          this.retryOnGesture = true;
          return;
        }
        this.handleTrackFailure(token);
      });
  }

  handleTrackFailure(token) {
    if (token !== this.trackToken) return;
    clearTimeout(this.trackTimer);
    this.trackAttempts += 1;
    this.cleanupTrack();

    if (this.tracks && this.trackAttempts >= this.tracks.length) {
      this.musicUnavailable = true;
      this.musicStarted = false;
      this.trackAttempts = 0;
      console.warn('Cosmic Snake: no music track could be loaded. The game continues without music.');
      return;
    }

    this.loadTrack();
  }

  cleanupTrack() {
    this.trackToken += 1;
    clearTimeout(this.trackTimer);
    this.trackCleanup?.();
    this.trackCleanup = null;

    if (this.trackSource) {
      try {
        this.trackSource.disconnect();
      } catch {
        // The node may already be disconnected.
      }
      this.trackSource = null;
    }
    if (this.trackAudio) {
      this.trackAudio.pause();
      this.trackAudio.removeAttribute('src');
      this.trackAudio.load();
      this.trackAudio = null;
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    }
  }

  fadeIn() {
    if (!this.musicGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0.0001, now);
    this.musicGain.gain.linearRampToValueAtTime(
      this.musicBusLevel(),
      now + AUDIO.fadeSeconds,
    );
  }

  fadeOut(seconds = 0.5) {
    if (!this.musicGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(Math.max(0.0001, this.musicGain.gain.value), now);
    this.musicGain.gain.linearRampToValueAtTime(0.0001, now + seconds);
  }

  sfx(name) {
    if (!this.sfxEnabled || this.sfxVolume <= 0) return;
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (this.ctx.state !== 'running') {
      // The first gesture creates the context; its resume() is async.
      // Keep the short sound briefly so it still plays once running.
      this.queueSfx(name);
      this.resumeContext();
      return;
    }

    const now = performance.now();
    const throttle = {
      points: 24,
    }[name];
    if (throttle && now - (this.lastSfx.get(name) ?? 0) < throttle) return;
    this.lastSfx.set(name, now);

    this.playSfx(name);
  }

  playSfx(name) {
    switch (name) {
      // Voice levels below are peaks BEFORE the sfxGain bus (user SFX
      // volume, default 0.5). They were measured at 0.03-0.11, which after
      // the x0.5 bus put every impact at -26..-37 dBFS -- far under the
      // music peaks -- hence the quiet, dull hits. Impact voices now peak
      // around 0.3-0.6 pre-bus (about -12..-8 dBFS at the default 50%),
      // with a short high-frequency click layer so strikes read crisply
      // instead of as low thuds. The bus limiter guards overlaps.
      case 'eat':
        // Cheerful, clearly audible short chomp. The old 80 ms blip decayed
        // almost immediately and was masked by the music bus; this one has a
        // full body, a bright upper note and a small crunch, and stays under
        // 150 ms so consecutive pickups never blur together.
        this.tone(620, 980, 0.13, 'triangle', 0.4);
        this.tone(310, 470, 0.11, 'sine', 0.34, 0.012);
        this.tone(1240, 1560, 0.07, 'sine', 0.2, 0.05);
        this.noise(0.045, 0.14, 2800, 'highpass');
        break;
      case 'eatRare':
        // Legacy richer two-step sparkle kept for compatibility.
        this.tone(660, 990, 0.08, 'sine', 0.3);
        this.tone(990, 1480, 0.1, 'triangle', 0.22, 0.06);
        this.noise(0.03, 0.09, 3400, 'highpass');
        break;
      case 'eatSpecial':
        // Celebratory sparkle for valuable prizes: golden fruit and Star Core.
        [659.25, 880, 1318.51, 1760].forEach((f, i) => {
          this.tone(f, f * 1.01, 0.11, i % 2 ? 'sine' : 'triangle', 0.19, i * 0.045);
        });
        this.tone(440, 880, 0.16, 'sine', 0.1, 0.02);
        this.noise(0.045, 0.08, 4200, 'highpass');
        break;
      case 'points':
        // Delicate high tick that marks score gain; low level on the sfx bus.
        this.tone(1760, 2200, 0.045, 'sine', 0.12);
        break;
      case 'bonus':
        // Slow / timed bonus activation: soft descending whoosh.
        this.tone(740, 440, 0.2, 'sine', 0.24);
        this.tone(520, 780, 0.14, 'triangle', 0.14, 0.08);
        break;
      case 'shieldGot':
        this.tone(440, 880, 0.16, 'triangle', 0.26);
        this.tone(880, 1320, 0.12, 'sine', 0.16, 0.06);
        break;
      case 'shieldUsed':
        this.tone(975, 520, 0.22, 'sine', 0.34);
        this.noise(0.12, 0.18, 3200);
        break;
      case 'crystal':
        this.tone(1318, 1760, 0.14, 'sine', 0.24);
        this.tone(1975, 2637, 0.10, 'sine', 0.12, 0.04);
        break;
      case 'collision':
        this.tone(220, 55, 0.32, 'sawtooth', 0.36);
        this.noise(0.22, 0.22, 900);
        break;
      case 'pause':
        this.tone(520, 340, 0.09, 'sine', 0.14);
        break;
      case 'resume':
        this.tone(340, 560, 0.09, 'sine', 0.14);
        break;
      case 'start':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, f * 1.01, 0.14, 'triangle', 0.2, i * 0.06));
        break;
      case 'record':
        [659.25, 880, 1046.5, 1318.5].forEach((f, i) => this.tone(f, f * 1.01, 0.18, 'triangle', 0.22, i * 0.07));
        break;
      case 'gameOver':
        [392, 329.63, 261.63, 196].forEach((f, i) => this.tone(f, f * 0.98, 0.26, 'sawtooth', 0.2, i * 0.13));
        break;
      case 'exitOpen':
        this.tone(880, 1760, 0.28, 'sine', 0.24);
        this.tone(1320, 1760, 0.22, 'triangle', 0.14, 0.08);
        break;
      case 'levelComplete':
        // Short ascending chime at the moment the head enters the tunnel.
        [659.25, 830.61, 987.77].forEach((f, i) => this.tone(f, f * 1.01, 0.16, 'triangle', 0.22, i * 0.055));
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tone(f, f * 1.01, 0.2, 'triangle', 0.22, i * 0.08));
        break;
      case 'campaignDone':
        // Grander final fanfare for clearing level 20.
        [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98, 2093].forEach((f, i) => {
          this.tone(f, f * 1.01, 0.26, i < 4 ? 'triangle' : 'sine', 0.22, i * 0.09);
        });
        this.tone(261.63, 261.63, 0.9, 'triangle', 0.12, 0.1);
        break;
      case 'ui':
        this.tone(620, 760, 0.045, 'sine', 0.12);
        break;
      default:
        break;
    }
  }

  tone(frequency, endFrequency, duration, type = 'sine', volume = 0.08, delay = 0) {
    if (!this.ctx || !this.sfxGain || this.ctx.state === 'closed') return;
    const start = this.ctx.currentTime + delay;
    const oscillator = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), start);
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(20, endFrequency),
      start + duration,
    );
    gain.gain.setValueAtTime(0.0001, start);
    // Fast 3 ms attack so impacts have a clear transient without a click.
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(this.sfxGain);
    oscillator.start(start);
    // Let the envelope finish, then a small tail, before stopping. Each
    // call owns its own oscillator/gain pair, so overlapping sounds never
    // stop or reuse each other's source.
    oscillator.stop(start + duration + 0.03);
    this.activeVoices.add(oscillator);
    oscillator.onended = () => {
      this.activeVoices.delete(oscillator);
      try { oscillator.disconnect(); } catch { /* already disconnected */ }
      try { gain.disconnect(); } catch { /* already disconnected */ }
    };
  }

  noise(duration, volume, filterFrequency, filterType = 'bandpass') {
    if (!this.ctx || !this.sfxGain || this.ctx.state === 'closed') return;
    if (!this.noiseBuffer) {
      const length = Math.floor(this.ctx.sampleRate * 1);
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    }

    const source = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const start = this.ctx.currentTime;
    source.buffer = this.noiseBuffer;
    filter.type = filterType;
    filter.frequency.value = filterFrequency;
    filter.Q.value = 0.8;
    gain.gain.setValueAtTime(Math.max(0.0001, volume), start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    source.start(start);
    source.stop(start + duration + 0.02);
    this.activeVoices.add(source);
    source.onended = () => {
      this.activeVoices.delete(source);
      try { source.disconnect(); } catch { /* already disconnected */ }
      try { filter.disconnect(); } catch { /* already disconnected */ }
      try { gain.disconnect(); } catch { /* already disconnected */ }
    };
  }
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}
