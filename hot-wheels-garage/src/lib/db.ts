import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Car, CarDetails, Prefs } from './types';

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
  hasVideo: boolean;
  isStarter: boolean;
  createdAt: number;
  updatedAt: number;
}

interface GarageDB extends DBSchema {
  cars: { key: string; value: StoredCar };
  videos: { key: string; value: StoredFile };
  meta: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<GarageDB>> | null = null;

function db() {
  dbPromise ??= openDB<GarageDB>('hot-wheels-garage', 1, {
    upgrade(d) {
      d.createObjectStore('cars', { keyPath: 'id' });
      d.createObjectStore('videos');
      d.createObjectStore('meta');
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
  };
}

function fromStored(row: StoredCar): Car {
  return { ...row, photo: unpack(row.photo), basePhoto: row.basePhoto ? unpack(row.basePhoto) : null };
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

export async function removeCars(ids: string[]) {
  const tx = (await db()).transaction(['cars', 'videos'], 'readwrite');
  for (const id of ids) {
    void tx.objectStore('cars').delete(id);
    void tx.objectStore('videos').delete(id);
  }
  await tx.done;
}

export async function getVideo(id: string): Promise<Blob | null> {
  const row = await (await db()).get('videos', id);
  return row ? unpack(row) : null;
}

/** Saves (or with null, removes) a clip and the car's hasVideo flag together. */
export async function setVideo(car: Car, video: Blob | null): Promise<Car> {
  const updated = { ...car, hasVideo: video !== null, updatedAt: Date.now() };
  const row = await toStored(updated);
  const file = video ? await pack(video) : null;
  const tx = (await db()).transaction(['cars', 'videos'], 'readwrite');
  void tx.objectStore('cars').put(row);
  if (file) void tx.objectStore('videos').put(file, car.id);
  else void tx.objectStore('videos').delete(car.id);
  await tx.done;
  return updated;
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

export const DEFAULT_PREFS: Prefs = { sound: true, voice: true };

export async function loadPrefs(): Promise<Prefs> {
  return { ...DEFAULT_PREFS, ...((await (await db()).get('meta', 'prefs')) as Partial<Prefs> | undefined) };
}

export async function savePrefs(prefs: Prefs) {
  await (await db()).put('meta', prefs, 'prefs');
}

/** Ask the browser not to clear the collection when the phone runs low on space. */
export async function keepStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not supported everywhere; the collection still works without it.
  }
}
