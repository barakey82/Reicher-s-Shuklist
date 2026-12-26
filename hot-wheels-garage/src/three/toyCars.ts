import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BodyType } from '../lib/types';

// Toy cars built from code, one per body shape. They fill in while the real
// model of a scanned car is being made, and for cars that never get one.
// z is forward, y is up, wheels touch y = 0, and a car is about 2.2 long.

type Finish = 'paint' | 'accent' | 'glass' | 'trim' | 'chrome' | 'light';
type Point = [number, number];

interface Wheel {
  x: number;
  z: number;
  r: number;
  w: number;
}

interface Shape {
  half: number; // half length
  width: number; // half width
  floor: number;
  top: Point[]; // [z, height] along the car
  wheels: { front: number; back: number; r: number; rBack?: number };
  cabin: { front: number; roofFront: number; roofBack: number; back: number; height: number; belt?: number; roof?: number };
  stripe?: boolean;
  extras: (bag: Bag, at: (z: number) => number) => void;
}

/** Collects pieces by finish, then welds each finish into one geometry. */
class Bag {
  private pieces = new Map<Finish, THREE.BufferGeometry[]>();

  add(finish: Finish, geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0, color = 0x15171c, tilt = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    if (tilt) g.rotateX(tilt);
    g.translate(x, y, z);
    if (finish === 'trim' || finish === 'light') {
      const c = new THREE.Color(color);
      const n = g.attributes.position.count;
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    }
    this.pieces.set(finish, [...(this.pieces.get(finish) ?? []), g]);
  }

  /** The same piece on both sides of the car. */
  pair(finish: Finish, geometry: THREE.BufferGeometry, x: number, y: number, z: number, color?: number, tilt?: number) {
    this.add(finish, geometry, x, y, z, color, tilt);
    this.add(finish, geometry, -x, y, z, color, tilt);
  }

  weld() {
    return [...this.pieces].map(([finish, list]) => [finish, mergeGeometries(list)!] as const);
  }
}

const box = (w: number, h: number, d: number, r = 0.02) => {
  const shape = new THREE.Shape();
  const [x, y] = [w / 2 - r, h / 2 - r];
  shape.absarc(x, y, r, 0, Math.PI / 2);
  shape.absarc(-x, y, r, Math.PI / 2, Math.PI);
  shape.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  shape.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, d - r), bevelEnabled: true, bevelSize: 0, bevelThickness: r / 2, bevelSegments: 1, curveSegments: 4 });
  return g.translate(0, 0, -(d - r) / 2);
};
const pipe = (r: number, length: number, axis: 'x' | 'y' | 'z' = 'z', seg = 14) => {
  const g = new THREE.CylinderGeometry(r, r, length, seg);
  return axis === 'y' ? g : axis === 'z' ? g.rotateX(Math.PI / 2) : g.rotateZ(Math.PI / 2);
};

/** Smooth curve through points without overshooting them. */
function smooth(points: Point[]) {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined || b === undefined) return a ?? b ?? 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (z: number) => {
    if (z <= p[0][0]) return p[0][1];
    const i = p.findIndex((q) => q[0] >= z);
    if (i < 0) return p[p.length - 1][1];
    const h = p[i][0] - p[i - 1][0];
    const t = (z - p[i - 1][0]) / h;
    const [y0, y1] = [p[i - 1][1], p[i][1]];
    return y0 + (y1 - y0) * (3 * t * t - 2 * t ** 3) + h * (m[i - 1] * (t ** 3 - 2 * t * t + t) + m[i] * (t ** 3 - t * t));
  };
}

