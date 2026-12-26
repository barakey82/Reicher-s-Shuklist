import { DEFAULT_COLOR } from '../../shared/car-schema.mjs';

const MAX_WIDTH = 1024;
const MAX_HEIGHT = 1366;
const QUALITY = 0.8;

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be opened'));
    img.src = url;
  });
}

export function canvasToJpeg(canvas: HTMLCanvasElement, quality = QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image could not be saved'))), 'image/jpeg', quality),
  );
}

/**
 * Shrinks a phone photo to at most 1024 px wide. Redrawing it also applies the
 * camera rotation and drops metadata such as GPS location.
 */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_WIDTH / img.naturalWidth, MAX_HEIGHT / img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // transparent PNGs would otherwise turn black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await canvasToJpeg(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(data: string, type: string): Blob {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Best guess at the paint colour: the strongest vivid colour near the middle. */
export async function guessColor(photo: Blob): Promise<string> {
  try {
    const img = await loadImage(blobUrl(photo));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    ctx.drawImage(img, w * 0.2, h * 0.25, w * 0.6, h * 0.5, 0, 0, 48, 48);
    const { data } = ctx.getImageData(0, 0, 48, 48);
    const buckets = Array.from({ length: 24 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const max = Math.max(r, g, b);
      const chroma = max - Math.min(r, g, b);
      if (chroma < 50) continue;
      const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
      const bucket = buckets[Math.floor(hue * 4) % 24];
      bucket.weight += chroma;
      bucket.r += r * chroma;
      bucket.g += g * chroma;
      bucket.b += b * chroma;
    }
    const top = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
    if (top.weight < 4000) return '#c9ced8'; // nothing colourful: probably silver
    return `#${[top.r, top.g, top.b].map((c) => Math.round(c / top.weight).toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return DEFAULT_COLOR;
  }
}

/** The studio picture of the 3D car; the raw photo only until there is one. */
export const carImage = (car: { picture: Blob | null; photo: Blob }) => blobUrl(car.picture ?? car.photo);

const urls = new WeakMap<Blob, string>();

/** One stable object URL per blob, for as long as the app is open. */
export function blobUrl(blob: Blob): string {
  let url = urls.get(blob);
  if (!url) {
    url = URL.createObjectURL(blob);
    urls.set(blob, url);
  }
  return url;
}

/** Same hue, but always bright enough to glow (black cars get a cool white). */
export function glowColor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.12) return '#cfdcff';
  const scale = (c: number) => {
    const vivid = (c - min) / (max - min); // full saturation, full value
    return Math.round((0.12 + 0.88 * (0.75 * vivid + 0.25 * (c / max))) * 255);
  };
  return `#${[r, g, b].map((c) => Math.min(255, scale(c)).toString(16).padStart(2, '0')).join('')}`;
}
