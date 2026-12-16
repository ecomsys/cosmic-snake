/**
 * Mobile presentation screen helpers.
 *
 * The game is desktop-only. Below 768 px the game is stopped and hidden;
 * only the animated starfield and this presentation are shown. The artwork is
 * drawn once with the same neon palette and characters as the game, so the
 * screen does not need its own animation loop.
 */
export const MOBILE_BREAKPOINT = 768;

export function isMobileWidth(width) {
  const value = Number(width);
  return Number.isFinite(value) && value < MOBILE_BREAKPOINT;
}

function seededRandom(seed = 20261216) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawStar(ctx, cx, cy, outer, inner, points, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points - Math.PI / 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawSnake(ctx, w, h) {
  const segments = 22;
  const points = [];
  for (let i = 0; i < segments; i += 1) {
    const k = i / (segments - 1);
    const x = w * 0.14 + k * w * 0.55;
    const y = h * 0.57 + Math.sin(k * Math.PI * 2.15 + 0.5) * h * 0.12 * (0.35 + 0.65 * k);
    points.push([x, y, k]);
  }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(69,233,255,0.5)';
  ctx.shadowBlur = 20;
  for (let i = 0; i < points.length - 1; i += 1) {
    const [x1, y1, k1] = points[i];
    const [x2, y2] = points[i + 1];
    ctx.strokeStyle = i % 2 ? '#2fe8c8' : '#5f8cff';
    ctx.lineWidth = 28 - k1 * 16;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  const [headX, headY] = points[points.length - 1];
  const [neckX, neckY] = points[points.length - 2];
  const angle = Math.atan2(headY - neckY, headX - neckX);
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(69,233,255,0.7)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#3ff2e0';
  ctx.beginPath();
  ctx.ellipse(3, 0, 27, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#3e0b1e';
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(29, -11);
  ctx.quadraticCurveTo(35, 0, 29, 11);
  ctx.closePath();
  ctx.fill();
  // Tiny tongue.
  ctx.strokeStyle = '#ff6b95';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(31, 0);
  ctx.lineTo(39, -3);
  ctx.moveTo(31, 0);
  ctx.lineTo(39, 3);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(1, side * 11.5, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#06121f';
    ctx.beginPath();
    ctx.arc(4, side * 11.5, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(5.2, side * 11.5 - 1.4, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawApple(ctx, cx, cy, r) {
  ctx.save();
  ctx.shadowColor = 'rgba(255,107,122,0.8)';
  ctx.shadowBlur = 20;
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.12, cx, cy, r * 1.15);
  g.addColorStop(0, '#ffd0d6');
  g.addColorStop(0.35, '#ff6b7a');
  g.addColorStop(1, '#b32749');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.72);
  ctx.bezierCurveTo(cx - r * 1.15, cy - r * 1.12, cx - r * 1.2, cy + r * 0.75, cx, cy + r * 0.95);
  ctx.bezierCurveTo(cx + r * 1.2, cy + r * 0.75, cx + r * 1.15, cy - r * 1.12, cx, cy - r * 0.72);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#6f4424';
  ctx.lineWidth = Math.max(2, r * 0.13);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.7);
  ctx.quadraticCurveTo(cx + r * 0.12, cy - r * 1.05, cx + r * 0.35, cy - r * 1.12);
  ctx.stroke();
  ctx.fillStyle = '#5dffab';
  ctx.beginPath();
  ctx.ellipse(cx + r * 0.52, cy - r * 1.06, r * 0.36, r * 0.18, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.38, cy - r * 0.35, r * 0.16, r * 0.26, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStarCore(ctx, cx, cy, r) {
  ctx.save();
  ctx.shadowColor = 'rgba(255,209,102,0.85)';
  ctx.shadowBlur = 24;
  const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r * 1.1);
  g.addColorStop(0, '#fff7d6');
  g.addColorStop(0.45, '#ffd166');
  g.addColorStop(1, '#d07a16');
  ctx.fillStyle = g;
  drawStar(ctx, cx, cy, r, r * 0.48, 4, Math.PI / 4);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.beginPath();
  ctx.arc(cx - r * 0.12, cy - r * 0.15, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCrystal(ctx, cx, cy, r) {
  ctx.save();
  ctx.shadowColor = 'rgba(214,168,255,0.85)';
  ctx.shadowBlur = 18;
  const g = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
  g.addColorStop(0, '#f4e5ff');
  g.addColorStop(0.45, '#b487ff');
  g.addColorStop(1, '#6a3de0');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.15);
  ctx.lineTo(cx + r * 0.72, cy - r * 0.15);
  ctx.lineTo(cx + r * 0.42, cy + r * 1.05);
  ctx.lineTo(cx - r * 0.42, cy + r * 1.05);
  ctx.lineTo(cx - r * 0.72, cy - r * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.15);
  ctx.lineTo(cx - r * 0.14, cy - r * 0.12);
  ctx.lineTo(cx - r * 0.42, cy + r * 1.05);
  ctx.moveTo(cx - r * 0.14, cy - r * 0.12);
  ctx.lineTo(cx + r * 0.72, cy - r * 0.15);
  ctx.stroke();
  ctx.restore();
}

export function drawMobileArt(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Soft cosmic glow and orbital rings behind the scene.
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.52, 10, w * 0.5, h * 0.52, w * 0.52);
  glow.addColorStop(0, 'rgba(69,233,255,0.18)');
  glow.addColorStop(0.45, 'rgba(155,92,255,0.10)');
  glow.addColorStop(1, 'rgba(5,6,15,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const rnd = seededRandom(424242);
  for (let i = 0; i < 42; i += 1) {
    const x = rnd() * w; const y = rnd() * h; const r = 0.7 + rnd() * 1.7;
    ctx.globalAlpha = 0.2 + rnd() * 0.55;
    ctx.fillStyle = i % 5 === 0 ? '#ffe2c4' : i % 3 === 0 ? '#b9f4ff' : '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.save();
  ctx.translate(w * 0.5, h * 0.53);
  ctx.strokeStyle = 'rgba(69,233,255,0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.39, h * 0.30, -0.12, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(155,92,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 8]);
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.45, h * 0.37, 0.18, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Glowing planet arc on the left.
  ctx.save();
  ctx.shadowColor = 'rgba(95,140,255,0.55)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = 'rgba(60,96,220,0.18)';
  ctx.beginPath(); ctx.arc(w * 0.12, h * 0.25, h * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(120,200,255,0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(w * 0.12, h * 0.25, h * 0.16, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  drawSnake(ctx, w, h);
  drawApple(ctx, w * 0.79, h * 0.34, h * 0.105);
  drawStarCore(ctx, w * 0.84, h * 0.66, h * 0.105);
  drawCrystal(ctx, w * 0.67, h * 0.80, h * 0.07);

  // Small score sparkle badge.
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = 'rgba(10,22,50,0.82)';
  ctx.strokeStyle = 'rgba(93,255,171,0.5)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, w * 0.60, h * 0.07, w * 0.22, h * 0.12, 10);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#8dffd0';
  ctx.font = '700 15px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('+100', w * 0.71, h * 0.132);
  ctx.restore();
  return true;
}
