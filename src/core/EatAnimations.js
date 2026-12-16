/**
 * Pure eat-event animation state (no DOM, no Canvas). The renderer asks for
 * a head pose, a body pulse factor and an optional ghost fruit position; the
 * game loop only triggers and updates this state, so game logic is untouched.
 *
 * Sequence (~0.42 s for a normal fruit): notice/lunge (mouth opens, head
 * stretches and tilts), swallow (bulge peaks, ghost fruit shrinks into the
 * mouth), close (mouth shuts, brief bulge) and settle.
 */
import { FRUIT_KINDS } from '../config/gameConfig.js';

export const DIR_VECTORS = Object.freeze({
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
});

export const EAT_VARIANTS = Object.freeze({
  fruit: Object.freeze({ id: 'fruit', duration: 0.42, ghost: true, flash: 0, shake: 0, color: '#5dffab' }),
  gold: Object.freeze({ id: 'gold', duration: 0.62, ghost: true, flash: 0.3, shake: 2.5, color: '#ffd166' }),
  crystal: Object.freeze({ id: 'crystal', duration: 0.56, ghost: false, flash: 0.32, shake: 2, color: '#c47bff' }),
  shield: Object.freeze({ id: 'shield', duration: 0.6, ghost: false, flash: 0.18, shake: 0, color: '#45e9ff' }),
  slow: Object.freeze({ id: 'slow', duration: 0.58, ghost: false, flash: 0.14, shake: 0, color: '#5bb9ff' }),
  starCore: Object.freeze({ id: 'starCore', duration: 0.68, ghost: false, flash: 0.36, shake: 3, color: '#ffd166' }),
});

const GHOST_KINDS = new Set([...FRUIT_KINDS, 'gold', 'sphere']);

export function variantForKind(kind) {
  if (kind === 'gold') return EAT_VARIANTS.gold;
  if (kind === 'crystal') return EAT_VARIANTS.crystal;
  if (kind === 'shield') return EAT_VARIANTS.shield;
  if (kind === 'slow') return EAT_VARIANTS.slow;
  if (kind === 'starCore') return EAT_VARIANTS.starCore;
  return EAT_VARIANTS.fruit;
}

export const IDLE_POSE = Object.freeze({
  mouthOpen: 0, bite: 0, stretchX: 0, stretchY: 0, bulge: 0, tilt: 0, eyeWide: 1, progress: 0,
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x); };

/** Head pose for a normalised eat-animation progress p in [0, 1]. */
export function headPoseFor(p) {
  const x = clamp01(p);
  const openIn = smooth(x / 0.14);
  const closeOut = 1 - smooth((x - 0.42) / 0.16);
  const mouthOpen = openIn * closeOut;
  const bite = x < 0.55
    ? smooth(x / 0.12)
    : 1 - smooth((x - 0.55) / 0.4);
  const lunge = Math.sin(Math.PI * clamp01(x / 0.5));
  const swallow = Math.sin(Math.PI * clamp01((x - 0.16) / 0.62));
  const squint = Math.sin(Math.PI * clamp01((x - 0.4) / 0.3));
  return {
    mouthOpen,
    bite,
    stretchX: 0.2 * lunge,
    stretchY: 0.06 * lunge,
    bulge: 0.24 * swallow,
    tilt: 0.13 * lunge,
    eyeWide: 1 + 0.12 * lunge - 0.3 * squint,
    progress: x,
  };
}

export class EatAnimations {
  constructor() {
    this.active = null;
    this.flash = 0;
  }

  /**
   * Starts one eat/bonus reaction. x,y are grid cells of the head at the
   * moment of the event. Returns the active state (for tests).
   */
  trigger(kind, x, y, dir = 'right') {
    const variant = variantForKind(kind);
    this.active = {
      kind, variant: variant.id, duration: variant.duration,
      x, y, dir: DIR_VECTORS[dir] ? dir : 'right',
      t: 0, ghost: GHOST_KINDS.has(kind) && variant.ghost,
      flash: variant.flash, shake: variant.shake, color: variant.color,
    };
    return this.active;
  }

  clear() { this.active = null; this.flash = 0; }

  update(dt) {
    const step = Math.max(0, Number(dt) || 0);
    this.flash = Math.max(0, this.flash - step * 3.6);
    if (!this.active) return;
    this.active.t += step;
    if (this.active.t >= this.active.duration) this.active = null;
  }

  get progress() {
    if (!this.active) return 0;
    return clamp01(this.active.t / this.active.duration);
  }

  get variant() { return this.active?.variant ?? null; }

  getHeadPose() {
    if (!this.active) return IDLE_POSE;
    return headPoseFor(this.progress);
  }

  /** Smooth growth pulse travelling from the head along the body. */
  getBodyPulse(index, total) {
    if (!this.active) return 0;
    const travel = this.progress * (total + 5);
    const d = index - travel;
    const settle = 1 - this.progress * 0.55;
    return Math.exp(-(d * d) / 4.5) * settle;
  }

  /** Screen-space ghost fruit data, or null when no fruit should be drawn. */
  getGhost(view) {
    if (!this.active || !this.active.ghost) return null;
    const p = this.progress;
    if (p > 0.52) return null;
    const [dx, dy] = DIR_VECTORS[this.active.dir];
    const cell = view.cell;
    const cx = view.ox + (this.active.x + 0.5) * cell;
    const cy = view.oy + (this.active.y + 0.5) * cell;
    const pull = smooth(p / 0.48);
    const startAhead = cell * 0.95;
    const mouthAhead = cell * 0.34;
    const ahead = startAhead + (mouthAhead - startAhead) * pull;
    return {
      kind: this.active.kind,
      x: cx + dx * ahead,
      y: cy + dy * ahead,
      scale: (1.08 - 0.94 * pull) * (1 + 0.08 * Math.sin(p * 20)),
      alpha: p < 0.36 ? 1 : 1 - (p - 0.36) / 0.16,
      rotation: (1 - pull) * 0.25 * (dx !== 0 ? dy || 1 : 1),
    };
  }
}