/** The lower body: cross-sections along the car, with arches cut for the wheels. */
function addBody(bag: Bag, s: Shape, at: (z: number) => number) {
  const stations = 110;
  const ring = 13;
  const mid = (z: number) => s.floor + (at(z) - s.floor) * 0.48;
  const width = (z: number) => s.width * (1 - 0.3 * Math.abs(z / s.half) ** 12 - 0.03 * Math.abs(z / s.half) ** 2);
  const lift = (z: number) => {
    let y = s.floor + 0.1 * Math.abs(z / s.half) ** 12;
    for (const [wz, r] of [[s.wheels.front, s.wheels.r], [s.wheels.back, s.wheels.rBack ?? s.wheels.r]]) {
      const arch = r * 1.17;
      const d = Math.abs(z - wz);
      if (d < arch) y = Math.max(y, r + Math.sqrt(arch * arch - d * d) * 0.98);
    }
    return y;
  };
  const point = (i: number, k: number): THREE.Vector3 => {
    // Stations bunch up at the ends so nose and tail are rounded
    const u = (i / stations) * 2 - 1;
    const z = s.half * (0.86 * u + 0.14 * Math.sin((u * Math.PI) / 2));
    const h = at(z) - 0.09 * Math.abs(z / s.half) ** 14;
    const w = width(z);
    const low = Math.min(lift(z), h - 0.05);
    const m = Math.min(Math.max(mid(z), low + 0.01), h - 0.03);
    if (k === 0) return new THREE.Vector3(w * 0.95, low, z);
    const a = ((k - 1) / (ring - 1)) * (Math.PI / 2);
    return new THREE.Vector3(w * Math.cos(a) ** 0.32, m + (h - m) * Math.sin(a) ** 0.36, z);
  };
  const paint: number[] = [];
  const accent: number[] = [];
  const quad = (out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    for (const v of [a, b, c, a, c, d]) out.push(v.x, v.y, v.z);
  };
  const flip = (v: THREE.Vector3) => new THREE.Vector3(-v.x, v.y, v.z);
  for (let i = 0; i < stations; i++) {
    for (let k = 0; k < ring; k++) {
      const [a, b, c, d] = [point(i, k), point(i, k + 1), point(i + 1, k + 1), point(i + 1, k)];
      quad(paint, a, b, c, d);
      quad(paint, flip(d), flip(c), flip(b), flip(a));
    }
  }
  for (const [i, order] of [[0, 1], [stations, -1]] as const) {
    for (let k = 0; k < ring; k++) {
      const [a, b] = [point(i, k), point(i, k + 1)];
      if (order > 0) quad(paint, flip(a), flip(b), b, a);
      else quad(paint, a, b, flip(b), flip(a));
    }
  }
  if (s.stripe) {
    for (let i = 0; i < stations; i++) {
      const [z0, z1] = [point(i, ring).z, point(i + 1, ring).z];
      const [y0, y1] = [point(i, ring).y + 0.004, point(i + 1, ring).y + 0.004];
      for (const x of [0.1, -0.02]) quad(accent, new THREE.Vector3(x, y0, z0), new THREE.Vector3(x - 0.08, y0, z0), new THREE.Vector3(x - 0.08, y1, z1), new THREE.Vector3(x, y1, z1));
    }
  }
  const mesh = (data: number[], crease: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
    return toCreasedNormals(g, crease);
  };
  bag.add('paint', mesh(paint, 0.75));
  if (accent.length) bag.add('accent', mesh(accent, 0.5));
  // Door lines and handles
  const [d0, d1] = [s.cabin.front - 0.1, Math.max(s.cabin.roofBack + 0.02, s.wheels.back + 0.3)];
  for (const z of [d0, d1]) bag.pair('trim', box(0.012, at(z) - s.floor - 0.15, 0.011, 0.004), width(z) - 0.005, (at(z) + s.floor) / 2 + 0.015, z, 0x0b0c10);
  bag.pair('chrome', box(0.014, 0.018, 0.09, 0.005), width(d1) - 0.002, at(d1) - 0.1, d1 + 0.1);
  // Underbody, dark so the arches read as openings
  bag.add('trim', box(s.width * 1.5, 0.2, s.half * 1.82), 0, s.floor + 0.12, 0, 0x08090c);
}

