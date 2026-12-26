import * as THREE from 'three';
import { glowColor } from '../lib/images';
import type { Car } from '../lib/types';
import { CARD_H, CARD_W, drawCard } from './cardArt';
import { layoutFor, type GarageLayout } from './layout';

export type ViewMode = 'focus' | 'walk' | 'overview';

export interface EngineEvents {
  /** The car the camera is now on (or, in walk mode, standing next to). */
  onActive(id: string | null): void;
  /** The active car was tapped. */
  onOpen(id: string): void;
  onMode(mode: ViewMode): void;
  /** Rendering died; the app should fall back to 2D. */
  onFatal(error: unknown): void;
}

interface Spot {
  car: Car;
  key: string;
  pos: THREE.Vector3;
  card: THREE.Group;
  mirror: THREE.Mesh;
  face: THREE.MeshBasicMaterial;
  hit: THREE.Mesh;
}

interface Pose {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
}

const BG = 0x090c13;
const ORANGE = 0xff6a13;
const CARD_Y = 2.15;
const EYE = 1.75;
const FOV = 50;
const FOG = 0.03;
/** Sharp card textures are kept only for the cars closest to the camera, so a
 *  200-car garage uses no more graphics memory than a 12-car one. */
const SHARP_CARDS = 12;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = THREE.MathUtils.clamp;

function gradientTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ShowroomEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 160);
  private fog = new THREE.FogExp2(BG, FOG);
  private raycaster = new THREE.Raycaster();
  private abort = new AbortController();
  private resizer: ResizeObserver;

  private room = new THREE.Group();
  private layout: GarageLayout = layoutFor(0);
  private spots: Spot[] = [];
  private discs: THREE.InstancedMesh | null = null;
  private keyLight = new THREE.PointLight(0xffffff, 0, 9, 1.6);
  private runner!: THREE.Sprite;
  private sign: THREE.Mesh | null = null;
  private track: THREE.Curve<THREE.Vector3> | null = null;
  private shimmer: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  private softCards = new Map<string, THREE.Texture>();
  private sharpCards = new Map<string, THREE.Texture>();
  private pending = new Set<string>();
  private nextTextureCheck = 0;

  private glowTex = gradientTexture((c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,.42)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  });
  private beamTex = gradientTexture((c, s) => {
    const g = c.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, 'rgba(255,255,255,.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  });
  private discTex = gradientTexture((c, s) => {
    c.fillStyle = '#161b26';
    c.fillRect(0, 0, s, s);
    c.translate(s / 2, s / 2);
    for (let i = 0; i < 36; i++) {
      c.fillStyle = i % 9 === 0 ? '#ffffff' : '#5a657d';
      c.fillRect(s * 0.4, -s * (i % 9 === 0 ? 0.012 : 0.004), s * 0.07, s * (i % 9 === 0 ? 0.024 : 0.008));
      c.rotate(Math.PI / 18);
    }
    c.strokeStyle = '#38425a';
    c.lineWidth = s * 0.008;
    c.beginPath();
    c.arc(0, 0, s * 0.33, 0, Math.PI * 2);
    c.stroke();
  }, 512);
  private floorTex = gradientTexture((c, s) => {
    // Mostly opaque so the mirrored cards below read as a polished floor.
    c.fillStyle = 'rgba(9,12,19,.8)';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(70,120,210,.55)';
    c.lineWidth = 2;
    c.strokeRect(0, 0, s, s);
  }, 256);

  private mode: ViewMode = 'focus';
  private activeId: string | null = null;
  private pose: Pose = { pos: new THREE.Vector3(0, 3.4, 13), yaw: 0, pitch: -0.1 };
  private glide: { from: Pose; to: Pose; t: number; duration: number; lift: number } | null = null;
  private move = { x: 0, y: 0 };
  private keys = new Set<string>();
  private pan = new THREE.Vector2();
  private running = false;
  private lastTime = 0;
  private time = 0;
  private slowFrames = 0;
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement, private events: EngineEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.scene.background = new THREE.Color(BG);
    this.scene.fog = this.fog;
    this.camera.rotation.order = 'YXZ';
    this.floorTex.wrapS = this.floorTex.wrapT = THREE.RepeatWrapping;
    this.floorTex.anisotropy = 8;

    const sun = new THREE.DirectionalLight(0xdfe8ff, 1.6);
    sun.position.set(3, 8, 6);
    this.scene.add(new THREE.HemisphereLight(0x9db8ff, 0x1a120c, 1.1), sun, this.keyLight, this.room);

    this.shimmer = new THREE.Mesh(
      new THREE.PlaneGeometry(CARD_W, CARD_H),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { time: { value: 0 }, tilt: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec2 vUv; uniform float time; uniform float tilt;
          void main(){
            float d = vUv.x*.8 + vUv.y*.6;
            float sweep = fract(d*.55 - time*.12 + tilt*1.4);
            float band = smoothstep(.0,.1,sweep)*smoothstep(.26,.12,sweep);
            vec3 rainbow = .5+.5*cos(6.2831*(d*1.3+tilt*2.+vec3(0.,.33,.67)));
            gl_FragColor = vec4(rainbow*band*.3 + band*.06, 1.);
          }`,
      }),
    );
    this.shimmer.position.z = 0.075;
    this.shimmer.visible = false;
    this.shimmer.renderOrder = 5;

    this.bindInput();
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  // ---------------------------------------------------------------- public

  setCars(cars: Car[]) {
    const signature = (c: Car) => `${c.id}:${c.updatedAt}`;
    if (cars.length === this.spots.length && cars.length > 0 && cars.every((c, i) => signature(c) === this.spots[i].key)) return;
    this.build(cars);
    const stillThere = cars.some((c) => c.id === this.activeId);
    if (!stillThere) this.changeActive(cars[0]?.id ?? null);
    if (this.mode !== 'walk') this.goTo(this.targetPose(), 0.9);
    else this.collide(this.pose.pos);
  }

  setActive(id: string) {
    if (!this.spots.some((s) => s.car.id === id)) return;
    const changed = id !== this.activeId;
    this.changeActive(id);
    if (this.mode !== 'focus') this.setMode('focus');
    else if (changed) this.goTo(this.targetPose(), 0.95);
  }

  step(direction: 1 | -1) {
    if (!this.spots.length) return;
    const i = this.spots.findIndex((s) => s.car.id === this.activeId);
    this.setActive(this.spots[(i + direction + this.spots.length) % this.spots.length].car.id);
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    this.pan.set(0, 0);
    this.move = { x: 0, y: 0 };
    if (mode === 'walk') {
      const start = { pos: this.pose.pos.clone(), yaw: this.pose.yaw, pitch: 0 };
      if (this.pose.pos.y > 3) start.pos.copy(this.focusPose().pos);
      start.pos.y = EYE;
      this.goTo(start, 0.7);
    } else this.goTo(this.targetPose(), 1.1);
    this.events.onMode(mode);
  }

  /** Joystick input, each axis -1 to 1 (y is forward). */
  setMove(x: number, y: number) {
    this.move = { x, y };
  }

  setRunning(on: boolean) {
    if (on === this.running || this.disposed) return;
    this.running = on;
    if (on) {
      this.lastTime = performance.now();
      this.renderer.setAnimationLoop((now) => this.frame(now));
    } else {
      this.renderer.setAnimationLoop(null);
      this.keys.clear();
      this.move = { x: 0, y: 0 };
    }
  }

  dispose() {
    this.setRunning(false);
    this.disposed = true;
    this.abort.abort();
    this.resizer.disconnect();
    this.clearRoom();
    for (const t of [...this.softCards.values(), ...this.sharpCards.values()]) t.dispose();
    for (const t of [this.glowTex, this.beamTex, this.discTex, this.floorTex]) t.dispose();
    this.shimmer.geometry.dispose();
    this.shimmer.material.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- scene

  private clearRoom() {
    this.shimmer.removeFromParent();
    this.room.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat()) m.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o.userData.ownTexture) (o.userData.ownTexture as THREE.Texture).dispose();
    });
    this.room.clear();
    this.spots = [];
    this.discs = null;
  }

  private build(cars: Car[]) {
    this.clearRoom();
    this.layout = layoutFor(cars.length);
    this.buildShell();
    if (cars.length) this.buildPedestals(cars);

    const cardBox = new THREE.BoxGeometry(CARD_W + 0.1, CARD_H + 0.1, 0.12);
    const plane = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const hitBox = new THREE.BoxGeometry(2.5, 3.5, 1.9);
    const hitMaterial = new THREE.MeshBasicMaterial();
    const live = new Set<string>();

    this.spots = cars.map((car, i) => {
      const { x, z } = this.layout.spots[i];
      const key = `${car.id}:${car.updatedAt}`;
      live.add(key);
      const glow = new THREE.Color(glowColor(car.colorHex));
      const face = new THREE.MeshBasicMaterial({ color: 0x10141d, toneMapped: false });
      const card = new THREE.Group();
      card.position.set(x, CARD_Y, z);
      const front = new THREE.Mesh(plane, face);
      front.position.z = 0.065;
      card.add(new THREE.Mesh(cardBox, new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 0.55, roughness: 0.4 })), front);

      const mirror = new THREE.Mesh(plane, face);
      mirror.scale.y = -1;
      mirror.position.set(x, -CARD_Y, z + 0.065);

      const hit = new THREE.Mesh(hitBox, hitMaterial);
      hit.position.set(x, 1.75, z);
      hit.visible = false; // still found by the raycaster
      hit.userData.id = car.id;

      this.room.add(card, mirror, hit);
      return { car, key, pos: new THREE.Vector3(x, 0, z), card, mirror, face, hit };
    });

    for (const cache of [this.softCards, this.sharpCards]) {
      for (const [key, tex] of cache) {
        if (!live.has(key)) {
          tex.dispose();
          cache.delete(key);
        }
      }
    }
    for (const spot of this.spots) this.applyTexture(spot);
    this.nextTextureCheck = 0;
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material, y: number, cars: Car[], tint = 1) {
    const mesh = new THREE.InstancedMesh(geometry, material, cars.length);
    const m = new THREE.Matrix4();
    cars.forEach((car, i) => {
      const { x, z } = this.layout.spots[i];
      mesh.setMatrixAt(i, m.makeTranslation(x, y, z));
      if (tint) mesh.setColorAt(i, new THREE.Color(glowColor(car.colorHex)).multiplyScalar(tint));
    });
    mesh.computeBoundingSphere();
    this.room.add(mesh);
    return mesh;
  }

  private buildPedestals(cars: Car[]) {
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } as const;
    const base = new THREE.CylinderGeometry(1.12, 1.24, 0.42, 48);
    const metal = new THREE.MeshStandardMaterial({ color: 0x1b2130, metalness: 0.5, roughness: 0.45 });
    this.instanced(base, metal, 0.21, cars, 0);
    const ring = new THREE.TorusGeometry(1.15, 0.032, 10, 64).rotateX(Math.PI / 2);
    const neon = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.instanced(ring, neon, 0.43, cars);
    const lower = new THREE.TorusGeometry(1.25, 0.02, 8, 64).rotateX(Math.PI / 2);
    this.instanced(lower, neon.clone(), 0.03, cars);
    // Reflections of the ring and base under the see-through floor
    for (const [geo, mat, y, tint] of [[base.clone(), metal.clone(), 0.21, 0], [ring.clone(), neon.clone(), 0.43, 1]] as const) {
      this.instanced(geo, mat, y, cars, tint).scale.y = -1;
    }

    this.discs = this.instanced(
      new THREE.CircleGeometry(1.1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: this.discTex, emissiveMap: this.discTex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.6 }),
      0.425,
      cars,
      0,
    );

    const halo = this.instanced(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...additive, map: this.glowTex, opacity: 0.5 }), 0.012, cars, 0.9);
    halo.renderOrder = 2;
    const beam = this.instanced(new THREE.CylinderGeometry(0.3, 1.5, 6, 32, 1, true), new THREE.MeshBasicMaterial({ ...additive, map: this.beamTex, opacity: 0.1, side: THREE.DoubleSide }), 3.4, cars, 1);
    beam.renderOrder = 3;
    this.instanced(new THREE.CylinderGeometry(0.2, 0.34, 0.3, 20), new THREE.MeshStandardMaterial({ color: 0x232a3a, metalness: 0.6, roughness: 0.4 }), 6.5, cars, 0);
    this.instanced(new THREE.CircleGeometry(0.31, 20).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff3dc }), 6.34, cars, 0);
  }

  private buildShell() {
    const { halfWidth, front, back } = this.layout;
    const depth = front - back + 6;
    const width = halfWidth * 2;
    const midZ = (front + back) / 2 + 3;

    const floorGeo = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
    const uv = floorGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * depth);
    const floor = new THREE.Mesh(floorGeo, new THREE.MeshBasicMaterial({ map: this.floorTex, transparent: true, depthWrite: false }));
    floor.position.z = midZ;
    floor.renderOrder = 1;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x141a28, roughness: 0.9 });
    const wall = (w: number, x: number, z: number, turn: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, 9), wallMat);
      mesh.position.set(x, 4.5, z);
      mesh.rotation.y = turn;
      return mesh;
    };
    this.room.add(floor, wall(width, 0, back, 0), wall(depth, -halfWidth, midZ, Math.PI / 2), wall(depth, halfWidth, midZ, -Math.PI / 2));

    // Light tubes along the side walls
    const tubes = Math.max(2, Math.floor(depth / 3.6));
    const tube = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 4.6, 0.06), new THREE.MeshBasicMaterial({ color: 0x3f7dff, toneMapped: false }), tubes * 2);
    const m = new THREE.Matrix4();
    for (let i = 0; i < tubes; i++) {
      const z = back + 1.6 + i * 3.6;
      tube.setMatrixAt(i * 2, m.makeTranslation(-halfWidth + 0.08, 3.2, z));
      tube.setMatrixAt(i * 2 + 1, m.makeTranslation(halfWidth - 0.08, 3.2, z));
    }
    this.room.add(tube);

    this.buildTrack(back + 1.3, halfWidth);
    this.buildSign(back + 0.1);
  }

  /** The signature piece: an orange track with a loop, and a spark racing it. */
  private buildTrack(z: number, halfWidth: number) {
    const r = 1.75;
    const y0 = 0.75;
    const cx = halfWidth > 8 ? -COLUMN_OFFSET : 0;
    const points: THREE.Vector3[] = [];
    const steps = 10;
    for (let i = 0; i < steps; i++) points.push(new THREE.Vector3(-halfWidth + ((cx + halfWidth) * i) / steps, y0, z));
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      points.push(new THREE.Vector3(cx + Math.sin(a) * r, y0 + r - Math.cos(a) * r, z - 0.25 + (i / 40) * 0.5));
    }
    for (let i = 1; i <= steps; i++) points.push(new THREE.Vector3(cx + ((halfWidth - cx) * i) / steps, y0, z + 0.25));
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    this.track = curve;

    const n = 260;
    const half = 0.24;
    const lip = 0.09;
    // Cross-section: raised lip, flat bed, raised lip
    const section: [number, number][] = [[-half, lip], [-half, 0], [half, 0], [half, lip]];
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n);
      const t = curve.getTangentAt(i / n);
      const len = Math.hypot(t.x, t.y) || 1;
      const nx = -t.y / len;
      const ny = t.x / len;
      for (const [w, h] of section) pos.push(p.x + nx * h, p.y + ny * h, p.z + w);
      if (i < n) {
        for (let s = 0; s < 3; s++) {
          const a = i * 4 + s;
          index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    this.room.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: ORANGE, emissive: ORANGE, emissiveIntensity: 0.45, roughness: 0.5, side: THREE.DoubleSide })));

    this.runner = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffe2a8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.runner.scale.setScalar(0.9);
    this.room.add(this.runner);
  }

  private buildSign(z: number) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 192;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 1.39), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    sign.position.set(0, 7.4, z);
    sign.userData.ownTexture = tex;
    this.sign = sign;
    this.room.add(sign);
    void document.fonts.load('100px "Racing Sans One"').catch(() => null).then(() => {
      const c = canvas.getContext('2d')!;
      c.font = '118px "Racing Sans One"';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = '#ff6a13';
      c.shadowBlur = 34;
      c.fillStyle = '#ffe9d6';
      for (let i = 0; i < 2; i++) c.fillText('VIRTUAL GARAGE', 512, 100, 960);
      tex.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------------- card textures

  private applyTexture(spot: Spot) {
    const tex = this.sharpCards.get(spot.key) ?? this.softCards.get(spot.key);
    if (!tex || spot.face.map === tex) return;
    const first = !spot.face.map;
    spot.face.map = tex;
    spot.face.color.set(0xffffff);
    if (first) spot.face.needsUpdate = true;
  }

  private async loadTexture(spot: Spot, sharp: boolean) {
    const cache = sharp ? this.sharpCards : this.softCards;
    const job = `${spot.key}:${sharp}`;
    if (cache.has(spot.key) || this.pending.has(job)) return;
    this.pending.add(job);
    try {
      const tex = new THREE.CanvasTexture(await drawCard(spot.car, sharp ? 1 : 0.25));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = sharp ? 8 : 1;
      const current = this.spots.find((s) => s.key === spot.key);
      if (this.disposed || !current) return tex.dispose();
      cache.set(spot.key, tex);
      this.applyTexture(current);
    } catch (err) {
      console.warn('Could not draw a showroom card', err);
      cache.set(spot.key, new THREE.Texture()); // don't retry every frame
    } finally {
      this.pending.delete(job);
    }
  }

  private updateTextures() {
    if (this.pending.size >= 3) return;
    const cam = this.pose.pos;
    const near = [...this.spots].sort((a, b) => a.pos.distanceToSquared(cam) - b.pos.distanceToSquared(cam));
    const keep = new Set(near.slice(0, SHARP_CARDS).map((s) => s.key));
    for (const [key, tex] of this.sharpCards) {
      if (keep.has(key)) continue;
      this.sharpCards.delete(key);
      const spot = this.spots.find((s) => s.key === key);
      if (spot) {
        spot.face.map = this.softCards.get(key) ?? null;
        spot.face.needsUpdate = true;
        if (!spot.face.map) spot.face.color.set(0x10141d);
      }
      tex.dispose();
    }
    const next = near.slice(0, SHARP_CARDS).filter((s) => !this.sharpCards.has(s.key)).map((s) => [s, true] as const);
    const soft = near.slice(SHARP_CARDS).filter((s) => !this.softCards.has(s.key)).map((s) => [s, false] as const);
    for (const [spot, sharp] of [...next, ...soft].slice(0, 3 - this.pending.size)) void this.loadTexture(spot, sharp);
  }

  // ---------------------------------------------------------------- camera

  private changeActive(id: string | null) {
    if (id === this.activeId) return;
    this.activeId = id;
    this.events.onActive(id);
  }

  private activeSpot() {
    return this.spots.find((s) => s.car.id === this.activeId) ?? null;
  }

  private focusPose(): Pose {
    const spot = this.activeSpot();
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const forWidth = 1.28 / (half * this.camera.aspect);
    const forHeight = 2.5 / half;
    const dist = clamp(Math.max(forWidth, forHeight), 4, ROOM_BETWEEN_ROWS);
    // Aim low so the card sits above the name plate and buttons.
    const pos = new THREE.Vector3(spot?.pos.x ?? 0, CARD_Y - 0.2 * dist * half, (spot?.pos.z ?? 0) + dist);
    return { pos, yaw: 0, pitch: 0 };
  }

  private overviewPose(): Pose {
    const pitch = -0.88;
    const { halfWidth, back, spots } = this.layout;
    const xs = spots.map((s) => Math.abs(s.x) + 1.4);
    const reach = Math.min(halfWidth, Math.max(3, ...xs));
    const nearZ = 1.6;
    const farZ = Math.min(0, back + 5) - 1.2;
    const probe = this.camera.clone();
    probe.rotation.set(pitch, 0, 0);
    const corners = [[-reach, 0, nearZ], [reach, 0, nearZ], [-reach, 3.4, farZ], [reach, 3.4, farZ]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const v = new THREE.Vector3();
    const pose: Pose = { pos: new THREE.Vector3(), yaw: 0, pitch };
    for (let d = 7; d <= 90; d += 0.8) {
      pose.pos.set(0, Math.sin(-pitch) * d, (nearZ + farZ) / 2 + Math.cos(pitch) * d);
      let low = 0;
      let high = 0;
      let wide = 0;
      // Slide along z until the rows sit in the middle of the free screen area
      for (let i = 0; i < 8; i++) {
        probe.position.copy(pose.pos);
        probe.updateMatrixWorld();
        const seen = corners.map((c) => v.copy(c).project(probe).clone());
        low = Math.min(...seen.map((c) => c.y));
        high = Math.max(...seen.map((c) => c.y));
        wide = Math.max(...seen.map((c) => Math.abs(c.x)));
        pose.pos.z -= ((low + high) / 2 - 0.08) * d * 0.5;
      }
      if (wide < 0.94 && high < 0.74 && low > -0.62) break;
    }
    return pose;
  }

  private targetPose(): Pose {
    return this.mode === 'overview' ? this.overviewPose() : this.focusPose();
  }

  private goTo(to: Pose, duration: number) {
    const from = { pos: this.pose.pos.clone(), yaw: this.pose.yaw, pitch: this.pose.pitch };
    from.yaw = to.yaw + (THREE.MathUtils.euclideanModulo(from.yaw - to.yaw + Math.PI, Math.PI * 2) - Math.PI);
    // Fly over the row in front instead of through it
    const hop = this.mode === 'focus' && from.pos.y < 3 ? Math.min(3.4, Math.abs(to.pos.z - from.pos.z) * 0.55) : 0;
    this.glide = { from, to, t: 0, duration: this.calm ? 0.01 : duration, lift: hop };
  }

  private resize() {
    const box = this.canvas.parentElement ?? this.canvas;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.mode !== 'walk') this.goTo(this.targetPose(), 0.3);
    if (!this.running) this.renderOnce();
  }

  private renderOnce() {
    this.renderer.render(this.scene, this.camera);
  }

  /** Keeps a walker inside the room and out of the pedestals. */
  private collide(p: THREE.Vector3) {
    for (const { pos } of this.spots) {
      const dx = p.x - pos.x;
      const dz = p.z - pos.z;
      const d = Math.hypot(dx, dz);
      const min = 1.6;
      if (d < min) {
        p.x = pos.x + (d ? dx / d : 0) * min;
        p.z = pos.z + (d ? dz / d : 1) * min;
      }
    }
    p.x = clamp(p.x, -this.layout.halfWidth + 0.8, this.layout.halfWidth - 0.8);
    p.z = clamp(p.z, this.layout.back + 2.2, this.layout.front - 0.5);
  }

  private walk(dt: number) {
    const key = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    const x = this.move.x + key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft');
    const y = this.move.y + key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown');
    const size = Math.hypot(x, y);
    if (size > 0.05) {
      const speed = (3.8 * dt) / Math.max(1, size);
      const { yaw, pos } = this.pose;
      pos.x += (Math.cos(yaw) * x - Math.sin(yaw) * y) * speed;
      pos.z += (-Math.sin(yaw) * x - Math.cos(yaw) * y) * speed;
      this.collide(pos);
    }
    // The car you are standing at and looking towards becomes the active one
    let best: Spot | null = null;
    let bestScore = 6.5;
    for (const s of this.spots) {
      const dx = s.pos.x - this.pose.pos.x;
      const dz = s.pos.z - this.pose.pos.z;
      const d = Math.hypot(dx, dz);
      const facing = (-Math.sin(this.pose.yaw) * dx - Math.cos(this.pose.yaw) * dz) / (d || 1);
      const score = d + (1 - facing) * 4;
      if (score < bestScore) [best, bestScore] = [s, score];
    }
    if (best) this.changeActive(best.car.id);
  }

  private frame(now: number) {
    try {
      // A frame's timestamp can be slightly older than the clock at start-up
      const real = Math.max(0, (now - this.lastTime) / 1000);
      this.lastTime = now;
      const dt = Math.min(real, 0.05);
      this.time += dt;
      this.adaptQuality(real);

      if (this.glide) {
        const g = this.glide;
        g.t = Math.min(1, g.t + dt / g.duration);
        const k = ease(g.t);
        this.pose.pos.lerpVectors(g.from.pos, g.to.pos, k);
        this.pose.pos.y += Math.sin(Math.PI * k) * g.lift;
        this.pose.yaw = THREE.MathUtils.lerp(g.from.yaw, g.to.yaw, k);
        this.pose.pitch = THREE.MathUtils.lerp(g.from.pitch, g.to.pitch, k);
        if (g.t === 1) this.glide = null;
      } else if (this.mode === 'walk') this.walk(dt);

      this.camera.position.copy(this.pose.pos);
      if (this.mode === 'overview') {
        this.camera.position.x += this.pan.x;
        this.camera.position.z += this.pan.y;
      }
      this.camera.rotation.set(this.pose.pitch, this.pose.yaw, 0);
      this.fog.density += ((this.mode === 'overview' ? 0.006 : FOG) - this.fog.density) * Math.min(1, dt * 4);

      this.animate(dt);
      if (now > this.nextTextureCheck) {
        this.nextTextureCheck = now + 200;
        this.updateTextures();
      }
      this.renderOnce();
    } catch (err) {
      this.setRunning(false);
      this.events.onFatal(err);
    }
  }

  private animate(dt: number) {
    if (this.sign) this.sign.visible = this.mode !== 'overview'; // the menu covers it there
    const active = this.activeSpot();
    const walkMirrorRange = 15 ** 2;
    this.spots.forEach((s, i) => {
      const on = s === active;
      const sway = this.calm ? 0 : Math.sin(this.time * 0.8 + i * 0.9) * (on ? 0.26 : 0.16);
      let turn = sway;
      if (this.mode === 'walk') {
        // Cards turn to face someone walking around them
        const look = Math.atan2(this.pose.pos.x - s.pos.x, this.pose.pos.z - s.pos.z);
        turn += look;
      }
      const delta = THREE.MathUtils.euclideanModulo(turn - s.card.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
      s.card.rotation.y += delta * Math.min(1, dt * 5);
      s.card.rotation.x = -0.05;
      const bob = on && !this.calm ? Math.sin(this.time * 1.7) * 0.04 : 0;
      s.card.position.y = CARD_Y + bob;
      s.mirror.rotation.y = s.card.rotation.y;
      s.mirror.position.y = -CARD_Y - bob;
      const d = s.pos.distanceToSquared(this.camera.position);
      s.mirror.visible = d < walkMirrorRange && this.camera.position.y < 6;
    });

    if (this.discs) {
      const m = new THREE.Matrix4();
      const angle = this.calm ? 0 : this.time * 0.35;
      this.spots.forEach((s, i) => this.discs!.setMatrixAt(i, m.makeRotationY(angle).setPosition(s.pos.x, 0.425, s.pos.z)));
      this.discs.instanceMatrix.needsUpdate = true;
    }

    if (active) {
      if (this.shimmer.parent !== active.card) active.card.add(this.shimmer);
      this.shimmer.visible = this.mode !== 'overview';
      this.shimmer.material.uniforms.time.value = this.calm ? 0 : this.time;
      this.shimmer.material.uniforms.tilt.value = active.card.rotation.y;
      this.keyLight.position.lerp(new THREE.Vector3(active.pos.x, 3.2, active.pos.z + 2.2), Math.min(1, dt * 5));
      this.keyLight.color.lerp(new THREE.Color(glowColor(active.car.colorHex)), Math.min(1, dt * 5));
      this.keyLight.intensity = 26;
    } else this.keyLight.intensity = 0;

    if (this.track) this.runner.position.copy(this.track.getPointAt(this.calm ? 0.2 : (this.time * 0.13) % 1)).y += 0.05;
  }

  /** Lowers the resolution a notch if this phone cannot keep up. */
  private adaptQuality(real: number) {
    if (real > 0.25) return; // tab was in the background
    this.slowFrames = clamp(this.slowFrames + (real > 1 / 34 ? 1 : -0.5), 0, 60);
    if (this.slowFrames >= 45 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.35);
      this.renderer.setPixelRatio(this.pixelRatio);
      const box = this.canvas.parentElement ?? this.canvas;
      this.renderer.setSize(box.clientWidth, box.clientHeight, false);
      this.slowFrames = 0;
    }
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const { signal } = this.abort;
    let id: number | null = null;
    let start = { x: 0, y: 0, t: 0 };
    let last = { x: 0, y: 0 };
    let travelled = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      last = { x: e.clientX, y: e.clientY };
      travelled = 0;
    }, { signal });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      travelled += Math.hypot(dx, dy);
      if (travelled < 8) return;
      if (this.mode === 'walk' && !this.glide) {
        this.pose.yaw += dx * 0.0055;
        this.pose.pitch = clamp(this.pose.pitch + dy * 0.004, -0.9, 0.7);
      } else if (this.mode === 'overview') {
        const k = this.pose.pos.y * 0.0016;
        const depth = this.layout.front - this.layout.back;
        this.pan.x = clamp(this.pan.x - dx * k, -this.layout.halfWidth, this.layout.halfWidth);
        this.pan.y = clamp(this.pan.y - dy * k, -depth / 2, depth / 2);
      }
    }, { signal });

    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      if (e.type === 'pointercancel') return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (travelled >= 10 && this.mode === 'focus' && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) this.step(dx < 0 ? 1 : -1);
    };
    // Taps wait for "click": opening the sheet on pointerup would let the same
    // touch's click land on the sheet's backdrop and close it again.
    this.canvas.addEventListener('click', (e) => {
      if (travelled < 10 && e.timeStamp - start.t < 700) this.tap(e.clientX, e.clientY);
    }, { signal });
    this.canvas.addEventListener('pointerup', end, { signal });
    this.canvas.addEventListener('pointercancel', end, { signal });
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), { signal }); // lets it come back

    window.addEventListener('keydown', (e) => {
      if (!this.running || (e.target as HTMLElement).closest?.('input,textarea,select,[role=dialog]')) return;
      if (this.mode === 'walk') this.keys.add(e.code);
      else if (this.mode === 'focus' && e.code === 'ArrowRight') this.step(1);
      else if (this.mode === 'focus' && e.code === 'ArrowLeft') this.step(-1);
    }, { signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    window.addEventListener('blur', () => this.keys.clear(), { signal });
  }

  private tap(clientX: number, clientY: number) {
    const box = this.canvas.getBoundingClientRect();
    const point = new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    const hit = this.raycaster.intersectObjects(this.spots.map((s) => s.hit), false)[0];
    if (!hit) return;
    const id = hit.object.userData.id as string;
    if (this.mode === 'walk' || (this.mode === 'focus' && id === this.activeId)) {
      this.changeActive(id);
      this.events.onOpen(id);
    } else this.setActive(id);
  }
}

const COLUMN_OFFSET = 1.7; // puts the loop between two columns of cars
const ROOM_BETWEEN_ROWS = 6.3;
