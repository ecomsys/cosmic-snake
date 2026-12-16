/**
 * Animated cosmic starfield used behind every screen.
 *
 * One requestAnimationFrame loop owns all stars. The loop stops while the
 * tab is hidden, and `prefers-reduced-motion` switches to a single static
 * frame (redrawn only on resize). Stars live in three depth layers with
 * different sizes, drift speeds and twinkle phases.
 */

export const STARFIELD_DEFAULTS = Object.freeze({
  layers: Object.freeze([
    Object.freeze({ count: 64, speed: 3.0, minR: 0.35, maxR: 0.8, minA: 0.22, maxA: 0.48 }),
    Object.freeze({ count: 54, speed: 7.5, minR: 0.6, maxR: 1.15, minA: 0.34, maxA: 0.68 }),
    Object.freeze({ count: 34, speed: 15.0, minR: 0.9, maxR: 1.75, minA: 0.5, maxA: 0.95 }),
  ]),
  colors: Object.freeze(['#dff3ff', '#ffffff', '#c9d8ff', '#ffe2c4', '#b9f4ff']),
  drift: 0.18,
  maxDpr: 1.5,
});

const TAU = Math.PI * 2;

function makeStars(seed = 20261216) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const stars = [];
  STARFIELD_DEFAULTS.layers.forEach((layer, depth) => {
    for (let i = 0; i < layer.count; i += 1) {
      stars.push({
        depth,
        x: rnd(),
        y: rnd(),
        r: layer.minR + rnd() * (layer.maxR - layer.minR),
        a: layer.minA + rnd() * (layer.maxA - layer.minA),
        speed: layer.speed * (0.8 + rnd() * 0.4),
        drift: (rnd() - 0.5) * STARFIELD_DEFAULTS.drift,
        phase: rnd() * TAU,
        twinkle: 0.7 + rnd() * 1.6,
        color: STARFIELD_DEFAULTS.colors[Math.floor(rnd() * STARFIELD_DEFAULTS.colors.length)],
      });
    }
  });
  return stars;
}

export class Starfield {
  constructor(canvas, { win = globalThis.window, doc = globalThis.document, seed } = {}) {
    this.canvas = canvas || null;
    this.ctx = canvas?.getContext?.('2d', { alpha: false }) || null;
    this.win = win;
    this.doc = doc;
    this.stars = makeStars(seed);
    this.rngSeed = seed;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.time = 0;
    this.lastTs = null;
    this.rafId = null;
    this.frameCount = 0;
    this.running = false;
    this.started = false;
    this.listenersBound = false;
    this.bgGrad = null;

    this.reducedQuery = null;
    try { this.reducedQuery = win?.matchMedia?.('(prefers-reduced-motion: reduce)') || null; } catch { /* optional */ }
    this.reducedMotion = Boolean(this.reducedQuery?.matches);

    this.onResize = () => {
      this.resize();
      if (this.reducedMotion) this.drawStatic();
    };
    this.onVisibility = () => {
      if (this.doc?.hidden) this.stopLoop();
      else if (this.started) this.startLoop();
    };
    this.onReducedChange = (event) => {
      this.reducedMotion = Boolean(event?.matches ?? this.reducedQuery?.matches);
      if (this.reducedMotion) {
        this.stopLoop();
        this.drawStatic();
      } else if (this.started) {
        this.startLoop();
      }
    };
    this.loop = this.loop.bind(this);
  }

  get width() { return this.w; }
  get height() { return this.h; }

  bindListeners() {
    if (this.listenersBound) return;
    this.listenersBound = true;
    this.win?.addEventListener?.('resize', this.onResize);
    this.doc?.addEventListener?.('visibilitychange', this.onVisibility);
    if (this.reducedQuery?.addEventListener) this.reducedQuery.addEventListener('change', this.onReducedChange);
    else if (this.reducedQuery?.addListener) this.reducedQuery.addListener(this.onReducedChange);
  }

  unbindListeners() {
    if (!this.listenersBound) return;
    this.listenersBound = false;
    this.win?.removeEventListener?.('resize', this.onResize);
    this.doc?.removeEventListener?.('visibilitychange', this.onVisibility);
    if (this.reducedQuery?.removeEventListener) this.reducedQuery.removeEventListener('change', this.onReducedChange);
    else if (this.reducedQuery?.removeListener) this.reducedQuery.removeListener(this.onReducedChange);
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.bindListeners();
    this.resize();
    this.startLoop();
  }

