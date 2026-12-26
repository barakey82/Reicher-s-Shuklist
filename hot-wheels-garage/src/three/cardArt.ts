import { blobUrl, glowColor, loadImage } from '../lib/images';
import { RARITY_COLORS, type Car } from '../lib/types';

export const CARD_W = 2;
export const CARD_H = 2.3;
const W = 640;
const H = 736;
const DISPLAY = '"Racing Sans One"';
const BODY = '"Barlow Semi Condensed"';

let fonts: Promise<unknown> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all([document.fonts.load(`40px ${DISPLAY}`), document.fonts.load(`600 24px ${BODY}`)]).catch(() => null));

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

/** Draws the display card: the kid's own photo on top, a name plaque below. */
export async function drawCard(car: Car, scale: number): Promise<HTMLCanvasElement> {
  const [img] = await Promise.all([loadImage(blobUrl(car.photo)), loadFonts()]);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  const glow = glowColor(car.colorHex);

  ctx.fillStyle = '#10141d';
  ctx.fillRect(0, 0, W, H);

  // Photo, cropped to fill
  const box = { x: 20, y: 20, w: W - 40, h: 470 };
  const fit = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
  const sw = box.w / fit;
  const sh = box.h / fit;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 18);
  ctx.clip();
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, box.x, box.y, box.w, box.h);
  ctx.restore();

  // Plaque
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.moveTo(20, 510);
  ctx.lineTo(W - 20, 510);
  ctx.lineTo(W - 20, 518);
  ctx.lineTo(20, 518);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  let size = 66;
  let lines: string[] = [];
  for (; size > 26; size -= 4) {
    ctx.font = `${size}px ${DISPLAY}`;
    lines = wrap(ctx, car.name, W - 70);
    if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= W - 60) && lines.length * size <= 124) break;
  }
  const top = 588 - ((lines.length - 1) * size * 1.02) / 2;
  lines.slice(0, 3).forEach((l, i) => ctx.fillText(l, W / 2, top + i * size * 1.02, W - 50));

  const info = [car.year, car.rarity].filter(Boolean).join('   ');
  ctx.font = `600 34px ${BODY}`;
  ctx.fillStyle = RARITY_COLORS[car.rarity];
  ctx.fillText(info, W / 2, 688, W - 60);

  ctx.strokeStyle = glow;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, W - 8, H - 8);
  return canvas;
}
