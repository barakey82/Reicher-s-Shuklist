import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoomStyle } from '../lib/types';
import type { GarageLayout } from './layout';
import type { FloorLook } from './mirrorFloor';

export interface RoomLook {
  light: 'dark' | 'white';
  haze: number;
  hazeDensity: number;
  floor: FloorLook;
  height: number;
  sky: number;
  ground: number;
  ambient: number;
  sun: number;
  envPower: number;
  stand: number;
  standMetal: number;
  sign: string;
  signGlow: string;
  shadow: number;
}

export const ROOM_LOOKS: Record<RoomStyle, RoomLook> = {
  led: {
    light: 'dark', haze: 0x0d1118, hazeDensity: 0.02, height: 5.6,
    floor: { color: 0x141a23, shine: 0.62, blur: 0.0035, seam: 3.4, seamColor: 0x05070a, seamStrength: 0.7 },
    sky: 0xc9dcff, ground: 0x1a1f28, ambient: 0.7, sun: 1.2, envPower: 0.9, stand: 0x1a1f29, standMetal: 0.7, sign: '#ffe9d6', signGlow: '#ff6a13', shadow: 0.75,
  },
  arches: {
    light: 'white', haze: 0xc9ced6, hazeDensity: 0.012, height: 6,
    floor: { color: 0xb9bec7, shine: 0.34, blur: 0.0028, seam: 100, seamColor: 0xffffff, seamStrength: 0 },
    sky: 0xffffff, ground: 0xb7bcc4, ambient: 1.1, sun: 1.3, envPower: 0.5, stand: 0xf2f3f5, standMetal: 0.05, sign: '#e2480a', signGlow: 'transparent', shadow: 0.42,
  },
  flow: {
    light: 'white', haze: 0xb9bbbc, hazeDensity: 0.013, height: 6.2,
    floor: { color: 0x7d8186, shine: 0.42, blur: 0.004, seam: 100, seamColor: 0xffffff, seamStrength: 0 },
    sky: 0xfffaf2, ground: 0x9a9b9b, ambient: 1, sun: 1.4, envPower: 0.5, stand: 0xe9e9e6, standMetal: 0.05, sign: '#e2480a', signGlow: 'transparent', shadow: 0.5,
  },
};

export interface RoomParts {
  /** Always visible. */
  solid: THREE.Group;
  /** Hidden when the camera looks down from above. */
  ceiling: THREE.Group;
}

const glowing = (r: number, g = r, b = r) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), fog: true });
const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const weld = (list: THREE.BufferGeometry[], material: THREE.Material) => {
  const mesh = new THREE.Mesh(mergeGeometries(list)!, material);
  list.forEach((g) => g.dispose());
  return mesh;
};

/** A flat strip following points; `across` gives its width direction. */
function strip(points: THREE.Vector3[], across: (i: number) => THREE.Vector3) {
  const pos: number[] = [];
  const index: number[] = [];
  points.forEach((p, i) => {
    const a = across(i);
    pos.push(p.x - a.x, p.y - a.y, p.z - a.z, p.x + a.x, p.y + a.y, p.z + a.z);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(points.length * 4).fill(0), 2));
  return g;
}

const wall = (width: number, height: number, x: number, z: number, turn: number, material: THREE.Material) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.set(x, height / 2, z);
  mesh.rotation.y = turn;
  return mesh;
};

function frame(layout: GarageLayout) {
  const { halfWidth, front, back } = layout;
  const depth = front - back + 4;
  return { half: halfWidth, back, depth, mid: back + depth / 2, end: back + depth };
}

