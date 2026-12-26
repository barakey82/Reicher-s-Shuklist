import * as THREE from 'three';
import { glowColor } from '../lib/images';
import type { Car, RoomStyle } from '../lib/types';
import { borrowModel, toyCar, type Borrowed } from './carModels';
import { layoutFor, type GarageLayout } from './layout';
import { disposeTree, softDisc, studioLight } from './lighting';
import { MirrorFloor } from './mirrorFloor';
import { drawPlaque, PLAQUE_H, PLAQUE_W } from './plaque';
import { buildRoom, ROOM_LOOKS, type RoomParts } from './rooms';
import { place, Track } from './track';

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
  /** Turns with the stand; holds the toy car or the real model. */
  rig: THREE.Group;
  toy: THREE.Object3D;
  real: Borrowed | null;
  loading: boolean;
  pop: number;
  spin: number;
  push: number;
  plaque: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  scan: THREE.Group;
  hit: THREE.Mesh;
}

interface Pose {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
}

const ORANGE = 0xff6a13;
const STAND_H = 0.34;
const EYE = 1.65;
const FOV = 50;
const ROOM_BETWEEN_ROWS = 6.3;
const TURN_SPEED = 0.45;
/** Real models and name plaques exist only for the cars nearest the camera, so
 *  a 200-car garage needs no more graphics memory than a 10-car one. */
const NEAR_MODELS = 8;
const NEAR_PLAQUES = 12;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = THREE.MathUtils.clamp;
const modelKey = (car: Car) => (car.model?.status === 'ready' ? `${car.model.at}:${car.model.flip ?? false}` : '');