  stop() {
    this.started = false;
    this.stopLoop();
    this.unbindListeners();
  }

  startLoop() {
    if (!this.started || this.running || !this.ctx) return;
    if (this.doc?.hidden) return;
    if (this.reducedMotion) { this.drawStatic(); return; }
    const raf = this.win?.requestAnimationFrame;
    if (typeof raf !== 'function') { this.drawStatic(); return; }
    this.running = true;
    this.lastTs = null;
    this.rafId = raf(this.loop);
  }

  stopLoop() {
    this.running = false;
    if (this.rafId != null) {
      try { this.win?.cancelAnimationFrame?.(this.rafId); } catch { /* optional */ }
      this.rafId = null;
    }
  }

  loop(ts) {
    if (!this.running) return;
    const raf = this.win?.requestAnimationFrame;
    this.rafId = typeof raf === 'function' ? raf(this.loop) : null;
    if (this.lastTs == null) this.lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    this.time += dt;
    this.frameCount += 1;
    this.update(dt);
    this.draw(this.time);
  }

  resize() {
    if (!this.canvas || !this.ctx) return false;
    const w = Math.max(1, Math.floor(this.win?.innerWidth || this.canvas.clientWidth || this.canvas.width || 1));
    const h = Math.max(1, Math.floor(this.win?.innerHeight || this.canvas.clientHeight || this.canvas.height || 1));
    const dpr = Math.max(1, Math.min(STARFIELD_DEFAULTS.maxDpr, this.win?.devicePixelRatio || 1));
    if (w === this.w && h === this.h && dpr === this.dpr && this.bgGrad) return false;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = this.ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#070b1d');
    g.addColorStop(0.55, '#05060f');
    g.addColorStop(1, '#03040a');
    this.bgGrad = g;
    return true;
  }

  update(dt) {
    if (!this.w || !this.h) return;
    for (const star of this.stars) {
      // Normalized positions keep the field stable across resizes.
      star.y += (star.speed * dt) / this.h;
      star.x += (star.drift * dt) / this.w;
      if (star.y > 1.02) { star.y -= 1.04; star.x = (star.x + 0.37) % 1; }
      if (star.x > 1.02) star.x -= 1.04;
      if (star.x < -0.02) star.x += 1.04;
    }
  }

  draw(time = this.time) {
    const ctx = this.ctx;
    if (!ctx || !this.w || !this.h) return;
    const w = this.w; const h = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.bgGrad || '#05060f';
    ctx.fillRect(0, 0, w, h);

    // Two soft, slowly breathing nebula glows add depth without hurting
    // text contrast (peak alpha stays below 0.1).
    const gx = w * (0.24 + Math.sin(time * 0.07) * 0.05);
    const gy = h * (0.3 + Math.cos(time * 0.06) * 0.04);
    const nebula = ctx.createRadialGradient(gx, gy, 0, gx, gy, Math.max(w, h) * 0.55);
    nebula.addColorStop(0, 'rgba(69,233,255,0.085)');
    nebula.addColorStop(0.5, 'rgba(91,110,255,0.04)');
    nebula.addColorStop(1, 'rgba(5,6,15,0)');
    ctx.fillStyle = nebula;
    ctx.fillRect(0, 0, w, h);

    const gx2 = w * (0.78 + Math.cos(time * 0.05) * 0.05);
    const gy2 = h * (0.7 + Math.sin(time * 0.045) * 0.05);
    const nebula2 = ctx.createRadialGradient(gx2, gy2, 0, gx2, gy2, Math.max(w, h) * 0.5);
    nebula2.addColorStop(0, 'rgba(155,92,255,0.075)');
    nebula2.addColorStop(0.55, 'rgba(196,123,255,0.03)');
    nebula2.addColorStop(1, 'rgba(5,6,15,0)');
    ctx.fillStyle = nebula2;
    ctx.fillRect(0, 0, w, h);

    for (const star of this.stars) {
      const twinkle = 0.68 + 0.32 * Math.sin(time * star.twinkle + star.phase);
      const alpha = Math.max(0.05, star.a * twinkle);
      const sx = star.x * w;
      const sy = star.y * h;
      if (star.depth === 2 && star.r > 1.1) {
        ctx.globalAlpha = alpha * 0.22;
        ctx.fillStyle = star.color;
        ctx.beginPath();
        ctx.arc(sx, sy, star.r * 2.6, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = star.color;
      ctx.beginPath();
      ctx.arc(sx, sy, star.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawStatic() {
    this.frameCount += 1;
    this.draw(0);
  }
}
