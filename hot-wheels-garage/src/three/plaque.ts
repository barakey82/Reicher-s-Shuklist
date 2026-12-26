import { glowColor } from '../lib/images';
import { RARITY_COLORS, type Car } from '../lib/types';

export const PLAQUE_W = 1.7;
export const PLAQUE_H = 0.36;
const W = 680;
const H = 144;
const DISPLAY = '"Racing Sans One"';
const BODY = '"Barlow Semi Condensed"';

let fonts: Promise<unknown> | null = null;

/** The little name plate on the front of a stand. */
export async function drawPlaque(car: Car): Promise<HTMLCanvasElement> {
  await (fonts ??= Promise.all([document.fonts.load(`40px ${DISPLAY}`), document.fonts.load(`600 24px ${BODY}`)]).catch(() => null));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  c.beginPath();
  c.roundRect(3, 3, W - 6, H - 6, 16);
  c.fillStyle = '#10141d';
  c.fill();
  c.strokeStyle = glowColor(car.colorHex);
  c.lineWidth = 6;
  c.stroke();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#ffffff';
  let size = 62;
  do c.font = `${(size -= 4)}px ${DISPLAY}`;
  while (size > 34 && c.measureText(car.name).width > W - 50);
  c.fillText(car.name, W / 2, 56, W - 50);
  c.font = `600 34px ${BODY}`;
  c.fillStyle = RARITY_COLORS[car.rarity];
  c.fillText([car.year, car.rarity].filter(Boolean).join('   '), W / 2, 108, W - 50);
  return canvas;
}
