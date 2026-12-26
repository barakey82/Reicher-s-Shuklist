import * as THREE from 'three';

/** Where a car sits on the track: position, direction of travel, and "up". */
export interface Frame {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  up: THREE.Vector3;
}

const Y = new THREE.Vector3(0, 1, 0);
const STEP = 0.16;

/** A track laid piece by piece, like the toy: straight, loop, turn, hill. */
export class Track {
  private pos: THREE.Vector3[] = [];
  private up: THREE.Vector3[] = [];
  private frames: Frame[] = [];
  private gap = STEP;
  length = 0;
  closed = false;
  marks: Record<string, number> = {};

  private head = new THREE.Vector3();
  private yaw = 0; // 0 = along +x, turning left goes towards -z

  constructor(x = 0, y = 0, z = 0) {
    this.head.set(x, y, z);
  }

  private forward() {
    return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  private lay(length: number, at: (t: number) => { pos: THREE.Vector3; up?: THREE.Vector3 }) {
    const n = Math.max(2, Math.round(length / STEP));
    for (let i = 0; i < n; i++) {
      const { pos, up } = at(i / n);
      this.pos.push(pos);
      this.up.push(up ?? Y.clone());
    }
    this.head = at(1).pos;
  }

  private distance() {
    let d = 0;
    for (let i = 1; i < this.pos.length; i++) d += this.pos[i].distanceTo(this.pos[i - 1]);
    return d;
  }

  mark(name: string) {
    this.marks[name] = this.distance();
    return this;
  }

  /** A straight, optionally with one smooth hill in it. */
  straight(length: number, hill = 0) {
    const [from, f] = [this.head.clone(), this.forward()];
    this.lay(length, (t) => ({ pos: from.clone().addScaledVector(f, length * t).addScaledVector(Y, hill * Math.sin(Math.PI * t) ** 2) }));
    return this;
  }

  /** A full vertical loop that comes out `shift` to the left of where it went in. */
  loop(radius: number, shift: number) {
    const [from, f] = [this.head.clone(), this.forward()];
    const left = new THREE.Vector3().crossVectors(Y, f);
    this.lay(Math.PI * 2 * radius, (t) => {
      const a = t * Math.PI * 2;
      const slide = t - Math.sin(a) / (Math.PI * 2); // eases in and out sideways
      return {
        pos: from.clone().addScaledVector(f, Math.sin(a) * radius).addScaledVector(Y, radius - Math.cos(a) * radius).addScaledVector(left, slide * shift),
        up: new THREE.Vector3().addScaledVector(f, -Math.sin(a)).addScaledVector(Y, Math.cos(a)),
      };
    });
    return this;
  }

  /** A left turn (angle in radians), banked like a race track. */
  turn(angle: number, radius: number, bank = 0.45) {
    const [from, yaw] = [this.head.clone(), this.yaw];
    const left = new THREE.Vector3().crossVectors(Y, this.forward());
    const centre = from.clone().addScaledVector(left, radius);
    this.lay(angle * radius, (t) => {
      const a = yaw + angle * t;
      const inward = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
      const tilt = bank * Math.min(1, Math.sin(Math.PI * t) * 1.8);
      const lift = Math.sin(tilt) * 1.3; // keeps the inner edge off the floor
      return { pos: centre.clone().addScaledVector(inward, -radius).addScaledVector(Y, lift), up: Y.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(inward, Math.sin(tilt)) };
    });
    this.yaw = yaw + angle;
    return this;
  }

  finish(closed: boolean) {
    this.closed = closed;
    if (!closed) {
      this.pos.push(this.head.clone());
      this.up.push(Y.clone());
    }
    const n = this.pos.length;
    const total = this.distance() + (closed ? this.pos[n - 1].distanceTo(this.pos[0]) : 0);
    this.length = total;
    // Re-space evenly so distance along the track maps straight to an index
    const count = Math.round(total / STEP);
    this.gap = total / count;
    let [i, walked] = [0, 0];
    const get = <T>(list: T[], k: number) => list[closed ? k % n : Math.min(k, n - 1)];
    for (let k = 0; k <= count; k++) {
      const s = k * this.gap;
      let seg = get(this.pos, i).distanceTo(get(this.pos, i + 1));
      while (walked + seg < s && i < n - 1) {
        walked += seg;
        i++;
        seg = get(this.pos, i).distanceTo(get(this.pos, i + 1));
      }
      const t = seg ? Math.min(1, (s - walked) / seg) : 0;
      this.frames.push({ pos: get(this.pos, i).clone().lerp(get(this.pos, i + 1), t), dir: new THREE.Vector3(), up: get(this.up, i).clone().lerp(get(this.up, i + 1), t) });
    }
    this.frames.forEach((f, k) => {
      const a = this.frames[k === 0 ? (closed ? count - 1 : 0) : k - 1];
      const b = this.frames[k === count ? (closed ? 1 : count) : k + 1];
      f.dir.subVectors(b.pos, a.pos).normalize();
      f.up.addScaledVector(f.dir, -f.up.dot(f.dir)).normalize();
    });
    return this;
  }

  wrap(s: number) {
    return this.closed ? THREE.MathUtils.euclideanModulo(s, this.length) : THREE.MathUtils.clamp(s, 0, this.length);
  }

  at(s: number, out: Frame = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), up: new THREE.Vector3() }): Frame {
    const u = this.wrap(s) / this.gap;
    const i = Math.min(Math.floor(u), this.frames.length - 2);
    const [a, b, t] = [this.frames[i], this.frames[i + 1], u - i];
    out.pos.lerpVectors(a.pos, b.pos, t);
    out.dir.lerpVectors(a.dir, b.dir, t).normalize();
    out.up.lerpVectors(a.up, b.up, t).normalize();
    return out;
  }

  /** How hard the track curves towards the car's roof (positive inside a loop). */
  bend(s: number) {
    const d = this.gap * 2;
    const [a, b, m] = [this.at(s - d), this.at(s + d), this.at(s)];
    return b.dir.sub(a.dir).dot(m.up) / (2 * d);
  }

  /** The plastic track itself: flat bed, raised lips and a centre groove. */
  mesh(half: number, color: number, glow = 0.12): THREE.Group {
    const lip = half * 0.24;
    const wall = half * 0.09;
    const bed = -0.02;
    const section: [number, number][] = [
      [-half - wall, bed - 0.05], [-half - wall, lip], [-half, lip], [-half + wall * 0.6, bed], [-wall * 0.7, bed], [-wall * 0.5, bed + 0.03], [wall * 0.5, bed + 0.03], [wall * 0.7, bed],
      [half - wall * 0.6, bed], [half, lip], [half + wall, lip], [half + wall, bed - 0.05], [-half - wall, bed - 0.05],
    ];
    const every = 2;
    const rows = Math.ceil((this.frames.length - 1) / every);
    const pos: number[] = [];
    const index: number[] = [];
    const [side, v] = [new THREE.Vector3(), new THREE.Vector3()];
    // Each face gets its own vertices so the lips keep crisp edges
    for (let r = 0; r <= rows; r++) {
      const f = this.frames[Math.min(r * every, this.frames.length - 1)];
      side.crossVectors(f.dir, f.up);
      for (let k = 0; k < section.length - 1; k++) {
        for (const [x, y] of [section[k], section[k + 1]]) {
          v.copy(f.pos).addScaledVector(side, x).addScaledVector(f.up, y);
          pos.push(v.x, v.y, v.z);
        }
      }
    }
    const per = (section.length - 1) * 2;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < section.length - 1; k++) {
        const a = r * per + k * 2;
        index.push(a, a + 1, a + per, a + 1, a + per + 1, a + per);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: glow, side: THREE.DoubleSide })));
    return group;
  }
}

/** Puts an object on the track, `lane` to the right of the centre line. */
export function place(object: THREE.Object3D, frame: Frame, lane = 0, lift = 0) {
  const right = new THREE.Vector3().crossVectors(frame.dir, frame.up);
  object.position.copy(frame.pos).addScaledVector(right, lane).addScaledVector(frame.up, lift);
  // Cars point along +z, so x = up × forward
  object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right.negate(), frame.up, frame.dir));
}

export const LOOP_RADIUS = 4.2;

/** The race circuit: launch straight into a loop, banked turns, a hill at the back. */
export function raceCircuit() {
  const [r1, shift] = [8, 3.4];
  return new Track(-20, 0.35, 0)
    .straight(24).mark('loopIn')
    .loop(LOOP_RADIUS, shift).mark('loopOut')
    .straight(16)
    .turn(Math.PI, r1)
    .straight(12).mark('hill').straight(16, 2.4).straight(12)
    .turn(Math.PI, r1 - shift / 2)
    .finish(true);
}
