import * as THREE from 'three';

/** Soft-edged round texture, used for shadows and glows. */
export function softDisc(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', hold = 0.1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(64, 64, 64 * hold, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * What shiny paint reflects: a box of light strips. This is what makes the cars
 * look like polished die-cast, and it costs nothing per frame.
 */
export function studioLight(renderer: THREE.WebGLRenderer, look: 'dark' | 'white'): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const dark = look === 'dark';
  const wall = new THREE.MeshBasicMaterial({ color: dark ? 0x1a2029 : 0xb9bec6, side: THREE.BackSide });
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(20, 9, 20), wall));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: dark ? 0x10141b : 0x9a9fa8 }));
  floor.position.y = -4.4;
  scene.add(floor);
  const strip = (w: number, h: number, d: number, x: number, y: number, z: number, power: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 1.03) }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  const p = dark ? 15 : 9;
  for (const x of [-4.5, 0, 4.5]) strip(0.8, 0.1, 15, x, 4.2, 0, p);
  strip(10, 0.1, 0.9, 0, 4.1, 6.5, p);
  for (const x of [-9.6, 9.6]) strip(0.1, 0.7, 14, x, 0.6, 0, p * 0.5);
  strip(9, 1.6, 0.1, 0, 1.6, 9.6, p * 0.35);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    (mesh.material as THREE.Material | undefined)?.dispose();
  });
  return target;
}

/** Dispose everything under an object except shared toy-car parts. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o.userData.shared) return;
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const m of [mesh.material ?? []].flat()) {
      const map = (m as THREE.MeshBasicMaterial).map;
      if (map?.userData.own) map.dispose();
      m.dispose();
    }
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
}
