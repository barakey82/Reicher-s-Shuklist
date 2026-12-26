import { normalizeCarDetails } from '../../shared/car-schema.mjs';
import { getVideo, loadCars, putCar, setVideo } from './db';
import { base64ToBlob, blobToBase64, loadImage } from './images';
import type { Car } from './types';

const FORMAT = 'hot-wheels-garage-backup';

interface FileJson {
  type: string;
  data: string;
}

const toJson = async (blob: Blob): Promise<FileJson> => ({ type: blob.type, data: await blobToBase64(blob) });

export async function createBackup(includeVideos: boolean): Promise<File> {
  const cars = await loadCars();
  // One chunk per car keeps memory use low for big collections.
  const chunks: BlobPart[] = [`{"format":"${FORMAT}","version":1,"exportedAt":"${new Date().toISOString()}","cars":[`];
  for (const [i, car] of cars.entries()) {
    const video = includeVideos && car.hasVideo ? await getVideo(car.id) : null;
    const { photo, basePhoto, hasVideo: _omit, ...rest } = car;
    const row = {
      ...rest,
      photo: await toJson(photo),
      basePhoto: basePhoto ? await toJson(basePhoto) : null,
      video: video ? await toJson(video) : null,
    };
    chunks.push((i ? ',' : '') + JSON.stringify(row));
  }
  chunks.push(']}');
  const day = new Date().toISOString().slice(0, 10);
  return new File(chunks, `my-garage-${day}.json`, { type: 'application/json' });
}

function readFile(value: any, kind: 'image' | 'video'): Blob | null {
  if (!value || typeof value.data !== 'string' || typeof value.type !== 'string') return null;
  const allowed = kind === 'image' ? /^image\/(jpeg|png|webp)$/ : /^video\/[\w.+-]+$/;
  if (!allowed.test(value.type)) return null;
  try {
    return base64ToBlob(value.data, value.type);
  } catch {
    return null;
  }
}

async function isImage(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    await loadImage(url);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Merges a backup into the garage. Cars already here are updated, never duplicated. */
export async function importBackup(file: File): Promise<{ added: number; updated: number; skipped: number }> {
  let data: any;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('That file is not a garage backup.');
  }
  if (data?.format !== FORMAT || !Array.isArray(data.cars)) throw new Error('That file is not a garage backup.');
  if (data.version !== 1) throw new Error('That backup was made by a newer version of the app.');

  const existing = new Map((await loadCars()).map((c) => [c.id, c]));
  const result = { added: 0, updated: 0, skipped: 0 };
  for (const row of data.cars) {
    const photo = readFile(row?.photo, 'image');
    const id = typeof row?.id === 'string' && /^[\w-]{1,64}$/.test(row.id) ? row.id : null;
    if (!photo || !id || !(await isImage(photo))) {
      result.skipped++;
      continue;
    }
    const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Date.now());
    const old = existing.get(id);
    const car: Car = {
      ...normalizeCarDetails(row),
      id,
      photo,
      basePhoto: readFile(row.basePhoto, 'image'),
      hasVideo: old?.hasVideo ?? false,
      isStarter: row.isStarter === true,
      createdAt: time(row.createdAt),
      updatedAt: Date.now(),
    };
    const video = readFile(row.video, 'video');
    if (video) await setVideo(car, video);
    else await putCar(car);
    if (old) result.updated++;
    else result.added++;
  }
  return result;
}
