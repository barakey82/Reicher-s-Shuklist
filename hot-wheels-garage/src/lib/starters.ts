import { canvasToJpeg, loadImage } from './images';
import type { Car } from './types';

const W = 1024;
const H = 768;
const GROUND = 560;

function wheel(cx: number, r: number, rim = '#d9dee8') {
  const cy = GROUND - r;
  const spokes = [0, 72, 144, 216, 288]
    .map((a) => `<rect x="${cx - r * 0.09}" y="${cy - r * 0.58}" width="${r * 0.18}" height="${r * 0.58}" rx="4" fill="${rim}" transform="rotate(${a} ${cx} ${cy})"/>`)
    .join('');
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#14161b"/>
    <circle cx="${cx}" cy="${cy}" r="${r * 0.76}" fill="none" stroke="#e5322d" stroke-width="${r * 0.06}"/>
    <circle cx="${cx}" cy="${cy}" r="${r * 0.62}" fill="#2a2f3a" stroke="${rim}" stroke-width="${r * 0.09}"/>
    ${spokes}<circle cx="${cx}" cy="${cy}" r="${r * 0.16}" fill="${rim}"/>`;
}

function scene(color: string, car: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <radialGradient id="bg" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="${color}" stop-opacity=".62"/><stop offset="1" stop-color="#0c1019"/></radialGradient>
      <linearGradient id="paint" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>
      <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfe3ff"/><stop offset="1" stop-color="#1c3148"/></linearGradient>
      <linearGradient id="chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#8e98a8"/><stop offset=".55" stop-color="#4a5261"/><stop offset="1" stop-color="#cfd6e2"/></linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="#0c1019"/><rect width="${W}" height="${H}" fill="url(#bg)"/>
    <rect y="${GROUND - 6}" width="${W}" height="${H - GROUND + 6}" fill="#ff6a13"/>
    <rect y="${GROUND - 6}" width="${W}" height="14" fill="#ff9a4d"/><rect y="${GROUND + 70}" width="${W}" height="16" fill="#c94a05"/><rect y="${GROUND + 86}" width="${W}" height="140" fill="#0c1019"/>
    <ellipse cx="512" cy="${GROUND + 8}" rx="400" ry="15" fill="#000" opacity=".45"/>
    ${car}</svg>`;
}

/** Body shape painted in the car's colour with light and shade on top. */
const paint = (d: string, color: string) => `<path d="${d}" fill="${color}"/><path d="${d}" fill="url(#paint)"/>`;

const engine = (x: number, y: number) => `
  <rect x="${x}" y="${y}" width="92" height="52" rx="6" fill="url(#chrome)"/>
  <rect x="${x + 8}" y="${y - 34}" width="76" height="36" rx="5" fill="#2a2f3a"/>
  ${[0, 1, 2, 3].map((i) => `<rect x="${x + 11 + i * 19}" y="${y - 58}" width="13" height="28" rx="3" fill="url(#chrome)"/>`).join('')}
  ${[0, 1, 2, 3].map((i) => `<path d="M${x + 12 + i * 21} ${y + 22} q-4 34 20 48" stroke="#d9dee8" stroke-width="9" fill="none"/>`).join('')}`;

const TWIN_MILL = scene('#2fae4a', `
  ${engine(268, 402)}${engine(392, 396)}
  ${paint('M96 520 L104 486 Q250 452 500 448 L560 392 Q640 338 740 352 Q840 366 912 432 L934 470 L930 526 L820 536 L250 536 Z', '#2fae4a')}
  <path d="M530 446 L586 392 Q650 356 716 364 L738 440 Z" fill="url(#glass)"/>
  <path d="M112 500 L500 474 L930 482" stroke="#fff" stroke-opacity=".55" stroke-width="5" fill="none"/>
  <path d="M880 404 L956 372 L962 386 L904 430 Z" fill="#1d7a33"/>
  ${wheel(214, 66)}${wheel(792, 82)}`);

const BONE_SHAKER = scene('#f0451f', `
  <rect x="200" y="486" width="640" height="26" rx="8" fill="#2a2f3a"/>
  ${engine(318, 398)}
  <path d="M226 392 Q214 372 238 362 L282 360 Q304 366 298 392 L292 486 L232 486 Z" fill="url(#chrome)"/>
  <circle cx="250" cy="410" r="12" fill="#14161b"/><circle cx="277" cy="410" r="12" fill="#14161b"/><path d="M263 424 l-6 14 h12 z" fill="#14161b"/>
  <path d="M242 452 h42 M252 445 v22 M263 445 v22 M274 445 v22" stroke="#14161b" stroke-width="4"/>
  ${paint('M446 506 L446 392 L492 296 Q500 284 520 284 L690 284 Q712 284 716 300 L728 388 L858 400 Q874 404 872 424 L864 506 Z', '#f0451f')}
  <path d="M478 386 L514 310 H574 V386 Z M592 386 V310 H690 L700 386 Z" fill="url(#glass)"/>
  <path d="M452 494 Q520 424 560 474 Q590 420 640 470 Q690 428 740 484 Q700 470 664 494 Q620 470 590 496 Q540 478 508 498 Z" fill="#ffcf33"/>
  ${wheel(266, 64)}${wheel(780, 94)}`);

