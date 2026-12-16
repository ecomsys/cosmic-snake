/**
 * Arena geometry builders for the campaign.
 * Every builder returns a Set of "x,y" keys for PLAYABLE floor cells on the
 * 32x21 logic grid. Cells not in the set are void (outside the arena) and
 * block the snake like a wall.
 */
import { GRID } from '../config/gameConfig.js';

const W = GRID.cols;
const H = GRID.rows;
const key = (x, y) => `${x},${y}`;
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

function fill(set, x0, y0, x1, y1) {
  for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y += 1) {
    for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x += 1) set.add(key(x, y));
  }
}
function clear(set, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) set.delete(key(x, y));
}
function rowSpan(set, y, x0, x1) {
  if (y < 0 || y >= H) return;
  for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x += 1) set.add(key(x, y));
}

export const SHAPES = Object.freeze({
  // Wide rounded hall with clipped corners (smaller than the full grid).
  rounded(p = {}) {
    const s = new Set();
    const x0 = p.x0 ?? 4; const x1 = p.x1 ?? 27; const y0 = p.y0 ?? 2; const y1 = p.y1 ?? 18;
    const cut = p.cut ?? 2;
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const dx = Math.min(x - x0, x1 - x);
        const dy = Math.min(y - y0, y1 - y);
        if (dx + dy >= cut) s.add(key(x, y));
      }
    }
    return s;
  },

  // Plus-sign arena: full-width middle hall and full-height central hall.
  cross() {
    const s = new Set();
    fill(s, 0, 6, 31, 14);
    fill(s, 10, 0, 21, 20);
    return s;
  },

  // Ring track around a large inner sanctum hole.
  ring() {
    const s = new Set();
    fill(s, 0, 0, 31, 20);
    clear(s, 8, 5, 23, 15);
    return s;
  },

  // Hourglass: two large halls joined by a narrow waist.
  hourglass() {
    const s = new Set();
    const spans = [
      [0, 0, 31], [1, 0, 31], [2, 0, 31], [3, 0, 31], [4, 0, 31], [5, 2, 29],
      [6, 4, 27], [7, 6, 25], [8, 8, 23], [9, 10, 21], [10, 10, 21], [11, 10, 21],
      [12, 8, 23], [13, 6, 25], [14, 4, 27], [15, 2, 29], [16, 0, 31], [17, 0, 31],
      [18, 0, 31], [19, 0, 31], [20, 0, 31],
    ];
    for (const [y, a, b] of spans) rowSpan(s, y, a, b);
    return s;
  },

  // H-shape: two tall side halls joined by a central bridge.
  hshape() {
    const s = new Set();
    fill(s, 0, 0, 8, 20);
    fill(s, 23, 0, 31, 20);
    fill(s, 9, 8, 22, 12);
    return s;
  },

  // Diamond arena: wide equator and narrow tips.
  diamond() {
    const s = new Set();
    for (let y = 0; y < H; y += 1) {
      const half = 15 - Math.abs(y - 10);
      rowSpan(s, y, 16 - half, 15 + half);
    }
    return s;
  },

  // Right-pointing arrow: launch hall on the left and a tapering wedge.
  arrow() {
    const s = new Set();
    fill(s, 0, 2, 11, 18);
    for (let x = 12; x <= 31; x += 1) {
      const half = (31 - x) * 0.45 + 0.5;
      for (let y = 0; y < H; y += 1) if (Math.abs(y - 10) <= half) s.add(key(x, y));
    }
    return s;
  },

  // T-shape: wide top hall and a long vertical stem.
  tshape() {
    const s = new Set();
    fill(s, 0, 0, 31, 6);
    fill(s, 9, 7, 22, 20);
    return s;
  },

  // Bowtie: two wide halls pinched through a narrow central neck.
  bowtie() {
    const s = new Set();
    for (let x = 0; x < W; x += 1) {
      const half = Math.min(10.5, 3.3 + Math.abs(x - 15.5) * 0.55);
      for (let y = 0; y < H; y += 1) if (Math.abs(y - 10) <= half) s.add(key(x, y));
    }
    return s;
  },

  // Stepped diagonal arena: five rising terraces.
  stair() {
    const s = new Set();
    for (let x = 0; x < W; x += 1) {
      const top = 12 - Math.floor(x / 7) * 3;
      for (let y = top; y < H; y += 1) s.add(key(x, y));
    }
    return s;
  },

  // Keyhole: round upper chamber and a narrow lower shaft.
  keyhole() {
    const s = new Set();
    const rows = [[0, 9, 22], [1, 7, 24], [2, 5, 26], [3, 5, 26], [4, 5, 26], [5, 5, 26],
      [6, 5, 26], [7, 5, 26], [8, 5, 26], [9, 7, 24], [10, 9, 22]];
    for (const [y, a, b] of rows) rowSpan(s, y, a, b);
    fill(s, 11, 11, 20, 20);
    return s;
  },

  // Figure-eight: two loop halls sharing a central bridge row.
  figure8() {
    const s = new Set();
    fill(s, 4, 0, 27, 20);
    clear(s, 9, 3, 22, 7);
    clear(s, 9, 13, 22, 17);
    return s;
  },

  // C-shape: a tall spine on the left and two arms opening to the right.
  cshape() {
    const s = new Set();
    fill(s, 0, 0, 11, 20);
    fill(s, 12, 0, 31, 4);
    fill(s, 12, 16, 31, 20);
    return s;
  },

  // Four corner rooms connected by a cross of wide corridors.
  fourRooms() {
    const s = new Set();
    fill(s, 0, 0, 10, 8); fill(s, 21, 0, 31, 8);
    fill(s, 0, 12, 10, 20); fill(s, 21, 12, 31, 20);
    fill(s, 0, 8, 31, 12);
    fill(s, 13, 0, 18, 20);
    return s;
  },

  // Spiral: one continuous three-cell-wide corridor curling to the centre.
  spiral() {
    const s = new Set();
    fill(s, 0, 0, 31, 2);      // outer top
    fill(s, 29, 3, 31, 17);    // outer right
    fill(s, 0, 18, 31, 20);    // outer bottom
    fill(s, 0, 6, 2, 17);      // inner left
    fill(s, 0, 3, 2, 5);       // top-left link: outer ring closes
    fill(s, 3, 6, 17, 8);      // upper inner
    fill(s, 18, 6, 20, 14);    // inner right
    fill(s, 9, 14, 17, 16);    // lower inner
    fill(s, 6, 10, 8, 16);     // left inner
    fill(s, 3, 10, 5, 12);     // link: inner left to left inner
    fill(s, 9, 10, 14, 12);    // heart
    fill(s, 12, 13, 14, 13);   // heart link: closes the inner ring
    return s;
  },

  // Ziggurat: a stepped pyramid widening toward the bottom.
  ziggurat() {
    const s = new Set();
    const widths = [10, 14, 18, 22, 26, 30, 32];
    widths.forEach((w, tier) => {
      const x0 = Math.floor((W - w) / 2);
      fill(s, x0, tier * 3, x0 + w - 1, tier * 3 + 2);
    });
    return s;
  },

  // Asymmetric arena: big hall, thin neck, smaller hall.
  asym() {
    const s = new Set();
    fill(s, 0, 0, 14, 20);
    fill(s, 15, 8, 17, 12);
    fill(s, 18, 4, 31, 16);
    return s;
  },

  // Three towers linked by two short bridges.
  triple() {
    const s = new Set();
    fill(s, 0, 4, 9, 16);
    fill(s, 10, 9, 11, 11);
    fill(s, 12, 0, 19, 20);
    fill(s, 20, 9, 21, 11);
    fill(s, 22, 4, 31, 16);
    return s;
  },

  // Octagonal citadel with a cross-shaped inner sanctum carved out.
  citadel() {
    const s = new Set();
    for (let y = 0; y < H; y += 1) {
      const inset = y < 5 ? 5 - y : y > 15 ? y - 15 : 0;
      rowSpan(s, y, inset, 31 - inset);
    }
    clear(s, 13, 7, 18, 13);
    clear(s, 10, 9, 21, 11);
    return s;
  },

  // Four-point star: the final, sharpest arena.
  star() {
    const s = new Set();
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const dx = Math.abs(x - 15.5);
        const dy = Math.abs(y - 10);
        if (dy <= 10 - dx * 1.05 || dx <= 16 - dy * 1.7) s.add(key(x, y));
      }
    }
    return s;
  },
});

const cache = new Map();

/** Builds (and caches) the floor cell set for a level definition. */
export function arenaCells(level) {
  const shape = level?.shape;
  if (!shape || !SHAPES[shape]) return new Set();
  const cacheKey = `${shape}:${JSON.stringify(level.shapeParams || {})}`;
  if (cache.has(cacheKey)) return new Set(cache.get(cacheKey));
  const cells = SHAPES[shape](level.shapeParams || {});
  cache.set(cacheKey, cells);
  return new Set(cells);
}

/** Bounding box of playable floor cells (not the whole logic grid). */
export function arenaBounds(cells) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const k of cells) {
    const [x, y] = k.split(',').map(Number);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: W - 1, maxY: H - 1, cols: W, rows: H };
  return { minX, minY, maxX, maxY, cols: maxX - minX + 1, rows: maxY - minY + 1 };
}

export function isFloor(cells, x, y) {
  return inside(x, y) && cells.has(key(x, y));
}

export { key as cellKey };
