/** Small pure helpers behind keyboard navigation (tested without a DOM). */

/** Topmost-first order of screens/dialogs that can own keyboard input. */
export const CONTEXT_ORDER = Object.freeze([
  'update-dialog',
  'quit-confirm',
  'settings-overlay',
  'records-overlay',
  'rules-overlay',
  'levels-overlay',
  'gameover-overlay',
  'victory-overlay',
  'campaign-done-overlay',
  'pause-overlay',
  'screen-menu',
]);

/** Returns the id of the topmost open context, or null if none is open. */
export function pickTopContext(openIds) {
  if (!Array.isArray(openIds) || !openIds.length) return null;
  const open = new Set(openIds);
  for (const id of CONTEXT_ORDER) if (open.has(id)) return id;
  return null;
}

export function stepIndex(current, length, delta) {
  if (!length || length < 1) return -1;
  const base = current >= 0 ? current : 0;
  return ((base + delta) % length + length) % length;
}

const CENTER = (r) => ({
  cx: r.left + r.width / 2,
  cy: r.top + r.height / 2,
});

/**
 * Finds the nearest element in a direction from the current rectangle.
 * Works for the main menu rows and the level-card grid. Returns -1 when
 * no element lies in that direction.
 */
export function spatialNext(rects, currentIndex, direction) {
  if (!Array.isArray(rects) || rects.length === 0) return -1;
  if (currentIndex < 0 || currentIndex >= rects.length) return 0;
  const cur = rects[currentIndex];
  if (!cur) return -1;
  const from = CENTER(cur);
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < rects.length; i += 1) {
    if (i === currentIndex) continue;
    const r = rects[i];
    if (!r) continue;
    const to = CENTER(r);
    const dx = to.cx - from.cx;
    const dy = to.cy - from.cy;
    let primary;
    let perpendicular;
    if (direction === 'right') {
      if (to.cx <= from.cx + 2) continue;
      primary = dx;
      perpendicular = Math.abs(dy);
      if (r.top < cur.bottom && r.bottom > cur.top) perpendicular *= 0.15;
    } else if (direction === 'left') {
      if (to.cx >= from.cx - 2) continue;
      primary = -dx;
      perpendicular = Math.abs(dy);
      if (r.top < cur.bottom && r.bottom > cur.top) perpendicular *= 0.15;
    } else if (direction === 'down') {
      if (to.cy <= from.cy + 2) continue;
      primary = dy;
      perpendicular = Math.abs(dx);
      if (r.left < cur.right && r.right > cur.left) perpendicular *= 0.15;
    } else if (direction === 'up') {
      if (to.cy >= from.cy - 2) continue;
      primary = -dy;
      perpendicular = Math.abs(dx);
      if (r.left < cur.right && r.right > cur.left) perpendicular *= 0.15;
    } else {
      continue;
    }
    const score = primary + perpendicular * 2.2;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}
