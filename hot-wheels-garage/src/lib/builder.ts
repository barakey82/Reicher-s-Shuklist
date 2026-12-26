import { useSyncExternalStore } from 'react';
import { patchCar } from './db';
import { blobToBase64 } from './images';
import type { Car, ModelState } from './types';

// Turns a scanned photo into a real 3D model with the help of the make-3d
// function. Every step is written to the car first, so a build carries on where
// it was after the app has been closed.

const URL_3D = '/.netlify/functions/make-3d';
const POLL_MS = 4000;
const GIVE_UP_MS = 24 * 60 * 60 * 1000; // finished files do not stay around for ever
const AT_ONCE = 2;

class BuildError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

type Patch = Partial<Pick<Car, 'picture' | 'model'>>;
let publish: (id: string, patch: Patch) => void = () => {};

const listeners = new Set<() => void>();
const progress = new Map<string, number>();
const working = new Set<string>();
let on = false;
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** 0 to 99 while a car is being built. */
export const useProgress = (id: string | undefined) => useSyncExternalStore(subscribe, () => (id ? progress.get(id) ?? 0 : 0));
/** Whether the server has a key for the 3D service. */
export const useBuilderOn = () => useSyncExternalStore(subscribe, () => on);

/** The app hears about every change here, after it has been saved. */
export function connectBuilder(listener: typeof publish) {
  publish = listener;
}

export async function saveCarPatch(id: string, patch: Patch, model?: Blob) {
  await patchCar(id, patch, model);
  publish(id, patch);
}

async function talk(query: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(URL_3D + query, { ...init, signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new BuildError('offline', 'No answer from the 3D workshop. Check the internet and try again.');
  }
  if (res.ok) return res;
  const reply = await res.json().catch(() => null);
  throw new BuildError(String(reply?.error ?? 'failed'), typeof reply?.message === 'string' ? reply.message : 'The 3D workshop is taking a break. Try again later.');
}

const start = async (body: object): Promise<string> => {
  const reply = await (await talk('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  if (typeof reply.task !== 'string') throw new BuildError('failed', 'The 3D workshop is taking a break. Try again later.');
  return reply.task;
};

export async function checkBuilder(): Promise<boolean> {
  if (on) return true;
  try {
    on = (await (await talk('')).json()).on === true;
    if (on) changed();
  } catch {
    // offline: ask again next time
  }
  return on;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Waits until a task is finished. A bad connection only makes it wait longer. */
async function finished(id: string, task: string, from: number, to: number, since: number): Promise<boolean> {
  for (let misses = 0; ; ) {
    if (Date.now() - since > GIVE_UP_MS) return false;
    if (!document.hidden && navigator.onLine) {
      try {
        const now = await (await talk(`?task=${encodeURIComponent(task)}`)).json();
        misses = 0;
        if (now.state === 'ready') return true;
        if (now.state === 'failed') return false;
        progress.set(id, Math.round(from + ((to - from) * (Number(now.progress) || 0)) / 100));
        changed();
      } catch (err) {
        if (err instanceof BuildError && ['gone', 'bad_request', 'bad_key', 'not_configured'].includes(err.code)) throw err;
        misses++;
      }
    }
    await pause(POLL_MS * Math.min(8, 1 + misses));
  }
}

async function download(task: string): Promise<Blob> {
  const { compactModel } = await import('../three/carModels');
  for (let tries = 1; ; tries++) {
    try {
      const file = await (await talk(`?task=${encodeURIComponent(task)}&file=1`)).blob();
      return await compactModel(file); // throws when the file came through broken
    } catch (err) {
      if (tries >= 3) throw err instanceof BuildError ? err : new BuildError('failed', 'The 3D model did not come through. Try again.');
      await pause(3000);
    }
  }
}

async function build(car: Car, state: ModelState) {
  let now = state;
  const save = (next: Partial<ModelState>) => {
    now = { ...now, ...next };
    return saveCarPatch(car.id, { model: now });
  };
  const photo = async () => ({ mimeType: 'image/jpeg', data: await blobToBase64(car.photo) });
  const details = { name: car.name, year: car.year, colorHex: car.colorHex, bodyType: car.bodyType };

  if (now.stage === 'picture') {
    if (!now.task) await save({ task: await start({ step: 'picture', photo: await photo(), car: details, underside: car.photoKind === 'base' }) });
    const clean = await finished(car.id, now.task!, 0, 25, now.at);
    // No clean picture? Then the photo itself has to do, unless it shows the base
    if (!clean && car.photoKind === 'base') throw new BuildError('failed', 'The 3D workshop could not picture this car. Add a side photo and try again.');
    await save({ stage: 'model', task: await start(clean ? { step: 'model', from: now.task } : { step: 'model', photo: await photo() }) });
  }
  if (!(await finished(car.id, now.task!, 25, 95, now.at))) throw new BuildError('failed', 'The 3D model did not work out. A clear side photo helps.');
  const model = await download(now.task!);
  // A new studio picture is taken as soon as there is none
  await saveCarPatch(car.id, { model: { status: 'ready', at: Date.now() }, picture: null }, model);
}

const queue: (() => Promise<void>)[] = [];
let running = 0;

function next() {
  while (running < AT_ONCE && queue.length) {
    running++;
    void queue.shift()!().finally(() => {
      running--;
      next();
    });
  }
}

function enqueue(car: Car, state: ModelState) {
  if (working.has(car.id)) return;
  working.add(car.id);
  progress.set(car.id, state.stage === 'model' ? 25 : 0);
  changed();
  queue.push(async () => {
    try {
      await build(car, state);
    } catch (err) {
      console.error(err);
      const message = err instanceof BuildError ? err.message : 'The 3D model could not be saved. The phone may be out of space.';
      const { before } = state;
      await saveCarPatch(car.id, { model: before ? { status: 'ready', ...before, message } : { status: 'failed', message, at: Date.now() } }).catch(console.error);
    } finally {
      working.delete(car.id);
      progress.delete(car.id);
      changed();
    }
  });
  next();
}

/** Only real photos can become real models. */
export const canBuild = (car: Car) => !car.isStarter && car.photoKind !== 'drawn';

/** Starts a build, or does nothing when the 3D service is not switched on. */
export async function startBuild(car: Car) {
  if (!canBuild(car) || working.has(car.id) || !(await checkBuilder())) return;
  const model: ModelState = { status: 'building', stage: 'picture', at: Date.now() };
  if (car.model?.status === 'ready') model.before = { at: car.model.at, flip: car.model.flip };
  await saveCarPatch(car.id, { model });
  enqueue(car, model);
}

/** Carries on with builds that were under way when the app was closed. */
export function resumeBuilds(cars: Car[]) {
  for (const car of cars) if (car.model?.status === 'building') enqueue(car, car.model);
}