/** Dark glass room with straight light lines on the ceiling and floor. */
function ledRoom(layout: GarageLayout, height: number): RoomParts {
  const { half, back, depth, mid } = frame(layout);
  const [solid, ceiling] = [new THREE.Group(), new THREE.Group()];
  const glass = new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.18, metalness: 0.6 });
  solid.add(wall(depth, height, -half, mid, Math.PI / 2, glass), wall(depth, height, half, mid, -Math.PI / 2, glass));
  solid.add(wall(half * 2, height, 0, back, 0, new THREE.MeshStandardMaterial({ color: 0x232b38, roughness: 0.55, metalness: 0.3 })));
  const posts: THREE.BufferGeometry[] = [];
  for (let z = back + 1.7; z < back + depth; z += 3.4) for (const x of [-half + 0.03, half - 0.03]) posts.push(bar(0.05, height, 0.06, x, height / 2, z));
  solid.add(weld(posts, new THREE.MeshStandardMaterial({ color: 0x2c3544, roughness: 0.4, metalness: 0.8 })));
  const lines = [bar(0.04, 0.07, depth, -half + 0.05, 3.1, mid), bar(0.04, 0.07, depth, half - 0.05, 3.1, mid)];
  // Slatted feature wall behind the track
  for (let y = 0.8; y < 3.5; y += 0.42) lines.push(bar(half * 0.62, 0.02, 0.03, 0, y, back + 0.04));
  solid.add(weld(lines, glowing(0.75, 0.85, 1)));
  const lane = Math.min(half - 1.6, 3.4 * 0.5 + 0.0 + 1.7 * Math.max(0, Math.round(half / 3.4) - 1));
  solid.add(weld([bar(0.075, 0.012, depth - 1, -lane, 0.006, mid), bar(0.075, 0.012, depth - 1, lane, 0.006, mid)], glowing(1.3, 1.4, 1.55)));

  const top = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, depth).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a202b, roughness: 0.32, metalness: 0.55 }));
  top.position.set(0, height, mid);
  const lights = [bar(0.17, 0.05, depth, -lane, height - 0.03, mid), bar(0.17, 0.05, depth, lane, height - 0.03, mid)];
  for (let z = back + 1.4; z < back + depth; z += 7.4) lights.push(bar(lane * 2, 0.05, 0.17, 0, height - 0.03, z));
  const spots: THREE.BufferGeometry[] = [];
  for (let z = back + 0.9; z < back + depth; z += 1.85) {
    for (let x = -Math.floor(half / 1.7) * 1.7; x < half; x += 1.7) if (Math.abs(Math.abs(x) - lane) > 0.3) spots.push(bar(0.09, 0.02, 0.09, x, height - 0.012, z));
  }
  ceiling.add(top, weld(lights, glowing(2.1, 2.2, 2.4)), weld(spots, glowing(1.6, 1.6, 1.5)));
  return { solid, ceiling };
}