/** Windows, pillars and roof. */
function addCabin(bag: Bag, s: Shape, at: (z: number) => number) {
  const c = s.cabin;
  const belt = s.width * (c.belt ?? 0.88);
  const roof = s.width * (c.roof ?? 0.68);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const glass: number[] = [];
  const paint: number[] = [];
  const accent: number[] = [];
  const sink = 0.03;
  const patch = (nu: number, nv: number, p: (u: number, v: number) => THREE.Vector3, pick: (u: number, v: number) => number[]) => {
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const [a, b, d, e] = [p(i / nu, j / nv), p((i + 1) / nu, j / nv), p((i + 1) / nu, (j + 1) / nv), p(i / nu, (j + 1) / nv)];
        for (const v of [a, b, d, a, d, e]) pick((i + 0.5) / nu, (j + 0.5) / nv).push(v.x, v.y, v.z);
      }
    }
  };
  const lerp = THREE.MathUtils.lerp;
  const bulge = (u: number) => Math.sin(Math.PI * u);
  // Side: u runs back to front, v goes up. Both sides mirrored.
  const side = (sx: number) => (u: number, v: number) => {
    const z = lerp(lerp(c.back, c.front, u), lerp(c.roofBack, c.roofFront, u), v);
    const base = at(lerp(c.back, c.front, u)) - sink;
    return V(sx * (lerp(belt, roof, v) + 0.02 * bulge(v)), lerp(base, c.height, v), z);
  };
  const long = c.roofFront - c.roofBack > 0.5;
  const pillar = (u: number, v: number) => (v > 0.88 || u < 0.09 || u > 0.94 || Math.abs(u - 0.5) < 0.025 || (long && Math.abs(u - 0.26) < 0.02) ? paint : glass);
  patch(40, 9, (u, v) => side(1)(1 - u, v), (u, v) => pillar(1 - u, v));
  patch(40, 9, side(-1), pillar);
  // Windscreen and rear window
  const screen = (dir: 1 | -1) => (u: number, v: number) => {
    const [z0, z1] = dir > 0 ? [c.front, c.roofFront] : [c.back, c.roofBack];
    const x = lerp(-1, 1, u) * (lerp(belt, roof, v) + 0.02 * bulge(v)) * dir;
    return V(x, lerp(at(z0) - sink, c.height, v) + 0.02 * bulge(u) * v, lerp(z0, z1, v) + dir * 0.07 * bulge(u) * (1 - v * 0.5));
  };
  const frame = (u: number, v: number) => (u < 0.06 || u > 0.94 || v > 0.91 ? paint : glass);
  patch(18, 11, screen(1), frame);
  patch(18, 11, screen(-1), frame);
  // Roof
  patch(18, 10, (u, v) => {
    const x = lerp(-roof, roof, u);
    const z = lerp(c.roofFront + 0.035 * bulge(u), c.roofBack - 0.035 * bulge(u), v);
    return V(x, c.height + 0.02 * bulge(u) + 0.018 * bulge(v) * bulge(u), z);
  }, (u) => (s.stripe && Math.abs(Math.abs(lerp(-roof, roof, u)) - 0.06) < 0.04 ? accent : paint));
  for (const [finish, data] of [['glass', glass], ['paint', paint], ['accent', accent]] as const) {
    if (!data.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
    bag.add(finish, toCreasedNormals(g, 0.9));
  }
}

