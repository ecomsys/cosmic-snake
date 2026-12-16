import { GRID, COLORS, THEMES } from '../config/gameConfig.js';
import { levelArena, levelBounds } from '../campaign/levels.js';
import { computeViewport, FULL_BOUNDS, cellToScreen } from './viewport.js';

function seededRandom(seed) { let v = seed % 2147483647; if (v <= 0) v += 2147483646; return () => { v = (v * 16807) % 2147483647; return (v - 1) / 2147483646; }; }
function lerp(a, b, t) { return a + (b - a) * t; }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function mixColor(c1, c2, t) {
  const p = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const A = p(c1), B = p(c2);
  return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
}
const TAU = Math.PI * 2;
const CELL_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DEFAULT_THEME = THEMES.nebula;

// Three parallax layers for the live in-game starfield. Values are normalized
// so the same stars scale cleanly with any desktop canvas or fullscreen size.
const GAME_STAR_LAYERS = Object.freeze([
  Object.freeze({ count: 86, minR: 0.35, maxR: 0.8, minA: 0.16, maxA: 0.42, speed: 0.0035, sway: 0.0022 }),
  Object.freeze({ count: 64, minR: 0.6, maxR: 1.15, minA: 0.25, maxA: 0.6, speed: 0.0075, sway: 0.0032 }),
  Object.freeze({ count: 40, minR: 0.9, maxR: 1.65, minA: 0.36, maxA: 0.82, speed: 0.014, sway: 0.0042 }),
]);
const GAME_STAR_COLORS = Object.freeze(['#dff3ff', '#ffffff', '#c9d8ff', '#ffe2c4', '#b9f4ff']);

