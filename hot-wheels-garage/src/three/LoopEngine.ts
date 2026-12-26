import * as THREE from 'three';
import type { Car, RoomStyle } from '../lib/types';
import { bestCar, type Borrowed } from './carModels';
import { disposeTree, softDisc, studioLight } from './lighting';
import { MirrorFloor } from './mirrorFloor';
import { CRUISE, newRacer, rivalBoost, stepRacer, type Racer } from './raceSim';
import { ROOM_LOOKS } from './rooms';
import { LOOP_RADIUS, place, raceCircuit } from './track';

export const LAPS = 3;

export interface RaceHud {
  phase: 'grid' | 'count' | 'racing' | 'done';
  count: number;
  lap: number;
  place: 1 | 2;
  fuel: number;
  empty: boolean;
  time: number;
  speed: number;
  boosting: boolean;
}

export type RaceNews = 'count' | 'go' | 'loop' | 'fall' | 'lap' | 'finish';

interface Events {
  onHud(hud: RaceHud): void;
  onNews(news: RaceNews): void;
  onFatal(error: unknown): void;
}

interface Entry {
  racer: Racer;
  lane: number;
  body: THREE.Group;
  car: Borrowed | null;
  flames: THREE.Group;
  /** While falling off the track. */
  drop: { speed: THREE.Vector3; turn: THREE.Vector3 } | null;
}

const FOV = 58;
const STAND = new THREE.Vector3(5, 0, -9.4);
const LANE = 0.62;
const TRACK_HALF = 1.3;
const GRID = 8;

const seated = (circuit: ReturnType<typeof raceCircuit>) => circuit.marks.loopIn - 21;