function addFace(bag: Bag, s: Shape, at: (z: number) => number, o: { lamp?: 'slim' | 'round' | 'block'; grille?: number; tail?: 'bar' | 'pair' } = {}) {
  const front = s.half - 0.02;
  const y = s.floor + (at(front - 0.05) - s.floor) * 0.66;
  const x = s.width * 0.56;
  const lamp = o.lamp === 'round' ? pipe(0.055, 0.05) : o.lamp === 'block' ? box(0.15, 0.08, 0.05) : box(0.19, 0.035, 0.05, 0.012);
  bag.pair('light', lamp, x, y, front - 0.035, 0xfff4d6);
  bag.add('trim', box(s.width * (o.grille ?? 0.8), 0.075, 0.05), 0, s.floor + 0.085, front + 0.004, 0x07080a);
  if (o.lamp !== 'slim') bag.add('chrome', box(s.width * 0.72, 0.022, 0.05, 0.008), 0, y, front - 0.006);
  const back = -s.half + 0.02;
  const ty = s.floor + (at(back + 0.05) - s.floor) * 0.66;
  if (o.tail === 'bar') bag.add('light', box(s.width * 1.35, 0.03, 0.05, 0.01), 0, ty, back + 0.01, 0xff1a26);
  else bag.pair('light', box(0.16, 0.06, 0.05), x, ty, back + 0.025, 0xff1a26);
  bag.add('trim', box(s.width * 1.2, 0.075, 0.05), 0, s.floor + 0.075, back + 0.005, 0x07080a);
  bag.pair('chrome', pipe(0.026, 0.1), s.width * 0.5, s.floor + 0.05, back - 0.02);
  bag.pair('paint', box(0.09, 0.05, 0.06), s.width * 0.97, at(s.cabin.front - 0.12) + 0.05, s.cabin.front - 0.14); // mirrors
}

const wing = (bag: Bag, width: number, y: number, z: number, base: number, finish: Finish = 'paint') => {
  bag.add(finish, box(width * 1.9, 0.022, 0.2, 0.01), 0, y, z, undefined, -0.1);
  bag.pair('trim', box(0.025, y - base, 0.09, 0.008), width * 0.6, (y + base) / 2, z + 0.02);
  bag.pair(finish, box(0.018, 0.09, 0.22, 0.008), width * 0.95, y, z);
};

