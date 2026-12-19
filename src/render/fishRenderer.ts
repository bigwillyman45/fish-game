import type { AccessoryId, DyeId } from '../data/customization';
import { getDyedSpecies } from '../data/customization';
import type { FishSpecies } from '../types';
import { drawAccessory } from './accessories';

export interface DrawFishOptions {
  x: number;
  y: number;
  scale?: number;
  facing?: 1 | -1;
  tilt?: number;
  phase?: number;
  happy?: number; // 0..1 blush & perkiness
  calmProgress?: number; // 0..1 glow ring progress during dive capture
  glowBoost?: number; // 0..1 extra aura intensity
  shadow?: boolean;
  silhouetteOnly?: boolean;
  accessoryId?: string;
}

const thumbCache = new Map<string, string>();

/**
 * Draw a cozy stylized 2D fish facing RIGHT (+x) in local space, flipped via `facing`.
 */
export function drawFish(
  ctx: CanvasRenderingContext2D,
  species: FishSpecies,
  opts: DrawFishOptions
): void {
  const {
    x,
    y,
    scale = 1,
    facing = 1,
    tilt = 0,
    phase = 0,
    happy = 0,
    calmProgress = 0,
    glowBoost = 0,
    shadow = false,
    silhouetteOnly = false,
    accessoryId
  } = opts;

  const r = species.baseSize * scale;
  const wag = Math.sin(phase) * 0.26;
  const finFlutter = Math.sin(phase * 1.45 + 0.8) * 0.22;

  ctx.save();
  ctx.translate(x, y);

  // Capture halo / rare aura (drawn unflipped so glow is clean)
  if (!silhouetteOnly && (species.glowColor || calmProgress > 0 || glowBoost > 0)) {
    const auraAlpha = Math.min(
      0.75,
      (species.glowColor ? 0.26 : 0) + glowBoost * 0.35 + calmProgress * 0.38
    );
    if (auraAlpha > 0.02) {
      const auraR = r * (1.75 + calmProgress * 0.35);
      const g = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, auraR);
      g.addColorStop(0, species.glowColor ?? '#9cf7ff');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.globalAlpha = auraAlpha;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Grounding soft shadow
  if (shadow && !silhouetteOnly) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#041c2c';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.92, r * 0.8, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.rotate(tilt * facing);
  ctx.scale(facing, 1);

  if (silhouetteOnly) {
    ctx.fillStyle = 'rgba(10, 32, 48, 0.72)';
    drawShapePath(ctx, species, r, wag, finFlutter, true);
    ctx.restore();
    return;
  }

  // Route by fish shape for maximum personality
  switch (species.shape) {
    case 'angel':
      drawAngelFish(ctx, species, r, wag, finFlutter);
      break;
    case 'puffer':
      drawPufferFish(ctx, species, r, wag, finFlutter, happy);
      break;
    case 'betta':
      drawBettaFish(ctx, species, r, wag, finFlutter);
      break;
    case 'ray':
      drawRayFish(ctx, species, r, phase);
      break;
    case 'seahorse':
      drawSeahorse(ctx, species, r, wag, finFlutter);
      break;
    case 'lantern':
      drawLanternFish(ctx, species, r, wag, finFlutter, phase);
      break;
    case 'dragon':
      drawSeaDragon(ctx, species, r, phase);
      break;
    case 'sleek':
      drawSleekFish(ctx, species, r, wag, finFlutter);
      break;
    case 'octopus':
      drawOctopus(ctx, species, r, wag, finFlutter, phase);
      break;
    case 'turtle':
      drawTurtle(ctx, species, r, wag, finFlutter, phase);
      break;
    case 'round':
    default:
      drawRoundFish(ctx, species, r, wag, finFlutter);
      break;
  }

  // Happy blush when recently fed/tapped
  if (happy > 0.05 && species.shape !== 'ray') {
    const blushX =
      species.shape === 'seahorse'
        ? r * 0.25
        : species.shape === 'octopus'
          ? r * 0.34
          : species.shape === 'turtle'
            ? r * 0.72
            : r * 0.36;
    const blushY =
      species.shape === 'seahorse'
        ? -r * 0.34
        : species.shape === 'octopus' || species.shape === 'turtle'
          ? -r * 0.02
          : r * 0.1;
    ctx.save();
    ctx.globalAlpha = 0.48 * happy;
    ctx.fillStyle = '#ff92a5';
    ctx.beginPath();
    ctx.ellipse(blushX, blushY, r * 0.16, r * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawAccessory(ctx, species, r, accessoryId);

  ctx.restore();

  // Dive capture progress arc drawn outside fish transform
  if (calmProgress > 0.01 && !silhouetteOnly) {
    const ringR = r * 1.48;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = calmProgress > 0.78 ? '#ffe77a' : '#8ef7ff';
    ctx.beginPath();
    ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * calmProgress);
    ctx.stroke();
    ctx.restore();
  }
}

function drawShapePath(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  finFlutter: number,
  fill: boolean
): void {
  if (s.shape === 'ray') {
    ctx.beginPath();
    ctx.moveTo(r * 1.05, 0);
    ctx.quadraticCurveTo(r * 0.1, -r * 1.15, -r * 0.55, -r * 0.25);
    ctx.lineTo(-r * 1.45, 0);
    ctx.lineTo(-r * 0.55, r * 0.25);
    ctx.quadraticCurveTo(r * 0.1, r * 1.15, r * 1.05, 0);
    ctx.closePath();
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'seahorse') {
    ctx.beginPath();
    ctx.arc(r * 0.12, -r * 0.52, r * 0.34, 0, Math.PI * 2);
    ctx.ellipse(-r * 0.02, r * 0.1, r * 0.36, r * 0.54, 0.12, 0, Math.PI * 2);
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'octopus') {
    ctx.beginPath();
    ctx.ellipse(-r * 0.06, -r * 0.24, r * 0.72, r * 0.62, 0, 0, Math.PI * 2);
    for (let i = 0; i < 5; i++) {
      const sx = -r * 0.5 + i * r * 0.22;
      ctx.moveTo(sx - r * 0.1, r * 0.1);
      ctx.quadraticCurveTo(sx - r * 0.5, r * 0.55, sx - r * 0.34 + Math.sin(i + wag) * r * 0.1, r * 0.95);
      ctx.lineTo(sx - r * 0.2, r * 0.95);
      ctx.quadraticCurveTo(sx - r * 0.2, r * 0.5, sx + r * 0.1, r * 0.1);
      ctx.closePath();
    }
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'turtle') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.82, r * 0.26);
    ctx.bezierCurveTo(-r * 0.82, -r * 0.85, r * 0.82, -r * 0.85, r * 0.82, r * 0.26);
    ctx.quadraticCurveTo(0, r * 0.46, -r * 0.82, r * 0.26);
    ctx.closePath();
    ctx.moveTo(r * 1.3, -r * 0.07);
    ctx.ellipse(r * 0.98, -r * 0.07, r * 0.32, r * 0.27, 0, 0, Math.PI * 2);
    ctx.moveTo(r * 0.5, r * 0.3);
    ctx.ellipse(r * 0.58, r * 0.6, r * 0.2, r * 0.42, -0.7, 0, Math.PI * 2);
    ctx.moveTo(-r * 0.3, r * 0.4);
    ctx.ellipse(-r * 0.4, r * 0.58, r * 0.14, r * 0.3, 0.2, 0, Math.PI * 2);
    if (fill) ctx.fill();
    return;
  }
  // Default silhouette for fish bodies + tail
  const rx = s.shape === 'sleek' ? r * 1.12 : s.shape === 'puffer' ? r * 0.92 : r * 0.98;
  const ry = s.shape === 'angel' ? r * 0.92 : s.shape === 'puffer' ? r * 0.85 : s.shape === 'sleek' ? r * 0.54 : r * 0.68;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.moveTo(-rx * 0.78, 0);
  ctx.lineTo(-rx * 1.42, -ry * (0.68 + wag * 0.4));
  ctx.lineTo(-rx * 1.42, ry * (0.68 - wag * 0.4));
  ctx.closePath();
  if (finFlutter > -99 && fill) ctx.fill();
}

