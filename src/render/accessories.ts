import type { FishSpecies } from '../types';

/** Head region of a fish in local right-facing coordinates (already scaled by r). */
interface HeadAnchor {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  eyeX: number;
  eyeY: number;
  eyeR: number;
}

function getAnchor(s: FishSpecies, r: number): HeadAnchor {
  const body = (rx: number, ry: number, fx: number, fy: number, er: number): HeadAnchor => ({
    cx: 0,
    cy: 0,
    rx,
    ry,
    eyeX: rx * fx,
    eyeY: -ry * fy,
    eyeR: r * er
  });
  switch (s.shape) {
    case 'sleek':
      return body(r * 1.14, r * 0.52, 0.54, 0.16, 0.18);
    case 'angel':
      return body(r * 0.76, r * 0.88, 0.45, 0.14, 0.18);
    case 'puffer':
      return body(r * 0.9, r * 0.82, 0.42, 0.14, 0.21);
    case 'betta':
      return body(r * 0.86, r * 0.48, 0.52, 0.12, 0.18);
    case 'lantern':
      return body(r * 0.9, r * 0.74, 0.44, 0.18, 0.2);
    case 'ray':
      return { cx: r * 0.4, cy: 0, rx: r * 0.5, ry: r * 0.4, eyeX: r * 0.46, eyeY: -r * 0.2, eyeR: r * 0.13 };
    case 'seahorse':
      return { cx: r * 0.12, cy: -r * 0.52, rx: r * 0.34, ry: r * 0.34, eyeX: r * 0.24, eyeY: -r * 0.54, eyeR: r * 0.14 };
    case 'dragon':
      return { cx: r * 0.54, cy: 0, rx: r * 0.46, ry: r * 0.4, eyeX: r * 0.68, eyeY: -r * 0.1, eyeR: r * 0.15 };
    case 'round':
    default:
      return body(r * 0.96, r * 0.68, 0.48, 0.16, 0.2);
  }
}

/** Point on the head ellipse outline at absolute x, upper side, with the tangent angle there. */
function topAt(a: HeadAnchor, x: number): { x: number; y: number; angle: number } {
  const u = Math.max(-0.92, Math.min(0.92, (x - a.cx) / a.rx));
  const root = Math.sqrt(1 - u * u);
  const px = a.cx + u * a.rx;
  const py = a.cy - a.ry * root;
  const slope = (a.ry * u) / (a.rx * root);
  return { x: px, y: py, angle: Math.atan(slope) };
}

function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

/**
 * Draws an accessory on a right-facing fish in local space. r = species.baseSize * scale.
 * Draws nothing for 'none', undefined or unknown ids.
 */
export function drawAccessory(
  ctx: CanvasRenderingContext2D,
  species: FishSpecies,
  r: number,
  accessoryId: string | undefined
): void {
  if (!accessoryId || accessoryId === 'none') return;
  const a = getAnchor(species, r);
  const k = Math.min(a.rx, a.ry * 1.4); // head size unit
  ctx.save();
  switch (accessoryId) {
    case 'pearl_chain':
      drawPearlChain(ctx, a, k);
      break;
    case 'bandana':
      drawBandana(ctx, a, k);
      break;
    case 'snorkel':
      drawSnorkel(ctx, a, k);
      break;
    case 'hibiscus':
      drawHibiscus(ctx, a, k);
      break;
    case 'captain_hat':
      drawCaptainHat(ctx, a, k);
      break;
    case 'coral_crown':
      drawCoralCrown(ctx, a, k);
      break;
    default:
      break;
  }
  ctx.restore();
}

function drawPearlChain(ctx: CanvasRenderingContext2D, a: HeadAnchor, k: number): void {
  const count = 6;
  const pr = Math.max(1.6, k * 0.09);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    const t = 0.3 + (i / (count - 1)) * 1.1; // front-lower arc
    pts.push([a.cx + Math.cos(t) * a.rx * 0.9, a.cy + Math.sin(t) * a.ry * 0.9]);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1, pr * 0.3);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.stroke();
  for (const [x, y] of pts) {
    const g = ctx.createRadialGradient(x - pr * 0.3, y - pr * 0.3, pr * 0.1, x, y, pr);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#d9c9e8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,150,0.45)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

function drawBandana(ctx: CanvasRenderingContext2D, a: HeadAnchor, k: number): void {
  const bx = a.eyeX - a.rx * 0.42;
  const top = topAt(a, bx);
  const u = (bx - a.cx) / a.rx;
  const half = a.ry * Math.sqrt(Math.max(0.05, 1 - u * u));
  const w = Math.max(3, k * 0.22);
  const topY = a.cy - half;
  const botY = a.cy + half;
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#d9333f';
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(bx, topY);
  ctx.quadraticCurveTo(bx + k * 0.14, a.cy, bx, botY);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    const t = (i + 0.7) / 4.4;
    const y = topY + (botY - topY) * t;
    const x = bx + Math.sin(t * Math.PI) * k * 0.07;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.9, w * 0.13), 0, Math.PI * 2);
    ctx.fill();
  }
  // Knot and two tails trailing backwards
  const kx = bx;
  const ky = top.y;
  ctx.fillStyle = '#b8222e';
  ctx.beginPath();
  ctx.arc(kx, ky, w * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d9333f';
  poly(ctx, [[kx, ky], [kx - k * 0.42, ky - k * 0.18], [kx - k * 0.34, ky + k * 0.02]]);
  ctx.fill();
  poly(ctx, [[kx, ky], [kx - k * 0.38, ky + k * 0.16], [kx - k * 0.26, ky + k * 0.28]]);
  ctx.fill();
}

