import { RARITIES } from '../../shared/car-schema.mjs';

export { RARITIES };
export type Rarity = (typeof RARITIES)[number];

export interface CarStats {
  speed: number;
  style: number;
  stunt: number;
}

export interface CarDetails {
  name: string;
  year: string;
  series: string;
  rarity: Rarity;
  colorHex: string;
  funFact: string;
  stats: CarStats;
  aiVideoPrompt: string;
}

export interface Car extends CarDetails {
  id: string;
  photo: Blob;
  basePhoto: Blob | null;
  hasVideo: boolean;
  isStarter: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Prefs {
  sound: boolean;
  voice: boolean;
}

export const RARITY_COLORS: Record<Rarity, string> = {
  Mainline: '#5b9dff',
  'Treasure Hunt': '#3ddc84',
  'Super Treasure Hunt': '#ffcf33',
  Premium: '#ff6b6b',
  Mystery: '#c3a6ff',
};
