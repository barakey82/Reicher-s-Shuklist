import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getModel } from '../lib/db';
import type { Car } from '../lib/types';
import { makeToyCar } from './toyCars';

/** Every car ends up this long, so all of them fit the same stand and track. */
const CAR_LENGTH = 2.25;
const MAX_HEIGHT = 1.5;
const TEXTURE_SIZE = 1024;

export const toyCar = (car: Pick<Car, 'bodyType' | 'colorHex' | 'accentHex'>, spin = false) => makeToyCar(car.bodyType, car.colorHex, car.accentHex, spin);

const parse = async (blob: Blob) => (await new GLTFLoader().parseAsync(await blob.arrayBuffer(), '')).scene;

/** Stands a downloaded model on its wheels, facing +z, at our size. */
function normalise(scene: THREE.Object3D, flip: boolean) {
  const size = new THREE.Vector3();
  const box = new THREE.Box3();
  const holder = new THREE.Group();
  holder.add(scene);
  box.setFromObject(scene).getSize(size);
  if (!(Math.max(size.x, size.z) > 0)) throw new Error('The 3D model is empty');
  // The long side is the length of the car. Which end is the front cannot be
  // measured, so there is a "turn it around" button for when this is wrong.
  scene.rotation.y += (size.x > size.z ? -Math.PI / 2 : 0) + (flip ? Math.PI : 0);
  scene.updateMatrixWorld(true);
  box.setFromObject(scene).getSize(size);
  const scale = Math.min(CAR_LENGTH / size.z, MAX_HEIGHT / size.y);
  const centre = box.getCenter(new THREE.Vector3());
  scene.position.set(scene.position.x - centre.x, scene.position.y - box.min.y, scene.position.z - centre.z);
  holder.scale.setScalar(scale);
  const outer = new THREE.Group();
  outer.add(holder);
  return outer;
}

function freeMemory(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const m of [mesh.material ?? []].flat()) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

/**
 * Shrinks a freshly downloaded model for phones: textures at most 1024 px and
 * stored as JPEG. Typically turns 5-10 MB into 1-2 MB.
 */
export async function compactModel(blob: Blob): Promise<Blob> {
  const scene = await parse(blob); // throws if the file is not a usable model
  try {
    scene.traverse((o) => {
      for (const m of [(o as THREE.Mesh).material ?? []].flat()) {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture) value.userData.mimeType = m.transparent || m.alphaTest > 0 ? 'image/png' : 'image/jpeg';
        }
      }
    });
    const data = (await new GLTFExporter().parseAsync(scene, { binary: true, maxTextureSize: TEXTURE_SIZE })) as ArrayBuffer;
    const small = new Blob([data], { type: 'model/gltf-binary' });
    await parse(small); // never keep a copy that does not open
    return small.size < blob.size ? small : blob;
  } catch (err) {
    console.warn('Kept the full-size model', err);
    return blob;
  } finally {
    freeMemory(scene);
  }
}

interface Entry {
  key: string;
  users: number;
  used: number;
  model: Promise<THREE.Group>;
}

// Real models are heavy, so only a few are kept in memory at once.
const KEEP = 4;
const entries = new Map<string, Entry>();
const keyOf = (car: Car) => `${car.id}:${car.model?.at ?? 0}:${car.model?.flip ?? false}`;

function trim() {
  const idle = [...entries.values()].filter((e) => !e.users).sort((a, b) => b.used - a.used);
  for (const e of idle.slice(KEEP)) {
    entries.delete(e.key);
    void e.model.then(freeMemory, () => null);
  }
}

export interface Borrowed {
  object: THREE.Object3D;
  /** Call when the object has left the scene. */
  release(): void;
}

/** The real 3D model of a car, or null if it has none. */
export async function borrowModel(car: Car): Promise<Borrowed | null> {
  if (car.model?.status !== 'ready') return null;
  const key = keyOf(car);
  let entry = entries.get(key);
  if (!entry) {
    const model = getModel(car.id).then(async (blob) => {
      if (!blob) throw new Error('The 3D model is missing');
      const scene = await parse(blob);
      scene.traverse((o) => {
        for (const m of [(o as THREE.Mesh).material ?? []].flat()) {
          const std = m as THREE.MeshStandardMaterial;
          if (std.map) std.map.anisotropy = 4;
        }
      });
      return normalise(scene, car.model?.flip ?? false);
    });
    entry = { key, users: 0, used: 0, model };
    entries.set(key, entry);
    model.catch(() => entries.delete(key));
  }
  entry.users++;
  let held = true;
  const mine = entry;
  const release = () => {
    if (!held) return;
    held = false;
    mine.users--;
    mine.used = performance.now();
    trim();
  };
  try {
    return { object: (await mine.model).clone(), release };
  } catch (err) {
    release();
    throw err;
  }
}

/** The best 3D version there is: the real model, else the toy car. */
export async function bestCar(car: Car, spin = false): Promise<Borrowed> {
  try {
    const real = await borrowModel(car);
    if (real) return real;
  } catch (err) {
    console.warn('Could not open a 3D model', err);
  }
  return { object: toyCar(car, spin), release: () => {} };
}
