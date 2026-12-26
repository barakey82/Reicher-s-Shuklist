import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { normalizeBodyType } from '../../shared/car-schema.mjs';
import type { Car, CarDetails, ModelState, Prefs } from './types';

// Images and clips are stored as raw bytes + mime type rather than Blobs:
// some iOS versions lose Blob contents inside IndexedDB.
interface StoredFile {
  type: string;
  bytes: ArrayBuffer;
}

interface StoredCar extends CarDetails {
  id: string;
  photo: StoredFile;
  basePhoto: StoredFile | null;
  photoKind?: Car['photoKind'];
  // Missing on cars saved by the first version of the app
  picture?: StoredFile | null;
  model?: ModelState | null;
  hasVideo: boolean;
  isStarter: boolean;
  createdAt: number;
  updatedAt: number;
}

interface GarageDB extends DBSchema {
  cars: { key: string; value: StoredCar };
  videos: { key: string; value: StoredFile };
  models: { key: string; value: StoredFile };
  meta: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<GarageDB>> | null = null;

function db() {
  dbPromise ??= openDB<GarageDB>('hot-wheels-garage', 2, {
    upgrade(d, from) {
      if (from < 1) {
        d.createObjectStore('cars', { keyPath: 'id' });
        d.createObjectStore('videos');
        d.createObjectStore('meta');
      }
      if (from < 2) d.createObjectStore('models');
    },
    blocking(_current, _blocked, event) {
      (event.target as IDBDatabase).close(); // let a newer version of the app upgrade
      dbPromise = null;
    },
    terminated() {
      dbPromise = null; // the browser closed the connection; reopen on next use
    },
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

const pack = async (blob: Blob): Promise<StoredFile> => ({ type: blob.type, bytes: await blob.arrayBuffer() });
const unpack = (file: StoredFile) => new Blob([file.bytes], { type: file.type });

async function toStored(car: Car): Promise<StoredCar> {
  return {
    ...car,
    photo: await pack(car.photo),
    basePhoto: car.basePhoto ? await pack(car.basePhoto) : null,
    picture: car.picture ? await pack(car.picture) : null,
  };
}

function fromStored(row: StoredCar): Car {
  return {
    ...row,
    accentHex: row.accentHex ?? '#f2f5fb',
    bodyType: normalizeBodyType(row.bodyType, row.name),
    photo: unpack(row.photo),
    basePhoto: row.basePhoto ? unpack(row.basePhoto) : null,
    picture: row.picture ? unpack(row.picture) : null,
    model: row.model ?? null,
  };
}

/** Oldest first: a new car always parks in the next free spot. */
export async function loadCars(): Promise<Car[]> {
  const rows = await (await db()).getAll('cars');
  return rows.map(fromStored).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export async function putCar(car: Car) {
  const row = await toStored(car);
  await (await db()).put('cars', row);
}

/** Saves edited details, keeping whatever the 3D builder stored meanwhile. */
export async function editCar(car: Car) {
  const row = await toStored(car);
  const tx = (await db()).transaction('cars', 'readwrite');
  const now = await tx.store.get(car.id);
  // The studio picture shows the toy car's colours and shape, so a new one is
  // taken after an edit unless a real model is what is in the picture.
  const picture = now?.model?.status === 'ready' ? now.picture : null;
  void tx.store.put({ ...row, model: now?.model ?? null, picture });
  await tx.done;
}

/** Changes some fields of a saved car, leaving the rest as they are right now. */
export async function patchCar(id: string, patch: Partial<Pick<Car, 'picture' | 'model' | 'updatedAt'>>, model?: Blob) {
  const { picture, ...rest } = patch;
  const packed = picture === undefined ? {} : { picture: picture && (await pack(picture)) };
  const file = model && (await pack(model));
  const tx = (await db()).transaction(['cars', 'models'], 'readwrite');
  const row = await tx.objectStore('cars').get(id);
  if (row) {
    void tx.objectStore('cars').put({ ...row, ...rest, ...packed });
    if (file) void tx.objectStore('models').put(file, id);
  }
  await tx.done;
  return row !== undefined;
}

export async function getModel(id: string): Promise<Blob | null> {
  const row = await (await db()).get('models', id);
  return row ? unpack(row) : null;
}

export async function removeCars(ids: string[]) {
  const tx = (await db()).transaction(['cars', 'videos', 'models'], 'readwrite');
  for (const id of ids) {
    void tx.objectStore('cars').delete(id);
    void tx.objectStore('videos').delete(id);
    void tx.objectStore('models').delete(id);
  }
  await tx.done;
}

export async function getVideo(id: string): Promise<Blob | null> {
  const row = await (await db()).get('videos', id);
  return row ? unpack(row) : null;
}

/** Saves (or with null, removes) a clip and the car's hasVideo flag together. */
export async function setVideo(id: string, video: Blob | null) {
  const file = video && (await pack(video));
  const tx = (await db()).transaction(['cars', 'videos'], 'readwrite');
  const row = await tx.objectStore('cars').get(id);
  if (row) {
    void tx.objectStore('cars').put({ ...row, hasVideo: file !== null, updatedAt: Date.now() });
    if (file) void tx.objectStore('videos').put(file, id);
    else void tx.objectStore('videos').delete(id);
  }
  await tx.done;
}

/** Adds the starter cars once, and only if the garage has never held anything. */
export async function seedOnce(makeStarters: () => Promise<Car[]>) {
  const d = await db();
  if ((await d.get('meta', 'seeded')) || (await d.count('cars')) > 0) return;
  const rows = await Promise.all((await makeStarters()).map(toStored));
  const tx = d.transaction(['cars', 'meta'], 'readwrite');
  if (!(await tx.objectStore('meta').get('seeded'))) {
    for (const row of rows) void tx.objectStore('cars').put(row);
    void tx.objectStore('meta').put(true, 'seeded');
  }
  await tx.done;
}

export const DEFAULT_PREFS: Prefs = { room: 'led', sound: true, voice: true };

export async function loadPrefs(): Promise<Prefs> {
  return { ...DEFAULT_PREFS, ...((await (await db()).get('meta', 'prefs')) as Partial<Prefs> | undefined) };
}

export async function savePrefs(prefs: Prefs) {
  await (await db()).put('meta', prefs, 'prefs');
}

/** Best race time per car, in seconds. */
export async function loadBestTimes(): Promise<Record<string, number>> {
  return ((await (await db()).get('meta', 'bestTimes')) as Record<string, number> | undefined) ?? {};
}

export async function saveBestTime(id: string, seconds: number) {
  await (await db()).put('meta', { ...(await loadBestTimes()), [id]: seconds }, 'bestTimes');
}

/** Ask the browser not to clear the collection when the phone runs low on space. */
export async function keepStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not supported everywhere; the collection still works without it.
  }
}
