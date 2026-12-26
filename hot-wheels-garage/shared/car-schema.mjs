// Shared by the browser app and the Netlify function, so AI answers, manual
// entries and imported backups are all cleaned by exactly the same rules.

export const RARITIES = /** @type {const} */ ([
  'Mainline',
  'Treasure Hunt',
  'Super Treasure Hunt',
  'Premium',
  'Mystery',
]);

export const DEFAULT_COLOR = '#ff6a13';

/** @param {unknown} value @param {number} max */
function text(value, max) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** @param {unknown} value */
function stat(value) {
  if (value === null || value === '' || typeof value === 'boolean') return 50;
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : 50;
}

/** @param {unknown} value */
export function normalizeColor(value) {
  const raw = text(value, 9).toLowerCase();
  const long = /^#?([0-9a-f]{6})$/.exec(raw);
  if (long) return `#${long[1]}`;
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(raw);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return DEFAULT_COLOR;
}

/** @param {unknown} value @returns {(typeof RARITIES)[number]} */
export function normalizeRarity(value) {
  const wanted = text(value, 40).toLowerCase();
  return RARITIES.find((r) => r.toLowerCase() === wanted) ?? 'Mystery';
}

/**
 * Turn anything (AI output, form values, a backup file) into safe car details.
 * @param {any} input
 */
export function normalizeCarDetails(input) {
  const src = input && typeof input === 'object' ? input : {};
  const stats = src.stats && typeof src.stats === 'object' ? src.stats : {};
  return {
    name: text(src.name, 80) || 'Mystery Car',
    year: text(src.year, 12),
    series: text(src.series, 60),
    rarity: normalizeRarity(src.rarity),
    colorHex: normalizeColor(src.colorHex),
    funFact: text(src.funFact, 320),
    stats: { speed: stat(stats.speed), style: stat(stats.style), stunt: stat(stats.stunt) },
    aiVideoPrompt: text(src.aiVideoPrompt, 600),
  };
}