export class ShowroomEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 160);
  private fog = new THREE.FogExp2(0, 0.02);
  private raycaster = new THREE.Raycaster();
  private abort = new AbortController();
  private resizer: ResizeObserver;

  private style: RoomStyle;
  private room = new THREE.Group();
  private parts: RoomParts | null = null;
  private floor: MirrorFloor | null = null;
  private layout: GarageLayout = layoutFor(0);
  private spots: Spot[] = [];
  private discs: THREE.InstancedMesh | null = null;
  private sky = new THREE.HemisphereLight(0xffffff, 0x222222, 1);
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private keyLight = new THREE.PointLight(0xffffff, 0, 9, 1.6);
  private env = new Map<string, THREE.WebGLRenderTarget>();
  private track: Track | null = null;
  private runner = new THREE.Group();

  private glowTex = softDisc();
  private shadowTex = softDisc('rgba(0,0,0,1)', 'rgba(0,0,0,0)', 0.25);
  private plaques = new Map<string, THREE.Texture>();
  private drawing = new Set<string>();
  private nextNearCheck = 0;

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
  private mirrorQuality = 0.55;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement, style: RoomStyle, private events: EngineEvents) {
    this.style = style;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.scene.fog = this.fog;
    this.camera.rotation.order = 'YXZ';
    this.sun.position.set(3, 8, 6);
    this.scene.add(this.sky, this.sun, this.keyLight, this.room);
    this.applyLook();

    this.bindInput();
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  // ---------------------------------------------------------------- public

  setCars(cars: Car[]) {
    const key = (c: Car) => `${c.id}:${c.updatedAt}`;
    if (this.parts && cars.length === this.spots.length && cars.every((c, i) => key(c) === this.spots[i].key)) {
      // Same cars: only the state of their 3D models can have changed
      cars.forEach((car, i) => {
        const spot = this.spots[i];
        const changed = modelKey(car) !== modelKey(spot.car);
        spot.car = car;
        if (changed) {
          this.dropModel(spot);
          this.nextNearCheck = 0;
        }
      });
      return;
    }
    this.build(cars);
    const stillThere = cars.some((c) => c.id === this.activeId);
    if (!stillThere) this.changeActive(cars[0]?.id ?? null);
    if (this.mode !== 'walk') this.goTo(this.targetPose(), 0.9);
    else this.collide(this.pose.pos);
  }

  setRoom(style: RoomStyle) {
    if (style === this.style) return;
    this.style = style;
    this.applyLook();
    this.build(this.spots.map((s) => s.car));
    if (this.mode !== 'walk') this.goTo(this.targetPose(), 0.6);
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
    for (const t of [...this.plaques.values(), this.glowTex, this.shadowTex]) t.dispose();
    for (const t of this.env.values()) t.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // phones allow only a few at a time
  }

  // ---------------------------------------------------------------- scene

  private get look() {
    return ROOM_LOOKS[this.style];
  }

  private applyLook() {
    const { look } = this;
    let env = this.env.get(look.light);
    if (!env) this.env.set(look.light, (env = studioLight(this.renderer, look.light)));
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = look.envPower;
    this.scene.background = new THREE.Color(look.haze);
    this.fog.color.set(look.haze);
    this.fog.density = look.hazeDensity;
    this.sky.color.set(look.sky);
    this.sky.groundColor.set(look.ground);
    this.sky.intensity = look.ambient;
    this.sun.intensity = look.sun;
  }

  private clearRoom() {
    for (const spot of this.spots) {
      this.dropModel(spot);
      spot.rig.remove(spot.toy); // its parts are shared by every toy car
    }
    this.runner.removeFromParent();
    this.floor?.dispose();
    this.floor?.mesh.removeFromParent();
    this.floor = null;
    disposeTree(this.room);
    this.room.clear();
    this.spots = [];
    this.discs = null;
    this.parts = null;
  }

  private build(cars: Car[]) {
    this.clearRoom();
    this.layout = layoutFor(cars.length);
    const { halfWidth, front, back } = this.layout;
    const { look } = this;
    this.parts = buildRoom(this.style, this.layout);
    this.room.add(this.parts.solid, this.parts.ceiling);
    this.floor = new MirrorFloor(halfWidth * 2, front - back + 4, look.floor, this.fog);
    this.floor.mesh.position.set(0, 0, (front + back) / 2 + 2);
    this.room.add(this.floor.mesh);
    this.sizeFloor();
    this.buildTrack(back + 1.1);
    this.buildSign(back + 0.12);
    if (cars.length) this.buildStands(cars);

    const live = new Set<string>();
    const hitBox = new THREE.BoxGeometry(2.6, 2.1, 2.4);
    const hitMaterial = new THREE.MeshBasicMaterial();
    const plaqueGeo = new THREE.PlaneGeometry(PLAQUE_W, PLAQUE_H);
    const shadowGeo = new THREE.PlaneGeometry(1.75, 2.9).rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: look.shadow, depthWrite: false });

    this.spots = cars.map((car, i) => {
      const { x, z } = this.layout.spots[i];
      const key = `${car.id}:${car.updatedAt}`;
      live.add(key);
      const rig = new THREE.Group();
      rig.position.set(x, STAND_H, z);
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.position.y = 0.012;
      const toy = toyCar(car);
      rig.add(shadow, toy);

      const plaque = new THREE.Mesh(plaqueGeo, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }));
      plaque.position.set(x, 0.2, z + 1.5);
      plaque.rotation.x = -0.32;
      plaque.visible = false;

      const scan = this.scanner();
      scan.position.set(x, STAND_H, z);

      const hit = new THREE.Mesh(hitBox, hitMaterial);
      hit.position.set(x, 1, z);
      hit.visible = false; // still found by the raycaster
      hit.userData.id = car.id;

      this.room.add(rig, plaque, scan, hit);
      return { car, key, pos: new THREE.Vector3(x, 0, z), rig, toy, real: null, loading: false, pop: 1, spin: 0.75 + i * 0.9, push: 0, plaque, scan, hit };
    });

    for (const [key, tex] of this.plaques) {
      if (live.has(key)) continue;
      tex.dispose();
      this.plaques.delete(key);
    }
    this.nextNearCheck = 0;
  }

  /** Rising ring of light, shown while a car's real model is being made. */
  private scanner() {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.018, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.9, 0.25), toneMapped: false }));
    const sheet = new THREE.Mesh(new THREE.CircleGeometry(1.2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
    group.add(ring, sheet);
    group.visible = false;
    return group;
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material, y: number, cars: Car[], tint = 0) {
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

  private buildStands(cars: Car[]) {
    const { look } = this;
    const dark = look.light === 'dark';
    const body = new THREE.LatheGeometry([[0, 0], [1.42, 0], [1.42, 0.05], [1.34, 0.09], [1.34, STAND_H - 0.05], [1.3, STAND_H - 0.01], [0, STAND_H - 0.01]].map(([r, y]) => new THREE.Vector2(r, y)), 64);
    this.instanced(body, new THREE.MeshStandardMaterial({ color: look.stand, metalness: look.standMetal, roughness: 0.3 }), 0, cars);
    this.instanced(new THREE.CylinderGeometry(1.352, 1.352, 0.035, 64, 1, true), new THREE.MeshBasicMaterial({ toneMapped: false }), STAND_H - 0.1, cars, dark ? 1.6 : 1.1);

    // Turning top with fine marks, so the rotation is visible
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const c = canvas.getContext('2d')!;
    c.fillStyle = dark ? '#262d3a' : '#e4e6ea';
    c.fillRect(0, 0, 512, 512);
    c.translate(256, 256);
    c.fillStyle = dark ? '#7f8ba3' : '#a3a8b2';
    for (let i = 0; i < 48; i++) {
      c.fillRect(224, -1.5, i % 4 ? 10 : 22, 3);
      c.rotate(Math.PI / 24);
    }
    c.strokeStyle = dark ? '#465066' : '#c6cad1';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, 0, 208, 0, Math.PI * 2);
    c.stroke();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.userData.own = true;
    this.discs = this.instanced(new THREE.CircleGeometry(1.28, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, metalness: dark ? 0.5 : 0, roughness: 0.35 }), STAND_H, cars);

    const halo = dark
      ? new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending })
      : new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.35, depthWrite: false });
    this.instanced(new THREE.PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), halo, 0.011, cars, dark ? 0.9 : 0);
  }

  /** The signature piece: an orange loop track along the back wall. */
  private buildTrack(z: number) {
    const { halfWidth } = this.layout;
    const r = 1.3;
    const cx = halfWidth > 8 ? -1.7 : 0; // between two columns of cars
    this.track = new Track(-halfWidth, 0.62, z - 0.3).straight(halfWidth + cx).loop(r, -0.6).straight(halfWidth - cx).finish(false);
    this.room.add(this.track.mesh(0.2, 0xff5200, this.look.light === 'dark' ? 0.2 : 0.05));
    const posts: THREE.BufferGeometry[] = [];
    for (let x = -halfWidth + 1.2; x < halfWidth; x += 2.4) posts.push(new THREE.CylinderGeometry(0.03, 0.05, 0.56, 12).translate(x, 0.28, x < cx ? z - 0.3 : z + 0.3));
    const metal = new THREE.MeshStandardMaterial({ color: 0x8d97a8, roughness: 0.35, metalness: 0.7 });
    for (const post of posts) this.room.add(new THREE.Mesh(post, metal));
    this.room.add(this.runner);
    this.dressRunner();
  }

  /** The little car on the wall track is always a copy of the active one. */
  private dressRunner() {
    this.runner.clear();
    const car = this.activeSpot()?.car ?? this.spots[0]?.car;
    if (car) this.runner.add(toyCar(car));
    this.runner.scale.setScalar(0.3);
  }

  private buildSign(z: number) {
    const { look } = this;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 192;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.own = true;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.94), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    sign.position.set(0, 4.15, z);
    this.room.add(sign);
    void document.fonts.load('100px "Racing Sans One"').catch(() => null).then(() => {
      const c = canvas.getContext('2d')!;
      c.font = '118px "Racing Sans One"';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = look.signGlow;
      c.shadowBlur = look.light === 'dark' ? 34 : 0;
      c.fillStyle = look.sign;
      for (let i = 0; i < 2; i++) c.fillText('VIRTUAL GARAGE', 512, 100, 960);
      tex.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------------- models and plaques near the camera

  private dropModel(spot: Spot) {
    if (!spot.real) return;
    spot.rig.remove(spot.real.object);
    spot.real.release();
    spot.real = null;
    spot.toy.visible = true;
  }

  private async loadModel(spot: Spot) {
    spot.loading = true;
    const wanted = modelKey(spot.car);
    try {
      const real = await borrowModel(spot.car);
      if (!real) return;
      if (this.disposed || !this.spots.includes(spot) || modelKey(spot.car) !== wanted) return real.release();
      this.dropModel(spot);
      spot.real = real;
      spot.toy.visible = false;
      spot.rig.add(real.object);
      spot.pop = 0;
    } catch (err) {
      console.warn('Could not open a 3D model', err);
      spot.car = { ...spot.car, model: null }; // keep the toy car, don't retry every moment
    } finally {
      spot.loading = false;
    }
  }

  private async loadPlaque(spot: Spot) {
    const { key } = spot;
    if (this.drawing.has(key)) return;
    this.drawing.add(key);
    try {
      const tex = new THREE.CanvasTexture(await drawPlaque(spot.car));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      if (this.disposed) tex.dispose();
      else this.plaques.set(key, tex);
    } finally {
      this.drawing.delete(key);
    }
  }

  private updateNear() {
    const cam = this.camera.position;
    const near = [...this.spots].sort((a, b) => (a.car.id === this.activeId ? -1 : b.car.id === this.activeId ? 1 : a.pos.distanceToSquared(cam) - b.pos.distanceToSquared(cam)));
    near.forEach((spot, rank) => {
      if (rank > NEAR_MODELS + 2) this.dropModel(spot);
      let tex = this.plaques.get(spot.key);
      if (tex && rank > NEAR_PLAQUES + 6) {
        tex.dispose();
        this.plaques.delete(spot.key);
        tex = undefined;
      }
      if (!tex && rank < NEAR_PLAQUES && this.drawing.size < 3) void this.loadPlaque(spot);
      const { material } = spot.plaque;
      if (material.map !== (tex ?? null)) {
        material.map = tex ?? null;
        material.needsUpdate = true;
      }
      spot.plaque.visible = !!tex;
    });
    // One at a time: opening a model takes a moment on a phone
    if (!this.spots.some((s) => s.loading)) {
      const next = near.slice(0, NEAR_MODELS).find((s) => !s.real && s.car.model?.status === 'ready');
      if (next) void this.loadModel(next);
    }
  }

  // ---------------------------------------------------------------- camera

  private changeActive(id: string | null) {
    if (id === this.activeId) return;
    this.activeId = id;
    if (this.track) this.dressRunner();
    const spot = this.activeSpot();
    if (spot && this.mode === 'focus') [spot.spin, spot.push] = [0.3, 0]; // arrive at its best side
    this.events.onActive(id);
  }

  private activeSpot() {
    return this.spots.find((s) => s.car.id === this.activeId) ?? null;
  }

  private focusPose(): Pose {
    const spot = this.activeSpot();
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const dist = clamp(Math.max(1.3 / (half * this.camera.aspect), 2.1 / half), 4, ROOM_BETWEEN_ROWS);
    const pitch = -0.13;
    // Look a little below the car so it sits above the name plate and buttons
    const y = 0.62 + dist * Math.tan(-pitch) - 0.07 * dist * half;
    return { pos: new THREE.Vector3(spot?.pos.x ?? 0, y, (spot?.pos.z ?? 0) + dist), yaw: 0, pitch };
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
    const corners = [[-reach, 0, nearZ], [reach, 0, nearZ], [-reach, 1.4, farZ], [reach, 1.4, farZ]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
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
    const hop = this.mode === 'focus' && from.pos.y < 3 ? Math.min(2.2, Math.abs(to.pos.z - from.pos.z) * 0.4) : 0;
    this.glide = { from, to, t: 0, duration: this.calm ? 0.01 : duration, lift: hop };
  }

  private sizeFloor() {
    const box = this.canvas.parentElement ?? this.canvas;
    this.floor?.resize(box.clientWidth, box.clientHeight, this.mirrorQuality * Math.min(this.pixelRatio, 1.5));
  }

  private resize() {
    const box = this.canvas.parentElement ?? this.canvas;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.sizeFloor();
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
      const min = 2.05;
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
      const { look } = this;
      const above = this.camera.position.y > look.height - 0.6;
      this.fog.density = above ? look.hazeDensity * 0.25 : look.hazeDensity;
      this.floor?.setHaze(this.fog.density);
      if (this.parts) this.parts.ceiling.visible = !above;

      this.animate(dt);
      if (now > this.nextNearCheck) {
        this.nextNearCheck = now + 200;
        this.updateNear();
      }
      this.renderOnce();
    } catch (err) {
      this.setRunning(false);
      this.events.onFatal(err);
    }
  }

  private animate(dt: number) {
    const active = this.activeSpot();
    const m = new THREE.Matrix4();
    this.spots.forEach((s, i) => {
      if (!this.calm) s.spin += TURN_SPEED * dt;
      s.spin += s.push * dt;
      s.push *= Math.exp(-dt * 2.2);
      s.rig.rotation.y = s.spin;
      if (s.pop < 1) {
        s.pop = Math.min(1, s.pop + dt / 0.6);
        const k = this.calm ? 1 : 1 + 0.35 * Math.sin(s.pop * Math.PI) * (1 - s.pop);
        s.real?.object.scale.setScalar(k);
      }
      this.discs?.setMatrixAt(i, m.makeRotationY(s.spin).setPosition(s.pos.x, STAND_H, s.pos.z));
      s.scan.visible = s.car.model?.status === 'building';
      if (s.scan.visible) s.scan.position.y = STAND_H + 0.55 + (this.calm ? 0 : Math.sin(this.time * 1.8) * 0.5);
    });
    if (this.discs) this.discs.instanceMatrix.needsUpdate = true;

    if (active) {
      const dark = this.look.light === 'dark';
      this.keyLight.position.lerp(new THREE.Vector3(active.pos.x - 1.4, 3, active.pos.z + 2.4), Math.min(1, dt * 5));
      this.keyLight.intensity = dark ? 12 : 3;
    } else this.keyLight.intensity = 0;

    if (this.track && this.runner.children.length) {
      const { length } = this.track;
      place(this.runner, this.track.at(this.calm ? length * 0.2 : (this.time * 5.5) % (length * 1.35)), 0, 0);
      this.runner.visible = this.calm || (this.time * 5.5) % (length * 1.35) < length;
    }
  }

  /** Lowers the resolution a notch if this phone cannot keep up. */
  private adaptQuality(real: number) {
    if (real > 0.25) return; // tab was in the background
    this.slowFrames = clamp(this.slowFrames + (real > 1 / 34 ? 1 : -0.5), 0, 60);
    if (this.slowFrames < 45) return;
    this.slowFrames = 0;
    if (this.mirrorQuality > 0.3) this.mirrorQuality -= 0.15;
    else if (this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.35);
      this.renderer.setPixelRatio(this.pixelRatio);
      const box = this.canvas.parentElement ?? this.canvas;
      this.renderer.setSize(box.clientWidth, box.clientHeight, false);
    } else return;
    this.sizeFloor();
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const { signal } = this.abort;
    let id: number | null = null;
    let start = 0;
    let last = { x: 0, y: 0 };
    let travelled = 0;
    let lastMove = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      start = e.timeStamp;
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
      } else if (this.mode === 'focus') {
        const spot = this.activeSpot();
        if (spot) {
          // Turn the stand by hand; it keeps coasting when let go
          spot.spin += dx * 0.011;
          spot.push = clamp((dx * 0.011) / Math.max(0.008, (e.timeStamp - lastMove) / 1000), -9, 9);
        }
      }
      lastMove = e.timeStamp;
    }, { signal });

    const end = (e: PointerEvent) => {
      if (e.pointerId === id) id = null;
    };
    // Taps wait for "click": opening the sheet on pointerup would let the same
    // touch's click land on the sheet's backdrop and close it again.
    this.canvas.addEventListener('click', (e) => {
      if (travelled < 10 && e.timeStamp - start < 700) this.tap(e.clientX, e.clientY);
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
