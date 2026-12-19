import type { PhotoFrameId } from '../types';

export interface PhotoFrameDef {
  id: PhotoFrameId;
  name: string;
  padX: number;
  padTop: number;
  padBottom: number;
  accent: string;
  bg: string;
}

export const PHOTO_FRAMES: PhotoFrameDef[] = [
  { id: 'none', name: 'Clean', padX: 0, padTop: 0, padBottom: 0, accent: '#55e6e0', bg: 'transparent' },
  { id: 'polaroid', name: 'Postcard', padX: 0.055, padTop: 0.055, padBottom: 0.17, accent: '#2a5f7a', bg: '#f7f3ea' },
  { id: 'reef_gold', name: 'Gilded', padX: 0.05, padTop: 0.05, padBottom: 0.13, accent: '#ffd466', bg: '#082438' },
  { id: 'deep_glass', name: 'Glass', padX: 0.045, padTop: 0.045, padBottom: 0.125, accent: '#9cf7ff', bg: '#0b324a' }
];

export const PHOTO_FRAME_MAP: Record<PhotoFrameId, PhotoFrameDef> = {
  none: PHOTO_FRAMES[0],
  polaroid: PHOTO_FRAMES[1],
  reef_gold: PHOTO_FRAMES[2],
  deep_glass: PHOTO_FRAMES[3]
};

export function isPhotoFrameId(v: unknown): v is PhotoFrameId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PHOTO_FRAME_MAP, v);
}

export function getPhotoFrameDef(id: PhotoFrameId): PhotoFrameDef {
  return PHOTO_FRAME_MAP[id] ?? PHOTO_FRAME_MAP.none;
}

export interface PhotoStampInfo {
  wingName: string;
  themeName: string;
  fishCount: number;
  anglerLevel: number;
  titleName?: string | null;
  dateLabel: string;
}

export interface PhotoStudioOptions {
  frame: PhotoFrameId;
  showStamp: boolean;
}

export function formatPhotoCaption(stamp: PhotoStampInfo): { primary: string; secondary: string } {
  return {
    primary: `${stamp.wingName} · ${stamp.themeName}`,
    secondary: `${stamp.fishCount} fish · Lv ${stamp.anglerLevel}${stamp.titleName ? ` · ${stamp.titleName}` : ''} · ${stamp.dateLabel}`
  };
}