const camaro = (color: string, stripe: string) => `
  ${paint('M88 474 Q92 428 132 416 L352 392 L456 316 Q476 302 508 302 L650 304 Q684 306 712 328 L784 388 L906 400 Q934 406 936 440 L938 500 Q936 522 914 524 L112 524 Q88 520 88 474 Z', color)}
  <path d="M390 392 L474 330 Q484 323 502 323 L618 323 L632 394 Z M634 323 Q664 324 684 342 L704 362 L650 392 Z" fill="url(#glass)"/>
  <path d="M94 452 L380 428 L936 434" stroke="${stripe}" stroke-width="12" fill="none"/>
  <path d="M212 408 L298 384 L312 397 Z" fill="${stripe}"/>
  <rect x="86" y="486" width="52" height="16" rx="8" fill="url(#chrome)"/><rect x="896" y="484" width="50" height="16" rx="8" fill="url(#chrome)"/>
  <circle cx="112" cy="450" r="15" fill="#fff6cf"/><rect x="914" y="430" width="20" height="26" rx="4" fill="#ff2d2d"/>
  <path d="M640 402 V508 M592 420 h28" stroke="#000" stroke-opacity=".4" stroke-width="5"/>
  ${wheel(250, 70)}${wheel(766, 74)}`;

async function rasterise(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.getContext('2d')!.drawImage(await loadImage(url), 0, 0, W, H);
    return await canvasToJpeg(canvas, 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Artwork for cars added by hand without a photo. */
export const placeholderArt = (color: string) => rasterise(scene(color, camaro(color, '#ffffff')));

export async function makeStarterCars(): Promise<Car[]> {
  const base = { basePhoto: null, photoKind: 'drawn' as const, picture: null, model: null, hasVideo: false, isStarter: true, updatedAt: 1 };
  return [
    {
      ...base,
      id: 'starter-twin-mill',
      createdAt: 1,
      name: 'Twin Mill',
      year: '1969',
      series: 'Hot Wheels Original',
      rarity: 'Mainline',
      colorHex: '#2fae4a',
      accentHex: '#d9dde4',
      bodyType: 'hotrod',
      funFact: 'One engine was not enough, so this one has two! In 2001 a real, full-size Twin Mill that actually drives was built.',
      stats: { speed: 94, style: 96, stunt: 78 },
      aiVideoPrompt: 'Cinematic low-angle shot of a metallic green Twin Mill with two chrome engines in its hood, launching off a glowing orange track loop at night, neon reflections, slow motion sparks.',
      photo: await rasterise(TWIN_MILL),
    },
    {
      ...base,
      id: 'starter-bone-shaker',
      createdAt: 2,
      name: 'Bone Shaker',
      year: '2006',
      series: 'First Editions',
      rarity: 'Mainline',
      colorHex: '#f0451f',
      accentHex: '#ffcf33',
      bodyType: 'hotrod',
      funFact: 'That grille is a giant metal skull! Designer Larry Wood dreamed up this wild hot rod, and a life-size one was built too.',
      stats: { speed: 86, style: 99, stunt: 90 },
      aiVideoPrompt: 'Cinematic tracking shot of a red-orange Bone Shaker hot rod with a chrome skull grille and yellow flames, thundering through a dark desert canyon at sunset, dust and embers flying.',
      photo: await rasterise(BONE_SHAKER),
    },
    {
      ...base,
      id: 'starter-custom-camaro',
      createdAt: 3,
      name: 'Custom Camaro',
      year: '1968',
      series: 'Original Sweet 16',
      rarity: 'Mainline',
      colorHex: '#1f6bff',
      accentHex: '#ffffff',
      bodyType: 'muscle',
      funFact: 'This is one of the very first 16 Hot Wheels cars ever made, way back in 1968. Collectors call them the Sweet 16!',
      stats: { speed: 91, style: 93, stunt: 72 },
      aiVideoPrompt: 'Cinematic close-up of a bright blue 1960s Custom Camaro with a white racing stripe and redline wheels, burning rubber on a wet neon-lit city street, camera sweeping around it.',
      photo: await rasterise(scene('#1f6bff', camaro('#1f6bff', '#ffffff'))),
    },
  ];
}
