import { normalizeCarDetails } from '../../shared/car-schema.mjs';
import { getModel, getVideo, loadCars, patchCar, putCar, setVideo } from './db';
import { base64ToBlob, blobToBase64, loadImage } from './images';
import type { Car } from './types';

const FORMAT = 'hot-wheels-garage-backup';

interface FileJson {
  type: string;
  data: string;
}

const toJson = async (blob: Blob): Promise<FileJson> => ({ type: blob.type, data: await blobToBase64(blob) });

export async function createBackup(include: { videos: boolean; models: boolean }): Promise<File> {
  const cars = await loadCars();
  // One car per line, each its own blob: neither writing nor reading ever
  // needs the whole collection in memory.
  const chunks: Blob[] = [new Blob([`{"format":"${FORMAT}","version":1,"exportedAt":"${new Date().toISOString()}","cars":[\n`])];
  for (const [i, car] of cars.entries()) {
    const video = include.videos && car.hasVideo ? await getVideo(car.id) : null;
    const model = include.models && car.model?.status === 'ready' ? await getModel(car.id) : null;
    // The studio picture is left out: it is taken again after an import
    const { photo, basePhoto, picture: _picture, pictureOf: _of, model: state, hasVideo: _omit, ...rest } = car;
    const row = {
      ...rest,
      photo: await toJson(photo),
      basePhoto: basePhoto ? await toJson(basePhoto) : null,
      model: model ? { ...(await toJson(model)), flip: state?.flip === true } : null,
      video: video ? await toJson(video) : null,
    };
    chunks.push(new Blob([JSON.stringify(row) + (i < cars.length - 1 ? ',\n' : '\n')]));
  }
  chunks.push(new Blob([']}']));
  const day = new Date().toISOString().slice(0, 10);
  return new File(chunks, `my-garage-${day}.json`, { type: 'application/json' });
}

async function* lines(file: File) {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  let parts: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
    const pieces = text.split('\n');
    for (const piece of pieces.slice(0, -1)) {
      yield parts.join('') + piece;
      parts = [];
    }
    parts.push(pieces.at(-1)!);
    if (done) break;
  }
  yield parts.join('');
}

/** The cars in a backup, one at a time. */
async function* readCars(file: File): AsyncGenerator<any> {
  const check = (head: any) => {
    if (head?.format !== FORMAT || !Array.isArray(head.cars)) throw new Error('That file is not a garage backup.');
    if (head.version !== 1) throw new Error('That backup was made by a newer version of the app.');
    return head.cars;
  };
  const broken = 'That backup is not complete. The cars before the break were added.';
  const parse = (text: string, message = 'That file is not a garage backup.') => {
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(message);
    }
  };
  let first = true;
  let ended = false;
  for await (const line of lines(file)) {
    if (first) {
      first = false;
      if (!line.endsWith('"cars":[')) {
        // Made by the first version of the app: all on one line
        yield* check(parse(await file.text()));
        return;
      }
      check(parse(`${line}]}`));
    } else if (line === ']}') ended = true;
    else if (line) yield parse(line.replace(/,$/, ''), broken);
  }
  if (!ended) throw new Error(broken);
}

function readFile(value: any, kind: 'image' | 'video' | 'model'): Blob | null {
  if (!value || typeof value.data !== 'string' || typeof value.type !== 'string') return null;
  const allowed = { image: /^image\/(jpeg|png|webp)$/, video: /^video\/[\w.+-]+$/, model: /^model\/gltf-binary$/ }[kind];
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
  const existing = new Map((await loadCars()).map((c) => [c.id, c]));
  const result = { added: 0, updated: 0, skipped: 0 };
  for await (const row of readCars(file)) {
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
      photoKind: ['car', 'base', 'drawn'].includes(row.photoKind) ? row.photoKind : undefined,
      picture: old?.picture ?? null,
      pictureOf: old?.pictureOf,
      model: old?.model ?? null,
      hasVideo: old?.hasVideo ?? false,
      isStarter: row.isStarter === true,
      createdAt: time(row.createdAt),
      updatedAt: Date.now(),
    };
    const video = readFile(row.video, 'video');
    await putCar(car);
    if (video) await setVideo(id, video);
    const model = readFile(row.model, 'model');
    if (model && (await model.slice(0, 4).text()) === 'glTF') {
      await patchCar(id, { model: { status: 'ready', flip: row.model.flip === true, at: Date.now() } }, model);
    }
    if (old) result.updated++;
    else result.added++;
  }
  return result;
}