const SHAPES: Partial<Record<BodyType, Shape>> = {
  sports: {
    half: 1.12, width: 0.5, floor: 0.085,
    top: [[-1.12, 0.46], [-0.85, 0.52], [-0.5, 0.51], [0, 0.42], [0.45, 0.4], [0.7, 0.385], [0.95, 0.3], [1.12, 0.22]],
    wheels: { front: 0.7, back: -0.68, r: 0.195, rBack: 0.21 },
    cabin: { front: 0.52, roofFront: 0.08, roofBack: -0.2, back: -0.82, height: 0.655, roof: 0.6 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'slim', tail: 'bar' });
      wing(bag, 0.46, 0.68, -0.98, 0.48);
      bag.pair('trim', box(0.02, 0.1, 0.24, 0.008), 0.492, 0.31, -0.3, 0x07080a); // side intakes
      bag.add('trim', box(0.92, 0.02, 0.14, 0.008), 0, 0.075, 1.08, 0x0b0c10); // splitter
    },
  },
  muscle: {
    half: 1.14, width: 0.49, floor: 0.12, stripe: true,
    top: [[-1.14, 0.45], [-0.95, 0.5], [-0.6, 0.51], [-0.2, 0.46], [0.3, 0.455], [0.9, 0.44], [1.14, 0.4]],
    wheels: { front: 0.72, back: -0.66, r: 0.2, rBack: 0.215 },
    cabin: { front: 0.24, roofFront: -0.04, roofBack: -0.36, back: -0.82, height: 0.715, roof: 0.7 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'round', grille: 1.2 });
      bag.add('trim', box(0.24, 0.06, 0.34), 0, 0.475, 0.56, 0x101217);
      bag.add('paint', box(0.86, 0.03, 0.12, 0.012), 0, 0.515, -1.05);
      bag.pair('chrome', pipe(0.022, 0.7), 0.47, 0.13, 0.02);
    },
  },
  street: {
    half: 1.1, width: 0.47, floor: 0.115,
    top: [[-1.1, 0.42], [-0.9, 0.465], [-0.5, 0.465], [0, 0.44], [0.5, 0.42], [0.9, 0.375], [1.1, 0.3]],
    wheels: { front: 0.68, back: -0.64, r: 0.185 },
    cabin: { front: 0.42, roofFront: 0.05, roofBack: -0.38, back: -0.8, height: 0.725, roof: 0.72 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'block', tail: 'bar' });
      wing(bag, 0.4, 0.58, -0.98, 0.44);
    },
  },
  hatch: {
    half: 0.98, width: 0.47, floor: 0.12,
    top: [[-0.98, 0.5], [-0.7, 0.52], [0, 0.49], [0.45, 0.47], [0.8, 0.42], [0.98, 0.34]],
    wheels: { front: 0.6, back: -0.6, r: 0.19 },
    cabin: { front: 0.46, roofFront: 0.12, roofBack: -0.66, back: -0.92, height: 0.83, roof: 0.76 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'round' });
      bag.add('paint', box(0.7, 0.025, 0.16, 0.01), 0, 0.845, -0.74);
    },
  },
  suv: {
    half: 1.06, width: 0.5, floor: 0.22,
    top: [[-1.06, 0.62], [-0.7, 0.63], [0, 0.61], [0.45, 0.6], [0.85, 0.57], [1.06, 0.5]],
    wheels: { front: 0.66, back: -0.66, r: 0.25 },
    cabin: { front: 0.4, roofFront: 0.16, roofBack: -0.82, back: -0.99, height: 1.0, roof: 0.8, belt: 0.92 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'block', grille: 1.1 });
      bag.pair('chrome', pipe(0.016, 0.95), 0.33, 1.05, -0.32);
      bag.add('trim', pipe(0.2, 0.1, 'z', 24), 0, 0.55, -1.08, 0x0c0d11); // spare wheel
      bag.add('chrome', pipe(0.1, 0.12, 'z', 20), 0, 0.55, -1.09);
    },
  },
  truck: {
    half: 1.16, width: 0.5, floor: 0.24,
    top: [[-1.16, 0.56], [-0.9, 0.57], [0, 0.6], [0.45, 0.61], [0.95, 0.59], [1.16, 0.53]],
    wheels: { front: 0.72, back: -0.68, r: 0.265 },
    cabin: { front: 0.46, roofFront: 0.24, roofBack: -0.16, back: -0.26, height: 1.0, roof: 0.78, belt: 0.92 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'block', grille: 1.2 });
      bag.pair('paint', box(0.07, 0.17, 0.84), 0.42, 0.61, -0.7);
      bag.add('paint', box(0.86, 0.17, 0.06), 0, 0.61, -1.09);
      bag.add('trim', box(0.78, 0.02, 0.8, 0.008), 0, 0.585, -0.68, 0x0c0d11);
      bag.pair('chrome', pipe(0.025, 0.42, 'y'), 0.3, 0.8, -0.36);
      bag.add('chrome', pipe(0.025, 0.62, 'x'), 0, 1.0, -0.36);
      for (const x of [-0.2, 0, 0.2]) bag.add('light', pipe(0.045, 0.04), x, 1.05, -0.33, 0xfff4d6);
    },
  },
  van: {
    half: 1.08, width: 0.49, floor: 0.13,
    top: [[-1.08, 0.55], [0, 0.55], [0.7, 0.53], [0.95, 0.47], [1.08, 0.38]],
    wheels: { front: 0.68, back: -0.64, r: 0.19 },
    cabin: { front: 0.86, roofFront: 0.52, roofBack: -0.98, back: -1.04, height: 1.0, roof: 0.84, belt: 0.94 },
    extras(bag, at) {
      addFace(bag, this, at, { lamp: 'round' });
      bag.pair('accent', box(0.012, 0.05, 1.7, 0.005), 0.492, 0.42, -0.08);
      bag.add('accent', box(0.3, 0.09, 1.0), 0, 1.06, -0.25);
    },
  },
};

const WHEELS: Partial<Record<BodyType, Wheel[]>> = {
  race: [{ x: 0.46, z: 0.72, r: 0.19, w: 0.19 }, { x: 0.46, z: -0.72, r: 0.215, w: 0.25 }],
  hotrod: [{ x: 0.42, z: 0.8, r: 0.17, w: 0.12 }, { x: 0.45, z: -0.6, r: 0.29, w: 0.25 }],
};