function makeBodyGrad(ctx: CanvasRenderingContext2D, s: FishSpecies, r: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, -r * 0.8, 0, r * 0.85);
  g.addColorStop(0, s.bodyColor);
  g.addColorStop(0.65, s.bodyColor);
  g.addColorStop(1, s.bellyColor);
  return g;
}

function applyPattern(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  rx: number,
  ry: number
): void {
  ctx.save();
  ctx.fillStyle = s.patternColor;
  ctx.strokeStyle = s.patternColor;

  if (s.pattern === 'stripes') {
    ctx.globalAlpha = 0.88;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2.5, rx * 0.16);
    ctx.beginPath();
    ctx.moveTo(-rx * 0.28, -ry * 0.95);
    ctx.quadraticCurveTo(-rx * 0.4, 0, -rx * 0.28, ry * 0.95);
    ctx.moveTo(rx * 0.14, -ry * 0.9);
    ctx.quadraticCurveTo(rx * 0.04, 0, rx * 0.14, ry * 0.9);
    ctx.stroke();
  } else if (s.pattern === 'chevron') {
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = Math.max(2, rx * 0.12);
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const cx = i * rx * 0.34 - rx * 0.05;
      ctx.beginPath();
      ctx.moveTo(cx + rx * 0.14, -ry * 0.62);
      ctx.lineTo(cx - rx * 0.08, 0);
      ctx.lineTo(cx + rx * 0.14, ry * 0.62);
      ctx.stroke();
    }
  } else if (s.pattern === 'spots') {
    ctx.globalAlpha = 0.72;
    const pts = [
      [-0.4, -0.22, 0.13],
      [-0.12, 0.12, 0.11],
      [0.08, -0.28, 0.12],
      [-0.28, 0.3, 0.09],
      [0.24, 0.02, 0.08]
    ];
    for (const [px, py, pr] of pts) {
      ctx.beginPath();
      ctx.arc(px * rx, py * ry, rx * pr, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (s.pattern === 'ombre') {
    const g = ctx.createLinearGradient(-rx, 0, rx, 0);
    g.addColorStop(0, s.patternColor);
    g.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,0.28)');
    ctx.fillStyle = g;
    ctx.fillRect(-rx * 1.1, -ry * 1.1, rx * 2.2, ry * 2.2);
  } else if (s.pattern === 'scales') {
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1.2, rx * 0.05);
    for (let row = -1; row <= 1; row++) {
      for (let col = -2; col <= 0; col++) {
        ctx.beginPath();
        ctx.arc(
          col * rx * 0.28 + (row % 2) * rx * 0.12,
          row * ry * 0.32,
          rx * 0.18,
          -Math.PI * 0.45,
          Math.PI * 0.45
        );
        ctx.stroke();
      }
    }
  } else if (s.pattern === 'biolum') {
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(2, rx * 0.1);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-rx * 0.7, 0);
    ctx.quadraticCurveTo(-rx * 0.1, -ry * 0.26, rx * 0.42, 0.04 * ry);
    ctx.stroke();
    const dots = [-0.45, -0.15, 0.15];
    for (const dx of dots) {
      ctx.beginPath();
      ctx.arc(dx * rx, -ry * 0.25, rx * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (s.pattern === 'gold_rim') {
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = Math.max(2, rx * 0.1);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.86, ry * 0.82, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawGloss(ctx: CanvasRenderingContext2D, rx: number, ry: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.ellipse(rx * 0.08, -ry * 0.44, rx * 0.48, ry * 0.2, -0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  // Subtle sclera rim
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(x, y, r * 1.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + r * 0.08, y, r * 0.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x + r * 0.34, y - r * 0.3, r * 0.36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.arc(x - r * 0.15, y + r * 0.28, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawRoundFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number
): void {
  const rx = r * 0.96;
  const ry = r * 0.68;

  // Tail
  ctx.save();
  ctx.translate(-rx * 0.78, 0);
  ctx.rotate(wag);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-r * 0.56, -r * 0.58, -r * 0.76, -r * 0.36);
  ctx.quadraticCurveTo(-r * 0.52, 0, -r * 0.76, r * 0.36);
  ctx.quadraticCurveTo(-r * 0.56, r * 0.58, 0, 0);
  ctx.fill();
  ctx.restore();

  // Dorsal & ventral fins
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.36, -ry * 0.76);
  ctx.quadraticCurveTo(0, -ry * 1.46, rx * 0.36, -ry * 0.76);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-rx * 0.28, ry * 0.78);
  ctx.quadraticCurveTo(0, ry * 1.28, rx * 0.24, ry * 0.78);
  ctx.closePath();
  ctx.fill();

  // Body
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Pectoral fin
  ctx.save();
  ctx.translate(-rx * 0.08, ry * 0.16);
  ctx.rotate(flutter);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, r * 0.06, r * 0.32, r * 0.16, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Smile + Eye
  ctx.strokeStyle = 'rgba(20, 30, 42, 0.42)';
  ctx.lineWidth = Math.max(1.2, r * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(rx * 0.82, ry * 0.14, r * 0.12, 0.4, 2.2);
  ctx.stroke();

  drawEye(ctx, rx * 0.48, -ry * 0.16, r * 0.2, s.eyeColor);
}

function drawSleekFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number
): void {
  const rx = r * 1.14;
  const ry = r * 0.52;

  // Forked tail
  ctx.save();
  ctx.translate(-rx * 0.82, 0);
  ctx.rotate(wag * 1.15);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-r * 0.78, -r * 0.54);
  ctx.quadraticCurveTo(-r * 0.42, 0, -r * 0.78, r * 0.54);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Swept dorsal fin
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.5, -ry * 0.72);
  ctx.quadraticCurveTo(-rx * 0.08, -ry * 1.65, rx * 0.42, -ry * 0.74);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Side fin
  ctx.save();
  ctx.translate(rx * 0.06, ry * 0.2);
  ctx.rotate(flutter * 1.2);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.ellipse(-r * 0.24, 0, r * 0.28, r * 0.12, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawEye(ctx, rx * 0.54, -ry * 0.16, r * 0.18, s.eyeColor);
}

function drawAngelFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number
): void {
  const rx = r * 0.76;
  const ry = r * 0.88;

  // Tail
  ctx.save();
  ctx.translate(-rx * 0.78, 0);
  ctx.rotate(wag);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.2);
  ctx.lineTo(-r * 0.78, -r * 0.46);
  ctx.quadraticCurveTo(-r * 0.48, 0, -r * 0.78, r * 0.46);
  ctx.lineTo(0, r * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Tall sail fins
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(rx * 0.2, -ry * 0.7);
  ctx.quadraticCurveTo(-rx * 0.25, -ry * 1.82, -rx * 0.78, -ry * 1.48);
  ctx.quadraticCurveTo(-rx * 0.55, -ry * 0.85, -rx * 0.65, -ry * 0.35);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(rx * 0.16, ry * 0.7);
  ctx.quadraticCurveTo(-rx * 0.25, ry * 1.76, -rx * 0.74, ry * 1.4);
  ctx.quadraticCurveTo(-rx * 0.55, ry * 0.8, -rx * 0.65, ry * 0.35);
  ctx.closePath();
  ctx.fill();

  // Diamond-rounded body
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(rx * 1.15, 0);
  ctx.quadraticCurveTo(rx * 0.28, -ry * 1.15, -rx * 0.9, -ry * 0.32);
  ctx.quadraticCurveTo(-rx * 0.98, 0, -rx * 0.9, ry * 0.32);
  ctx.quadraticCurveTo(rx * 0.28, ry * 1.15, rx * 1.15, 0);
  ctx.closePath();
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  ctx.save();
  ctx.translate(0, ry * 0.15);
  ctx.rotate(flutter);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.ellipse(-r * 0.2, 0, r * 0.28, r * 0.14, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawEye(ctx, rx * 0.45, -ry * 0.14, r * 0.18, s.eyeColor);
}

function drawPufferFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  happy: number
): void {
  const puff = 1 + happy * 0.12;
  const rx = r * 0.9 * puff;
  const ry = r * 0.82 * puff;

  // Cute tiny spikes
  ctx.fillStyle = s.finColor;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    if (Math.cos(a) > 0.65) continue; // Keep face clear
    const sx = Math.cos(a) * rx * 0.92;
    const sy = Math.sin(a) * ry * 0.92;
    ctx.beginPath();
    ctx.arc(sx + Math.cos(a) * r * 0.14, sy + Math.sin(a) * r * 0.14, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Little round tail
  ctx.save();
  ctx.translate(-rx * 0.88, 0);
  ctx.rotate(wag * 1.3);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.ellipse(-r * 0.28, 0, r * 0.34, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Fluttering tiny side fin
  ctx.save();
  ctx.translate(rx * 0.04, ry * 0.15);
  ctx.rotate(flutter * 1.5);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.ellipse(-r * 0.18, 0, r * 0.24, r * 0.14, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Sweet puckered mouth
  ctx.fillStyle = '#e07a7a';
  ctx.beginPath();
  ctx.ellipse(rx * 0.82, ry * 0.14, r * 0.12, r * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, rx * 0.42, -ry * 0.14, r * 0.21, s.eyeColor);
}

function drawBettaFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number
): void {
  const rx = r * 0.86;
  const ry = r * 0.48;

  // Flowing ribbon tail
  ctx.save();
  ctx.translate(-rx * 0.65, 0);
  ctx.rotate(wag * 0.9);
  const tg = ctx.createLinearGradient(0, 0, -r * 1.55, 0);
  tg.addColorStop(0, s.bodyColor);
  tg.addColorStop(0.5, s.patternColor);
  tg.addColorStop(1, s.finColor);
  ctx.fillStyle = tg;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.14);
  ctx.bezierCurveTo(-r * 0.6, -r * 1.15, -r * 1.45, -r * 0.92, -r * 1.62, -r * 0.28 + flutter * r * 0.5);
  ctx.bezierCurveTo(-r * 1.35, 0, -r * 1.58, r * 0.28 + flutter * r * 0.4, -r * 1.35, r * 0.86);
  ctx.bezierCurveTo(-r * 0.85, r * 1.12, -r * 0.3, r * 0.55, 0, r * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Flowing top & bottom silks
  ctx.save();
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.82;
  ctx.beginPath();
  ctx.moveTo(rx * 0.2, -ry * 0.8);
  ctx.quadraticCurveTo(-rx * 0.45, -ry * 2.55, -rx * 1.15, -ry * 1.55);
  ctx.quadraticCurveTo(-rx * 0.5, -ry * 0.95, -rx * 0.45, -ry * 0.6);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(rx * 0.24, ry * 0.82);
  ctx.quadraticCurveTo(-rx * 0.45, ry * 2.45, -rx * 1.18, ry * 1.45);
  ctx.quadraticCurveTo(-rx * 0.5, ry * 0.92, -rx * 0.45, ry * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Sleek shimmering body
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  drawEye(ctx, rx * 0.52, -ry * 0.12, r * 0.18, s.eyeColor);
}

function drawRayFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  phase: number
): void {
  const flap = Math.sin(phase * 1.1) * r * 0.24;

  // Whip tail
  ctx.save();
  ctx.strokeStyle = s.finColor;
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, 0);
  ctx.quadraticCurveTo(-r * 1.15, flap * 0.6, -r * 1.68, -flap * 0.7);
  ctx.stroke();
  ctx.restore();

  // Winged diamond body
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(r * 1.0, 0);
  ctx.quadraticCurveTo(r * 0.2, -r * (1.02 + flap * 0.015), -r * 0.45, -r * 0.42 + flap * 0.4);
  ctx.quadraticCurveTo(-r * 0.68, 0, -r * 0.45, r * 0.42 - flap * 0.4);
  ctx.quadraticCurveTo(r * 0.2, r * (1.02 - flap * 0.015), r * 1.0, 0);
  ctx.closePath();
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.strokeStyle = s.finColor;
  ctx.lineWidth = Math.max(1.5, r * 0.08);
  ctx.stroke();
  ctx.clip();
  applyPattern(ctx, s, r * 0.9, r * 0.75);
  drawGloss(ctx, r * 0.9, r * 0.75);
  ctx.restore();

  drawEye(ctx, r * 0.46, -r * 0.2, r * 0.13, s.eyeColor);
  drawEye(ctx, r * 0.46, r * 0.2, r * 0.13, s.eyeColor);
}

function drawSeahorse(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number
): void {
  const bob = wag * r * 0.35;

  // Curled tail
  ctx.save();
  ctx.strokeStyle = s.bodyColor;
  ctx.lineWidth = Math.max(4, r * 0.28);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 0.08, r * 0.42);
  ctx.bezierCurveTo(-r * 0.18, r * 0.95, r * 0.35, r * 1.15, r * 0.32, r * 0.78 + bob * 0.3);
  ctx.stroke();
  ctx.restore();

  // Tiny translucent dorsal fin
  ctx.save();
  ctx.translate(-r * 0.32, r * 0.05);
  ctx.rotate(flutter * 1.6);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.ellipse(-r * 0.16, 0, r * 0.24, r * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Belly curve
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(-r * 0.02, r * 0.08, r * 0.42, r * 0.56, 0.16, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, r * 0.5, r * 0.65);
  ctx.restore();

  // Crown & head + snout
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(-r * 0.1, -r * 0.78);
  ctx.lineTo(r * 0.08, -r * 1.02);
  ctx.lineTo(r * 0.24, -r * 0.78);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = s.bodyColor;
  ctx.beginPath();
  ctx.ellipse(r * 0.52, -r * 0.46, r * 0.3, r * 0.13, -0.06, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(r * 0.12, -r * 0.5, r * 0.36, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, r * 0.24, -r * 0.54, r * 0.14, s.eyeColor);
}

function drawLanternFish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  phase: number
): void {
  const rx = r * 0.9;
  const ry = r * 0.74;

  // Tail
  ctx.save();
  ctx.translate(-rx * 0.76, 0);
  ctx.rotate(wag);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-r * 0.65, -r * 0.45);
  ctx.lineTo(-r * 0.65, r * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Cozy lantern lure stalk
  const sway = Math.sin(phase * 1.5) * r * 0.08;
  ctx.save();
  ctx.strokeStyle = s.finColor;
  ctx.lineWidth = Math.max(2, r * 0.09);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r * 0.18, -ry * 0.78);
  ctx.quadraticCurveTo(r * 0.75, -ry * 1.52, r * 1.05 + sway, -ry * 0.66);
  ctx.stroke();

  // Glowing bulb
  const bx = r * 1.05 + sway;
  const by = -ry * 0.56;
  const lg = ctx.createRadialGradient(bx, by, r * 0.04, bx, by, r * 0.55);
  lg.addColorStop(0, '#fffbe0');
  lg.addColorStop(0.35, s.patternColor);
  lg.addColorStop(1, 'rgba(255,230,128,0)');
  ctx.fillStyle = lg;
  ctx.beginPath();
  ctx.arc(bx, by, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff9d6';
  ctx.beginPath();
  ctx.arc(bx, by, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Plump body
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Little side fin
  ctx.save();
  ctx.translate(-rx * 0.08, ry * 0.18);
  ctx.rotate(flutter);
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.ellipse(-r * 0.2, 0, r * 0.26, r * 0.14, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Gentle goofy grin
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1.5, r * 0.07);
  ctx.beginPath();
  ctx.arc(rx * 0.62, ry * 0.24, r * 0.2, 0.2, 2.0);
  ctx.stroke();

  drawEye(ctx, rx * 0.44, -ry * 0.18, r * 0.2, s.eyeColor);
}

function drawOctopus(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  phase: number
): void {
  const mx = -r * 0.06;
  const my = -r * 0.24;
  const rx = r * 0.72;
  const ry = r * 0.62;

  // Five smoothly waving tentacles trailing down/left
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const sx = mx - rx * 0.62 + t * rx * 1.2;
    const sy = my + ry * 0.55;
    const w = phase * 1.3 - i * 0.85;
    const len = r * (0.95 + (i % 2) * 0.12);
    const ex = sx - r * 0.34 - t * r * 0.1 + Math.sin(w) * r * 0.16;
    const ey = sy + len;
    const c1x = sx - r * 0.06 + Math.sin(w + 1.2) * r * 0.2;
    const c1y = sy + len * 0.35;
    const c2x = sx - r * 0.38 + Math.sin(w) * r * 0.22;
    const c2y = sy + len * 0.72;
    ctx.strokeStyle = i % 2 === 0 ? s.bodyColor : s.bellyColor;
    ctx.lineWidth = Math.max(3, r * 0.2);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
    ctx.stroke();
    // Tiny suckers
    ctx.fillStyle = s.bellyColor;
    for (let k = 1; k <= 3; k++) {
      const u = 0.25 + k * 0.2;
      const iu = 1 - u;
      const px = iu * iu * iu * sx + 3 * iu * iu * u * c1x + 3 * iu * u * u * c2x + u * u * u * ex;
      const py = iu * iu * iu * sy + 3 * iu * iu * u * c1y + 3 * iu * u * u * c2y + u * u * u * ey;
      ctx.beginPath();
      ctx.arc(px + r * 0.02, py, Math.max(1, r * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Dumbo ear-fins
  ctx.fillStyle = s.finColor;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(mx + side * rx * 0.86, my - ry * 0.28);
    ctx.rotate(side * (0.5 + flutter * 1.6) - side * 0.2);
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.ellipse(side * r * 0.14, 0, r * 0.26, r * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Plump mantle
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(mx, my, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  ctx.translate(mx, my);
  applyPattern(ctx, s, rx, ry);
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Sweet smile + eye
  ctx.strokeStyle = 'rgba(20, 30, 42, 0.42)';
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(mx + rx * 0.48, my + ry * 0.38, r * 0.1, 0.3, 2.3);
  ctx.stroke();
  drawEye(ctx, mx + rx * 0.62, my + ry * 0.02 + wag * r * 0.02, r * 0.2, s.eyeColor);
}

function drawTurtle(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  phase: number
): void {
  const rx = r * 0.82;
  const ry = r * 0.58;
  const row = Math.sin(phase * 0.9);

  ctx.fillStyle = s.finColor;
  // Tiny tail
  ctx.beginPath();
  ctx.moveTo(-rx * 0.88, r * 0.02);
  ctx.quadraticCurveTo(-rx * 1.2, r * 0.02 + wag * r * 0.2, -rx * 1.28, r * 0.12 + wag * r * 0.3);
  ctx.quadraticCurveTo(-rx * 1.05, r * 0.14, -rx * 0.85, r * 0.16);
  ctx.closePath();
  ctx.fill();

  // Back flipper
  ctx.save();
  ctx.translate(-rx * 0.55, ry * 0.7);
  ctx.rotate(0.5 - row * 0.3 + flutter * 0.3);
  ctx.beginPath();
  ctx.ellipse(-r * 0.06, r * 0.14, r * 0.14, r * 0.3, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Front flipper (sweeping)
  ctx.save();
  ctx.translate(rx * 0.42, ry * 0.64);
  ctx.rotate(-0.15 + row * 0.5);
  ctx.beginPath();
  ctx.ellipse(r * 0.16, r * 0.18, r * 0.2, r * 0.42, -0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Head (peeking right)
  const hx = rx * 0.98;
  const hy = -ry * 0.12;
  ctx.fillStyle = s.bodyColor;
  ctx.beginPath();
  ctx.ellipse(hx, hy, r * 0.32, r * 0.27, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = s.bellyColor;
  ctx.beginPath();
  ctx.ellipse(hx + r * 0.04, hy + r * 0.12, r * 0.24, r * 0.12, 0, 0, Math.PI);
  ctx.fill();

  // Domed carapace
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-rx, ry * 0.45);
  ctx.bezierCurveTo(-rx, -ry * 1.45, rx, -ry * 1.45, rx, ry * 0.45);
  ctx.quadraticCurveTo(0, ry * 0.8, -rx, ry * 0.45);
  ctx.closePath();
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, rx, ry);
  // Scute ridges
  ctx.strokeStyle = 'rgba(20, 40, 40, 0.22)';
  ctx.lineWidth = Math.max(1.2, r * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-rx * 0.4, -ry * 1.0);
  ctx.lineTo(-rx * 0.3, ry * 0.6);
  ctx.moveTo(rx * 0.3, -ry * 1.0);
  ctx.lineTo(rx * 0.25, ry * 0.6);
  ctx.moveTo(-rx * 0.95, -ry * 0.1);
  ctx.quadraticCurveTo(0, -ry * 0.35, rx * 0.95, -ry * 0.1);
  ctx.stroke();
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Soft rim highlight
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = Math.max(1.5, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-rx * 0.86, -ry * 0.35);
  ctx.bezierCurveTo(-rx * 0.7, -ry * 1.12, rx * 0.5, -ry * 1.12, rx * 0.8, -ry * 0.4);
  ctx.stroke();
  ctx.restore();

  // Face
  ctx.strokeStyle = 'rgba(20, 30, 42, 0.45)';
  ctx.lineWidth = Math.max(1.2, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(hx + r * 0.14, hy + r * 0.06, r * 0.1, 0.3, 2.2);
  ctx.stroke();
  drawEye(ctx, hx + r * 0.1, hy - r * 0.06, r * 0.13, s.eyeColor);
}

function drawSeaDragon(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  phase: number
): void {
  // Undulating leafy dragon ribbon body
  const segs = 5;
  ctx.save();
  for (let i = segs - 1; i >= 0; i--) {
    const t = i / (segs - 1);
    const sx = r * 0.52 - t * r * 1.72;
    const sy = Math.sin(phase * 1.2 - t * 3.1) * r * (0.24 * t + 0.05);
    const sr = r * (0.48 - t * 0.28);

    // Leafy appendages
    if (i > 0) {
      ctx.fillStyle = i % 2 === 0 ? s.finColor : s.patternColor;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.ellipse(sx, sy - sr * 1.35, r * 0.28, r * 0.12, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(sx - r * 0.05, sy + sr * 1.25, r * 0.24, r * 0.1, 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = i % 2 === 0 ? s.bodyColor : s.bellyColor;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head + graceful snout + crest
  const hy = Math.sin(phase * 1.2) * r * 0.05;
  ctx.fillStyle = s.finColor;
  ctx.beginPath();
  ctx.moveTo(r * 0.35, hy - r * 0.34);
  ctx.lineTo(r * 0.25, hy - r * 0.86);
  ctx.lineTo(r * 0.58, hy - r * 0.42);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = s.bodyColor;
  ctx.beginPath();
  ctx.ellipse(r * 0.96, hy + r * 0.04, r * 0.34, r * 0.12, 0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(r * 0.54, hy, r * 0.46, r * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, r * 0.68, hy - r * 0.1, r * 0.15, s.eyeColor);
  ctx.restore();
}

/**
 * Generates and caches a crisp data-URL portrait for UI cards & field guide.
 */
export function getFishThumbnail(
  species: FishSpecies,
  unlocked = true,
  custom?: { morphId?: string; dyeId?: DyeId; accessoryId?: AccessoryId }
): string {
  const morphId = unlocked ? custom?.morphId : undefined;
  const dyeId = unlocked ? custom?.dyeId : undefined;
  const accessoryId = unlocked ? custom?.accessoryId : undefined;
  const key = `${species.id}_${unlocked ? 'u' : 'l'}_${morphId ?? 'normal'}_${dyeId ?? 'natural'}_${accessoryId ?? 'none'}`;
  const cached = thumbCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const baseScale =
      species.shape === 'betta' || species.shape === 'dragon'
        ? 1.0
        : species.shape === 'octopus'
          ? 0.92
          : species.shape === 'turtle'
            ? 0.98
            : 1.18;
    // Normalize giant named rares (baseSize up to 118) so they fit inside 128x96 with room for accessories.
    const fit = Math.min(1, 28 / Math.max(1, species.baseSize));
    drawFish(ctx, getDyedSpecies(species, dyeId, morphId), {
      x:
        species.shape === 'betta' || species.shape === 'dragon'
          ? 72
          : species.shape === 'turtle'
            ? 60
            : species.shape === 'octopus'
              ? 70
              : 66,
      y: species.shape === 'octopus' ? 40 : species.shape === 'turtle' ? 46 : 48,
      scale: baseScale * fit,
      facing: 1,
      phase: 0.4,
      silhouetteOnly: !unlocked,
      accessoryId
    });
  }
  const url = canvas.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}