/** White tunnel of rounded ribs, each edged with light, over a checkered lap. */
function archRoom(layout: GarageLayout, height: number): RoomParts {
  const { half, back, mid, end } = frame(layout);
  const [solid, ceiling] = [new THREE.Group(), new THREE.Group()];
  // The rib outline from left foot, over the top, to right foot
  const outline = (inset: number) => {
    const [w, h, r] = [half - inset, height - inset, 2.4];
    const p: THREE.Vector2[] = [];
    for (let i = 0; i <= 6; i++) p.push(new THREE.Vector2(-w, ((h - r) * i) / 6));
    for (let i = 1; i <= 14; i++) p.push(new THREE.Vector2(-w + r - Math.cos((i / 14) * Math.PI * 0.5) * r, h - r + Math.sin((i / 14) * Math.PI * 0.5) * r));
    for (let i = 1; i < 10; i++) p.push(new THREE.Vector2(-w + r + ((2 * w - 2 * r) * i) / 10, h));
    for (let i = 0; i <= 14; i++) p.push(new THREE.Vector2(w - r + Math.sin((i / 14) * Math.PI * 0.5) * r, h - r + Math.cos((i / 14) * Math.PI * 0.5) * r));
    for (let i = 5; i >= 0; i--) p.push(new THREE.Vector2(w, ((h - r) * i) / 6));
    return p;
  };
  const [inner, lit, shell] = [outline(0.42), outline(0.4), outline(0)];
  const pos: number[] = [];
  const shade: number[] = [];
  const glow: number[] = [];
  type P = [number, number, number, number];
  const quad = (a: P, b: P, c: P, d: P) => {
    for (const [x, y, z, s] of [a, b, c, a, c, d]) {
      pos.push(x, y, z);
      shade.push(s, s, s * 1.01);
    }
  };
  const [pitch, thick] = [1.85, 1.0];
  for (let z = back; z < end; z += pitch) {
    for (let i = 0; i < inner.length - 1; i++) {
      const [a, b, sa, sb, la, lb] = [inner[i], inner[i + 1], shell[i], shell[i + 1], lit[i], lit[i + 1]];
      const z1 = z + thick;
      const z2 = z + pitch;
      quad([a.x, a.y, z, 0.52], [b.x, b.y, z, 0.52], [b.x, b.y, z1, 0.66], [a.x, a.y, z1, 0.66]); // rib
      quad([a.x, a.y, z1, 0.72], [b.x, b.y, z1, 0.72], [sb.x, sb.y, z1, 0.6], [sa.x, sa.y, z1, 0.6]); // its front edge
      quad([sa.x, sa.y, z1, 0.95], [sb.x, sb.y, z1, 0.95], [sb.x, sb.y, z2, 0.4], [sa.x, sa.y, z2, 0.4]); // recess, washed by the strip
      for (const [x, y, zz] of [[la.x, la.y, z1 + 0.012], [lb.x, lb.y, z1 + 0.012], [lb.x, lb.y, z1 + 0.13], [la.x, la.y, z1 + 0.012], [lb.x, lb.y, z1 + 0.13], [la.x, la.y, z1 + 0.13]]) glow.push(x, y, zz);
    }
  }
  const mesh = (data: number[], material: THREE.Material, colors?: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
    if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return new THREE.Mesh(g, material);
  };
  // Painted light, not computed: it is smooth, bright and free on any phone
  ceiling.add(mesh(pos, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), shade));
  ceiling.add(mesh(glow, new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.92, 1.75), side: THREE.DoubleSide })));
  solid.add(wall(half * 2, height, 0, back, 0, new THREE.MeshBasicMaterial({ color: 0xc4c9d1 })));
  // The ribs carry on as rings of light on the end wall
  const rings: number[] = [];
  for (const inset of [0.8, 1.15]) {
    const [p, q] = [outline(inset), outline(inset + 0.07)];
    for (let i = 0; i < p.length - 1; i++) for (const v of [p[i], q[i], p[i + 1], p[i + 1], q[i], q[i + 1]]) rings.push(v.x, v.y, back + 0.03);
  }
  solid.add(mesh(rings, new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.95, 1.85), side: THREE.DoubleSide })));

  // Checkered lap painted round the cars, and cones
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#f4f5f7';
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#14161a';
  c.fillRect(0, 0, 32, 32);
  c.fillRect(32, 32, 32, 32);
  const checks = new THREE.CanvasTexture(canvas);
  checks.userData.own = true;
  checks.colorSpace = THREE.SRGBColorSpace;
  checks.wrapS = checks.wrapT = THREE.RepeatWrapping;
  checks.anisotropy = 8;
  const [ox, oz, r] = [half - 1.25, (end - back) / 2 - 2.6, 2.6];
  const lap: THREE.Vector3[] = [];
  for (const [cx, cz, from] of [[ox - r, oz - r, 0], [-ox + r, oz - r, 1], [-ox + r, -oz + r, 2], [ox - r, -oz + r, 3]]) {
    for (let i = 0; i <= 12; i++) {
      const a = ((from + i / 12) * Math.PI) / 2;
      lap.push(new THREE.Vector3(cx + Math.cos(a) * r, 0.008, mid + 0.4 + cz + Math.sin(a) * r));
    }
  }
  lap.push(lap[0].clone());
  const ring = strip(lap, (i) => {
    const [p, q] = [lap[Math.max(0, i - 1)], lap[Math.min(lap.length - 1, i + 1)]];
    return new THREE.Vector3(q.z - p.z, 0, p.x - q.x).normalize().multiplyScalar(0.2);
  });
  let walked = 0;
  const uv = ring.attributes.uv;
  lap.forEach((p, i) => {
    if (i) walked += p.distanceTo(lap[i - 1]);
    uv.setXY(i * 2, walked * 2.5, 0);
    uv.setXY(i * 2 + 1, walked * 2.5, 1);
  });
  solid.add(new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ map: checks, side: THREE.DoubleSide })));
  const cones: THREE.BufferGeometry[] = [];
  const bands: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[-half + 2.1, end - 6.4], [half - 2.1, end - 6.4], [-half + 2.1, back + 3.2], [half - 2.1, back + 3.2]]) {
    cones.push(new THREE.CylinderGeometry(0.03, 0.17, 0.72, 20).translate(x, 0.4, z), bar(0.46, 0.05, 0.46, x, 0.03, z));
    bands.push(new THREE.CylinderGeometry(0.089, 0.122, 0.16, 20).translate(x, 0.42, z));
  }
  solid.add(weld(cones, new THREE.MeshStandardMaterial({ color: 0xff4713, roughness: 0.5 })), weld(bands, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })));
  return { solid, ceiling };
}