/** A tube-shaped body from [z, half width, bottom, top] stations. */
function hull(stations: [number, number, number, number][], power = 0.55) {
  const w = smooth(stations.map((s) => [s[0], s[1]]));
  const lo = smooth(stations.map((s) => [s[0], s[2]]));
  const hi = smooth(stations.map((s) => [s[0], s[3]]));
  const [z0, z1] = [stations[0][0], stations[stations.length - 1][0]];
  const [n, m] = [60, 28];
  const pos: number[] = [];
  const at = (i: number, k: number) => {
    const z = z0 + ((z1 - z0) * i) / n;
    const a = (k / m) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const cy = (lo(z) + hi(z)) / 2;
    return [w(z) * Math.sign(c) * Math.abs(c) ** power, cy + ((hi(z) - lo(z)) / 2) * Math.sign(s) * Math.abs(s) ** power, z];
  };
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) {
      const [a, b, c, d] = [at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k)];
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  for (const [i, order] of [[0, 1], [n, -1]] as const) {
    const [zc] = [at(i, 0)[2]];
    const cy = (lo(zc) + hi(zc)) / 2;
    for (let k = 0; k < m; k++) {
      const [a, b] = order > 0 ? [at(i, k + 1), at(i, k)] : [at(i, k), at(i, k + 1)];
      pos.push(0, cy, zc, ...a, ...b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return toCreasedNormals(g, 0.8);
}

function buildRace(bag: Bag) {
  bag.add('paint', hull([[-1.0, 0.09, 0.16, 0.4], [-0.6, 0.15, 0.1, 0.52], [-0.25, 0.2, 0.08, 0.5], [0.15, 0.19, 0.08, 0.4], [0.7, 0.12, 0.1, 0.32], [1.12, 0.06, 0.1, 0.2]]));
  for (const x of [-0.27, 0.27]) bag.add('paint', hull([[-0.55, 0.06, 0.09, 0.22], [-0.2, 0.13, 0.07, 0.34], [0.12, 0.13, 0.07, 0.36], [0.2, 0.11, 0.09, 0.33]]), x);
  bag.pair('trim', box(0.17, 0.17, 0.02), 0.27, 0.215, 0.205, 0x050608);
  bag.add('trim', box(0.72, 0.025, 1.3), 0, 0.075, -0.15, 0x0b0c10);
  bag.add('trim', new THREE.SphereGeometry(0.15, 20, 12).scale(0.95, 0.35, 1.5), 0, 0.44, 0.02, 0x07080a); // cockpit
  bag.add('accent', new THREE.SphereGeometry(0.085, 20, 14), 0, 0.5, -0.03); // helmet
  bag.add('glass', new THREE.SphereGeometry(0.087, 20, 8, 0, Math.PI * 2, 1.25, 0.45), 0, 0.5, -0.025);
  bag.add('trim', new THREE.TorusGeometry(0.15, 0.016, 8, 24, Math.PI).rotateX(-Math.PI / 2 - 0.12), 0, 0.55, 0.02, 0x14161b); // halo
  bag.add('trim', pipe(0.015, 0.16, 'y'), 0, 0.48, 0.16, 0x14161b, 0.3);
  bag.add('trim', box(0.16, 0.13, 0.04), 0, 0.55, -0.2, 0x07080a); // air box
  bag.add('accent', box(1.0, 0.022, 0.2, 0.01), 0, 0.09, 1.08);
  bag.add('accent', box(0.92, 0.018, 0.1, 0.008), 0, 0.14, 1.0);
  bag.pair('paint', box(0.018, 0.13, 0.26, 0.008), 0.5, 0.13, 1.05);
  bag.add('accent', box(0.8, 0.025, 0.2, 0.01), 0, 0.62, -1.02, undefined, -0.15);
  bag.add('accent', box(0.8, 0.02, 0.1, 0.008), 0, 0.67, -1.1, undefined, -0.35);
  bag.pair('paint', box(0.02, 0.34, 0.28, 0.008), 0.4, 0.53, -1.04);
  bag.add('trim', box(0.03, 0.26, 0.1, 0.01), 0, 0.48, -1.0);
  bag.add('light', box(0.06, 0.07, 0.03, 0.01), 0, 0.27, -1.01, 0xff1a26);
  for (const z of [0.72, 0.62, -0.68, -0.78]) bag.add('trim', pipe(0.012, 0.8, 'x', 8), 0, z > 0 ? 0.21 : 0.24, z, 0x1a1d24);
}

function buildHotRod(bag: Bag) {
  bag.add('paint', hull([[-0.92, 0.22, 0.2, 0.46], [-0.7, 0.31, 0.16, 0.56], [-0.3, 0.32, 0.15, 0.56], [0.1, 0.27, 0.16, 0.5], [0.34, 0.2, 0.17, 0.44]], 0.4));
  const shape: Shape = { half: 1, width: 0.32, floor: 0.16, top: [[-1, 0.54], [1, 0.54]], wheels: { front: 9, back: 9, r: 0.1 }, cabin: { front: 0.02, roofFront: -0.08, roofBack: -0.55, back: -0.68, height: 0.78, belt: 0.94, roof: 0.84 }, extras() {} };
  addCabin(bag, shape, () => 0.54);
  bag.pair('trim', box(0.05, 0.07, 1.3), 0.13, 0.17, 0.35, 0x1a1d24); // rails
  bag.add('chrome', box(0.24, 0.22, 0.36), 0, 0.31, 0.5); // engine
  for (const x of [-0.13, 0.13]) bag.add('chrome', box(0.08, 0.07, 0.34), x, 0.44, 0.5, undefined, 0);
  bag.add('trim', box(0.16, 0.09, 0.26), 0, 0.5, 0.5, 0x101217);
  bag.add('chrome', box(0.2, 0.09, 0.16), 0, 0.59, 0.52);
  bag.add('light', box(0.16, 0.05, 0.015, 0.008), 0, 0.59, 0.606, 0xff3b1f);
  for (let i = 0; i < 4; i++) bag.pair('chrome', pipe(0.02, 0.2, 'x', 10).rotateZ(-0.5), 0.2, 0.36, 0.37 + i * 0.09);
  bag.pair('chrome', pipe(0.03, 0.75), 0.33, 0.21, -0.02);
  bag.add('accent', box(0.3, 0.32, 0.07, 0.03), 0, 0.36, 0.8); // radiator shell
  bag.add('trim', box(0.22, 0.24, 0.02), 0, 0.35, 0.835, 0x07080a);
  for (let i = -2; i <= 2; i++) bag.add('chrome', box(0.012, 0.22, 0.02, 0.004), i * 0.04, 0.35, 0.842);
  bag.pair('chrome', new THREE.SphereGeometry(0.065, 16, 12), 0.22, 0.4, 0.8);
  bag.pair('light', new THREE.SphereGeometry(0.05, 14, 10), 0.22, 0.4, 0.83, 0xfff4d6);
  bag.add('chrome', pipe(0.022, 0.74, 'x'), 0, 0.17, 0.8);
  bag.add('chrome', pipe(0.03, 0.78, 'x'), 0, 0.29, -0.6);
  bag.pair('light', pipe(0.035, 0.04), 0.17, 0.36, -0.925, 0xff1a26);
}

/** One wheel, centred, its outside facing +x. */
function addWheel(bag: Bag, w: Wheel, side: 1 | -1, x = 0, y = 0, z = 0) {
  const { r } = w;
  const h = w.w / 2;
  const turn = (g: THREE.BufferGeometry) => (side > 0 ? g : g.rotateY(Math.PI));
  const tyre = new THREE.LatheGeometry([[r * 0.66, -h], [r * 0.9, -h], [r, -h * 0.6], [r, h * 0.6], [r * 0.9, h], [r * 0.66, h], [r * 0.64, h * 0.6]].map(([a, b]) => new THREE.Vector2(a, b)), 30).rotateZ(-Math.PI / 2);
  bag.add('trim', turn(tyre), x, y, z, 0x121318);
  bag.add('light', turn(new THREE.TorusGeometry(r * 0.76, r * 0.022, 6, 32).rotateY(Math.PI / 2).translate(h * 1.0, 0, 0)), x, y, z, 0xc92a10); // red line
  bag.add('trim', turn(pipe(r * 0.66, w.w * 0.5, 'x', 26)), x, y, z, 0x0a0b0e);
  bag.add('chrome', turn(new THREE.TorusGeometry(r * 0.62, r * 0.055, 8, 32).rotateY(Math.PI / 2).translate(h * 0.9, 0, 0)), x, y, z);
  for (let i = 0; i < 5; i++) {
    const spoke = box(w.w * 0.14, r * 0.62, r * 0.17, 0.006).translate(h * 0.75, r * 0.32, 0).rotateX((i * Math.PI * 2) / 5);
    bag.add('chrome', turn(spoke), x, y, z);
  }
  bag.add('chrome', turn(pipe(r * 0.15, w.w * 0.3, 'x', 14).translate(h * 0.7, 0, 0)), x, y, z);
}

function wheelsOf(type: BodyType): Wheel[] {
  const s = SHAPES[type];
  if (!s) return WHEELS[type]!;
  const w = 0.15;
  const x = s.width - w / 2 + 0.012;
  return [{ x, z: s.wheels.front, r: s.wheels.r, w }, { x, z: s.wheels.back, r: s.wheels.rBack ?? s.wheels.r, w: w + 0.02 }];
}

type Pieces = (readonly [Finish, THREE.BufferGeometry])[];
const cache = new Map<string, Pieces>();
const cached = (key: string, make: (bag: Bag) => void) => {
  let pieces = cache.get(key);
  if (!pieces) {
    const bag = new Bag();
    make(bag);
    cache.set(key, (pieces = bag.weld()));
  }
  return pieces;
};

function addShape(bag: Bag, type: BodyType) {
  const s = SHAPES[type];
  if (type === 'race') return buildRace(bag);
  if (type === 'hotrod' || !s) return buildHotRod(bag);
  const at = smooth(s.top);
  addBody(bag, s, at);
  addCabin(bag, s, at);
  s.extras(bag, at);
}

// Shared by every toy car; only the paint and accent colours differ per car.
const SHARED: Record<'glass' | 'trim' | 'chrome' | 'light', THREE.Material> = {
  glass: new THREE.MeshStandardMaterial({ color: 0x0a0e15, roughness: 0.06, metalness: 0.55, envMapIntensity: 1.3 }),
  trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.16, metalness: 1 }),
  light: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
};

