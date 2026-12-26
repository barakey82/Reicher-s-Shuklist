import * as THREE from 'three';
import { canvasToJpeg, glowColor } from '../lib/images';
import type { Car } from '../lib/types';
import { bestCar } from './carModels';
import { softDisc, studioLight } from './lighting';

const W = 960;
const H = 720;

interface Studio {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  backdrop: THREE.MeshBasicMaterial;
  env: THREE.WebGLRenderTarget;
}

let studio: Studio | null = null;
let closing: ReturnType<typeof setTimeout>;
let queue: Promise<unknown> = Promise.resolve();

function open(): Studio {
  clearTimeout(closing);
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const env = studioLight(renderer, 'dark');
  scene.environment = env.texture;
  scene.environmentIntensity = 1.15;
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, 6, 5);
  const backdrop = new THREE.MeshBasicMaterial({ map: softDisc(undefined, undefined, 0), transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(9, 5.4), backdrop);
  wall.renderOrder = -1;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDisc('rgba(0,0,0,1)', 'rgba(0,0,0,0)', 0.2), transparent: true, opacity: 0.85, depthWrite: false }));
  shadow.rotation.y = 0.72;
  shadow.position.y = 0.004;
  const camera = new THREE.PerspectiveCamera(24, W / H, 0.1, 50);
  camera.position.set(0, 1.75, 6);
  camera.lookAt(0, 0.38, 0);
  wall.quaternion.copy(camera.quaternion);
  wall.position.set(0, 0.3, -2);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x333344, 0.6), wall, shadow);
  return (studio = { renderer, scene, camera, backdrop, env });
}

function close() {
  studio?.env.dispose();
  studio?.renderer.dispose();
  studio?.renderer.forceContextLoss();
  studio = null;
}

async function shoot(car: Car): Promise<Blob> {
  const { renderer, scene, camera, backdrop } = open();
  const { object, release } = await bestCar(car);
  object.rotation.y = 0.72;
  scene.add(object);
  try {
    const glow = new THREE.Color(glowColor(car.colorHex));
    backdrop.color.copy(glow).multiplyScalar(0.75);
    scene.background = new THREE.Color(0x0d1119).lerp(glow, 0.06);
    renderer.render(scene, camera);
    return await canvasToJpeg(renderer.domElement, 0.88);
  } finally {
    scene.remove(object);
    release();
    closing = setTimeout(close, 1500);
  }
}

/** A studio picture of the car's 3D model. Throws on phones without WebGL. */
export function renderPicture(car: Car): Promise<Blob> {
  const job = queue.then(() => shoot(car));
  queue = job.catch(() => null);
  return job;
}