/** Position and twinkle of one live game star at a moment in time. */
export function starScreenState(star, time, width, height) {
  const wrap = (v) => ((v % 1) + 1) % 1;
  const y = wrap(star.y + time * star.driftY) * height;
  const x = wrap(star.x + Math.sin(time * star.twinkle + star.phase) * star.sway + time * star.driftX) * width;
  // Gentle twinkle: brightness breathes between ~44% and 100% of base alpha.
  const pulse = 0.72 + 0.28 * Math.sin(time * star.twinkle + star.phase);
  return { x, y, alpha: star.a * pulse, coreR: star.r, glowR: star.r * (star.r > 1.1 ? 3.4 : 2.7) };
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = GRID.width; this.height = GRID.height; this.dpr = 1;
    this.view = computeViewport({ width: this.width, height: this.height, bounds: FULL_BOUNDS });
    this.engine = null; this.viewKey = ''; this.bgKey = '';
    this.bgCache = null;
    this.shake = 0;
    this.stars = [];
    this.starTime = 0;
    const rnd = seededRandom(424242);
    GAME_STAR_LAYERS.forEach((layer, depth) => {
      for (let i = 0; i < layer.count; i += 1) {
        this.stars.push({
          depth,
          x: rnd(), y: rnd(),
          r: layer.minR + rnd() * (layer.maxR - layer.minR),
          a: layer.minA + rnd() * (layer.maxA - layer.minA),
          phase: rnd() * TAU,
          twinkle: 0.7 + rnd() * 1.5,
          driftY: layer.speed * (0.75 + rnd() * 0.5),
          driftX: (rnd() - 0.5) * layer.speed * 0.35,
          sway: layer.sway * (0.5 + rnd()),
          color: GAME_STAR_COLORS[Math.floor(rnd() * GAME_STAR_COLORS.length)],
        });
      }
    });
    this.sprites = {};
    const kinds = ['apple', 'strawberry', 'cherry', 'orange', 'banana', 'carrot', 'sphere', 'gold'];
    for (const k of kinds) this.sprites[k] = this.buildFruitSprite(k);
    this._headPoint = [0, 0];
  }

  /** Logical canvas size and backing-store DPR. Called on start and resize. */
  resize(width, height, dpr = 1) {
    this.width = Math.max(280, Math.floor(width));
    this.height = Math.max(200, Math.floor(height));
    this.dpr = Math.max(1, Math.min(2, dpr || 1));
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.viewKey = '';
    if (this.engine) this.configure(this.engine);
  }

  themeFor(engine) {
    if (engine?.isCampaign && engine.level?.theme) return THEMES[engine.level.theme] || DEFAULT_THEME;
    return DEFAULT_THEME;
  }

  /** Recomputes the level viewport and rebuilds the cached arena background. */
  configure(engine) {
    this.engine = engine || null;
    const campaign = Boolean(engine?.isCampaign && engine.level);
    const levelKey = campaign ? `L${engine.level.id}` : (engine?.mode || 'classic');
    const key = `${levelKey}:${this.width}x${this.height}:${this.dpr}`;
    if (key === this.viewKey && this.bgCache) return;
    this.viewKey = key;
    const bounds = campaign ? levelBounds(engine.level) : FULL_BOUNDS;
    this.view = computeViewport({
      width: this.width, height: this.height, bounds,
      maxCell: 46, minCell: 20, padding: 14,
    });
    this.buildBackground(engine, campaign);
  }

  cellCenter(x, y) { return cellToScreen(this.view, x, y); }

  buildBackground(engine, campaign) {
    const w = this.width; const h = this.height; const dpr = this.dpr;
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const theme = this.themeFor(engine);

    // Deep space base. Stars are painted live every frame in drawStars(),
    // so this cache stays free of static star dots.
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#080d22'); g.addColorStop(0.55, '#050816'); g.addColorStop(1, '#03040c');
    x.fillStyle = g; x.fillRect(0, 0, w, h);

    if (campaign) {
      const view = this.view;
      const cell = view.cell;
      const floor = levelArena(engine.level);
      const px = (gx) => view.ox + gx * cell;
      const py = (gy) => view.oy + gy * cell;

      // Soft halo under the whole arena.
      x.save();
      x.shadowColor = theme.glow; x.shadowBlur = 34;
      x.fillStyle = theme.floor;
      for (const k of floor) {
        const [gx, gy] = k.split(',').map(Number);
        x.fillRect(px(gx), py(gy), cell + 0.5, cell + 0.5);
      }
      x.restore();

      // Tiled floor with a subtle checker and inner gradient.
      for (const k of floor) {
        const [gx, gy] = k.split(',').map(Number);
        x.fillStyle = (gx + gy) % 2 === 0 ? theme.floor : theme.floorAlt;
        x.fillRect(px(gx), py(gy), cell + 0.5, cell + 0.5);
      }
      const inner = x.createRadialGradient(
        view.ox + (view.bounds.minX + view.bounds.cols / 2) * cell,
        view.oy + (view.bounds.minY + view.bounds.rows / 2) * cell, cell,
        view.ox + (view.bounds.minX + view.bounds.cols / 2) * cell,
        view.oy + (view.bounds.minY + view.bounds.rows / 2) * cell,
        Math.max(view.arenaW, view.arenaH) * 0.6,
      );
      inner.addColorStop(0, 'rgba(255,255,255,0.055)');
      inner.addColorStop(1, 'rgba(0,0,0,0.24)');
      x.save();
      x.beginPath();
      for (const k of floor) {
        const [gx, gy] = k.split(',').map(Number);
        x.rect(px(gx), py(gy), cell + 0.5, cell + 0.5);
      }
      x.clip();
      x.fillStyle = inner; x.fillRect(view.ox, view.oy, view.arenaW, view.arenaH);
      // Inner grid lines.
      x.strokeStyle = theme.grid; x.lineWidth = 1;
      x.beginPath();
      for (const k of floor) {
        const [gx, gy] = k.split(',').map(Number);
        x.rect(px(gx) + 0.5, py(gy) + 0.5, cell, cell);
      }
      x.stroke();
      x.restore();

      // Glowing arena contour: every floor edge touching void/outside.
      const edges = [];
      for (const k of floor) {
        const [gx, gy] = k.split(',').map(Number);
        for (const [dx, dy] of CELL_DIRS) {
          const nk = `${gx + dx},${gy + dy}`;
          if (floor.has(nk)) continue;
          let x1; let y1; let x2; let y2;
          if (dx === 1) { x1 = px(gx + 1); y1 = py(gy); x2 = x1; y2 = py(gy + 1); }
          else if (dx === -1) { x1 = px(gx); y1 = py(gy); x2 = x1; y2 = py(gy + 1); }
          else if (dy === 1) { x1 = px(gx); y1 = py(gy + 1); x2 = px(gx + 1); y2 = y1; }
          else { x1 = px(gx); y1 = py(gy); x2 = px(gx + 1); y2 = y1; }
          edges.push([x1, y1, x2, y2]);
        }
      }
      x.save();
      x.lineCap = 'round';
      x.strokeStyle = theme.glow; x.lineWidth = Math.max(5, cell * 0.22);
      x.globalAlpha = 0.55; x.beginPath();
      for (const [x1, y1, x2, y2] of edges) { x.moveTo(x1, y1); x.lineTo(x2, y2); }
      x.stroke();
      x.globalAlpha = 1; x.shadowColor = theme.edge; x.shadowBlur = Math.max(8, cell * 0.42);
      x.strokeStyle = theme.edge; x.lineWidth = Math.max(2.2, cell * 0.085);
      x.beginPath();
      for (const [x1, y1, x2, y2] of edges) { x.moveTo(x1, y1); x.lineTo(x2, y2); }
      x.stroke();
      x.shadowBlur = 0; x.strokeStyle = 'rgba(255,255,255,0.55)'; x.lineWidth = Math.max(1, cell * 0.028);
      x.beginPath();
      for (const [x1, y1, x2, y2] of edges) { x.moveTo(x1, y1); x.lineTo(x2, y2); }
      x.stroke();
      x.restore();
    } else {
      // Classic / legacy endless arena: full 32x21 grid.
      const cell = this.view.cell;
      x.save();
      x.translate(this.view.ox, this.view.oy);
      x.strokeStyle = 'rgba(120,200,255,0.07)'; x.lineWidth = 1; x.beginPath();
      for (let i = 1; i < GRID.cols; i += 1) { x.moveTo(i * cell, 0); x.lineTo(i * cell, GRID.rows * cell); }
      for (let i = 1; i < GRID.rows; i += 1) { x.moveTo(0, i * cell); x.lineTo(GRID.cols * cell, i * cell); }
      x.stroke();
      x.restore();
    }

    const vig = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.42)');
    x.fillStyle = vig; x.fillRect(0, 0, w, h);
    this.bgCache = c;
  }

  /** Draws one fruit shape centred at 0,0 with radius r on ctx. Used for sprites. */
  drawFruitShape(ctx, kind, r) {
    const leaf = (lx, ly, s, rot) => {
      ctx.save(); ctx.translate(lx, ly); ctx.rotate(rot);
      ctx.fillStyle = '#2ecc71'; ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.45, 0, 0, TAU); ctx.fill(); ctx.restore();
    };
    const stem = (x1, y1, x2, y2, w = r * 0.12) => {
      ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(x1 + (x2 - x1) * 0.3, y1 - r * 0.2, x2, y2); ctx.stroke();
    };
    const shine = (x, y, s) => {
      ctx.save(); ctx.globalAlpha = 0.75; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.55, -0.6, 0, TAU); ctx.fill(); ctx.restore();
    };
    switch (kind) {
      case 'apple': {
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.15);
        g.addColorStop(0, '#ff8a94'); g.addColorStop(0.5, '#ff3348'); g.addColorStop(1, '#b80f2e');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.55);
        ctx.bezierCurveTo(-r * 0.75, -r * 1.05, -r * 1.1, -r * 0.1, -r * 0.95, r * 0.45);
        ctx.bezierCurveTo(-r * 0.8, r * 0.95, -r * 0.25, r * 1.1, 0, r * 0.92);
        ctx.bezierCurveTo(r * 0.25, r * 1.1, r * 0.8, r * 0.95, r * 0.95, r * 0.45);
        ctx.bezierCurveTo(r * 1.1, -r * 0.1, r * 0.75, -r * 1.05, 0, -r * 0.55);
        ctx.fill();
        stem(0, -r * 0.6, r * 0.12, -r * 1.15);
        leaf(r * 0.42, -r * 0.95, r * 0.38, -0.5);
        shine(-r * 0.38, -r * 0.25, r * 0.22);
        break;
      }
      case 'strawberry': {
        const g = ctx.createLinearGradient(0, -r, 0, r * 1.15);
        g.addColorStop(0, '#ff5d7d'); g.addColorStop(1, '#c4003a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-r * 0.85, -r * 0.35);
        ctx.bezierCurveTo(-r * 0.7, r * 0.35, -r * 0.35, r * 0.85, 0, r * 1.12);
        ctx.bezierCurveTo(r * 0.35, r * 0.85, r * 0.7, r * 0.35, r * 0.85, -r * 0.35);
        ctx.bezierCurveTo(r * 0.4, -r * 0.62, -r * 0.4, -r * 0.62, -r * 0.85, -r * 0.35);
        ctx.fill();
        ctx.fillStyle = '#ffe9a8';
        for (const [sx, sy] of [[-0.4, 0], [0.4, 0], [-0.2, 0.35], [0.2, 0.35], [0, 0.62], [-0.45, -0.3], [0.45, -0.3], [0, -0.05]]) {
          ctx.beginPath(); ctx.ellipse(sx * r, sy * r, r * 0.07, r * 0.11, 0, 0, TAU); ctx.fill();
        }
        ctx.fillStyle = '#27ae60';
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, -r * 0.45);
        for (let i = 0; i < 5; i += 1) { const a = Math.PI * (0.15 + i * 0.18); ctx.lineTo(Math.cos(a + Math.PI) * r * 0.8, -r * 0.45 - Math.sin(a) * r * 0.35); }
        ctx.lineTo(r * 0.8, -r * 0.45); ctx.closePath(); ctx.fill();
        stem(0, -r * 0.55, 0, -r * 1.0, r * 0.09);
        shine(-r * 0.3, -r * 0.1, r * 0.16);
        break;
      }
      case 'cherry': {
        stem(-r * 0.45, -r * 0.1, r * 0.1, -r * 1.05, r * 0.09);
        stem(r * 0.55, r * 0.25, r * 0.1, -r * 1.05, r * 0.09);
        leaf(r * 0.42, -r * 0.85, r * 0.36, -0.4);
        for (const [cx, cy, cr] of [[-r * 0.42, r * 0.35, r * 0.52], [r * 0.48, r * 0.55, r * 0.58]]) {
          const g = ctx.createRadialGradient(cx - cr * 0.3, cy - cr * 0.35, cr * 0.1, cx, cy, cr * 1.2);
          g.addColorStop(0, '#ff7aa8'); g.addColorStop(0.55, '#e91e63'); g.addColorStop(1, '#8e0e3e');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, TAU); ctx.fill();
          shine(cx - cr * 0.35, cy - cr * 0.3, cr * 0.28);
        }
        break;
      }
      case 'orange': {
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.15);
        g.addColorStop(0, '#ffc46b'); g.addColorStop(0.55, '#ff9f1a'); g.addColorStop(1, '#d97a00');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, r * 0.08, r * 0.95, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(180,100,0,0.35)';
        for (const [sx, sy] of [[-0.4, 0.1], [0.35, 0.35], [0.1, -0.3], [-0.15, 0.55], [0.5, -0.1]]) {
          ctx.beginPath(); ctx.arc(sx * r, sy * r, r * 0.06, 0, TAU); ctx.fill();
        }
        stem(0, -r * 0.8, r * 0.08, -r * 1.12, r * 0.11);
        leaf(r * 0.4, -r * 0.92, r * 0.36, -0.45);
        shine(-r * 0.35, -r * 0.2, r * 0.2);
        break;
      }
      case 'banana': {
        ctx.strokeStyle = '#ffd93d'; ctx.lineWidth = r * 0.42; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.85, Math.PI * 0.18, Math.PI * 0.92); ctx.stroke();
        ctx.strokeStyle = '#e8b800'; ctx.lineWidth = r * 0.1;
        ctx.beginPath(); ctx.arc(0, -r * 0.22, r * 0.85, Math.PI * 0.25, Math.PI * 0.85); ctx.stroke();
        ctx.fillStyle = '#6b4e12';
        ctx.beginPath(); ctx.arc(r * 0.78, -r * 0.42, r * 0.1, 0, TAU); ctx.fill();
        stem(r * 0.72, -r * 0.5, r * 0.9, -r * 0.78, r * 0.12);
        break;
      }
      case 'carrot': {
        const g = ctx.createLinearGradient(-r * 0.2, -r * 0.5, r * 0.4, r * 0.9);
        g.addColorStop(0, '#ffa040'); g.addColorStop(1, '#e65c00');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-r * 0.55, -r * 0.45);
        ctx.bezierCurveTo(-r * 0.15, -r * 0.75, r * 0.45, -r * 0.6, r * 0.5, -r * 0.1);
        ctx.bezierCurveTo(r * 0.4, r * 0.4, r * 0.18, r * 0.8, 0, r * 1.15);
        ctx.bezierCurveTo(-r * 0.18, r * 0.8, -r * 0.45, r * 0.3, -r * 0.55, -r * 0.1);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(150,60,0,0.55)'; ctx.lineWidth = r * 0.08; ctx.lineCap = 'round';
        for (const yy of [-0.05, 0.3, 0.62]) {
          ctx.beginPath(); ctx.moveTo(-r * 0.25, yy * r); ctx.lineTo(r * 0.25, (yy + 0.08) * r); ctx.stroke();
        }
        ctx.strokeStyle = '#27ae60'; ctx.lineWidth = r * 0.14;
        for (const a of [-0.5, 0, 0.5]) {
          ctx.beginPath(); ctx.moveTo(0, -r * 0.55);
          ctx.quadraticCurveTo(Math.sin(a) * r * 0.3, -r * 0.9, Math.sin(a) * r * 0.55, -r * 1.08);
          ctx.stroke();
        }
        shine(-r * 0.22, -r * 0.1, r * 0.14);
        break;
      }
      case 'gold': {
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.2);
        g.addColorStop(0, '#fff3c4'); g.addColorStop(0.5, '#ffd166'); g.addColorStop(1, '#c47b12');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, r * 0.05, r * 0.9, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,180,0.9)'; ctx.lineWidth = r * 0.07;
        for (let i = 0; i < 4; i += 1) {
          const a = i * Math.PI / 2 + 0.4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
          ctx.lineTo(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25);
          ctx.stroke();
        }
        stem(0, -r * 0.8, r * 0.1, -r * 1.15, r * 0.1);
        leaf(r * 0.4, -r * 0.95, r * 0.34, -0.45);
        shine(-r * 0.32, -r * 0.2, r * 0.2);
        break;
      }
      default: {
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
        g.addColorStop(0, COLORS.sphereCore); g.addColorStop(0.55, COLORS.sphere); g.addColorStop(1, '#18a868');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * 0.95, 0, TAU); ctx.fill();
        shine(-r * 0.28, -r * 0.3, r * 0.2);
      }
    }
  }

  buildFruitSprite(kind) {
    const size = 128;
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    ctx.save(); ctx.translate(size / 2, size / 2);
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 9; ctx.shadowOffsetY = 4;
    this.drawFruitShape(ctx, kind, size * 0.33);
    ctx.restore();
    return c;
  }

  /**
   * Draws a real in-game item sprite/glyph into a small canvas. Used by the
   * How to Play item catalogue; fruit reuses the generator sprite shapes and
   * special items use the same silhouettes as the arena renderer.
   */
  drawItemIcon(canvas, kind) {
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return;
    const size = 76;
    const dpr = Math.max(1, Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const c = size / 2;
    const halo = ctx.createRadialGradient(c, c, 2, c, c, 35);
    halo.addColorStop(0, 'rgba(69,233,255,0.16)');
    halo.addColorStop(1, 'rgba(69,233,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(c, c, 35, 0, TAU); ctx.fill();
    ctx.save();
    ctx.translate(c, c);
    if (['apple', 'strawberry', 'cherry', 'orange', 'banana', 'carrot', 'gold', 'sphere'].includes(kind)) {
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 3;
      this.drawFruitShape(ctx, kind, size * 0.31);
      ctx.restore();
      return;
    }
    if (kind === 'crystal') {
      const r = size * 0.34;
      ctx.shadowColor = COLORS.crystal; ctx.shadowBlur = 12;
      const g = ctx.createLinearGradient(-r, -r, r, r);
      g.addColorStop(0, '#f3e8ff'); g.addColorStop(0.45, '#c47bff'); g.addColorStop(1, '#6b3fd4');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.7, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.7, 0); ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.moveTo(0, -r * 0.5); ctx.lineTo(r * 0.3, 0); ctx.lineTo(0, r * 0.1); ctx.lineTo(-r * 0.12, 0); ctx.closePath(); ctx.fill();
    } else if (kind === 'starCore') {
      const r = size * 0.35;
      ctx.shadowColor = COLORS.starCore; ctx.shadowBlur = 14;
      const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
      g.addColorStop(0, COLORS.starCoreCore); g.addColorStop(0.6, COLORS.starCore); g.addColorStop(1, '#c47b12');
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const a = i * (TAU / 8) - Math.PI / 2;
        const rr = i % 2 === 0 ? r : r * 0.5;
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
    } else if (kind === 'shield') {
      const r = size * 0.34;
      ctx.shadowColor = COLORS.shield; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r, -r * 0.4, r * 0.8, r * 0.2);
      ctx.quadraticCurveTo(r * 0.5, r * 0.9, 0, r);
      ctx.quadraticCurveTo(-r * 0.5, r * 0.9, -r * 0.8, r * 0.2);
      ctx.quadraticCurveTo(-r, -r * 0.4, 0, -r);
      const g = ctx.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, 'rgba(170,247,255,0.55)'); g.addColorStop(1, 'rgba(69,233,255,0.16)');
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = COLORS.shield; ctx.lineWidth = 3; ctx.stroke();
      ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -r * 0.45); ctx.lineTo(0, r * 0.45); ctx.moveTo(-r * 0.35, 0); ctx.lineTo(r * 0.35, 0); ctx.stroke();
    } else if (kind === 'slow') {
      const r = size * 0.32;
      ctx.shadowColor = COLORS.slow; ctx.shadowBlur = 12;
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#d8f0ff'); g.addColorStop(0.5, COLORS.slow); g.addColorStop(1, '#1d5fa8');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#f2fbff'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.22); ctx.lineTo(0, r * 0.34); ctx.lineTo(r * 0.45, -r * 0.22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.62); ctx.lineTo(0, -r * 0.06); ctx.lineTo(r * 0.45, -r * 0.62); ctx.stroke();
    }
    ctx.restore();
  }

  drawSprite(kind, x, y, drawSize, scale = 1, alpha = 1, rotation = 0) {
    const sprite = this.sprites[kind] || this.sprites.sphere;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y); ctx.rotate(rotation); ctx.scale(scale, scale);
    ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.restore();
  }

  drawFruit(food, time) {
    const ctx = this.ctx; const cell = this.view.cell;
    const [cx, cy] = this.cellCenter(food.x, food.y);
    const kind = food.kind || 'sphere';
    const bob = Math.sin(time * 3.2 + food.x * 0.7 + food.y * 1.3) * cell * 0.045;
    const scale = 1 + Math.sin(time * 3.2 + food.x) * 0.05;
    const drawSize = cell * 1.55;
    // Soft aura so fruit reads clearly on any theme.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auraColor = kind === 'gold' ? '255,209,102' : kind === 'banana' || kind === 'carrot' || kind === 'orange' ? '255,190,90' : '255,120,140';
    const aura = ctx.createRadialGradient(cx, cy + bob, cell * 0.08, cx, cy + bob, cell * 0.72);
    aura.addColorStop(0, `rgba(${auraColor},0.26)`); aura.addColorStop(1, `rgba(${auraColor},0)`);
    ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(cx, cy + bob, cell * 0.72, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = kind === 'gold' ? 'rgba(255,209,102,0.85)' : 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = kind === 'gold' ? cell * 0.55 : cell * 0.2;
    ctx.translate(cx, cy + bob);
    ctx.scale(scale, scale);
    const sprite = this.sprites[kind] || this.sprites.sphere;
    ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.restore();
    if (kind === 'gold') {
      ctx.save(); ctx.strokeStyle = 'rgba(255,209,102,0.6)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy + bob, cell * (0.56 + Math.sin(time * 5) * 0.045), 0, TAU); ctx.stroke(); ctx.restore();
    }
  }

  drawFrame(engine, particles, alpha, time, anims = null, eatPulse = null) {
    this.configure(engine);
    const ctx = this.ctx; const view = this.view;
    if (this.shake > 0.01) this.shake *= 0.86;
    ctx.save();
    if (this.shake > 0.05) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    ctx.drawImage(this.bgCache, 0, 0, view.width, view.height);
    this.drawStars(time);
    this.drawArenaPulse(engine, time);
    this.drawObstacles(engine, time);
    if (engine.exit) this.drawExit(engine, time);
    this.drawBonuses(engine, time);
    if (engine.food) this.drawFruit(engine.food, time);
    this.drawSnake(engine, alpha, time, anims, eatPulse);
    this.drawEatEffects(engine, anims, time);
    if (particles) particles.render(ctx);
    ctx.restore();
    if (!engine.isCampaign) this.drawBorder(time);
    if (anims && anims.flash > 0.001) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.42, anims.flash * 1.15);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.restore();
    }
  }

  drawStars(time) {
    const ctx = this.ctx;
    const view = this.view;
    if (!ctx || !view) return;
    this.starTime = time;
    ctx.save();
    for (const star of this.stars) {
      const s = starScreenState(star, time, view.width, view.height);
      if (s.alpha <= 0.01) continue;
      // Soft halo for the nearer, larger stars; no shadowBlur per star, so the
      // whole layer stays cheap even with 190 live particles.
      if (star.depth > 0) {
        ctx.globalAlpha = s.alpha * (star.depth === 2 ? 0.2 : 0.12);
        ctx.fillStyle = star.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.glowR, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = star.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.coreR, 0, TAU);
      ctx.fill();
      if (star.depth === 2 && star.r > 1.35) {
        ctx.globalAlpha = s.alpha * 0.35;
        ctx.strokeStyle = star.color;
        ctx.lineWidth = 0.9;
        const flare = star.r * 4.2;
        ctx.beginPath();
        ctx.moveTo(s.x - flare, s.y); ctx.lineTo(s.x + flare, s.y);
        ctx.moveTo(s.x, s.y - flare); ctx.lineTo(s.x, s.y + flare);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawArenaPulse(engine, time) {
    if (!engine.isCampaign) return;
    const ctx = this.ctx; const theme = this.themeFor(engine); const view = this.view;
    const cx = view.ox + (view.bounds.minX + view.bounds.cols / 2) * view.cell;
    const cy = view.oy + (view.bounds.minY + view.bounds.rows / 2) * view.cell;
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.6);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.08 + pulse * 0.06;
    ctx.strokeStyle = theme.edge; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, view.arenaW * 0.48, view.arenaH * 0.48, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  drawExit(engine, time) {
    const ctx = this.ctx; const cell = this.view.cell;
    const { x, y } = engine.exit;
    const [cx, cy] = this.cellCenter(x, y);
    const open = Boolean(engine.exitOpen);
    const r = cell * 0.62;
    ctx.save();
    if (open) {
      ctx.shadowColor = COLORS.exitOpen; ctx.shadowBlur = cell * 0.8;
      const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      g.addColorStop(0, '#eafcff'); g.addColorStop(0.45, '#45e9ff'); g.addColorStop(1, 'rgba(69,233,255,0.08)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(2, cell * 0.085); ctx.lineCap = 'round';
      for (let i = 0; i < 3; i += 1) {
        const a0 = time * 2.4 + i * (TAU / 3);
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.62, a0, a0 + 1.15); ctx.stroke();
      }
      // Inward chevrons show it is an entry tunnel.
      const chev = 0.55 + 0.25 * Math.sin(time * 4);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(1.6, cell * 0.07);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.3, cy - r * 0.22); ctx.lineTo(cx - r * 0.04, cy); ctx.lineTo(cx - r * 0.3, cy + r * 0.22);
      ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, r * 0.16 * chev, 0, TAU); ctx.fill();
      const pr = r * (1.08 + Math.sin(time * 6) * 0.05);
      ctx.strokeStyle = 'rgba(120,240,255,0.9)'; ctx.lineWidth = Math.max(2, cell * 0.09);
      ctx.beginPath(); ctx.arc(cx, cy, pr, 0, TAU); ctx.stroke();
      // Rotating sparkle dots.
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 4; i += 1) {
        const a = time * 2.8 + i * (TAU / 4);
        ctx.globalAlpha = 0.5 + 0.4 * Math.sin(time * 5 + i);
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r * 1.3, Math.max(1.2, cell * 0.045), 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = 'rgba(12,20,42,0.75)'; ctx.beginPath(); ctx.arc(cx, cy, r * 0.86, 0, TAU); ctx.fill();
      ctx.strokeStyle = COLORS.exitClosed; ctx.lineWidth = Math.max(2, cell * 0.09);
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.8, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.45, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(190,205,230,0.85)'; ctx.lineWidth = Math.max(2, cell * 0.09); ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.3, cy - r * 0.3); ctx.lineTo(cx + r * 0.3, cy + r * 0.3);
      ctx.moveTo(cx + r * 0.3, cy - r * 0.3); ctx.lineTo(cx - r * 0.3, cy + r * 0.3);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawBonuses(engine, time) {
    const cell = this.view.cell;
    if (engine.slowBonus) this.drawSlowBonus(engine.slowBonus, time, cell);
    if (engine.shieldBonus) this.drawShieldBonus(engine.shieldBonus, time, cell);
    if (engine.crystal) this.drawCrystal(engine.crystal, time, cell);
    if (engine.starCore) this.drawStarCore(engine.starCore, time, cell);
    if (engine.gold) this.drawFruit(engine.gold, time);
  }

  drawCrystal(item, time, cell) {
    const ctx = this.ctx; const [cx, cy] = this.cellCenter(item.x, item.y);
    const blink = item.expiresAt - time < 2 ? (Math.sin(time * 14) > 0 ? 1 : 0.45) : 1;
    const r = cell * 0.46;
    ctx.save(); ctx.globalAlpha = blink;
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.5);
    halo.addColorStop(0, 'rgba(196,123,255,0.45)'); halo.addColorStop(1, 'rgba(196,123,255,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, r * 1.5, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.translate(cx, cy); ctx.save(); ctx.rotate(time * 0.9);
    ctx.shadowColor = COLORS.crystal; ctx.shadowBlur = cell * 0.55;
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#f3e8ff'); g.addColorStop(0.45, '#c47bff'); g.addColorStop(1, '#6b3fd4');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.7, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.7, 0); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.moveTo(0, -r * 0.5); ctx.lineTo(r * 0.3, 0); ctx.lineTo(0, r * 0.1); ctx.lineTo(-r * 0.12, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
    // Orbiting shards.
    ctx.fillStyle = '#e9d5ff';
    for (let i = 0; i < 3; i += 1) {
      const a = -time * 1.6 + i * (TAU / 3);
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25, Math.max(1.2, cell * 0.045), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  drawStarCore(item, time, cell) {
    const ctx = this.ctx; const [cx, cy] = this.cellCenter(item.x, item.y);
    const blink = item.expiresAt - time < 1.5 ? (Math.sin(time * 16) > 0 ? 1 : 0.5) : 1;
    const r = cell * 0.45 * (1 + Math.sin(time * 3) * 0.06);
    ctx.save(); ctx.globalAlpha = blink; ctx.shadowColor = COLORS.starCore; ctx.shadowBlur = cell * 0.9;
    const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    g.addColorStop(0, COLORS.starCoreCore); g.addColorStop(0.6, COLORS.starCore); g.addColorStop(1, '#c47b12');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = time * 0.8 + i * (TAU / 8);
      const rr = i % 2 === 0 ? r : r * 0.5;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  drawSlowBonus(item, time, cell) {
    const ctx = this.ctx; const [cx, cy] = this.cellCenter(item.x, item.y); const r = cell * 0.38;
    ctx.save(); ctx.translate(cx, cy + Math.sin(time * 3) * cell * 0.07);
    ctx.shadowColor = COLORS.slow; ctx.shadowBlur = cell * 0.55;
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#d8f0ff'); g.addColorStop(0.5, COLORS.slow); g.addColorStop(1, '#1d5fa8');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
    ctx.strokeStyle = '#f2fbff'; ctx.lineWidth = Math.max(2, cell * 0.075); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.22); ctx.lineTo(0, r * 0.34); ctx.lineTo(r * 0.45, -r * 0.22); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.62); ctx.lineTo(0, -r * 0.06); ctx.lineTo(r * 0.45, -r * 0.62); ctx.stroke();
    ctx.restore();
  }

  drawShieldBonus(item, time, cell) {
    const ctx = this.ctx; const [cx, cy] = this.cellCenter(item.x, item.y); const r = cell * 0.4;
    ctx.save(); ctx.translate(cx, cy + Math.sin(time * 3 + 1) * cell * 0.07);
    ctx.shadowColor = COLORS.shield; ctx.shadowBlur = cell * 0.6;
    ctx.beginPath(); ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r, -r * 0.4, r * 0.8, r * 0.2);
    ctx.quadraticCurveTo(r * 0.5, r * 0.9, 0, r);
    ctx.quadraticCurveTo(-r * 0.5, r * 0.9, -r * 0.8, r * 0.2);
    ctx.quadraticCurveTo(-r, -r * 0.4, 0, -r);
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, 'rgba(170,247,255,0.42)'); g.addColorStop(1, 'rgba(69,233,255,0.12)');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = COLORS.shield; ctx.lineWidth = Math.max(2, cell * 0.085); ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1.4, cell * 0.055);
    ctx.beginPath(); ctx.moveTo(0, -r * 0.45); ctx.lineTo(0, r * 0.45); ctx.moveTo(-r * 0.35, 0); ctx.lineTo(r * 0.35, 0); ctx.stroke();
    ctx.restore();
  }

  drawBorder(time) {
    const ctx = this.ctx; const view = this.view;
    const x = view.ox; const y = view.oy; const w = view.arenaW; const h = view.arenaH;
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#45e9ff'); grad.addColorStop(0.5, '#5b8cff'); grad.addColorStop(1, '#9b5cff');
    ctx.save(); ctx.shadowColor = `rgba(90,200,255,${0.45 + 0.15 * Math.sin(time * 2)})`; ctx.shadowBlur = 14;
    ctx.strokeStyle = grad; ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); ctx.restore();
  }

  drawObstacles(engine, time) {
    const ctx = this.ctx; const cell = this.view.cell; const theme = this.themeFor(engine);
    const entries = engine.blockTypes && engine.blockTypes.size
      ? engine.blockTypes.entries()
      : [...engine.obstacles].map(k => [k, 'dynamic']);
    for (const [keyStr, type] of entries) {
      if (type === 'void') continue;
      const [gx, gy] = keyStr.split(',').map(Number);
      const [cx, cy] = this.cellCenter(gx, gy);
      const s = cell;
      ctx.save();
      if (type === 'wall') {
        const pad = s * 0.07; const r = s * 0.2;
        const g = ctx.createLinearGradient(cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2);
        g.addColorStop(0, '#25325f'); g.addColorStop(0.5, '#161f42'); g.addColorStop(1, '#0d1430');
        ctx.shadowColor = theme.glow; ctx.shadowBlur = s * 0.28;
        ctx.fillStyle = g; ctx.strokeStyle = theme.edge2; ctx.lineWidth = Math.max(1.6, s * 0.07);
        ctx.beginPath(); ctx.roundRect(cx - s / 2 + pad, cy - s / 2 + pad, s - pad * 2, s - pad * 2, r);
        ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = Math.max(1, s * 0.035);
        ctx.beginPath(); ctx.roundRect(cx - s / 2 + pad * 2.2, cy - s / 2 + pad * 2.2, s - pad * 4.4, s - pad * 4.4, r * 0.6); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.beginPath(); ctx.roundRect(cx - s * 0.22, cy - s * 0.28, s * 0.44, s * 0.1, s * 0.05); ctx.fill();
      } else if (type === 'crystal') {
        const r = s * 0.43;
        ctx.shadowColor = '#c47bff'; ctx.shadowBlur = s * 0.45;
        const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        g.addColorStop(0, '#e8d5ff'); g.addColorStop(0.4, '#a56bff'); g.addColorStop(1, '#4c2aa8');
        ctx.fillStyle = g; ctx.strokeStyle = '#f1e4ff'; ctx.lineWidth = Math.max(1.4, s * 0.055);
        ctx.beginPath();
        ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.72, cy - r * 0.15);
        ctx.lineTo(cx + r * 0.46, cy + r * 0.78); ctx.lineTo(cx - r * 0.5, cy + r * 0.72);
        ctx.lineTo(cx - r * 0.74, cy - r * 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1, s * 0.04);
        ctx.beginPath();
        ctx.moveTo(cx, cy - r); ctx.lineTo(cx - r * 0.08, cy + r * 0.1); ctx.lineTo(cx + r * 0.46, cy + r * 0.78);
        ctx.moveTo(cx - r * 0.08, cy + r * 0.1); ctx.lineTo(cx - r * 0.74, cy - r * 0.2);
        ctx.moveTo(cx - r * 0.08, cy + r * 0.1); ctx.lineTo(cx + r * 0.72, cy - r * 0.15);
        ctx.stroke();
        const glint = (time * 0.7 + gx * 0.13 + gy * 0.17) % 1;
        if (glint < 0.22) {
          ctx.globalAlpha = Math.sin((glint / 0.22) * Math.PI);
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.6, s * 0.06);
          ctx.beginPath(); ctx.moveTo(cx - r * 0.35, cy - r * 0.25); ctx.lineTo(cx + r * 0.05, cy - r * 0.55); ctx.stroke();
        }
      } else if (type === 'energy') {
        const pulse = 0.62 + 0.38 * Math.sin(time * 4.5 + gx * 0.8 + gy * 0.6);
        const pad = s * 0.09; const r = s * 0.16;
        ctx.shadowColor = theme.edge; ctx.shadowBlur = s * (0.3 + 0.3 * pulse);
        ctx.fillStyle = 'rgba(5,15,32,0.88)';
        ctx.beginPath(); ctx.roundRect(cx - s / 2 + pad, cy - s / 2 + pad, s - pad * 2, s - pad * 2, r); ctx.fill();
        ctx.strokeStyle = theme.edge; ctx.lineWidth = Math.max(1.8, s * 0.075); ctx.globalAlpha = 0.65 + 0.35 * pulse;
        ctx.stroke();
        ctx.shadowBlur = 0; ctx.globalAlpha = 0.55 + 0.45 * pulse;
        ctx.strokeStyle = '#dff6ff'; ctx.lineWidth = Math.max(1.2, s * 0.045); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.22, cy); ctx.lineTo(cx + s * 0.22, cy);
        ctx.moveTo(cx, cy - s * 0.22); ctx.lineTo(cx, cy + s * 0.22);
        ctx.stroke();
        if (pulse > 0.8) {
          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.beginPath(); ctx.arc(cx, cy, s * 0.055, 0, TAU); ctx.fill();
        }
      } else if (type === 'column') {
        const r = s * 0.33;
        ctx.shadowColor = theme.glow; ctx.shadowBlur = s * 0.35;
        const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
        g.addColorStop(0, '#7e8fc4'); g.addColorStop(0.55, '#35446f'); g.addColorStop(1, '#151d3a');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = theme.edge2; ctx.lineWidth = Math.max(1.6, s * 0.07); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = Math.max(1, s * 0.04);
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.55, 0, TAU); ctx.stroke();
      } else if (type === 'island') {
        const pad = s * 0.035; const r = s * 0.28;
        ctx.shadowColor = theme.glow; ctx.shadowBlur = s * 0.3;
        const g = ctx.createLinearGradient(cx, cy - s / 2, cx, cy + s / 2);
        g.addColorStop(0, mixColor(theme.floorAlt, theme.edge, 0.28)); g.addColorStop(1, mixColor(theme.floor, '#000000', 0.25));
        ctx.fillStyle = g; ctx.strokeStyle = theme.edge; ctx.lineWidth = Math.max(1.4, s * 0.055);
        ctx.beginPath(); ctx.roundRect(cx - s / 2 + pad, cy - s / 2 + pad, s - pad * 2, s - pad * 2, r); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath(); ctx.arc(cx - s * 0.1, cy - s * 0.12, s * 0.16, 0, TAU); ctx.fill();
        ctx.fillStyle = theme.edge2; ctx.globalAlpha = 0.75;
        ctx.beginPath(); ctx.arc(cx + s * 0.14, cy + s * 0.13, s * 0.075, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(cx - s * 0.16, cy + s * 0.16, s * 0.05, 0, TAU); ctx.fill();
      } else {
        // Legacy dynamic obstacle cube.
        const pad = s * 0.1;
        ctx.shadowColor = 'rgba(138,107,255,0.5)'; ctx.shadowBlur = s * 0.28;
        ctx.fillStyle = COLORS.obstacle; ctx.strokeStyle = COLORS.obstacleEdge; ctx.lineWidth = Math.max(1.6, s * 0.07);
        ctx.beginPath(); ctx.roundRect(cx - s / 2 + pad, cy - s / 2 + pad, s - pad * 2, s - pad * 2, s * 0.2); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(180,160,255,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx - s * 0.2, cy); ctx.lineTo(cx + s * 0.2, cy); ctx.moveTo(cx, cy - s * 0.2); ctx.lineTo(cx, cy + s * 0.2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  interpolatedPoints(engine, alpha) {
    const snake = engine.snake; const view = this.view; const pts = [];
    for (let i = 0; i < snake.length; i += 1) {
      const cur = snake[i]; const prev = snake[i + 1] ?? cur;
      const gx = lerp(prev[0], cur[0], alpha); const gy = lerp(prev[1], cur[1], alpha);
      pts.push([view.ox + (gx + 0.5) * view.cell, view.oy + (gy + 0.5) * view.cell]);
    }
    return pts;
  }

  drawSnake(engine, alpha, time, anims, eatPulse) {
    const ctx = this.ctx; const view = this.view; const s = view.cell;
    const pts = this.interpolatedPoints(engine, alpha);
    if (pts.length < 2) return;
    const head = pts[0];
    this._headPoint = head;
    const dirAngle = Math.atan2(head[1] - pts[1][1], head[0] - pts[1][0]);
    const taper = (i) => {
      const t = i / Math.max(1, pts.length - 1);
      return t < 0.68 ? 1 : lerp(1, 0.42, (t - 0.68) / 0.32);
    };
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(70,230,200,0.55)'; ctx.shadowBlur = s * 0.6;
    ctx.strokeStyle = 'rgba(60,220,190,0.32)'; ctx.lineWidth = s * 0.95; this.traceBody(pts); ctx.stroke();
    ctx.restore();

    // Body outline for contrast against bright floors.
    for (let i = pts.length - 2; i >= 0; i -= 1) {
      const pulse = anims ? anims.getBodyPulse(i, pts.length) : 0;
      const t = pts.length > 1 ? i / (pts.length - 1) : 0;
      ctx.save(); ctx.lineCap = 'round';
      ctx.lineWidth = s * 0.82 * taper(i) * (1 + 0.17 * pulse) + Math.max(2, s * 0.1);
      ctx.strokeStyle = 'rgba(4,12,28,0.72)';
      ctx.beginPath(); ctx.moveTo(pts[i + 1][0], pts[i + 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
      ctx.restore();
    }
    for (let i = pts.length - 2; i >= 0; i -= 1) {
      const pulse = anims ? anims.getBodyPulse(i, pts.length) : 0;
      const t = pts.length > 1 ? i / (pts.length - 1) : 0;
      ctx.save(); ctx.lineCap = 'round';
      ctx.lineWidth = s * 0.82 * taper(i) * (1 + 0.17 * pulse);
      ctx.strokeStyle = mixColor(COLORS.bodyFrom, COLORS.bodyTo, t);
      ctx.beginPath(); ctx.moveTo(pts[i + 1][0], pts[i + 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
      if (pulse > 0.15) {
        ctx.globalAlpha = Math.min(0.7, pulse);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth *= 0.35;
        ctx.beginPath(); ctx.moveTo(pts[i + 1][0], pts[i + 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = s * 0.28; this.traceBody(pts); ctx.stroke(); ctx.restore();

    // --- Cartoon head ---
    const pose = anims && anims.getHeadPose ? anims.getHeadPose() : null;
    const legacyBite = eatPulse ? clamp01(eatPulse) : 0;
    const mouthOpen = pose
      ? clamp01(0.2 + 0.14 * (0.5 + 0.5 * Math.sin(time * 6.5)) + pose.mouthOpen * 0.82)
      : clamp01(0.3 + 0.25 * (0.5 + 0.5 * Math.sin(time * 7)) + legacyBite * 0.9);
    const bite = pose ? pose.bite : legacyBite;
    const stretchX = pose ? pose.stretchX : legacyBite * 0.22;
    const stretchY = pose ? pose.stretchY : -legacyBite * 0.12;
    const bulge = pose ? pose.bulge : 0;
    const tiltSign = anims?.active && (anims.active.x + anims.active.y) % 2 === 0 ? 1 : -1;
    const tilt = pose ? pose.tilt * tiltSign : 0;
    const eyeWide = pose ? pose.eyeWide : 1;
    const squashX = 1 + stretchX + bulge * 0.86;
    const squashY = 1 + stretchY + bulge * 0.86;

    let lookX = 0.055, lookY = 0;
    const target = engine.exitOpen && engine.exit ? engine.exit : engine.food;
    if (target) {
      const [tx, ty] = this.cellCenter(target.x, target.y);
      const worldA = Math.atan2(ty - head[1], tx - head[0]);
      let rel = worldA - dirAngle;
      while (rel > Math.PI) rel -= TAU;
      while (rel < -Math.PI) rel += TAU;
      const clamped = Math.max(-0.75, Math.min(0.75, rel));
      lookX = 0.04 + Math.cos(clamped) * 0.035;
      lookY = Math.sin(clamped) * 0.05;
    }

    ctx.save();
    ctx.translate(head[0], head[1]); ctx.rotate(dirAngle + tilt); ctx.scale(squashX, squashY);
    ctx.shadowColor = 'rgba(80,255,230,0.7)'; ctx.shadowBlur = s * 0.7;
    const hg = ctx.createLinearGradient(-s * 0.5, 0, s * 0.6, 0);
    hg.addColorStop(0, COLORS.bodyTo); hg.addColorStop(1, COLORS.head);
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(s * 0.08, 0, s * 0.58, s * 0.47, 0, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(4,12,28,0.65)'; ctx.lineWidth = Math.max(1.6, s * 0.06); ctx.stroke();

    ctx.save(); ctx.globalAlpha = 0.36; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(s * 0.26, -s * 0.2, s * 0.22, s * 0.1, -0.3, 0, TAU); ctx.fill(); ctx.restore();

    // Mouth: dark wedge at the front, opens wide on eat; tongue and teeth appear.
    const mouthHalf = 0.08 + mouthOpen * 0.48;
    const mx = s * 0.52;
    ctx.save();
    ctx.fillStyle = '#3e0b1e';
    ctx.beginPath();
    ctx.moveTo(mx - s * 0.3, 0);
    ctx.lineTo(mx + s * 0.2, -Math.tan(mouthHalf) * s * 0.34);
    ctx.quadraticCurveTo(mx + s * 0.36, 0, mx + s * 0.2, Math.tan(mouthHalf) * s * 0.34);
    ctx.closePath(); ctx.fill();
    if (mouthOpen > 0.22) {
      ctx.fillStyle = '#d94a78';
      ctx.beginPath();
      ctx.ellipse(mx - s * 0.06, Math.tan(mouthHalf) * s * 0.07, s * 0.14, s * 0.05, 0, 0, TAU);
      ctx.fill();
    }
    if (mouthOpen > 0.22 || bite > 0.25) {
      ctx.fillStyle = '#ff6b9d';
      const tongueLen = s * (0.1 + 0.28 * Math.max(mouthOpen * 0.8, bite));
      ctx.beginPath();
      ctx.ellipse(mx + tongueLen * 0.35, 0, tongueLen * 0.55, s * 0.065, 0, 0, TAU);
      ctx.fill();
    }
    // Teeth: one upper and one lower fang, visible when the mouth is open.
    const tooth = Math.min(1, mouthOpen * 1.4);
    if (tooth > 0.3) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(mx - s * 0.04, -Math.tan(mouthHalf) * s * 0.26);
      ctx.lineTo(mx + s * 0.07, -Math.tan(mouthHalf) * s * 0.33);
      ctx.lineTo(mx + s * 0.02, -Math.tan(mouthHalf) * s * 0.12);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(mx - s * 0.04, Math.tan(mouthHalf) * s * 0.26);
      ctx.lineTo(mx + s * 0.07, Math.tan(mouthHalf) * s * 0.33);
      ctx.lineTo(mx + s * 0.02, Math.tan(mouthHalf) * s * 0.12);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // Eyes: pupils look toward food / open tunnel; squint slightly during chew.
    const ex = s * 0.23; const ey = s * 0.2;
    for (const side of [-1, 1]) {
      const rEye = s * 0.135 * eyeWide;
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ex, side * ey, rEye, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(6,18,31,0.55)'; ctx.lineWidth = Math.max(1, s * 0.035); ctx.stroke();
      ctx.fillStyle = '#06121f';
      ctx.beginPath(); ctx.arc(ex + s * lookX, side * ey + s * lookY, s * 0.07 * eyeWide, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(ex + s * lookX + s * 0.024, side * ey + s * lookY - s * 0.026, s * 0.024, 0, TAU); ctx.fill();
    }
    ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = '#ff8fab';
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 0.04, side * s * 0.31, s * 0.07, 0, TAU); ctx.fill(); }
    ctx.restore();
    ctx.restore();

    if (engine.shield) {
      ctx.save(); ctx.strokeStyle = 'rgba(90,230,255,0.8)'; ctx.lineWidth = Math.max(2, s * 0.075);
      ctx.shadowColor = COLORS.shield; ctx.shadowBlur = s * 0.55;
      ctx.beginPath(); ctx.arc(head[0], head[1], s * 0.98 + Math.sin(time * 5) * s * 0.05, 0, TAU); ctx.stroke(); ctx.restore();
    }
  }

  /** Ghost fruit, gold rays, crystal shards, shield rings and slow wave. */
  drawEatEffects(engine, anims, time) {
    if (!anims || !anims.active) return;
    const ctx = this.ctx; const view = this.view; const s = view.cell;
    const a = anims.active; const p = anims.progress;
    const [hx, hy] = this._headPoint || this.cellCenter(engine.snake[0][0], engine.snake[0][1]);
    const fade = Math.sin(Math.PI * p);

    // Ghost fruit travels from ahead of the mouth into it while shrinking.
    const ghost = anims.getGhost(view);
    if (ghost) this.drawSprite(ghost.kind, ghost.x, ghost.y, s * 1.55, ghost.scale, Math.max(0, Math.min(1, ghost.alpha)), ghost.rotation);

    ctx.save();
    ctx.translate(hx, hy);
    ctx.globalCompositeOperation = 'lighter';
    if (a.variant === 'gold' || a.variant === 'starCore') {
      const rays = a.variant === 'starCore' ? 14 : 10;
      ctx.globalAlpha = 0.25 + 0.65 * fade;
      ctx.strokeStyle = a.color; ctx.lineCap = 'round';
      for (let i = 0; i < rays; i += 1) {
        const ang = time * 2.2 + i * (TAU / rays);
        const r1 = s * (0.62 + 0.28 * p);
        const r2 = s * (0.9 + 0.85 * fade);
        ctx.lineWidth = Math.max(1.5, s * (i % 2 ? 0.05 : 0.085));
        ctx.beginPath(); ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1); ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2); ctx.stroke();
      }
      ctx.fillStyle = a.color;
      for (let i = 0; i < 6; i += 1) {
        const ang = -time * 3 + i * (TAU / 6);
        const rr = s * (0.7 + 0.75 * p);
        ctx.beginPath(); ctx.arc(Math.cos(ang) * rr, Math.sin(ang) * rr, Math.max(1.4, s * 0.055 * (1 - p * 0.5)), 0, TAU); ctx.fill();
      }
    } else if (a.variant === 'crystal') {
      ctx.globalAlpha = 0.85 * (1 - p * 0.6);
      ctx.strokeStyle = a.color; ctx.lineWidth = Math.max(2, s * 0.08);
      ctx.beginPath(); ctx.arc(0, 0, s * (0.7 + 0.8 * p), 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ecd9ff';
      for (let i = 0; i < 6; i += 1) {
        const ang = time * 3.5 + i * (TAU / 6);
        const rr = s * (0.72 + 0.6 * p);
        const px = Math.cos(ang) * rr; const py = Math.sin(ang) * rr;
        const sz = s * 0.13 * (1 - p * 0.55);
        ctx.save(); ctx.translate(px, py); ctx.rotate(ang + Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, -sz); ctx.lineTo(sz * 0.62, 0); ctx.lineTo(0, sz); ctx.lineTo(-sz * 0.62, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    } else if (a.variant === 'shield') {
      const rr = s * (0.82 + 0.55 * p);
      ctx.globalAlpha = 0.9 * (1 - p * 0.7);
      ctx.strokeStyle = COLORS.shield; ctx.lineWidth = Math.max(2.5, s * 0.11 * (1 - p * 0.5));
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const ang = -Math.PI / 2 + i * (TAU / 6);
        const px = Math.cos(ang) * rr; const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
      ctx.globalAlpha = 0.5 * (1 - p);
      ctx.strokeStyle = '#d9fbff'; ctx.lineWidth = Math.max(1.5, s * 0.05);
      ctx.beginPath(); ctx.arc(0, 0, rr * 0.72, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 4; i += 1) {
        const ang = Math.PI / 4 + i * (Math.PI / 2);
        ctx.beginPath(); ctx.arc(Math.cos(ang) * rr * 0.9, Math.sin(ang) * rr * 0.9, Math.max(1.3, s * 0.045), 0, TAU); ctx.fill();
      }
    } else if (a.variant === 'slow') {
      ctx.globalAlpha = 0.75 * (1 - p * 0.7);
      ctx.strokeStyle = a.color; ctx.lineWidth = Math.max(2, s * 0.08);
      for (let i = 0; i < 2; i += 1) {
        const rr = s * (0.7 + 0.55 * p + i * 0.24);
        ctx.globalAlpha = 0.6 * (1 - p) * (1 - i * 0.35);
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 0.85 * (1 - p * 0.5);
      ctx.fillStyle = '#cfeeff';
      for (let i = 0; i < 6; i += 1) {
        const ang = -time * 1.6 + i * (TAU / 6);
        const rr = s * (0.8 + 0.5 * p);
        ctx.beginPath(); ctx.arc(Math.cos(ang) * rr, Math.sin(ang) * rr, Math.max(1.3, s * 0.05), 0, TAU); ctx.fill();
      }
    } else {
      // Normal fruit: a short green-white ring at the bite point.
      ctx.globalAlpha = 0.65 * (1 - p);
      ctx.strokeStyle = '#c9ffe8'; ctx.lineWidth = Math.max(1.6, s * 0.06);
      ctx.beginPath(); ctx.arc(s * 0.35, 0, s * (0.3 + 0.45 * p), 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  traceBody(pts) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1]; ctx.lineTo(last[0], last[1]);
  }
}