const paints = new Map<string, THREE.Material>();
function paint(hex: string) {
  let m = paints.get(hex);
  if (!m) paints.set(hex, (m = new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.55, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.06 })));
  return m;
}

/**
 * A toy car in the given shape and colours. With `spin`, each wheel is its own
 * object, listed in userData.wheels with its radius in userData.r.
 */
export function makeToyCar(type: BodyType, color: string, accent: string, spin = false): THREE.Group {
  const car = new THREE.Group();
  const material = (f: Finish) => (f === 'paint' ? paint(color) : f === 'accent' ? paint(accent) : SHARED[f]);
  const fill = (into: THREE.Object3D, pieces: Pieces) => pieces.forEach(([f, g]) => into.add(new THREE.Mesh(g, material(f))));
  const wheels = wheelsOf(type);
  if (!spin) {
    fill(car, cached(type, (bag) => {
      addShape(bag, type);
      for (const w of wheels) for (const s of [1, -1] as const) addWheel(bag, w, s, w.x * s, w.r, w.z);
    }));
    return car;
  }
  fill(car, cached(`${type}:body`, (bag) => addShape(bag, type)));
  car.userData.wheels = wheels.flatMap((w, i) =>
    ([1, -1] as const).map((s) => {
      const wheel = new THREE.Group();
      wheel.position.set(w.x * s, w.r, w.z);
      wheel.userData.r = w.r;
      fill(wheel, cached(`${type}:wheel${i}${s}`, (bag) => addWheel(bag, w, s)));
      car.add(wheel);
      return wheel;
    }),
  );
  return car;
}
