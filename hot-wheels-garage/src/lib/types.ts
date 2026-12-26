import { BODY_TYPES, RARITIES } from '../../shared/car-schema.mjs';

export { BODY_TYPES, RARITIES };
export type Rarity = (typeof RARITIES)[number];
export type BodyType = (typeof BODY_TYPES)[number];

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
  accentHex: string;
  bodyType: BodyType;
  funFact: string;
  stats: CarStats;
  aiVideoPrompt: string;
}

export interface Car extends CarDetails {
  id: string;
  /** The photo that was scanned (or drawn art for cars without one). */
  photo: Blob;
  basePhoto: Blob | null;
  /** What `photo` shows. Missing on cars saved by the first version. */
  photoKind?: 'car' | 'base' | 'drawn';
  /** Studio picture of the 3D car, shown everywhere instead of the raw photo. */
  picture: Blob | null;
  /** The look (see lookOf) the picture was taken of; when it differs, a new one is taken. */
  pictureOf?: string;
  /** The real 3D model, made from the photo by the 3D service. */
  model: ModelState | null;
  hasVideo: boolean;
  isStarter: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ModelState {
  status: 'building' | 'ready' | 'failed';
  /** While building: cleaning up the photo first, then making the model. */
  stage?: 'picture' | 'model';
  task?: string;
  /** Shown to the user when it failed. */
  message?: string;
  /** The model came out facing backwards and was turned around. */
  flip?: boolean;
  /** While building again: the model there was, kept in case this fails. */
  before?: { at: number; flip?: boolean };
  at: number;
}

/** Everything that decides what a car looks like in 3D. */
export const lookOf = (car: Pick<Car, 'bodyType' | 'colorHex' | 'accentHex' | 'model'>) =>
  car.model?.status === 'ready' ? `model ${car.model.at} ${car.model.flip ?? false}` : `toy ${car.bodyType} ${car.colorHex} ${car.accentHex}`;

export type RoomStyle = 'led' | 'arches' | 'flow';

export interface Prefs {
  room: RoomStyle;
  sound: boolean;
  voice: boolean;
}

export const BODY_LABELS: Record<BodyType, string> = {
  street: 'Street car',
  sports: 'Sports car',
  muscle: 'Muscle car',
  hatch: 'Hatchback',
  suv: 'SUV',
  truck: 'Truck',
  van: 'Van or bus',
  race: 'Race car',
  hotrod: 'Hot rod',
};

export const ROOMS: [RoomStyle, string][] = [
  ['led', 'Night lights'],
  ['arches', 'Light arches'],
  ['flow', 'White wave'],
];

export const RARITY_COLORS: Record<Rarity, string> = {
  Mainline: '#5b9dff',
  'Treasure Hunt': '#3ddc84',
  'Super Treasure Hunt': '#ffcf33',
  Premium: '#ff6b6b',
  Mystery: '#c3a6ff',
};