export function getPhotoLayoutMetrics(
  srcW: number,
  srcH: number,
  frame: PhotoFrameId
): { outW: number; outH: number; imgX: number; imgY: number; imgW: number; imgH: number } {
  if (frame === 'none') {
    return { outW: srcW, outH: srcH, imgX: 0, imgY: 0, imgW: srcW, imgH: srcH };
  }
  const def = getPhotoFrameDef(frame);
  const base = Math.min(srcW, srcH);
  const imgX = Math.round(def.padX * base);
  const imgY = Math.round(def.padTop * base);
  const bottom = Math.round(def.padBottom * base);
  return {
    outW: srcW + imgX * 2,
    outH: srcH + imgY + bottom,
    imgX,
    imgY,
    imgW: srcW,
    imgH: srcH
  };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

export function composeTankPhoto(
  sourceCanvas: HTMLCanvasElement,
  options: PhotoStudioOptions,
  stamp: PhotoStampInfo
): HTMLCanvasElement {
  if (!sourceCanvas || sourceCanvas.width <= 0 || sourceCanvas.height <= 0) return sourceCanvas;
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const def = getPhotoFrameDef(options.frame);
  const frame = def.id;
  const m = getPhotoLayoutMetrics(srcW, srcH, frame);
  const out = document.createElement('canvas');
  out.width = m.outW;
  out.height = m.outH;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;
  const base = Math.min(srcW, srcH);
  const u = base / 390; // unit scale relative to a ~390px-wide tank
  const caption = formatPhotoCaption(stamp);
  ctx.textBaseline = 'middle';

  if (frame === 'none') {
    ctx.drawImage(sourceCanvas, 0, 0);
    if (options.showStamp) {
      const pad = 14 * u;
      const ph = 46 * u;
      ctx.font = `700 ${13 * u}px ${FONT}`;
      const maxW = srcW - pad * 2 - 90 * u;
      const primary = fitText(ctx, caption.primary, maxW - 24 * u);
      const pw1 = ctx.measureText(primary).width;
      ctx.font = `500 ${10.5 * u}px ${FONT}`;
      const secondary = fitText(ctx, caption.secondary, maxW - 24 * u);
      const pw2 = ctx.measureText(secondary).width;
      const pw = Math.min(maxW, Math.max(pw1, pw2) + 24 * u);
      const px = pad;
      const py = srcH - pad - ph;
      ctx.save();
      roundRectPath(ctx, px, py, pw, ph, ph / 2.4);
      const g = ctx.createLinearGradient(px, py, px, py + ph);
      g.addColorStop(0, 'rgba(12, 54, 78, 0.62)');
      g.addColorStop(1, 'rgba(5, 26, 42, 0.72)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(156, 247, 255, 0.45)';
      ctx.lineWidth = Math.max(1, u);
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f2ffff';
      ctx.font = `700 ${13 * u}px ${FONT}`;
      ctx.fillText(primary, px + 12 * u, py + ph * 0.36);
      ctx.fillStyle = 'rgba(207, 245, 250, 0.82)';
      ctx.font = `500 ${10.5 * u}px ${FONT}`;
      ctx.fillText(secondary, px + 12 * u, py + ph * 0.72);
      ctx.restore();
      ctx.save();
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = `italic 600 ${11 * u}px ${FONT}`;
      ctx.shadowColor = 'rgba(0,30,50,0.6)';
      ctx.shadowBlur = 4 * u;
      ctx.fillText('Tideglass', srcW - pad, srcH - pad - 6 * u);
      ctx.restore();
    }
    return out;
  }

  const { imgX, imgY, imgW, imgH, outW, outH } = m;
  const footerTop = imgY + imgH;
  const footerH = outH - footerTop;
  const footerMidY = footerTop + footerH / 2;

  if (frame === 'polaroid') {
    ctx.fillStyle = def.bg;
    ctx.fillRect(0, 0, outW, outH);
    // subtle paper grain-free sheen
    const sheen = ctx.createLinearGradient(0, 0, outW, outH);
    sheen.addColorStop(0, 'rgba(255,255,255,0.35)');
    sheen.addColorStop(1, 'rgba(190,170,130,0.12)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, outW, outH);
    ctx.save();
    ctx.shadowColor = 'rgba(60, 45, 20, 0.35)';
    ctx.shadowBlur = 10 * u;
    ctx.shadowOffsetY = 2 * u;
    ctx.fillStyle = '#000';
    ctx.fillRect(imgX, imgY, imgW, imgH);
    ctx.restore();
    ctx.drawImage(sourceCanvas, imgX, imgY, imgW, imgH);
    ctx.strokeStyle = 'rgba(60,45,20,0.18)';
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeRect(imgX, imgY, imgW, imgH);
    ctx.textAlign = 'center';
    if (options.showStamp) {
      ctx.fillStyle = '#23495e';
      ctx.font = `700 ${16 * u}px ${FONT}`;
      ctx.fillText(fitText(ctx, caption.primary, outW - imgX * 2), outW / 2, footerTop + footerH * 0.27);
      ctx.fillStyle = 'rgba(60, 80, 92, 0.72)';
      ctx.font = `500 ${11.5 * u}px ${FONT}`;
      ctx.fillText(fitText(ctx, caption.secondary, outW - imgX * 2), outW / 2, footerTop + footerH * 0.5);
      ctx.fillStyle = def.accent;
      ctx.font = `800 ${9.5 * u}px ${FONT}`;
      ctx.fillText('TIDEGLASS AQUARIUM', outW / 2, footerTop + footerH * 0.78);
      // tiny seal text variant
      ctx.strokeStyle = 'rgba(42,95,122,0.35)';
      ctx.lineWidth = Math.max(1, u);
      ctx.beginPath();
      ctx.moveTo(outW * 0.35, footerTop + footerH * 0.66);
      ctx.lineTo(outW * 0.65, footerTop + footerH * 0.66);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(42, 95, 122, 0.55)';
      ctx.font = `italic 600 ${13 * u}px ${FONT}`;
      ctx.fillText('Tideglass', outW / 2, footerMidY);
    }
    return out;
  }

  if (frame === 'reef_gold') {
    ctx.fillStyle = def.bg;
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(sourceCanvas, imgX, imgY, imgW, imgH);
    // double gold hairlines
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.strokeStyle = '#ffd466';
    ctx.strokeRect(imgX - 4 * u, imgY - 4 * u, imgW + 8 * u, imgH + 8 * u);
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeStyle = 'rgba(255,212,102,0.45)';
    ctx.strokeRect(imgX - 8 * u, imgY - 8 * u, imgW + 16 * u, imgH + 16 * u);
    // corner pearls
    const pearlR = Math.max(2, 3.2 * u);
    const cx0 = imgX - 8 * u;
    const cy0 = imgY - 8 * u;
    const cx1 = imgX + imgW + 8 * u;
    const cy1 = imgY + imgH + 8 * u;
    for (const [px, py] of [[cx0, cy0], [cx1, cy0], [cx0, cy1], [cx1, cy1]] as const) {
      const pg = ctx.createRadialGradient(px - pearlR * 0.3, py - pearlR * 0.3, 0.5, px, py, pearlR);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.6, '#fff0b8');
      pg.addColorStop(1, '#d9a63c');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, pearlR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    if (options.showStamp) {
      ctx.fillStyle = '#ffe4a0';
      ctx.font = `700 ${14.5 * u}px ${FONT}`;
      ctx.fillText(fitText(ctx, caption.primary, outW - imgX * 2), outW / 2, footerTop + footerH * 0.42);
      ctx.fillStyle = 'rgba(255, 220, 140, 0.72)';
      ctx.font = `500 ${10.5 * u}px ${FONT}`;
      ctx.fillText(fitText(ctx, caption.secondary, outW - imgX * 2), outW / 2, footerTop + footerH * 0.68);
    } else {
      ctx.fillStyle = 'rgba(255, 212, 102, 0.6)';
      ctx.font = `italic 600 ${12 * u}px ${FONT}`;
      ctx.fillText('Tideglass', outW / 2, footerMidY);
    }
    return out;
  }

  // deep_glass
  const bg = ctx.createLinearGradient(0, 0, outW * 0.4, outH);
  bg.addColorStop(0, '#0b324a');
  bg.addColorStop(1, '#061c2c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, outW, outH);
  // frosted sheen
  const frost = ctx.createLinearGradient(0, 0, outW, 0);
  frost.addColorStop(0, 'rgba(156,247,255,0.10)');
  frost.addColorStop(0.5, 'rgba(156,247,255,0.02)');
  frost.addColorStop(1, 'rgba(156,247,255,0.08)');
  ctx.fillStyle = frost;
  ctx.fillRect(0, 0, outW, outH);
  const radius = 18 * u;
  ctx.save();
  roundRectPath(ctx, imgX, imgY, imgW, imgH, radius);
  ctx.clip();
  ctx.drawImage(sourceCanvas, imgX, imgY, imgW, imgH);
  ctx.restore();
  roundRectPath(ctx, imgX, imgY, imgW, imgH, radius);
  ctx.strokeStyle = 'rgba(156,247,255,0.55)';
  ctx.lineWidth = Math.max(1, 1.8 * u);
  ctx.stroke();
  // corner ticks
  ctx.strokeStyle = 'rgba(156,247,255,0.4)';
  ctx.lineWidth = Math.max(1, u);
  const tk = 8 * u;
  const o = 5 * u;
  const tl = [imgX - o, imgY - o];
  const tr = [imgX + imgW + o, imgY - o];
  const bl = [imgX - o, imgY + imgH + o];
  const br = [imgX + imgW + o, imgY + imgH + o];
  ctx.beginPath();
  ctx.moveTo(tl[0], tl[1] + tk); ctx.lineTo(tl[0], tl[1]); ctx.lineTo(tl[0] + tk, tl[1]);
  ctx.moveTo(tr[0] - tk, tr[1]); ctx.lineTo(tr[0], tr[1]); ctx.lineTo(tr[0], tr[1] + tk);
  ctx.moveTo(bl[0], bl[1] - tk); ctx.lineTo(bl[0], bl[1]); ctx.lineTo(bl[0] + tk, bl[1]);
  ctx.moveTo(br[0] - tk, br[1]); ctx.lineTo(br[0], br[1]); ctx.lineTo(br[0], br[1] - tk);
  ctx.stroke();
  ctx.textAlign = 'center';
  if (options.showStamp) {
    const fx = imgX;
    const fw = imgW;
    const fh = footerH * 0.66;
    const fy = footerTop + (footerH - fh) / 2 + 2 * u;
    roundRectPath(ctx, fx, fy, fw, fh, fh / 3);
    ctx.fillStyle = 'rgba(156,247,255,0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(156,247,255,0.28)';
    ctx.lineWidth = Math.max(1, u);
    ctx.stroke();
    ctx.fillStyle = '#e6fdff';
    ctx.font = `700 ${14 * u}px ${FONT}`;
    ctx.fillText(fitText(ctx, caption.primary, fw - 20 * u), outW / 2, fy + fh * 0.36);
    ctx.fillStyle = 'rgba(190, 240, 248, 0.78)';
    ctx.font = `500 ${10.5 * u}px ${FONT}`;
    ctx.fillText(fitText(ctx, caption.secondary, fw - 20 * u), outW / 2, fy + fh * 0.7);
  } else {
    ctx.fillStyle = 'rgba(156, 247, 255, 0.55)';
    ctx.font = `italic 600 ${12 * u}px ${FONT}`;
    ctx.fillText('Tideglass', outW / 2, footerMidY);
  }
  return out;
}