/** Pale gallery where light lines flow along the ceiling, wall and floor. */
function flowRoom(layout: GarageLayout, height: number): RoomParts {
  const { half, back, depth, mid, end } = frame(layout);
  const [solid, ceiling] = [new THREE.Group(), new THREE.Group()];
  const steps = Math.ceil(depth / 0.55);
  const zAt = (i: number) => back + (depth * i) / steps;
  // Everything bends along the same wave, so ceiling, wall and floor agree
  const wave = (z: number) => Math.sin((z - back) * 0.2 + 0.4) * 1.9 + Math.sin((z - back) * 0.09) * 1.2;
  const flowing = (x0: number, y: number, w: number, squeeze = 1) => {
    const pts = Array.from({ length: steps + 1 }, (_, i) => new THREE.Vector3(x0 * squeeze + wave(zAt(i)) * (1 - Math.abs(x0) / (half * 2.2)), y, zAt(i)));
    return strip(pts, () => new THREE.Vector3(w / 2, 0, 0));
  };
  const top = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, depth).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xa3a3a0 }));
  top.position.set(0, height, mid);
  const [bright, dark, floor]: THREE.BufferGeometry[][] = [[], [], []];
  const count = Math.ceil(half / 0.55);
  for (let i = -count; i <= count; i++) (i % 2 ? dark : bright).push(flowing(i * 0.62, height - 0.02, i % 2 ? 0.05 : 0.085));
  for (let i = -count; i <= count; i += 2) floor.push(flowing(i * 0.62, 0.007, 0.05));
  // The lines run on down the end wall
  const [wallBright, wallDark]: THREE.BufferGeometry[][] = [[], []];
  for (let i = -count; i <= count; i++) {
    const x = i * 0.62 + wave(back) * (1 - Math.abs(i * 0.62) / (half * 2.2));
    if (Math.abs(x) < half) (i % 2 ? wallDark : wallBright).push(bar(i % 2 ? 0.03 : 0.05, height, 0.02, x, height / 2, back + 0.02));
  }
  solid.add(weld(wallBright, glowing(1.3, 1.28, 1.22)), weld(wallDark, new THREE.MeshBasicMaterial({ color: 0xa2a29f })));
  ceiling.add(top);
  ceiling.add(new THREE.Mesh(mergeGeometries(bright)!, new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.97, 1.9), side: THREE.DoubleSide })));
  ceiling.add(new THREE.Mesh(mergeGeometries(dark)!, new THREE.MeshBasicMaterial({ color: 0x55565a, side: THREE.DoubleSide })));
  solid.add(new THREE.Mesh(mergeGeometries(floor)!, new THREE.MeshBasicMaterial({ color: 0x24262b, side: THREE.DoubleSide })));

  // Louvred wall on the right: stacked fins that swell in and out
  const pos: number[] = [];
  const shade: number[] = [];
  const fins = 13;
  const reach = (z: number, y: number) => 0.25 + 0.75 * (0.5 + 0.5 * Math.sin((z - back) * 0.24 + y * 0.55)) * (0.35 + (0.75 * y) / height);
  const quad = (list: [number, number, number, number][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z, s] = list[k];
      pos.push(x, y, z);
      shade.push(s, s, s * 0.985);
    }
  };
  for (let f = 0; f < fins; f++) {
    const [y0, y1] = [(height * f) / fins, (height * (f + 1)) / fins];
    const gap = y0 + (y1 - y0) * 0.26;
    for (let i = 0; i < steps; i++) {
      const [z0, z1] = [zAt(i), zAt(i + 1)];
      const [a0, a1] = [half - reach(z0, y0), half - reach(z1, y0)];
      const [b0, b1] = [half - reach(z0, y1), half - reach(z1, y1)];
      quad([[half, gap, z0, 0.2], [half, gap, z1, 0.2], [a1, gap, z1, 0.5], [a0, gap, z0, 0.5]]); // shaded underside
      quad([[a0, gap, z0, 0.84], [a1, gap, z1, 0.84], [b1, y1, z1, 0.98], [b0, y1, z0, 0.98]]);
      quad([[half, y0, z0, 0.16], [half, y0, z1, 0.16], [half, gap, z1, 0.2], [half, gap, z0, 0.2]]);
      quad([[b0, y1, z0, 1], [b1, y1, z1, 1], [half, y1, z1, 0.6], [half, y1, z0, 0.6]]);
    }
  }
  const fin = new THREE.BufferGeometry();
  fin.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fin.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  solid.add(new THREE.Mesh(fin, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));

  const plain = new THREE.MeshBasicMaterial({ color: 0xbdbdb9 });
  solid.add(wall(half * 2, height, 0, back, 0, plain), wall(depth, height, -half, mid, Math.PI / 2, new THREE.MeshBasicMaterial({ color: 0xb0b0ac })));
  solid.add(weld([bar(0.05, 0.09, depth, -half + 0.06, height - 0.5, mid), bar(0.05, 0.05, depth, -half + 0.05, 0.25, mid)], glowing(2, 1.95, 1.85)));
  const columns: THREE.BufferGeometry[] = [];
  for (let z = back + 1.6; z < end - 5; z += 7.4) columns.push(new THREE.CylinderGeometry(0.2, 0.2, height, 24).translate(-half + 1.1, height / 2, z));
  if (columns.length) solid.add(weld(columns, new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.5 })));
  return { solid, ceiling };
}

export function buildRoom(style: RoomStyle, layout: GarageLayout): RoomParts {
  const { height } = ROOM_LOOKS[style];
  if (style === 'arches') return archRoom(layout, height);
  if (style === 'flow') return flowRoom(layout, height);
  return ledRoom(layout, height);
}
