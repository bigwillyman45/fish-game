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
    case 'whale': {
      ctx.save();
      ctx.scale(r, r);
      ctx.fillStyle = species.finColor;
      drawWhaleBody(ctx, species, wag, false);
      ctx.fillStyle = species.bellyColor;
      ctx.beginPath();
      ctx.moveTo(-0.65, 0.22);
      ctx.quadraticCurveTo(0.55, 0.91, 1.12, 0.13);
      ctx.quadraticCurveTo(0.56, 0.42, -0.65, 0.22);
      ctx.fill();
      ctx.fillStyle = species.finColor;
      ctx.beginPath();
      ctx.ellipse(-0.08, 0.35, 0.49, 0.13, -0.62 + finFlutter * 0.15, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i === 5 ? species.eyeColor : species.patternColor;
        ctx.beginPath();
        ctx.arc(i === 5 ? 0.72 : i * 0.19 - 0.53, i === 5 ? 0 : -0.14 - i * 0.06, i === 5 ? 0.075 : 0.035, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'sleek':
      drawSleekFish(ctx, species, r, wag, finFlutter);
      break;
    case 'octopus':
      drawOctopus(ctx, species, r, wag, finFlutter, phase);
      break;
    case 'turtle':
      drawTurtle(ctx, species, r, wag, finFlutter, phase);
      break;
    case 'jellyfish':
      drawJellyfish(ctx, species, r, phase);
      break;
    case 'nautilus':
      drawNautilus(ctx, species, r, wag, finFlutter, phase);
      break;
    case 'eel':
      drawEel(ctx, species, r, phase);
      break;
    case 'lionfish':
      drawLionfish(ctx, species, r, wag, finFlutter, happy);
      break;
    case 'koi':
      drawKoi(ctx, species, r, wag, finFlutter, phase);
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
            : species.shape === 'jellyfish'
              ? r * 0.42
              : species.shape === 'nautilus'
                ? r * 0.56
                : species.shape === 'eel'
                  ? r * 0.96
                  : species.shape === 'lionfish'
                    ? r * 0.62
                    : species.shape === 'koi'
                      ? r * 0.72
                      : r * 0.36;
    const blushY =
      species.shape === 'seahorse'
        ? -r * 0.34
        : species.shape === 'octopus' || species.shape === 'turtle'
          ? -r * 0.02
          : species.shape === 'jellyfish'
            ? -r * 0.12
            : species.shape === 'nautilus'
              ? r * 0.26
              : species.shape === 'eel'
                ? r * 0.05
                : species.shape === 'lionfish'
                  ? r * 0.12
                  : species.shape === 'koi'
                    ? r * 0.04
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

function drawWhaleBody(ctx: CanvasRenderingContext2D, species: FishSpecies, wag: number, silhouette: boolean): void {
  ctx.beginPath();
  const tail = wag * 0.45;
  ctx.moveTo(-0.7, 0);
  ctx.quadraticCurveTo(-1.25, tail - 0.55, -1.62, tail - 0.42);
  ctx.lineTo(-1.31, tail);
  ctx.lineTo(-1.62, tail + 0.42);
  ctx.quadraticCurveTo(-1.22, tail + 0.55, -0.7, 0);
  ctx.fill();
  if (!silhouette) ctx.fillStyle = species.bodyColor;
  ctx.beginPath();
  ctx.moveTo(-1.25, tail);
  ctx.bezierCurveTo(-0.45, -0.52, 1.15, -1.16, 1.15, 0);
  ctx.bezierCurveTo(1.15, 0.95, -0.3, 0.6, -1.25, tail);
  ctx.fill();
}

function drawShapePath(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  finFlutter: number,
  fill: boolean
): void {
  if (s.shape === 'whale') {
    ctx.save();
    ctx.scale(r, r);
    drawWhaleBody(ctx, s, wag, true);
    ctx.restore();
    return;
  }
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
  if (s.shape === 'jellyfish') {
    // Filled bell dome + scalloped rim + trailing tentacles so the silhouette reads instantly.
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 0.06);
    ctx.bezierCurveTo(-r * 0.72, -r * 0.94, r * 0.72, -r * 0.94, r * 0.72, -r * 0.06);
    const scallops = 4;
    for (let i = 0; i < scallops; i++) {
      const x1 = r * 0.72 - ((i + 0.5) / scallops) * r * 1.44;
      const x2 = r * 0.72 - ((i + 1) / scallops) * r * 1.44;
      ctx.quadraticCurveTo(x1, r * 0.2, x2, -r * 0.06);
    }
    ctx.closePath();
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const bx = -r * 0.52 + t * r * 1.04;
      const sway = Math.sin(wag * 3.2 + i * 1.05) * r * 0.14;
      const len = r * (0.82 + (i % 2) * 0.2 + (1 - Math.abs(t - 0.5) * 2) * 0.16);
      const w = r * 0.075;
      ctx.moveTo(bx - w, r * 0.02);
      ctx.quadraticCurveTo(bx - w + sway, r * 0.02 + len * 0.55, bx + sway, r * 0.02 + len);
      ctx.quadraticCurveTo(bx + w + sway, r * 0.02 + len * 0.55, bx + w, r * 0.02);
      ctx.closePath();
    }
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'nautilus') {
    // Filled spiral shell + hood + front tentacles.
    ctx.beginPath();
    ctx.ellipse(-r * 0.08, -r * 0.08, r * 0.7, r * 0.66, -0.08, 0, Math.PI * 2);
    ctx.moveTo(r * 0.76, r * 0.04);
    ctx.ellipse(r * 0.44, r * 0.16, r * 0.32, r * 0.28, -0.12, 0, Math.PI * 2);
    for (let i = 0; i < 4; i++) {
      const ty = r * (0.24 + i * 0.085);
      const sway = Math.sin(wag * 2 + i * 1.1) * r * 0.05;
      ctx.moveTo(r * 0.62, ty - r * 0.045);
      ctx.quadraticCurveTo(r * 0.88, ty + sway, r * (1.04 - i * 0.035), ty + r * 0.15);
      ctx.quadraticCurveTo(r * 0.86, ty + r * 0.06, r * 0.62, ty + r * 0.05);
      ctx.closePath();
    }
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'eel') {
    // Filled sinuous ribbon + dorsal crest scallops + expressive head.
    const segs = 14;
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = r * (0.7 - t * 1.86);
      const y = Math.sin(wag * 4 - t * 5.4) * r * (t * 0.28 + 0.02) - t * r * 0.03;
      const h = r * (0.27 * (1 - t * 0.84) + 0.045);
      if (i === 0) ctx.moveTo(x, y - h);
      else ctx.lineTo(x, y - h);
    }
    for (let i = segs; i >= 0; i--) {
      const t = i / segs;
      const x = r * (0.7 - t * 1.86);
      const y = Math.sin(wag * 4 - t * 5.4) * r * (t * 0.28 + 0.02) - t * r * 0.03;
      const h = r * (0.27 * (1 - t * 0.84) + 0.045);
      ctx.lineTo(x, y + h);
    }
    ctx.closePath();
    for (let i = 0; i <= 6; i++) {
      const t = 0.14 + i * 0.125;
      const x = r * (0.7 - t * 1.86);
      const y = Math.sin(wag * 4 - t * 5.4) * r * (t * 0.28 + 0.02) - t * r * 0.03;
      ctx.moveTo(x + r * 0.1, y - r * 0.08);
      ctx.lineTo(x + r * 0.01, y - r * 0.4);
      ctx.lineTo(x - r * 0.12, y - r * 0.08);
      ctx.closePath();
    }
    ctx.moveTo(r * 1.18, -r * 0.04);
    ctx.ellipse(r * 0.78, -r * 0.04, r * 0.4, r * 0.29, 0.06, 0, Math.PI * 2);
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'lionfish') {
    // Filled striped body + tail fan + flared feather spines.
    ctx.beginPath();
    ctx.ellipse(r * 0.16, r * 0.04, r * 0.62, r * 0.43, -0.02, 0, Math.PI * 2);
    ctx.moveTo(-r * 0.42, -r * 0.14);
    ctx.quadraticCurveTo(-r * 0.78, -r * 0.48, -r * 1.04, -r * 0.34);
    ctx.quadraticCurveTo(-r * 0.86, 0, -r * 1.04, r * 0.34);
    ctx.quadraticCurveTo(-r * 0.78, r * 0.48, -r * 0.42, r * 0.14);
    ctx.closePath();
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const ang = -Math.PI * (0.92 - t * 0.84);
      const len = r * (0.72 + Math.sin(t * Math.PI) * 0.3);
      const bx = r * 0.16 + (t - 0.5) * r * 0.86;
      const by = r * 0.04 - r * 0.26 - Math.sin(t * Math.PI) * r * 0.08;
      const tipX = bx + Math.cos(ang) * len;
      const tipY = by + Math.sin(ang) * len;
      const w = r * 0.085;
      ctx.moveTo(bx - w, by);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(bx + w, by);
      ctx.closePath();
    }
    if (fill) ctx.fill();
    return;
  }
  if (s.shape === 'koi') {
    // Filled plump carp body + flowing forked tail + barbels.
    ctx.beginPath();
    ctx.moveTo(r * 0.94, r * 0.02);
    ctx.bezierCurveTo(r * 0.78, -r * 0.5, r * 0.18, -r * 0.62, -r * 0.28, -r * 0.42);
    ctx.bezierCurveTo(-r * 0.6, -r * 0.28, -r * 0.74, -r * 0.06, -r * 0.72, r * 0.05);
    ctx.bezierCurveTo(-r * 0.6, r * 0.36, -r * 0.16, r * 0.56, r * 0.22, r * 0.46);
    ctx.bezierCurveTo(r * 0.62, r * 0.36, r * 0.9, r * 0.24, r * 0.94, r * 0.02);
    ctx.closePath();
    const sway = wag * r * 0.34;
    // Upper tail lobe
    ctx.moveTo(-r * 0.64, -r * 0.14);
    ctx.bezierCurveTo(-r * 0.92, -r * 0.34, -r * 1.08, -r * 0.46 + sway, -r * 1.3, -r * 0.3 + sway);
    ctx.bezierCurveTo(-r * 1.1, -r * 0.08 + sway * 0.6, -r * 0.9, r * 0.02, -r * 0.66, r * 0.06);
    ctx.closePath();
    // Lower tail lobe
    ctx.moveTo(-r * 0.64, r * 0.06);
    ctx.bezierCurveTo(-r * 0.92, r * 0.3, -r * 1.06, r * 0.52 + sway, -r * 1.26, r * 0.38 + sway);
    ctx.bezierCurveTo(-r * 1.06, r * 0.14 + sway * 0.6, -r * 0.88, -r * 0.02, -r * 0.66, -r * 0.06);
    ctx.closePath();
    // Barbels
    ctx.moveTo(r * 0.9, r * 0.1);
    ctx.quadraticCurveTo(r * 1.12, r * 0.22, r * 1.06 + wag * r * 0.1, r * 0.42);
    ctx.quadraticCurveTo(r * 1.02, r * 0.22, r * 0.86, r * 0.14);
    ctx.closePath();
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

function drawJellyfish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  phase: number
): void {
  const pulse = 0.5 + 0.5 * Math.sin(phase * 1.5);
  const cx = 0;
  const cy = -r * 0.28;
  const bellW = r * (0.72 - pulse * 0.035);
  const bellH = r * (0.43 + pulse * 0.025);
  const rimY = cy + bellH * 0.8;
  const glow = s.glowColor ?? s.finColor;

  // Gracefully trailing tentacles
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const bx = cx - bellW * 0.62 + t * bellW * 1.24;
    const swirl = phase * 1.35 + i * 0.95;
    const sway = Math.sin(swirl) * r * 0.13;
    const len = r * (0.72 + (i % 2) * 0.2 + (1 - Math.abs(t - 0.5) * 2) * 0.2);
    const ex = bx + sway - (t - 0.5) * r * 0.2;
    const ey = rimY + r * 0.06 + len;
    ctx.strokeStyle = i % 2 === 0 ? s.finColor : s.patternColor;
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = Math.max(2, r * (0.11 - Math.abs(t - 0.5) * 0.04));
    ctx.beginPath();
    ctx.moveTo(bx, rimY - r * 0.02);
    ctx.bezierCurveTo(
      bx + Math.sin(swirl + 1.1) * r * 0.17,
      rimY + len * 0.32,
      bx + Math.sin(swirl - 0.9) * r * 0.2,
      rimY + len * 0.7,
      ex,
      ey
    );
    ctx.stroke();
  }
  // Frilly oral arms closer to the bell
  for (let i = 0; i < 3; i++) {
    const bx = cx + (i - 1) * bellW * 0.32;
    const sway = Math.sin(phase * 1.8 + i * 1.2) * r * 0.08;
    ctx.strokeStyle = s.bellyColor;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(3.5, r * 0.19);
    ctx.beginPath();
    ctx.moveTo(bx, rimY - r * 0.02);
    ctx.quadraticCurveTo(bx + sway * 2, rimY + r * 0.3, bx + sway, rimY + r * 0.6);
    ctx.stroke();
  }
  ctx.restore();

  // Translucent pulsing bell dome with a scalloped rim
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - bellW, rimY);
  ctx.bezierCurveTo(
    cx - bellW,
    cy - bellH * 1.52,
    cx + bellW,
    cy - bellH * 1.52,
    cx + bellW,
    rimY
  );
  const scallops = 4;
  for (let i = 0; i < scallops; i++) {
    const x1 = cx + bellW - ((i + 0.5) / scallops) * bellW * 2;
    const x2 = cx + bellW - ((i + 1) / scallops) * bellW * 2;
    ctx.quadraticCurveTo(x1, rimY + r * 0.15 + (i % 2 === 0 ? 0 : r * 0.03), x2, rimY);
  }
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, cy - bellH, 0, rimY + r * 0.12);
  bg.addColorStop(0, s.bodyColor);
  bg.addColorStop(0.62, s.bodyColor);
  bg.addColorStop(1, s.bellyColor);
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Soft inner glow, ribs, and bioluminescent beads clipped to the bell
  ctx.save();
  ctx.clip();
  const ig = ctx.createRadialGradient(cx, cy - bellH * 0.12, r * 0.04, cx, cy, bellW * 1.05);
  ig.addColorStop(0, glow);
  ig.addColorStop(0.55, 'rgba(255,255,255,0.24)');
  ig.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha = 0.5 + pulse * 0.22;
  ctx.fillStyle = ig;
  ctx.beginPath();
  ctx.arc(cx, cy, bellW * 1.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = Math.max(1.2, r * 0.055);
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + i * bellW * 0.34, cy - bellH * 0.86);
    ctx.quadraticCurveTo(cx + i * bellW * 0.62, cy - bellH * 0.2, cx + i * bellW * 0.7, rimY + r * 0.08);
    ctx.stroke();
  }
  ctx.fillStyle = s.patternColor;
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (1.18 + i * 0.16);
    const bx = cx + Math.cos(a) * bellW * 0.74;
    const by = cy - r * 0.06 + Math.sin(a) * bellH * 0.78;
    ctx.globalAlpha = 0.55 + 0.4 * Math.sin(phase * 2 + i);
    ctx.beginPath();
    ctx.arc(bx, by, Math.max(1.1, r * 0.05), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Rim highlight
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = s.bellyColor;
  ctx.lineWidth = Math.max(1.6, r * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - bellW * 0.9, rimY - r * 0.02);
  ctx.quadraticCurveTo(cx - bellW * 0.78, cy - bellH * 0.86, cx - bellW * 0.12, cy - bellH * 0.94);
  ctx.stroke();
  ctx.restore();

  // Sweet face near the accessory eye anchor
  ctx.strokeStyle = 'rgba(20, 30, 42, 0.42)';
  ctx.lineWidth = Math.max(1.1, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(r * 0.12, r * -0.14, r * 0.09, 0.25, Math.PI - 0.25);
  ctx.stroke();
  drawEye(ctx, r * 0.28, r * -0.24, r * 0.13, s.eyeColor);
}

function drawNautilus(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  phase: number
): void {
  const sx = -r * 0.08;
  const sy = -r * 0.08;
  const rx = r * 0.7;
  const ry = r * 0.66;

  // Delicate front tentacles peeking from the aperture
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const ty = r * (0.2 + t * 0.22);
    const swirl = phase * 1.4 + i * 0.9;
    const len = r * (0.42 + (i % 2) * 0.1);
    ctx.strokeStyle = i % 2 === 0 ? s.finColor : s.bellyColor;
    ctx.lineWidth = Math.max(2, r * 0.095);
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.moveTo(r * 0.6, ty - r * 0.02);
    ctx.quadraticCurveTo(
      r * 0.6 + len * 0.6,
      ty + Math.sin(swirl) * r * 0.1,
      r * 0.6 + len,
      ty + r * 0.12 + Math.cos(swirl) * r * 0.07
    );
    ctx.stroke();
    // Tiny sucker dot
    ctx.fillStyle = s.patternColor;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.arc(r * 0.6 + len * 0.7, ty + r * 0.07, Math.max(1, r * 0.032), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Spiral chambered pearl shell
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx, ry, -0.08, 0, Math.PI * 2);
  const sg = ctx.createRadialGradient(sx - rx * 0.35, sy - ry * 0.35, r * 0.06, sx, sy, rx);
  sg.addColorStop(0, s.bellyColor);
  sg.addColorStop(0.42, s.bodyColor);
  sg.addColorStop(1, s.finColor);
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.strokeStyle = s.finColor;
  ctx.lineWidth = Math.max(1.8, r * 0.075);
  ctx.stroke();
  ctx.clip();

  // Chamber suture lines
  ctx.strokeStyle = s.patternColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = Math.max(1.3, r * 0.05);
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 0.95 + i * ((Math.PI * 1.75) / 8);
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a) * rx * 0.32, sy + Math.sin(a) * ry * 0.32);
    ctx.quadraticCurveTo(
      sx + Math.cos(a + 0.28) * rx * 0.64,
      sy + Math.sin(a + 0.28) * ry * 0.64,
      sx + Math.cos(a + 0.46) * rx * 0.97,
      sy + Math.sin(a + 0.46) * ry * 0.97
    );
    ctx.stroke();
  }
  // Bold outer spiral growth line
  ctx.strokeStyle = s.patternColor;
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = Math.max(2, r * 0.09);
  ctx.beginPath();
  const turns = 2.1;
  const steps = 46;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = -Math.PI * 0.2 + t * Math.PI * 2 * turns;
    const rad = r * (0.06 + t * 0.46);
    const px = sx + Math.cos(ang) * rad;
    const py = sy + Math.sin(ang) * rad * 0.94;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  drawGloss(ctx, rx, ry);
  ctx.restore();

  // Leathery hood + cute peeking face
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(r * 0.44, r * 0.18, r * 0.31, r * 0.27, -0.14, 0, Math.PI * 2);
  ctx.fillStyle = s.bodyColor;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(r * 0.4, r * 0.04, r * 0.26, r * 0.11, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(20, 30, 42, 0.45)';
  ctx.lineWidth = Math.max(1.2, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(r * 0.58, r * 0.26, r * 0.085, 0.25 + Math.sin(flutter) * 0.15, Math.PI - 0.3);
  ctx.stroke();
  drawEye(ctx, r * 0.46, r * 0.12, r * 0.13, s.eyeColor);
  // Gentle drift tilt from wag
  void wag;
}

function drawEel(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  phase: number
): void {
  const segs = 18;
  const top: Array<[number, number]> = [];
  const bot: Array<[number, number]> = [];
  const mid: Array<[number, number, number]> = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = r * (0.7 - t * 1.86);
    const y = Math.sin(phase * 1.5 - t * 5.4) * r * (t * 0.28 + 0.02) - t * r * 0.03;
    const h = r * (0.27 * (1 - t * 0.84) + 0.045);
    mid.push([x, y, h]);
    top.push([x, y - h]);
    bot.push([x, y + h]);
  }

  // Flowing dorsal crest along the top ridge
  ctx.save();
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.82;
  ctx.beginPath();
  ctx.moveTo(top[0][0], top[0][1] + r * 0.04);
  for (let i = 2; i < top.length - 1; i += 2) {
    const [x, y] = top[i];
    const t = i / segs;
    const flare = r * (0.2 + 0.06 * Math.sin(phase * 1.4 - t * 6));
    ctx.quadraticCurveTo(x + r * 0.07, y - flare, x - r * 0.1, y + r * 0.02);
  }
  ctx.lineTo(top[top.length - 1][0], top[top.length - 1][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Sinuous undulating ribbon body
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(top[0][0], top[0][1]);
  for (let i = 1; i < top.length; i++) ctx.lineTo(top[i][0], top[i][1]);
  for (let i = bot.length - 1; i >= 0; i--) ctx.lineTo(bot[i][0], bot[i][1]);
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, -r * 0.42, 0, r * 0.36);
  bg.addColorStop(0, s.bodyColor);
  bg.addColorStop(0.68, s.bodyColor);
  bg.addColorStop(1, s.bellyColor);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Soft belly ribbon
  ctx.strokeStyle = s.bellyColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = Math.max(2, r * 0.1);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < mid.length; i++) {
    const [x, y, h] = mid[i];
    if (i === 0) ctx.moveTo(x, y + h * 0.62);
    else ctx.lineTo(x, y + h * 0.62);
  }
  ctx.stroke();
  // Pattern flecks along the flank
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = s.patternColor;
  for (let i = 2; i < mid.length - 1; i += 3) {
    const [x, y, h] = mid[i];
    ctx.beginPath();
    ctx.ellipse(x, y - h * 0.2, r * 0.075, h * 0.55, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();

  // Small fluttering pectoral fin
  ctx.save();
  ctx.translate(r * 0.44, r * 0.02);
  ctx.rotate(0.5 + Math.sin(phase * 1.6) * 0.22);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.ellipse(-r * 0.12, r * 0.04, r * 0.18, r * 0.08, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Expressive head + lighter jaw
  const headY = -r * 0.04;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(r * 0.78, headY, r * 0.4, r * 0.28, 0.06, 0, Math.PI * 2);
  ctx.fillStyle = s.bodyColor;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(r * 0.88, headY + r * 0.1, r * 0.26, r * 0.12, 0.1, 0, Math.PI * 2);
  ctx.fillStyle = s.bellyColor;
  ctx.globalAlpha = 0.8;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(15, 25, 35, 0.5)';
  ctx.lineWidth = Math.max(1.2, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r * 0.98, headY + r * 0.1);
  ctx.quadraticCurveTo(r * 1.06, headY + r * 0.16, r * 1.12, headY + r * 0.07);
  ctx.stroke();
  drawEye(ctx, r * 0.93, headY - r * 0.08, r * 0.12, s.eyeColor);
}

function drawLionfish(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  happy: number
): void {
  const bodyCx = r * 0.16;
  const bodyCy = r * 0.04;
  const bodyRx = r * 0.62;
  const bodyRy = r * 0.43;
  const flare = 0.16 + happy * 0.5;

  // Tail fan
  ctx.save();
  ctx.translate(-r * 0.42, r * 0.02);
  ctx.rotate(wag * 0.9);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.16);
  ctx.quadraticCurveTo(-r * 0.34, -r * 0.52, -r * 0.62, -r * 0.36 - happy * r * 0.06);
  ctx.quadraticCurveTo(-r * 0.46, 0, -r * 0.62, r * 0.36 + happy * r * 0.06);
  ctx.quadraticCurveTo(-r * 0.34, r * 0.52, 0, r * 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = s.patternColor;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = Math.max(1, r * 0.045);
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.06, i * r * 0.06);
    ctx.lineTo(-r * 0.52, i * r * 0.3);
    ctx.stroke();
  }
  ctx.restore();

  // Fanned ornamental feather spines (flare wider when happy)
  const spineCount = 7;
  for (let i = 0; i < spineCount; i++) {
    const t = i / (spineCount - 1);
    const ang = -Math.PI * (0.92 - t * 0.84) + (t - 0.5) * flare * 0.9 - happy * 0.05;
    const len = r * (0.7 + Math.sin(t * Math.PI) * 0.32 + happy * 0.14);
    const bx = bodyCx + (t - 0.5) * r * 0.86;
    const by = bodyCy - r * 0.24 - Math.sin(t * Math.PI) * r * 0.1;
    const tipX = bx + Math.cos(ang) * len;
    const tipY = by + Math.sin(ang) * len;
    ctx.save();
    ctx.strokeStyle = s.finColor;
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = Math.max(2, r * 0.085);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(
      bx + Math.cos(ang - 0.25) * len * 0.55,
      by + Math.sin(ang - 0.25) * len * 0.55,
      tipX,
      tipY
    );
    ctx.stroke();
    // Feather membrane near the spine tip
    ctx.fillStyle = s.finColor;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(
      bx + Math.cos(ang) * len * 0.8,
      by + Math.sin(ang) * len * 0.8,
      r * 0.15,
      r * 0.07,
      ang + Math.PI / 2,
      0,
      Math.PI * 2
    );
    ctx.fill();
    // Pattern bands along the spine
    ctx.fillStyle = s.patternColor;
    ctx.globalAlpha = 0.78;
    for (let b = 1; b <= 2; b++) {
      const f = b * 0.3 + 0.16;
      ctx.beginPath();
      ctx.arc(
        bx + Math.cos(ang) * len * f,
        by + Math.sin(ang) * len * f,
        Math.max(1.2, r * 0.05),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  }

  // Pectoral feather fan (lower)
  ctx.save();
  ctx.translate(r * 0.14, r * 0.24);
  ctx.rotate(flutter * 0.5);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.82;
  for (let i = 0; i < 4; i++) {
    const a = 0.3 + i * 0.26 + happy * 0.07;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r * 0.28, Math.sin(a) * r * 0.24, r * 0.32, r * 0.075, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Bold striped body
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(bodyCx, bodyCy, bodyRx, bodyRy, -0.02, 0, Math.PI * 2);
  ctx.fillStyle = makeBodyGrad(ctx, s, r);
  ctx.fill();
  ctx.clip();
  applyPattern(ctx, s, bodyRx, bodyRy);
  ctx.strokeStyle = s.patternColor;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = Math.max(2.2, r * 0.1);
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    const bx = bodyCx + i * bodyRx * 0.48;
    ctx.beginPath();
    ctx.moveTo(bx - r * 0.04, bodyCy - bodyRy);
    ctx.quadraticCurveTo(bx + r * 0.14, bodyCy, bx - r * 0.04, bodyCy + bodyRy);
    ctx.stroke();
  }
  drawGloss(ctx, bodyRx, bodyRy);
  ctx.restore();

  // Cheek fin + cute mouth + eye near anchor
  ctx.strokeStyle = 'rgba(20, 30, 42, 0.45)';
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(r * 0.66, r * 0.12, r * 0.1, 0.35, 2.3);
  ctx.stroke();
  drawEye(ctx, r * 0.62, r * -0.08, r * 0.13, s.eyeColor);
}

function drawKoi(
  ctx: CanvasRenderingContext2D,
  s: FishSpecies,
  r: number,
  wag: number,
  flutter: number,
  phase: number
): void {
  const sway = wag * r * 0.34;
  const bodyLift = Math.sin(phase * 1.2) * r * 0.03;

  // Trailing forked flowing tail fins
  ctx.save();
  ctx.translate(-r * 0.62, bodyLift);
  ctx.rotate(wag * 0.5);
  const tg = ctx.createLinearGradient(0, 0, -r * 0.72, 0);
  tg.addColorStop(0, s.finColor);
  tg.addColorStop(1, 'rgba(255,255,255,0.18)');
  ctx.fillStyle = tg;
  ctx.globalAlpha = 0.92;
  // Upper lobe
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.16);
  ctx.bezierCurveTo(-r * 0.28, -r * 0.3, -r * 0.48, -r * 0.42 + sway, -r * 0.7, -r * 0.28 + sway);
  ctx.bezierCurveTo(-r * 0.48, -r * 0.08 + sway * 0.6, -r * 0.28, r * 0.02, 0, r * 0.04);
  ctx.closePath();
  ctx.fill();
  // Lower lobe
  ctx.beginPath();
  ctx.moveTo(0, r * 0.02);
  ctx.bezierCurveTo(-r * 0.28, r * 0.26, -r * 0.44, r * 0.46 + sway, -r * 0.66, r * 0.34 + sway);
  ctx.bezierCurveTo(-r * 0.46, r * 0.12 + sway * 0.6, -r * 0.28, -r * 0.02, 0, -r * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = s.patternColor;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = Math.max(1, r * 0.045);
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.08, i * r * 0.05);
    ctx.quadraticCurveTo(-r * 0.34, i * r * 0.16 + sway * 0.3, -r * 0.56, i * r * 0.24 + sway);
    ctx.stroke();
  }
  ctx.restore();

  // Flowing dorsal fin
  ctx.save();
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(r * 0.26, -r * 0.42 + bodyLift);
  ctx.bezierCurveTo(r * 0.05, -r * 0.78 + bodyLift, -r * 0.34, -r * 0.72 + bodyLift, -r * 0.6, -r * 0.34 + bodyLift + sway * 0.25);
  ctx.quadraticCurveTo(-r * 0.24, -r * 0.4 + bodyLift, r * 0.26, -r * 0.42 + bodyLift);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Plump curved carp body
  ctx.save();
  ctx.translate(0, bodyLift);
  ctx.beginPath();
  ctx.moveTo(r * 0.94, r * 0.02);
  ctx.bezierCurveTo(r * 0.78, -r * 0.5, r * 0.18, -r * 0.62, -r * 0.28, -r * 0.42);
  ctx.bezierCurveTo(-r * 0.6, -r * 0.28, -r * 0.74, -r * 0.06, -r * 0.72, r * 0.05);
  ctx.bezierCurveTo(-r * 0.6, r * 0.36, -r * 0.16, r * 0.56, r * 0.22, r * 0.46);
  ctx.bezierCurveTo(r * 0.62, r * 0.36, r * 0.9, r * 0.24, r * 0.94, r * 0.02);
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, -r * 0.56, 0, r * 0.56);
  bg.addColorStop(0, s.bodyColor);
  bg.addColorStop(0.64, s.bodyColor);
  bg.addColorStop(1, s.bellyColor);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Calico / gold patches
  ctx.fillStyle = s.patternColor;
  ctx.globalAlpha = 0.78;
  const patches: Array<[number, number, number, number]> = [
    [-0.36, -0.2, 0.22, 0.16],
    [0.08, 0.1, 0.19, 0.15],
    [0.38, -0.24, 0.14, 0.11],
    [-0.1, -0.34, 0.12, 0.08]
  ];
  for (const [px, py, prx, pry] of patches) {
    ctx.beginPath();
    ctx.ellipse(r * px, r * py, r * prx, r * pry, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.ellipse(r * 0.52, r * 0.16, r * 0.14, r * 0.1, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-r * 0.2, r * 0.22, r * 0.12, r * 0.08, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  drawGloss(ctx, r * 0.82, r * 0.5);
  ctx.restore();
  ctx.restore();

  // Fluttering pectoral fin
  ctx.save();
  ctx.translate(r * 0.26, r * 0.26 + bodyLift);
  ctx.rotate(0.25 + flutter * 1.1);
  ctx.fillStyle = s.finColor;
  ctx.globalAlpha = 0.82;
  ctx.beginPath();
  ctx.ellipse(-r * 0.2, r * 0.08, r * 0.3, r * 0.13, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Flowing barbels (whiskers)
  ctx.save();
  ctx.strokeStyle = s.finColor;
  ctx.lineWidth = Math.max(1.4, r * 0.06);
  ctx.lineCap = 'round';
  const barb = Math.sin(phase * 1.4) * r * 0.06;
  ctx.beginPath();
  ctx.moveTo(r * 0.9, r * 0.1 + bodyLift);
  ctx.quadraticCurveTo(r * 1.08, r * 0.22 + bodyLift, r * 1.02 + barb, r * 0.42 + bodyLift);
  ctx.moveTo(r * 0.84, r * 0.13 + bodyLift);
  ctx.quadraticCurveTo(r * 0.96, r * 0.3 + bodyLift, r * 0.86 + barb * 0.8, r * 0.44 + bodyLift);
  ctx.stroke();
  ctx.restore();

  // Sweet koi mouth + eye near anchor
  ctx.strokeStyle = 'rgba(20, 30, 42, 0.42)';
  ctx.lineWidth = Math.max(1.1, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(r * 0.82, r * 0.08 + bodyLift, r * 0.09, 0.3, 2.2);
  ctx.stroke();
  drawEye(ctx, r * 0.73, r * -0.12 + bodyLift, r * 0.14, s.eyeColor);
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
    const baseScale = (() => {
      switch (species.shape) {
        case 'betta':
        case 'dragon':
          return 1.0;
        case 'octopus':
          return 0.92;
        case 'turtle':
          return 0.98;
        case 'jellyfish':
          return 0.82;
        case 'nautilus':
          return 1.0;
        case 'eel':
          return 0.78;
        case 'lionfish':
          return 0.72;
        case 'koi':
          return 0.86;
        default:
          return 1.18;
      }
    })();
    const centerX = (() => {
      switch (species.shape) {
        case 'betta':
        case 'dragon':
          return 72;
        case 'turtle':
          return 60;
        case 'octopus':
          return 70;
        case 'jellyfish':
        case 'nautilus':
        case 'lionfish':
          return 64;
        case 'eel':
          return 67;
        case 'koi':
          return 63;
        default:
          return 66;
      }
    })();
    const centerY = (() => {
      switch (species.shape) {
        case 'octopus':
          return 40;
        case 'turtle':
          return 46;
        case 'jellyfish':
          return 42;
        case 'lionfish':
          return 52;
        default:
          return 48;
      }
    })();
    // Normalize giant named rares (baseSize up to 118) so they fit inside 128x96 with room for accessories.
    const fit = Math.min(1, 28 / Math.max(1, species.baseSize));
    drawFish(ctx, getDyedSpecies(species, dyeId, morphId), {
      x: centerX,
      y: centerY,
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