/** The loop track: plays the race game, or drives one car for the showreel. */
export class LoopEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 220);
  private env: THREE.WebGLRenderTarget;
  private floor: MirrorFloor;
  private resizer: ResizeObserver;
  private circuit = raceCircuit();
  private loopCentre: THREE.Vector3;
  private entries: Entry[] = [];
  private stand = new THREE.Group();
  private show: Borrowed | null = null;
  private glow = softDisc();
  private look = new THREE.Vector3();
  private shake = 0;
  private aside = false;

  private phase: RaceHud['phase'] = 'grid';
  private clock = 0;
  private raceTime = 0;
  private boost = false;
  private lastHud = 0;
  private reelScene = 0;
  private cut = true;
  private time = 0;
  private last = 0;
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  private slow = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(private canvas: HTMLCanvasElement, private kind: 'race' | 'reel', style: RoomStyle, car: Car, rival: Car | null, private events: Events) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const look = ROOM_LOOKS[style];
    const dark = look.light === 'dark';
    this.env = studioLight(this.renderer, look.light);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = look.envPower;
    this.scene.background = new THREE.Color(look.haze);
    const fog = new THREE.FogExp2(look.haze, 0.009);
    this.scene.fog = fog;
    const sun = new THREE.DirectionalLight(0xffffff, look.sun);
    sun.position.set(4, 10, 8);
    this.scene.add(sun, new THREE.HemisphereLight(look.sky, look.ground, look.ambient));
    this.floor = new MirrorFloor(170, 130, { ...look.floor, seam: 6, seamStrength: dark ? 0.7 : 0.35, seamColor: dark ? look.floor.seamColor : 0x8d939d }, fog);
    this.floor.mesh.position.set(6, 0, -8);
    this.scene.add(this.floor.mesh);

    const at = this.circuit.at(this.circuit.marks.loopIn).pos;
    const out = this.circuit.at(this.circuit.marks.loopOut).pos;
    this.loopCentre = at.clone().lerp(out, 0.5).setY(at.y + LOOP_RADIUS);
    this.buildSet(dark);
    this.buildStand(dark, look.shadow);

    if (kind === 'race') {
      this.addRacer(LANE, 0.97 + car.stats.speed * 0.0006);
      this.addRacer(-LANE, 0.97 + (rival ?? car).stats.speed * 0.0006);
    } else this.addRacer(0, 1);
    this.ready = this.loadCars(car, rival);

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement ?? canvas);
    this.resize();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.last = performance.now();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  // ---------------------------------------------------------------- public

  start() {
    this.entries.forEach((e) => {
      e.racer = newRacer(GRID, e.racer.tune);
      e.drop = null;
    });
    this.raceTime = 0;
    this.clock = 3;
    this.boost = false;
    this.phase = 'count';
    this.cut = true;
    this.events.onNews('count');
  }

  setBoost(on: boolean) {
    this.boost = on;
  }

  /** Showreel: 0 = on the stand, 1 = through the loop, 2 = close-up. */
  setScene(scene: number) {
    this.reelScene = scene;
    this.cut = true;
    this.clock = 0;
    this.aside = true;
    if (scene === 1) {
      const racer = newRacer(seated(this.circuit));
      racer.v = 15;
      this.entries[0].racer = racer;
    }
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizer.disconnect();
    for (const e of this.entries) {
      if (e.car) e.body.remove(e.car.object);
      e.car?.release();
    }
    if (this.show) this.stand.remove(this.show.object);
    this.show?.release();
    this.scene.remove(this.floor.mesh);
    this.floor.dispose();
    disposeTree(this.scene);
    this.glow.dispose();
    this.env.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // ---------------------------------------------------------------- scene

  private addRacer(lane: number, tune: number) {
    const body = new THREE.Group();
    const flames = new THREE.Group();
    const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.75, 0.15), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const cone = new THREE.ConeGeometry(0.075, 0.9, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.45);
    for (const x of [-0.2, 0.2]) {
      const mesh = new THREE.Mesh(cone, flame);
      mesh.position.set(x, 0.2, -1.12);
      flames.add(mesh);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff7a1a, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.position.set(0, 0.22, -1.25);
    halo.scale.setScalar(1.3);
    flames.add(halo);
    flames.visible = false;
    body.add(flames);
    this.scene.add(body);
    this.entries.push({ racer: newRacer(this.kind === 'race' ? GRID : seated(this.circuit), tune), lane, body, car: null, flames, drop: null });
  }

  private async loadCars(car: Car, rival: Car | null) {
    const cars = this.kind === 'race' ? [car, rival ?? car] : [car];
    const load = async (c: Car, into: THREE.Object3D, keep: (b: Borrowed) => void) => {
      const got = await bestCar(c, true);
      if (this.disposed) return got.release();
      into.add(got.object);
      keep(got);
    };
    const jobs = cars.map((c, i) => load(c, this.entries[i].body, (b) => (this.entries[i].car = b)));
    if (this.kind === 'reel') jobs.push(load(car, this.stand, (b) => (this.show = b)));
    await Promise.all(jobs);
  }

  private buildSet(dark: boolean) {
    const { circuit } = this;
    this.scene.add(circuit.mesh(TRACK_HALF, 0xff5200, dark ? 0.22 : 0.05));
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      this.scene.add(mesh);
      return mesh;
    };
    const blue = new THREE.MeshStandardMaterial({ color: 0x1c6cff, roughness: 0.35 });
    const lamp = new THREE.MeshBasicMaterial({ color: dark ? new THREE.Color(1.5, 1.7, 2.1) : new THREE.Color(1.9, 1.85, 1.75) });

    // Blue clips under the track, like the ones that join toy track
    const clip = new THREE.InstancedMesh(new THREE.BoxGeometry(TRACK_HALF * 2.35, 0.12, 0.7), blue, Math.floor(circuit.length / 8));
    const dummy = new THREE.Object3D();
    for (let i = 0; i < clip.count; i++) {
      place(dummy, circuit.at(i * 8 + 2), 0, -0.12);
      dummy.updateMatrix();
      clip.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(clip);

    // Two braces holding the loop up
    const { loopCentre: c } = this;
    for (const side of [-1, 1]) {
      const post = add(new THREE.CylinderGeometry(0.16, 0.26, LOOP_RADIUS * 2 + 0.6, 20), blue);
      post.position.set(c.x + side * (LOOP_RADIUS + 0.75), LOOP_RADIUS + 0.3, c.z + side * 0.4);
    }
    const beam = add(new THREE.BoxGeometry(LOOP_RADIUS * 2 + 1.9, 0.24, 0.4), blue);
    beam.position.set(c.x, LOOP_RADIUS * 2 + 0.75, c.z);
    beam.rotation.y = -0.045;

    // Chevrons that say "boost here"
    const arrow = new THREE.Shape([[-0.9, -0.35], [0, 0.35], [0.9, -0.35], [0.9, 0.05], [0, 0.75], [-0.9, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)));
    const arrowGeo = new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2).rotateY(Math.PI);
    const yellow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.25, 0.2), side: THREE.DoubleSide });
    for (let i = 0; i < 5; i++) place(add(arrowGeo, yellow), circuit.at(circuit.marks.loopIn - 12 + i * 1.7), 0, 0.03);

    // Start line and gate
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 32;
    const x = canvas.getContext('2d')!;
    for (let i = 0; i < 32; i++) {
      x.fillStyle = (i + Math.floor(i / 16)) % 2 ? '#0c0d10' : '#ffffff';
      x.fillRect((i % 16) * 16, Math.floor(i / 16) * 16, 16, 16);
    }
    const checks = new THREE.CanvasTexture(canvas);
    checks.colorSpace = THREE.SRGBColorSpace;
    checks.magFilter = THREE.NearestFilter;
    checks.userData.own = true;
    const flag = new THREE.MeshBasicMaterial({ map: checks });
    const line = circuit.at(GRID + 1.6);
    place(add(new THREE.PlaneGeometry(TRACK_HALF * 1.9, 0.5).rotateX(-Math.PI / 2), flag), line, 0, 0.03);
    const gate = new THREE.Group();
    gate.add(new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.7, 0.25), flag));
    gate.children[0].position.y = 4;
    for (const s of [-2.1, 2.1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 4.6, 16), blue);
      leg.position.set(s, 1.95, 0);
      gate.add(leg);
    }
    place(gate, line);
    this.scene.add(gate);

    // Light arches over the far straight, and a ring of lights around the hall
    const { hill } = circuit.marks;
    for (let i = 0; i < 5; i++) place(add(new THREE.TorusGeometry(4.6, 0.07, 8, 64, Math.PI), lamp), circuit.at(hill - 8 + i * 7.5), 0, -0.3);
    const tubes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 13, 0.22), lamp, 40);
    for (let i = 0; i < tubes.count; i++) {
      const a = (i / tubes.count) * Math.PI * 2;
      dummy.position.set(6 + Math.cos(a) * 58, 6.5 + (i % 2) * 2.5, -8 + Math.sin(a) * 44);
      dummy.quaternion.identity();
      dummy.updateMatrix();
      tubes.setMatrixAt(i, dummy.matrix);
    }
    tubes.computeBoundingSphere();
    this.scene.add(tubes);
    const rail = add(new THREE.TorusGeometry(1, 0.0022, 6, 120).rotateX(Math.PI / 2), lamp);
    rail.position.set(6, 1.2, -8);
    rail.scale.set(58, 58, 44);
  }

  private buildStand(dark: boolean, shadowPower: number) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.85, 0.4, 64), new THREE.MeshStandardMaterial({ color: dark ? 0x1d2330 : 0xf1f2f4, roughness: 0.3, metalness: dark ? 0.6 : 0.05 }));
    body.position.copy(STAND).setY(0.2);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.79, 0.03, 8, 80).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.75, 0.15) }));
    ring.position.copy(STAND).setY(0.36);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDisc('rgba(0,0,0,1)', 'rgba(0,0,0,0)', 0.25), transparent: true, opacity: shadowPower, depthWrite: false }));
    shadow.position.y = 0.01;
    this.stand.position.copy(STAND).setY(0.41);
    this.stand.add(shadow);
    this.scene.add(this.stand);
    if (this.kind === 'reel') this.scene.add(body, ring);
    else this.stand.visible = false;
  }

  // ---------------------------------------------------------------- each frame

  private resize() {
    const box = this.canvas.parentElement ?? this.canvas;
    const [w, h] = [box.clientWidth, box.clientHeight];
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.floor.resize(w, h, 0.5);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.cut = true;
  }

  private frame(now: number) {
    try {
      const real = Math.max(0, (now - this.last) / 1000);
      this.last = now;
      const dt = Math.min(real, 0.05);
      this.time += dt;
      if (this.kind === 'race') this.race(dt, now);
      else this.reel(dt);
      this.renderer.render(this.scene, this.camera);
      if (real < 0.25) this.slow = Math.max(0, this.slow + (real > 1 / 34 ? 1 : -0.5));
      if (this.slow > 45 && this.pixelRatio > 1) {
        this.pixelRatio = Math.max(1, this.pixelRatio - 0.35);
        this.renderer.setPixelRatio(this.pixelRatio);
        this.resize();
        this.slow = 0;
      }
    } catch (err) {
      this.renderer.setAnimationLoop(null);
      this.events.onFatal(err);
    }
  }

  private race(dt: number, now: number) {
    const { circuit, events } = this;
    const [player, rival] = this.entries;
    const goal = circuit.length * LAPS + GRID;
    if (this.phase === 'count') {
      const before = Math.ceil(this.clock);
      this.clock -= dt;
      if (this.clock <= 0) {
        this.phase = 'racing';
        events.onNews('go');
      } else if (Math.ceil(this.clock) < before) events.onNews('count');
    } else if (this.phase === 'racing' || this.phase === 'done') {
      const racing = this.phase === 'racing';
      if (racing) this.raceTime += dt;
      const lap = Math.floor((player.racer.s - GRID) / circuit.length);
      const boost = racing && this.boost;
      // After the flag the car keeps cruising, and still clears the loop
      const here = circuit.wrap(player.racer.s);
      const auto = !racing && here > circuit.marks.loopIn - 14 && here < circuit.marks.loopIn + 14;
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      for (let i = 0; i < steps; i++) {
        const news = stepRacer(player.racer, circuit, boost || auto, dt / steps);
        if (news === 'fall') {
          this.shake = 0.5;
          this.tumble(player);
        }
        if (news && racing) events.onNews(news);
        if (stepRacer(rival.racer, circuit, rivalBoost(rival.racer, player.racer, circuit, LAPS), dt / steps) === 'fall') this.tumble(rival);
      }
      if (racing && player.racer.s >= goal) {
        this.place = player.racer.s >= rival.racer.s ? 1 : 2;
        this.phase = 'done';
        events.onNews('finish');
      } else if (racing && Math.floor((player.racer.s - GRID) / circuit.length) > lap && lap >= 0) events.onNews('lap');
    }
    for (const e of this.entries) this.pose(e, dt);
    this.chase(player, dt);
    if (this.phase === 'racing') this.place = player.racer.s >= rival.racer.s ? 1 : 2;
    if (now - this.lastHud > 80) {
      this.lastHud = now;
      const { racer } = player;
      events.onHud({
        phase: this.phase,
        count: Math.max(1, Math.ceil(this.clock)),
        lap: THREE.MathUtils.clamp(Math.floor((racer.s - GRID) / circuit.length) + 1, 1, LAPS),
        place: this.place,
        fuel: racer.fuel,
        empty: racer.empty,
        time: this.raceTime,
        speed: Math.max(0, racer.v) / 27,
        boosting: racer.boosting,
      });
    }
  }
  private place: 1 | 2 = 1;

  private tumble(e: Entry) {
    const f = this.circuit.at(e.racer.s);
    e.drop = { speed: f.dir.multiplyScalar(Math.max(2, e.racer.v * 0.6)).add(new THREE.Vector3(0, 0, e.lane > 0 ? 2.2 : -2.2)), turn: new THREE.Vector3(2.5, 1.5, 3.2) };
  }

  /** Puts a car where its racer is, spins the wheels and lights the flames. */
  private pose(e: Entry, dt: number) {
    const { racer, body, flames } = e;
    if (racer.fallen > 0 && e.drop) {
      e.drop.speed.y -= 16 * dt;
      body.position.addScaledVector(e.drop.speed, dt);
      body.rotation.x += e.drop.turn.x * dt;
      body.rotation.z += e.drop.turn.z * dt;
      if (body.position.y < 0.45) {
        body.position.y = 0.45;
        e.drop.speed.set(e.drop.speed.x * 0.6, Math.abs(e.drop.speed.y) * 0.35, e.drop.speed.z * 0.6);
        e.drop.turn.multiplyScalar(0.45);
      }
      flames.visible = false;
      return;
    }
    e.drop = null;
    const jitter = racer.v > 3 && !this.calm ? Math.sin(this.time * 43 + e.lane) * 0.008 : 0;
    place(body, this.circuit.at(racer.s), e.lane, 0.012 + jitter);
    const wheels = (e.car?.object.userData.wheels ?? []) as THREE.Object3D[];
    for (const w of wheels) w.rotation.x += (racer.v * dt) / (w.userData.r as number);
    flames.visible = racer.boosting;
    if (racer.boosting) flames.scale.set(1, 1, 0.75 + Math.random() * 0.5);
    // Blink after being put back on the track
    body.visible = !(racer.falls && racer.fallen === 0 && racer.v < CRUISE * 0.85 && racer.v > 0 && Math.sin(this.time * 34) > 0.5);
  }

  private aim(pos: THREE.Vector3, look: THREE.Vector3, rate: number, dt: number) {
    const k = this.cut ? 1 : 1 - Math.exp(-rate * dt);
    this.cut = false;
    this.camera.position.lerp(pos, k);
    this.look.lerp(look, k);
    this.camera.lookAt(this.look);
    if (this.shake > 0 && !this.calm) {
      this.shake = Math.max(0, this.shake - dt);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.5;
    }
  }

  /** Distance from which something this wide and high fits the screen. */
  private fit(halfWidth: number, halfHeight: number) {
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return Math.max(halfWidth / (t * this.camera.aspect), halfHeight / t);
  }

  /** Behind the car on the straights, out to the side for the loop. */
  private chase({ racer, body }: Entry, dt: number) {
    const race = this.kind === 'race';
    const { circuit, loopCentre: c } = this;
    const here = circuit.wrap(racer.s);
    const { loopIn, loopOut } = circuit.marks;
    const aside = racer.fallen > 0 || (race && here > loopIn - 5 && here < loopOut + 7);
    if (this.aside && !aside) this.cut = true; // gliding back would fly through the loop
    this.aside = aside;
    if (aside) {
      const d = this.fit(LOOP_RADIUS + 1.7, LOOP_RADIUS + 3);
      this.aim(new THREE.Vector3(c.x - d * 0.22, c.y + 0.8, c.z + d * 0.97), c.clone().lerp(body.position, 0.2).add(new THREE.Vector3(0, -1.2, 0)), 3.6, dt);
      return;
    }
    const f = circuit.at(racer.s);
    const back = this.camera.aspect < 0.8 ? 7.2 : 5.6;
    const pos = f.pos.clone().addScaledVector(f.dir, -back).add(new THREE.Vector3(0, 3, 0));
    this.aim(pos, f.pos.clone().addScaledVector(f.dir, 3.5).add(new THREE.Vector3(0, 0.3, 0)), 9, dt);
  }

  private reel(dt: number) {
    this.clock += dt;
    const [star] = this.entries;
    const running = this.reelScene === 1;
    star.body.visible = running;
    if (this.show) this.show.object.visible = !running;
    if (running) {
      const { circuit, loopCentre: c } = this;
      const { loopIn, loopOut } = circuit.marks;
      const slow = star.racer.s > loopIn - 4 && star.racer.s < loopOut + 2 && !this.calm ? 0.5 : 1; // slow motion
      dt *= slow;
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      for (let i = 0; i < steps; i++) stepRacer(star.racer, circuit, circuit.wrap(star.racer.s) < loopIn + 13 || circuit.wrap(star.racer.s) > loopOut, dt / steps);
      star.racer.fuel = 1;
      this.pose(star, dt);
      star.body.visible = true;
      const p = star.body.position;
      if (star.racer.s > loopOut + 4) this.chase(star, dt); // and off into the corner
      else if (star.racer.s < loopIn - 10) {
        // Low beside the track as it comes past
        this.aim(new THREE.Vector3(c.x - 12, 1.15, c.z + 5.2), p.clone().add(new THREE.Vector3(0, -0.4, 0)), 14, dt);
      } else {
        const d = this.fit(LOOP_RADIUS + 1.5, LOOP_RADIUS + 3);
        const drift = this.calm ? 0 : this.clock * 0.35;
        this.aim(new THREE.Vector3(c.x - d * 0.3 + drift, c.y + 0.5, c.z + d * 0.95), c.clone().lerp(p, 0.16).add(new THREE.Vector3(0, -d * 0.2, 0)), 6, dt);
      }
      return;
    }
    const close = this.reelScene >= 2;
    this.stand.rotation.y = (close ? 2.5 : 2.1) + (this.calm ? 0 : this.clock * (close ? 0.45 : 0.35));
    const d = this.fit(close ? 1.55 : 1.6, 1.7);
    const swing = this.calm ? 0.2 : close ? Math.sin(this.clock * 0.5) * 0.25 : -0.7 + Math.min(1, this.clock / 3.4) * 0.8;
    const rise = close ? 1.5 : this.calm ? 1.1 : 0.62 + Math.min(1, this.clock / 3.4) * 0.8;
    const pos = new THREE.Vector3(STAND.x + Math.sin(swing) * d, 0.4 + rise, STAND.z - Math.cos(swing) * d);
    // The car sits in the upper part of the picture, above the words
    this.aim(pos, new THREE.Vector3(STAND.x, 0.78 - d * (close ? 0.17 : 0.1), STAND.z), 30, dt);
  }
}