function drawSnorkel(ctx: CanvasRenderingContext2D, a: HeadAnchor, k: number): void {
  const mr = Math.max(a.eyeR * 1.9, k * 0.2);
  const mx = a.eyeX;
  const my = a.eyeY;
  // Strap back around the head
  ctx.strokeStyle = '#1f2f4a';
  ctx.lineWidth = Math.max(2, k * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mx - mr, my);
  ctx.quadraticCurveTo(a.cx - a.rx * 0.2, my - a.ry * 0.2, a.cx - a.rx * 0.85, my + a.ry * 0.05);
  ctx.stroke();
  // Tube rising from the back of the mask
  const tx = mx - mr * 0.9;
  const ty = my - mr * 0.9;
  ctx.strokeStyle = '#f2c230';
  ctx.lineWidth = Math.max(2.5, k * 0.1);
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.quadraticCurveTo(tx - k * 0.1, ty - k * 0.45, tx - k * 0.05, ty - k * 0.85);
  ctx.stroke();
  ctx.strokeStyle = '#e4572e';
  ctx.lineWidth = Math.max(3, k * 0.12);
  ctx.beginPath();
  ctx.moveTo(tx - k * 0.05, ty - k * 0.85);
  ctx.lineTo(tx - k * 0.05, ty - k * 0.97);
  ctx.stroke();
  // Mask: glass over the eye with a yellow rim
  ctx.fillStyle = 'rgba(190,240,255,0.42)';
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f2c230';
  ctx.lineWidth = Math.max(2, k * 0.08);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(mx, my, mr * 0.68, Math.PI * 1.1, Math.PI * 1.6);
  ctx.stroke();
}

function drawHibiscus(ctx: CanvasRenderingContext2D, a: HeadAnchor, k: number): void {
  const top = topAt(a, a.eyeX - a.rx * 0.38);
  const pr = Math.max(3, k * 0.2);
  ctx.translate(top.x, top.y - pr * 0.1);
  ctx.rotate(top.angle * 0.5);
  ctx.fillStyle = '#ff6fa5';
  ctx.strokeStyle = '#d6447f';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i / 5) * Math.PI * 2 - Math.PI / 2);
    ctx.beginPath();
    ctx.ellipse(0, -pr * 0.62, pr * 0.46, pr * 0.66, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(0, 0, pr * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8741f';
  ctx.beginPath();
  ctx.arc(pr * 0.06, -pr * 0.06, pr * 0.12, 0, Math.PI * 2);
  ctx.fill();
}

function drawCaptainHat(ctx: CanvasRenderingContext2D, a: HeadAnchor, k: number): void {
  const top = topAt(a, a.eyeX - a.rx * 0.12);
  const w = k * 0.8;
  ctx.translate(top.x, top.y + k * 0.06);
  ctx.rotate(top.angle * 0.8 - 0.06);
  // Crown (navy dome)
  ctx.fillStyle = '#1d2f5c';
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, -k * 0.1);
  ctx.quadraticCurveTo(-w * 0.55, -k * 0.62, 0, -k * 0.6);
  ctx.quadraticCurveTo(w * 0.55, -k * 0.62, w * 0.5, -k * 0.1);
  ctx.closePath();
  ctx.fill();
  // Gold band
  ctx.fillStyle = '#e5b73b';
  ctx.fillRect(-w * 0.5, -k * 0.2, w, k * 0.1);
  // Badge
  ctx.beginPath();
  ctx.arc(0, -k * 0.34, k * 0.06, 0, Math.PI * 2);
  ctx.fill();
  // Dark brim jutting forward
  ctx.fillStyle = '#10182e';
  ctx.beginPath();
  ctx.ellipse(w * 0.12, -k * 0.07, w * 0.62, k * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawCoralCrown(ctx: CanvasRenderingContext2D, a: HeadAnchor, k: number): void {
  const top = topAt(a, a.eyeX - a.rx * 0.1);
  const w = k * 0.7;
  const h = k * 0.5;
  ctx.translate(top.x, top.y + k * 0.05);
  ctx.rotate(top.angle * 0.8);
  ctx.fillStyle = '#f2c14e';
  ctx.strokeStyle = '#b9862a';
  ctx.lineWidth = 1;
  poly(ctx, [
    [-w / 2, 0],
    [-w / 2, -h * 0.55],
    [-w / 4, -h * 0.3],
    [0, -h],
    [w / 4, -h * 0.3],
    [w / 2, -h * 0.55],
    [w / 2, 0]
  ]);
  ctx.fill();
  ctx.stroke();
  // Coral gem
  ctx.fillStyle = '#ff7f9e';
  ctx.beginPath();
  ctx.arc(0, -h * 0.4, Math.max(1.6, k * 0.07), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(-k * 0.02, -h * 0.46, Math.max(0.7, k * 0.025), 0, Math.PI * 2);
  ctx.fill();
}
