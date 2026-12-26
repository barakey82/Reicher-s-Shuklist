// Shared by the browser app and the Netlify function, so AI answers, manual
// entries and imported backups are all cleaned by exactly the same rules.

export const RARITIES = /** @type {const} */ ([
  'Mainline',
  'Treasure Hunt',
  'Super Treasure Hunt',
  'Premium',
  'Mystery',
]);

/** Shapes the app can build a 3D toy car for. */
export const BODY_TYPES = /** @type {const} */ ([
  'street',
  'sports',
  'muscle',
  'hatch',
  'suv',
  'truck',
  'van',
  'race',
  'hotrod',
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

// For cars saved before the app knew about shapes: guess from the name.
const NAME_HINTS = /** @type {[RegExp, (typeof BODY_TYPES)[number]][]} */ ([
  [/hot ?rod|bone shaker|deuce|roadster|rat rod|'?3[0-9] ford|twin mill/i, 'hotrod'],
  [/formula|\bf1\b|indy|grand prix|dragster/i, 'race'],
  [/pick-?up|truck|raptor|silverado|hilux|f-?150|tacoma|\bram\b|monster/i, 'truck'],
  [/\bvan\b|\bbus\b|kombi|panel|ambulance|transit/i, 'van'],
  [/\bsuv\b|jeep|bronco|defender|land rover|land cruiser|blazer|hummer|wagoneer|4x4/i, 'suv'],
  [/camaro|mustang|charger|challenger|firebird|corvette sting|chevelle|barracuda|\bgto\b|dodge|plymouth|muscle/i, 'muscle'],
  [/golf|\bgti\b|mini cooper|fiat 500|beetle|\bvw\b|fiesta|civic|hatch/i, 'hatch'],
  [/ferrari|lamborghini|mclaren|porsche|bugatti|pagani|koenigsegg|corvette|\bgt\b|supra|\bnsx\b|sports/i, 'sports'],
]);

/** @param {unknown} value @param {string} name @returns {(typeof BODY_TYPES)[number]} */
export function normalizeBodyType(value, name = '') {
  const wanted = text(value, 20).toLowerCase();
  return BODY_TYPES.find((t) => t === wanted) ?? NAME_HINTS.find(([re]) => re.test(name))?.[1] ?? 'street';
}

/**
 * Turn anything (AI output, form values, a backup file) into safe car details.
 * @param {any} input
 */
export function normalizeCarDetails(input) {
  const src = input && typeof input === 'object' ? input : {};
  const stats = src.stats && typeof src.stats === 'object' ? src.stats : {};
  const name = text(src.name, 80) || 'Mystery Car';
  return {
    name,
    year: text(src.year, 12),
    series: text(src.series, 60),
    rarity: normalizeRarity(src.rarity),
    colorHex: normalizeColor(src.colorHex),
    accentHex: src.accentHex ? normalizeColor(src.accentHex) : '#f2f5fb',
    bodyType: normalizeBodyType(src.bodyType, name),
    funFact: text(src.funFact, 320),
    stats: { speed: stat(stats.speed), style: stat(stats.style), stunt: stat(stats.stunt) },
    aiVideoPrompt: text(src.aiVideoPrompt, 600),
  };
}
